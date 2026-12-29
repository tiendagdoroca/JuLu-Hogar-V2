import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import {
  animate,
  motion,
  useMotionValue,
  useTransform,
} from 'framer-motion';
import { Heart, ShoppingBag } from 'lucide-react';

export type FlyTargetName = 'favorites' | 'cart';

export interface FlyRequest {
  from: DOMRect | HTMLElement | null | undefined;
  target: FlyTargetName;
  content: ReactNode;
  size?: number;
  itemKey?: string;
  delta?: number;
  onArrive?: () => void;
}

export interface BreakFavoriteRequest {
  itemKey?: string;
  onComplete?: () => void;
}

export interface BreakCartRequest {
  from?: DOMRect | HTMLElement | null | undefined;
  itemKey?: string;
  onComplete?: () => void;
}

interface FlightInstance {
  id: number;
  itemKey?: string;
  target: FlyTargetName;
  delta: number;
  size: number;
  endScale: number;
  fromX: number;
  fromY: number;
  toX: number;
  toY: number;
  controlY: number;
  content: ReactNode;
  onArrive?: () => void;
}

interface BreakIconInstance {
  id: number;
  itemKey?: string;
  delta: number;
  onComplete?: () => void;
}

interface FlyToTargetContextValue {
  flyTo: (request: FlyRequest) => void;
  breakFavorite: (request?: BreakFavoriteRequest) => void;
  breakCart: (request: BreakCartRequest) => void;
  resetAll: () => void;
  arrivals: Record<FlyTargetName, number>;
  breakCompletions: Record<FlyTargetName, number>;
  highlighted: Record<FlyTargetName, boolean>;
  breaking: Record<FlyTargetName, boolean>;
  breakingCount: Record<FlyTargetName, number>;
  pending: Record<FlyTargetName, number>;
  registerTargetActivator: (target: FlyTargetName, activator: () => void) => () => void;
}

const DEFAULT_FLY_SIZE_PX = 24;
const FLIGHT_DURATION_SEC = 0.9;
const HEART_BREAK_DURATION_MS = 1200;
const CART_BREAK_DURATION_MS = 1200;
const HIGHLIGHT_DURATION_MS = 900;
const MAX_ARC_LIFT_PX = 60;
const VIEWPORT_TOP_MARGIN_PX = 20;

const FlyToTargetContext = createContext<FlyToTargetContextValue | null>(null);

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function resolveRect(source: DOMRect | HTMLElement | null | undefined): DOMRect | null {
  if (!source) return null;
  if (typeof DOMRect !== 'undefined' && source instanceof DOMRect) {
    return source;
  }
  if (source instanceof HTMLElement) {
    return source.getBoundingClientRect();
  }
  if (typeof (source as DOMRect).left === 'number' && typeof (source as DOMRect).top === 'number') {
    return source as DOMRect;
  }
  return null;
}

function findVisibleTarget(targetName: FlyTargetName): HTMLElement | null {
  if (typeof document === 'undefined') return null;
  const nodes = document.querySelectorAll<HTMLElement>(
    `[data-fly-target="${targetName}"]`
  );
  for (const node of nodes) {
    const rect = node.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) continue;
    const style = window.getComputedStyle(node);
    if (
      style.display === 'none' ||
      style.visibility === 'hidden' ||
      Number(style.opacity) === 0
    ) {
      continue;
    }
    return node;
  }
  return null;
}

export function FlyingHeartContent() {
  return (
    <Heart
      className="w-6 h-6 fill-[#E11D48] text-[#E11D48] drop-shadow-[0_6px_12px_rgba(225,29,72,0.38)]"
      aria-hidden="true"
    />
  );
}

export function FlyingCartContent({ color }: { color?: string }) {
  return (
    <ShoppingBag
      className="w-6 h-6 block"
      style={{ color: color || 'var(--theme)' }}
      aria-hidden="true"
    />
  );
}

// 0-250ms: shake together; 250-1200ms: split, rotate & fall; 800-1200ms (last 400ms): fade out.
const BREAK_TIMES = [0, 0.05, 0.1, 0.15, 0.208, 0.667, 1];
const BREAK_LEFT_ANIMATE = {
  x: [0, -2.5, 2.5, -2, 0, -6, -11],
  y: [0, 0, 0, 0, 0, 8, 18],
  rotate: [0, -8, 8, -5, 0, -16, -32],
  opacity: [1, 1, 1, 1, 1, 1, 0],
};
const BREAK_RIGHT_ANIMATE = {
  x: [0, -2.5, 2.5, -2, 0, 6, 11],
  y: [0, 0, 0, 0, 0, 8, 18],
  rotate: [0, -8, 8, -5, 0, 16, 32],
  opacity: [1, 1, 1, 1, 1, 1, 0],
};

/**
 * Shakes a heart icon (0-250ms) then splits into two clip-path halves that separate, rotate, drop, and fade over the last 400ms (1200ms total).
 */
export function BrokenHeartIcon({
  className = 'w-5 h-5',
  colorClassName = 'fill-[#E11D48] text-[#E11D48]',
}: {
  className?: string;
  colorClassName?: string;
}) {
  return (
    <span
      aria-hidden="true"
      className={`relative block shrink-0 ${className}`}
    >
      <motion.span
        className="absolute inset-0 flex items-center justify-center will-change-[transform,opacity]"
        style={{ clipPath: 'inset(0 50% 0 0)' }}
        initial={{ x: 0, y: 0, rotate: 0, opacity: 1 }}
        animate={BREAK_LEFT_ANIMATE}
        transition={{
          duration: HEART_BREAK_DURATION_MS / 1000,
          times: BREAK_TIMES,
          ease: 'easeInOut',
        }}
      >
        <Heart className={`${className} ${colorClassName}`} />
      </motion.span>
      <motion.span
        className="absolute inset-0 flex items-center justify-center will-change-[transform,opacity]"
        style={{ clipPath: 'inset(0 0 0 50%)' }}
        initial={{ x: 0, y: 0, rotate: 0, opacity: 1 }}
        animate={BREAK_RIGHT_ANIMATE}
        transition={{
          duration: HEART_BREAK_DURATION_MS / 1000,
          times: BREAK_TIMES,
          ease: 'easeInOut',
        }}
      >
        <Heart className={`${className} ${colorClassName}`} />
      </motion.span>
    </span>
  );
}

/**
 * Shakes a ShoppingBag icon (0-250ms) then splits into two clip-path halves that separate, rotate, drop, and fade over the last 400ms (1200ms total).
 */
export function BrokenCartIcon({
  className = 'w-4 h-4',
  colorClassName = 'text-[#161C17]',
}: {
  className?: string;
  colorClassName?: string;
}) {
  return (
    <span
      aria-hidden="true"
      className={`relative block shrink-0 ${className}`}
    >
      <motion.span
        className="absolute inset-0 flex items-center justify-center will-change-[transform,opacity]"
        style={{ clipPath: 'inset(0 50% 0 0)' }}
        initial={{ x: 0, y: 0, rotate: 0, opacity: 1 }}
        animate={BREAK_LEFT_ANIMATE}
        transition={{
          duration: CART_BREAK_DURATION_MS / 1000,
          times: BREAK_TIMES,
          ease: 'easeInOut',
        }}
      >
        <ShoppingBag className={`${className} ${colorClassName}`} />
      </motion.span>
      <motion.span
        className="absolute inset-0 flex items-center justify-center will-change-[transform,opacity]"
        style={{ clipPath: 'inset(0 0 0 50%)' }}
        initial={{ x: 0, y: 0, rotate: 0, opacity: 1 }}
        animate={BREAK_RIGHT_ANIMATE}
        transition={{
          duration: CART_BREAK_DURATION_MS / 1000,
          times: BREAK_TIMES,
          ease: 'easeInOut',
        }}
      >
        <ShoppingBag className={`${className} ${colorClassName}`} />
      </motion.span>
    </span>
  );
}

interface FlyingItemProps {
  flight: FlightInstance;
  onComplete: (flight: FlightInstance) => void;
}

function FlyingItem({ flight, onComplete }: FlyingItemProps) {
  const completedRef = useRef(false);
  const progress = useMotionValue(0);

  // Compute exact quadratic Bézier positions from (fromX, fromY) to (toX, toY)
  // guaranteeing frame 0 is strictly at the tapped button center.
  const x = useTransform(progress, (t) => {
    const easedX = 1 - Math.pow(1 - t, 2.15);
    return flight.fromX + (flight.toX - flight.fromX) * easedX;
  });

  const y = useTransform(progress, (t) => {
    const inv = 1 - t;
    return (
      inv * inv * flight.fromY +
      2 * inv * t * flight.controlY +
      t * t * flight.toY
    );
  });

  const scale = useTransform(progress, [0, 0.3, 1], [1, 1.15, flight.endScale]);
  const opacity = useTransform(progress, [0, 0.78, 1], [1, 1, 0]);

  const finish = useCallback(() => {
    if (completedRef.current) return;
    completedRef.current = true;
    onComplete(flight);
  }, [flight, onComplete]);

  useLayoutEffect(() => {
    progress.set(0);
    const controls = animate(progress, 1, {
      duration: FLIGHT_DURATION_SEC,
      ease: [0.22, 0.08, 0.28, 1],
      onComplete: finish,
    });
    return () => {
      controls.stop();
    };
  }, [finish, progress]);

  return (
    <motion.div
      aria-hidden="true"
      className="fixed top-0 left-0 m-0 p-0 flex items-center justify-center pointer-events-none will-change-[transform,opacity]"
      style={{
        width: flight.size,
        height: flight.size,
        transformOrigin: 'center',
        x,
        y,
        scale,
        opacity,
      }}
    >
      {flight.content}
    </motion.div>
  );
}

export function FlyToTargetProvider({ children }: { children: ReactNode }) {
  const [flights, setFlights] = useState<FlightInstance[]>([]);
  const [heartBreaks, setHeartBreaks] = useState<BreakIconInstance[]>([]);
  const [cartBreaks, setCartBreaks] = useState<BreakIconInstance[]>([]);
  const [arrivals, setArrivals] = useState<Record<FlyTargetName, number>>({
    favorites: 0,
    cart: 0,
  });
  const [breakCompletions, setBreakCompletions] = useState<Record<FlyTargetName, number>>({
    favorites: 0,
    cart: 0,
  });
  const [highlighted, setHighlighted] = useState<Record<FlyTargetName, boolean>>({
    favorites: false,
    cart: false,
  });

  const nextIdRef = useRef(1);
  const mountedRef = useRef(true);
  const pendingRafsRef = useRef<number[]>([]);
  const flightsRef = useRef<FlightInstance[]>([]);
  const heartBreaksRef = useRef<BreakIconInstance[]>([]);
  const cartBreaksRef = useRef<BreakIconInstance[]>([]);
  const heartBreakTimersRef = useRef<Map<number, number>>(new Map());
  const cartBreakTimersRef = useRef<Map<number, number>>(new Map());
  const highlightTimersRef = useRef<Record<FlyTargetName, number | null>>({
    favorites: null,
    cart: null,
  });
  const activatorsRef = useRef<Record<FlyTargetName, Set<() => void>>>({
    favorites: new Set(),
    cart: new Set(),
  });

  flightsRef.current = flights;
  heartBreaksRef.current = heartBreaks;
  cartBreaksRef.current = cartBreaks;

  const pending = useMemo<Record<FlyTargetName, number>>(() => {
    let fav = 0;
    let cart = 0;
    for (const f of flights) {
      if (f.target === 'favorites') fav += f.delta;
      else cart += f.delta;
    }
    for (const hb of heartBreaks) {
      fav += hb.delta;
    }
    for (const cb of cartBreaks) {
      cart += cb.delta;
    }
    return { favorites: fav, cart };
  }, [cartBreaks, flights, heartBreaks]);

  const breaking = useMemo<Record<FlyTargetName, boolean>>(
    () => ({
      favorites: heartBreaks.length > 0,
      cart: cartBreaks.length > 0,
    }),
    [cartBreaks.length, heartBreaks.length]
  );

  const breakingCount = useMemo<Record<FlyTargetName, number>>(
    () => ({
      favorites: heartBreaks[heartBreaks.length - 1]?.id ?? 0,
      cart: cartBreaks[cartBreaks.length - 1]?.id ?? 0,
    }),
    [cartBreaks, heartBreaks]
  );

  const resetAll = useCallback(() => {
    for (const rafId of pendingRafsRef.current) {
      window.cancelAnimationFrame(rafId);
    }
    pendingRafsRef.current.length = 0;
    for (const timerId of heartBreakTimersRef.current.values()) {
      window.clearTimeout(timerId);
    }
    heartBreakTimersRef.current.clear();
    for (const timerId of cartBreakTimersRef.current.values()) {
      window.clearTimeout(timerId);
    }
    cartBreakTimersRef.current.clear();
    if (highlightTimersRef.current.favorites !== null) {
      window.clearTimeout(highlightTimersRef.current.favorites);
      highlightTimersRef.current.favorites = null;
    }
    if (highlightTimersRef.current.cart !== null) {
      window.clearTimeout(highlightTimersRef.current.cart);
      highlightTimersRef.current.cart = null;
    }
    flightsRef.current = [];
    heartBreaksRef.current = [];
    cartBreaksRef.current = [];
    setFlights([]);
    setHeartBreaks([]);
    setCartBreaks([]);
    setHighlighted({ favorites: false, cart: false });
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      for (const rafId of pendingRafsRef.current) {
        window.cancelAnimationFrame(rafId);
      }
      pendingRafsRef.current.length = 0;
      for (const timerId of heartBreakTimersRef.current.values()) {
        window.clearTimeout(timerId);
      }
      heartBreakTimersRef.current.clear();
      for (const timerId of cartBreakTimersRef.current.values()) {
        window.clearTimeout(timerId);
      }
      cartBreakTimersRef.current.clear();
      if (highlightTimersRef.current.favorites !== null) {
        window.clearTimeout(highlightTimersRef.current.favorites);
      }
      if (highlightTimersRef.current.cart !== null) {
        window.clearTimeout(highlightTimersRef.current.cart);
      }
    };
  }, []);

  const registerTargetActivator = useCallback(
    (target: FlyTargetName, activator: () => void) => {
      const bucket = activatorsRef.current[target];
      bucket.add(activator);
      return () => {
        bucket.delete(activator);
      };
    },
    []
  );

  // Returns true if an opposite-direction in-flight animation for the same itemKey was canceled
  const cancelByItemKey = useCallback((itemKey: string | undefined, incomingDelta: number): boolean => {
    if (!itemKey) return false;
    let canceledOpposite = false;

    const matchingFlights = flightsRef.current.filter((f) => f.itemKey === itemKey);
    if (matchingFlights.length > 0) {
      if (matchingFlights.some((f) => Math.sign(f.delta) === -Math.sign(incomingDelta))) {
        canceledOpposite = true;
      }
      flightsRef.current = flightsRef.current.filter((f) => f.itemKey !== itemKey);
      setFlights((prev) => prev.filter((f) => f.itemKey !== itemKey));
    }

    const matchingHeartBreaks = heartBreaksRef.current.filter((h) => h.itemKey === itemKey);
    if (matchingHeartBreaks.length > 0) {
      if (matchingHeartBreaks.some((h) => Math.sign(h.delta) === -Math.sign(incomingDelta))) {
        canceledOpposite = true;
      }
      for (const hb of matchingHeartBreaks) {
        const timerId = heartBreakTimersRef.current.get(hb.id);
        if (timerId !== undefined) {
          window.clearTimeout(timerId);
          heartBreakTimersRef.current.delete(hb.id);
        }
      }
      heartBreaksRef.current = heartBreaksRef.current.filter((h) => h.itemKey !== itemKey);
      setHeartBreaks((prev) => prev.filter((h) => h.itemKey !== itemKey));
    }

    const matchingCartBreaks = cartBreaksRef.current.filter((b) => b.itemKey === itemKey);
    if (matchingCartBreaks.length > 0) {
      if (matchingCartBreaks.some((b) => Math.sign(b.delta) === -Math.sign(incomingDelta))) {
        canceledOpposite = true;
      }
      for (const cb of matchingCartBreaks) {
        const timerId = cartBreakTimersRef.current.get(cb.id);
        if (timerId !== undefined) {
          window.clearTimeout(timerId);
          cartBreakTimersRef.current.delete(cb.id);
        }
      }
      cartBreaksRef.current = cartBreaksRef.current.filter((b) => b.itemKey !== itemKey);
      setCartBreaks((prev) => prev.filter((b) => b.itemKey !== itemKey));
    }

    return canceledOpposite;
  }, []);

  const handleFlightComplete = useCallback((flight: FlightInstance) => {
    const exists = flightsRef.current.some((item) => item.id === flight.id);
    if (!exists) return;
    flightsRef.current = flightsRef.current.filter((item) => item.id !== flight.id);
    setFlights((prev) => prev.filter((item) => item.id !== flight.id));
    if (!mountedRef.current) return;

    setArrivals((prev) => ({
      ...prev,
      [flight.target]: prev[flight.target] + 1,
    }));
    setHighlighted((prev) => ({
      ...prev,
      [flight.target]: true,
    }));

    const existingTimer = highlightTimersRef.current[flight.target];
    if (existingTimer !== null) {
      window.clearTimeout(existingTimer);
    }
    highlightTimersRef.current[flight.target] = window.setTimeout(() => {
      highlightTimersRef.current[flight.target] = null;
      if (!mountedRef.current) return;
      setHighlighted((prev) => ({
        ...prev,
        [flight.target]: false,
      }));
    }, HIGHLIGHT_DURATION_MS);

    flight.onArrive?.();
  }, []);

  const flyTo = useCallback(
    (request: FlyRequest) => {
      const delta = request.delta ?? 1;
      const canceledOpposite = cancelByItemKey(request.itemKey, delta);
      if (canceledOpposite) return;

      if (typeof window === 'undefined' || prefersReducedMotion()) return;

      const fromRect = resolveRect(request.from);
      if (!fromRect || (fromRect.width <= 0 && fromRect.height <= 0)) return;

      const size = request.size ?? DEFAULT_FLY_SIZE_PX;
      const fromX = fromRect.left + fromRect.width / 2 - size / 2;
      const fromY = fromRect.top + fromRect.height / 2 - size / 2;

      const activators = activatorsRef.current[request.target];
      for (const activate of activators) {
        activate();
      }

      const launchWithTarget = (targetEl: HTMLElement) => {
        if (!mountedRef.current) return;
        const toRect = targetEl.getBoundingClientRect();
        if (toRect.width <= 0 || toRect.height <= 0) return;

        const toX = toRect.left + toRect.width / 2 - size / 2;
        const toY = toRect.top + toRect.height / 2 - size / 2;
        const endScale = toRect.width / size;
        const highestY = Math.min(fromY, toY);
        const controlY = Math.max(VIEWPORT_TOP_MARGIN_PX, highestY - MAX_ARC_LIFT_PX);

        const flight: FlightInstance = {
          id: nextIdRef.current++,
          itemKey: request.itemKey,
          target: request.target,
          delta,
          size,
          endScale,
          fromX,
          fromY,
          toX,
          toY,
          controlY,
          content: request.content,
          onArrive: request.onArrive,
        };
        flightsRef.current = [...flightsRef.current, flight];
        setFlights((prev) => [...prev, flight]);
      };

      const immediateTarget = findVisibleTarget(request.target);
      if (immediateTarget) {
        launchWithTarget(immediateTarget);
        return;
      }

      // Retry across two frames if the target mounts dynamically (e.g. ProductDetailPage pill)
      const raf1 = window.requestAnimationFrame(() => {
        const targetAfterFrame = findVisibleTarget(request.target);
        if (targetAfterFrame) {
          launchWithTarget(targetAfterFrame);
          return;
        }
        const raf2 = window.requestAnimationFrame(() => {
          const targetAfterSecondFrame = findVisibleTarget(request.target);
          if (targetAfterSecondFrame) {
            launchWithTarget(targetAfterSecondFrame);
          }
        });
        pendingRafsRef.current.push(raf2);
      });
      pendingRafsRef.current.push(raf1);
    },
    [cancelByItemKey]
  );

  const breakFavorite = useCallback(
    (request: BreakFavoriteRequest = {}) => {
      const delta = -1;
      const canceledOpposite = cancelByItemKey(request.itemKey, delta);
      if (canceledOpposite) return;

      if (typeof window === 'undefined' || prefersReducedMotion()) return;

      const activators = activatorsRef.current.favorites;
      for (const activate of activators) {
        activate();
      }

      const startBreak = () => {
        if (!mountedRef.current) return;
        const id = nextIdRef.current++;
        const instance: BreakIconInstance = {
          id,
          itemKey: request.itemKey,
          delta,
          onComplete: request.onComplete,
        };
        heartBreaksRef.current = [...heartBreaksRef.current, instance];
        setHeartBreaks((prev) => [...prev, instance]);
        const timerId = window.setTimeout(() => {
          heartBreakTimersRef.current.delete(id);
          const exists = heartBreaksRef.current.some((item) => item.id === id);
          if (!exists) return;
          heartBreaksRef.current = heartBreaksRef.current.filter((item) => item.id !== id);
          setHeartBreaks((prev) => prev.filter((item) => item.id !== id));
          if (!mountedRef.current) return;
          setBreakCompletions((prev) => ({
            ...prev,
            favorites: prev.favorites + 1,
          }));
          request.onComplete?.();
        }, HEART_BREAK_DURATION_MS);
        heartBreakTimersRef.current.set(id, timerId);
      };

      if (findVisibleTarget('favorites')) {
        startBreak();
        return;
      }

      const raf1 = window.requestAnimationFrame(() => {
        if (findVisibleTarget('favorites')) {
          startBreak();
          return;
        }
        const raf2 = window.requestAnimationFrame(() => {
          if (findVisibleTarget('favorites')) {
            startBreak();
          }
        });
        pendingRafsRef.current.push(raf2);
      });
      pendingRafsRef.current.push(raf1);
    },
    [cancelByItemKey]
  );

  const breakCart = useCallback(
    (request: BreakCartRequest = {}) => {
      const delta = -1;
      const canceledOpposite = cancelByItemKey(request.itemKey, delta);
      if (canceledOpposite) return;

      if (typeof window === 'undefined' || prefersReducedMotion()) return;

      const activators = activatorsRef.current.cart;
      for (const activate of activators) {
        activate();
      }

      const startBreak = () => {
        if (!mountedRef.current) return;
        const id = nextIdRef.current++;
        const instance: BreakIconInstance = {
          id,
          itemKey: request.itemKey,
          delta,
          onComplete: request.onComplete,
        };
        cartBreaksRef.current = [...cartBreaksRef.current, instance];
        setCartBreaks((prev) => [...prev, instance]);
        const timerId = window.setTimeout(() => {
          cartBreakTimersRef.current.delete(id);
          const exists = cartBreaksRef.current.some((item) => item.id === id);
          if (!exists) return;
          cartBreaksRef.current = cartBreaksRef.current.filter((item) => item.id !== id);
          setCartBreaks((prev) => prev.filter((item) => item.id !== id));
          if (!mountedRef.current) return;
          setBreakCompletions((prev) => ({
            ...prev,
            cart: prev.cart + 1,
          }));
          request.onComplete?.();
        }, CART_BREAK_DURATION_MS);
        cartBreakTimersRef.current.set(id, timerId);
      };

      if (findVisibleTarget('cart')) {
        startBreak();
        return;
      }

      const raf1 = window.requestAnimationFrame(() => {
        if (findVisibleTarget('cart')) {
          startBreak();
          return;
        }
        const raf2 = window.requestAnimationFrame(() => {
          if (findVisibleTarget('cart')) {
            startBreak();
          }
        });
        pendingRafsRef.current.push(raf2);
      });
      pendingRafsRef.current.push(raf1);
    },
    [cancelByItemKey]
  );

  const contextValue = useMemo<FlyToTargetContextValue>(
    () => ({
      flyTo,
      breakFavorite,
      breakCart,
      resetAll,
      arrivals,
      breakCompletions,
      highlighted,
      breaking,
      breakingCount,
      pending,
      registerTargetActivator,
    }),
    [
      arrivals,
      breakCart,
      breakCompletions,
      breakFavorite,
      breaking,
      breakingCount,
      flyTo,
      highlighted,
      pending,
      registerTargetActivator,
      resetAll,
    ]
  );

  return (
    <FlyToTargetContext.Provider value={contextValue}>
      {children}
      {typeof document !== 'undefined' && flights.length > 0
        ? createPortal(
            <div
              className="fixed top-0 left-0 w-full h-full z-[120] pointer-events-none overflow-hidden"
              aria-hidden="true"
            >
              {flights.map((flight) => (
                <FlyingItem
                  key={flight.id}
                  flight={flight}
                  onComplete={handleFlightComplete}
                />
              ))}
            </div>,
            document.body
          )
        : null}
    </FlyToTargetContext.Provider>
  );
}

const NOOP_CONTEXT: FlyToTargetContextValue = {
  flyTo: () => {},
  breakFavorite: () => {},
  breakCart: () => {},
  resetAll: () => {},
  arrivals: { favorites: 0, cart: 0 },
  breakCompletions: { favorites: 0, cart: 0 },
  highlighted: { favorites: false, cart: false },
  breaking: { favorites: false, cart: false },
  breakingCount: { favorites: 0, cart: 0 },
  pending: { favorites: 0, cart: 0 },
  registerTargetActivator: () => () => {},
};

export function useFlyTo(): FlyToTargetContextValue {
  return useContext(FlyToTargetContext) ?? NOOP_CONTEXT;
}

export function useFlyArrival(target: FlyTargetName): {
  arrivalCount: number;
  breakCompletionCount: number;
  highlighted: boolean;
  breaking: boolean;
  breakingId: number;
  pending: number;
} {
  const {
    arrivals,
    breakCompletions,
    highlighted,
    breaking,
    breakingCount,
    pending,
  } = useFlyTo();
  return {
    arrivalCount: arrivals[target],
    breakCompletionCount: breakCompletions[target],
    highlighted: highlighted[target],
    breaking: breaking[target],
    breakingId: breakingCount[target],
    pending: pending[target],
  };
}
