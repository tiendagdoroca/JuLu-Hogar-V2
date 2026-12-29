import { createRemoteJWKSet, jwtVerify, type JWTPayload } from 'jose';
import {
  evaluateUserRole,
  SOLE_ADMIN_EMAIL,
  validateOrderWithFirestore,
  type RoleEvaluation,
} from './src/lib/rbac.ts';

interface AssetsBinding {
  fetch(input: Request | string): Promise<Response>;
}

interface WorkerEnv {
  ASSETS: AssetsBinding;
  FIREBASE_PROJECT_ID?: string;
  FIRESTORE_DATABASE_ID?: string;
  CLOUDINARY_CLOUD_NAME?: string;
  CLOUDINARY_UPLOAD_PRESET?: string;
  CLOUDINARY_ASSET_FOLDER?: string;
  CLOUDINARY_API_KEY?: string;
  CLOUDINARY_API_SECRET?: string;
}

const DEFAULT_FIREBASE_PROJECT_ID = 'gen-lang-client-0120734882';
const DEFAULT_FIRESTORE_DATABASE_ID = 'ai-studio-julu-379034cc-6558-408f-82a1-b2550242053c';
const DEFAULT_CLOUDINARY_CLOUD_NAME = 'dm6vbfbnf';
const DEFAULT_CLOUDINARY_UPLOAD_PRESET = 'images_JuLuprincipal';
const DEFAULT_CLOUDINARY_ASSET_FOLDER = 'images_JuLuCargamarta';
const MAX_JSON_BODY_BYTES = 128 * 1024;
const MAX_CLOUDINARY_IMAGE_BYTES = 5 * 1024 * 1024;

const ALLOWED_CLOUDINARY_MIME_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/avif',
  'image/gif',
]);

const ALLOWED_CLOUDINARY_EXTENSIONS = new Set([
  '.jpg',
  '.jpeg',
  '.png',
  '.webp',
  '.avif',
  '.gif',
]);

const MIME_TO_EXTENSIONS: Record<string, readonly string[]> = {
  'image/jpeg': ['.jpg', '.jpeg'],
  'image/png': ['.png'],
  'image/webp': ['.webp'],
  'image/avif': ['.avif'],
  'image/gif': ['.gif'],
};

const VALID_PUBLIC_ID_RE = /^[a-zA-Z0-9_./-]{1,300}$/;
const VALID_CLOUD_NAME_RE = /^[a-z0-9_-]{1,80}$/i;

const FIREBASE_JWKS = createRemoteJWKSet(
  new URL('https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com')
);

interface VerifiedAuth {
  uid: string;
  email: string | null;
  emailVerified: boolean;
  roleEval: RoleEvaluation;
  payload: JWTPayload;
}

function jsonResponse(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'strict-origin-when-cross-origin',
      'Cache-Control': 'no-store',
    },
  });
}

function extractBearerToken(request: Request): string | null {
  const header = request.headers.get('authorization');
  if (!header) return null;
  const match = header.match(/^Bearer\s+(.+)$/i);
  if (!match) return null;
  const token = match[1].trim();
  return token.length > 0 && token.length < 8192 ? token : null;
}

function getFirebaseProjectId(env: WorkerEnv): string {
  const raw = (env.FIREBASE_PROJECT_ID || '').trim();
  return raw || DEFAULT_FIREBASE_PROJECT_ID;
}

function getCloudinaryConfig(env: WorkerEnv) {
  const rawCloudName = (env.CLOUDINARY_CLOUD_NAME || DEFAULT_CLOUDINARY_CLOUD_NAME).trim();
  const cloudName = VALID_CLOUD_NAME_RE.test(rawCloudName)
    ? rawCloudName
    : DEFAULT_CLOUDINARY_CLOUD_NAME;
  const uploadPreset = (env.CLOUDINARY_UPLOAD_PRESET || DEFAULT_CLOUDINARY_UPLOAD_PRESET).trim();
  const assetFolder = (env.CLOUDINARY_ASSET_FOLDER || DEFAULT_CLOUDINARY_ASSET_FOLDER).trim();
  const apiKey = (env.CLOUDINARY_API_KEY || '').trim();
  const apiSecret = (env.CLOUDINARY_API_SECRET || '').trim();

  const missingSecrets: ('CLOUDINARY_API_KEY' | 'CLOUDINARY_API_SECRET')[] = [];
  if (!apiKey) missingSecrets.push('CLOUDINARY_API_KEY');
  if (!apiSecret) missingSecrets.push('CLOUDINARY_API_SECRET');

  return {
    cloudName,
    uploadPreset,
    assetFolder,
    apiKey,
    apiSecret,
    missingSecrets,
    signedReady: missingSecrets.length === 0,
  };
}

function isValidPublicId(publicId: unknown): publicId is string {
  if (typeof publicId !== 'string') return false;
  const trimmed = publicId.trim();
  if (!VALID_PUBLIC_ID_RE.test(trimmed)) return false;
  if (trimmed.startsWith('/') || trimmed.endsWith('/')) return false;
  if (trimmed.includes('..') || trimmed.includes('//')) return false;
  return true;
}

function validateUploadMetadata(input: {
  mimeType?: unknown;
  filename?: unknown;
  bytes?: unknown;
}): { valid: boolean; error?: string } {
  const mimeType = typeof input.mimeType === 'string' ? input.mimeType.trim().toLowerCase() : '';
  const filename = typeof input.filename === 'string' ? input.filename.trim() : '';
  const bytes = typeof input.bytes === 'number' && Number.isFinite(input.bytes) ? input.bytes : -1;

  if (!ALLOWED_CLOUDINARY_MIME_TYPES.has(mimeType)) {
    return {
      valid: false,
      error: 'Tipo MIME no permitido. Solo se aceptan JPG, PNG, WebP, AVIF o GIF.',
    };
  }

  if (filename) {
    const lastDot = filename.lastIndexOf('.');
    const ext = lastDot >= 0 ? filename.slice(lastDot).toLowerCase() : '';
    if (!ext || !ALLOWED_CLOUDINARY_EXTENSIONS.has(ext)) {
      return {
        valid: false,
        error: 'Extensión de archivo no permitida.',
      };
    }
    const compatible = MIME_TO_EXTENSIONS[mimeType];
    if (compatible && !compatible.includes(ext)) {
      return {
        valid: false,
        error: 'La extensión del archivo no coincide con su tipo MIME.',
      };
    }
  }

  if (bytes <= 0) {
    return {
      valid: false,
      error: 'El archivo está vacío o tiene un tamaño inválido.',
    };
  }

  if (bytes > MAX_CLOUDINARY_IMAGE_BYTES) {
    const mb = (bytes / (1024 * 1024)).toFixed(1);
    return {
      valid: false,
      error: `La imagen pesa ${mb} MB. El máximo permitido es 5 MB.`,
    };
  }

  return { valid: true };
}

async function signCloudinaryParamsWebCrypto(
  params: Record<string, string | number | boolean | undefined | null>,
  apiSecret: string
): Promise<string> {
  const toSign = Object.entries(params)
    .filter(([, value]) => value !== undefined && value !== null && String(value) !== '')
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, value]) => `${key}=${String(value)}`)
    .join('&');

  const data = new TextEncoder().encode(`${toSign}${apiSecret}`);
  const digest = await crypto.subtle.digest('SHA-1', data);
  const bytes = new Uint8Array(digest);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

async function readJsonBody(
  request: Request
): Promise<{ ok: true; data: Record<string, unknown> } | { ok: false; response: Response }> {
  const rawLength = request.headers.get('content-length');
  if (rawLength && Number(rawLength) > MAX_JSON_BODY_BYTES) {
    return {
      ok: false,
      response: jsonResponse({ error: 'El cuerpo de la solicitud supera el límite permitido.' }, 413),
    };
  }

  let text = '';
  try {
    text = await request.text();
  } catch {
    return {
      ok: false,
      response: jsonResponse({ error: 'No se pudo leer el cuerpo de la solicitud.' }, 400),
    };
  }

  if (text.length > MAX_JSON_BODY_BYTES) {
    return {
      ok: false,
      response: jsonResponse({ error: 'El cuerpo de la solicitud supera el límite permitido.' }, 413),
    };
  }

  if (!text.trim()) {
    return { ok: true, data: {} };
  }

  try {
    const parsed = JSON.parse(text);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return {
        ok: false,
        response: jsonResponse({ error: 'JSON inválido en la solicitud.' }, 400),
      };
    }
    return { ok: true, data: parsed as Record<string, unknown> };
  } catch {
    return {
      ok: false,
      response: jsonResponse({ error: 'JSON inválido en la solicitud.' }, 400),
    };
  }
}

async function verifyFirebaseAuth(
  request: Request,
  env: WorkerEnv
): Promise<{ ok: true; auth: VerifiedAuth } | { ok: false; response: Response }> {
  const idToken = extractBearerToken(request);
  if (!idToken) {
    return {
      ok: false,
      response: jsonResponse({ error: 'Token de autenticación requerido.' }, 401),
    };
  }

  const projectId = getFirebaseProjectId(env);
  try {
    const { payload } = await jwtVerify(idToken, FIREBASE_JWKS, {
      issuer: `https://securetoken.google.com/${projectId}`,
      audience: projectId,
      algorithms: ['RS256'],
    });

    const uid = typeof payload.sub === 'string' && payload.sub.trim() ? payload.sub.trim() : '';
    if (!uid) {
      return {
        ok: false,
        response: jsonResponse({ error: 'Token inválido: falta identificador de usuario.' }, 401),
      };
    }

    const email = typeof payload.email === 'string' ? payload.email : null;
    const emailVerified = payload.email_verified === true;
    const roleEval = evaluateUserRole({
      uid,
      email,
      emailVerified,
      roleClaim: payload.role,
    });

    return {
      ok: true,
      auth: { uid, email, emailVerified, roleEval, payload },
    };
  } catch {
    return {
      ok: false,
      response: jsonResponse({ error: 'Token inválido o vencido.' }, 401),
    };
  }
}

function requireAdminResponse(auth: VerifiedAuth): Response | null {
  if (!auth.roleEval.isAdmin) {
    return jsonResponse(
      {
        error: 'Acceso denegado: se requieren privilegios de administrador.',
        role: auth.roleEval.role,
        reason: auth.roleEval.reason,
      },
      403
    );
  }
  return null;
}

async function handleApiRequest(request: Request, env: WorkerEnv, pathname: string): Promise<Response> {
  const method = request.method.toUpperCase();

  // Public health endpoint (non-secret identifiers only)
  if (method === 'GET' && pathname === '/api/health') {
    return jsonResponse({
      ok: true,
      projectId: getFirebaseProjectId(env),
      databaseId: (env.FIRESTORE_DATABASE_ID || DEFAULT_FIRESTORE_DATABASE_ID).trim(),
      customClaimsConfigured: false,
    });
  }

  // Auth status endpoint
  if (method === 'GET' && pathname === '/api/auth/me') {
    const verified = await verifyFirebaseAuth(request, env);
    if (!verified.ok) return verified.response;
    const { auth } = verified;
    return jsonResponse({
      uid: auth.uid,
      email: auth.email,
      emailVerified: auth.emailVerified,
      role: auth.roleEval.role,
      isAdmin: auth.roleEval.isAdmin,
      customClaimRole: auth.roleEval.customClaimRole,
      customClaimMatches: auth.roleEval.customClaimMatches,
      customClaimsPending: auth.roleEval.isAdmin && !auth.roleEval.customClaimMatches,
      reason: auth.roleEval.reason,
    });
  }

  // Admin verification endpoint
  if (method === 'POST' && pathname === '/api/auth/verify-admin') {
    const verified = await verifyFirebaseAuth(request, env);
    if (!verified.ok) return verified.response;
    const denied = requireAdminResponse(verified.auth);
    if (denied) return denied;
    const { auth } = verified;
    return jsonResponse({
      ok: true,
      uid: auth.uid,
      email: auth.email,
      adminEmail: SOLE_ADMIN_EMAIL,
      role: 'admin',
      customClaimRole: auth.roleEval.customClaimRole,
      customClaimsPending: !auth.roleEval.customClaimMatches,
    });
  }

  // Server-side order validation
  if (method === 'POST' && pathname === '/api/orders/validate') {
    const verified = await verifyFirebaseAuth(request, env);
    if (!verified.ok) return verified.response;
    const { auth } = verified;
    if (!auth.emailVerified) {
      return jsonResponse(
        { error: 'Necesitás una cuenta con correo verificado para confirmar pedidos.' },
        403
      );
    }

    const parsed = await readJsonBody(request);
    if (!parsed.ok) return parsed.response;

    const projectId = getFirebaseProjectId(env);
    const databaseId = (env.FIRESTORE_DATABASE_ID || DEFAULT_FIRESTORE_DATABASE_ID).trim();
    const idToken = extractBearerToken(request) ?? undefined;

    const result = await validateOrderWithFirestore({
      projectId,
      databaseId,
      input: parsed.data,
      idToken,
    });
    if (!result.valid || !result.sanitized) {
      return jsonResponse(
        {
          valid: false,
          error: result.errors[0] ?? 'Datos de pedido inválidos.',
          errors: result.errors,
        },
        400
      );
    }

    return jsonResponse({
      valid: true,
      userId: auth.uid,
      customerEmail: auth.email ?? '',
      order: result.sanitized,
    });
  }

  // Cloudinary admin status
  if (method === 'GET' && pathname === '/api/cloudinary/status') {
    const verified = await verifyFirebaseAuth(request, env);
    if (!verified.ok) return verified.response;
    const denied = requireAdminResponse(verified.auth);
    if (denied) return denied;
    const cfg = getCloudinaryConfig(env);
    return jsonResponse({
      cloudName: cfg.cloudName,
      uploadPreset: cfg.uploadPreset,
      assetFolder: cfg.assetFolder,
      unsignedUploadReady: true,
      signedUploadReady: cfg.signedReady,
      signedDeleteReady: cfg.signedReady,
      missingSecrets: cfg.missingSecrets,
    });
  }

  // Cloudinary upload metadata validation (admin-only)
  if (method === 'POST' && pathname === '/api/cloudinary/validate-upload') {
    const verified = await verifyFirebaseAuth(request, env);
    if (!verified.ok) return verified.response;
    const denied = requireAdminResponse(verified.auth);
    if (denied) return denied;
    const parsed = await readJsonBody(request);
    if (!parsed.ok) return parsed.response;

    const cfg = getCloudinaryConfig(env);
    const validation = validateUploadMetadata({
      mimeType: parsed.data.mimeType,
      filename: parsed.data.filename,
      bytes: parsed.data.bytes,
    });
    if (!validation.valid) {
      return jsonResponse({ valid: false, error: validation.error }, 400);
    }

    return jsonResponse({
      valid: true,
      cloudName: cfg.cloudName,
      uploadPreset: cfg.uploadPreset,
      assetFolder: cfg.assetFolder,
    });
  }

  // Cloudinary signed upload signature (admin-only)
  if (method === 'POST' && pathname === '/api/cloudinary/sign-upload') {
    const verified = await verifyFirebaseAuth(request, env);
    if (!verified.ok) return verified.response;
    const denied = requireAdminResponse(verified.auth);
    if (denied) return denied;

    const parsed = await readJsonBody(request);
    if (!parsed.ok) return parsed.response;

    const hasMetadata =
      parsed.data.mimeType !== undefined ||
      parsed.data.filename !== undefined ||
      parsed.data.bytes !== undefined;
    if (hasMetadata) {
      const validation = validateUploadMetadata({
        mimeType: parsed.data.mimeType,
        filename: parsed.data.filename,
        bytes: parsed.data.bytes,
      });
      if (!validation.valid) {
        return jsonResponse({ valid: false, error: validation.error }, 400);
      }
    }

    const cfg = getCloudinaryConfig(env);
    if (!cfg.signedReady) {
      return jsonResponse(
        {
          signedConfigured: false,
          error: `Faltan credenciales privadas en el servidor: ${cfg.missingSecrets.join(', ')}.`,
          missingSecrets: cfg.missingSecrets,
        },
        503
      );
    }

    const timestamp = Math.floor(Date.now() / 1000);
    const signature = await signCloudinaryParamsWebCrypto(
      {
        asset_folder: cfg.assetFolder,
        timestamp,
      },
      cfg.apiSecret
    );

    return jsonResponse({
      cloudName: cfg.cloudName,
      apiKey: cfg.apiKey,
      assetFolder: cfg.assetFolder,
      timestamp,
      signature,
    });
  }

  // Cloudinary signed destroy (admin-only)
  if (method === 'POST' && pathname === '/api/cloudinary/destroy') {
    const verified = await verifyFirebaseAuth(request, env);
    if (!verified.ok) return verified.response;
    const denied = requireAdminResponse(verified.auth);
    if (denied) return denied;

    const cfg = getCloudinaryConfig(env);
    if (!cfg.signedReady) {
      return jsonResponse(
        {
          ok: false,
          error: `No se puede eliminar la imagen en Cloudinary porque faltan Secrets en el servidor: ${cfg.missingSecrets.join(', ')}.`,
          missingSecrets: cfg.missingSecrets,
        },
        503
      );
    }

    const parsed = await readJsonBody(request);
    if (!parsed.ok) return parsed.response;

    const rawPublicId = parsed.data.publicId;
    if (!isValidPublicId(rawPublicId)) {
      return jsonResponse({ ok: false, error: 'public_id inválido.' }, 400);
    }
    const publicId = rawPublicId.trim();
    const timestamp = Math.floor(Date.now() / 1000);
    const signature = await signCloudinaryParamsWebCrypto(
      {
        invalidate: 'true',
        public_id: publicId,
        timestamp,
      },
      cfg.apiSecret
    );

    const formData = new FormData();
    formData.append('public_id', publicId);
    formData.append('invalidate', 'true');
    formData.append('timestamp', String(timestamp));
    formData.append('api_key', cfg.apiKey);
    formData.append('signature', signature);

    try {
      const destroyRes = await fetch(
        `https://api.cloudinary.com/v1_1/${cfg.cloudName}/image/destroy`,
        {
          method: 'POST',
          body: formData,
        }
      );
      const body = (await destroyRes.json().catch(() => ({}))) as {
        result?: string;
        error?: { message?: string };
      };

      if (!destroyRes.ok) {
        return jsonResponse(
          {
            ok: false,
            error: body?.error?.message
              ? `Cloudinary rechazó la eliminación: ${body.error.message}`
              : 'Cloudinary rechazó la eliminación.',
          },
          502
        );
      }

      if (body.result !== 'ok' && body.result !== 'not found') {
        return jsonResponse(
          {
            ok: false,
            error: `Respuesta inesperada de Cloudinary (${String(body.result ?? 'desconocida')}).`,
          },
          502
        );
      }

      return jsonResponse({
        ok: true,
        result: body.result,
        publicId,
      });
    } catch {
      return jsonResponse(
        { ok: false, error: 'Error de conexión al comunicarse con Cloudinary.' },
        502
      );
    }
  }

  return jsonResponse({ error: 'Ruta de API no encontrada.' }, 404);
}

export default {
  async fetch(request: Request, env: WorkerEnv): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === '/api' || url.pathname.startsWith('/api/')) {
      return handleApiRequest(request, env, url.pathname);
    }
    return env.ASSETS.fetch(request);
  },
};
