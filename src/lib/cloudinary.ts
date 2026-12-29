import { PRODUCT_COLOR_HEX, type ProductImage } from '../types/store';
import {
  DEFAULT_CLOUDINARY_ASSET_FOLDER,
  DEFAULT_CLOUDINARY_CLOUD_NAME,
  DEFAULT_CLOUDINARY_UPLOAD_PRESET,
  isAllowedProductImageRecord,
  isValidProductPublicId,
} from './cloudinaryUrl.ts';

export const CLOUDINARY_CLOUD_NAME =
  (typeof import.meta !== 'undefined' && import.meta.env?.VITE_CLOUDINARY_CLOUD_NAME) ||
  DEFAULT_CLOUDINARY_CLOUD_NAME;
export const CLOUDINARY_UPLOAD_PRESET =
  (typeof import.meta !== 'undefined' && import.meta.env?.VITE_CLOUDINARY_UPLOAD_PRESET) ||
  DEFAULT_CLOUDINARY_UPLOAD_PRESET;
export const CLOUDINARY_ASSET_FOLDER =
  (typeof import.meta !== 'undefined' && import.meta.env?.VITE_CLOUDINARY_ASSET_FOLDER) ||
  DEFAULT_CLOUDINARY_ASSET_FOLDER;
export const CLOUDINARY_FOLDER = CLOUDINARY_ASSET_FOLDER;
export const CLOUDINARY_UPLOAD_URL = `https://api.cloudinary.com/v1_1/${CLOUDINARY_CLOUD_NAME}/image/upload`;

export const MAX_IMAGE_BYTES = 5 * 1024 * 1024; // 5 MB
export const ALLOWED_IMAGE_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/avif',
  'image/gif',
]);

const MIME_TO_EXTENSIONS: Record<string, readonly string[]> = {
  'image/jpeg': ['.jpg', '.jpeg'],
  'image/png': ['.png'],
  'image/webp': ['.webp'],
  'image/avif': ['.avif'],
  'image/gif': ['.gif'],
};

export const ALLOWED_INTRO_IMAGE_TYPES = new Set([
  'image/png',
  'image/webp',
]);

export interface CloudinaryAdminStatus {
  cloudName: string;
  uploadPreset: string;
  assetFolder: string;
  unsignedUploadReady: boolean;
  signedUploadReady?: boolean;
  signedDeleteReady: boolean;
  missingSecrets: string[];
}

export interface DeleteImageResult {
  deleted: boolean;
  missingSecrets?: string[];
  error?: string;
}

export function validateImageFile(file: File): string | null {
  const mime = (file.type || '').toLowerCase();
  if (!ALLOWED_IMAGE_TYPES.has(mime)) {
    return `Formato no válido (${file.name}). Usá JPG, PNG, WebP, AVIF o GIF.`;
  }
  const dotIdx = file.name.lastIndexOf('.');
  if (dotIdx >= 0) {
    const ext = file.name.slice(dotIdx).toLowerCase();
    const expected = MIME_TO_EXTENSIONS[mime];
    if (expected && !expected.includes(ext)) {
      return `La extensión de "${file.name}" no coincide con el tipo de imagen (${mime}).`;
    }
  }
  if (file.size <= 0) {
    return `"${file.name}" está vacío o dañado.`;
  }
  if (file.size > MAX_IMAGE_BYTES) {
    const mb = (file.size / (1024 * 1024)).toFixed(1);
    return `"${file.name}" pesa ${mb} MB. El máximo permitido es 5 MB.`;
  }
  return null;
}

export function validateIntroImageFile(file: File): string | null {
  if (!ALLOWED_INTRO_IMAGE_TYPES.has((file.type || '').toLowerCase())) {
    return 'Usá una imagen PNG o WebP sin fondo.';
  }
  if (file.size <= 0) {
    return 'La imagen está vacía o dañada.';
  }
  if (file.size > MAX_IMAGE_BYTES) {
    const mb = (file.size / (1024 * 1024)).toFixed(1);
    return `La imagen pesa ${mb} MB. El máximo permitido es 5 MB.`;
  }
  return null;
}

export async function getCloudinaryAdminStatus(
  idToken: string
): Promise<CloudinaryAdminStatus | null> {
  try {
    const res = await fetch('/api/cloudinary/status', {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${idToken}`,
      },
    });
    if (!res.ok) return null;
    return (await res.json()) as CloudinaryAdminStatus;
  } catch {
    return null;
  }
}

interface UploadPrecheckConfig {
  cloudName: string;
  uploadPreset: string;
  assetFolder: string;
}

type SignedUploadResolution =
  | {
      mode: 'signed';
      cloudName: string;
      apiKey: string;
      assetFolder: string;
      timestamp: number;
      signature: string;
    }
  | {
      mode: 'unsigned';
    };

export interface UploadProductImageOptions {
  fetchImpl?: typeof fetch;
}

async function authorizeAndValidateUploadOnServer(
  file: File,
  idToken: string,
  fetchImpl: typeof fetch
): Promise<UploadPrecheckConfig> {
  const res = await fetchImpl('/api/cloudinary/validate-upload', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify({
      mimeType: file.type,
      filename: file.name,
      bytes: file.size,
    }),
  });

  if (!res.ok) {
    let message = 'No autorizado para subir imágenes.';
    try {
      const body = await res.json();
      if (typeof body?.error === 'string' && body.error.trim()) {
        message = body.error;
      }
    } catch {
      // Keep default Spanish error
    }
    throw new Error(message);
  }

  const body = (await res.json().catch(() => ({}))) as {
    cloudName?: unknown;
    uploadPreset?: unknown;
    assetFolder?: unknown;
  };

  return {
    cloudName:
      typeof body.cloudName === 'string' && body.cloudName.trim()
        ? body.cloudName.trim()
        : CLOUDINARY_CLOUD_NAME,
    uploadPreset:
      typeof body.uploadPreset === 'string' && body.uploadPreset.trim()
        ? body.uploadPreset.trim()
        : CLOUDINARY_UPLOAD_PRESET,
    assetFolder:
      typeof body.assetFolder === 'string' && body.assetFolder.trim()
        ? body.assetFolder.trim()
        : CLOUDINARY_ASSET_FOLDER,
  };
}

async function requestSignedUploadParams(
  file: File,
  idToken: string,
  fetchImpl: typeof fetch
): Promise<SignedUploadResolution> {
  const res = await fetchImpl('/api/cloudinary/sign-upload', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify({
      mimeType: file.type,
      filename: file.name,
      bytes: file.size,
    }),
  });

  const body = (await res.json().catch(() => ({}))) as {
    cloudName?: unknown;
    apiKey?: unknown;
    assetFolder?: unknown;
    timestamp?: unknown;
    signature?: unknown;
    signedConfigured?: unknown;
    missingSecrets?: unknown;
    error?: unknown;
  };

  if (
    res.status === 503 &&
    (body.signedConfigured === false || Array.isArray(body.missingSecrets))
  ) {
    return { mode: 'unsigned' };
  }

  if (!res.ok) {
    const message =
      typeof body.error === 'string' && body.error.trim()
        ? body.error
        : 'No se pudo obtener la firma de carga en el servidor.';
    throw new Error(message);
  }

  const cloudName = typeof body.cloudName === 'string' ? body.cloudName.trim() : '';
  const apiKey = typeof body.apiKey === 'string' ? body.apiKey.trim() : '';
  const assetFolder = typeof body.assetFolder === 'string' ? body.assetFolder.trim() : '';
  const signature = typeof body.signature === 'string' ? body.signature.trim() : '';
  const timestamp = typeof body.timestamp === 'number' && Number.isFinite(body.timestamp)
    ? Math.floor(body.timestamp)
    : 0;

  if (!cloudName || !apiKey || !assetFolder || !signature || timestamp <= 0) {
    throw new Error('La respuesta de firma del servidor es incompleta.');
  }

  return {
    mode: 'signed',
    cloudName,
    apiKey,
    assetFolder,
    timestamp,
    signature,
  };
}

export async function uploadIntroImage(
  file: File,
  idToken: string,
  signal?: AbortSignal
): Promise<ProductImage> {
  const validationError = validateIntroImageFile(file);
  if (validationError) {
    throw new Error(validationError);
  }
  return uploadProductImage(file, idToken, signal);
}

export async function uploadProductImage(
  file: File,
  idToken: string,
  signal?: AbortSignal,
  options?: UploadProductImageOptions
): Promise<ProductImage> {
  const validationError = validateImageFile(file);
  if (validationError) {
    throw new Error(validationError);
  }
  if (!idToken) {
    throw new Error('Se requiere sesión de administrador para subir imágenes.');
  }

  const fetchImpl = options?.fetchImpl ?? fetch;

  // 1. Server-side Firebase admin role + MIME/extension/size pre-check.
  const precheck = await authorizeAndValidateUploadOnServer(file, idToken, fetchImpl);

  // 2. Prefer signed upload via /api/cloudinary/sign-upload; fall back to unsigned only when unconfigured (503).
  const signResult = await requestSignedUploadParams(file, idToken, fetchImpl);

  const targetCloudName =
    signResult.mode === 'signed' ? signResult.cloudName : precheck.cloudName;
  const targetAssetFolder =
    signResult.mode === 'signed' ? signResult.assetFolder : precheck.assetFolder;
  const uploadUrl = `https://api.cloudinary.com/v1_1/${targetCloudName}/image/upload`;

  const formData = new FormData();
  formData.append('file', file);
  if (signResult.mode === 'signed') {
    formData.append('api_key', signResult.apiKey);
    formData.append('timestamp', String(signResult.timestamp));
    formData.append('signature', signResult.signature);
    formData.append('asset_folder', signResult.assetFolder);
  } else {
    formData.append('upload_preset', precheck.uploadPreset);
    formData.append('asset_folder', precheck.assetFolder);
  }

  let response: Response;
  try {
    response = await fetchImpl(uploadUrl, {
      method: 'POST',
      body: formData,
      signal,
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw new Error('Carga cancelada.');
    }
    throw new Error('Error de conexión al subir la imagen.');
  }

  if (!response.ok) {
    let message = 'No se pudo subir la imagen.';
    try {
      const errBody = await response.json();
      if (errBody?.error?.message) {
        message = `No se pudo subir la imagen: ${String(errBody.error.message)}`;
      }
    } catch {
      // Keep default Spanish error message
    }
    throw new Error(message);
  }

  const data = (await response.json()) as {
    secure_url?: unknown;
    public_id?: unknown;
    asset_folder?: unknown;
  };

  if (typeof data.secure_url !== 'string' || !data.secure_url.startsWith('https://')) {
    throw new Error('La respuesta de carga no incluyó una URL válida.');
  }

  const uploadedPublicId = typeof data.public_id === 'string' ? data.public_id.trim() : '';
  const uploadedAssetFolder =
    typeof data.asset_folder === 'string' ? data.asset_folder.trim() : '';

  if (
    uploadedAssetFolder &&
    uploadedAssetFolder !== targetAssetFolder &&
    !uploadedAssetFolder.startsWith(`${targetAssetFolder}/`)
  ) {
    throw new Error('La imagen se subió a una carpeta de Cloudinary no permitida.');
  }

  if (!uploadedPublicId || !isValidProductPublicId(uploadedPublicId, targetAssetFolder)) {
    throw new Error('La imagen subida tiene un public_id inválido o fuera de la carpeta permitida.');
  }

  const imageRecord: ProductImage = {
    secureUrl: data.secure_url.trim(),
    publicId: uploadedPublicId,
  };

  if (
    !isAllowedProductImageRecord(imageRecord, {
      cloudName: targetCloudName,
      assetFolder: targetAssetFolder,
    })
  ) {
    throw new Error('La URL devuelta por Cloudinary no pertenece al cloud o carpeta esperados.');
  }

  return imageRecord;
}

export async function deleteCloudinaryImage(
  publicId: string,
  idToken: string
): Promise<DeleteImageResult> {
  const cleanId = publicId.trim();
  if (!cleanId) {
    return { deleted: false, error: 'La imagen no tiene public_id asociado.' };
  }
  if (!idToken) {
    return { deleted: false, error: 'Se requiere sesión de administrador.' };
  }

  try {
    const res = await fetch('/api/cloudinary/destroy', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify({ publicId: cleanId }),
    });

    const body = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      result?: string;
      error?: string;
      missingSecrets?: string[];
    };

    if (res.status === 503 && Array.isArray(body.missingSecrets)) {
      return {
        deleted: false,
        missingSecrets: body.missingSecrets,
        error: body.error ?? 'Faltan credenciales privadas de Cloudinary en el servidor.',
      };
    }

    if (!res.ok || !body.ok) {
      return {
        deleted: false,
        error: body.error ?? 'No se pudo eliminar la imagen en Cloudinary.',
      };
    }

    return { deleted: true };
  } catch {
    return {
      deleted: false,
      error: 'Error de red al eliminar la imagen en el servidor.',
    };
  }
}

export interface CloudinaryUrlOptions {
  trim?: boolean;
}

/**
 * Injects Cloudinary delivery optimizations (f_auto, q_auto, optional responsive width, optional e_trim).
 * Leaves non-Cloudinary HTTPS URLs untouched.
 */
export function buildCloudinaryUrl(
  url: string,
  width?: number,
  options?: CloudinaryUrlOptions
): string {
  if (
    !url ||
    !url.includes('res.cloudinary.com') ||
    !url.includes('/upload/') ||
    url.includes('e_gen_recolor')
  ) {
    return url;
  }

  const parts = url.split('/upload/');
  if (parts.length !== 2) return url;

  const [base, rest] = parts;
  const segments = rest.split('/');
  const firstSegment = segments[0] ?? '';
  const hasETrimPrefix = firstSegment === 'e_trim';
  const candidateSegment = hasETrimPrefix ? (segments[1] ?? '') : firstSegment;
  const hasTransforms =
    candidateSegment.includes('f_auto') ||
    candidateSegment.includes('q_auto') ||
    candidateSegment.includes('fl_preserve_transparency') ||
    candidateSegment.includes('e_trim') ||
    /^w_\d+/.test(candidateSegment);

  const scaleTransform = width
    ? `f_auto,q_auto,fl_preserve_transparency,w_${Math.round(width)},c_limit`
    : 'f_auto,q_auto,fl_preserve_transparency';
  const transform = options?.trim ? `e_trim/${scaleTransform}` : scaleTransform;

  if (hasTransforms) {
    const skipCount = hasETrimPrefix ? 2 : 1;
    const afterTransform = segments.slice(skipCount).join('/');
    return `${base}/upload/${transform}/${afterTransform}`;
  }

  if (hasETrimPrefix) {
    const afterTrim = segments.slice(1).join('/');
    return `${base}/upload/${transform}/${afterTrim}`;
  }

  return `${base}/upload/${transform}/${rest}`;
}

export function buildCloudinarySrcSet(
  url: string,
  widths: number[] = [360, 640, 960, 1280],
  options?: CloudinaryUrlOptions
): string | undefined {
  if (
    !url ||
    !url.includes('res.cloudinary.com') ||
    !url.includes('/upload/') ||
    url.includes('e_gen_recolor')
  ) {
    return undefined;
  }
  return widths.map((w) => `${buildCloudinaryUrl(url, w, options)} ${w}w`).join(', ');
}

const RECOLOR_COLOR_HEX_BY_KEY: Record<string, string> = Object.fromEntries(
  Object.entries(PRODUCT_COLOR_HEX).flatMap(([name, hex]) => {
    const cleanHex = hex.replace(/^#/, '');
    const lower = name.toLowerCase();
    const unaccented = lower.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    return lower === unaccented
      ? [[lower, cleanHex]]
      : [
          [lower, cleanHex],
          [unaccented, cleanHex],
        ];
  })
);

function resolveRecolorHex(colorNameOrHex: string): string {
  const raw = colorNameOrHex.trim();
  const normalized = raw.toLowerCase();
  const unaccented = normalized.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  if (RECOLOR_COLOR_HEX_BY_KEY[normalized]) {
    return RECOLOR_COLOR_HEX_BY_KEY[normalized];
  }
  if (RECOLOR_COLOR_HEX_BY_KEY[unaccented]) {
    return RECOLOR_COLOR_HEX_BY_KEY[unaccented];
  }
  return raw.replace(/^#/, '');
}

export function buildCloudinaryRecolorUrl(
  url: string,
  prompt: string,
  colorNameOrHex: string
): string {
  if (!url || !url.includes('res.cloudinary.com') || !url.includes('/upload/')) {
    return url;
  }
  const parts = url.split('/upload/');
  if (parts.length !== 2) return url;
  const [base, rest] = parts;
  const cleanPrompt = prompt.trim() || 'cooler body';
  const hexColor = resolveRecolorHex(colorNameOrHex);
  const transform = `b_white,f_jpg/e_gen_recolor:prompt_${encodeURIComponent(cleanPrompt)};to-color_${encodeURIComponent(hexColor)}/b_transparent,e_background_removal/f_png`;
  return `${base}/upload/${transform}/${rest}`;
}

