import express, { type NextFunction, type Request, type Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getApp, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth, type DecodedIdToken } from 'firebase-admin/auth';
import {
  getCloudinaryServerConfig,
  isValidPublicId,
  signCloudinaryParams,
  validateUploadMetadata,
} from './src/lib/cloudinaryServer.ts';
import {
  evaluateUserRole,
  SOLE_ADMIN_EMAIL,
  validateOrderWithFirestore,
  type RoleEvaluation,
} from './src/lib/rbac.ts';
import {
  createInMemoryRateLimiter,
  createSecurityHeadersMiddleware,
} from './src/lib/securityMiddleware.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

interface FirebaseAppletConfig {
  projectId: string;
  firestoreDatabaseId?: string;
  authDomain?: string;
}

const configPath = path.join(__dirname, 'firebase-applet-config.json');
const firebaseConfig = JSON.parse(fs.readFileSync(configPath, 'utf8')) as FirebaseAppletConfig;

// Guard initialization with projectId only (no service account keys or IAM-dependent calls).
const adminApp = getApps().length
  ? getApp()
  : initializeApp({ projectId: firebaseConfig.projectId });
const adminAuth = getAuth(adminApp);

interface VerifiedRequest extends Request {
  authToken?: DecodedIdToken;
  roleEval?: RoleEvaluation;
}

function extractBearerToken(req: Request): string | null {
  const header = req.headers.authorization;
  if (!header || typeof header !== 'string') return null;
  const match = header.match(/^Bearer\s+(.+)$/i);
  if (!match) return null;
  const token = match[1].trim();
  return token.length > 0 && token.length < 8192 ? token : null;
}

async function requireAuth(req: VerifiedRequest, res: Response, next: NextFunction) {
  const idToken = extractBearerToken(req);
  if (!idToken) {
    res.status(401).json({ error: 'Token de autenticación requerido.' });
    return;
  }

  try {
    // verifyIdToken(token) verifies signature/issuer/audience via public keys — no IAM required.
    const decoded = await adminAuth.verifyIdToken(idToken);
    const roleEval = evaluateUserRole({
      uid: decoded.uid,
      email: decoded.email ?? null,
      emailVerified: decoded.email_verified === true,
      roleClaim: decoded.role,
    });
    req.authToken = decoded;
    req.roleEval = roleEval;
    next();
  } catch {
    res.status(401).json({ error: 'Token inválido o vencido.' });
  }
}

function requireAdmin(req: VerifiedRequest, res: Response, next: NextFunction) {
  if (!req.roleEval || !req.roleEval.isAdmin) {
    res.status(403).json({
      error: 'Acceso denegado: se requieren privilegios de administrador.',
      role: req.roleEval?.role ?? 'customer',
      reason: req.roleEval?.reason ?? 'unauthenticated',
    });
    return;
  }
  next();
}

async function createServer() {
  const app = express();
  const isProd = process.env.NODE_ENV === 'production';

  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  app.use(createSecurityHeadersMiddleware(isProd));

  app.use(express.json({ limit: '128kb' }));

  const authRateLimiter = createInMemoryRateLimiter({
    name: 'auth',
    windowMs: 60_000,
    maxRequests: 30,
    message: 'Demasiadas solicitudes de autenticación. Intentá nuevamente en un minuto.',
  });

  const orderValidateRateLimiter = createInMemoryRateLimiter({
    name: 'orders-validate',
    windowMs: 60_000,
    maxRequests: 20,
    message: 'Demasiados intentos de validación de pedido. Aguardá un momento.',
  });

  const cloudinaryRateLimiter = createInMemoryRateLimiter({
    name: 'cloudinary',
    windowMs: 60_000,
    maxRequests: 30,
    message: 'Demasiadas operaciones de imagen. Intentá nuevamente en un minuto.',
  });

  app.use('/api/auth', authRateLimiter);
  app.use('/api/orders/validate', orderValidateRateLimiter);
  app.use('/api/cloudinary', cloudinaryRateLimiter);

  app.use((err: unknown, _req: Request, res: Response, next: NextFunction) => {
    if (err instanceof SyntaxError && 'body' in err) {
      res.status(400).json({ error: 'JSON inválido en la solicitud.' });
      return;
    }
    next(err);
  });

  // Public health & Firebase identity metadata (non-secret identifiers only).
  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      projectId: firebaseConfig.projectId,
      databaseId: firebaseConfig.firestoreDatabaseId ?? '(default)',
      customClaimsConfigured: false,
    });
  });

  // Verify ID token and return authoritative backend role evaluation.
  app.get('/api/auth/me', requireAuth, (req: VerifiedRequest, res: Response) => {
    const token = req.authToken!;
    const roleEval = req.roleEval!;
    res.json({
      uid: token.uid,
      email: token.email ?? null,
      emailVerified: token.email_verified === true,
      role: roleEval.role,
      isAdmin: roleEval.isAdmin,
      customClaimRole: roleEval.customClaimRole,
      customClaimMatches: roleEval.customClaimMatches,
      customClaimsPending: roleEval.isAdmin && !roleEval.customClaimMatches,
      reason: roleEval.reason,
    });
  });

  // Admin-only verification endpoint.
  app.post('/api/auth/verify-admin', requireAuth, requireAdmin, (req: VerifiedRequest, res: Response) => {
    const token = req.authToken!;
    res.json({
      ok: true,
      uid: token.uid,
      email: token.email ?? null,
      adminEmail: SOLE_ADMIN_EMAIL,
      role: 'admin',
      customClaimRole: req.roleEval?.customClaimRole ?? null,
      customClaimsPending: !(req.roleEval?.customClaimMatches ?? false),
    });
  });

  // Server-side order integrity validation before persisting to Firestore.
  app.post('/api/orders/validate', requireAuth, async (req: VerifiedRequest, res: Response) => {
    const token = req.authToken!;
    if (token.email_verified !== true) {
      res.status(403).json({
        error: 'Necesitás una cuenta con correo verificado para confirmar pedidos.',
      });
      return;
    }

    const idToken = extractBearerToken(req) ?? undefined;
    const result = await validateOrderWithFirestore({
      projectId: firebaseConfig.projectId,
      databaseId: firebaseConfig.firestoreDatabaseId ?? '(default)',
      input: req.body ?? {},
      idToken,
    });
    if (!result.valid || !result.sanitized) {
      res.status(400).json({
        valid: false,
        error: result.errors[0] ?? 'Datos de pedido inválidos.',
        errors: result.errors,
      });
      return;
    }

    res.json({
      valid: true,
      userId: token.uid,
      customerEmail: token.email ?? '',
      order: result.sanitized,
    });
  });

  // Cloudinary admin status (non-secret metadata only; never exposes API key/secret values).
  app.get('/api/cloudinary/status', requireAuth, requireAdmin, (_req: VerifiedRequest, res: Response) => {
    const cfg = getCloudinaryServerConfig();
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      cloudName: cfg.cloudName,
      uploadPreset: cfg.uploadPreset,
      assetFolder: cfg.assetFolder,
      unsignedUploadReady: true,
      signedUploadReady: cfg.signedReady,
      signedDeleteReady: cfg.signedReady,
      missingSecrets: cfg.missingSecrets,
    });
  });

  // Admin-only server-side validation pre-check before upload to Cloudinary.
  app.post('/api/cloudinary/validate-upload', requireAuth, requireAdmin, (req: VerifiedRequest, res: Response) => {
    const cfg = getCloudinaryServerConfig();
    res.setHeader('Cache-Control', 'no-store');
    const validation = validateUploadMetadata({
      mimeType: req.body?.mimeType,
      filename: req.body?.filename,
      bytes: req.body?.bytes,
    });
    if (!validation.valid) {
      res.status(400).json({ valid: false, error: validation.error });
      return;
    }
    res.json({
      valid: true,
      cloudName: cfg.cloudName,
      uploadPreset: cfg.uploadPreset,
      assetFolder: cfg.assetFolder,
    });
  });

  // Admin-only signature endpoint for signed Cloudinary uploads when private secrets are configured.
  app.post('/api/cloudinary/sign-upload', requireAuth, requireAdmin, (req: VerifiedRequest, res: Response) => {
    const cfg = getCloudinaryServerConfig();
    res.setHeader('Cache-Control', 'no-store');

    const hasMetadata =
      req.body &&
      (req.body.mimeType !== undefined ||
        req.body.filename !== undefined ||
        req.body.bytes !== undefined);
    if (hasMetadata) {
      const validation = validateUploadMetadata({
        mimeType: req.body.mimeType,
        filename: req.body.filename,
        bytes: req.body.bytes,
      });
      if (!validation.valid) {
        res.status(400).json({ valid: false, error: validation.error });
        return;
      }
    }

    if (!cfg.signedReady) {
      res.status(503).json({
        signedConfigured: false,
        error: `Faltan credenciales privadas en el servidor: ${cfg.missingSecrets.join(', ')}.`,
        missingSecrets: cfg.missingSecrets,
      });
      return;
    }
    const timestamp = Math.floor(Date.now() / 1000);
    const paramsToSign = {
      asset_folder: cfg.assetFolder,
      timestamp,
    };
    const signature = signCloudinaryParams(paramsToSign, cfg.apiSecret);
    res.json({
      cloudName: cfg.cloudName,
      apiKey: cfg.apiKey,
      assetFolder: cfg.assetFolder,
      timestamp,
      signature,
    });
  });

  // Admin-only signed deletion of a Cloudinary image asset (keeps CLOUDINARY_API_SECRET strictly on server).
  app.post('/api/cloudinary/destroy', requireAuth, requireAdmin, async (req: VerifiedRequest, res: Response) => {
    const cfg = getCloudinaryServerConfig();
    res.setHeader('Cache-Control', 'no-store');
    if (!cfg.signedReady) {
      res.status(503).json({
        ok: false,
        error: `No se puede eliminar la imagen en Cloudinary porque faltan Secrets en el servidor: ${cfg.missingSecrets.join(', ')}.`,
        missingSecrets: cfg.missingSecrets,
      });
      return;
    }

    const rawPublicId = req.body?.publicId;
    if (!isValidPublicId(rawPublicId)) {
      res.status(400).json({
        ok: false,
        error: 'public_id inválido.',
      });
      return;
    }
    const publicId = rawPublicId.trim();
    const timestamp = Math.floor(Date.now() / 1000);
    const signature = signCloudinaryParams(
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
        res.status(502).json({
          ok: false,
          error: body?.error?.message
            ? `Cloudinary rechazó la eliminación: ${body.error.message}`
            : 'Cloudinary rechazó la eliminación.',
        });
        return;
      }

      if (body.result !== 'ok' && body.result !== 'not found') {
        res.status(502).json({
          ok: false,
          error: `Respuesta inesperada de Cloudinary (${String(body.result ?? 'desconocida')}).`,
        });
        return;
      }

      res.json({
        ok: true,
        result: body.result,
        publicId,
      });
    } catch {
      res.status(502).json({
        ok: false,
        error: 'Error de conexión al comunicarse con Cloudinary.',
      });
    }
  });

  // Unknown API endpoints return JSON 404 rather than SPA HTML.
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'Ruta de API no encontrada.' });
  });

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.use((_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const port = Number(process.env.PORT) || 3000;
  app.listen(port, '0.0.0.0', () => {
    console.log(`JU LU HOGAR server listening on http://localhost:${port}`);
  });
}

createServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
