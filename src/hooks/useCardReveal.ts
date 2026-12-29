import { useEffect, useRef, type RefObject } from 'react';

interface CardEntry {
  armed: boolean;
  initialized: boolean;
  isRightColumn: boolean;
  onAnimationEnd: (event: AnimationEvent) => void;
}

interface ObserverPoolItem {
  observer: IntersectionObserver;
  count: number;
}

const entries = new WeakMap<Element, CardEntry>();
const observerPool = new Map<Element | null, ObserverPoolItem>();

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function clearAnimationClasses(el: Element): void {
  el.classList.remove('card-drop-in', 'card-drop-delay');
}

function getObserverForRoot(root: Element | null): ObserverPoolItem | null {
  if (typeof window === 'undefined' || typeof IntersectionObserver === 'undefined') {
    return null;
  }
  const existing = observerPool.get(root);
  if (existing) return existing;

  try {
    const observer = new IntersectionObserver(
      (observerEntries) => {
        for (const entry of observerEntries) {
          const el = entry.target;
          const state = entries.get(el);
          if (!state) continue;

          const rootBottom = entry.rootBounds
            ? entry.rootBounds.bottom
            : root
            ? root.getBoundingClientRect().bottom
            : window.innerHeight;
          const isStrictlyBelow = entry.boundingClientRect.top >= rootBottom;

          if (!state.initialized) {
            state.initialized = true;
            // Only arm cards that start strictly below the viewport.
            // Cards already visible (initial view or restored scroll) never animate.
            state.armed = !entry.isIntersecting && isStrictlyBelow;
            continue;
          }

          if (entry.isIntersecting) {
            if (state.armed && !prefersReducedMotion()) {
              state.armed = false;
              clearAnimationClasses(el);
              el.classList.add('card-drop-in');
              if (state.isRightColumn) {
                el.classList.add('card-drop-delay');
              }
            }
          } else if (isStrictlyBelow) {
            // Re-arm only when the card exits completely below the viewport.
            // Cancel any in-flight animation so no transform lingers.
            clearAnimationClasses(el);
            state.armed = true;
          } else {
            // Exited through the top: scrolling back up must not animate it.
            state.armed = false;
          }
        }
      },
      { root, threshold: 0 }
    );
    const poolItem: ObserverPoolItem = { observer, count: 0 };
    observerPool.set(root, poolItem);
    return poolItem;
  } catch {
    return null;
  }
}

export function useCardReveal(
  isRightColumn: boolean,
  rootRef?: RefObject<Element | null>
) {
  const ref = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (prefersReducedMotion()) {
      clearAnimationClasses(el);
      return;
    }

    const root = rootRef?.current ?? null;
    const poolItem = getObserverForRoot(root);
    if (!poolItem) {
      clearAnimationClasses(el);
      return;
    }

    const onAnimationEnd = (event: AnimationEvent) => {
      if (event.animationName === 'card-drop') {
        clearAnimationClasses(el);
      }
    };

    entries.set(el, {
      armed: false,
      initialized: false,
      isRightColumn,
      onAnimationEnd,
    });

    el.addEventListener('animationend', onAnimationEnd);
    poolItem.count += 1;
    poolItem.observer.observe(el);

    return () => {
      el.removeEventListener('animationend', onAnimationEnd);
      clearAnimationClasses(el);
      entries.delete(el);
      poolItem.observer.unobserve(el);
      poolItem.count = Math.max(0, poolItem.count - 1);
      if (poolItem.count === 0) {
        poolItem.observer.disconnect();
        observerPool.delete(root);
      }
    };
  }, [isRightColumn, rootRef]);

  return ref;
}
