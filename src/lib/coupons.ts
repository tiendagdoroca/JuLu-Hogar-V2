import type { Coupon } from '../types/store.ts';
import { FIELD_LIMITS, formatARS } from './format.ts';

export const COUPON_CODE_REGEX = /^[A-Z0-9]{3,20}$/;

export interface CouponCartItem {
  price: number;
  qty: number;
  originalPrice?: number;
  discountPercent?: number;
  unavailable?: boolean;
}

export interface CouponEvaluation {
  valid: boolean;
  discountAmount: number;
  eligibleSubtotal: number;
  subtotal: number;
  reason: string | null;
}

export type CouponStatusKey = 'vigente' | 'programado' | 'vencido' | 'inactivo';

export function normalizeCouponCode(raw: string): string {
  return raw
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, FIELD_LIMITS.couponCodeMax);
}

export function isValidCouponCode(code: string): boolean {
  return COUPON_CODE_REGEX.test(code);
}

export function formatCouponDiscountLabel(coupon: Pick<Coupon, 'type' | 'value'>): string {
  if (coupon.type === 'percent') {
    return `-${Math.round(coupon.value)}%`;
  }
  return `-${formatARS(coupon.value)}`;
}

export function getCouponStatus(coupon: Coupon, nowMs = Date.now()): CouponStatusKey {
  if (!coupon.active) return 'inactivo';
  const startMs = coupon.startsAt?.toMillis?.() ?? null;
  const endMs = coupon.endsAt?.toMillis?.() ?? null;
  if (startMs === null || endMs === null) return 'inactivo';
  if (nowMs < startMs) return 'programado';
  if (nowMs > endMs) return 'vencido';
  return 'vigente';
}

export function isItemDiscounted(item: CouponCartItem): boolean {
  if (item.discountPercent && item.discountPercent > 0) return true;
  if (item.originalPrice && item.originalPrice > item.price) return true;
  return false;
}

/**
 * Pure coupon calculation over the cart subtotal (already discounted by promos/product offers).
 * Never applies to shipping, respects maxDiscount, never exceeds subtotal, and rounds to whole ARS pesos.
 */
export function evaluateCoupon(
  coupon: Coupon | null | undefined,
  items: CouponCartItem[],
  nowMs = Date.now()
): CouponEvaluation {
  const availableItems = items.filter((item) => item.unavailable !== true);
  const subtotal = availableItems.reduce((acc, item) => acc + item.price * item.qty, 0);

  if (!coupon) {
    return {
      valid: false,
      discountAmount: 0,
      eligibleSubtotal: 0,
      subtotal,
      reason: null,
    };
  }

  const eligibleSubtotal = coupon.excludeDiscounted
    ? availableItems.reduce(
        (acc, item) => (isItemDiscounted(item) ? acc : acc + item.price * item.qty),
        0
      )
    : subtotal;

  if (!coupon.active) {
    return {
      valid: false,
      discountAmount: 0,
      eligibleSubtotal,
      subtotal,
      reason: 'Cupón inactivo',
    };
  }

  const startMs = coupon.startsAt?.toMillis?.() ?? null;
  const endMs = coupon.endsAt?.toMillis?.() ?? null;
  if (startMs === null || endMs === null) {
    return {
      valid: false,
      discountAmount: 0,
      eligibleSubtotal,
      subtotal,
      reason: 'Cupón inválido',
    };
  }
  if (nowMs < startMs) {
    return {
      valid: false,
      discountAmount: 0,
      eligibleSubtotal,
      subtotal,
      reason: 'Este cupón todavía no está vigente',
    };
  }
  if (nowMs > endMs) {
    return {
      valid: false,
      discountAmount: 0,
      eligibleSubtotal,
      subtotal,
      reason: 'Cupón vencido',
    };
  }

  if (subtotal <= 0) {
    return {
      valid: false,
      discountAmount: 0,
      eligibleSubtotal,
      subtotal,
      reason: 'Agregá productos al carrito para usar este cupón',
    };
  }

  if (coupon.excludeDiscounted && eligibleSubtotal <= 0) {
    return {
      valid: false,
      discountAmount: 0,
      eligibleSubtotal,
      subtotal,
      reason: 'Este cupón solo aplica a productos sin descuento',
    };
  }

  if (coupon.minSubtotal > 0 && eligibleSubtotal < coupon.minSubtotal) {
    const missing = Math.ceil(coupon.minSubtotal - eligibleSubtotal);
    return {
      valid: false,
      discountAmount: 0,
      eligibleSubtotal,
      subtotal,
      reason: `Te faltan ${formatARS(missing)} para usar este cupón`,
    };
  }

  let rawDiscount = 0;
  if (coupon.type === 'percent') {
    rawDiscount = eligibleSubtotal * (coupon.value / 100);
  } else {
    rawDiscount = coupon.value;
  }

  if (coupon.maxDiscount > 0) {
    rawDiscount = Math.min(rawDiscount, coupon.maxDiscount);
  }

  rawDiscount = Math.min(rawDiscount, eligibleSubtotal, subtotal);
  const discountAmount = Math.max(0, Math.round(rawDiscount));

  if (discountAmount <= 0) {
    return {
      valid: false,
      discountAmount: 0,
      eligibleSubtotal,
      subtotal,
      reason: 'Este cupón no aplica a tu carrito',
    };
  }

  return {
    valid: true,
    discountAmount,
    eligibleSubtotal,
    subtotal,
    reason: null,
  };
}
