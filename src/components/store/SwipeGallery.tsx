import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import type { ProductImage } from '../../types/store';
import { ImageWithFallback } from '../ImageWithFallback';

interface SwipeGalleryProps {
  images: ProductImage[];
  alt: string;
  themeColor: string;
  activeIndex: number;
  onIndexChange: (index: number) => void;
  shadow?: 'none' | 'sm' | 'md' | 'lg';
  defaultWidth?: number;
  responsiveSizes?: string;
  eagerFirst?: boolean;
  linkTo?: string;
  className?: string;
  slidePaddingClassName?: string;
  showDots?: boolean;
  dotTone?: 'ink' | 'theme';
  resetKey?: string;
  enableZoom?: boolean;
  showLoader?: boolean;
  revealImage?: boolean;
  imageCrossfadeMs?: number;
  deferShadow?: boolean;
  shadowFadeMs?: number;
  trim?: boolean;
  imagePosition?: 'center' | 'top';
}

interface ZoomState {
  scale: number;
  x: number;
  y: number;
}

interface GallerySlide {
  img: ProductImage;
  realIndex: number;
  isClone: boolean;
  key: string;
}

const MIN_SCALE = 1;
const MAX_SCALE = 3.2;
const DOUBLE_TAP_SCALE = 2.2;
const DOUBLE_TAP_DELAY_MS = 280;
const DOUBLE_TAP_DISTANCE_PX = 28;
const ZOOM_RESET_THRESHOLD = 1.06;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function getTouchDistance(t1: Touch, t2: Touch): number {
  const dx = t1.clientX - t2.clientX;
  const dy = t1.clientY - t2.clientY;
  return Math.hypot(dx, dy);
}

function getTouchMidpoint(t1: Touch, t2: Touch): { x: number; y: number } {
  return {
    x: (t1.clientX + t2.clientX) / 2,
    y: (t1.clientY + t2.clientY) / 2,
  };
}

function slotToRealIndex(slot: number, count: number): number {
  if (count <= 1) return 0;
  if (slot <= 0) return count - 1;
  if (slot >= count + 1) return 0;
  return slot - 1;
}

function realToSlotIndex(realIdx: number, count: number): number {
  if (count <= 1) return 0;
  return clamp(realIdx, 0, count - 1) + 1;
}

/**
 * Full-width horizontal CSS scroll-snap gallery supporting bidirectional infinite looping,
 * touch swipe without clipping images or shadows, and optional JS pinch/double-tap zoom.
 */
export function SwipeGallery({
  images,
  alt,
  themeColor,
  activeIndex,
  onIndexChange,
  shadow = 'lg',
  defaultWidth = 960,
  responsiveSizes = '(max-width: 1024px) 92vw, 520px',
  eagerFirst = true,
  linkTo,
  className = '',
  slidePaddingClassName = '',
  showDots = true,
  dotTone = 'ink',
  resetKey,
  enableZoom = false,
  showLoader = true,
  revealImage = true,
  imageCrossfadeMs = 300,
  deferShadow = false,
  shadowFadeMs = 300,
  trim = false,
  imagePosition = 'center',
}: SwipeGalleryProps) {
  const scrollerRef = useRef<HTMLDivElement | null>(null);
  const slideZoomRefs = useRef<(HTMLDivElement | null)[]>([]);
  const rafRef = useRef<number | null>(null);
  const silentJumpRafRef = useRef<number | null>(null);
  const isUserScrollingRef = useRef(false);
  const isSilentJumpingRef = useRef(false);
  const isTouchingRef = useRef(false);
  const scrollEndTimerRef = useRef<number | null>(null);
  const programmaticTargetSlotRef = useRef<number | null>(null);
  const programmaticTimerRef = useRef<number | null>(null);
  const prevActiveIndexRef = useRef(activeIndex);
  const lastEmittedIndexRef = useRef<number | null>(null);
  const lastWidthRef = useRef<number>(0);
  const prevResetKeyRef = useRef(resetKey);
  const prevCountRef = useRef(images.length);

  const [isZoomed, setIsZoomed] = useState(false);
  const zoomRef = useRef<ZoomState>({ scale: 1, x: 0, y: 0 });
  const isZoomedRef = useRef(false);
  const wasZoomedRef = useRef(false);
  const activeIndexRef = useRef(activeIndex);
  activeIndexRef.current = activeIndex;

  // Active gesture bookkeeping
  const gestureRef = useRef<{
    mode: 'none' | 'pinch' | 'pan';
    startDist: number;
    startScale: number;
    startMidX: number;
    startMidY: number;
    startX: number;
    startY: number;
    startPanClientX: number;
    startPanClientY: number;
    wasPinch: boolean;
  }>({
    mode: 'none',
    startDist: 0,
    startScale: 1,
    startMidX: 0,
    startMidY: 0,
    startX: 0,
    startY: 0,
    startPanClientX: 0,
    startPanClientY: 0,
    wasPinch: false,
  });

  const lastTapRef = useRef<{ time: number; x: number; y: number } | null>(null);
  const count = images.length;
  const hasLoop = count > 1;

  const slides: GallerySlide[] = useMemo(() => {
    if (count === 0) return [];
    if (count === 1) {
      return [
        {
          img: images[0],
          realIndex: 0,
          isClone: false,
          key: 'slide-single-0',
        },
      ];
    }
    return [
      {
        img: images[count - 1],
        realIndex: count - 1,
        isClone: true,
        key: 'clone-head',
      },
      ...images.map((img, idx) => ({
        img,
        realIndex: idx,
        isClone: false,
        key: `slide-${idx}`,
      })),
      {
        img: images[0],
        realIndex: 0,
        isClone: true,
        key: 'clone-tail',
      },
    ];
  }, [count, images]);

  const clearProgrammaticState = useCallback(() => {
    programmaticTargetSlotRef.current = null;
    if (programmaticTimerRef.current !== null) {
      window.clearTimeout(programmaticTimerRef.current);
      programmaticTimerRef.current = null;
    }
  }, []);

  const jumpToSlotSilently = useCallback((slot: number) => {
    const el = scrollerRef.current;
    if (!el) return;
    const width = el.clientWidth;
    if (width <= 0) return;

    if (silentJumpRafRef.current !== null) {
      window.cancelAnimationFrame(silentJumpRafRef.current);
      silentJumpRafRef.current = null;
    }

    isSilentJumpingRef.current = true;
    el.scrollTo({ left: slot * width, behavior: 'auto' });
    silentJumpRafRef.current = window.requestAnimationFrame(() => {
      silentJumpRafRef.current = null;
      isSilentJumpingRef.current = false;
    });
  }, []);

  const clampPan = useCallback((scale: number, x: number, y: number): ZoomState => {
    const scroller = scrollerRef.current;
    if (!scroller || scale <= 1.001) {
      return { scale: 1, x: 0, y: 0 };
    }
    const maxX = (scroller.clientWidth * (scale - 1)) / 2;
    const maxY = (scroller.clientHeight * (scale - 1)) / 2;
    return {
      scale,
      x: clamp(x, -maxX, maxX),
      y: clamp(y, -maxY, maxY),
    };
  }, []);

  const applyTransformToActive = useCallback(
    (state: ZoomState, animate = false) => {
      zoomRef.current = state;
      const zoomedNow = state.scale > 1.01;
      if (isZoomedRef.current !== zoomedNow) {
        isZoomedRef.current = zoomedNow;
        setIsZoomed(zoomedNow);
      }

      const slotIdx = realToSlotIndex(activeIndexRef.current, count);
      const target = slideZoomRefs.current[slotIdx];
      if (!target) return;
      target.style.transition = animate
        ? 'transform 220ms cubic-bezier(0.22, 1, 0.36, 1)'
        : 'none';
      target.style.transform = zoomedNow
        ? `translate3d(${state.x}px, ${state.y}px, 0) scale(${state.scale})`
        : 'translate3d(0px, 0px, 0) scale(1)';
    },
    [count]
  );

  const resetAllZoom = useCallback((animate = false) => {
    zoomRef.current = { scale: 1, x: 0, y: 0 };
    if (isZoomedRef.current) {
      isZoomedRef.current = false;
      setIsZoomed(false);
    }
    for (const el of slideZoomRefs.current) {
      if (!el) continue;
      el.style.transition = animate
        ? 'transform 220ms cubic-bezier(0.22, 1, 0.36, 1)'
        : 'none';
      el.style.transform = 'translate3d(0px, 0px, 0) scale(1)';
    }
  }, []);

  // Reset zoom whenever product, active photo, or variant image set changes (without touching scroll)
  useEffect(() => {
    resetAllZoom(false);
  }, [activeIndex, images, resetKey, resetAllZoom]);

  // Synchronously position at the active slide only when resetKey (product) changes,
  // or when image count changes in a way that shifts clone slots or invalidates the active index.
  useLayoutEffect(() => {
    const el = scrollerRef.current;
    if (!el) return;

    const resetKeyChanged = prevResetKeyRef.current !== resetKey;
    const prevCount = prevCountRef.current;
    const countChanged = prevCount !== count;
    prevResetKeyRef.current = resetKey;
    prevCountRef.current = count;

    const safeReal = count > 0 ? clamp(activeIndexRef.current, 0, count - 1) : 0;
    const needsScrollAlign =
      resetKeyChanged ||
      lastWidthRef.current === 0 ||
      (countChanged &&
        (prevCount <= 1 || count <= 1 || activeIndexRef.current >= count));

    if (!needsScrollAlign) {
      return;
    }

    clearProgrammaticState();
    if (scrollEndTimerRef.current !== null) {
      window.clearTimeout(scrollEndTimerRef.current);
      scrollEndTimerRef.current = null;
    }
    isUserScrollingRef.current = false;
    lastEmittedIndexRef.current = null;

    prevActiveIndexRef.current = safeReal;
    lastWidthRef.current = el.clientWidth;

    const initialSlot = realToSlotIndex(safeReal, count);
    if (el.clientWidth > 0) {
      jumpToSlotSilently(initialSlot);
    }
  }, [clearProgrammaticState, count, jumpToSlotSilently, resetKey]);

  // Keep current slide aligned if container width changes (e.g. initial layout or viewport resize)
  useEffect(() => {
    const el = scrollerRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => {
      const width = el.clientWidth;
      if (width <= 0 || Math.abs(width - lastWidthRef.current) < 0.5) return;
      lastWidthRef.current = width;
      if (isUserScrollingRef.current || programmaticTargetSlotRef.current !== null) return;
      const targetSlot = realToSlotIndex(activeIndexRef.current, count);
      jumpToSlotSilently(targetSlot);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [count, jumpToSlotSilently]);

  // Ensure scrollLeft stays aligned after exiting zoom
  useEffect(() => {
    if (wasZoomedRef.current && !isZoomed && count > 1) {
      const el = scrollerRef.current;
      if (el && el.clientWidth > 0) {
        const expectedLeft = realToSlotIndex(activeIndexRef.current, count) * el.clientWidth;
        if (Math.abs(el.scrollLeft - expectedLeft) > 2) {
          jumpToSlotSilently(realToSlotIndex(activeIndexRef.current, count));
        }
      }
    }
    wasZoomedRef.current = isZoomed;
  }, [count, isZoomed, jumpToSlotSilently]);

  const settleScroll = useCallback(() => {
    const el = scrollerRef.current;
    if (!el || count <= 1 || isZoomedRef.current) return;
    if (isTouchingRef.current) return;

    const width = el.clientWidth;
    if (width <= 0) return;

    const currentSlot = Math.max(0, Math.min(count + 1, Math.round(el.scrollLeft / width)));

    if (programmaticTargetSlotRef.current !== null) {
      const target = programmaticTargetSlotRef.current;
      if (Math.abs(el.scrollLeft - target * width) > 4) {
        return;
      }
      clearProgrammaticState();
    }

    isUserScrollingRef.current = false;

    if (currentSlot === 0) {
      jumpToSlotSilently(count);
      if (activeIndexRef.current !== count - 1) {
        lastEmittedIndexRef.current = count - 1;
        onIndexChange(count - 1);
      }
      return;
    }

    if (currentSlot === count + 1) {
      jumpToSlotSilently(1);
      if (activeIndexRef.current !== 0) {
        lastEmittedIndexRef.current = 0;
        onIndexChange(0);
      }
      return;
    }

    const realIdx = slotToRealIndex(currentSlot, count);
    if (realIdx !== activeIndexRef.current) {
      lastEmittedIndexRef.current = realIdx;
      onIndexChange(realIdx);
    }
  }, [clearProgrammaticState, count, jumpToSlotSilently, onIndexChange]);

  // Programmatic scroll when activeIndex changes externally (dots, arrows, or thumbnails)
  useEffect(() => {
    const prevIndex = prevActiveIndexRef.current;
    prevActiveIndexRef.current = activeIndex;

    if (lastEmittedIndexRef.current === activeIndex) {
      lastEmittedIndexRef.current = null;
      return;
    }
    lastEmittedIndexRef.current = null;

    const el = scrollerRef.current;
    if (!el || count <= 1 || isUserScrollingRef.current || isZoomedRef.current) return;

    const width = el.clientWidth;
    if (width <= 0) return;

    const realTargetSlot = realToSlotIndex(activeIndex, count);
    if (Math.abs(el.scrollLeft - realTargetSlot * width) <= 4) {
      return;
    }

    let targetSlot = realTargetSlot;
    if (prevIndex === count - 1 && activeIndex === 0) {
      // Wrap forward from last photo to first via trailing clone (never rewind)
      targetSlot = count + 1;
    } else if (count > 2 && prevIndex === 0 && activeIndex === count - 1) {
      // Wrap backward from first photo to last via leading clone
      targetSlot = 0;
    }

    clearProgrammaticState();
    programmaticTargetSlotRef.current = targetSlot;
    el.scrollTo({ left: targetSlot * width, behavior: 'smooth' });

    // Safety settle if a browser skips scrollend or finishes instantly
    programmaticTimerRef.current = window.setTimeout(() => {
      clearProgrammaticState();
      settleScroll();
    }, 750);
  }, [activeIndex, clearProgrammaticState, count, settleScroll]);

  const handleScroll = useCallback(() => {
    const el = scrollerRef.current;
    if (!el || count <= 1 || isZoomedRef.current || isSilentJumpingRef.current) return;

    if (scrollEndTimerRef.current !== null) {
      window.clearTimeout(scrollEndTimerRef.current);
    }
    scrollEndTimerRef.current = window.setTimeout(() => {
      scrollEndTimerRef.current = null;
      settleScroll();
    }, 120);

    if (programmaticTargetSlotRef.current !== null) {
      return;
    }

    isUserScrollingRef.current = true;

    if (rafRef.current !== null) {
      window.cancelAnimationFrame(rafRef.current);
    }
    rafRef.current = window.requestAnimationFrame(() => {
      const width = el.clientWidth;
      if (width <= 0 || isSilentJumpingRef.current || programmaticTargetSlotRef.current !== null) {
        return;
      }
      const slot = Math.max(0, Math.min(count + 1, Math.round(el.scrollLeft / width)));
      const realIdx = slotToRealIndex(slot, count);
      if (realIdx !== activeIndexRef.current) {
        lastEmittedIndexRef.current = realIdx;
        onIndexChange(realIdx);
      }
    });
  }, [count, onIndexChange, settleScroll]);

  // Native scrollend + touch tracking so clone jumps happen immediately when scroll settles (never mid-touch)
  useEffect(() => {
    const scroller = scrollerRef.current;
    if (!scroller || count <= 1) return;

    const onScrollEnd = () => {
      if (isSilentJumpingRef.current) return;
      if (scrollEndTimerRef.current !== null) {
        window.clearTimeout(scrollEndTimerRef.current);
        scrollEndTimerRef.current = null;
      }
      settleScroll();
    };

    const onTouchStartPassive = () => {
      isTouchingRef.current = true;
      if (programmaticTargetSlotRef.current !== null) {
        clearProgrammaticState();
      }
    };

    const onTouchEndPassive = (e: TouchEvent) => {
      if (e.touches.length === 0) {
        isTouchingRef.current = false;
        if (scrollEndTimerRef.current === null) {
          scrollEndTimerRef.current = window.setTimeout(() => {
            scrollEndTimerRef.current = null;
            settleScroll();
          }, 90);
        }
      }
    };

    const onWheelPassive = () => {
      if (programmaticTargetSlotRef.current !== null) {
        clearProgrammaticState();
      }
    };

    scroller.addEventListener('scrollend', onScrollEnd);
    scroller.addEventListener('touchstart', onTouchStartPassive, { passive: true });
    scroller.addEventListener('touchend', onTouchEndPassive, { passive: true });
    scroller.addEventListener('touchcancel', onTouchEndPassive, { passive: true });
    scroller.addEventListener('wheel', onWheelPassive, { passive: true });

    return () => {
      scroller.removeEventListener('scrollend', onScrollEnd);
      scroller.removeEventListener('touchstart', onTouchStartPassive);
      scroller.removeEventListener('touchend', onTouchEndPassive);
      scroller.removeEventListener('touchcancel', onTouchEndPassive);
      scroller.removeEventListener('wheel', onWheelPassive);
    };
  }, [clearProgrammaticState, count, settleScroll]);

  // Non-passive touch listeners for JS pinch-to-zoom, pan while zoomed, and double-tap zoom
  useEffect(() => {
    if (!enableZoom || count === 0) return;
    const scroller = scrollerRef.current;
    if (!scroller) return;

    const ensureOffCloneBeforeZoom = () => {
      if (!hasLoop || scroller.clientWidth <= 0) return;
      const currentSlot = Math.round(scroller.scrollLeft / scroller.clientWidth);
      if (currentSlot === 0) {
        jumpToSlotSilently(count);
      } else if (currentSlot >= count + 1) {
        jumpToSlotSilently(1);
      }
    };

    const onTouchStart = (e: TouchEvent) => {
      const targetEl = e.target as HTMLElement | null;
      if (targetEl?.closest('button, [role="tab"]')) return;

      const g = gestureRef.current;

      if (e.touches.length === 2) {
        e.preventDefault();
        ensureOffCloneBeforeZoom();
        const t1 = e.touches[0];
        const t2 = e.touches[1];
        const mid = getTouchMidpoint(t1, t2);
        const rect = scroller.getBoundingClientRect();
        g.mode = 'pinch';
        g.wasPinch = true;
        g.startDist = Math.max(10, getTouchDistance(t1, t2));
        g.startScale = zoomRef.current.scale;
        g.startMidX = mid.x - (rect.left + rect.width / 2);
        g.startMidY = mid.y - (rect.top + rect.height / 2);
        g.startX = zoomRef.current.x;
        g.startY = zoomRef.current.y;
        lastTapRef.current = null;
        return;
      }

      if (e.touches.length === 1) {
        const touch = e.touches[0];
        if (zoomRef.current.scale > 1.01) {
          g.mode = 'pan';
          g.startPanClientX = touch.clientX;
          g.startPanClientY = touch.clientY;
          g.startX = zoomRef.current.x;
          g.startY = zoomRef.current.y;
          g.wasPinch = false;
        } else {
          g.mode = 'none';
          g.wasPinch = false;
        }
      }
    };

    const onTouchMove = (e: TouchEvent) => {
      const g = gestureRef.current;

      if (e.touches.length === 2 && g.mode === 'pinch') {
        e.preventDefault();
        const t1 = e.touches[0];
        const t2 = e.touches[1];
        const dist = getTouchDistance(t1, t2);
        const rawScale = g.startScale * (dist / g.startDist);
        const nextScale = clamp(rawScale, MIN_SCALE, MAX_SCALE);

        const rect = scroller.getBoundingClientRect();
        const mid = getTouchMidpoint(t1, t2);
        const currentMidX = mid.x - (rect.left + rect.width / 2);
        const currentMidY = mid.y - (rect.top + rect.height / 2);
        const ratio = nextScale / Math.max(0.01, g.startScale);

        const nextX = g.startX * ratio + (currentMidX - g.startMidX * ratio);
        const nextY = g.startY * ratio + (currentMidY - g.startMidY * ratio);

        applyTransformToActive(clampPan(nextScale, nextX, nextY), false);
        return;
      }

      if (e.touches.length === 1 && g.mode === 'pan' && zoomRef.current.scale > 1.01) {
        e.preventDefault();
        const touch = e.touches[0];
        const dx = touch.clientX - g.startPanClientX;
        const dy = touch.clientY - g.startPanClientY;
        applyTransformToActive(
          clampPan(zoomRef.current.scale, g.startX + dx, g.startY + dy),
          false
        );
      }
    };

    const onTouchEnd = (e: TouchEvent) => {
      const g = gestureRef.current;

      // Transition cleanly from 2-finger pinch to 1-finger pan without snapping jump
      if (e.touches.length === 1 && zoomRef.current.scale > ZOOM_RESET_THRESHOLD) {
        const remaining = e.touches[0];
        g.mode = 'pan';
        g.startPanClientX = remaining.clientX;
        g.startPanClientY = remaining.clientY;
        g.startX = zoomRef.current.x;
        g.startY = zoomRef.current.y;
        return;
      }

      if (e.touches.length === 0) {
        const wasPinch = g.wasPinch;
        g.mode = 'none';
        g.wasPinch = false;

        if (zoomRef.current.scale <= ZOOM_RESET_THRESHOLD) {
          if (zoomRef.current.scale !== 1 || zoomRef.current.x !== 0 || zoomRef.current.y !== 0) {
            applyTransformToActive({ scale: 1, x: 0, y: 0 }, true);
          }
        }

        // Double-tap zoom toggle (ignore immediately after pinch or tapping controls)
        if (!wasPinch && e.changedTouches.length === 1) {
          const targetEl = e.target as HTMLElement | null;
          if (targetEl?.closest('button, [role="tab"]')) return;

          const tap = e.changedTouches[0];
          const now = Date.now();
          const prev = lastTapRef.current;
          if (
            prev &&
            now - prev.time < DOUBLE_TAP_DELAY_MS &&
            Math.hypot(tap.clientX - prev.x, tap.clientY - prev.y) < DOUBLE_TAP_DISTANCE_PX
          ) {
            lastTapRef.current = null;
            if (zoomRef.current.scale > 1.05) {
              applyTransformToActive({ scale: 1, x: 0, y: 0 }, true);
            } else {
              ensureOffCloneBeforeZoom();
              const rect = scroller.getBoundingClientRect();
              const tapOffsetX = tap.clientX - (rect.left + rect.width / 2);
              const tapOffsetY = tap.clientY - (rect.top + rect.height / 2);
              const next = clampPan(
                DOUBLE_TAP_SCALE,
                -tapOffsetX * (DOUBLE_TAP_SCALE - 1) * 0.65,
                -tapOffsetY * (DOUBLE_TAP_SCALE - 1) * 0.65
              );
              applyTransformToActive(next, true);
            }
          } else {
            lastTapRef.current = { time: now, x: tap.clientX, y: tap.clientY };
          }
        }
      }
    };

    const onTouchCancel = () => {
      gestureRef.current.mode = 'none';
      gestureRef.current.wasPinch = false;
      if (zoomRef.current.scale <= ZOOM_RESET_THRESHOLD) {
        applyTransformToActive({ scale: 1, x: 0, y: 0 }, true);
      }
    };

    scroller.addEventListener('touchstart', onTouchStart, { passive: false });
    scroller.addEventListener('touchmove', onTouchMove, { passive: false });
    scroller.addEventListener('touchend', onTouchEnd);
    scroller.addEventListener('touchcancel', onTouchCancel);

    return () => {
      scroller.removeEventListener('touchstart', onTouchStart);
      scroller.removeEventListener('touchmove', onTouchMove);
      scroller.removeEventListener('touchend', onTouchEnd);
      scroller.removeEventListener('touchcancel', onTouchCancel);
    };
  }, [applyTransformToActive, clampPan, count, enableZoom, hasLoop, jumpToSlotSilently]);

  useEffect(() => {
    return () => {
      if (rafRef.current !== null) window.cancelAnimationFrame(rafRef.current);
      if (silentJumpRafRef.current !== null) window.cancelAnimationFrame(silentJumpRafRef.current);
      if (scrollEndTimerRef.current !== null) window.clearTimeout(scrollEndTimerRef.current);
      if (programmaticTimerRef.current !== null) window.clearTimeout(programmaticTimerRef.current);
    };
  }, []);

  const scrollToSlide = (idx: number) => {
    isUserScrollingRef.current = false;
    resetAllZoom(false);
    lastEmittedIndexRef.current = null;
    if (idx !== activeIndex) {
      onIndexChange(idx);
    } else {
      const el = scrollerRef.current;
      const targetSlot = realToSlotIndex(idx, count);
      if (el && el.clientWidth > 0 && Math.abs(el.scrollLeft - targetSlot * el.clientWidth) > 4) {
        el.scrollTo({ left: targetSlot * el.clientWidth, behavior: 'smooth' });
      }
    }
  };

  const activeDotStyle =
    dotTone === 'theme'
      ? { backgroundColor: 'var(--theme-on)' }
      : { backgroundColor: '#161C17' };

  const inactiveDotStyle =
    dotTone === 'theme'
      ? { backgroundColor: 'var(--theme-border)' }
      : { backgroundColor: 'rgba(22, 28, 23, 0.22)' };

  if (count === 0) {
    const emptyContent = (
      <ImageWithFallback
        src={undefined}
        alt={alt}
        themeColor={themeColor}
        variant="transparent"
        shadow="none"
        loaderTone={dotTone === 'theme' ? 'theme' : 'cream'}
        showLoader={showLoader}
        revealImage={revealImage}
        crossfadeMs={imageCrossfadeMs}
        className="w-full h-full flex items-center justify-center"
        imgClassName="w-full h-full object-contain"
      />
    );
    return (
      <div className={`relative flex flex-col w-full h-full overflow-visible ${className}`}>
        <div className={`w-full h-full flex items-center justify-center ${slidePaddingClassName}`}>
          {linkTo ? (
            <Link to={linkTo} className="w-full h-full flex items-center justify-center">
              {emptyContent}
            </Link>
          ) : (
            emptyContent
          )}
        </div>
      </div>
    );
  }

  return (
    <div className={`relative flex flex-col w-full h-full min-w-0 overflow-hidden ${className}`}>
      <div
        ref={scrollerRef}
        onScroll={handleScroll}
        className={`flex w-full flex-1 min-h-0 min-w-0 no-scrollbar overscroll-x-contain ${
          isZoomed
            ? 'overflow-hidden'
            : 'overflow-x-auto overflow-y-hidden snap-x snap-mandatory'
        }`}
        style={{
          scrollSnapType: isZoomed ? undefined : 'x mandatory',
          touchAction: isZoomed ? 'none' : 'pan-x pan-y',
          WebkitOverflowScrolling: 'touch',
        }}
      >
        {slides.map((slide, slotIdx) => {
          const shouldEagerLoad =
            eagerFirst &&
            (slide.realIndex === 0 ||
              slide.realIndex === count - 1 ||
              Math.abs(slide.realIndex - activeIndex) <= 1);

          const media = (
            <ImageWithFallback
              src={slide.img.secureUrl}
              alt={count > 1 ? `${alt} (${slide.realIndex + 1}/${count})` : alt}
              themeColor={themeColor}
              variant="transparent"
              allowOverflow={false}
              shadow={shadow}
              loaderTone={dotTone === 'theme' ? 'theme' : 'cream'}
              eager={shouldEagerLoad}
              responsiveSizes={responsiveSizes}
              defaultWidth={defaultWidth}
              showLoader={showLoader}
              revealImage={revealImage}
              crossfadeMs={imageCrossfadeMs}
              deferShadow={deferShadow}
              shadowFadeMs={shadowFadeMs}
              trim={trim}
              className="w-full h-full min-w-0 max-w-full max-h-full overflow-hidden flex items-center justify-center"
              imgClassName={`w-full h-full max-w-full max-h-full object-contain ${
                imagePosition === 'top' ? 'object-[center_top]' : 'object-center'
              } select-none`}
            />
          );

          return (
            <div
              key={slide.key}
              aria-hidden={slide.isClone || undefined}
              style={{
                flex: '0 0 100%',
                minWidth: 0,
                overflow: 'hidden',
                scrollSnapStop: 'always',
              }}
              className={`h-full min-w-0 max-w-full overflow-hidden snap-center snap-always flex items-center justify-center ${slidePaddingClassName}`}
            >
              <div
                ref={(node) => {
                  slideZoomRefs.current[slotIdx] = node;
                }}
                className="w-full h-full min-w-0 max-w-full max-h-full flex items-center justify-center will-change-transform origin-center"
              >
                {linkTo ? (
                  <Link
                    to={linkTo}
                    tabIndex={slide.isClone ? -1 : undefined}
                    className="w-full h-full min-w-0 max-w-full max-h-full flex items-center justify-center overflow-hidden"
                  >
                    {media}
                  </Link>
                ) : (
                  media
                )}
              </div>
            </div>
          );
        })}
      </div>

      {showDots && count > 1 && (
        <div
          className="flex items-center justify-center gap-1.5 pt-2 shrink-0 z-20"
          role="tablist"
          aria-label="Fotos del producto"
        >
          {images.map((img, idx) => {
            const isCurrent = idx === activeIndex;
            return (
              <button
                key={`dot-${img.secureUrl}-${idx}`}
                type="button"
                role="tab"
                aria-selected={isCurrent}
                aria-label={`Ver foto ${idx + 1} de ${count}`}
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  scrollToSlide(idx);
                }}
                className="h-1.5 rounded-full transition-all duration-300 ease-out"
                style={{
                  width: isCurrent ? '24px' : '7px',
                  ...(isCurrent ? activeDotStyle : inactiveDotStyle),
                }}
              />
            );
          })}
        </div>
      )}
    </div>
  );
}
