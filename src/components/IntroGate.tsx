import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { useReducedMotion } from 'framer-motion';
import { buildCloudinarySrcSet, buildCloudinaryUrl } from '../lib/cloudinary';
import { buildHeroProducts, clearLastHero, readLastHero } from '../lib/heroStorage';
import { readIntroCache, saveIntroCache, type IntroCacheSnapshot } from '../lib/introCache';
import { getPublicCategories, getPublicProducts, getPublicSettings } from '../services/storeService';
import { ADMIN_PATH } from '../types/store';
import { IntroReveal, type IntroStep } from './IntroReveal';

/**
 * Duración total del splash (en ms). Máximo 2000 ms.
 * - 0 -> 1400ms: fade + scale del logo "JU LU HOGAR" y llenado de línea de progreso.
 * - 1400 -> 1800ms: fade-out limpio del overlay.
 */
export const DURATION_MS = 1800;
const FADE_OUT_START_MS = 1400;
const REDUCED_DURATION_MS = 600;
const REDUCED_FADE_OUT_START_MS = 320;
const BACKGROUND_REPLAY_MS = 30_000;

export interface IntroState {
  active: boolean;
  step: IntroStep;
  durationMs: number;
  reducedMotion: boolean;
  integratedStorefront: boolean;
  preloadImage: (url?: string) => void;
}

const DEFAULT_INTRO_STATE: IntroState = {
  active: false,
  step: 4,
  durationMs: DURATION_MS,
  reducedMotion: false,
  integratedStorefront: false,
  preloadImage: () => {},
};

const IntroContext = createContext<IntroState>(DEFAULT_INTRO_STATE);

export function useIntroState(): IntroState {
  return useContext(IntroContext);
}

function shouldSkipIntro(
  pathname: string,
  search = typeof window !== 'undefined' ? window.location.search : ''
): boolean {
  if (
    pathname === ADMIN_PATH ||
    pathname.startsWith(`${ADMIN_PATH}/`) ||
    pathname === '/admin' ||
    pathname.startsWith('/admin/') ||
    pathname === '/mis-pedidos' ||
    pathname.startsWith('/mis-pedidos/')
  ) {
    return true;
  }
  try {
    return new URLSearchParams(search).get('autostart') === '1';
  } catch {
    return false;
  }
}

function isAdminPath(pathname: string): boolean {
  return shouldSkipIntro(pathname);
}

function isStorefrontPath(pathname: string): boolean {
  return pathname === '/' || pathname === '';
}

function removeBootOverlay(): void {
  const el = document.getElementById('intro-boot');
  if (el) {
    el.setAttribute('data-hidden', 'true');
  }
}

export function IntroGate({ children }: { children: ReactNode }) {
  const prefersReducedMotion = useReducedMotion() ?? false;
  const effectiveDurationMs = prefersReducedMotion ? REDUCED_DURATION_MS : DURATION_MS;

  const [snapshot, setSnapshot] = useState<IntroCacheSnapshot>(() => readIntroCache());
  const [pathname, setPathname] = useState<string>(() =>
    typeof window === 'undefined' ? '/' : window.location.pathname
  );
  const [isVisible, setIsVisible] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return !isAdminPath(window.location.pathname);
  });
  const [step, setStep] = useState<IntroStep>(1);

  const timersRef = useRef<number[]>([]);
  const runIdRef = useRef(0);
  const hiddenAtRef = useRef<number | null>(null);
  const preloadedUrlsRef = useRef<Set<string>>(new Set());

  const preloadImage = useCallback((url?: string) => {
    if (typeof window === 'undefined' || !url || !url.startsWith('https://')) return;
    const widthKey = window.innerWidth >= 1024 ? 960 : 760;
    const cacheKey = `${url}__${widthKey}__trim`;
    if (preloadedUrlsRef.current.has(cacheKey)) return;
    preloadedUrlsRef.current.add(cacheKey);

    const img = new window.Image();
    img.referrerPolicy = 'no-referrer';
    img.decoding = 'async';
    img.sizes = window.innerWidth >= 1024 ? '42vw' : '90vw';
    const srcSet = buildCloudinarySrcSet(url, undefined, { trim: true });
    if (srcSet) img.srcset = srcSet;
    img.src = buildCloudinaryUrl(url, widthKey, { trim: true });

    const decodeSafe = () => {
      if (typeof img.decode === 'function') {
        img.decode().catch(() => {});
      }
    };
    if (img.complete && img.naturalWidth > 0) {
      decodeSafe();
    } else {
      img.addEventListener('load', decodeSafe, { once: true });
    }
  }, []);

  const clearTimers = useCallback(() => {
    for (const id of timersRef.current) {
      window.clearTimeout(id);
    }
    timersRef.current = [];
  }, []);

  const dismissIntro = useCallback(() => {
    runIdRef.current += 1;
    clearTimers();
    removeBootOverlay();
    setStep(4);
    setIsVisible(false);
  }, [clearTimers]);

  const startSequence = useCallback(
    (useFreshCache: boolean) => {
      const currentPath = window.location.pathname;
      setPathname(currentPath);

      if (isAdminPath(currentPath)) {
        dismissIntro();
        return;
      }

      runIdRef.current += 1;
      const myRun = runIdRef.current;
      clearTimers();

      const freshSnapshot = useFreshCache ? readIntroCache() : snapshot;
      if (useFreshCache) {
        setSnapshot(freshSnapshot);
      }
      preloadImage(freshSnapshot.imageUrl);

      setStep(1);
      setIsVisible(true);
      removeBootOverlay();

      const fadeStartMs = prefersReducedMotion ? REDUCED_FADE_OUT_START_MS : FADE_OUT_START_MS;
      const totalMs = prefersReducedMotion ? REDUCED_DURATION_MS : DURATION_MS;

      const tFadeOut = window.setTimeout(() => {
        if (runIdRef.current === myRun) setStep(3);
      }, fadeStartMs);

      const tDone = window.setTimeout(() => {
        if (runIdRef.current === myRun) {
          setStep(4);
          setIsVisible(false);
        }
      }, totalMs);

      timersRef.current = [tFadeOut, tDone];
    },
    [clearTimers, dismissIntro, prefersReducedMotion, preloadImage, snapshot]
  );

  useEffect(() => {
    if (isAdminPath(window.location.pathname)) {
      removeBootOverlay();
      setIsVisible(false);
      return;
    }
    startSequence(false);
    return () => {
      runIdRef.current += 1;
      clearTimers();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Refresh theme color & hero image preload cache silently during splash on non-storefront routes
  useEffect(() => {
    const currentPath = window.location.pathname;
    if (isAdminPath(currentPath) || isStorefrontPath(currentPath)) {
      return;
    }
    let active = true;
    async function refreshCacheInBackground() {
      try {
        const [settings, categories, products] = await Promise.all([
          getPublicSettings(),
          getPublicCategories(),
          getPublicProducts(),
        ]);
        if (!active) return;
        const heroProducts = buildHeroProducts(products, categories);
        const initial = heroProducts[0] ?? null;
        const savedHeroId = readLastHero().id;
        if (savedHeroId && !heroProducts.some((p) => p.id === savedHeroId)) {
          clearLastHero();
        }
        const trimmedIntroUrl = settings.introImageUrl?.trim();
        const heroUrl = trimmedIntroUrl || initial?.images[0]?.secureUrl;
        const spinFrameUrls = (settings.introSpinFrames ?? []).map((f) => f.secureUrl);
        const viewUrls = (initial?.images ?? []).map((img) => img.secureUrl);
        preloadImage(heroUrl);
        saveIntroCache({
          themeColor: initial?.themeColor || settings.defaultThemeColor,
          imageUrl: heroUrl,
          viewUrls,
          spinFrameUrls,
          alt: trimmedIntroUrl ? 'JU LU HOGAR' : initial?.name,
        });
      } catch {
        // Silent background cache refresh
      }
    }
    void refreshCacheInBackground();
    return () => {
      active = false;
    };
  }, [preloadImage]);

  useEffect(() => {
    const onPageShow = (event: PageTransitionEvent) => {
      if (event.persisted && !isAdminPath(window.location.pathname)) {
        startSequence(true);
      }
    };

    const onVisibilityChange = () => {
      if (document.hidden) {
        hiddenAtRef.current = Date.now();
        return;
      }
      if (hiddenAtRef.current !== null) {
        const elapsed = Date.now() - hiddenAtRef.current;
        hiddenAtRef.current = null;
        if (elapsed > BACKGROUND_REPLAY_MS && !isAdminPath(window.location.pathname)) {
          startSequence(true);
        }
      }
    };

    window.addEventListener('pageshow', onPageShow);
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      window.removeEventListener('pageshow', onPageShow);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [startSequence]);

  const contextValue: IntroState = {
    active: isVisible && !isAdminPath(pathname),
    step,
    durationMs: effectiveDurationMs,
    reducedMotion: prefersReducedMotion,
    integratedStorefront: false,
    preloadImage,
  };

  return (
    <IntroContext.Provider value={contextValue}>
      {children}

      {isVisible && (
        <IntroReveal
          step={step}
          themeColor={snapshot.themeColor}
          durationMs={effectiveDurationMs}
          reducedMotion={prefersReducedMotion}
          onSkip={dismissIntro}
        />
      )}
    </IntroContext.Provider>
  );
}
