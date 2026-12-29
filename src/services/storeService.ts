import {
  collection as rtCollection,
  deleteField as rtDeleteField,
  doc as rtDoc,
  limit as rtLimit,
  onSnapshot,
  query as rtQuery,
  runTransaction,
  serverTimestamp as rtServerTimestamp,
  where as rtWhere,
} from 'firebase/firestore';
import {
  Timestamp,
  addDoc,
  collection,
  deleteDoc,
  deleteField,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type DocumentData,
  type QueryDocumentSnapshot,
} from 'firebase/firestore/lite';
import { auth, db, realtimeDb } from '../firebase/config';
import {
  handleFirestoreError,
  isTransientNetworkError,
  OperationType,
} from '../firebase/errors';
import {
  FIELD_LIMITS,
  filterAllowedSizes,
  isAllowedSizeLabel,
  isValidHexColor,
  isValidHttpsUrl,
  normalizeHex,
  normalizeSizeLabel,
  slugify,
} from '../lib/format';
import { buildCategoryCascadeDeletePlan } from '../lib/categories';
import { cleanBrandValue, cleanModelValue } from '../lib/brands';
import {
  CUSTOM_COLOR_MAX_LENGTH,
  PRODUCT_COLORS_MAX_COUNT,
  canonicalizeColorName,
  resolveProductColorHex,
  sanitizeColorName,
} from '../lib/colorVariants';
import {
  SHIPPING_MAX_PRICE,
  sanitizeShippingRates,
} from '../lib/shippingRates';
import { isValidGoogleMapsUrl } from '../lib/googleMaps';
import { isValidCouponCode, normalizeCouponCode } from '../lib/coupons';
import {
  aggregateOrderItemQuantities,
  canTransitionOrderStatus,
  computeInventoryTransition,
  computeOrderLineTotal,
  computeOrderTotals,
  normalizeInventoryState,
  sanitizeInventoryValues,
  type OrderValidationResult,
} from '../lib/rbac';
import { CLOUDINARY_ASSET_FOLDER, CLOUDINARY_CLOUD_NAME } from '../lib/cloudinary';
import { sanitizeAndValidateProductImages } from '../lib/cloudinaryUrl.ts';
import {
  DEFAULT_STORE_SETTINGS,
  type Category,
  type ColorMode,
  type ColorVariant,
  type Coupon,
  type CouponType,
  type InventoryColorVariant,
  type InventoryItem,
  type Order,
  type OrderItem,
  type OrderShippingSummary,
  type OrderStatus,
  type Product,
  type ProductImage,
  type ProductSize,
  type ProductSpec,
  type Promo,
  type SellerPickup,
  type ShippingMethodKey,
  type ShippingZone,
  type StoreSettings,
  type UserProfile,
  type UserRole,
} from '../types/store';

function sanitizeProductColors(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of raw) {
    const clean = canonicalizeColorName(item, CUSTOM_COLOR_MAX_LENGTH);
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      out.push(clean);
      if (out.length >= PRODUCT_COLORS_MAX_COUNT) break;
    }
  }
  return out;
}

function sanitizeProductSpecs(raw: unknown): ProductSpec[] {
  if (!Array.isArray(raw)) return [];
  const out: ProductSpec[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const label =
      typeof (item as { label?: unknown }).label === 'string'
        ? (item as { label: string }).label.trim().slice(0, FIELD_LIMITS.specLabel)
        : '';
    const value =
      typeof (item as { value?: unknown }).value === 'string'
        ? (item as { value: string }).value.trim().slice(0, FIELD_LIMITS.specValue)
        : '';
    if (!label || !value) continue;
    out.push({ label, value });
    if (out.length >= FIELD_LIMITS.productMaxSpecs) break;
  }
  return out;
}

function mapProductData(id: string, d: Record<string, unknown>): Product {
  const rawSizes = Array.isArray(d.sizes) ? d.sizes : [];
  const rawImages = Array.isArray(d.images) ? d.images : [];
  const brand = cleanBrandValue(d.brand, FIELD_LIMITS.productBrand);
  const model = cleanModelValue(d.model, FIELD_LIMITS.productModel);
  return {
    id,
    name: typeof d.name === 'string' ? d.name : '',
    slug: typeof d.slug === 'string' ? d.slug : id,
    ...(brand ? { brand } : {}),
    ...(model ? { model } : {}),
    description: typeof d.description === 'string' ? d.description : '',
    price: typeof d.price === 'number' && Number.isFinite(d.price) ? d.price : 0,
    discountEnabled: d.discountEnabled === true,
    discountPercent:
      typeof d.discountPercent === 'number' && Number.isFinite(d.discountPercent)
        ? Math.min(
            FIELD_LIMITS.discountMaxPercent,
            Math.max(0, Math.round(d.discountPercent))
          )
        : 0,
    currency: 'ARS',
    categoryId: typeof d.categoryId === 'string' ? d.categoryId : '',
    sizes: rawSizes
      .filter((s): s is ProductSize => !!s && typeof s.label === 'string')
      .map((s) => ({
        label: String(s.label),
        stock: typeof s.stock === 'number' && Number.isFinite(s.stock) ? s.stock : 0,
      })),
    colors: sanitizeProductColors(d.colors),
    colorVariants: Array.isArray(d.colorVariants)
      ? d.colorVariants
          .filter((cv): cv is Record<string, unknown> => !!cv && typeof cv.color === 'string')
          .map((cv) => {
            const colorName = canonicalizeColorName(cv.color, CUSTOM_COLOR_MAX_LENGTH);
            const rawHex = typeof cv.hex === 'string' && isValidHexColor(cv.hex)
              ? normalizeHex(cv.hex)
              : undefined;
            return {
              color: colorName,
              ...(rawHex ? { hex: rawHex } : {}),
              stock: typeof cv.stock === 'number' && Number.isFinite(cv.stock) ? Math.max(0, Math.round(cv.stock)) : 0,
              images: Array.isArray(cv.images)
                ? cv.images
                    .filter((img): img is ProductImage => !!img && typeof img.secureUrl === 'string')
                    .map((img) => ({
                      secureUrl: String(img.secureUrl),
                      publicId: typeof img.publicId === 'string' ? img.publicId : '',
                    }))
                : [],
            };
          })
          .filter((cv) => cv.color.length > 0)
      : undefined,
    specs: sanitizeProductSpecs(d.specs),
    images: rawImages
      .filter((img): img is ProductImage => !!img && typeof img.secureUrl === 'string')
      .map((img) => ({
        secureUrl: String(img.secureUrl),
        publicId: typeof img.publicId === 'string' ? img.publicId : '',
      })),
    themeColor: normalizeHex(typeof d.themeColor === 'string' ? d.themeColor : '#253528'),
    colorMode: d.colorMode === 'auto' ? 'auto' : 'manual',
    badge: typeof d.badge === 'string' ? d.badge : '',
    featured: d.featured === true,
    active: d.active === true,
    unavailable: d.unavailable === true,
    availableStock:
      typeof d.availableStock === 'number' && Number.isFinite(d.availableStock)
        ? Math.max(0, Math.floor(d.availableStock))
        : undefined,
    createdAt: (d.createdAt as Timestamp | null) ?? null,
  };
}

function mapProduct(snap: QueryDocumentSnapshot<DocumentData>): Product {
  return mapProductData(snap.id, snap.data());
}

function mapCategoryData(id: string, d: Record<string, unknown>): Category {
  const rawParentId = typeof d.parentId === 'string' ? d.parentId.trim() : '';
  return {
    id,
    name: typeof d.name === 'string' ? d.name : '',
    slug: typeof d.slug === 'string' ? d.slug : id,
    order: typeof d.order === 'number' && Number.isFinite(d.order) ? d.order : 0,
    active: d.active === true,
    ...(rawParentId ? { parentId: rawParentId } : {}),
  };
}

function mapCategory(snap: QueryDocumentSnapshot<DocumentData>): Category {
  return mapCategoryData(snap.id, snap.data());
}

function mapPromoData(id: string, d: Record<string, unknown>): Promo {
  const rawProductIds = Array.isArray(d.productIds) ? d.productIds : [];
  const rawPercent =
    typeof d.discountPercent === 'number' && Number.isFinite(d.discountPercent)
      ? Math.round(d.discountPercent)
      : 1;
  return {
    id,
    name: typeof d.name === 'string' ? d.name : '',
    description: typeof d.description === 'string' ? d.description : '',
    productIds: rawProductIds
      .filter((pid): pid is string => typeof pid === 'string' && pid.trim().length > 0)
      .slice(0, FIELD_LIMITS.promoMaxProducts),
    discountPercent: Math.min(
      FIELD_LIMITS.discountMaxPercent,
      Math.max(FIELD_LIMITS.discountMinPercent, rawPercent)
    ),
    startsAt: (d.startsAt as Timestamp | null) ?? null,
    endsAt: (d.endsAt as Timestamp | null) ?? null,
    active: d.active === true,
  };
}

function mapPromo(snap: QueryDocumentSnapshot<DocumentData>): Promo {
  return mapPromoData(snap.id, snap.data());
}

function mapCouponData(id: string, d: Record<string, unknown>): Coupon {
  const type: CouponType = d.type === 'fixed' ? 'fixed' : 'percent';
  const rawValue = typeof d.value === 'number' && Number.isFinite(d.value) ? d.value : 0;
  const value =
    type === 'percent'
      ? Math.min(
          FIELD_LIMITS.discountMaxPercent,
          Math.max(FIELD_LIMITS.discountMinPercent, Math.round(rawValue))
        )
      : Math.min(FIELD_LIMITS.couponMaxAmount, Math.max(0, Math.round(rawValue)));
  const minSubtotal =
    typeof d.minSubtotal === 'number' && Number.isFinite(d.minSubtotal)
      ? Math.min(FIELD_LIMITS.couponMaxAmount, Math.max(0, Math.round(d.minSubtotal)))
      : 0;
  const maxDiscount =
    typeof d.maxDiscount === 'number' && Number.isFinite(d.maxDiscount)
      ? Math.min(FIELD_LIMITS.couponMaxAmount, Math.max(0, Math.round(d.maxDiscount)))
      : 0;
  const codeRaw = typeof d.code === 'string' && d.code.trim() ? d.code : id;
  return {
    code: normalizeCouponCode(codeRaw),
    title: typeof d.title === 'string' ? d.title : '',
    type,
    value,
    minSubtotal,
    maxDiscount,
    startsAt: (d.startsAt as Timestamp | null) ?? null,
    endsAt: (d.endsAt as Timestamp | null) ?? null,
    active: d.active === true,
    visible: d.visible === true,
    excludeDiscounted: d.excludeDiscounted === true,
  };
}

function mapCoupon(snap: QueryDocumentSnapshot<DocumentData>): Coupon {
  return mapCouponData(snap.id, snap.data());
}

function parseOptionalTimestamp(value: unknown): Timestamp | null {
  if (
    value &&
    typeof value === 'object' &&
    'toMillis' in value &&
    typeof (value as { toMillis?: unknown }).toMillis === 'function'
  ) {
    const ms = (value as { toMillis: () => number }).toMillis();
    if (Number.isFinite(ms)) {
      return Timestamp.fromMillis(ms);
    }
  }
  return null;
}

function mapSettingsData(d: Record<string, unknown>): StoreSettings {
  const rawFrames = Array.isArray(d.introSpinFrames) ? d.introSpinFrames : [];
  const introSpinFrames: ProductImage[] = rawFrames
    .filter(
      (img): img is ProductImage =>
        !!img && typeof img.secureUrl === 'string' && isValidHttpsUrl(img.secureUrl)
    )
    .slice(0, FIELD_LIMITS.introMaxSpinFrames)
    .map((img) => ({
      secureUrl: String(img.secureUrl).trim().slice(0, FIELD_LIMITS.imageUrl),
      publicId:
        typeof img.publicId === 'string'
          ? img.publicId.trim().slice(0, FIELD_LIMITS.imagePublicId)
          : '',
    }));
  return {
    whatsappNumber: typeof d.whatsappNumber === 'string' ? d.whatsappNumber : '',
    defaultThemeColor: normalizeHex(
      typeof d.defaultThemeColor === 'string'
        ? d.defaultThemeColor
        : DEFAULT_STORE_SETTINGS.defaultThemeColor
    ),
    priceColor: normalizeHex(
      typeof d.priceColor === 'string'
        ? d.priceColor
        : (DEFAULT_STORE_SETTINGS.priceColor ?? '#161C17'),
      DEFAULT_STORE_SETTINGS.priceColor ?? '#161C17'
    ),
    offerPriceColor: normalizeHex(
      typeof d.offerPriceColor === 'string'
        ? d.offerPriceColor
        : (DEFAULT_STORE_SETTINGS.offerPriceColor ?? '#C81E1E'),
      DEFAULT_STORE_SETTINGS.offerPriceColor ?? '#C81E1E'
    ),
    heroPriceColor: normalizeHex(
      typeof d.heroPriceColor === 'string'
        ? d.heroPriceColor
        : (DEFAULT_STORE_SETTINGS.heroPriceColor ?? '#FBFBF7'),
      DEFAULT_STORE_SETTINGS.heroPriceColor ?? '#FBFBF7'
    ),
    heroAccentColor: normalizeHex(
      typeof d.heroAccentColor === 'string'
        ? d.heroAccentColor
        : (DEFAULT_STORE_SETTINGS.heroAccentColor ?? '#FBFBF7'),
      DEFAULT_STORE_SETTINGS.heroAccentColor ?? '#FBFBF7'
    ),
    introImageUrl:
      typeof d.introImageUrl === 'string' && isValidHttpsUrl(d.introImageUrl)
        ? d.introImageUrl
        : '',
    introSpinFrames,
    instagramUrl:
      typeof d.instagramUrl === 'string' && isValidHttpsUrl(d.instagramUrl)
        ? d.instagramUrl
        : '',
    facebookUrl:
      typeof d.facebookUrl === 'string' && isValidHttpsUrl(d.facebookUrl)
        ? d.facebookUrl
        : '',
    tiktokUrl:
      typeof d.tiktokUrl === 'string' && isValidHttpsUrl(d.tiktokUrl)
        ? d.tiktokUrl
        : '',
    termsText:
      typeof d.termsText === 'string' && d.termsText.trim().length > 0
        ? d.termsText.slice(0, FIELD_LIMITS.termsText)
        : (DEFAULT_STORE_SETTINGS.termsText ?? ''),
    shippingRates: sanitizeShippingRates(d.shippingRates),
    correoEnabled: d.correoEnabled !== false,
    andreaniEnabled: d.andreaniEnabled !== false,
    sellerPickup: mapSellerPickupData(d.sellerPickup),
  };
}

function mapSellerPickupData(raw: unknown): SellerPickup {
  if (!raw || typeof raw !== 'object') {
    return { enabled: false, address: '', mapsUrl: '' };
  }
  const p = raw as Record<string, unknown>;
  const address = typeof p.address === 'string' ? p.address.trim().slice(0, 200) : '';
  const rawMapsUrl = typeof p.mapsUrl === 'string' ? p.mapsUrl.trim().slice(0, 1000) : '';
  const mapsUrl = rawMapsUrl && isValidGoogleMapsUrl(rawMapsUrl) ? rawMapsUrl : '';
  const enabled = p.enabled === true && address.length > 0 && mapsUrl.length > 0;
  return { enabled, address, mapsUrl };
}

function mapShippingZoneData(id: string, d: Record<string, unknown>): ShippingZone {
  const rawCost =
    typeof d.cost === 'number' && Number.isFinite(d.cost) ? Math.round(d.cost) : 0;
  return {
    id,
    name: typeof d.name === 'string' ? d.name.trim().slice(0, FIELD_LIMITS.shippingZoneName) : '',
    cost: Math.min(SHIPPING_MAX_PRICE, Math.max(0, rawCost)),
    active: d.active === true,
  };
}

function mapShippingZone(snap: QueryDocumentSnapshot<DocumentData>): ShippingZone {
  return mapShippingZoneData(snap.id, snap.data());
}

function sortShippingZones(list: ShippingZone[]): ShippingZone[] {
  return [...list].sort((a, b) => a.name.localeCompare(b.name, 'es'));
}

function sortProducts(list: Product[]): Product[] {
  return [...list].sort((a, b) => {
    if (a.featured !== b.featured) return a.featured ? -1 : 1;
    const ta = a.createdAt?.toMillis?.() ?? 0;
    const tb = b.createdAt?.toMillis?.() ?? 0;
    return tb - ta;
  });
}

function sortCategories(list: Category[]): Category[] {
  return [...list].sort((a, b) => {
    if (a.order !== b.order) return a.order - b.order;
    return a.name.localeCompare(b.name, 'es');
  });
}

function sortPromos(list: Promo[]): Promo[] {
  return [...list].sort((a, b) => {
    if (a.active !== b.active) return a.active ? -1 : 1;
    const sa = a.startsAt?.toMillis?.() ?? 0;
    const sb = b.startsAt?.toMillis?.() ?? 0;
    if (sa !== sb) return sb - sa;
    return a.name.localeCompare(b.name, 'es');
  });
}

function sortCoupons(list: Coupon[]): Coupon[] {
  return [...list].sort((a, b) => {
    if (a.active !== b.active) return a.active ? -1 : 1;
    const sa = a.startsAt?.toMillis?.() ?? 0;
    const sb = b.startsAt?.toMillis?.() ?? 0;
    if (sa !== sb) return sb - sa;
    return a.code.localeCompare(b.code, 'es');
  });
}

/* ==================== PUBLIC READS ==================== */

const RETRY_DELAYS_MS = [600, 1400, 2600];

async function withTransientRetry<T>(operation: () => Promise<T>): Promise<T> {
  let lastError: unknown;
  for (let attempt = 0; attempt <= RETRY_DELAYS_MS.length; attempt += 1) {
    try {
      return await operation();
    } catch (error) {
      lastError = error;
      const isLast = attempt === RETRY_DELAYS_MS.length;
      const canRetry =
        !isLast &&
        isTransientNetworkError(error) &&
        (typeof navigator === 'undefined' || navigator.onLine !== false);
      if (!canRetry) throw error;
      await new Promise((resolve) =>
        window.setTimeout(resolve, RETRY_DELAYS_MS[attempt])
      );
    }
  }
  throw lastError;
}

export async function getPublicSettings(): Promise<StoreSettings> {
  const path = 'settings/store';
  try {
    return await withTransientRetry(async () => {
      const snap = await getDoc(doc(db, 'settings', 'store'));
      if (!snap.exists()) return DEFAULT_STORE_SETTINGS;
      return mapSettingsData(snap.data());
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function getPublicCategories(): Promise<Category[]> {
  const path = 'categories';
  try {
    const q = query(
      collection(db, path),
      where('active', '==', true),
      limit(100)
    );
    return await withTransientRetry(async () => {
      const snap = await getDocs(q);
      return sortCategories(snap.docs.map(mapCategory));
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function getPublicShippingZones(): Promise<ShippingZone[]> {
  const path = 'shippingZones';
  try {
    const q = query(
      collection(db, path),
      where('active', '==', true),
      limit(100)
    );
    return await withTransientRetry(async () => {
      const snap = await getDocs(q);
      return sortShippingZones(snap.docs.map(mapShippingZone));
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function getPublicProducts(): Promise<Product[]> {
  const path = 'products';
  try {
    const q = query(
      collection(db, path),
      where('active', '==', true),
      limit(120)
    );
    return await withTransientRetry(async () => {
      const snap = await getDocs(q);
      return sortProducts(
        snap.docs.map((docSnap) => {
          const product = mapProduct(docSnap);
          return { ...product, sizes: filterAllowedSizes(product.sizes) };
        })
      );
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function getPublicProductBySlug(slug: string): Promise<Product | null> {
  const cleanSlug = slug.trim().toLowerCase();
  if (!cleanSlug) return null;
  const path = 'products';
  try {
    const q = query(
      collection(db, path),
      where('slug', '==', cleanSlug),
      where('active', '==', true),
      limit(1)
    );
    return await withTransientRetry(async () => {
      const snap = await getDocs(q);
      if (snap.empty) return null;
      const product = mapProduct(snap.docs[0]);
      return { ...product, sizes: filterAllowedSizes(product.sizes) };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function getPublicPromos(): Promise<Promo[]> {
  const path = 'promos';
  try {
    const q = query(
      collection(db, path),
      where('active', '==', true),
      limit(100)
    );
    return await withTransientRetry(async () => {
      const snap = await getDocs(q);
      return sortPromos(snap.docs.map(mapPromo));
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function getCouponByCode(rawCode: string): Promise<Coupon | null> {
  const code = normalizeCouponCode(rawCode);
  if (!isValidCouponCode(code)) return null;
  const path = `coupons/${code}`;
  try {
    return await withTransientRetry(async () => {
      const snap = await getDoc(doc(db, 'coupons', code));
      if (!snap.exists()) return null;
      return mapCouponData(snap.id, snap.data());
    });
  } catch (error) {
    // Non-admin clients get permission-denied for missing or inactive coupons due to strict rules.
    const errCode =
      typeof error === 'object' && error && 'code' in error
        ? String((error as { code?: unknown }).code)
        : '';
    if (errCode === 'permission-denied') {
      return null;
    }
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function getPublicCoupons(): Promise<Coupon[]> {
  const path = 'coupons';
  try {
    const q = query(
      collection(db, path),
      where('active', '==', true),
      where('visible', '==', true),
      limit(50)
    );
    return await withTransientRetry(async () => {
      const snap = await getDocs(q);
      return sortCoupons(snap.docs.map(mapCoupon));
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export function subscribePublicProducts(
  onData: (products: Product[]) => void,
  onError?: (error: unknown) => void
): () => void {
  const path = 'products';
  const q = rtQuery(
    rtCollection(realtimeDb, path),
    rtWhere('active', '==', true),
    rtLimit(120)
  );
  return onSnapshot(
    q,
    (snap) => {
      const next = sortProducts(
        snap.docs.map((docSnap) => {
          const raw = docSnap.data() as Record<string, unknown>;
          const product = mapProductData(docSnap.id, {
            ...raw,
            createdAt: parseOptionalTimestamp(raw.createdAt),
          });
          return { ...product, sizes: filterAllowedSizes(product.sizes) };
        })
      );
      onData(next);
    },
    (error) => {
      console.error('Firestore Error (onSnapshot products):', error);
      onError?.(error);
    }
  );
}

export function subscribePublicPromos(
  onData: (promos: Promo[]) => void,
  onError?: (error: unknown) => void
): () => void {
  const path = 'promos';
  const q = rtQuery(
    rtCollection(realtimeDb, path),
    rtWhere('active', '==', true),
    rtLimit(100)
  );
  return onSnapshot(
    q,
    (snap) => {
      const next = sortPromos(
        snap.docs.map((docSnap) => {
          const raw = docSnap.data() as Record<string, unknown>;
          return mapPromoData(docSnap.id, {
            ...raw,
            startsAt: parseOptionalTimestamp(raw.startsAt),
            endsAt: parseOptionalTimestamp(raw.endsAt),
          });
        })
      );
      onData(next);
    },
    (error) => {
      console.error('Firestore Error (onSnapshot promos):', error);
      onError?.(error);
    }
  );
}

export function subscribePublicSettings(
  onData: (settings: StoreSettings) => void,
  onError?: (error: unknown) => void
): () => void {
  const ref = rtDoc(realtimeDb, 'settings', 'store');
  return onSnapshot(
    ref,
    (snap) => {
      if (!snap.exists()) {
        onData(DEFAULT_STORE_SETTINGS);
        return;
      }
      onData(mapSettingsData(snap.data() as Record<string, unknown>));
    },
    (error) => {
      console.error('Firestore Error (onSnapshot settings/store):', error);
      onError?.(error);
    }
  );
}

export function subscribePublicShippingZones(
  onData: (zones: ShippingZone[]) => void,
  onError?: (error: unknown) => void
): () => void {
  const path = 'shippingZones';
  const q = rtQuery(
    rtCollection(realtimeDb, path),
    rtWhere('active', '==', true),
    rtLimit(100)
  );
  return onSnapshot(
    q,
    (snap) => {
      const next = sortShippingZones(
        snap.docs.map((docSnap) =>
          mapShippingZoneData(docSnap.id, docSnap.data() as Record<string, unknown>)
        )
      );
      onData(next);
    },
    (error) => {
      console.error('Firestore Error (onSnapshot shippingZones):', error);
      onError?.(error);
    }
  );
}

/* ==================== ADMIN READS ==================== */

export async function getAllCategoriesAdmin(): Promise<Category[]> {
  const path = 'categories';
  try {
    const q = query(collection(db, path), limit(200));
    const snap = await getDocs(q);
    return sortCategories(snap.docs.map(mapCategory));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function getAllProductsAdmin(): Promise<Product[]> {
  const path = 'products';
  try {
    const q = query(collection(db, path), limit(300));
    const snap = await getDocs(q);
    return sortProducts(snap.docs.map(mapProduct));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function getAllPromosAdmin(): Promise<Promo[]> {
  const path = 'promos';
  try {
    const q = query(collection(db, path), limit(200));
    const snap = await getDocs(q);
    return sortPromos(snap.docs.map(mapPromo));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function getAllCouponsAdmin(): Promise<Coupon[]> {
  const path = 'coupons';
  try {
    const q = query(collection(db, path), limit(200));
    const snap = await getDocs(q);
    return sortCoupons(snap.docs.map(mapCoupon));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

/* ==================== ADMIN WRITES ==================== */

export interface ProductInput {
  name: string;
  slug: string;
  brand?: string;
  model?: string;
  description: string;
  price: number;
  discountEnabled: boolean;
  discountPercent: number;
  categoryId: string;
  sizes: ProductSize[];
  colors: string[];
  colorVariants?: ColorVariant[];
  specs?: ProductSpec[];
  images: ProductImage[];
  themeColor: string;
  colorMode: ColorMode;
  badge: string;
  featured: boolean;
  active: boolean;
  unavailable?: boolean;
}

function sanitizeProductPayload(input: ProductInput) {
  const name = input.name.trim().slice(0, FIELD_LIMITS.productName);
  const slug = slugify(input.slug || name).slice(0, FIELD_LIMITS.productSlug);
  const brand = cleanBrandValue(input.brand, FIELD_LIMITS.productBrand);
  const model = cleanModelValue(input.model, FIELD_LIMITS.productModel);
  const description = input.description.trim().slice(0, FIELD_LIMITS.productDescription);
  const price = Math.min(
    FIELD_LIMITS.productMaxPrice,
    Math.max(0, Number.isFinite(input.price) ? input.price : 0)
  );
  const discountEnabled = Boolean(input.discountEnabled);
  const rawPercent = Number.isFinite(input.discountPercent)
    ? Math.round(input.discountPercent)
    : 0;
  const discountPercent = discountEnabled
    ? Math.min(FIELD_LIMITS.discountMaxPercent, Math.max(FIELD_LIMITS.discountMinPercent, rawPercent))
    : 0;
  const categoryId = input.categoryId.trim();
  const sizes = input.sizes
    .filter((s) => isAllowedSizeLabel(s.label))
    .slice(0, FIELD_LIMITS.productMaxSizes)
    .map((s) => ({
      label: normalizeSizeLabel(s.label).slice(0, FIELD_LIMITS.sizeLabel),
      stock: Math.min(
        FIELD_LIMITS.sizeMaxStock,
        Math.max(0, Math.round(Number.isFinite(s.stock) ? s.stock : 0))
      ),
    }));
  const imageValidationOpts = {
    cloudName: CLOUDINARY_CLOUD_NAME,
    assetFolder: CLOUDINARY_ASSET_FOLDER,
    maxImages: FIELD_LIMITS.productMaxImages,
    maxUrlLength: FIELD_LIMITS.imageUrl,
    maxPublicIdLength: FIELD_LIMITS.imagePublicId,
  };
  const images = sanitizeAndValidateProductImages(input.images, imageValidationOpts);

  const colorVariants = Array.isArray(input.colorVariants)
    ? input.colorVariants
        .filter((cv) => cv && typeof cv.color === 'string')
        .slice(0, 20)
        .map((cv) => {
          const cleanColor = canonicalizeColorName(cv.color, CUSTOM_COLOR_MAX_LENGTH);
          const resolvedHex = resolveProductColorHex(cleanColor, cv.hex);
          return {
            color: cleanColor,
            ...(resolvedHex ? { hex: resolvedHex } : {}),
            stock: Math.min(FIELD_LIMITS.sizeMaxStock, Math.max(0, Math.round(Number.isFinite(cv.stock) ? cv.stock : 0))),
            images: sanitizeAndValidateProductImages(cv.images ?? [], imageValidationOpts),
          };
        })
        .filter((cv) => cv.color.length > 0)
    : undefined;

  return {
    name,
    slug,
    brand,
    model,
    description,
    price,
    discountEnabled,
    discountPercent,
    currency: 'ARS' as const,
    categoryId,
    sizes,
    colors: sanitizeProductColors(input.colors),
    ...(colorVariants && colorVariants.length > 0 ? { colorVariants } : {}),
    specs: sanitizeProductSpecs(input.specs),
    images,
    themeColor: normalizeHex(input.themeColor),
    colorMode: input.colorMode === 'auto' ? ('auto' as const) : ('manual' as const),
    badge: input.badge.trim().slice(0, FIELD_LIMITS.productBadge),
    featured: Boolean(input.featured),
    active: Boolean(input.active),
    unavailable: Boolean(input.unavailable),
  };
}

export async function createProductAdmin(input: ProductInput): Promise<string> {
  const path = 'products';
  const payload = sanitizeProductPayload(input);
  try {
    const ref = await addDoc(collection(db, path), {
      ...payload,
      createdAt: serverTimestamp(),
    });
    return ref.id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateProductAdmin(productId: string, input: ProductInput): Promise<void> {
  const path = `products/${productId}`;
  const payload = sanitizeProductPayload(input);
  try {
    await updateDoc(doc(db, 'products', productId), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function toggleProductFlagAdmin(
  productId: string,
  field: 'active' | 'featured' | 'unavailable',
  value: boolean
): Promise<void> {
  const path = `products/${productId}`;
  try {
    await updateDoc(doc(db, 'products', productId), { [field]: value });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function setCategoryHeroProductAdmin(
  categoryIdOrIds: string | string[],
  selectedProductId: string | null
): Promise<void> {
  const path = 'products';
  const ids = Array.from(
    new Set(
      (Array.isArray(categoryIdOrIds) ? categoryIdOrIds : [categoryIdOrIds])
        .map((id) => id.trim())
        .filter(Boolean)
    )
  ).slice(0, 30);
  if (ids.length === 0) return;

  try {
    const q = query(
      collection(db, path),
      ids.length === 1
        ? where('categoryId', '==', ids[0])
        : where('categoryId', 'in', ids),
      limit(450)
    );
    const snap = await getDocs(q);
    if (snap.empty) return;

    const batch = writeBatch(db);
    let hasWrites = false;

    for (const docSnap of snap.docs) {
      const shouldBeFeatured = Boolean(
        selectedProductId && docSnap.id === selectedProductId
      );
      const currentFeatured = docSnap.data().featured === true;
      if (currentFeatured !== shouldBeFeatured) {
        batch.update(doc(db, path, docSnap.id), { featured: shouldBeFeatured });
        hasWrites = true;
      }
    }

    if (hasWrites) {
      await batch.commit();
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteProductAdmin(productId: string): Promise<void> {
  const path = `products/${productId}`;
  try {
    await deleteDoc(doc(db, 'products', productId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function moveProductsToCategoryAdmin(
  productIds: string[],
  targetCategoryId: string
): Promise<number> {
  const cleanTarget = targetCategoryId.trim();
  if (!cleanTarget || !/^[a-zA-Z0-9_-]{1,128}$/.test(cleanTarget)) {
    throw new Error('Seleccioná una categoría destino válida.');
  }
  const uniqueIds = Array.from(
    new Set(productIds.map((id) => id.trim()).filter(Boolean))
  );
  if (uniqueIds.length === 0) return 0;

  const path = 'products';
  const chunkSize = 450;
  try {
    for (let i = 0; i < uniqueIds.length; i += chunkSize) {
      const chunk = uniqueIds.slice(i, i + chunkSize);
      const batch = writeBatch(db);
      for (const productId of chunk) {
        batch.update(doc(db, path, productId), { categoryId: cleanTarget });
      }
      await batch.commit();
    }
    return uniqueIds.length;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export interface CategoryInput {
  name: string;
  slug: string;
  order: number;
  active: boolean;
  parentId?: string | null;
}

function sanitizeParentId(raw: string | null | undefined): string | null {
  if (typeof raw !== 'string') return null;
  const clean = raw.trim();
  return clean && /^[a-zA-Z0-9_-]{1,128}$/.test(clean) ? clean : null;
}

function sanitizeCategoryPayload(input: CategoryInput) {
  const name = input.name.trim().slice(0, FIELD_LIMITS.categoryName);
  const slug = slugify(input.slug || name).slice(0, FIELD_LIMITS.categorySlug);
  const order = Math.min(
    FIELD_LIMITS.categoryMaxOrder,
    Math.max(0, Math.round(Number.isFinite(input.order) ? input.order : 0))
  );
  const parentId = sanitizeParentId(input.parentId);
  return {
    name,
    slug,
    order,
    active: Boolean(input.active),
    ...(parentId ? { parentId } : {}),
  };
}

export async function createCategoryAdmin(input: CategoryInput): Promise<string> {
  const path = 'categories';
  const payload = sanitizeCategoryPayload(input);
  try {
    const ref = await addDoc(collection(db, path), payload);
    return ref.id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateCategoryAdmin(categoryId: string, input: CategoryInput): Promise<void> {
  const path = `categories/${categoryId}`;
  const basePayload = sanitizeCategoryPayload(input);
  const updatePayload: Record<string, unknown> = {
    name: basePayload.name,
    slug: basePayload.slug,
    order: basePayload.order,
    active: basePayload.active,
  };
  if (input.parentId !== undefined) {
    const cleanParent = sanitizeParentId(input.parentId);
    updatePayload.parentId = cleanParent ?? deleteField();
  }
  try {
    await updateDoc(doc(db, 'categories', categoryId), updatePayload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteCategoryAdmin(categoryId: string): Promise<void> {
  const path = `categories/${categoryId}`;
  try {
    await deleteDoc(doc(db, 'categories', categoryId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export type ShippingZoneInput = Omit<ShippingZone, 'id'>;

function sanitizeShippingZonePayload(input: ShippingZoneInput): ShippingZoneInput {
  const name = (typeof input.name === 'string' ? input.name : '')
    .trim()
    .slice(0, FIELD_LIMITS.shippingZoneName);
  if (!name) {
    throw new Error('Ingresá el nombre de la zona (pueblo o ciudad de Misiones).');
  }
  const rawCost = Number(input.cost);
  if (!Number.isInteger(rawCost) || rawCost < 0 || rawCost > SHIPPING_MAX_PRICE) {
    throw new Error(
      `El costo de envío debe ser un número entero entre 0 y ${SHIPPING_MAX_PRICE}.`
    );
  }
  return {
    name,
    cost: rawCost,
    active: Boolean(input.active),
  };
}

export async function getAllShippingZonesAdmin(): Promise<ShippingZone[]> {
  const path = 'shippingZones';
  try {
    const q = query(collection(db, path), limit(200));
    const snap = await getDocs(q);
    return sortShippingZones(snap.docs.map(mapShippingZone));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function createShippingZoneAdmin(input: ShippingZoneInput): Promise<string> {
  const path = 'shippingZones';
  const payload = sanitizeShippingZonePayload(input);
  try {
    const ref = await addDoc(collection(db, path), payload);
    return ref.id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateShippingZoneAdmin(
  zoneId: string,
  input: ShippingZoneInput
): Promise<void> {
  const path = `shippingZones/${zoneId}`;
  const payload = sanitizeShippingZonePayload(input);
  try {
    await updateDoc(doc(db, 'shippingZones', zoneId), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteShippingZoneAdmin(zoneId: string): Promise<void> {
  const path = `shippingZones/${zoneId}`;
  try {
    await deleteDoc(doc(db, 'shippingZones', zoneId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export interface CategoryCascadeDeleteResult {
  deletedCategoriesCount: number;
  deletedProductsCount: number;
  deletedInventoryCount: number;
  updatedPromosCount: number;
  clearedFeaturedCount: number;
}

export class CategoryCascadeBlockedError extends Error {
  readonly blockers: Array<{ productId: string; productName: string; reserved: number }>;

  constructor(
    blockers: Array<{ productId: string; productName: string; reserved: number }>
  ) {
    const names = blockers
      .map((b) => `${b.productName} (${b.reserved})`)
      .join(', ');
    super(
      `No se puede eliminar porque hay stock reservado en pedidos activos: ${names}.`
    );
    this.name = 'CategoryCascadeBlockedError';
    this.blockers = blockers;
  }
}

export async function deleteCategoryCascadeAdmin(
  categoryId: string
): Promise<CategoryCascadeDeleteResult> {
  const cleanId = categoryId.trim();
  if (!cleanId || !/^[a-zA-Z0-9_-]{1,128}$/.test(cleanId)) {
    throw new Error('Categoría inválida.');
  }

  let liveCategories: Category[];
  let liveProducts: Product[];
  let liveInventory: InventoryItem[];
  let livePromos: Promo[];
  try {
    [liveCategories, liveProducts, liveInventory, livePromos] = await Promise.all([
      getAllCategoriesAdmin(),
      getAllProductsAdmin(),
      getAllInventoryAdmin(),
      getAllPromosAdmin(),
    ]);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, `categories/${cleanId}`);
  }

  const plan = buildCategoryCascadeDeletePlan(
    cleanId,
    liveCategories,
    liveProducts,
    liveInventory,
    livePromos
  );

  if (!plan.targetCategory) {
    throw new Error('La categoría ya no existe.');
  }

  if (plan.reservedBlockers.length > 0) {
    throw new CategoryCascadeBlockedError(plan.reservedBlockers);
  }

  // Never delete orders: order history is preserved permanently.
  type BatchOp =
    | { kind: 'promo'; promoId: string; nextProductIds: string[] }
    | { kind: 'inventory'; productId: string }
    | { kind: 'product'; productId: string }
    | { kind: 'category'; categoryId: string };

  const ops: BatchOp[] = [
    ...plan.affectedPromos.map((p) => ({
      kind: 'promo' as const,
      promoId: p.promoId,
      nextProductIds: p.nextProductIds.slice(0, FIELD_LIMITS.promoMaxProducts),
    })),
    ...plan.inventoryProductIds.map((productId) => ({
      kind: 'inventory' as const,
      productId,
    })),
    ...plan.products.map((prod) => ({
      kind: 'product' as const,
      productId: prod.id,
    })),
    // Delete subcategories before parent category
    ...[...plan.subcategories.map((s) => s.id), plan.targetCategory.id].map((id) => ({
      kind: 'category' as const,
      categoryId: id,
    })),
  ];

  const chunkSize = 450;
  try {
    for (let i = 0; i < ops.length; i += chunkSize) {
      const chunk = ops.slice(i, i + chunkSize);
      const batch = writeBatch(db);
      for (const op of chunk) {
        if (op.kind === 'promo') {
          batch.update(doc(db, 'promos', op.promoId), {
            productIds: op.nextProductIds,
          });
        } else if (op.kind === 'inventory') {
          batch.delete(doc(db, 'inventory', op.productId));
        } else if (op.kind === 'product') {
          batch.delete(doc(db, 'products', op.productId));
        } else {
          batch.delete(doc(db, 'categories', op.categoryId));
        }
      }
      await batch.commit();
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `categories/${cleanId}`);
  }

  return {
    deletedCategoriesCount: plan.categoryIds.length,
    deletedProductsCount: plan.products.length,
    deletedInventoryCount: plan.inventoryProductIds.length,
    updatedPromosCount: plan.affectedPromos.length,
    clearedFeaturedCount: plan.featuredProductIds.length,
  };
}

export interface PromoInput {
  name: string;
  description: string;
  productIds: string[];
  discountPercent: number;
  startsAt: Date;
  endsAt: Date;
  active: boolean;
}

function sanitizePromoPayload(input: PromoInput) {
  const name = input.name.trim().slice(0, FIELD_LIMITS.promoName);
  const description = input.description.trim().slice(0, FIELD_LIMITS.promoDescription);
  const seenIds = new Set<string>();
  const productIds: string[] = [];
  for (const rawId of input.productIds) {
    const clean = rawId.trim();
    if (clean && /^[a-zA-Z0-9_-]{1,128}$/.test(clean) && !seenIds.has(clean)) {
      seenIds.add(clean);
      productIds.push(clean);
      if (productIds.length >= FIELD_LIMITS.promoMaxProducts) break;
    }
  }
  const rawPercent = Number.isFinite(input.discountPercent)
    ? Math.round(input.discountPercent)
    : FIELD_LIMITS.discountMinPercent;
  const discountPercent = Math.min(
    FIELD_LIMITS.discountMaxPercent,
    Math.max(FIELD_LIMITS.discountMinPercent, rawPercent)
  );
  const startDate = Number.isFinite(input.startsAt.getTime())
    ? input.startsAt
    : new Date();
  const rawEndDate = Number.isFinite(input.endsAt.getTime())
    ? input.endsAt
    : startDate;
  const endDate = rawEndDate.getTime() >= startDate.getTime() ? rawEndDate : startDate;

  return {
    name,
    description,
    productIds,
    discountPercent,
    startsAt: Timestamp.fromDate(startDate),
    endsAt: Timestamp.fromDate(endDate),
    active: Boolean(input.active),
  };
}

export async function createPromoAdmin(input: PromoInput): Promise<string> {
  const path = 'promos';
  const payload = sanitizePromoPayload(input);
  try {
    const ref = await addDoc(collection(db, path), payload);
    return ref.id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updatePromoAdmin(promoId: string, input: PromoInput): Promise<void> {
  const path = `promos/${promoId}`;
  const payload = sanitizePromoPayload(input);
  try {
    await updateDoc(doc(db, 'promos', promoId), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function removeProductFromPromoAdmin(
  promoId: string,
  productId: string,
  currentProductIds: string[]
): Promise<string[]> {
  const path = `promos/${promoId}`;
  const nextProductIds = currentProductIds
    .filter((id) => id !== productId && /^[a-zA-Z0-9_-]{1,128}$/.test(id))
    .slice(0, FIELD_LIMITS.promoMaxProducts);
  try {
    await updateDoc(doc(db, 'promos', promoId), { productIds: nextProductIds });
    return nextProductIds;
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deletePromoAdmin(promoId: string): Promise<void> {
  const path = `promos/${promoId}`;
  try {
    await deleteDoc(doc(db, 'promos', promoId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export interface CouponInput {
  code: string;
  title: string;
  type: CouponType;
  value: number;
  minSubtotal: number;
  maxDiscount: number;
  startsAt: Date;
  endsAt: Date;
  active: boolean;
  visible: boolean;
  excludeDiscounted: boolean;
}

function sanitizeCouponPayload(input: CouponInput) {
  const code = normalizeCouponCode(input.code);
  const title = input.title.trim().slice(0, FIELD_LIMITS.couponTitle);
  const type: CouponType = input.type === 'fixed' ? 'fixed' : 'percent';
  const rawValue = Number.isFinite(input.value) ? Math.round(input.value) : 1;
  const value =
    type === 'percent'
      ? Math.min(
          FIELD_LIMITS.discountMaxPercent,
          Math.max(FIELD_LIMITS.discountMinPercent, rawValue)
        )
      : Math.min(FIELD_LIMITS.couponMaxAmount, Math.max(1, rawValue));
  const minSubtotal = Math.min(
    FIELD_LIMITS.couponMaxAmount,
    Math.max(0, Number.isFinite(input.minSubtotal) ? Math.round(input.minSubtotal) : 0)
  );
  const maxDiscount = Math.min(
    FIELD_LIMITS.couponMaxAmount,
    Math.max(0, Number.isFinite(input.maxDiscount) ? Math.round(input.maxDiscount) : 0)
  );
  const startDate = Number.isFinite(input.startsAt.getTime()) ? input.startsAt : new Date();
  const rawEndDate = Number.isFinite(input.endsAt.getTime()) ? input.endsAt : startDate;
  const endDate = rawEndDate.getTime() >= startDate.getTime() ? rawEndDate : startDate;

  return {
    code,
    title,
    type,
    value,
    minSubtotal,
    maxDiscount,
    startsAt: Timestamp.fromDate(startDate),
    endsAt: Timestamp.fromDate(endDate),
    active: Boolean(input.active),
    visible: Boolean(input.visible),
    excludeDiscounted: Boolean(input.excludeDiscounted),
  };
}

export async function createCouponAdmin(input: CouponInput): Promise<void> {
  const payload = sanitizeCouponPayload(input);
  if (!isValidCouponCode(payload.code)) {
    throw new Error('El código debe tener entre 3 y 20 caracteres (A-Z y 0-9).');
  }
  const path = `coupons/${payload.code}`;
  try {
    const ref = doc(db, 'coupons', payload.code);
    const existing = await getDoc(ref);
    if (existing.exists()) {
      throw new Error('DUPLICATE_COUPON');
    }
    await setDoc(ref, payload);
  } catch (error) {
    if (error instanceof Error && error.message === 'DUPLICATE_COUPON') {
      throw new Error('Ya existe un cupón con ese código.');
    }
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateCouponAdmin(
  code: string,
  input: Omit<CouponInput, 'code'>
): Promise<void> {
  const cleanCode = normalizeCouponCode(code);
  const payload = sanitizeCouponPayload({ ...input, code: cleanCode });
  const path = `coupons/${cleanCode}`;
  try {
    await updateDoc(doc(db, 'coupons', cleanCode), {
      title: payload.title,
      type: payload.type,
      value: payload.value,
      minSubtotal: payload.minSubtotal,
      maxDiscount: payload.maxDiscount,
      startsAt: payload.startsAt,
      endsAt: payload.endsAt,
      active: payload.active,
      visible: payload.visible,
      excludeDiscounted: payload.excludeDiscounted,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function toggleCouponActiveAdmin(
  code: string,
  active: boolean
): Promise<void> {
  const cleanCode = normalizeCouponCode(code);
  const path = `coupons/${cleanCode}`;
  try {
    await updateDoc(doc(db, 'coupons', cleanCode), { active: Boolean(active) });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteCouponAdmin(code: string): Promise<void> {
  const cleanCode = normalizeCouponCode(code);
  const path = `coupons/${cleanCode}`;
  try {
    await deleteDoc(doc(db, 'coupons', cleanCode));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function saveStoreSettingsAdmin(input: StoreSettings): Promise<void> {
  const path = 'settings/store';
  const rawIntro = (input.introImageUrl ?? '').trim();
  const introImageUrl =
    rawIntro.length > 0 && isValidHttpsUrl(rawIntro)
      ? rawIntro.slice(0, FIELD_LIMITS.imageUrl)
      : '';
  const introSpinFrames: ProductImage[] = (input.introSpinFrames ?? [])
    .filter((img) => isValidHttpsUrl(img.secureUrl))
    .slice(0, FIELD_LIMITS.introMaxSpinFrames)
    .map((img) => ({
      secureUrl: img.secureUrl.trim().slice(0, FIELD_LIMITS.imageUrl),
      publicId: (img.publicId ?? '').trim().slice(0, FIELD_LIMITS.imagePublicId),
    }));
  const sanitizeOptionalHttps = (value?: string) => {
    const trimmed = (value ?? '').trim();
    return trimmed.length > 0 && isValidHttpsUrl(trimmed)
      ? trimmed.slice(0, FIELD_LIMITS.imageUrl)
      : '';
  };
  const normalizeSpace = input.whatsappNumber
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .replace(/\u00A0/g, ' ')
    .trim()
    .slice(0, FIELD_LIMITS.whatsappNumber);

  const payload: Partial<StoreSettings> = {
    whatsappNumber: normalizeSpace,
    defaultThemeColor: normalizeHex(input.defaultThemeColor, DEFAULT_STORE_SETTINGS.defaultThemeColor),
    priceColor: normalizeHex(
      input.priceColor ?? '',
      DEFAULT_STORE_SETTINGS.priceColor ?? '#161C17'
    ),
    offerPriceColor: normalizeHex(
      input.offerPriceColor ?? '',
      DEFAULT_STORE_SETTINGS.offerPriceColor ?? '#C81E1E'
    ),
    heroPriceColor: normalizeHex(
      input.heroPriceColor ?? '',
      DEFAULT_STORE_SETTINGS.heroPriceColor ?? '#FBFBF7'
    ),
    heroAccentColor: normalizeHex(
      input.heroAccentColor ?? '',
      DEFAULT_STORE_SETTINGS.heroAccentColor ?? '#FBFBF7'
    ),
    introImageUrl,
    introSpinFrames,
    instagramUrl: sanitizeOptionalHttps(input.instagramUrl),
    facebookUrl: sanitizeOptionalHttps(input.facebookUrl),
    tiktokUrl: sanitizeOptionalHttps(input.tiktokUrl),
    termsText: (input.termsText ?? '').slice(0, FIELD_LIMITS.termsText),
    shippingRates: sanitizeShippingRates(input.shippingRates),
    ...(input.correoEnabled !== undefined ? { correoEnabled: Boolean(input.correoEnabled) } : {}),
    ...(input.andreaniEnabled !== undefined
      ? { andreaniEnabled: Boolean(input.andreaniEnabled) }
      : {}),
  };
  try {
    if (auth.currentUser) {
      await auth.currentUser.getIdToken();
    }
    await setDoc(doc(db, 'settings', 'store'), payload, { merge: true });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function saveCarrierAvailabilityAdmin(
  carrier: 'correoEnabled' | 'andreaniEnabled',
  enabled: boolean
): Promise<void> {
  const path = 'settings/store';
  const nextValue = Boolean(enabled);
  try {
    if (auth.currentUser) {
      await auth.currentUser.getIdToken();
    }
    const ref = doc(db, 'settings', 'store');
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await setDoc(
        ref,
        {
          whatsappNumber: DEFAULT_STORE_SETTINGS.whatsappNumber,
          defaultThemeColor: DEFAULT_STORE_SETTINGS.defaultThemeColor,
          [carrier]: nextValue,
        },
        { merge: true }
      );
    } else {
      await setDoc(ref, { [carrier]: nextValue }, { merge: true });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function saveSellerPickupAdmin(pickup: SellerPickup): Promise<void> {
  const path = 'settings/store';
  const enabled = Boolean(pickup.enabled);
  const address = (typeof pickup.address === 'string' ? pickup.address : '').trim().slice(0, 200);
  const mapsUrl = (typeof pickup.mapsUrl === 'string' ? pickup.mapsUrl : '').trim().slice(0, 1000);

  if (enabled) {
    if (!address) {
      throw new Error('Ingresá la dirección del punto de retiro para habilitar esta opción.');
    }
    if (!mapsUrl || !isValidGoogleMapsUrl(mapsUrl)) {
      throw new Error(
        'Ingresá un enlace válido de Google Maps (https) para habilitar el retiro.'
      );
    }
  } else if (mapsUrl && !isValidGoogleMapsUrl(mapsUrl)) {
    throw new Error('El enlace de Google Maps debe ser una URL válida de Google Maps (https).');
  }

  const cleanPickup: SellerPickup = {
    enabled,
    address,
    mapsUrl,
  };

  try {
    if (auth.currentUser) {
      await auth.currentUser.getIdToken();
    }
    const ref = doc(db, 'settings', 'store');
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await setDoc(
        ref,
        {
          whatsappNumber: DEFAULT_STORE_SETTINGS.whatsappNumber,
          defaultThemeColor: DEFAULT_STORE_SETTINGS.defaultThemeColor,
          sellerPickup: cleanPickup,
        },
        { merge: true }
      );
    } else {
      await setDoc(ref, { sellerPickup: cleanPickup }, { merge: true });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

/* ==================== USERS ==================== */

function mapUserProfile(id: string, d: Record<string, unknown>): UserProfile {
  return {
    uid: typeof d.uid === 'string' ? d.uid : id,
    email: typeof d.email === 'string' ? d.email : '',
    displayName: typeof d.displayName === 'string' ? d.displayName : 'Cliente',
    photoURL:
      typeof d.photoURL === 'string' && isValidHttpsUrl(d.photoURL) ? d.photoURL : '',
    phone: typeof d.phone === 'string' ? d.phone : '',
    role: d.role === 'admin' ? 'admin' : 'customer',
    active: d.active !== false,
    createdAt: parseOptionalTimestamp(d.createdAt),
    updatedAt: parseOptionalTimestamp(d.updatedAt),
  };
}

export async function syncUserProfile(input: {
  uid: string;
  email: string;
  displayName: string;
  photoURL?: string;
  role: UserRole;
}): Promise<void> {
  const path = `users/${input.uid}`;
  const cleanPhoto =
    input.photoURL && isValidHttpsUrl(input.photoURL)
      ? input.photoURL.trim().slice(0, 1000)
      : '';
  const cleanName = (input.displayName || 'Cliente').trim().slice(0, 120);
  const cleanEmail = input.email.trim().slice(0, 200);
  try {
    const ref = doc(db, 'users', input.uid);
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await setDoc(ref, {
        uid: input.uid,
        email: cleanEmail,
        displayName: cleanName,
        photoURL: cleanPhoto,
        phone: '',
        role: input.role,
        active: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        displayName: cleanName,
        photoURL: cleanPhoto,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function getAllUsersAdmin(): Promise<UserProfile[]> {
  const path = 'users';
  try {
    const q = query(collection(db, path), limit(200));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => mapUserProfile(d.id, d.data()))
      .sort((a, b) => (b.createdAt?.toMillis?.() ?? 0) - (a.createdAt?.toMillis?.() ?? 0));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export function subscribeUsersAdmin(
  onData: (users: UserProfile[]) => void,
  onError?: (error: unknown) => void
): () => void {
  const path = 'users';
  const q = rtQuery(rtCollection(realtimeDb, path), rtLimit(200));
  return onSnapshot(
    q,
    (snap) => {
      const next = snap.docs
        .map((docSnap) => {
          const raw = docSnap.data() as Record<string, unknown>;
          return mapUserProfile(docSnap.id, {
            ...raw,
            createdAt: parseOptionalTimestamp(raw.createdAt),
            updatedAt: parseOptionalTimestamp(raw.updatedAt),
          });
        })
        .sort((a, b) => (b.createdAt?.toMillis?.() ?? 0) - (a.createdAt?.toMillis?.() ?? 0));
      onData(next);
    },
    (error) => {
      console.error('Firestore Error (onSnapshot admin users):', error);
      onError?.(error);
    }
  );
}

export async function setUserActiveAdmin(uid: string, active: boolean): Promise<void> {
  const path = `users/${uid}`;
  try {
    await updateDoc(doc(db, 'users', uid), {
      active: Boolean(active),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

/* ==================== ORDERS ==================== */

const VALID_ORDER_STATUS_SET = new Set<OrderStatus>([
  'pending',
  'confirmed',
  'preparing',
  'shipped',
  'delivered',
  'cancelled',
]);

const VALID_SHIPPING_METHOD_SET = new Set<ShippingMethodKey>([
  'correoDomicilio',
  'correoSucursal',
  'andreaniDomicilio',
  'andreaniSucursal',
  'envioZona',
  'retiroVendedor',
  'coordinar',
]);

function mapOrderData(id: string, d: Record<string, unknown>): Order {
  const rawItems = Array.isArray(d.items) ? d.items : [];
  const items: OrderItem[] = rawItems
    .filter((it): it is Record<string, unknown> => Boolean(it && typeof it === 'object'))
    .map((it) => ({
      productId: typeof it.productId === 'string' ? it.productId : '',
      slug: typeof it.slug === 'string' ? it.slug : '',
      name: typeof it.name === 'string' ? it.name : '',
      size: typeof it.size === 'string' ? it.size : 'Único',
      qty: typeof it.qty === 'number' && Number.isFinite(it.qty) ? it.qty : 1,
      unitPrice: typeof it.unitPrice === 'number' && Number.isFinite(it.unitPrice) ? it.unitPrice : 0,
      discountPercent:
        typeof it.discountPercent === 'number' && Number.isFinite(it.discountPercent)
          ? it.discountPercent
          : 0,
      lineTotal: typeof it.lineTotal === 'number' && Number.isFinite(it.lineTotal) ? it.lineTotal : 0,
      imageUrl: typeof it.imageUrl === 'string' && isValidHttpsUrl(it.imageUrl) ? it.imageUrl : '',
    }));

  const rawShipping = (d.shipping && typeof d.shipping === 'object' ? d.shipping : {}) as Record<
    string,
    unknown
  >;
  const shipping: OrderShippingSummary = {
    postalCode: typeof rawShipping.postalCode === 'string' ? rawShipping.postalCode : '',
    fullName: typeof rawShipping.fullName === 'string' ? rawShipping.fullName : '',
    dni: typeof rawShipping.dni === 'string' ? rawShipping.dni : '',
    phone: typeof rawShipping.phone === 'string' ? rawShipping.phone : '',
    province: typeof rawShipping.province === 'string' ? rawShipping.province : '',
    city: typeof rawShipping.city === 'string' ? rawShipping.city : '',
    address: typeof rawShipping.address === 'string' ? rawShipping.address : '',
    branch: typeof rawShipping.branch === 'string' ? rawShipping.branch : '',
    ...(typeof rawShipping.firstName === 'string' ? { firstName: rawShipping.firstName } : {}),
    ...(typeof rawShipping.lastName === 'string' ? { lastName: rawShipping.lastName } : {}),
    ...(typeof rawShipping.street === 'string' ? { street: rawShipping.street } : {}),
    ...(typeof rawShipping.streetNumber === 'string'
      ? { streetNumber: rawShipping.streetNumber }
      : {}),
    ...(typeof rawShipping.floorApt === 'string' ? { floorApt: rawShipping.floorApt } : {}),
    ...(typeof rawShipping.neighborhood === 'string'
      ? { neighborhood: rawShipping.neighborhood }
      : {}),
    ...(typeof rawShipping.references === 'string' ? { references: rawShipping.references } : {}),
    ...(typeof rawShipping.shippingZoneId === 'string'
      ? { shippingZoneId: rawShipping.shippingZoneId }
      : {}),
    ...(typeof rawShipping.shippingZoneName === 'string'
      ? { shippingZoneName: rawShipping.shippingZoneName }
      : {}),
    ...(typeof rawShipping.mapsUrl === 'string' ? { mapsUrl: rawShipping.mapsUrl } : {}),
    ...(typeof rawShipping.pickupAddress === 'string'
      ? { pickupAddress: rawShipping.pickupAddress }
      : {}),
  };

  const rawStatus = typeof d.status === 'string' ? (d.status as OrderStatus) : 'pending';
  const status: OrderStatus = VALID_ORDER_STATUS_SET.has(rawStatus) ? rawStatus : 'pending';
  const rawMethod =
    typeof d.shippingMethod === 'string'
      ? (d.shippingMethod as ShippingMethodKey)
      : 'coordinar';
  const shippingMethod: ShippingMethodKey = VALID_SHIPPING_METHOD_SET.has(rawMethod)
    ? rawMethod
    : 'coordinar';

  return {
    id,
    userId: typeof d.userId === 'string' ? d.userId : '',
    customerEmail: typeof d.customerEmail === 'string' ? d.customerEmail : '',
    customerName: typeof d.customerName === 'string' ? d.customerName : '',
    customerPhone: typeof d.customerPhone === 'string' ? d.customerPhone : '',
    status,
    inventoryState: normalizeInventoryState(d.inventoryState),
    items,
    subtotal: typeof d.subtotal === 'number' && Number.isFinite(d.subtotal) ? d.subtotal : 0,
    discountAmount:
      typeof d.discountAmount === 'number' && Number.isFinite(d.discountAmount)
        ? d.discountAmount
        : 0,
    couponCode: typeof d.couponCode === 'string' ? d.couponCode : '',
    shippingMethod,
    shippingCost:
      typeof d.shippingCost === 'number' && Number.isFinite(d.shippingCost) ? d.shippingCost : 0,
    isQuote: d.isQuote === true,
    shipping,
    total: typeof d.total === 'number' && Number.isFinite(d.total) ? d.total : 0,
    currency: 'ARS',
    customerNotes: typeof d.customerNotes === 'string' ? d.customerNotes : '',
    adminNotes: typeof d.adminNotes === 'string' ? d.adminNotes : '',
    statusMessage: typeof d.statusMessage === 'string' ? d.statusMessage : '',
    createdAt: parseOptionalTimestamp(d.createdAt),
    updatedAt: parseOptionalTimestamp(d.updatedAt),
  };
}

export type ValidatedOrderPayload = NonNullable<OrderValidationResult['sanitized']>;

export interface CreateOrderInput {
  userId: string;
  customerEmail: string;
  customerName: string;
  customerPhone: string;
  items: Array<Pick<OrderItem, 'productId' | 'size' | 'qty'> & Partial<OrderItem>>;
  subtotal?: number;
  discountAmount?: number;
  couponCode: string;
  shippingMethod: ShippingMethodKey;
  shippingCost?: number;
  isQuote?: boolean;
  shipping: OrderShippingSummary;
  total?: number;
  customerNotes: string;
  onValidated?: (order: ValidatedOrderPayload) => void;
}

export async function createOrderRecord(input: CreateOrderInput): Promise<string> {
  const path = 'orders';
  const currentUser = auth.currentUser;
  if (!currentUser) {
    throw new Error(
      JSON.stringify({
        code: 'unauthenticated',
        error: 'Iniciá sesión con Google para confirmar el pedido.',
      })
    );
  }

  let idToken: string;
  try {
    idToken = await currentUser.getIdToken();
  } catch {
    throw new Error(
      JSON.stringify({
        code: 'unauthenticated',
        error: 'No pudimos verificar tu sesión. Volvé a iniciar sesión e intentá de nuevo.',
      })
    );
  }

  const trimLimit = (value: unknown, maxLen: number): string =>
    typeof value === 'string' ? value.trim().slice(0, maxLen) : '';
  const cleanFirstName = trimLimit(input.shipping.firstName, 120);
  const cleanLastName = trimLimit(input.shipping.lastName, 120);
  const cleanStreet = trimLimit(input.shipping.street, 120);
  const cleanStreetNumber = trimLimit(input.shipping.streetNumber, 120);
  const cleanFloorApt = trimLimit(input.shipping.floorApt, 120);
  const cleanNeighborhood = trimLimit(input.shipping.neighborhood, 120);
  const cleanReferences = trimLimit(input.shipping.references, 200);
  const cleanShippingZoneId = trimLimit(input.shipping.shippingZoneId, 120);
  const cleanShippingZoneName = trimLimit(input.shipping.shippingZoneName, 120);
  const cleanMapsUrl = trimLimit(input.shipping.mapsUrl, 1000);
  const cleanPickupAddress = trimLimit(input.shipping.pickupAddress, 200);

  const cleanShipping: OrderShippingSummary = {
    postalCode: trimLimit(input.shipping.postalCode, 16),
    fullName: trimLimit(input.shipping.fullName, 120),
    dni: trimLimit(input.shipping.dni, 24),
    phone: trimLimit(input.shipping.phone, 40),
    province: trimLimit(input.shipping.province, 80),
    city: trimLimit(input.shipping.city, 80),
    address: trimLimit(input.shipping.address, 200),
    branch: trimLimit(input.shipping.branch, 200),
    ...(cleanFirstName ? { firstName: cleanFirstName } : {}),
    ...(cleanLastName ? { lastName: cleanLastName } : {}),
    ...(cleanStreet ? { street: cleanStreet } : {}),
    ...(cleanStreetNumber ? { streetNumber: cleanStreetNumber } : {}),
    ...(cleanFloorApt ? { floorApt: cleanFloorApt } : {}),
    ...(cleanNeighborhood ? { neighborhood: cleanNeighborhood } : {}),
    ...(cleanReferences ? { references: cleanReferences } : {}),
    ...(cleanShippingZoneId ? { shippingZoneId: cleanShippingZoneId } : {}),
    ...(cleanShippingZoneName ? { shippingZoneName: cleanShippingZoneName } : {}),
    ...(cleanMapsUrl ? { mapsUrl: cleanMapsUrl } : {}),
    ...(cleanPickupAddress ? { pickupAddress: cleanPickupAddress } : {}),
  };

  const res = await fetch('/api/orders/validate', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify({
      items: input.items.map((item) => ({
        productId: item.productId,
        slug: item.slug,
        name: item.name,
        size: item.size || 'Único',
        qty: item.qty,
        unitPrice: item.unitPrice,
        discountPercent: item.discountPercent,
        imageUrl: item.imageUrl,
      })),
      couponCode: input.couponCode,
      shippingMethod: input.shippingMethod,
      shippingCost: input.shippingCost ?? 0,
      shippingProvince: cleanShipping.province ?? '',
      shipping: cleanShipping,
      isQuote: input.isQuote === true,
      customerNotes: (input.customerNotes ?? '').trim().slice(0, 500),
    }),
  });

  const body = (await res.json().catch(() => ({}))) as {
    valid?: boolean;
    error?: string;
    userId?: string;
    customerEmail?: string;
    order?: ValidatedOrderPayload;
  };

  if (!res.ok || !body?.valid || !body?.order) {
    throw new Error(
      JSON.stringify({
        code: `http-${res.status}`,
        error:
          typeof body?.error === 'string' && body.error.trim()
            ? body.error.trim()
            : 'No pudimos validar el pedido en el servidor.',
      })
    );
  }

  const s = body.order;
  // Canonical discount model: unitPrice is already net of item.discountPercent, so
  // lineTotal == unitPrice * qty and discountAmount holds only the order-level coupon discount.
  const verifiedLineTotals = s.items.map((item) => computeOrderLineTotal(item.unitPrice, item.qty));
  const itemsMatchFormula = s.items.every((item, idx) => item.lineTotal === verifiedLineTotals[idx]);
  const expectedTotals = computeOrderTotals({
    lineTotals: verifiedLineTotals,
    discountAmount: s.discountAmount,
    shippingCost: s.shippingCost,
    isQuote: s.isQuote,
  });
  if (
    !itemsMatchFormula ||
    s.subtotal !== expectedTotals.subtotal ||
    s.discountAmount !== expectedTotals.discountAmount ||
    s.total !== expectedTotals.total
  ) {
    throw new Error(
      JSON.stringify({
        code: 'invalid-totals',
        error: 'Los totales devueltos por el servidor no coinciden con la fórmula vigente.',
      })
    );
  }

  const verifiedUserId =
    typeof body.userId === 'string' && body.userId.trim()
      ? body.userId.trim()
      : currentUser.uid || input.userId;
  const verifiedEmail =
    typeof body.customerEmail === 'string' && body.customerEmail.trim()
      ? body.customerEmail.trim()
      : currentUser.email?.trim() || input.customerEmail.trim();

  const savedShipping: OrderShippingSummary = s.shipping ?? cleanShipping;

  try {
    const ref = await addDoc(collection(db, path), {
      userId: verifiedUserId,
      customerEmail: verifiedEmail.slice(0, 200),
      customerName: (input.customerName.trim() || 'Cliente').slice(0, 120),
      customerPhone: input.customerPhone.trim().slice(0, 40),
      status: 'pending' as OrderStatus,
      inventoryState: 'none',
      items: s.items,
      subtotal: expectedTotals.subtotal,
      discountAmount: expectedTotals.discountAmount,
      couponCode: s.couponCode,
      shippingMethod: s.shippingMethod as ShippingMethodKey,
      shippingCost: expectedTotals.shippingCost,
      isQuote: s.isQuote,
      shipping: savedShipping,
      total: expectedTotals.total,
      currency: 'ARS',
      customerNotes: s.customerNotes,
      adminNotes: '',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    input.onValidated?.(s);
    return ref.id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function getUserOrders(userId: string): Promise<Order[]> {
  const path = 'orders';
  try {
    const q = query(
      collection(db, path),
      where('userId', '==', userId),
      limit(100)
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => mapOrderData(d.id, d.data()))
      .sort((a, b) => (b.createdAt?.toMillis?.() ?? 0) - (a.createdAt?.toMillis?.() ?? 0));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function cancelOwnPendingOrder(orderId: string): Promise<void> {
  const path = `orders/${orderId}`;
  try {
    await updateDoc(doc(db, 'orders', orderId), {
      status: 'cancelled',
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function getAllOrdersAdmin(): Promise<Order[]> {
  const path = 'orders';
  try {
    const q = query(collection(db, path), limit(250));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => mapOrderData(d.id, d.data()))
      .sort((a, b) => (b.createdAt?.toMillis?.() ?? 0) - (a.createdAt?.toMillis?.() ?? 0));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export interface OrdersSnapshotChange {
  type: 'added' | 'modified' | 'removed';
  order: Order;
}

export interface OrdersSnapshotMeta {
  docChanges: OrdersSnapshotChange[];
  fromCache: boolean;
}

export function subscribeOrdersAdmin(
  onData: (orders: Order[], meta: OrdersSnapshotMeta) => void,
  onError?: (error: unknown) => void
): () => void {
  const path = 'orders';
  const q = rtQuery(rtCollection(realtimeDb, path), rtLimit(250));
  return onSnapshot(
    q,
    (snap) => {
      const mapOrderDoc = (id: string, raw: Record<string, unknown>): Order =>
        mapOrderData(id, {
          ...raw,
          createdAt: parseOptionalTimestamp(raw.createdAt),
          updatedAt: parseOptionalTimestamp(raw.updatedAt),
        });

      const next = snap.docs
        .map((docSnap) => mapOrderDoc(docSnap.id, docSnap.data() as Record<string, unknown>))
        .sort((a, b) => (b.createdAt?.toMillis?.() ?? 0) - (a.createdAt?.toMillis?.() ?? 0));

      const docChanges: OrdersSnapshotChange[] = snap.docChanges().map((change) => ({
        type: change.type,
        order: mapOrderDoc(change.doc.id, change.doc.data() as Record<string, unknown>),
      }));

      onData(next, { docChanges, fromCache: snap.metadata.fromCache });
    },
    (error) => {
      console.error('Firestore Error (onSnapshot admin orders):', error);
      onError?.(error);
    }
  );
}

export function subscribeUserOrders(
  userId: string,
  onData: (orders: Order[], meta: OrdersSnapshotMeta) => void,
  onError?: (error: unknown) => void
): () => void {
  const path = 'orders';
  const q = rtQuery(
    rtCollection(realtimeDb, path),
    rtWhere('userId', '==', userId),
    rtLimit(100)
  );
  return onSnapshot(
    q,
    (snap) => {
      const mapOrderDoc = (id: string, raw: Record<string, unknown>): Order =>
        mapOrderData(id, {
          ...raw,
          createdAt: parseOptionalTimestamp(raw.createdAt),
          updatedAt: parseOptionalTimestamp(raw.updatedAt),
        });

      const next = snap.docs
        .map((docSnap) => mapOrderDoc(docSnap.id, docSnap.data() as Record<string, unknown>))
        .sort((a, b) => (b.createdAt?.toMillis?.() ?? 0) - (a.createdAt?.toMillis?.() ?? 0));

      const docChanges: OrdersSnapshotChange[] = snap.docChanges().map((change) => ({
        type: change.type,
        order: mapOrderDoc(change.doc.id, change.doc.data() as Record<string, unknown>),
      }));

      onData(next, { docChanges, fromCache: snap.metadata.fromCache });
    },
    (error) => {
      console.error('Firestore Error (onSnapshot user orders):', error);
      onError?.(error);
    }
  );
}

export async function updateOrderAdmin(
  orderId: string,
  payload: { status?: OrderStatus; adminNotes?: string; statusMessage?: string }
): Promise<void> {
  const path = `orders/${orderId}`;
  const cleanNotes =
    payload.adminNotes !== undefined
      ? payload.adminNotes.trim().slice(0, 1000)
      : undefined;
  const cleanStatusMessage =
    payload.statusMessage !== undefined
      ? payload.statusMessage.trim().slice(0, FIELD_LIMITS.orderStatusMessage)
      : undefined;

  if (payload.status === undefined) {
    if (cleanNotes === undefined) return;
    try {
      await updateDoc(doc(db, 'orders', orderId), {
        adminNotes: cleanNotes,
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, path);
    }
    return;
  }

  const nextStatus = payload.status;

  try {
    await runTransaction(realtimeDb, async (tx) => {
      const orderRef = rtDoc(realtimeDb, 'orders', orderId);
      const orderSnap = await tx.get(orderRef);
      if (!orderSnap.exists()) {
        throw new Error('ORDER_NOT_FOUND');
      }

      const orderData = orderSnap.data() as Record<string, unknown>;
      const rawCurrentStatus =
        typeof orderData.status === 'string'
          ? (orderData.status as OrderStatus)
          : 'pending';
      const currentStatus: OrderStatus = VALID_ORDER_STATUS_SET.has(rawCurrentStatus)
        ? rawCurrentStatus
        : 'pending';
      const currentInventoryState = normalizeInventoryState(orderData.inventoryState);

      if (nextStatus === currentStatus) {
        if (cleanNotes !== undefined) {
          tx.update(orderRef, {
            adminNotes: cleanNotes,
            updatedAt: rtServerTimestamp(),
          });
        }
        return;
      }

      if (!canTransitionOrderStatus(currentStatus, nextStatus, 'admin')) {
        throw new Error('ORDER_INVALID_TRANSITION');
      }

      const rawItems = Array.isArray(orderData.items) ? orderData.items : [];
      const aggregatedItems = aggregateOrderItemQuantities(
        rawItems
          .filter((it): it is Record<string, unknown> => Boolean(it && typeof it === 'object'))
          .map((it) => ({
            productId: typeof it.productId === 'string' ? it.productId : '',
            name: typeof it.name === 'string' ? it.name : '',
            qty: typeof it.qty === 'number' ? it.qty : 0,
          }))
      );

      // Phase 1: ALL reads before ANY writes
      const inventoryRefs = aggregatedItems.map((it) => ({
        item: it,
        invRef: rtDoc(realtimeDb, 'inventory', it.productId),
        prodRef: rtDoc(realtimeDb, 'products', it.productId),
      }));

      const snapshots = await Promise.all(
        inventoryRefs.map(async (entry) => ({
          ...entry,
          invSnap: await tx.get(entry.invRef),
          prodSnap: await tx.get(entry.prodRef),
        }))
      );

      // Phase 2: Validate all tracked inventory transitions before writing
      const pendingWrites: Array<{
        invRef: (typeof snapshots)[number]['invRef'];
        prodRef: (typeof snapshots)[number]['prodRef'];
        prodExists: boolean;
        nextStock: number;
        nextReserved: number;
        nextAvailable: number;
      }> = [];

      let nextOrderInventoryState = currentInventoryState;
      let trackedChanged = false;

      for (const entry of snapshots) {
        if (!entry.invSnap.exists()) continue;
        const invData = entry.invSnap.data() as Record<string, unknown>;
        const currentStock =
          typeof invData.stock === 'number' && Number.isFinite(invData.stock)
            ? invData.stock
            : 0;
        const currentReserved =
          typeof invData.reserved === 'number' && Number.isFinite(invData.reserved)
            ? invData.reserved
            : 0;

        const result = computeInventoryTransition({
          currentState: currentInventoryState,
          nextStatus,
          currentStock,
          currentReserved,
          qty: entry.item.qty,
          productName: entry.item.name,
        });

        if (!result.ok) {
          throw new Error(`INVENTORY_ERROR:${result.error}`);
        }

        if (result.changed) {
          trackedChanged = true;
          nextOrderInventoryState = result.nextState;
          pendingWrites.push({
            invRef: entry.invRef,
            prodRef: entry.prodRef,
            prodExists: entry.prodSnap.exists(),
            nextStock: result.nextStock,
            nextReserved: result.nextReserved,
            nextAvailable: result.nextAvailable,
          });
        }
      }

      // Phase 3: Commit writes atomically
      for (const w of pendingWrites) {
        tx.update(w.invRef, {
          stock: w.nextStock,
          reserved: w.nextReserved,
          updatedAt: rtServerTimestamp(),
        });
        if (w.prodExists) {
          tx.update(w.prodRef, {
            availableStock: w.nextAvailable,
          });
        }
      }

      const orderUpdate: Record<string, unknown> = {
        status: nextStatus,
        updatedAt: rtServerTimestamp(),
      };
      if (cleanNotes !== undefined) {
        orderUpdate.adminNotes = cleanNotes;
      }
      if (cleanStatusMessage !== undefined) {
        orderUpdate.statusMessage = cleanStatusMessage;
      }
      if (trackedChanged) {
        orderUpdate.inventoryState = nextOrderInventoryState;
      }
      tx.update(orderRef, orderUpdate);
    });
  } catch (error) {
    if (error instanceof Error) {
      if (error.message === 'ORDER_NOT_FOUND') {
        throw new Error('No se encontró el pedido.');
      }
      if (error.message === 'ORDER_INVALID_TRANSITION') {
        throw new Error('No se puede realizar esa transición de estado en este pedido.');
      }
      if (error.message.startsWith('INVENTORY_ERROR:')) {
        throw new Error(error.message.slice('INVENTORY_ERROR:'.length));
      }
    }
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

/* ==================== CARTS ==================== */

export interface PersistedCartItem {
  key: string;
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

export async function getUserCart(userId: string): Promise<PersistedCartItem[] | null> {
  const path = `carts/${userId}`;
  try {
    const snap = await getDoc(doc(db, 'carts', userId));
    if (!snap.exists()) return null;
    const raw = snap.data().items;
    if (!Array.isArray(raw)) return [];
    return raw.slice(0, 50) as PersistedCartItem[];
  } catch (error) {
    const errCode =
      typeof error === 'object' && error && 'code' in error
        ? String((error as { code?: unknown }).code)
        : '';
    if (errCode === 'permission-denied') return null;
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function saveUserCart(userId: string, items: PersistedCartItem[]): Promise<void> {
  const path = `carts/${userId}`;
  const sanitized = items.slice(0, 50).map((it) => {
    const entry: Record<string, unknown> = {
      key: String(it.key).slice(0, 160),
      productId: String(it.productId).slice(0, 128),
      slug: String(it.slug || it.productId).slice(0, 120),
      name: String(it.name).slice(0, 120),
      size: String(it.size || 'Único').slice(0, 24),
      price: Math.min(100_000_000, Math.max(0, Number.isFinite(it.price) ? it.price : 0)),
      themeColor: normalizeHex(it.themeColor || '#253528'),
      qty: Math.min(100, Math.max(1, Math.round(Number.isFinite(it.qty) ? it.qty : 1))),
    };
    if (typeof it.originalPrice === 'number' && Number.isFinite(it.originalPrice) && it.originalPrice >= 0) {
      entry.originalPrice = Math.min(100_000_000, it.originalPrice);
    }
    if (typeof it.discountPercent === 'number' && Number.isFinite(it.discountPercent)) {
      entry.discountPercent = Math.min(90, Math.max(0, Math.round(it.discountPercent)));
    }
    if (typeof it.imageUrl === 'string' && isValidHttpsUrl(it.imageUrl)) {
      entry.imageUrl = it.imageUrl.trim().slice(0, 1000);
    }
    if (it.maxStock === null || (typeof it.maxStock === 'number' && Number.isFinite(it.maxStock))) {
      entry.maxStock = it.maxStock === null ? null : Math.min(100_000, Math.max(0, Math.round(it.maxStock)));
    }
    if (typeof it.unavailable === 'boolean') {
      entry.unavailable = it.unavailable;
    }
    return entry;
  });

  try {
    await setDoc(doc(db, 'carts', userId), {
      userId,
      items: sanitized,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

/* ==================== INVENTORY ==================== */

function mapInventoryItem(id: string, d: Record<string, unknown>): InventoryItem {
  const stock = typeof d.stock === 'number' && Number.isFinite(d.stock) ? d.stock : 0;
  const reserved = typeof d.reserved === 'number' && Number.isFinite(d.reserved) ? d.reserved : 0;
  const lowStockThreshold =
    typeof d.lowStockThreshold === 'number' && Number.isFinite(d.lowStockThreshold)
      ? d.lowStockThreshold
      : 0;
  const rawVariants = Array.isArray(d.colorVariants) ? d.colorVariants : [];
  const colorVariants: InventoryColorVariant[] = rawVariants
    .filter((v): v is Record<string, unknown> => !!v && typeof v.color === 'string')
    .map((v) => ({
      color: String(v.color).trim().slice(0, 24),
      stock: typeof v.stock === 'number' && Number.isFinite(v.stock) ? Math.max(0, Math.round(v.stock)) : 0,
      reserved: typeof v.reserved === 'number' && Number.isFinite(v.reserved) ? Math.max(0, Math.round(v.reserved)) : 0,
    }));
  return {
    productId: typeof d.productId === 'string' ? d.productId : id,
    productName: typeof d.productName === 'string' ? d.productName : '',
    sku: typeof d.sku === 'string' ? d.sku : '',
    stock,
    reserved,
    lowStockThreshold,
    notes: typeof d.notes === 'string' ? d.notes : '',
    ...(colorVariants.length > 0 ? { colorVariants } : {}),
    updatedAt: parseOptionalTimestamp(d.updatedAt),
  };
}

export async function getAllInventoryAdmin(): Promise<InventoryItem[]> {
  const path = 'inventory';
  try {
    const q = query(collection(db, path), limit(300));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => mapInventoryItem(d.id, d.data()))
      .sort((a, b) => a.productName.localeCompare(b.productName, 'es'));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export function subscribeInventoryAdmin(
  onData: (inventory: InventoryItem[]) => void,
  onError?: (error: unknown) => void
): () => void {
  const path = 'inventory';
  const q = rtQuery(rtCollection(realtimeDb, path), rtLimit(300));
  return onSnapshot(
    q,
    (snap) => {
      const next = snap.docs
        .map((docSnap) => {
          const raw = docSnap.data() as Record<string, unknown>;
          return mapInventoryItem(docSnap.id, {
            ...raw,
            updatedAt: parseOptionalTimestamp(raw.updatedAt),
          });
        })
        .sort((a, b) => a.productName.localeCompare(b.productName, 'es'));
      onData(next);
    },
    (error) => {
      console.error('Firestore Error (onSnapshot admin inventory):', error);
      onError?.(error);
    }
  );
}

export async function upsertInventoryAdmin(input: {
  productId: string;
  productName: string;
  sku: string;
  stock: number;
  lowStockThreshold: number;
  notes: string;
  colorVariants?: Array<{ color: string; stock: number; reserved?: number }>;
}): Promise<void> {
  const path = `inventory/${input.productId}`;
  const safeStock = Math.min(
    1_000_000,
    Math.max(0, Math.round(Number.isFinite(input.stock) ? input.stock : 0))
  );
  const safeThreshold = Math.min(
    100_000,
    Math.max(
      0,
      Math.round(Number.isFinite(input.lowStockThreshold) ? input.lowStockThreshold : 0)
    )
  );

  try {
    await runTransaction(realtimeDb, async (tx) => {
      const invRef = rtDoc(realtimeDb, 'inventory', input.productId);
      const prodRef = rtDoc(realtimeDb, 'products', input.productId);
      const [invSnap, prodSnap] = await Promise.all([tx.get(invRef), tx.get(prodRef)]);

      const existingReserved = invSnap.exists()
        ? Math.max(0, Math.round(Number(invSnap.data().reserved) || 0))
        : 0;

      if (safeStock < existingReserved) {
        throw new Error(
          `INVENTORY_ERROR:El stock total (${safeStock}) no puede ser menor que las unidades reservadas (${existingReserved}).`
        );
      }

      const safe = sanitizeInventoryValues({
        stock: safeStock,
        reserved: existingReserved,
        lowStockThreshold: safeThreshold,
      });

      const cleanColorVariants = Array.isArray(input.colorVariants)
        ? input.colorVariants
            .filter((v) => v && typeof v.color === 'string')
            .slice(0, 20)
            .map((v) => {
              const vStock = Math.max(0, Math.round(Number(v.stock) || 0));
              const vReserved = Math.min(vStock, Math.max(0, Math.round(Number(v.reserved) || 0)));
              return {
                color: v.color.trim().slice(0, 24),
                stock: vStock,
                reserved: vReserved,
              };
            })
        : undefined;

      const invPayload = {
        productId: input.productId,
        productName: input.productName.trim().slice(0, 120),
        sku: input.sku.trim().slice(0, 64),
        stock: safe.stock,
        reserved: safe.reserved,
        lowStockThreshold: safe.lowStockThreshold,
        notes: input.notes.trim().slice(0, 400),
        ...(cleanColorVariants ? { colorVariants: cleanColorVariants } : {}),
        updatedAt: rtServerTimestamp(),
      };

      if (invSnap.exists()) {
        tx.update(invRef, invPayload);
      } else {
        tx.set(invRef, invPayload);
      }

      if (prodSnap.exists()) {
        tx.update(prodRef, { availableStock: safe.available });
      }
    });
  } catch (error) {
    if (error instanceof Error && error.message.startsWith('INVENTORY_ERROR:')) {
      throw new Error(error.message.slice('INVENTORY_ERROR:'.length));
    }
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteInventoryAdmin(productId: string): Promise<void> {
  const path = `inventory/${productId}`;
  try {
    await runTransaction(realtimeDb, async (tx) => {
      const invRef = rtDoc(realtimeDb, 'inventory', productId);
      const prodRef = rtDoc(realtimeDb, 'products', productId);
      const [invSnap, prodSnap] = await Promise.all([tx.get(invRef), tx.get(prodRef)]);

      if (invSnap.exists()) {
        const reserved = Math.max(0, Math.round(Number(invSnap.data().reserved) || 0));
        if (reserved > 0) {
          throw new Error(
            `INVENTORY_ERROR:No podés eliminar este inventario porque tiene ${reserved} unidad(es) reservada(s) en pedidos activos.`
          );
        }
        tx.delete(invRef);
      }

      if (prodSnap.exists()) {
        tx.update(prodRef, { availableStock: rtDeleteField() });
      }
    });
  } catch (error) {
    if (error instanceof Error && error.message.startsWith('INVENTORY_ERROR:')) {
      throw new Error(error.message.slice('INVENTORY_ERROR:'.length));
    }
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}
