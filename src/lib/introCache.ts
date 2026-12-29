import { isValidHttpsUrl, normalizeHex } from './format';

export interface IntroCacheSnapshot {
  themeColor: string;
  imageUrl?: string;
  viewUrls?: string[];
  spinFrameUrls?: string[];
  alt?: string;
}

const INTRO_CACHE_KEY = 'julu_intro_cache_v1';

export const DEFAULT_INTRO_SNAPSHOT: IntroCacheSnapshot = {
  themeColor: '#2C3E2E',
};

function sanitizeUrlList(value: unknown, max: number): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const cleaned = value
    .filter((u): u is string => typeof u === 'string' && isValidHttpsUrl(u))
    .slice(0, max);
  return cleaned.length > 0 ? cleaned : undefined;
}

export function readIntroCache(): IntroCacheSnapshot {
  try {
    const raw = window.localStorage.getItem(INTRO_CACHE_KEY);
    if (!raw) return DEFAULT_INTRO_SNAPSHOT;
    const parsed = JSON.parse(raw) as Partial<IntroCacheSnapshot>;
    const themeColor = normalizeHex(
      typeof parsed.themeColor === 'string' ? parsed.themeColor : '#2C3E2E',
      '#2C3E2E'
    );
    const imageUrl =
      typeof parsed.imageUrl === 'string' && isValidHttpsUrl(parsed.imageUrl)
        ? parsed.imageUrl
        : undefined;
    const viewUrls = sanitizeUrlList(parsed.viewUrls, 12);
    const spinFrameUrls = sanitizeUrlList(parsed.spinFrameUrls, 36);
    const alt = typeof parsed.alt === 'string' ? parsed.alt.slice(0, 120) : undefined;
    return { themeColor, imageUrl, viewUrls, spinFrameUrls, alt };
  } catch {
    return DEFAULT_INTRO_SNAPSHOT;
  }
}

export function saveIntroCache(snapshot: IntroCacheSnapshot): void {
  try {
    const payload: IntroCacheSnapshot = {
      themeColor: normalizeHex(snapshot.themeColor, '#2C3E2E'),
      imageUrl:
        snapshot.imageUrl && isValidHttpsUrl(snapshot.imageUrl)
          ? snapshot.imageUrl
          : undefined,
      viewUrls: sanitizeUrlList(snapshot.viewUrls, 12),
      spinFrameUrls: sanitizeUrlList(snapshot.spinFrameUrls, 36),
      alt: snapshot.alt ? snapshot.alt.slice(0, 120) : undefined,
    };
    window.localStorage.setItem(INTRO_CACHE_KEY, JSON.stringify(payload));
  } catch {
    // Ignore storage quota or private browsing errors
  }
}
