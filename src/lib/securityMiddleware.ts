export interface HeaderTargetResponse {
  setHeader(name: string, value: string): unknown;
}

export interface RateLimitRequest {
  ip?: string;
  headers: Record<string, string | string[] | undefined>;
  socket?: { remoteAddress?: string };
}

export interface RateLimitResponse extends HeaderTargetResponse {
  status(code: number): RateLimitResponse;
  json(body: unknown): unknown;
}

export type RateLimitNext = () => void;

export interface SecurityHeadersOptions {
  isProd: boolean;
  isApi: boolean;
}

const FIREBASE_AUTH_ORIGINS = [
  'https://accounts.google.com',
  'https://apis.google.com',
  'https://www.gstatic.com',
  'https://*.firebaseapp.com',
];

const APP_CONNECT_ORIGINS = [
  "'self'",
  'https://res.cloudinary.com',
  'https://api.cloudinary.com',
  'https://firestore.googleapis.com',
  'https://identitytoolkit.googleapis.com',
  'https://securetoken.googleapis.com',
  'https://*.googleapis.com',
  'https://*.firebaseio.com',
  'wss://*.firebaseio.com',
  'https://*.firebaseapp.com',
];

const DOCUMENT_FRAME_ANCESTORS = [
  "'self'",
  'https://aistudio.google.com',
  'https://ai.studio',
  'https://*.google.com',
];

/**
 * Builds standard HTTP security headers for Express responses.
 * - API responses receive a strict `default-src 'none'` CSP and `X-Frame-Options: DENY`.
 * - Document responses allow the app's required origins (Google Fonts, Firebase Auth/Firestore,
 *   Cloudinary) and allow framing by AI Studio preview hosts via `frame-ancestors`, which takes
 *   precedence over `X-Frame-Options` in modern browsers.
 */
export function buildSecurityHeaders(options: SecurityHeadersOptions): Record<string, string> {
  const baseHeaders: Record<string, string> = {
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'X-DNS-Prefetch-Control': 'off',
    'X-Permitted-Cross-Domain-Policies': 'none',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=(self), payment=(), usb=()',
    'Cross-Origin-Opener-Policy': 'same-origin-allow-popups',
  };

  if (options.isApi) {
    return {
      ...baseHeaders,
      'X-Frame-Options': 'DENY',
      'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'; base-uri 'none'",
    };
  }

  const connectSrc = options.isProd
    ? APP_CONNECT_ORIGINS.join(' ')
    : [...APP_CONNECT_ORIGINS, 'ws:', 'wss:'].join(' ');

  const cspDirectives = [
    "default-src 'self'",
    "script-src 'self' 'unsafe-inline' https://apis.google.com https://www.gstatic.com",
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' data: https://fonts.gstatic.com",
    "img-src 'self' data: blob: https://res.cloudinary.com https://lh3.googleusercontent.com https://*.googleusercontent.com",
    `connect-src ${connectSrc}`,
    `frame-src 'self' ${FIREBASE_AUTH_ORIGINS.filter((o) => o !== 'https://apis.google.com' && o !== 'https://www.gstatic.com').join(' ')}`,
    `frame-ancestors ${DOCUMENT_FRAME_ANCESTORS.join(' ')}`,
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
  ];

  const headers: Record<string, string> = {
    ...baseHeaders,
    // Modern browsers enforce CSP `frame-ancestors` over `X-Frame-Options`.
    'X-Frame-Options': 'SAMEORIGIN',
    'Content-Security-Policy': cspDirectives.join('; '),
  };

  if (options.isProd) {
    headers['Strict-Transport-Security'] = 'max-age=31536000; includeSubDomains';
  }

  return headers;
}

export function createSecurityHeadersMiddleware(isProd: boolean) {
  const apiHeaders = buildSecurityHeaders({ isProd, isApi: true });
  const docHeaders = buildSecurityHeaders({ isProd, isApi: false });

  return function securityHeadersMiddleware(
    req: { path?: string; originalUrl?: string },
    res: HeaderTargetResponse,
    next: RateLimitNext
  ): void {
    const pathname = req.path ?? req.originalUrl ?? '';
    const isApi = pathname === '/api' || pathname.startsWith('/api/');
    const headers = isApi ? apiHeaders : docHeaders;
    for (const [name, value] of Object.entries(headers)) {
      res.setHeader(name, value);
    }
    next();
  };
}

export interface RateLimiterOptions {
  /** Unique bucket label so different route groups do not share counters. */
  name: string;
  /** Time window in milliseconds. */
  windowMs: number;
  /** Maximum requests allowed per client key inside a single window. */
  maxRequests: number;
  /** Spanish error message returned when the limit is exceeded. */
  message: string;
  /** Maximum number of distinct keys retained in memory (prevents unbounded growth). */
  maxEntries?: number;
  /** Injectable clock for deterministic unit tests. */
  now?: () => number;
}

interface RateLimitBucket {
  count: number;
  resetAt: number;
}

/**
 * Extracts a normalized client identifier for rate limiting.
 * Relies on Express's resolved `req.ip` (which respects `trust proxy`) and falls back to the socket address.
 */
export function resolveRateLimitClientKey(req: RateLimitRequest): string {
  const candidate =
    (typeof req.ip === 'string' && req.ip.trim()) ||
    (typeof req.socket?.remoteAddress === 'string' && req.socket.remoteAddress.trim()) ||
    'unknown';
  return candidate.slice(0, 128);
}

/**
 * Lightweight, dependency-free fixed-window in-memory rate limiter middleware.
 * Automatically prunes expired buckets and caps map size to bound memory consumption.
 */
export function createInMemoryRateLimiter(options: RateLimiterOptions) {
  const {
    name,
    windowMs,
    maxRequests,
    message,
    maxEntries = 10_000,
    now = () => Date.now(),
  } = options;

  const buckets = new Map<string, RateLimitBucket>();
  let nextPruneAt = now() + windowMs;

  function pruneExpired(currentMs: number): void {
    for (const [key, bucket] of buckets) {
      if (bucket.resetAt <= currentMs) {
        buckets.delete(key);
      }
    }
    nextPruneAt = currentMs + windowMs;
  }

  function middleware(req: RateLimitRequest, res: RateLimitResponse, next: RateLimitNext): void {
    const currentMs = now();
    if (currentMs >= nextPruneAt || buckets.size >= maxEntries) {
      pruneExpired(currentMs);
    }

    const clientKey = `${name}:${resolveRateLimitClientKey(req)}`;
    let bucket = buckets.get(clientKey);

    if (!bucket || bucket.resetAt <= currentMs) {
      if (!bucket && buckets.size >= maxEntries) {
        // Evict the oldest inserted key to keep memory strictly bounded under high cardinality.
        const oldestKey = buckets.keys().next().value;
        if (oldestKey !== undefined) {
          buckets.delete(oldestKey);
        }
      }
      bucket = { count: 1, resetAt: currentMs + windowMs };
      buckets.set(clientKey, bucket);
    } else {
      bucket.count += 1;
    }

    const remaining = Math.max(0, maxRequests - bucket.count);
    const resetSeconds = Math.max(1, Math.ceil((bucket.resetAt - currentMs) / 1000));

    res.setHeader('X-RateLimit-Limit', String(maxRequests));
    res.setHeader('X-RateLimit-Remaining', String(remaining));
    res.setHeader('X-RateLimit-Reset', String(Math.ceil(bucket.resetAt / 1000)));

    if (bucket.count > maxRequests) {
      res.setHeader('Retry-After', String(resetSeconds));
      res.status(429).json({
        error: message,
        retryAfterSeconds: resetSeconds,
      });
      return;
    }

    next();
  }

  return Object.assign(middleware, {
    /** Exposed for tests to inspect current tracked bucket count without mutating state. */
    getBucketCount: () => buckets.size,
  });
}
