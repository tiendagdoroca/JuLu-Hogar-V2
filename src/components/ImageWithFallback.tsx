import { useCallback, useEffect, useRef, useState } from 'react';
import { buildCloudinarySrcSet, buildCloudinaryUrl } from '../lib/cloudinary';
import { hexToRgba, normalizeHex } from '../lib/format';
import {
  ChasingSquaresLoader,
  type ChasingSquaresSize,
  type ChasingSquaresTone,
} from './ChasingSquaresLoader';

interface ImageWithFallbackProps {
  src?: string;
  alt: string;
  themeColor?: string;
  className?: string;
  imgClassName?: string;
  eager?: boolean;
  responsiveSizes?: string;
  defaultWidth?: number;
  variant?: 'cream' | 'dark' | 'transparent';
  shadow?: 'none' | 'sm' | 'md' | 'lg';
  loaderTone?: ChasingSquaresTone;
  loaderSize?: ChasingSquaresSize;
  showLoader?: boolean;
  revealImage?: boolean;
  crossfadeMs?: number;
  deferShadow?: boolean;
  shadowFadeMs?: number;
  allowOverflow?: boolean;
  trim?: boolean;
}

const RETRY_DELAYS_MS = [1000, 3000, 6000] as const;
const PROCESSING_423_RETRY_DELAYS_MS = [4000, 4000, 5000, 5000, 6000, 6000, 8000] as const;

function isCloudinaryProcessingUrl(url: string | undefined): boolean {
  if (!url) return false;
  return (
    url.includes('res.cloudinary.com') &&
    (url.includes('e_gen_recolor') || url.includes('e_background_removal'))
  );
}

const SHADOW_PRESETS: Record<'sm' | 'md' | 'lg', { className: string; background: string; opacity: number }> = {
  sm: {
    className: 'bottom-[3%] w-[68%] h-2.5',
    opacity: 0.7,
    background:
      'radial-gradient(ellipse at center, rgba(0,0,0,0.32) 0%, rgba(0,0,0,0.10) 52%, transparent 78%)',
  },
  md: {
    className: 'bottom-[2%] w-[72%] h-4',
    opacity: 0.75,
    background:
      'radial-gradient(ellipse at center, rgba(0,0,0,0.34) 0%, rgba(0,0,0,0.12) 48%, transparent 76%)',
  },
  lg: {
    className: 'bottom-[1%] w-[74%] h-7',
    opacity: 0.85,
    background:
      'radial-gradient(ellipse at center, rgba(0,0,0,0.38) 0%, rgba(0,0,0,0.14) 48%, transparent 76%)',
  },
};

const loadedImageUrls = new Set<string>();

export function markImageUrlLoaded(
  src: string | undefined,
  defaultWidth: number,
  trim = false
): void {
  if (!src || !src.startsWith('https://')) return;
  loadedImageUrls.add(buildCloudinaryUrl(src, defaultWidth, { trim }));
}

function appendRetryParam(url: string, nonce: number): string {
  if (nonce <= 0) return url;
  const separator = url.includes('?') ? '&' : '?';
  return `${url}${separator}r=${nonce}`;
}

export function ImageWithFallback({
  src,
  alt,
  themeColor = '#2C3E2E',
  className = '',
  imgClassName = 'w-full h-full object-contain',
  eager = false,
  responsiveSizes = '(max-width: 640px) 50vw, (max-width: 1024px) 33vw, 420px',
  defaultWidth = 800,
  variant = 'cream',
  shadow = 'none',
  loaderTone,
  loaderSize = 'auto',
  showLoader = true,
  revealImage = true,
  crossfadeMs = 300,
  deferShadow = false,
  shadowFadeMs = 300,
  allowOverflow = true,
  trim = false,
}: ImageWithFallbackProps) {
  const safeColor = normalizeHex(themeColor);
  const resolvedTone: ChasingSquaresTone =
    loaderTone ?? (variant === 'dark' ? 'dark' : 'cream');

  const isCompactThumb = defaultWidth <= 260;

  const baseCacheKey =
    src && src.startsWith('https://') ? buildCloudinaryUrl(src, defaultWidth, { trim }) : '';
  const isCachedInitially = Boolean(baseCacheKey && loadedImageUrls.has(baseCacheKey));

  const [status, setStatus] = useState<'loading' | 'loaded' | 'retrying' | 'failed'>(() =>
    isCachedInitially ? 'loaded' : 'loading'
  );
  const [skipFade, setSkipFade] = useState<boolean>(() => isCachedInitially);
  const [retryCount, setRetryCount] = useState(0);
  const [retryNonce, setRetryNonce] = useState(0);
  const [shadowReady, setShadowReady] = useState<boolean>(
    () => !deferShadow || isCachedInitially
  );

  const imgRef = useRef<HTMLImageElement | null>(null);
  const retryTimerRef = useRef<number | null>(null);
  const isMountedRef = useRef(true);
  const activeSrcRef = useRef<string | undefined>(src);
  activeSrcRef.current = src;

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      if (retryTimerRef.current !== null) {
        window.clearTimeout(retryTimerRef.current);
        retryTimerRef.current = null;
      }
    };
  }, []);

  const clearRetryTimer = useCallback(() => {
    if (retryTimerRef.current !== null) {
      window.clearTimeout(retryTimerRef.current);
      retryTimerRef.current = null;
    }
  }, []);

  const markDecodedLoaded = useCallback((expectedSrc: string | undefined) => {
    const img = imgRef.current;
    if (!img || !expectedSrc) return;
    const cacheKey = buildCloudinaryUrl(expectedSrc, defaultWidth, { trim });
    const finish = () => {
      loadedImageUrls.add(cacheKey);
      if (!isMountedRef.current || activeSrcRef.current !== expectedSrc) return;
      clearRetryTimer();
      setStatus('loaded');
    };
    if (loadedImageUrls.has(cacheKey)) {
      finish();
      return;
    }
    if (typeof img.decode === 'function') {
      img.decode().then(finish, finish);
    } else {
      finish();
    }
  }, [clearRetryTimer, defaultWidth, trim]);

  // Reset state whenever src changes, but skip loader/fade if already loaded
  useEffect(() => {
    clearRetryTimer();
    setRetryCount(0);
    setRetryNonce(0);

    const nextCacheKey =
      src && src.startsWith('https://') ? buildCloudinaryUrl(src, defaultWidth, { trim }) : '';
    if (nextCacheKey && loadedImageUrls.has(nextCacheKey)) {
      setSkipFade(true);
      setStatus('loaded');
      setShadowReady(true);
      return clearRetryTimer;
    }

    setSkipFade(false);
    setStatus('loading');

    const img = imgRef.current;
    if (img && src && src.startsWith('https://') && img.complete && img.naturalWidth > 0) {
      markDecodedLoaded(src);
    }

    return clearRetryTimer;
  }, [clearRetryTimer, defaultWidth, markDecodedLoaded, src, trim]);

  const triggerManualRetry = useCallback(() => {
    if (!isMountedRef.current) return;
    clearRetryTimer();
    setRetryCount(0);
    setRetryNonce((n) => n + 1);
    setStatus('loading');
  }, [clearRetryTimer]);

  // Automatically retry when connectivity returns
  useEffect(() => {
    const onOnline = () => {
      if (src && src.startsWith('https://') && (status === 'failed' || status === 'retrying')) {
        triggerManualRetry();
      }
    };
    window.addEventListener('online', onOnline);
    return () => window.removeEventListener('online', onOnline);
  }, [src, status, triggerManualRetry]);

  const scheduleRetry = useCallback(
    (delays: readonly number[], attempt: number) => {
      if (!isMountedRef.current) return;
      clearRetryTimer();
      if (attempt < delays.length) {
        const delay = delays[attempt];
        setStatus('retrying');
        retryTimerRef.current = window.setTimeout(() => {
          if (!isMountedRef.current) return;
          setRetryCount(attempt + 1);
          setRetryNonce((prev) => prev + 1);
          setStatus('loading');
        }, delay);
      } else {
        setStatus('failed');
      }
    },
    [clearRetryTimer]
  );

  const handleLoad = () => {
    if (!isMountedRef.current) return;
    markDecodedLoaded(src);
  };

  const handleError = () => {
    if (!isMountedRef.current) return;
    clearRetryTimer();
    const expectedSrc = src;

    if (expectedSrc && isCloudinaryProcessingUrl(expectedSrc)) {
      setStatus('retrying');
      void fetch(expectedSrc, { method: 'HEAD', mode: 'cors', cache: 'no-store' })
        .then((res) => {
          if (!isMountedRef.current || activeSrcRef.current !== expectedSrc) return;
          if (res.status === 423) {
            scheduleRetry(PROCESSING_423_RETRY_DELAYS_MS, retryCount);
          } else if (res.ok && retryCount < PROCESSING_423_RETRY_DELAYS_MS.length) {
            // Ready now: reload the clean URL once, strictly bounded by retryCount.
            setRetryCount((prev) => prev + 1);
            setRetryNonce((prev) => prev + 1);
            setStatus('loading');
          } else {
            scheduleRetry(RETRY_DELAYS_MS, retryCount);
          }
        })
        .catch(() => {
          if (!isMountedRef.current || activeSrcRef.current !== expectedSrc) return;
          scheduleRetry(RETRY_DELAYS_MS, retryCount);
        });
      return;
    }

    scheduleRetry(RETRY_DELAYS_MS, retryCount);
  };

  const isTransparent = variant === 'transparent';
  const hasValidUrl = Boolean(src && src.startsWith('https://'));

  // Missing image URL: static paused loader (replaces legacy Package icon)
  if (!hasValidUrl) {
    const bgStyle =
      variant === 'dark'
        ? {
            background: `radial-gradient(circle at 50% 42%, ${hexToRgba(safeColor, 0.36)}, rgba(17, 20, 18, 0.92) 78%)`,
          }
        : variant === 'transparent'
          ? { background: 'transparent' }
          : {
              background: `radial-gradient(circle at 50% 45%, ${hexToRgba(safeColor, 0.14)}, #F4F5EC 82%)`,
            };

    return (
      <div
        className={`relative flex items-center justify-center select-none ${className}`}
        style={bgStyle}
        role="img"
        aria-label={alt}
      >
        <div
          className={`absolute inset-0 flex items-center justify-center transition-opacity ease-out ${
            showLoader ? 'opacity-100' : 'opacity-0 pointer-events-none'
          }`}
          style={{ transitionDuration: `${crossfadeMs}ms` }}
        >
          <ChasingSquaresLoader tone={resolvedTone} size={loaderSize} paused label={alt} />
        </div>
      </div>
    );
  }

  const baseOptimized = buildCloudinaryUrl(src!, defaultWidth, { trim });
  const effectiveSrc = isCloudinaryProcessingUrl(src)
    ? baseOptimized
    : appendRetryParam(baseOptimized, retryNonce);
  const srcSet = retryNonce === 0 ? buildCloudinarySrcSet(src!, undefined, { trim }) : undefined;
  const shadowPreset = shadow !== 'none' ? SHADOW_PRESETS[shadow] : null;
  const isLoaded = status === 'loaded';
  const isFailed = status === 'failed';
  const shouldShowImage = isLoaded && revealImage;
  const loaderVisible = showLoader && !shouldShowImage;
  const shouldShowShadow = shouldShowImage && (skipFade || !deferShadow || shadowReady);
  const effectiveCrossfadeMs = skipFade ? 0 : crossfadeMs;
  const shouldHintOpacity = !skipFade && !shouldShowImage;

  useEffect(() => {
    if (!deferShadow || skipFade) {
      setShadowReady(true);
      return;
    }
    if (!shouldShowImage) {
      setShadowReady(false);
      return;
    }
    // Safety fallback only if browser skips transitionend (e.g. background tab); primary trigger is img onTransitionEnd
    const safetyTimer = window.setTimeout(() => {
      setShadowReady(true);
    }, crossfadeMs + 150);
    return () => window.clearTimeout(safetyTimer);
  }, [crossfadeMs, deferShadow, shouldShowImage, skipFade]);

  const retryTextColor =
    resolvedTone === 'theme'
      ? 'var(--theme-muted, rgba(251,251,247,0.85))'
      : resolvedTone === 'dark'
        ? '#A1A8A3'
        : '#566057';

  return (
    <div
      className={`relative w-full h-full min-w-0 max-w-full max-h-full ${
        isTransparent && allowOverflow ? 'overflow-visible bg-transparent' : isTransparent ? 'overflow-hidden bg-transparent' : 'overflow-hidden'
      } ${className}`}
    >
      {/* Separate elliptical shadow (fades in only after the image finishes appearing when deferShadow is enabled) */}
      {shadowPreset && (
        <div
          aria-hidden="true"
          className={`pointer-events-none absolute left-1/2 -translate-x-1/2 rounded-full transition-opacity ease-out ${shadowPreset.className}`}
          style={{
            background: shadowPreset.background,
            opacity: shouldShowShadow ? shadowPreset.opacity : 0,
            transitionDuration: `${skipFade ? 0 : deferShadow ? shadowFadeMs : crossfadeMs}ms`,
            willChange: shouldHintOpacity || (deferShadow && !shadowReady) ? 'opacity' : undefined,
          }}
        />
      )}

      {/* Centered loader layer (crossfades out cleanly as the decoded image fades in) */}
      <div
        className={`absolute inset-0 z-20 flex items-center justify-center transition-opacity ease-out ${
          loaderVisible ? 'opacity-100' : 'opacity-0 pointer-events-none'
        }`}
        style={{
          transitionDuration: `${effectiveCrossfadeMs}ms`,
          willChange: shouldHintOpacity ? 'opacity' : undefined,
        }}
      >
        {isFailed ? (
          <button
            type="button"
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              triggerManualRetry();
            }}
            className="flex flex-col items-center justify-center gap-1.5 p-2 rounded-2xl text-center focus-visible:outline-2"
            aria-label={`Reintentar carga de ${alt}`}
          >
            <ChasingSquaresLoader
              tone={resolvedTone}
              size={isCompactThumb ? 'xs' : loaderSize}
              paused
              label="No se pudo cargar"
            />
            {!isCompactThumb && (
              <span
                className="text-[11px] font-semibold leading-tight"
                style={{ color: retryTextColor }}
              >
                Tocar para reintentar
              </span>
            )}
          </button>
        ) : (
          <ChasingSquaresLoader
            tone={resolvedTone}
            size={isCompactThumb ? 'xs' : loaderSize}
            label={`Cargando ${alt}`}
          />
        )}
      </div>

      <img
        ref={imgRef}
        key={`${src}-${retryNonce}`}
        src={effectiveSrc}
        srcSet={srcSet}
        sizes={srcSet ? responsiveSizes : undefined}
        alt={alt}
        draggable={false}
        referrerPolicy="no-referrer"
        loading={eager ? 'eager' : 'lazy'}
        decoding="async"
        onLoad={handleLoad}
        onError={handleError}
        onTransitionEnd={(e) => {
          if (
            e.target === e.currentTarget &&
            e.propertyName === 'opacity' &&
            deferShadow &&
            shouldShowImage
          ) {
            setShadowReady(true);
          }
        }}
        className={`absolute inset-0 z-10 transition-opacity ease-out ${
          shouldShowImage ? 'opacity-100' : 'opacity-0'
        } ${isTransparent ? 'bg-transparent' : ''} ${imgClassName}`}
        style={{
          transitionDuration: `${effectiveCrossfadeMs}ms`,
          willChange: shouldHintOpacity ? 'opacity' : undefined,
        }}
      />
    </div>
  );
}
