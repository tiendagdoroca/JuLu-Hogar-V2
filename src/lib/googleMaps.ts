const MAX_GOOGLE_MAPS_URL_LENGTH = 1000;

const MAPS_PATH_HOSTS = new Set([
  'google.com',
  'www.google.com',
  'google.com.ar',
  'www.google.com.ar',
]);

/**
 * Validates that a URL is an HTTPS Google Maps link up to 1000 characters.
 * Pure helper with no browser dependencies so it can run on both client and server.
 */
export function isValidGoogleMapsUrl(value: string): boolean {
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > MAX_GOOGLE_MAPS_URL_LENGTH) return false;

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return false;
  }

  if (parsed.protocol !== 'https:') return false;
  if (parsed.username || parsed.password || parsed.port) return false;

  const host = parsed.hostname.toLowerCase();
  const pathname = parsed.pathname;

  if (MAPS_PATH_HOSTS.has(host)) {
    return pathname === '/maps' || pathname.startsWith('/maps/');
  }

  if (host === 'maps.google.com') {
    return true;
  }

  if (host === 'maps.app.goo.gl') {
    return pathname.length > 1;
  }

  if (host === 'goo.gl') {
    return pathname.startsWith('/maps/') && pathname.length > '/maps/'.length;
  }

  return false;
}
