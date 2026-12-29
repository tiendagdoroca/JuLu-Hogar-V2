import crypto from 'node:crypto';

export const DEFAULT_CLOUDINARY_CLOUD_NAME = 'dm6vbfbnf';
export const DEFAULT_CLOUDINARY_UPLOAD_PRESET = 'images_JuLuprincipal';
export const DEFAULT_CLOUDINARY_ASSET_FOLDER = 'images_JuLuCargamarta';
export const MAX_CLOUDINARY_IMAGE_BYTES = 5 * 1024 * 1024; // 5 MB

export const ALLOWED_CLOUDINARY_MIME_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/avif',
  'image/gif',
]);

export const ALLOWED_CLOUDINARY_EXTENSIONS = new Set([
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

export interface CloudinaryServerConfig {
  cloudName: string;
  uploadPreset: string;
  assetFolder: string;
  apiKey: string;
  apiSecret: string;
  missingSecrets: ('CLOUDINARY_API_KEY' | 'CLOUDINARY_API_SECRET')[];
  signedReady: boolean;
}

export function getCloudinaryServerConfig(
  env: Record<string, string | undefined> = process.env
): CloudinaryServerConfig {
  const rawCloudName = (
    env.CLOUDINARY_CLOUD_NAME ||
    env.VITE_CLOUDINARY_CLOUD_NAME ||
    DEFAULT_CLOUDINARY_CLOUD_NAME
  ).trim();
  const cloudName = VALID_CLOUD_NAME_RE.test(rawCloudName)
    ? rawCloudName
    : DEFAULT_CLOUDINARY_CLOUD_NAME;

  const uploadPreset = (
    env.CLOUDINARY_UPLOAD_PRESET ||
    env.VITE_CLOUDINARY_UPLOAD_PRESET ||
    DEFAULT_CLOUDINARY_UPLOAD_PRESET
  ).trim();

  const assetFolder = (
    env.CLOUDINARY_ASSET_FOLDER ||
    env.VITE_CLOUDINARY_ASSET_FOLDER ||
    DEFAULT_CLOUDINARY_ASSET_FOLDER
  ).trim();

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

export function isValidPublicId(publicId: unknown): publicId is string {
  if (typeof publicId !== 'string') return false;
  const trimmed = publicId.trim();
  if (!VALID_PUBLIC_ID_RE.test(trimmed)) return false;
  if (trimmed.startsWith('/') || trimmed.endsWith('/')) return false;
  if (trimmed.includes('..') || trimmed.includes('//')) return false;
  return true;
}

export function isAllowedCloudinaryUrl(
  url: unknown,
  cloudName: string = DEFAULT_CLOUDINARY_CLOUD_NAME
): boolean {
  if (typeof url !== 'string') return false;
  try {
    const parsed = new URL(url.trim());
    if (parsed.protocol !== 'https:') return false;
    if (parsed.hostname !== 'res.cloudinary.com') return false;
    return parsed.pathname.startsWith(`/${cloudName}/image/upload/`);
  } catch {
    return false;
  }
}

export function signCloudinaryParams(
  params: Record<string, string | number | boolean | undefined | null>,
  apiSecret: string
): string {
  const toSign = Object.entries(params)
    .filter(([, value]) => value !== undefined && value !== null && String(value) !== '')
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, value]) => `${key}=${String(value)}`)
    .join('&');

  return crypto
    .createHash('sha1')
    .update(`${toSign}${apiSecret}`)
    .digest('hex');
}

export interface UploadMetadataValidation {
  valid: boolean;
  error?: string;
}

export function validateUploadMetadata(input: {
  mimeType?: unknown;
  filename?: unknown;
  bytes?: unknown;
}): UploadMetadataValidation {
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
