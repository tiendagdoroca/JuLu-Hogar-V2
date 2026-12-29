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
  isQuote?: unknown;
  total?: unknown;
  customerNotes?: unknown;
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
  'coordinar',
]);

function isFiniteNonNeg(n: unknown, max: number): n is number {
  return typeof n === 'number' && Number.isFinite(n) && n >= 0 && n <= max;
}

export interface CarrierValidationOptions {
  correoEnabled?: boolean;
  andreaniEnabled?: boolean;
}

export function parseCarrierAvailabilityFromFirestoreDoc(
  docJson: unknown
): { correoEnabled: boolean; andreaniEnabled: boolean } {
  const defaults = { correoEnabled: true, andreaniEnabled: true };
  if (!docJson || typeof docJson !== 'object') return defaults;
  const fields = (docJson as { fields?: Record<string, { booleanValue?: unknown }> }).fields;
  if (!fields || typeof fields !== 'object') return defaults;
  const correoVal = fields.correoEnabled?.booleanValue;
  const andreaniVal = fields.andreaniEnabled?.booleanValue;
  return {
    correoEnabled: correoVal !== false,
    andreaniEnabled: andreaniVal !== false,
  };
}

export async function fetchStoreCarrierAvailability(
  projectId: string,
  databaseId: string
): Promise<{ correoEnabled: boolean; andreaniEnabled: boolean }> {
  const defaults = { correoEnabled: true, andreaniEnabled: true };
  const cleanProject = projectId.trim();
  const cleanDb = databaseId.trim() || '(default)';
  if (!cleanProject) return defaults;

  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(cleanProject)}/databases/${encodeURIComponent(cleanDb)}/documents/settings/store`;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 2500);
  try {
    const res = await fetch(url, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal: controller.signal,
    });
    if (!res.ok) return defaults;
    const json = await res.json();
    return parseCarrierAvailabilityFromFirestoreDoc(json);
  } catch {
    return defaults;
  } finally {
    clearTimeout(timeout);
  }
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
  let computedSubtotal = 0;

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
    const lineTotal = unitPrice * raw.qty;
    computedSubtotal += lineTotal;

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

  const shippingMethod =
    typeof input.shippingMethod === 'string' ? input.shippingMethod.trim() : '';
  if (!VALID_SHIPPING_METHODS.has(shippingMethod)) {
    errors.push('Método de envío inválido.');
  } else if (
    (shippingMethod === 'correoDomicilio' || shippingMethod === 'correoSucursal') &&
    options?.correoEnabled === false
  ) {
    errors.push('El envío por Correo Argentino está desactivado en este momento.');
  } else if (
    (shippingMethod === 'andreaniDomicilio' || shippingMethod === 'andreaniSucursal') &&
    options?.andreaniEnabled === false
  ) {
    errors.push('El envío por Andreani está desactivado en este momento.');
  }

  const isQuote = input.isQuote === true;
  const shippingCost = isQuote
    ? 0
    : isFiniteNonNeg(input.shippingCost, 10_000_000)
      ? Math.round(input.shippingCost)
      : -1;

  if (shippingCost < 0) {
    errors.push('Costo de envío inválido.');
  }

  const safeDiscount = Math.max(0, discountAmount);
  const safeShipping = Math.max(0, shippingCost);
  const computedTotal = Math.max(0, computedSubtotal - safeDiscount + safeShipping);

  if (input.subtotal !== undefined && input.subtotal !== null) {
    if (!isFiniteNonNeg(input.subtotal, 100_000_000) || Math.round(input.subtotal) !== computedSubtotal) {
      errors.push('El subtotal no coincide con la suma de los ítems.');
    }
  }

  if (input.total !== undefined && input.total !== null) {
    if (!isFiniteNonNeg(input.total, 110_000_000) || Math.round(input.total) !== computedTotal) {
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
      subtotal: computedSubtotal,
      discountAmount: safeDiscount,
      couponCode,
      shippingCost: safeShipping,
      shippingMethod,
      isQuote,
      total: computedTotal,
      customerNotes,
    },
  };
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

