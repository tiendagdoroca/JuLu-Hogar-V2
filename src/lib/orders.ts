import { buildOrderWhatsappMessage, buildWhatsappUrl } from './format';
import type { Order, OrderStatus } from '../types/store';

export type OrderFilterValue = 'all' | OrderStatus;

export type OrderStatusCounts = Record<OrderFilterValue, number>;

export function countOrdersByStatus(
  orders: ReadonlyArray<{ status: OrderStatus }>
): OrderStatusCounts {
  const counts: OrderStatusCounts = {
    all: orders.length,
    pending: 0,
    confirmed: 0,
    preparing: 0,
    shipped: 0,
    delivered: 0,
    cancelled: 0,
  };
  for (const order of orders) {
    counts[order.status] = (counts[order.status] ?? 0) + 1;
  }
  return counts;
}

export function getPendingOrdersCount(
  orders: ReadonlyArray<{ status: OrderStatus }>
): number {
  return countOrdersByStatus(orders).pending;
}

export function getOrderWhatsappActionLabel(status: OrderStatus): string | null {
  if (status === 'pending') return 'Enviar por WhatsApp';
  if (status === 'confirmed' || status === 'preparing' || status === 'shipped') {
    return 'Consultar por WhatsApp';
  }
  return null;
}

export function buildSavedOrderWhatsappUrl(
  order: Order,
  whatsappNumber: string
): string | null {
  if (!getOrderWhatsappActionLabel(order.status)) return null;

  const message = buildOrderWhatsappMessage({
    orderId: order.id,
    intent: order.status === 'pending' ? 'confirm' : 'inquiry',
    items: order.items.map((item) => ({
      name: item.name,
      size: item.size,
      qty: item.qty,
      price: item.unitPrice,
      discountPercent: item.discountPercent,
    })),
    subtotal: order.subtotal,
    coupon:
      order.couponCode && order.discountAmount > 0
        ? {
            code: order.couponCode,
            discountAmount: order.discountAmount,
          }
        : null,
    shipping: {
      method: order.shippingMethod,
      cost: order.shippingCost,
      isQuote: order.isQuote,
      postalCode: order.shipping.postalCode ?? '',
      fullName: order.shipping.fullName || order.customerName || 'Cliente',
      dni: order.shipping.dni ?? '',
      phone: order.shipping.phone || order.customerPhone || '',
      province: order.shipping.province ?? '',
      city: order.shipping.city ?? '',
      address: order.shipping.address ?? '',
      branch: order.shipping.branch ?? '',
      firstName: order.shipping.firstName ?? '',
      lastName: order.shipping.lastName ?? '',
      street: order.shipping.street ?? '',
      streetNumber: order.shipping.streetNumber ?? '',
      floorApt: order.shipping.floorApt ?? '',
      neighborhood: order.shipping.neighborhood ?? '',
      references: order.shipping.references ?? '',
      shippingZoneId: order.shipping.shippingZoneId ?? '',
      shippingZoneName: order.shipping.shippingZoneName ?? '',
      mapsUrl: order.shipping.mapsUrl ?? '',
      pickupAddress: order.shipping.pickupAddress ?? '',
    },
  });

  return buildWhatsappUrl(whatsappNumber, message);
}

export function isClearableHistoryOrder(order: Pick<Order, 'status'>): boolean {
  return order.status === 'delivered' || order.status === 'cancelled';
}

export function buildHiddenOrderHistoryStorageKey(userId: string): string {
  return `julu_hidden_order_history_v1_${userId}`;
}

export function parseHiddenOrderIds(raw: string | null): Set<string> {
  if (!raw) return new Set();
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return new Set();
    return new Set(
      parsed.filter((entry): entry is string => typeof entry === 'string' && entry.length > 0).slice(0, 500)
    );
  } catch {
    return new Set();
  }
}

export function serializeHiddenOrderIds(ids: ReadonlySet<string>): string {
  return JSON.stringify(Array.from(ids).slice(-500));
}
