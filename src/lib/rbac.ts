import type { Coupon, OrderShippingSummary, SellerPickup, ShippingZone } from '../types/store.ts';
import { evaluateCoupon } from './coupons.ts';
import {
  buildOrderShippingPayload,
  isSellerPickupConfigured,
  validateDeliveryDetails,
} from './deliveryDetails.ts';
import { FIELD_LIMITS, getEffectiveDiscountPercent } from './format.ts';
import {
  resolveCarrierRates,
  sanitizeShippingRates,
  type ShippingRates,
} from './shippingRates.ts';


export const SOLE_ADMIN_EMAIL = 'lisandrogabrielklu2@gmail.com';

export type UserRole = 'admin' | 'customer';

export type OrderStatus =
  | 'pending'
  | 'confirmed'
  | 'preparing'
  | 'shipped'
  | 'delivered'
  | 'cancelled';

export const ORDER_STATUS_VALUES: readonly OrderStatus[] = [
  'pending',
  'confirmed',
  'preparing',
  'shipped',
  'delivered',
  'cancelled',
] as const;

export const TERMINAL_ORDER_STATUSES: readonly OrderStatus[] = [
  'delivered',
  'cancelled',
] as const;

export const ORDER_ALLOWED_TRANSITIONS: Record<OrderStatus, readonly OrderStatus[]> = {
  pending: ['confirmed', 'cancelled'],
  confirmed: ['shipped', 'cancelled'],
  preparing: ['shipped', 'cancelled'],
  shipped: ['delivered', 'cancelled'],
  delivered: [],
  cancelled: [],
};

export interface AuthTokenSnapshot {
  uid?: string | null;
  email?: string | null;
  emailVerified?: boolean | null;
  roleClaim?: unknown;
}

export interface RoleEvaluation {
  role: UserRole;
  isAdmin: boolean;
  customClaimRole: UserRole | null;
  customClaimMatches: boolean;
  reason:
    | 'sole_admin_verified'
    | 'admin_claim_revoked'
    | 'unverified_email'
    | 'non_admin_email'
    | 'unauthenticated';
}

export function normalizeEmail(email: string | null | undefined): string {
  return typeof email === 'string' ? email.trim().toLowerCase() : '';
}

export function evaluateUserRole(snapshot: AuthTokenSnapshot | null | undefined): RoleEvaluation {
  if (!snapshot || !snapshot.uid) {
    return {
      role: 'customer',
      isAdmin: false,
      customClaimRole: null,
      customClaimMatches: false,
      reason: 'unauthenticated',
    };
  }

  const normalizedEmail = normalizeEmail(snapshot.email);
  const rawClaim = snapshot.roleClaim;
  const customClaimRole: UserRole | null =
    rawClaim === 'admin' || rawClaim === 'customer' ? rawClaim : null;

  if (snapshot.emailVerified !== true) {
    return {
      role: 'customer',
      isAdmin: false,
      customClaimRole,
      customClaimMatches: customClaimRole === 'customer',
      reason: 'unverified_email',
    };
  }

  if (normalizedEmail !== SOLE_ADMIN_EMAIL) {
    return {
      role: 'customer',
      isAdmin: false,
      customClaimRole,
      customClaimMatches: customClaimRole === 'customer',
      reason: 'non_admin_email',
    };
  }

  // Sole admin email + verified: allow unless a custom claim explicitly revoked admin.
  if (rawClaim !== undefined && rawClaim !== null && rawClaim !== 'admin') {
    return {
      role: 'customer',
      isAdmin: false,
      customClaimRole,
      customClaimMatches: false,
      reason: 'admin_claim_revoked',
    };
  }

  return {
    role: 'admin',
    isAdmin: true,
    customClaimRole,
    customClaimMatches: customClaimRole === 'admin',
    reason: 'sole_admin_verified',
  };
}

export function isSoleAdmin(snapshot: AuthTokenSnapshot | null | undefined): boolean {
  return evaluateUserRole(snapshot).isAdmin;
}

export function canTransitionOrderStatus(
  from: OrderStatus,
  to: OrderStatus,
  actorRole: UserRole
): boolean {
  if (from === to) return false;
  if (TERMINAL_ORDER_STATUSES.includes(from)) return false;

  if (actorRole === 'customer') {
    return from === 'pending' && to === 'cancelled';
  }

  return ORDER_ALLOWED_TRANSITIONS[from].includes(to);
}

export function canModifyUserRole(
  actor: AuthTokenSnapshot | null | undefined,
  _targetUid: string,
  _newRole: UserRole
): boolean {
  // Nobody can escalate/modify roles via client self-edit; only verified sole admin policy
  // or future IAM-authorized server-side claims flow can assign roles.
  void actor;
  return false;
}

export interface RawOrderItemInput {
  productId?: unknown;
  slug?: unknown;
  name?: unknown;
  size?: unknown;
  qty?: unknown;
  unitPrice?: unknown;
  discountPercent?: unknown;
  lineTotal?: unknown;
  imageUrl?: unknown;
}

export interface ValidatedOrderItem {
  productId: string;
  slug: string;
  name: string;
  size: string;
  qty: number;
  unitPrice: number;
  discountPercent: number;
  lineTotal: number;
  imageUrl: string;
}

export interface RawOrderInput {
  items?: unknown;
  subtotal?: unknown;
  discountAmount?: unknown;
  couponCode?: unknown;
  shippingCost?: unknown;
  shippingMethod?: unknown;
  shippingProvince?: unknown;
  shipping?: OrderShippingSummary | Record<string, unknown> | null;
  isQuote?: unknown;
  total?: unknown;
  customerNotes?: unknown;
}

export interface AuthoritativeProductSize {
  label: string;
  stock: number;
}

export interface AuthoritativeColorVariant {
  color: string;
  stock: number;
  images?: { secureUrl: string }[];
}

export interface AuthoritativeProductRecord {
  id: string;
  name: string;
  slug: string;
  price: number;
  discountEnabled?: boolean;
  discountPercent?: number;
  active: boolean;
  unavailable?: boolean;
  availableStock?: number | null;
  sizes?: AuthoritativeProductSize[];
  colorVariants?: AuthoritativeColorVariant[];
  images?: { secureUrl: string }[];
}

export interface AuthoritativePromoRecord {
  id: string;
  productIds: string[];
  discountPercent: number;
  active: boolean;
  startsAt?: { toMillis?: () => number } | null;
  endsAt?: { toMillis?: () => number } | null;
}

export interface AuthoritativeStoreSettings {
  correoEnabled: boolean;
  andreaniEnabled: boolean;
  shippingRates: ShippingRates | null;
  sellerPickup: SellerPickup;
}

export type AuthoritativeShippingZone = ShippingZone;

export interface AuthoritativeOrderContext {
  productsById: ReadonlyMap<string, AuthoritativeProductRecord | null>;
  promos?: readonly AuthoritativePromoRecord[];
  coupon?: Coupon | null;
  shippingRates?: ShippingRates | null;
  correoEnabled?: boolean;
  andreaniEnabled?: boolean;
  sellerPickup?: SellerPickup | null;
  shippingZone?: AuthoritativeShippingZone | null;
  storeSettingsError?: boolean;
  shippingZoneError?: boolean;
  nowMs?: number;
}

export interface OrderValidationResult {
  valid: boolean;
  errors: string[];
  sanitized?: {
    items: ValidatedOrderItem[];
    subtotal: number;
    discountAmount: number;
    couponCode: string;
    shippingCost: number;
    shippingMethod: string;
    isQuote: boolean;
    shipping?: OrderShippingSummary;
    total: number;
    customerNotes: string;
  };
}

const VALID_ID_RE = /^[a-zA-Z0-9_-]{1,128}$/;
const VALID_COUPON_RE = /^[A-Z0-9]{3,20}$/;
const VALID_SHIPPING_METHODS = new Set([
  'correoDomicilio',
  'correoSucursal',
  'andreaniDomicilio',
  'andreaniSucursal',
  'envioZona',
  'retiroVendedor',
]);
const CARRIER_METHOD_SET = new Set([
  'correoDomicilio',
  'correoSucursal',
  'andreaniDomicilio',
  'andreaniSucursal',
]);

function isFiniteNonNeg(n: unknown, max: number): n is number {
  return typeof n === 'number' && Number.isFinite(n) && n >= 0 && n <= max;
}

export interface CarrierValidationOptions {
  correoEnabled?: boolean;
  andreaniEnabled?: boolean;
  shippingRates?: ShippingRates | null;
  sellerPickup?: SellerPickup | null;
  shippingZone?: AuthoritativeShippingZone | null;
  storeSettingsError?: boolean;
  shippingZoneError?: boolean;
  requireAuthoritativeSettings?: boolean;
}

export function decodeFirestoreValue(val: unknown): unknown {
  if (!val || typeof val !== 'object') return undefined;
  const v = val as Record<string, unknown>;
  if ('nullValue' in v) return null;
  if ('booleanValue' in v) return v.booleanValue === true;
  if ('stringValue' in v) return typeof v.stringValue === 'string' ? v.stringValue : '';
  if ('integerValue' in v) {
    const n = Number(v.integerValue);
    return Number.isFinite(n) ? n : 0;
  }
  if ('doubleValue' in v) {
    const n = Number(v.doubleValue);
    return Number.isFinite(n) ? n : 0;
  }
  if ('timestampValue' in v) {
    const ms = Date.parse(String(v.timestampValue));
    if (!Number.isFinite(ms)) return null;
    return { toMillis: () => ms };
  }
  if ('arrayValue' in v) {
    const arr = (v.arrayValue as { values?: unknown[] } | undefined)?.values;
    return Array.isArray(arr) ? arr.map(decodeFirestoreValue) : [];
  }
  if ('mapValue' in v) {
    const fields = (v.mapValue as { fields?: Record<string, unknown> } | undefined)?.fields;
    return decodeFirestoreFields(fields);
  }
  return undefined;
}

export function decodeFirestoreFields(fields: unknown): Record<string, unknown> {
  if (!fields || typeof fields !== 'object') return {};
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(fields as Record<string, unknown>)) {
    const decoded = decodeFirestoreValue(v);
    if (decoded !== undefined) {
      out[k] = decoded;
    }
  }
  return out;
}

function parseSellerPickup(raw: unknown): SellerPickup {
  if (!raw || typeof raw !== 'object') {
    return { enabled: false, address: '', mapsUrl: '' };
  }
  const obj = raw as Record<string, unknown>;
  return {
    enabled: obj.enabled === true,
    address: typeof obj.address === 'string' ? obj.address.trim().slice(0, 200) : '',
    mapsUrl: typeof obj.mapsUrl === 'string' ? obj.mapsUrl.trim().slice(0, 1000) : '',
  };
}

export function parseStoreSettingsFromFirestoreDoc(
  docJson: unknown
): AuthoritativeStoreSettings {
  const defaults: AuthoritativeStoreSettings = {
    correoEnabled: true,
    andreaniEnabled: true,
    shippingRates: null,
    sellerPickup: { enabled: false, address: '', mapsUrl: '' },
  };
  if (!docJson || typeof docJson !== 'object') return defaults;
  const fields = (docJson as { fields?: unknown }).fields;
  if (!fields || typeof fields !== 'object') return defaults;
  const data = decodeFirestoreFields(fields);
  return {
    correoEnabled: data.correoEnabled !== false,
    andreaniEnabled: data.andreaniEnabled !== false,
    shippingRates: data.shippingRates ? sanitizeShippingRates(data.shippingRates) : null,
    sellerPickup: parseSellerPickup(data.sellerPickup),
  };
}

export function parseShippingZoneFromFirestoreDoc(
  docJson: unknown
): AuthoritativeShippingZone | null {
  if (!docJson || typeof docJson !== 'object') return null;
  const rawDoc = docJson as { name?: unknown; fields?: unknown };
  if (!rawDoc.fields || typeof rawDoc.fields !== 'object') return null;
  const docName = typeof rawDoc.name === 'string' ? rawDoc.name : '';
  const id = docName.split('/').pop()?.trim() ?? '';
  if (!id || !VALID_ID_RE.test(id)) return null;
  const d = decodeFirestoreFields(rawDoc.fields);
  const name = typeof d.name === 'string' ? d.name.trim().slice(0, 80) : '';
  const rawCost = typeof d.cost === 'number' && Number.isFinite(d.cost) ? d.cost : -1;
  if (!name || !Number.isInteger(rawCost) || rawCost < 0 || rawCost > 10_000_000) {
    return null;
  }
  return {
    id,
    name,
    cost: rawCost,
    active: d.active === true,
  };
}

export function parseCarrierAvailabilityFromFirestoreDoc(
  docJson: unknown
): { correoEnabled: boolean; andreaniEnabled: boolean } {
  const parsed = parseStoreSettingsFromFirestoreDoc(docJson);
  return {
    correoEnabled: parsed.correoEnabled,
    andreaniEnabled: parsed.andreaniEnabled,
  };
}

export function parseProductFromFirestoreDoc(
  docJson: unknown
): AuthoritativeProductRecord | null {
  if (!docJson || typeof docJson !== 'object') return null;
  const rawDoc = docJson as { name?: unknown; fields?: unknown };
  if (!rawDoc.fields || typeof rawDoc.fields !== 'object') return null;
  const docName = typeof rawDoc.name === 'string' ? rawDoc.name : '';
  const id = docName.split('/').pop()?.trim() ?? '';
  if (!id || !VALID_ID_RE.test(id)) return null;

  const d = decodeFirestoreFields(rawDoc.fields);
  const rawPrice = typeof d.price === 'number' && Number.isFinite(d.price) ? Math.max(0, d.price) : 0;
  const rawSizes = Array.isArray(d.sizes) ? d.sizes : [];
  const rawVariants = Array.isArray(d.colorVariants) ? d.colorVariants : [];
  const rawImages = Array.isArray(d.images) ? d.images : [];

  return {
    id,
    name: typeof d.name === 'string' ? d.name.trim() : '',
    slug: typeof d.slug === 'string' ? d.slug.trim() : id,
    price: rawPrice,
    discountEnabled: d.discountEnabled === true,
    discountPercent:
      typeof d.discountPercent === 'number' && Number.isFinite(d.discountPercent)
        ? Math.min(FIELD_LIMITS.discountMaxPercent, Math.max(0, Math.round(d.discountPercent)))
        : 0,
    active: d.active === true,
    unavailable: d.unavailable === true,
    availableStock:
      typeof d.availableStock === 'number' && Number.isFinite(d.availableStock)
        ? Math.max(0, Math.floor(d.availableStock))
        : null,
    sizes: rawSizes
      .filter((s): s is Record<string, unknown> => !!s && typeof s === 'object' && typeof (s as { label?: unknown }).label === 'string')
      .map((s) => ({
        label: String(s.label).trim(),
        stock: typeof s.stock === 'number' && Number.isFinite(s.stock) ? Math.max(0, Math.round(s.stock)) : 0,
      })),
    colorVariants: rawVariants
      .filter((cv): cv is Record<string, unknown> => !!cv && typeof cv === 'object' && typeof (cv as { color?: unknown }).color === 'string')
      .map((cv) => ({
        color: String(cv.color).trim(),
        stock: typeof cv.stock === 'number' && Number.isFinite(cv.stock) ? Math.max(0, Math.round(cv.stock)) : 0,
        images: Array.isArray(cv.images)
          ? cv.images
              .filter((img): img is Record<string, unknown> => !!img && typeof img === 'object' && typeof (img as { secureUrl?: unknown }).secureUrl === 'string')
              .map((img) => ({ secureUrl: String(img.secureUrl).trim() }))
          : [],
      })),
    images: rawImages
      .filter((img): img is Record<string, unknown> => !!img && typeof img === 'object' && typeof (img as { secureUrl?: unknown }).secureUrl === 'string')
      .map((img) => ({ secureUrl: String(img.secureUrl).trim() })),
  };
}

export function parsePromoFromFirestoreDoc(
  docJson: unknown
): AuthoritativePromoRecord | null {
  if (!docJson || typeof docJson !== 'object') return null;
  const rawDoc = docJson as { name?: unknown; fields?: unknown };
  if (!rawDoc.fields || typeof rawDoc.fields !== 'object') return null;
  const docName = typeof rawDoc.name === 'string' ? rawDoc.name : '';
  const id = docName.split('/').pop()?.trim() ?? '';
  if (!id || !VALID_ID_RE.test(id)) return null;

  const d = decodeFirestoreFields(rawDoc.fields);
  const rawProductIds = Array.isArray(d.productIds) ? d.productIds : [];
  const rawPercent =
    typeof d.discountPercent === 'number' && Number.isFinite(d.discountPercent)
      ? Math.round(d.discountPercent)
      : 0;
  return {
    id,
    productIds: rawProductIds.filter((pid): pid is string => typeof pid === 'string' && pid.trim().length > 0),
    discountPercent: Math.min(FIELD_LIMITS.discountMaxPercent, Math.max(0, rawPercent)),
    active: d.active === true,
    startsAt: (d.startsAt as { toMillis?: () => number } | null) ?? null,
    endsAt: (d.endsAt as { toMillis?: () => number } | null) ?? null,
  };
}

export function parseCouponFromFirestoreDoc(docJson: unknown): Coupon | null {
  if (!docJson || typeof docJson !== 'object') return null;
  const rawDoc = docJson as { name?: unknown; fields?: unknown };
  if (!rawDoc.fields || typeof rawDoc.fields !== 'object') return null;
  const docName = typeof rawDoc.name === 'string' ? rawDoc.name : '';
  const id = docName.split('/').pop()?.trim() ?? '';
  if (!id) return null;

  const d = decodeFirestoreFields(rawDoc.fields);
  const type = d.type === 'fixed' ? 'fixed' : 'percent';
  const rawValue = typeof d.value === 'number' && Number.isFinite(d.value) ? d.value : 0;
  const value =
    type === 'percent'
      ? Math.min(FIELD_LIMITS.discountMaxPercent, Math.max(FIELD_LIMITS.discountMinPercent, Math.round(rawValue)))
      : Math.min(FIELD_LIMITS.couponMaxAmount, Math.max(0, Math.round(rawValue)));
  const minSubtotal =
    typeof d.minSubtotal === 'number' && Number.isFinite(d.minSubtotal)
      ? Math.min(FIELD_LIMITS.couponMaxAmount, Math.max(0, Math.round(d.minSubtotal)))
      : 0;
  const maxDiscount =
    typeof d.maxDiscount === 'number' && Number.isFinite(d.maxDiscount)
      ? Math.min(FIELD_LIMITS.couponMaxAmount, Math.max(0, Math.round(d.maxDiscount)))
      : 0;
  const codeRaw = typeof d.code === 'string' && d.code.trim() ? d.code.trim().toUpperCase() : id.toUpperCase();

  return {
    code: codeRaw,
    title: typeof d.title === 'string' ? d.title : '',
    type,
    value,
    minSubtotal,
    maxDiscount,
    startsAt: (d.startsAt as Coupon['startsAt']) ?? null,
    endsAt: (d.endsAt as Coupon['endsAt']) ?? null,
    active: d.active === true,
    visible: d.visible === true,
    excludeDiscounted: d.excludeDiscounted === true,
  };
}

export type StoreSettingsFetchResult =
  | { ok: true; settings: AuthoritativeStoreSettings }
  | { ok: false; status: number };

export type ShippingZoneFetchResult =
  | { ok: true; zone: AuthoritativeShippingZone | null }
  | { ok: false; status: number };

export async function fetchStoreSettingsResultForOrder(
  projectId: string,
  databaseId: string
): Promise<StoreSettingsFetchResult> {
  const defaults: AuthoritativeStoreSettings = {
    correoEnabled: true,
    andreaniEnabled: true,
    shippingRates: null,
    sellerPickup: { enabled: false, address: '', mapsUrl: '' },
  };
  const cleanProject = projectId.trim();
  const cleanDb = databaseId.trim() || '(default)';
  if (!cleanProject) {
    return { ok: false, status: 0 };
  }

  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(cleanProject)}/databases/${encodeURIComponent(cleanDb)}/documents/settings/store`;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 3000);
  try {
    const res = await fetch(url, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal: controller.signal,
    });
    if (res.status === 404) {
      return { ok: true, settings: defaults };
    }
    if (!res.ok) {
      return { ok: false, status: res.status };
    }
    const json = await res.json();
    return { ok: true, settings: parseStoreSettingsFromFirestoreDoc(json) };
  } catch {
    return { ok: false, status: 0 };
  } finally {
    clearTimeout(timeout);
  }
}

export async function fetchShippingZoneForOrder(
  projectId: string,
  databaseId: string,
  zoneId: string,
  idToken?: string
): Promise<ShippingZoneFetchResult> {
  const cleanProject = projectId.trim();
  const cleanDb = databaseId.trim() || '(default)';
  const cleanZoneId = zoneId.trim();
  if (!cleanProject || !VALID_ID_RE.test(cleanZoneId)) {
    return { ok: true, zone: null };
  }

  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(cleanProject)}/databases/${encodeURIComponent(cleanDb)}/documents/shippingZones/${encodeURIComponent(cleanZoneId)}`;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 4000);
  try {
    const res = await fetch(url, {
      method: 'GET',
      headers: {
        Accept: 'application/json',
        ...(idToken ? { Authorization: `Bearer ${idToken}` } : {}),
      },
      signal: controller.signal,
    });
    if (res.status === 404 || res.status === 403) {
      return { ok: true, zone: null };
    }
    if (!res.ok) {
      return { ok: false, status: res.status };
    }
    const json = await res.json();
    return { ok: true, zone: parseShippingZoneFromFirestoreDoc(json) };
  } catch {
    return { ok: false, status: 0 };
  } finally {
    clearTimeout(timeout);
  }
}

export async function fetchStoreCarrierAvailability(
  projectId: string,
  databaseId: string
): Promise<{ correoEnabled: boolean; andreaniEnabled: boolean }> {
  const res = await fetchStoreSettingsResultForOrder(projectId, databaseId);
  if (!res.ok) {
    return { correoEnabled: false, andreaniEnabled: false };
  }
  return {
    correoEnabled: res.settings.correoEnabled,
    andreaniEnabled: res.settings.andreaniEnabled,
  };
}

export async function fetchStoreSettingsForOrder(
  projectId: string,
  databaseId: string
): Promise<AuthoritativeStoreSettings> {
  const res = await fetchStoreSettingsResultForOrder(projectId, databaseId);
  if (!res.ok) {
    return {
      correoEnabled: false,
      andreaniEnabled: false,
      shippingRates: null,
      sellerPickup: { enabled: false, address: '', mapsUrl: '' },
    };
  }
  return res.settings;
}

/**
 * Canonical Order Discount & Total Model (Single Source of Truth):
 * - Item-level discounts (`discountPercent`, 0..90) are already baked into `unitPrice`
 *   via `computeEffectiveUnitPrice(basePrice, discountPercent)`.
 * - `item.discountPercent` on an order item is preserved strictly as informational/audit metadata
 *   and MUST NOT be applied a second time.
 * - Therefore, `item.lineTotal === item.unitPrice * item.qty` across client, server validation, and Firestore rules.
 * - `order.subtotal === sum(item.lineTotal)`.
 * - `order.discountAmount` (`0..subtotal`) represents ONLY the order-level coupon discount (`couponCode` required when > 0).
 * - `order.total === max(0, order.subtotal - order.discountAmount + order.shippingCost)`.
 */
export function computeEffectiveUnitPrice(basePrice: number, discountPercent: number): number {
  const safeBase = Math.min(100_000_000, Math.max(0, Math.round(Number.isFinite(basePrice) ? basePrice : 0)));
  const safePct = Math.min(90, Math.max(0, Math.round(Number.isFinite(discountPercent) ? discountPercent : 0)));
  return safePct > 0
    ? Math.min(100_000_000, Math.max(0, Math.round(safeBase * (1 - safePct / 100))))
    : safeBase;
}

export function computeOrderLineTotal(unitPrice: number, qty: number): number {
  const safeUnitPrice = Math.min(100_000_000, Math.max(0, Math.round(Number.isFinite(unitPrice) ? unitPrice : 0)));
  const safeQty = Math.max(0, Math.round(Number.isFinite(qty) ? qty : 0));
  return safeUnitPrice * safeQty;
}

export function computeOrderTotals(params: {
  lineTotals: readonly number[];
  discountAmount: number;
  shippingCost: number;
  isQuote?: boolean;
}): {
  subtotal: number;
  discountAmount: number;
  shippingCost: number;
  total: number;
} {
  const subtotal = params.lineTotals.reduce(
    (sum, lt) => sum + Math.max(0, Math.round(Number.isFinite(lt) ? lt : 0)),
    0
  );
  const discountAmount = Math.min(
    subtotal,
    Math.max(0, Math.round(Number.isFinite(params.discountAmount) ? params.discountAmount : 0))
  );
  const shippingCost =
    params.isQuote === true
      ? 0
      : Math.max(0, Math.round(Number.isFinite(params.shippingCost) ? params.shippingCost : 0));
  const total = Math.max(0, subtotal - discountAmount + shippingCost);
  return { subtotal, discountAmount, shippingCost, total };
}

function evaluateNewOrderShipping(params: {
  input: RawOrderInput;
  totalUnits: number;
  options: CarrierValidationOptions;
  errors: string[];
}): {
  shippingMethod: string;
  shippingCost: number;
  isQuote: boolean;
  shipping?: OrderShippingSummary;
} {
  const { input, totalUnits, options, errors } = params;
  const shippingMethod =
    typeof input.shippingMethod === 'string' ? input.shippingMethod.trim() : '';

  if (shippingMethod === 'coordinar') {
    errors.push('La opción "Coordinar con el vendedor" ya no está disponible para pedidos nuevos.');
    return { shippingMethod, shippingCost: 0, isQuote: false };
  }
  if (!VALID_SHIPPING_METHODS.has(shippingMethod)) {
    errors.push('Método de envío inválido.');
    return { shippingMethod, shippingCost: 0, isQuote: false };
  }

  const rawShippingObj =
    input.shipping && typeof input.shipping === 'object' && !Array.isArray(input.shipping)
      ? (input.shipping as OrderShippingSummary)
      : null;

  if (!rawShippingObj) {
    errors.push('Faltan los datos de entrega.');
    return { shippingMethod, shippingCost: 0, isQuote: false };
  }

  const deliveryErrors = validateDeliveryDetails(shippingMethod, rawShippingObj);
  if (deliveryErrors.length > 0) {
    errors.push(...deliveryErrors);
  }

  const rawProvinceTop =
    typeof input.shippingProvince === 'string' ? input.shippingProvince.trim() : '';
  const rawProvinceObj =
    typeof rawShippingObj.province === 'string' ? rawShippingObj.province.trim() : '';
  if (rawProvinceTop && rawProvinceTop !== 'Misiones') {
    errors.push('Por el momento solo realizamos entregas en la provincia de Misiones.');
  }
  if (rawProvinceObj !== 'Misiones') {
    // Already reported by validateDeliveryDetails if different/missing; guard prevents fallback.
    return { shippingMethod, shippingCost: 0, isQuote: false };
  }

  const clientIsQuote = input.isQuote === true;
  const hasClientShippingCost = input.shippingCost !== undefined && input.shippingCost !== null;
  const clientShippingCost = isFiniteNonNeg(input.shippingCost, 10_000_000)
    ? Math.round(input.shippingCost)
    : -1;

  if (shippingMethod === 'envioZona') {
    if (options.shippingZoneError) {
      errors.push('No pudimos verificar la zona de envío en el servidor. Intentá nuevamente.');
      return { shippingMethod, shippingCost: 0, isQuote: false };
    }
    const shouldCheckZone =
      options.requireAuthoritativeSettings === true || options.shippingZone !== undefined;
    if (shouldCheckZone) {
      const zone = options.shippingZone ?? null;
      if (!zone || zone.active !== true) {
        errors.push('La zona de envío elegida no existe o no está disponible.');
        return { shippingMethod, shippingCost: 0, isQuote: false };
      }
      const sentCity = typeof rawShippingObj.city === 'string' ? rawShippingObj.city.trim() : '';
      const sentZoneName =
        typeof rawShippingObj.shippingZoneName === 'string'
          ? rawShippingObj.shippingZoneName.trim()
          : '';
      if (sentCity !== zone.name || sentZoneName !== zone.name) {
        errors.push('La localidad seleccionada no coincide con la zona de envío vigente. Revisá los datos del envío.');
      }
      if (clientIsQuote || !hasClientShippingCost || clientShippingCost !== zone.cost) {
        errors.push('El costo de envío cambió. Revisá los detalles del envío y volvé a aceptar.');
      }
      const authoritativeShipping = buildOrderShippingPayload('envioZona', {
        ...rawShippingObj,
        province: 'Misiones',
        city: zone.name,
        shippingZoneId: zone.id,
        shippingZoneName: zone.name,
      });
      return {
        shippingMethod,
        shippingCost: zone.cost,
        isQuote: false,
        shipping: authoritativeShipping,
      };
    }

    if (clientIsQuote || clientShippingCost < 0) {
      errors.push('Costo de envío inválido.');
      return { shippingMethod, shippingCost: 0, isQuote: false };
    }
    return {
      shippingMethod,
      shippingCost: clientShippingCost,
      isQuote: false,
      shipping: buildOrderShippingPayload('envioZona', { ...rawShippingObj, province: 'Misiones' }),
    };
  }

  if (shippingMethod === 'retiroVendedor') {
    if (options.storeSettingsError) {
      errors.push('No pudimos verificar el punto de retiro en el servidor. Intentá nuevamente.');
      return { shippingMethod, shippingCost: 0, isQuote: false };
    }
    const shouldCheckPickup =
      options.requireAuthoritativeSettings === true || options.sellerPickup !== undefined;
    if (shouldCheckPickup) {
      const pickup = options.sellerPickup ?? null;
      if (!pickup || !isSellerPickupConfigured(pickup)) {
        errors.push('El retiro en punto del vendedor no está disponible en este momento.');
        return { shippingMethod, shippingCost: 0, isQuote: false };
      }
      const sentAddr =
        typeof rawShippingObj.pickupAddress === 'string' ? rawShippingObj.pickupAddress.trim() : '';
      const sentMaps =
        typeof rawShippingObj.mapsUrl === 'string' ? rawShippingObj.mapsUrl.trim() : '';
      if (sentAddr !== pickup.address.trim() || sentMaps !== pickup.mapsUrl.trim()) {
        errors.push(
          'Cambió la dirección o ubicación del punto de retiro. Revisá los datos y volvé a aceptar.'
        );
      }
      if (clientIsQuote || (hasClientShippingCost && clientShippingCost !== 0)) {
        errors.push('El costo de envío cambió. Revisá los detalles del envío y volvé a aceptar.');
      }
      const authoritativeShipping = buildOrderShippingPayload('retiroVendedor', {
        ...rawShippingObj,
        province: 'Misiones',
        pickupAddress: pickup.address.trim(),
        mapsUrl: pickup.mapsUrl.trim(),
      });
      return {
        shippingMethod,
        shippingCost: 0,
        isQuote: false,
        shipping: authoritativeShipping,
      };
    }

    if (clientIsQuote || (hasClientShippingCost && clientShippingCost !== 0)) {
      errors.push('El retiro en punto del vendedor tiene costo $0.');
    }
    return {
      shippingMethod,
      shippingCost: 0,
      isQuote: false,
      shipping: buildOrderShippingPayload('retiroVendedor', {
        ...rawShippingObj,
        province: 'Misiones',
      }),
    };
  }

  // Carrier methods: correoDomicilio, correoSucursal, andreaniDomicilio, andreaniSucursal
  if (CARRIER_METHOD_SET.has(shippingMethod)) {
    if (options.storeSettingsError) {
      errors.push('No pudimos verificar la disponibilidad del transporte en el servidor. Intentá nuevamente.');
      return { shippingMethod, shippingCost: 0, isQuote: false };
    }
    if (
      (shippingMethod === 'correoDomicilio' || shippingMethod === 'correoSucursal') &&
      options.correoEnabled === false
    ) {
      errors.push('El envío por Correo Argentino está desactivado en este momento.');
      return { shippingMethod, shippingCost: 0, isQuote: false };
    }
    if (
      (shippingMethod === 'andreaniDomicilio' || shippingMethod === 'andreaniSucursal') &&
      options.andreaniEnabled === false
    ) {
      errors.push('El envío por Andreani está desactivado en este momento.');
      return { shippingMethod, shippingCost: 0, isQuote: false };
    }

    const cleanShipping = buildOrderShippingPayload(shippingMethod, {
      ...rawShippingObj,
      province: 'Misiones',
    });

    const shouldResolveRates =
      options.requireAuthoritativeSettings === true || options.shippingRates !== undefined;
    if (shouldResolveRates) {
      const ratesOptions = resolveCarrierRates(
        options.shippingRates ?? null,
        'Misiones',
        totalUnits,
        {
          correoEnabled: options.correoEnabled,
          andreaniEnabled: options.andreaniEnabled,
        }
      );
      const matchedRate = ratesOptions.find((opt) => opt.key === shippingMethod);
      if (!matchedRate) {
        errors.push(
          'El método de envío elegido no está disponible para Misiones o para la cantidad de unidades.'
        );
        return { shippingMethod, shippingCost: 0, isQuote: false, shipping: cleanShipping };
      }
      if (matchedRate.price === null) {
        return { shippingMethod, shippingCost: 0, isQuote: true, shipping: cleanShipping };
      }
      return {
        shippingMethod,
        shippingCost: matchedRate.price,
        isQuote: false,
        shipping: cleanShipping,
      };
    }

    if (clientIsQuote) {
      return { shippingMethod, shippingCost: 0, isQuote: true, shipping: cleanShipping };
    }
    if (clientShippingCost < 0) {
      errors.push('Costo de envío inválido.');
      return { shippingMethod, shippingCost: 0, isQuote: false, shipping: cleanShipping };
    }
    return {
      shippingMethod,
      shippingCost: clientShippingCost,
      isQuote: false,
      shipping: cleanShipping,
    };
  }

  errors.push('Método de envío inválido.');
  return { shippingMethod, shippingCost: 0, isQuote: false };
}

export function validateOrderPayload(
  input: RawOrderInput,
  options?: CarrierValidationOptions
): OrderValidationResult {
  const errors: string[] = [];

  if (!input || typeof input !== 'object') {
    return { valid: false, errors: ['Payload de pedido inválido.'] };
  }

  if (!Array.isArray(input.items) || input.items.length === 0) {
    return { valid: false, errors: ['El pedido debe incluir al menos un producto.'] };
  }

  if (input.items.length > 50) {
    return { valid: false, errors: ['El pedido excede el máximo de 50 ítems.'] };
  }

  const sanitizedItems: ValidatedOrderItem[] = [];
  let totalUnits = 0;

  for (let i = 0; i < input.items.length; i += 1) {
    const raw = input.items[i] as RawOrderItemInput;
    if (!raw || typeof raw !== 'object') {
      errors.push(`Ítem ${i + 1} inválido.`);
      continue;
    }

    const productId = typeof raw.productId === 'string' ? raw.productId.trim() : '';
    if (!VALID_ID_RE.test(productId)) {
      errors.push(`Ítem ${i + 1}: ID de producto inválido.`);
      continue;
    }

    const name = typeof raw.name === 'string' ? raw.name.trim().slice(0, 120) : '';
    if (!name) {
      errors.push(`Ítem ${i + 1}: nombre requerido.`);
      continue;
    }

    const slug = typeof raw.slug === 'string' ? raw.slug.trim().slice(0, 120) : productId;
    const size = typeof raw.size === 'string' && raw.size.trim() ? raw.size.trim().slice(0, 24) : 'Único';

    if (typeof raw.qty !== 'number' || !Number.isInteger(raw.qty) || raw.qty < 1 || raw.qty > 100) {
      errors.push(`Ítem ${i + 1}: cantidad debe ser un entero entre 1 y 100.`);
      continue;
    }

    if (!isFiniteNonNeg(raw.unitPrice, 100_000_000)) {
      errors.push(`Ítem ${i + 1}: precio unitario inválido.`);
      continue;
    }

    const discountPercent =
      raw.discountPercent === undefined || raw.discountPercent === null
        ? 0
        : isFiniteNonNeg(raw.discountPercent, 90)
          ? Math.round(raw.discountPercent)
          : -1;

    if (discountPercent < 0) {
      errors.push(`Ítem ${i + 1}: porcentaje de descuento inválido.`);
      continue;
    }

    const imageUrl =
      typeof raw.imageUrl === 'string' && raw.imageUrl.trim().startsWith('https://')
        ? raw.imageUrl.trim().slice(0, 1000)
        : '';

    const unitPrice = Math.round(raw.unitPrice);
    const lineTotal = computeOrderLineTotal(unitPrice, raw.qty);

    if (raw.lineTotal !== undefined && raw.lineTotal !== null) {
      if (!isFiniteNonNeg(raw.lineTotal, 10_000_000_000) || Math.round(raw.lineTotal) !== lineTotal) {
        errors.push(`Ítem ${i + 1}: el total de línea debe coincidir con unitPrice × qty.`);
        continue;
      }
    }

    totalUnits += raw.qty;
    sanitizedItems.push({
      productId,
      slug,
      name,
      size,
      qty: raw.qty,
      unitPrice,
      discountPercent,
      lineTotal,
      imageUrl,
    });
  }

  const computedSubtotal = sanitizedItems.reduce((sum, item) => sum + item.lineTotal, 0);

  const discountAmount =
    input.discountAmount === undefined || input.discountAmount === null
      ? 0
      : isFiniteNonNeg(input.discountAmount, computedSubtotal)
        ? Math.round(input.discountAmount)
        : -1;

  if (discountAmount < 0) {
    errors.push('El descuento no puede ser negativo ni superar el subtotal.');
  }

  let couponCode = '';
  if (typeof input.couponCode === 'string' && input.couponCode.trim().length > 0) {
    const clean = input.couponCode.trim().toUpperCase();
    if (!VALID_COUPON_RE.test(clean)) {
      errors.push('Código de cupón con formato inválido.');
    } else {
      couponCode = clean;
    }
  }

  if (discountAmount > 0 && !couponCode) {
    errors.push('El descuento a nivel de pedido requiere un código de cupón válido.');
  }

  const shippingResult = evaluateNewOrderShipping({
    input,
    totalUnits,
    options: options ?? {},
    errors,
  });

  const totals = computeOrderTotals({
    lineTotals: sanitizedItems.map((it) => it.lineTotal),
    discountAmount: Math.max(0, discountAmount),
    shippingCost: shippingResult.shippingCost,
    isQuote: shippingResult.isQuote,
  });

  if (input.subtotal !== undefined && input.subtotal !== null) {
    if (!isFiniteNonNeg(input.subtotal, 100_000_000) || Math.round(input.subtotal) !== totals.subtotal) {
      errors.push('El subtotal no coincide con la suma de los ítems.');
    }
  }

  if (input.total !== undefined && input.total !== null) {
    if (!isFiniteNonNeg(input.total, 110_000_000) || Math.round(input.total) !== totals.total) {
      errors.push('El total no coincide con subtotal - descuento + envío.');
    }
  }

  const customerNotes =
    typeof input.customerNotes === 'string'
      ? input.customerNotes.trim().slice(0, 500)
      : '';

  if (errors.length > 0) {
    return { valid: false, errors };
  }

  return {
    valid: true,
    errors: [],
    sanitized: {
      items: sanitizedItems,
      subtotal: totals.subtotal,
      discountAmount: totals.discountAmount,
      couponCode,
      shippingCost: totals.shippingCost,
      shippingMethod: shippingResult.shippingMethod,
      isQuote: shippingResult.isQuote,
      ...(shippingResult.shipping ? { shipping: shippingResult.shipping } : {}),
      total: totals.total,
      customerNotes,
    },
  };
}

export function recalculateAndValidateOrder(
  input: RawOrderInput,
  context: AuthoritativeOrderContext
): OrderValidationResult {
  const errors: string[] = [];
  const nowMs = context.nowMs ?? Date.now();

  if (!input || typeof input !== 'object') {
    return { valid: false, errors: ['Payload de pedido inválido.'] };
  }

  if (!Array.isArray(input.items) || input.items.length === 0) {
    return { valid: false, errors: ['El pedido debe incluir al menos un producto.'] };
  }

  if (input.items.length > 50) {
    return { valid: false, errors: ['El pedido excede el máximo de 50 ítems.'] };
  }

  const sanitizedItems: ValidatedOrderItem[] = [];
  const couponEvalItems: {
    price: number;
    qty: number;
    originalPrice?: number;
    discountPercent?: number;
  }[] = [];

  const qtyByProduct = new Map<string, { name: string; qty: number; availableStock: number | null }>();
  const qtyByVariant = new Map<string, { name: string; color: string; qty: number; stock: number }>();
  const qtyBySize = new Map<string, { name: string; label: string; qty: number; stock: number }>();

  let computedSubtotal = 0;
  let totalUnits = 0;

  for (let i = 0; i < input.items.length; i += 1) {
    const raw = input.items[i] as RawOrderItemInput;
    if (!raw || typeof raw !== 'object') {
      errors.push(`Ítem ${i + 1} inválido.`);
      continue;
    }

    const productId = typeof raw.productId === 'string' ? raw.productId.trim() : '';
    if (!VALID_ID_RE.test(productId)) {
      errors.push(`Ítem ${i + 1}: ID de producto inválido.`);
      continue;
    }

    const requestedSize =
      typeof raw.size === 'string' && raw.size.trim() ? raw.size.trim().slice(0, 24) : 'Único';

    if (typeof raw.qty !== 'number' || !Number.isInteger(raw.qty) || raw.qty < 1 || raw.qty > 100) {
      errors.push(`Ítem ${i + 1}: la cantidad debe ser un entero entre 1 y 100.`);
      continue;
    }

    const product = context.productsById.get(productId) ?? null;
    if (!product) {
      errors.push(`Uno de los productos del carrito ya no existe o no está disponible.`);
      continue;
    }

    const productLabel = (product.name || 'Producto').trim().slice(0, 120) || 'Producto';

    if (!product.active || product.unavailable === true) {
      errors.push(`El producto "${productLabel}" no está disponible en este momento.`);
      continue;
    }

    const variants = product.colorVariants ?? [];
    const sizes = product.sizes ?? [];
    let canonicalSize = requestedSize;
    let matchedVariantImage = '';

    if (variants.length > 0) {
      const matchedVariant = variants.find(
        (v) => v.color.trim().toLowerCase() === requestedSize.toLowerCase()
      );
      if (!matchedVariant) {
        errors.push(
          `La variante "${requestedSize}" de "${productLabel}" ya no está disponible.`
        );
        continue;
      }
      canonicalSize = matchedVariant.color.trim().slice(0, 24) || 'Único';
      matchedVariantImage = matchedVariant.images?.[0]?.secureUrl?.trim() ?? '';

      const vKey = `${productId}::${canonicalSize.toLowerCase()}`;
      const prevV = qtyByVariant.get(vKey);
      if (prevV) {
        prevV.qty += raw.qty;
      } else {
        qtyByVariant.set(vKey, {
          name: productLabel,
          color: canonicalSize,
          qty: raw.qty,
          stock: Math.max(0, Math.floor(matchedVariant.stock)),
        });
      }
    } else if (sizes.length > 0) {
      const matchedSize = sizes.find(
        (s) => s.label.trim().toLowerCase() === requestedSize.toLowerCase()
      );
      if (!matchedSize) {
        errors.push(
          `El talle "${requestedSize}" de "${productLabel}" no está disponible.`
        );
        continue;
      }
      canonicalSize = matchedSize.label.trim().slice(0, 24) || 'Único';

      const sKey = `${productId}::${canonicalSize.toLowerCase()}`;
      const prevS = qtyBySize.get(sKey);
      if (prevS) {
        prevS.qty += raw.qty;
      } else {
        qtyBySize.set(sKey, {
          name: productLabel,
          label: canonicalSize,
          qty: raw.qty,
          stock: Math.max(0, Math.floor(matchedSize.stock)),
        });
      }
    }

    const availableStock = getProductAvailableStock(product);
    const prevProd = qtyByProduct.get(productId);
    if (prevProd) {
      prevProd.qty += raw.qty;
    } else {
      qtyByProduct.set(productId, {
        name: productLabel,
        qty: raw.qty,
        availableStock,
      });
    }

    const discountPercent = Math.min(
      90,
      Math.max(0, Math.round(getEffectiveDiscountPercent(product, [...(context.promos ?? [])], nowMs)))
    );
    const basePrice = Math.min(100_000_000, Math.max(0, Math.round(product.price)));
    const unitPrice = computeEffectiveUnitPrice(basePrice, discountPercent);
    const lineTotal = computeOrderLineTotal(unitPrice, raw.qty);

    computedSubtotal += lineTotal;
    totalUnits += raw.qty;

    const rawImage = matchedVariantImage || product.images?.[0]?.secureUrl?.trim() || '';
    const imageUrl = rawImage.startsWith('https://') ? rawImage.slice(0, 1000) : '';
    const slug = (product.slug || productId).trim().slice(0, 120) || productId;

    sanitizedItems.push({
      productId,
      slug,
      name: productLabel,
      size: canonicalSize,
      qty: raw.qty,
      unitPrice,
      discountPercent,
      lineTotal,
      imageUrl,
    });

    couponEvalItems.push({
      price: unitPrice,
      qty: raw.qty,
      originalPrice: discountPercent > 0 ? basePrice : undefined,
      discountPercent: discountPercent > 0 ? discountPercent : undefined,
    });
  }

  // Enforce aggregated stock per variant, size, and total available product stock.
  for (const vEntry of qtyByVariant.values()) {
    if (vEntry.qty > vEntry.stock) {
      errors.push(
        vEntry.stock === 0
          ? `No queda stock de "${vEntry.name}" (${vEntry.color}).`
          : `Solo hay ${vEntry.stock} unidad(es) disponible(s) de "${vEntry.name}" (${vEntry.color}).`
      );
    }
  }

  for (const entry of qtyByProduct.values()) {
    if (entry.availableStock !== null && entry.qty > entry.availableStock) {
      errors.push(
        entry.availableStock === 0
          ? `No queda stock disponible de "${entry.name}".`
          : `Solo hay ${entry.availableStock} unidad(es) disponible(s) de "${entry.name}".`
      );
    }
  }

  for (const [sKey, sEntry] of qtyBySize.entries()) {
    const prodId = sKey.split('::')[0];
    const prodTracking = qtyByProduct.get(prodId);
    // When inventory manages product.availableStock, it is the authoritative stock source;
    // otherwise fall back to the product's per-size stock.
    if (prodTracking && prodTracking.availableStock === null && sEntry.qty > sEntry.stock) {
      errors.push(
        sEntry.stock === 0
          ? `No queda stock disponible de "${sEntry.name}" (${sEntry.label}).`
          : `Solo hay ${sEntry.stock} unidad(es) disponible(s) de "${sEntry.name}" (${sEntry.label}).`
      );
    }
  }

  // Recalculate coupon discount authoritatively.
  let couponCode = '';
  let discountAmount = 0;
  if (typeof input.couponCode === 'string' && input.couponCode.trim().length > 0) {
    const cleanCode = input.couponCode.trim().toUpperCase();
    if (!VALID_COUPON_RE.test(cleanCode)) {
      errors.push('Código de cupón con formato inválido.');
    } else if (!context.coupon) {
      errors.push('El cupón ingresado no existe o no está activo.');
    } else {
      const evalRes = evaluateCoupon(context.coupon, couponEvalItems, nowMs);
      if (!evalRes.valid) {
        errors.push(evalRes.reason ?? 'El cupón ingresado no aplica a tu pedido.');
      } else {
        couponCode = cleanCode;
        discountAmount = Math.min(computedSubtotal, Math.max(0, Math.round(evalRes.discountAmount)));
      }
    }
  }

  // Validate shipping method, delivery details, and compute authoritative shipping cost.
  const shippingResult = evaluateNewOrderShipping({
    input,
    totalUnits,
    options: {
      correoEnabled: context.correoEnabled,
      andreaniEnabled: context.andreaniEnabled,
      shippingRates: context.shippingRates,
      sellerPickup: context.sellerPickup,
      shippingZone: context.shippingZone,
      storeSettingsError: context.storeSettingsError,
      shippingZoneError: context.shippingZoneError,
      requireAuthoritativeSettings: true,
    },
    errors,
  });

  const totals = computeOrderTotals({
    lineTotals: sanitizedItems.map((it) => it.lineTotal),
    discountAmount,
    shippingCost: shippingResult.shippingCost,
    isQuote: shippingResult.isQuote,
  });
  const customerNotes =
    typeof input.customerNotes === 'string'
      ? input.customerNotes.trim().slice(0, 500)
      : '';

  if (errors.length > 0) {
    return { valid: false, errors };
  }

  return {
    valid: true,
    errors: [],
    sanitized: {
      items: sanitizedItems,
      subtotal: totals.subtotal,
      discountAmount: totals.discountAmount,
      couponCode,
      shippingCost: totals.shippingCost,
      shippingMethod: shippingResult.shippingMethod,
      isQuote: shippingResult.isQuote,
      ...(shippingResult.shipping ? { shipping: shippingResult.shipping } : {}),
      total: totals.total,
      customerNotes,
    },
  };
}

export async function validateOrderWithFirestore(params: {
  projectId: string;
  databaseId: string;
  input: RawOrderInput;
  idToken?: string;
}): Promise<OrderValidationResult> {
  const { projectId, databaseId, input, idToken } = params;

  if (!input || typeof input !== 'object') {
    return { valid: false, errors: ['Payload de pedido inválido.'] };
  }
  if (!Array.isArray(input.items) || input.items.length === 0) {
    return { valid: false, errors: ['El pedido debe incluir al menos un producto.'] };
  }
  if (input.items.length > 50) {
    return { valid: false, errors: ['El pedido excede el máximo de 50 ítems.'] };
  }

  const productIds = new Set<string>();
  for (let i = 0; i < input.items.length; i += 1) {
    const raw = input.items[i] as RawOrderItemInput;
    if (!raw || typeof raw !== 'object') {
      return { valid: false, errors: [`Ítem ${i + 1} inválido.`] };
    }
    const productId = typeof raw.productId === 'string' ? raw.productId.trim() : '';
    if (!VALID_ID_RE.test(productId)) {
      return { valid: false, errors: [`Ítem ${i + 1}: ID de producto inválido.`] };
    }
    productIds.add(productId);
  }

  const rawCoupon =
    typeof input.couponCode === 'string' ? input.couponCode.trim().toUpperCase() : '';
  if (rawCoupon && !VALID_COUPON_RE.test(rawCoupon)) {
    return { valid: false, errors: ['Código de cupón con formato inválido.'] };
  }

  const cleanProject = projectId.trim();
  const cleanDb = databaseId.trim() || '(default)';
  if (!cleanProject) {
    return { valid: false, errors: ['Configuración de base de datos no disponible.'] };
  }

  const baseUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(cleanProject)}/databases/${encodeURIComponent(cleanDb)}/documents`;
  const authHeaders: Record<string, string> = {
    Accept: 'application/json',
    ...(idToken ? { Authorization: `Bearer ${idToken}` } : {}),
  };

  const fetchDocWithTimeout = async (
    url: string
  ): Promise<{ ok: boolean; status: number; json: unknown }> => {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 4500);
    try {
      const res = await fetch(url, {
        method: 'GET',
        headers: authHeaders,
        signal: controller.signal,
      });
      if (!res.ok) {
        return { ok: false, status: res.status, json: null };
      }
      const json = await res.json();
      return { ok: true, status: res.status, json };
    } catch {
      return { ok: false, status: 0, json: null };
    } finally {
      clearTimeout(timeout);
    }
  };

  const fetchActivePromos = async (): Promise<AuthoritativePromoRecord[]> => {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 3500);
    try {
      const res = await fetch(`${baseUrl}:runQuery`, {
        method: 'POST',
        headers: {
          ...authHeaders,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          structuredQuery: {
            from: [{ collectionId: 'promos' }],
            where: {
              fieldFilter: {
                field: { fieldPath: 'active' },
                op: 'EQUAL',
                value: { booleanValue: true },
              },
            },
            limit: 100,
          },
        }),
        signal: controller.signal,
      });
      if (!res.ok) return [];
      const rows = (await res.json()) as Array<{ document?: unknown }>;
      if (!Array.isArray(rows)) return [];
      const promos: AuthoritativePromoRecord[] = [];
      for (const row of rows) {
        if (row && typeof row === 'object' && row.document) {
          const parsed = parsePromoFromFirestoreDoc(row.document);
          if (parsed) promos.push(parsed);
        }
      }
      return promos;
    } catch {
      return [];
    } finally {
      clearTimeout(timeout);
    }
  };

  const shippingMethod =
    typeof input.shippingMethod === 'string' ? input.shippingMethod.trim() : '';
  const rawZoneId =
    input.shipping && typeof input.shipping === 'object' && !Array.isArray(input.shipping)
      ? typeof (input.shipping as Record<string, unknown>).shippingZoneId === 'string'
        ? ((input.shipping as Record<string, unknown>).shippingZoneId as string).trim()
        : ''
      : '';

  const [storeSettingsResult, shippingZoneResult, promos, couponResult, productEntries] =
    await Promise.all([
      fetchStoreSettingsResultForOrder(cleanProject, cleanDb),
      shippingMethod === 'envioZona' && rawZoneId
        ? fetchShippingZoneForOrder(cleanProject, cleanDb, rawZoneId, idToken)
        : Promise.resolve(null),
      fetchActivePromos(),
      rawCoupon
        ? fetchDocWithTimeout(`${baseUrl}/coupons/${encodeURIComponent(rawCoupon)}`)
        : Promise.resolve(null),
      Promise.all(
        Array.from(productIds).map(async (pid) => {
          const res = await fetchDocWithTimeout(`${baseUrl}/products/${encodeURIComponent(pid)}`);
          return { pid, res };
        })
      ),
    ]);

  const productsById = new Map<string, AuthoritativeProductRecord | null>();
  for (const { pid, res } of productEntries) {
    if (res.ok && res.json) {
      productsById.set(pid, parseProductFromFirestoreDoc(res.json));
    } else if (res.status === 404 || res.status === 403) {
      // 404 = does not exist; 403 on public product GET = inactive product.
      productsById.set(pid, null);
    } else {
      return {
        valid: false,
        errors: ['No pudimos verificar los precios actualizados en el servidor. Intentá nuevamente.'],
      };
    }
  }

  let coupon: Coupon | null = null;
  if (rawCoupon && couponResult) {
    if (couponResult.ok && couponResult.json) {
      coupon = parseCouponFromFirestoreDoc(couponResult.json);
    } else if (couponResult.status !== 404 && couponResult.status !== 403) {
      return {
        valid: false,
        errors: ['No pudimos verificar el cupón en el servidor. Intentá nuevamente.'],
      };
    }
  }

  const storeSettings = storeSettingsResult.ok ? storeSettingsResult.settings : null;
  const shippingZone =
    shippingZoneResult && shippingZoneResult.ok ? shippingZoneResult.zone : null;

  return recalculateAndValidateOrder(input, {
    productsById,
    promos,
    coupon,
    shippingRates: storeSettings?.shippingRates ?? null,
    correoEnabled: storeSettings?.correoEnabled ?? false,
    andreaniEnabled: storeSettings?.andreaniEnabled ?? false,
    sellerPickup: storeSettings?.sellerPickup ?? null,
    storeSettingsError: !storeSettingsResult.ok,
    shippingZone,
    shippingZoneError: shippingZoneResult ? !shippingZoneResult.ok : false,
  });
}

export function sanitizeInventoryValues(input: {
  stock: number;
  reserved: number;
  lowStockThreshold: number;
}): { stock: number; reserved: number; lowStockThreshold: number; available: number } {
  const stock = Math.min(1_000_000, Math.max(0, Math.round(Number.isFinite(input.stock) ? input.stock : 0)));
  const reserved = Math.min(
    stock,
    Math.max(0, Math.round(Number.isFinite(input.reserved) ? input.reserved : 0))
  );
  const lowStockThreshold = Math.min(
    100_000,
    Math.max(0, Math.round(Number.isFinite(input.lowStockThreshold) ? input.lowStockThreshold : 0))
  );
  return {
    stock,
    reserved,
    lowStockThreshold,
    available: Math.max(0, stock - reserved),
  };
}

export type OrderInventoryState = 'none' | 'reserved' | 'delivered' | 'released';

export const ORDER_INVENTORY_STATE_VALUES: readonly OrderInventoryState[] = [
  'none',
  'reserved',
  'delivered',
  'released',
] as const;

export function normalizeInventoryState(value: unknown): OrderInventoryState {
  if (
    value === 'reserved' ||
    value === 'delivered' ||
    value === 'released' ||
    value === 'none'
  ) {
    return value;
  }
  return 'none';
}

export function getProductAvailableStock(product: {
  availableStock?: number | null;
}): number | null {
  const raw = product.availableStock;
  if (typeof raw !== 'number' || !Number.isFinite(raw)) {
    return null;
  }
  return Math.max(0, Math.floor(raw));
}

export interface AggregatedOrderItemQty {
  productId: string;
  name: string;
  qty: number;
}

export function aggregateOrderItemQuantities(
  items: { productId: string; name?: string; qty: number }[]
): AggregatedOrderItemQty[] {
  const map = new Map<string, AggregatedOrderItemQty>();
  for (const item of items) {
    const productId = typeof item.productId === 'string' ? item.productId.trim() : '';
    const qty = Number.isFinite(item.qty) ? Math.max(0, Math.round(item.qty)) : 0;
    if (!productId || qty <= 0) continue;
    const existing = map.get(productId);
    if (existing) {
      existing.qty += qty;
    } else {
      map.set(productId, {
        productId,
        name: typeof item.name === 'string' && item.name.trim() ? item.name.trim() : productId,
        qty,
      });
    }
  }
  return Array.from(map.values());
}

export type InventoryTransitionResult =
  | {
      ok: true;
      nextStock: number;
      nextReserved: number;
      nextAvailable: number;
      nextState: OrderInventoryState;
      changed: boolean;
    }
  | {
      ok: false;
      error: string;
    };

export function computeInventoryTransition(params: {
  currentState: OrderInventoryState;
  nextStatus: OrderStatus;
  currentStock: number;
  currentReserved: number;
  qty: number;
  productName?: string;
}): InventoryTransitionResult {
  const { currentState, nextStatus, productName } = params;
  const label = productName?.trim() || 'el producto';
  const safeStock = Math.max(0, Math.round(Number.isFinite(params.currentStock) ? params.currentStock : 0));
  const safeReserved = Math.min(
    safeStock,
    Math.max(0, Math.round(Number.isFinite(params.currentReserved) ? params.currentReserved : 0))
  );
  const safeQty = Math.max(0, Math.round(Number.isFinite(params.qty) ? params.qty : 0));
  const available = Math.max(0, safeStock - safeReserved);

  if (safeQty === 0) {
    return {
      ok: true,
      nextStock: safeStock,
      nextReserved: safeReserved,
      nextAvailable: available,
      nextState: currentState,
      changed: false,
    };
  }

  if (nextStatus === 'confirmed' || nextStatus === 'preparing' || nextStatus === 'shipped') {
    if (currentState !== 'none') {
      return {
        ok: true,
        nextStock: safeStock,
        nextReserved: safeReserved,
        nextAvailable: available,
        nextState: currentState,
        changed: false,
      };
    }

    if (available < safeQty) {
      return {
        ok: false,
        error: `Stock disponible insuficiente para "${label}". Disponible: ${available}, solicitado: ${safeQty}.`,
      };
    }

    const nextReserved = Math.min(safeStock, safeReserved + safeQty);
    return {
      ok: true,
      nextStock: safeStock,
      nextReserved,
      nextAvailable: Math.max(0, safeStock - nextReserved),
      nextState: 'reserved',
      changed: true,
    };
  }

  if (nextStatus === 'delivered') {
    if (currentState === 'delivered' || currentState === 'released') {
      return {
        ok: true,
        nextStock: safeStock,
        nextReserved: safeReserved,
        nextAvailable: available,
        nextState: currentState,
        changed: false,
      };
    }

    if (currentState === 'reserved') {
      const nextStock = Math.max(0, safeStock - safeQty);
      const nextReserved = Math.min(nextStock, Math.max(0, safeReserved - safeQty));
      return {
        ok: true,
        nextStock,
        nextReserved,
        nextAvailable: Math.max(0, nextStock - nextReserved),
        nextState: 'delivered',
        changed: true,
      };
    }

    // Delivering directly from 'none' without prior reservation
    if (available < safeQty) {
      return {
        ok: false,
        error: `Stock disponible insuficiente para entregar "${label}". Disponible: ${available}, solicitado: ${safeQty}.`,
      };
    }
    const nextStock = Math.max(0, safeStock - safeQty);
    const nextReserved = Math.min(nextStock, safeReserved);
    return {
      ok: true,
      nextStock,
      nextReserved,
      nextAvailable: Math.max(0, nextStock - nextReserved),
      nextState: 'delivered',
      changed: true,
    };
  }

  if (nextStatus === 'cancelled') {
    if (currentState !== 'reserved') {
      return {
        ok: true,
        nextStock: safeStock,
        nextReserved: safeReserved,
        nextAvailable: available,
        nextState: currentState,
        changed: false,
      };
    }

    const nextReserved = Math.max(0, safeReserved - safeQty);
    return {
      ok: true,
      nextStock: safeStock,
      nextReserved,
      nextAvailable: Math.max(0, safeStock - nextReserved),
      nextState: 'released',
      changed: true,
    };
  }

  return {
    ok: true,
    nextStock: safeStock,
    nextReserved: safeReserved,
    nextAvailable: available,
    nextState: currentState,
    changed: false,
  };
}

