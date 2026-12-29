import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  evaluateCoupon,
  isValidCouponCode,
  normalizeCouponCode,
  type CouponEvaluation,
} from '../lib/coupons';
import {
  buildOrderWhatsappMessage,
  buildWhatsappUrl,
  getEffectiveDiscountPercent,
  getFinalPrice,
} from '../lib/format';
import {
  createOrderRecord,
  getCouponByCode,
  getUserCart,
  saveUserCart,
  type ValidatedOrderPayload,
} from '../services/storeService';
import {
  computeOrderLineTotal,
  computeOrderTotals,
  getProductAvailableStock,
} from '../lib/rbac';
import {
  buildOrderShippingPayload,
  hydrateShippingDetails,
  validateDeliveryDetails,
} from '../lib/deliveryDetails';
import { hasShippingQtyChangedForMethod } from '../lib/shippingRates';
import { useAuth } from './AuthContext';
import type { Coupon, Product, ShippingDetails } from '../types/store';

export interface CartItem {
  key: string; // `${productId}__${size}`
  productId: string;
  slug: string;
  name: string;
  size: string;
  price: number;
  originalPrice?: number;
  discountPercent?: number;
  imageUrl?: string;
  themeColor: string;
  qty: number;
  maxStock: number | null;
  unavailable?: boolean;
}

export const DEFAULT_SHIPPING_DETAILS: ShippingDetails = {
  postalCodeRaw: '',
  postalCode: '',
  method: null,
  cost: 0,
  isQuote: false,
  fullName: '',
  dni: '',
  phone: '',
  province: 'Misiones',
  city: '',
  address: '',
  branch: '',
  firstName: '',
  lastName: '',
  street: '',
  streetNumber: '',
  floorApt: '',
  neighborhood: '',
  references: '',
  shippingZoneId: '',
  shippingZoneName: '',
  mapsUrl: '',
  pickupAddress: '',
  accepted: false,
  acceptedPairCount: undefined,
};

interface ShopContextValue {
  cart: CartItem[];
  favorites: string[];
  cartCount: number;
  cartTotal: number;
  appliedCouponCode: string | null;
  appliedCoupon: Coupon | null;
  couponEvaluation: CouponEvaluation;
  couponValidating: boolean;
  couponVerifyError: string | null;
  couponNotice: string | null;
  applyCoupon: (coupon: Coupon) => void;
  removeCoupon: () => void;
  clearCoupon: () => void;
  revalidateAppliedCoupon: (options?: { force?: boolean }) => Promise<void>;
  shippingDetails: ShippingDetails;
  setShippingDetails: (
    next: ShippingDetails | ((prev: ShippingDetails) => ShippingDetails)
  ) => void;
  addToCart: (product: Product, size: string, maxStock?: number | null) => void;
  syncCartWithProducts: (products: Product[]) => void;
  updateCartQty: (key: string, delta: number) => void;
  removeFromCart: (key: string) => void;
  clearCart: () => void;
  toggleFavorite: (productId: string) => void;
  isFavorite: (productId: string) => boolean;
  buildOrderWhatsappUrl: (
    whatsappNumber: string,
    shipping?: ShippingDetails | null,
    orderId?: string
  ) => string | null;
  submitOrder: (options?: {
    shipping?: ShippingDetails | null;
    customerNotes?: string;
  }) => Promise<{ orderId: string; order?: ValidatedOrderPayload } | { error: string; code?: string }>;
}

const CART_KEY = 'julu_cart_v1';
const FAVORITES_KEY = 'julu_favorites_v1';
const SHIPPING_KEY = 'julu_shipping_v1';
const COUPON_KEY = 'julu_coupon_v1';

const ShopContext = createContext<ShopContextValue | null>(null);

function loadJson<T>(key: string, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function ShopProvider({ children }: { children: ReactNode }) {
  const [cart, setCart] = useState<CartItem[]>(() => {
    const stored = loadJson<unknown>(CART_KEY, []);
    return Array.isArray(stored)
      ? (stored as CartItem[]).map((item) => ({
          ...item,
          maxStock:
            typeof item.maxStock === 'number' && Number.isFinite(item.maxStock)
              ? Math.max(0, Math.floor(item.maxStock))
              : null,
        }))
      : [];
  });

  const [favorites, setFavorites] = useState<string[]>(() => {
    const stored = loadJson<unknown>(FAVORITES_KEY, []);
    return Array.isArray(stored) ? stored.filter((id): id is string => typeof id === 'string') : [];
  });

  const [shippingDetails, setShippingDetails] = useState<ShippingDetails>(() => {
    const stored = loadJson<unknown>(SHIPPING_KEY, null);
    return hydrateShippingDetails(stored, DEFAULT_SHIPPING_DETAILS);
  });

  const [appliedCouponCode, setAppliedCouponCode] = useState<string | null>(() => {
    try {
      const raw = window.localStorage.getItem(COUPON_KEY);
      if (!raw) return null;
      const clean = normalizeCouponCode(raw);
      return isValidCouponCode(clean) ? clean : null;
    } catch {
      return null;
    }
  });
  const [appliedCouponDoc, setAppliedCouponDoc] = useState<Coupon | null>(null);
  const [couponValidating, setCouponValidating] = useState(false);
  const [couponVerifyError, setCouponVerifyError] = useState<string | null>(null);
  const [couponNotice, setCouponNotice] = useState<string | null>(null);

  const activeCouponCodeRef = useRef<string | null>(appliedCouponCode);
  const couponReqIdRef = useRef(0);
  const skipNextRevalidateCodeRef = useRef<string | null>(null);

  useEffect(() => {
    activeCouponCodeRef.current = appliedCouponCode;
  }, [appliedCouponCode]);

  const { user } = useAuth();
  const cartHydratedUidRef = useRef<string | null>(null);
  const skipNextRemoteSaveRef = useRef(false);
  const submittingOrderRef = useRef(false);

  useEffect(() => {
    try {
      window.localStorage.setItem(CART_KEY, JSON.stringify(cart));
    } catch {
      // Ignore storage quota errors
    }
  }, [cart]);

  // Hydrate remote cart once per signed-in verified user without wiping local items.
  useEffect(() => {
    if (!user || !user.emailVerified) {
      cartHydratedUidRef.current = null;
      return;
    }
    if (cartHydratedUidRef.current === user.uid) return;
    let active = true;
    void (async () => {
      try {
        const remote = await getUserCart(user.uid);
        if (!active) return;
        cartHydratedUidRef.current = user.uid;
        if (remote && remote.length > 0) {
          setCart((prev) => {
            if (prev.length === 0) {
              skipNextRemoteSaveRef.current = true;
              return remote.map((it) => ({
                ...it,
                maxStock:
                  typeof it.maxStock === 'number' && Number.isFinite(it.maxStock)
                    ? Math.max(0, Math.floor(it.maxStock))
                    : null,
              }));
            }
            const merged = new Map<string, CartItem>();
            for (const r of remote) {
              merged.set(r.key, {
                ...r,
                maxStock:
                  typeof r.maxStock === 'number' && Number.isFinite(r.maxStock)
                    ? Math.max(0, Math.floor(r.maxStock))
                    : null,
              });
            }
            for (const local of prev) {
              const existing = merged.get(local.key);
              merged.set(local.key, existing ? { ...local, qty: Math.max(local.qty, existing.qty) } : local);
            }
            return Array.from(merged.values()).slice(0, 50);
          });
        }
      } catch {
        // Keep localStorage cart if offline
      }
    })();
    return () => {
      active = false;
    };
  }, [user]);

  // Debounced cart sync to Firestore carts/{uid}.
  useEffect(() => {
    if (!user || !user.emailVerified) return;
    if (cartHydratedUidRef.current !== user.uid) return;
    if (skipNextRemoteSaveRef.current) {
      skipNextRemoteSaveRef.current = false;
      return;
    }
    const timer = window.setTimeout(() => {
      void saveUserCart(user.uid, cart).catch(() => {
        // Ignore transient sync failure; localStorage remains source of truth offline
      });
    }, 1200);
    return () => {
      window.clearTimeout(timer);
    };
  }, [cart, user]);

  useEffect(() => {
    try {
      window.localStorage.setItem(FAVORITES_KEY, JSON.stringify(favorites));
    } catch {
      // Ignore storage quota errors
    }
  }, [favorites]);

  useEffect(() => {
    try {
      window.localStorage.setItem(SHIPPING_KEY, JSON.stringify(shippingDetails));
    } catch {
      // Ignore storage quota errors
    }
  }, [shippingDetails]);

  useEffect(() => {
    try {
      if (appliedCouponCode) {
        window.localStorage.setItem(COUPON_KEY, appliedCouponCode);
      } else {
        window.localStorage.removeItem(COUPON_KEY);
      }
    } catch {
      // Ignore storage quota errors
    }
  }, [appliedCouponCode]);

  const addToCart = useCallback(
    (product: Product, size: string, maxStock?: number | null) => {
      if (product.unavailable === true) return;
      const resolvedMax =
        maxStock !== undefined && maxStock !== null
          ? Math.max(0, Math.floor(maxStock))
          : getProductAvailableStock(product);
      if (resolvedMax !== null && resolvedMax <= 0) return;

      const cleanSize = size.trim() || 'Único';
      const key = `${product.id}__${cleanSize}`;
      const finalPrice = getFinalPrice(product);
      const effectivePct = getEffectiveDiscountPercent(product);
      const originalPrice = effectivePct > 0 ? product.price : undefined;
      const discountPercent = effectivePct > 0 ? effectivePct : undefined;
      const variant = product.colorVariants?.find((cv) => cv.color === cleanSize);
      const effectiveImage = variant?.images?.[0]?.secureUrl || product.images[0]?.secureUrl;

      setCart((prev) => {
        const otherQty = variant
          ? 0
          : prev.reduce(
              (sum, item) =>
                item.productId === product.id && item.key !== key ? sum + item.qty : sum,
              0
            );
        const allowedForKey =
          resolvedMax !== null ? Math.max(0, resolvedMax - otherQty) : null;
        if (allowedForKey !== null && allowedForKey <= 0) return prev;

        const existing = prev.find((item) => item.key === key);
        if (existing) {
          const nextQty =
            allowedForKey !== null
              ? Math.min(allowedForKey, existing.qty + 1)
              : existing.qty + 1;
          return prev.map((item) =>
            item.key === key
              ? {
                  ...item,
                  qty: Math.max(1, nextQty),
                  price: finalPrice,
                  originalPrice,
                  discountPercent,
                  name: product.name,
                  slug: product.slug,
                  imageUrl: effectiveImage,
                  themeColor: product.themeColor,
                  maxStock: resolvedMax,
                  unavailable: false,
                }
              : item
          );
        }
        return [
          ...prev,
          {
            key,
            productId: product.id,
            slug: product.slug,
            name: product.name,
            size: cleanSize,
            price: finalPrice,
            originalPrice,
            discountPercent,
            imageUrl: effectiveImage,
            themeColor: product.themeColor,
            qty: 1,
            maxStock: resolvedMax,
            unavailable: false,
          },
        ];
      });
    },
    []
  );

  const syncCartWithProducts = useCallback((products: Product[]) => {
    if (products.length === 0) return;
    const byId = new Map<string, Product>();
    for (const p of products) {
      byId.set(p.id, p);
    }

    setCart((prev) => {
      if (prev.length === 0) return prev;
      let changed = false;
      const remainingByProduct = new Map<string, number>();

      const next = prev.map((item) => {
        const p = byId.get(item.productId);
        if (!p) return item;
        const nextPrice = getFinalPrice(p);
        const effectivePct = getEffectiveDiscountPercent(p);
        const nextOrig = effectivePct > 0 ? p.price : undefined;
        const nextPct = effectivePct > 0 ? effectivePct : undefined;
        const variant = p.colorVariants?.find((cv) => cv.color === item.size);
        const nextImage = variant?.images?.[0]?.secureUrl || p.images[0]?.secureUrl;
        const nextMaxStock = variant ? Math.max(0, Math.floor(variant.stock)) : getProductAvailableStock(p);

        let nextQty = item.qty;
        let nextUnavailable = p.unavailable === true;

        if (nextMaxStock !== null) {
          if (nextMaxStock <= 0) {
            nextUnavailable = true;
          } else if (variant) {
            nextQty = Math.min(item.qty, nextMaxStock);
          } else {
            const remaining = remainingByProduct.has(p.id)
              ? remainingByProduct.get(p.id)!
              : nextMaxStock;
            if (remaining <= 0) {
              nextUnavailable = true;
            } else {
              nextQty = Math.min(item.qty, remaining);
              remainingByProduct.set(p.id, Math.max(0, remaining - nextQty));
            }
          }
        }

        if (
          item.price === nextPrice &&
          item.originalPrice === nextOrig &&
          item.discountPercent === nextPct &&
          item.name === p.name &&
          item.slug === p.slug &&
          item.imageUrl === nextImage &&
          item.themeColor === p.themeColor &&
          item.maxStock === nextMaxStock &&
          item.qty === nextQty &&
          Boolean(item.unavailable) === nextUnavailable
        ) {
          return item;
        }
        changed = true;
        return {
          ...item,
          price: nextPrice,
          originalPrice: nextOrig,
          discountPercent: nextPct,
          name: p.name,
          slug: p.slug,
          imageUrl: nextImage,
          themeColor: p.themeColor,
          maxStock: nextMaxStock,
          qty: nextQty,
          unavailable: nextUnavailable,
        };
      });
      return changed ? next : prev;
    });
  }, []);

  const updateCartQty = useCallback((key: string, delta: number) => {
    setCart((prev) => {
      const target = prev.find((item) => item.key === key);
      if (!target) return prev;
      const isColorVariant = Boolean(target.size && target.size !== 'Único');
      const otherQty = isColorVariant
        ? 0
        : prev.reduce(
            (sum, item) =>
              item.productId === target.productId && item.key !== key ? sum + item.qty : sum,
            0
          );
      return prev
        .map((item) => {
          if (item.key !== key) return item;
          const next = item.qty + delta;
          if (next <= 0) return null;
          if (delta > 0 && item.maxStock !== null) {
            const allowedForKey = Math.max(0, item.maxStock - otherQty);
            if (allowedForKey <= 0) return item;
            return { ...item, qty: Math.min(allowedForKey, next) };
          }
          return { ...item, qty: next };
        })
        .filter((item): item is CartItem => item !== null);
    });
  }, []);

  const removeFromCart = useCallback((key: string) => {
    setCart((prev) => prev.filter((item) => item.key !== key));
  }, []);

  const clearCart = useCallback(() => {
    setCart([]);
  }, []);

  const toggleFavorite = useCallback((productId: string) => {
    setFavorites((prev) =>
      prev.includes(productId)
        ? prev.filter((id) => id !== productId)
        : [...prev, productId]
    );
  }, []);

  const isFavorite = useCallback(
    (productId: string) => favorites.includes(productId),
    [favorites]
  );

  const cartCount = useMemo(
    () => cart.reduce((acc, item) => acc + item.qty, 0),
    [cart]
  );

  const cartTotal = useMemo(
    () =>
      cart.reduce(
        // Canonical discount model: item.price is already net of item.discountPercent.
        (acc, item) => (item.unavailable ? acc : acc + computeOrderLineTotal(item.price, item.qty)),
        0
      ),
    [cart]
  );

  const applyCoupon = useCallback((coupon: Coupon) => {
    const clean = normalizeCouponCode(coupon.code);
    couponReqIdRef.current += 1;
    activeCouponCodeRef.current = clean;
    skipNextRevalidateCodeRef.current = clean;
    try {
      window.localStorage.setItem(COUPON_KEY, clean);
    } catch {
      // Ignore storage quota errors
    }
    setAppliedCouponCode(clean);
    setAppliedCouponDoc({ ...coupon, code: clean });
    setCouponVerifyError(null);
    setCouponNotice(null);
    setCouponValidating(false);
  }, []);

  const removeCoupon = useCallback(() => {
    couponReqIdRef.current += 1;
    activeCouponCodeRef.current = null;
    skipNextRevalidateCodeRef.current = null;
    try {
      window.localStorage.removeItem(COUPON_KEY);
    } catch {
      // Ignore storage quota errors
    }
    setAppliedCouponCode(null);
    setAppliedCouponDoc(null);
    setCouponVerifyError(null);
    setCouponNotice(null);
    setCouponValidating(false);
  }, []);

  const revalidateAppliedCoupon = useCallback(
    async (options?: { force?: boolean }): Promise<void> => {
      const code = activeCouponCodeRef.current;
      if (!code) {
        couponReqIdRef.current += 1;
        setAppliedCouponDoc(null);
        setCouponVerifyError(null);
        setCouponValidating(false);
        return;
      }

      if (!options?.force && skipNextRevalidateCodeRef.current === code) {
        skipNextRevalidateCodeRef.current = null;
        return;
      }
      skipNextRevalidateCodeRef.current = null;

      const reqId = ++couponReqIdRef.current;
      setCouponValidating(true);
      setCouponVerifyError(null);
      setCouponNotice(null);

      let timeoutId: number | null = null;
      try {
        const timeoutPromise = new Promise<never>((_, reject) => {
          timeoutId = window.setTimeout(() => {
            reject(new Error('coupon_verify_timeout'));
          }, 8000);
        });

        const fresh = await Promise.race([getCouponByCode(code), timeoutPromise]);

        // Discard stale responses if the user removed or changed the coupon while loading
        if (
          reqId !== couponReqIdRef.current ||
          activeCouponCodeRef.current !== code
        ) {
          return;
        }

        if (!fresh) {
          activeCouponCodeRef.current = null;
          try {
            window.localStorage.removeItem(COUPON_KEY);
          } catch {
            // Ignore storage quota errors
          }
          setAppliedCouponCode(null);
          setAppliedCouponDoc(null);
          setCouponVerifyError(null);
          setCouponNotice('El cupón aplicado ya no existe o está inactivo.');
          return;
        }

        setAppliedCouponDoc({ ...fresh, code: normalizeCouponCode(fresh.code) });
        setCouponVerifyError(null);
        setCouponNotice(null);
      } catch {
        if (
          reqId !== couponReqIdRef.current ||
          activeCouponCodeRef.current !== code
        ) {
          return;
        }
        // Do not apply discount if verification failed; allow sending order without coupon
        setAppliedCouponDoc(null);
        setCouponVerifyError('No pudimos verificar el cupón');
      } finally {
        if (timeoutId !== null) {
          window.clearTimeout(timeoutId);
        }
        if (reqId === couponReqIdRef.current) {
          setCouponValidating(false);
        }
      }
    },
    []
  );

  // Single source of truth: appliedCoupon is derived strictly from appliedCouponCode
  const appliedCoupon = useMemo<Coupon | null>(() => {
    if (!appliedCouponCode || couponVerifyError) return null;
    if (!appliedCouponDoc || appliedCouponDoc.code !== appliedCouponCode) return null;
    return appliedCouponDoc;
  }, [appliedCouponCode, appliedCouponDoc, couponVerifyError]);

  const couponEvaluation = useMemo(
    () => evaluateCoupon(appliedCoupon, cart),
    [appliedCoupon, cart]
  );

  // If total unit count changes after the buyer accepted carrier shipping, require re-accepting.
  // "envioZona" and "retiroVendedor" have fixed pricing independent of unit count.
  useEffect(() => {
    setShippingDetails((prev) => {
      if (
        prev.accepted &&
        hasShippingQtyChangedForMethod(prev.method, prev.acceptedPairCount, cartCount)
      ) {
        return {
          ...prev,
          accepted: false,
        };
      }
      return prev;
    });
  }, [cartCount]);

  const buildOrderWhatsappUrl = useCallback(
    (
      whatsappNumber: string,
      shippingOverride?: ShippingDetails | null,
      orderId?: string
    ) => {
      if (cart.length === 0) return null;
      if (cart.some((item) => item.unavailable === true)) return null;
      const activeShipping = shippingOverride ?? shippingDetails;
      if (!activeShipping.accepted || !activeShipping.method || activeShipping.method === 'coordinar') {
        return null;
      }
      if (
        hasShippingQtyChangedForMethod(
          activeShipping.method,
          activeShipping.acceptedPairCount,
          cartCount
        )
      ) {
        return null;
      }
      const shippingPayload = buildOrderShippingPayload(activeShipping.method, activeShipping);
      if (validateDeliveryDetails(activeShipping.method, shippingPayload).length > 0) {
        return null;
      }
      const isFixedNewMethod =
        activeShipping.method === 'envioZona' || activeShipping.method === 'retiroVendedor';
      const shippingIsQuote = isFixedNewMethod ? false : activeShipping.isQuote === true;
      const shippingCost =
        activeShipping.method === 'retiroVendedor' || shippingIsQuote
          ? 0
          : activeShipping.cost;
      const message = buildOrderWhatsappMessage({
        orderId,
        items: cart.map((item) => ({
          name: item.name,
          size: item.size,
          qty: item.qty,
          price: item.price,
          discountPercent: item.discountPercent,
        })),
        subtotal: cartTotal,
        coupon:
          appliedCoupon && couponEvaluation.valid && couponEvaluation.discountAmount > 0
            ? {
                code: appliedCoupon.code,
                discountAmount: couponEvaluation.discountAmount,
              }
            : null,
        shipping: {
          method: activeShipping.method,
          cost: shippingCost,
          isQuote: shippingIsQuote,
          postalCode: shippingPayload.postalCode ?? '',
          fullName: shippingPayload.fullName ?? '',
          dni: shippingPayload.dni ?? '',
          phone: shippingPayload.phone ?? '',
          province: shippingPayload.province ?? 'Misiones',
          city: shippingPayload.city ?? '',
          address: shippingPayload.address ?? '',
          branch: shippingPayload.branch ?? '',
          firstName: shippingPayload.firstName ?? '',
          lastName: shippingPayload.lastName ?? '',
          street: shippingPayload.street ?? '',
          streetNumber: shippingPayload.streetNumber ?? '',
          floorApt: shippingPayload.floorApt ?? '',
          neighborhood: shippingPayload.neighborhood ?? '',
          references: shippingPayload.references ?? '',
          shippingZoneId: shippingPayload.shippingZoneId ?? '',
          shippingZoneName: shippingPayload.shippingZoneName ?? '',
          mapsUrl: shippingPayload.mapsUrl ?? '',
          pickupAddress: shippingPayload.pickupAddress ?? '',
        },
      });
      return buildWhatsappUrl(whatsappNumber, message);
    },
    [appliedCoupon, cart, cartCount, cartTotal, couponEvaluation, shippingDetails]
  );

  const submitOrder = useCallback(
    async (options?: {
      shipping?: ShippingDetails | null;
      customerNotes?: string;
    }): Promise<
      { orderId: string; order?: ValidatedOrderPayload } | { error: string; code?: string }
    > => {
      if (submittingOrderRef.current) {
        return { error: 'Ya estamos registrando tu pedido, aguardá un momento.' };
      }
      if (!user || !user.emailVerified || !user.email) {
        return { error: 'Iniciá sesión con Google para confirmar el pedido.' };
      }
      if (cart.length === 0) {
        return { error: 'Tu carrito está vacío.' };
      }
      if (cart.some((item) => item.unavailable === true)) {
        return { error: 'Quitá los productos no disponibles antes de confirmar.' };
      }
      // Enforce public stock availability across all sizes of each product
      const qtyByProduct = new Map<string, { name: string; qty: number; maxStock: number | null }>();
      for (const item of cart) {
        const prev = qtyByProduct.get(item.productId);
        if (prev) {
          prev.qty += item.qty;
          if (item.maxStock !== null) {
            prev.maxStock =
              prev.maxStock === null ? item.maxStock : Math.min(prev.maxStock, item.maxStock);
          }
        } else {
          qtyByProduct.set(item.productId, {
            name: item.name,
            qty: item.qty,
            maxStock: item.maxStock,
          });
        }
      }
      for (const entry of qtyByProduct.values()) {
        if (entry.maxStock !== null && entry.qty > entry.maxStock) {
          return {
            error: `Solo hay ${entry.maxStock} unidad(es) disponible(s) de "${entry.name}". Ajustá la cantidad en tu carrito.`,
          };
        }
      }

      const activeShipping = options?.shipping ?? shippingDetails;
      if (!activeShipping.accepted || !activeShipping.method) {
        return { error: 'Confirmá el método y los datos de envío antes de registrar el pedido.' };
      }
      if (activeShipping.method === 'coordinar') {
        return {
          error: 'Este método de envío ya no está disponible. Elegí otro método de entrega.',
        };
      }
      if (
        hasShippingQtyChangedForMethod(
          activeShipping.method,
          activeShipping.acceptedPairCount,
          cartCount
        )
      ) {
        return {
          error: 'Cambió la cantidad de productos. Revisá y volvé a aceptar los datos de envío.',
        };
      }
      const shippingPayload = buildOrderShippingPayload(activeShipping.method, activeShipping);
      const deliveryErrors = validateDeliveryDetails(activeShipping.method, shippingPayload);
      if (deliveryErrors.length > 0) {
        return { error: deliveryErrors[0] };
      }

      submittingOrderRef.current = true;
      const rawDiscountAmount =
        appliedCoupon && couponEvaluation.valid && couponEvaluation.discountAmount > 0
          ? couponEvaluation.discountAmount
          : 0;
      const isFixedNewMethod =
        activeShipping.method === 'envioZona' || activeShipping.method === 'retiroVendedor';
      const isQuote = isFixedNewMethod ? false : activeShipping.isQuote === true;
      const rawShippingCost =
        activeShipping.method === 'retiroVendedor' ? 0 : activeShipping.cost;
      const {
        subtotal,
        discountAmount,
        shippingCost,
        total,
      } = computeOrderTotals({
        lineTotals: cart.map((item) => computeOrderLineTotal(item.price, item.qty)),
        discountAmount: rawDiscountAmount,
        shippingCost: rawShippingCost,
        isQuote,
      });
      const couponCode = discountAmount > 0 && appliedCoupon ? appliedCoupon.code : '';

      try {
        let validatedOrder: ValidatedOrderPayload | undefined;
        const orderId = await createOrderRecord({
          userId: user.uid,
          customerEmail: user.email,
          customerName:
            (shippingPayload.fullName ?? '').trim() ||
            user.displayName?.trim() ||
            user.email.split('@')[0] ||
            'Cliente',
          customerPhone: (shippingPayload.phone ?? '').trim(),
          items: cart.map((item) => ({
            productId: item.productId,
            slug: item.slug,
            name: item.name,
            size: item.size || 'Único',
            qty: item.qty,
            unitPrice: item.price,
            discountPercent: item.discountPercent ?? 0,
            imageUrl: item.imageUrl ?? '',
          })),
          subtotal,
          discountAmount,
          couponCode,
          shippingMethod: activeShipping.method,
          shippingCost,
          isQuote,
          shipping: shippingPayload,
          total,
          customerNotes: (options?.customerNotes ?? '').trim().slice(0, 500),
          onValidated: (order) => {
            validatedOrder = order;
          },
        });
        return { orderId, order: validatedOrder };
      } catch (err) {
        let code: string | undefined =
          typeof err === 'object' && err !== null && 'code' in err && typeof (err as { code?: unknown }).code === 'string'
            ? (err as { code: string }).code
            : undefined;
        let message = err instanceof Error && err.message ? err.message : 'No se pudo registrar el pedido.';
        if (err instanceof Error && err.message) {
          try {
            const parsed = JSON.parse(err.message) as { code?: unknown; error?: unknown };
            if (typeof parsed.code === 'string' && parsed.code.trim()) {
              code = parsed.code.trim();
            }
            if (typeof parsed.error === 'string' && parsed.error.trim()) {
              message = parsed.error.trim();
            }
          } catch {
            // Keep raw message if not JSON
          }
        }
        if (!code && message.toLowerCase().includes('permission-denied')) {
          code = 'permission-denied';
        }
        return {
          code: code || 'order-save-error',
          error: message,
        };
      } finally {
        submittingOrderRef.current = false;
      }
    },
    [appliedCoupon, cart, cartCount, cartTotal, couponEvaluation, shippingDetails, user]
  );

  return (
    <ShopContext.Provider
      value={{
        cart,
        favorites,
        cartCount,
        cartTotal,
        appliedCouponCode,
        appliedCoupon,
        couponEvaluation,
        couponValidating,
        couponVerifyError,
        couponNotice,
        applyCoupon,
        removeCoupon,
        clearCoupon: removeCoupon,
        revalidateAppliedCoupon,
        shippingDetails,
        setShippingDetails,
        addToCart,
        syncCartWithProducts,
        updateCartQty,
        removeFromCart,
        clearCart,
        toggleFavorite,
        isFavorite,
        buildOrderWhatsappUrl,
        submitOrder,
      }}
    >
      {children}
    </ShopContext.Provider>
  );
}

export function useShop() {
  const ctx = useContext(ShopContext);
  if (!ctx) throw new Error('useShop debe usarse dentro de ShopProvider');
  return ctx;
}
