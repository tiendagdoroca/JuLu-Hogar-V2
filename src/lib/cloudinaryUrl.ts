export const DEFAULT_CLOUDINARY_CLOUD_NAME = 'dm6vbfbnf';
export const DEFAULT_CLOUDINARY_UPLOAD_PRESET = 'images_JuLuprincipal';
export const DEFAULT_CLOUDINARY_ASSET_FOLDER = 'images_JuLuCargamarta';

export const ALLOWED_CLOUDINARY_EXTENSIONS = new Set([
  '.jpg',
  '.jpeg',
  '.png',
  '.webp',
  '.avif',
  '.gif',
]);

const VALID_PUBLIC_ID_RE = /^[a-zA-Z0-9_./-]{1,300}$/;
const VALID_SEGMENT_RE = /^[a-zA-Z0-9_.-]+$/;
const CLOUDINARY_TRANSFORM_RE =
  /^(?:[a-z]{1,3}|fl|ar|ac|af|bo|co|cs|dl|dn|du|ef|eo|ki|pg|so|sp|vc|vs|dpr|fps)_[a-zA-Z0-9_.,:-]+$/;

export interface CloudinaryValidationOptions {
  cloudName?: string;
  assetFolder?: string;
  publicId?: string;
}

function normalizeFolder(folder: string | undefined): string {
  return (folder ?? DEFAULT_CLOUDINARY_ASSET_FOLDER).trim().replace(/^\/+|\/+$/g, '');
}

export function isValidPublicId(publicId: unknown): publicId is string {
  if (typeof publicId !== 'string') return false;
  const trimmed = publicId.trim();
  if (!VALID_PUBLIC_ID_RE.test(trimmed)) return false;
  if (trimmed.startsWith('/') || trimmed.endsWith('/')) return false;
  if (trimmed.includes('..') || trimmed.includes('//')) return false;
  return true;
}

export function isValidProductPublicId(
  publicId: unknown,
  assetFolder: string = DEFAULT_CLOUDINARY_ASSET_FOLDER
): publicId is string {
  if (!isValidPublicId(publicId)) return false;
  const trimmed = publicId.trim();
  if (trimmed.startsWith('.') || trimmed.endsWith('.')) return false;
  const cleanFolder = normalizeFolder(assetFolder);
  if (trimmed.includes('/')) {
    if (!cleanFolder) return false;
    if (!trimmed.startsWith(`${cleanFolder}/`)) return false;
    const remainder = trimmed.slice(cleanFolder.length + 1);
    if (!remainder || remainder === '.' || remainder === '..') return false;
  }
  return true;
}

function isTransformSegment(segment: string, cleanFolder: string): boolean {
  if (cleanFolder && segment === cleanFolder) return false;
  if (segment.includes(',') || segment.includes(':')) return true;
  return CLOUDINARY_TRANSFORM_RE.test(segment);
}

export function isAllowedCloudinaryUrl(
  url: unknown,
  cloudNameOrOptions: string | CloudinaryValidationOptions = DEFAULT_CLOUDINARY_CLOUD_NAME
): boolean {
  if (typeof url !== 'string') return false;
  const trimmed = url.trim();
  if (!trimmed || trimmed.length > 1000) return false;
  if (trimmed.includes('\\') || /[\s\u0000-\u001f]/.test(trimmed)) return false;
  if (/%2e|%2f|%5c/i.test(trimmed)) return false;

  const opts: CloudinaryValidationOptions =
    typeof cloudNameOrOptions === 'string'
      ? { cloudName: cloudNameOrOptions }
      : (cloudNameOrOptions ?? {});
  const cloudName = (opts.cloudName || DEFAULT_CLOUDINARY_CLOUD_NAME).trim();
  const cleanFolder = normalizeFolder(opts.assetFolder);
  if (!cloudName) return false;

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return false;
  }

  if (parsed.protocol !== 'https:') return false;
  if (parsed.hostname.toLowerCase() !== 'res.cloudinary.com') return false;
  if (parsed.port || parsed.username || parsed.password) return false;
  if (parsed.search || parsed.hash) return false;

  const prefix = `/${cloudName}/image/upload/`;
  if (!parsed.pathname.startsWith(prefix)) return false;

  const rest = parsed.pathname.slice(prefix.length);
  if (!rest || rest.startsWith('/') || rest.endsWith('/') || rest.includes('//') || rest.includes('..')) {
    return false;
  }

  const segments = rest.split('/');
  let lastVersionIdx = -1;
  for (let i = 0; i < segments.length; i++) {
    if (/^v\d+$/.test(segments[i])) {
      lastVersionIdx = i;
    }
  }

  let assetSegments: string[];
  if (lastVersionIdx >= 0) {
    assetSegments = segments.slice(lastVersionIdx + 1);
  } else {
    let startIdx = 0;
    while (startIdx < segments.length - 1 && isTransformSegment(segments[startIdx], cleanFolder)) {
      startIdx += 1;
    }
    assetSegments = segments.slice(startIdx);
  }

  if (assetSegments.length === 0) return false;

  for (const seg of assetSegments) {
    if (!VALID_SEGMENT_RE.test(seg) || seg === '.' || seg === '..') {
      return false;
    }
  }

  const lastSeg = assetSegments[assetSegments.length - 1];
  if (lastSeg.startsWith('.') || lastSeg.endsWith('.')) return false;

  const lastDot = lastSeg.lastIndexOf('.');
  if (lastDot >= 0) {
    const ext = lastSeg.slice(lastDot).toLowerCase();
    if (!ALLOWED_CLOUDINARY_EXTENSIONS.has(ext)) return false;
  }

  const baseName = lastDot >= 0 ? lastSeg.slice(0, lastDot) : lastSeg;
  if (!baseName) return false;

  const assetPathWithoutExt = [...assetSegments.slice(0, -1), baseName].join('/');

  if (assetSegments.length > 1) {
    if (!cleanFolder || !assetPathWithoutExt.startsWith(`${cleanFolder}/`)) {
      return false;
    }
  }

  if (typeof opts.publicId === 'string' && opts.publicId.trim() !== '') {
    if (!isValidProductPublicId(opts.publicId, cleanFolder)) return false;
    const cleanPid = opts.publicId.trim();
    const matchesExact = cleanPid === assetPathWithoutExt;
    const matchesFolderPrefixedPid =
      !assetPathWithoutExt.includes('/') &&
      Boolean(cleanFolder) &&
      cleanPid === `${cleanFolder}/${assetPathWithoutExt}`;
    const matchesFolderPrefixedUrl =
      !cleanPid.includes('/') &&
      Boolean(cleanFolder) &&
      assetPathWithoutExt === `${cleanFolder}/${cleanPid}`;

    if (!matchesExact && !matchesFolderPrefixedPid && !matchesFolderPrefixedUrl) {
      return false;
    }
  }

  return true;
}

export function isAllowedProductImageRecord(
  entry: unknown,
  options: Omit<CloudinaryValidationOptions, 'publicId'> = {}
): entry is { secureUrl: string; publicId: string } {
  if (!entry || typeof entry !== 'object') return false;
  const candidate = entry as { secureUrl?: unknown; publicId?: unknown };
  if (typeof candidate.secureUrl !== 'string') return false;
  const publicId = typeof candidate.publicId === 'string' ? candidate.publicId.trim() : '';
  if (publicId.length > 300) return false;

  return isAllowedCloudinaryUrl(candidate.secureUrl, {
    cloudName: options.cloudName,
    assetFolder: options.assetFolder,
    publicId,
  });
}

export interface SanitizeProductImagesOptions extends Omit<CloudinaryValidationOptions, 'publicId'> {
  maxImages?: number;
  maxUrlLength?: number;
  maxPublicIdLength?: number;
}

export function sanitizeAndValidateProductImages(
  images: unknown,
  options: SanitizeProductImagesOptions = {}
): { secureUrl: string; publicId: string }[] {
  if (!Array.isArray(images)) return [];
  const maxImages = options.maxImages ?? 12;
  const maxUrlLength = options.maxUrlLength ?? 1000;
  const maxPublicIdLength = options.maxPublicIdLength ?? 300;
  const cloudName = options.cloudName ?? DEFAULT_CLOUDINARY_CLOUD_NAME;
  const assetFolder = options.assetFolder ?? DEFAULT_CLOUDINARY_ASSET_FOLDER;

  const result: { secureUrl: string; publicId: string }[] = [];
  for (const img of images.slice(0, maxImages)) {
    if (!isAllowedProductImageRecord(img, { cloudName, assetFolder })) {
      throw new Error(
        'Las imágenes del producto deben pertenecer al cloud y carpeta de Cloudinary configurados.'
      );
    }
    const rawUrl = img.secureUrl.trim();
    const rawPid = (img.publicId ?? '').trim();
    if (rawUrl.length > maxUrlLength || rawPid.length > maxPublicIdLength) {
      throw new Error(
        'Una de las imágenes del producto supera el largo máximo permitido.'
      );
    }
    result.push({
      secureUrl: rawUrl,
      publicId: rawPid,
    });
  }
  return result;
}

