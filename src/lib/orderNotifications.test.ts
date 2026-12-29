import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  buildOrderNotifications,
  buildReadNotificationsStorageKey,
  countUnreadOrderNotifications,
  detectOrderStatusChanges,
  getOrderNotificationKey,
  parseReadNotificationKeys,
  sanitizeOrderStatusMessage,
  serializeReadNotificationKeys,
  validateAdminStatusMessage,
} from './orderNotifications';
import type { Order, OrderStatus } from '../types/store';

function makeOrder(
  id: string,
  status: OrderStatus,
  updatedMs: number,
  statusMessage = ''
): Order {
  const mkTs = (ms: number) =>
    ({
      toMillis: () => ms,
    }) as Order['updatedAt'];

  return {
    id,
    userId: 'user-1',
    customerEmail: 'cliente@example.com',
    customerName: 'Ana Pérez',
    customerPhone: '3764000000',
    status,
    inventoryState: 'none',
    items: [
      {
        productId: 'p1',
        slug: 'p1',
        name: 'Termo 1L',
        size: 'Rojo',
        qty: 2,
        unitPrice: 15000,
        discountPercent: 0,
        lineTotal: 30000,
        imageUrl: '',
      },
    ],
    subtotal: 30000,
    discountAmount: 0,
    couponCode: '',
    shippingMethod: 'envioZona',
    shippingCost: 0,
    isQuote: false,
    shipping: { province: 'Misiones', city: 'Posadas', shippingZoneName: 'Posadas' },
    total: 30000,
    currency: 'ARS',
    customerNotes: '',
    adminNotes: '',
    statusMessage,
    createdAt: mkTs(1000),
    updatedAt: mkTs(updatedMs),
  };
}

describe('orderNotifications pure helpers', () => {
  it('validates admin confirm (optional) and cancel (mandatory <= 300 chars) messages', () => {
    const okConfirmEmpty = validateAdminStatusMessage('confirmed', '   ');
    assert.equal(okConfirmEmpty.valid, true);
    assert.equal(okConfirmEmpty.sanitized, '');

    const okConfirmText = validateAdminStatusMessage('confirmed', '  Preparamos tu envío mañana. ');
    assert.equal(okConfirmText.valid, true);
    assert.equal(okConfirmText.sanitized, 'Preparamos tu envío mañana.');

    const failCancelEmpty = validateAdminStatusMessage('cancelled', '   ');
    assert.equal(failCancelEmpty.valid, false);
    assert.ok(failCancelEmpty.error);

    const failTooLong = validateAdminStatusMessage('cancelled', 'x'.repeat(301));
    assert.equal(failTooLong.valid, false);

    const okCancel = validateAdminStatusMessage('cancelled', 'Sin stock en depósito');
    assert.equal(okCancel.valid, true);
    assert.equal(okCancel.sanitized, 'Sin stock en depósito');

    assert.equal(sanitizeOrderStatusMessage('  hola  ' + 'a'.repeat(310)).length, 300);
  });

  it('builds notifications for confirmed, preparing, shipped, delivered, cancelled sorted by updatedAt desc', () => {
    const orders: Order[] = [
      makeOrder('ord-pending', 'pending', 5000),
      makeOrder('ord-confirmed', 'confirmed', 2000, 'Lo despachamos hoy'),
      makeOrder('ord-shipped', 'shipped', 4000),
      makeOrder('ord-delivered', 'delivered', 6000),
      makeOrder('ord-cancelled', 'cancelled', 3000, 'Sin stock'),
    ];

    const readKeys = new Set<string>([getOrderNotificationKey(orders[2])]);
    const list = buildOrderNotifications(orders, readKeys);

    assert.deepEqual(
      list.map((n) => n.order.id),
      ['ord-delivered', 'ord-shipped', 'ord-cancelled', 'ord-confirmed']
    );
    assert.equal(countUnreadOrderNotifications(list), 3);
    assert.equal(list.find((n) => n.order.id === 'ord-shipped')?.read, true);
  });

  it('detects live status changes without emitting for unchanged or pending orders', () => {
    const prev = new Map<string, OrderStatus>([
      ['ord-1', 'pending'],
      ['ord-2', 'confirmed'],
      ['ord-3', 'shipped'],
    ]);
    const next = [
      makeOrder('ord-1', 'confirmed', 10000, '¡Pedido confirmado!'),
      makeOrder('ord-2', 'confirmed', 9000),
      makeOrder('ord-3', 'delivered', 12000),
      makeOrder('ord-4', 'pending', 13000),
    ];

    const events = detectOrderStatusChanges(prev, next);
    assert.deepEqual(
      events.map((e) => ({ orderId: e.orderId, status: e.status, msg: e.statusMessage })),
      [
        { orderId: 'ord-1', status: 'confirmed', msg: '¡Pedido confirmado!' },
        { orderId: 'ord-3', status: 'delivered', msg: '' },
      ]
    );
  });

  it('persists and parses read keys per user in storage-safe format', () => {
    const keyName = buildReadNotificationsStorageKey('uid-abc');
    assert.equal(keyName, 'julu_read_order_notifs_v1_uid-abc');

    const original = new Set(['o1:confirmed', 'o2:shipped']);
    const serialized = serializeReadNotificationKeys(original);
    const parsed = parseReadNotificationKeys(serialized);
    assert.deepEqual(Array.from(parsed), ['o1:confirmed', 'o2:shipped']);

    assert.equal(parseReadNotificationKeys('invalid-json').size, 0);
    assert.equal(parseReadNotificationKeys(null).size, 0);
  });
});
