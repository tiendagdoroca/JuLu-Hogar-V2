import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  buildSecurityHeaders,
  createInMemoryRateLimiter,
  createSecurityHeadersMiddleware,
  resolveRateLimitClientKey,
  type RateLimitResponse,
} from './securityMiddleware.ts';

function createMockResponse() {
  const headers = new Map<string, string>();
  let statusCode = 200;
  let body: unknown = undefined;

  const res: RateLimitResponse = {
    setHeader(name: string, value: string) {
      headers.set(name.toLowerCase(), value);
      return res;
    },
    status(code: number) {
      statusCode = code;
      return res;
    },
    json(payload: unknown) {
      body = payload;
      return res;
    },
  };

  return {
    res,
    headers,
    getStatus: () => statusCode,
    getBody: () => body,
  };
}

describe('Security headers middleware', () => {
  it('returns strict CSP and DENY framing headers for API routes', () => {
    const apiHeaders = buildSecurityHeaders({ isProd: true, isApi: true });
    assert.equal(apiHeaders['X-Content-Type-Options'], 'nosniff');
    assert.equal(apiHeaders['X-Frame-Options'], 'DENY');
    assert.equal(apiHeaders['Referrer-Policy'], 'strict-origin-when-cross-origin');
    assert.equal(apiHeaders['Cross-Origin-Opener-Policy'], 'same-origin-allow-popups');
    assert.match(apiHeaders['Permissions-Policy'], /geolocation=\(self\)/);
    assert.match(apiHeaders['Content-Security-Policy'], /default-src 'none'/);
    assert.match(apiHeaders['Content-Security-Policy'], /frame-ancestors 'none'/);
    assert.equal(apiHeaders['Strict-Transport-Security'], undefined);
  });

  it('allows required app origins, popup sign-in, and AI Studio iframe framing for document routes', () => {
    const devHeaders = buildSecurityHeaders({ isProd: false, isApi: false });
    assert.equal(devHeaders['X-Content-Type-Options'], 'nosniff');
    assert.equal(devHeaders['X-Frame-Options'], 'SAMEORIGIN');
    assert.equal(devHeaders['Cross-Origin-Opener-Policy'], 'same-origin-allow-popups');
    assert.match(devHeaders['Permissions-Policy'], /geolocation=\(self\)/);
    assert.match(devHeaders['Content-Security-Policy'], /fonts\.googleapis\.com/);
    assert.match(devHeaders['Content-Security-Policy'], /res\.cloudinary\.com/);
    assert.match(devHeaders['Content-Security-Policy'], /api\.cloudinary\.com/);
    assert.match(devHeaders['Content-Security-Policy'], /firestore\.googleapis\.com/);
    assert.match(devHeaders['Content-Security-Policy'], /accounts\.google\.com/);
    assert.match(devHeaders['Content-Security-Policy'], /frame-ancestors 'self' https:\/\/aistudio\.google\.com/);
    assert.match(devHeaders['Content-Security-Policy'], /ws:/);
    assert.equal(devHeaders['Strict-Transport-Security'], undefined);

    const prodHeaders = buildSecurityHeaders({ isProd: true, isApi: false });
    assert.match(prodHeaders['Permissions-Policy'], /geolocation=\(self\)/);
    assert.match(prodHeaders['Strict-Transport-Security'], /max-age=31536000/);
    assert.equal(prodHeaders['Content-Security-Policy'].includes('ws: '), false);
  });

  it('applies API or document headers automatically based on request path', () => {
    const middleware = createSecurityHeadersMiddleware(false);

    const apiMock = createMockResponse();
    let apiNext = false;
    middleware({ path: '/api/orders/validate' }, apiMock.res, () => {
      apiNext = true;
    });
    assert.equal(apiNext, true);
    assert.equal(apiMock.headers.get('x-frame-options'), 'DENY');

    const docMock = createMockResponse();
    let docNext = false;
    middleware({ path: '/' }, docMock.res, () => {
      docNext = true;
    });
    assert.equal(docNext, true);
    assert.equal(docMock.headers.get('x-frame-options'), 'SAMEORIGIN');
  });
});

describe('In-memory rate limiter middleware', () => {
  it('allows requests within the limit, blocks excess with 429 + Retry-After, and resets after window', () => {
    let clock = 1_000_000;
    const limiter = createInMemoryRateLimiter({
      name: 'orders-validate',
      windowMs: 60_000,
      maxRequests: 2,
      message: 'Demasiadas solicitudes.',
      now: () => clock,
    });

    const req = { ip: '203.0.113.10', headers: {} };

    const first = createMockResponse();
    let called1 = false;
    limiter(req, first.res, () => {
      called1 = true;
    });
    assert.equal(called1, true);
    assert.equal(first.headers.get('x-ratelimit-limit'), '2');
    assert.equal(first.headers.get('x-ratelimit-remaining'), '1');

    const second = createMockResponse();
    let called2 = false;
    limiter(req, second.res, () => {
      called2 = true;
    });
    assert.equal(called2, true);
    assert.equal(second.headers.get('x-ratelimit-remaining'), '0');

    const blocked = createMockResponse();
    let called3 = false;
    limiter(req, blocked.res, () => {
      called3 = true;
    });
    assert.equal(called3, false);
    assert.equal(blocked.getStatus(), 429);
    assert.equal(blocked.headers.get('retry-after'), '60');
    assert.deepEqual(blocked.getBody(), {
      error: 'Demasiadas solicitudes.',
      retryAfterSeconds: 60,
    });

    // Different IP gets its own independent bucket.
    const other = createMockResponse();
    let otherCalled = false;
    limiter({ ip: '203.0.113.20', headers: {} }, other.res, () => {
      otherCalled = true;
    });
    assert.equal(otherCalled, true);

    // After window elapses, original IP is allowed again.
    clock += 60_001;
    const afterReset = createMockResponse();
    let resetCalled = false;
    limiter(req, afterReset.res, () => {
      resetCalled = true;
    });
    assert.equal(resetCalled, true);
    assert.equal(afterReset.headers.get('x-ratelimit-remaining'), '1');
  });

  it('bounds memory by pruning expired buckets and capping maxEntries', () => {
    let clock = 10_000;
    const limiter = createInMemoryRateLimiter({
      name: 'auth',
      windowMs: 1_000,
      maxRequests: 5,
      message: 'Límite alcanzado.',
      maxEntries: 3,
      now: () => clock,
    });

    for (let i = 1; i <= 5; i += 1) {
      const m = createMockResponse();
      limiter({ ip: `198.51.100.${i}`, headers: {} }, m.res, () => {});
    }
    assert.equal(limiter.getBucketCount(), 3);

    clock += 2_000;
    const m = createMockResponse();
    limiter({ ip: '198.51.100.99', headers: {} }, m.res, () => {});
    assert.equal(limiter.getBucketCount(), 1);
  });

  it('normalizes client key safely from ip or socket address', () => {
    assert.equal(resolveRateLimitClientKey({ ip: ' 192.0.2.5 ', headers: {} }), '192.0.2.5');
    assert.equal(
      resolveRateLimitClientKey({ headers: {}, socket: { remoteAddress: '::1' } }),
      '::1'
    );
    assert.equal(resolveRateLimitClientKey({ headers: {} }), 'unknown');
  });
});
