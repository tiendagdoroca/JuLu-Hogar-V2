import { FIELD_LIMITS } from './format';
import { ORDER_STATUS_LABELS, type Order, type OrderStatus } from '../types/store';

export const NOTIFICATION_ORDER_STATUSES: ReadonlySet<OrderStatus> = new Set([
  'confirmed',
  'preparing',
  'shipped',
  'delivered',
  'cancelled',
]);

export function sanitizeOrderStatusMessage(value: string): string {
  return value.trim().slice(0, FIELD_LIMITS.orderStatusMessage);
}

export function validateAdminStatusMessage(
  nextStatus: OrderStatus,
  rawMessage: string
): { valid: boolean; sanitized: string; error?: string } {
  const trimmed = rawMessage.trim();
  if (trimmed.length > FIELD_LIMITS.orderStatusMessage) {
    return {
      valid: false,
      sanitized: trimmed.slice(0, FIELD_LIMITS.orderStatusMessage),
      error: `El mensaje no puede superar ${FIELD_LIMITS.orderStatusMessage} caracteres.`,
    };
  }
  if (nextStatus === 'cancelled' && trimmed.length === 0) {
    return {
      valid: false,
      sanitized: '',
      error: 'Ingresá el motivo de cancelación para el cliente.',
    };
  }
  return {
    valid: true,
    sanitized: trimmed,
  };
}

export function getOrderNotificationKey(order: Pick<Order, 'id' | 'status'>): string {
  return `${order.id}:${order.status}`;
}

export function getOrderTimestampMs(order: Pick<Order, 'updatedAt' | 'createdAt'>): number {
  const updatedMs = order.updatedAt?.toMillis?.();
  if (typeof updatedMs === 'number' && Number.isFinite(updatedMs) && updatedMs > 0) {
    return updatedMs;
  }
  const createdMs = order.createdAt?.toMillis?.();
  if (typeof createdMs === 'number' && Number.isFinite(createdMs) && createdMs > 0) {
    return createdMs;
  }
  return 0;
}

export interface OrderNotificationItem {
  key: string;
  order: Order;
  timestampMs: number;
  read: boolean;
}

export function buildOrderNotifications(
  orders: ReadonlyArray<Order>,
  readKeys: ReadonlySet<string>
): OrderNotificationItem[] {
  return orders
    .filter((order) => NOTIFICATION_ORDER_STATUSES.has(order.status))
    .map((order) => {
      const key = getOrderNotificationKey(order);
      return {
        key,
        order,
        timestampMs: getOrderTimestampMs(order),
        read: readKeys.has(key),
      };
    })
    .sort((a, b) => b.timestampMs - a.timestampMs);
}

export function countUnreadOrderNotifications(
  notifications: ReadonlyArray<Pick<OrderNotificationItem, 'read'>>
): number {
  let count = 0;
  for (const item of notifications) {
    if (!item.read) count += 1;
  }
  return count;
}

export interface OrderStatusToastEvent {
  id: string;
  orderId: string;
  orderNumber: string;
  status: OrderStatus;
  statusLabel: string;
  statusMessage: string;
}

export function detectOrderStatusChanges(
  previousStatuses: ReadonlyMap<string, OrderStatus>,
  nextOrders: ReadonlyArray<Order>
): OrderStatusToastEvent[] {
  const events: OrderStatusToastEvent[] = [];
  for (const order of nextOrders) {
    if (!NOTIFICATION_ORDER_STATUSES.has(order.status)) continue;
    const prev = previousStatuses.get(order.id);
    if (prev !== undefined && prev !== order.status) {
      const cleanNumber = order.id.slice(0, 8).toUpperCase();
      events.push({
        id: `${order.id}:${order.status}`,
        orderId: order.id,
        orderNumber: cleanNumber,
        status: order.status,
        statusLabel: ORDER_STATUS_LABELS[order.status],
        statusMessage: (order.statusMessage ?? '').trim(),
      });
    }
  }
  return events;
}

export function buildReadNotificationsStorageKey(userId: string): string {
  return `julu_read_order_notifs_v1_${userId}`;
}

export function parseReadNotificationKeys(raw: string | null): Set<string> {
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

export function serializeReadNotificationKeys(keys: ReadonlySet<string>): string {
  return JSON.stringify(Array.from(keys).slice(-500));
}
