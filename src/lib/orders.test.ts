import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  buildHiddenOrderHistoryStorageKey,
  buildSavedOrderWhatsappUrl,
  countOrdersByStatus,
  getOrderWhatsappActionLabel,
  isClearableHistoryOrder,
  parseHiddenOrderIds,
  serializeHiddenOrderIds,
} from './orders';
import type { Order, OrderStatus } from '../types/store';

function makeOrder(status: OrderStatus, id = 'ord12345abc'): Order {
  return {
    id,
    userId: 'u1',
    customerEmail: 'cliente@test.com',
    customerName: 'Sofía Ruiz',
    customerPhone: '3764556677',
    status,
    inventoryState: 'none',
    items: [
      {
        productId: 'p1',
        slug: 'termo-rojo',
        name: 'Termo 1L',
        size: 'Rojo',
        qty: 2,
        unitPrice: 20000,
        discountPercent: 10,
        lineTotal: 40000,
        imageUrl: '',
      },
    ],
    subtotal: 40000,
    discountAmount: 4000,
    couponCode: 'PROMO10',
    shippingMethod: 'correoDomicilio',
    shippingCost: 5000,
    isQuote: false,
    shipping: {
      postalCode: '3300',
      fullName: 'Sofía Ruiz',
      dni: '33111222',
      phone: '3764556677',
      province: 'Misiones',
      city: 'Posadas',
      address: 'Av. Uruguay 450',
      branch: '',
    },
    total: 41000,
    currency: 'ARS',
    customerNotes: '',
    adminNotes: '',
    createdAt: null,
    updatedAt: null,
  };
}

describe('orders helpers (WhatsApp & history cleanup)', () => {
  it('maps WhatsApp CTA labels by status and hides on delivered/cancelled', () => {
    assert.equal(getOrderWhatsappActionLabel('pending'), 'Enviar por WhatsApp');
    assert.equal(getOrderWhatsappActionLabel('confirmed'), 'Consultar por WhatsApp');
    assert.equal(getOrderWhatsappActionLabel('preparing'), 'Consultar por WhatsApp');
    assert.equal(getOrderWhatsappActionLabel('shipped'), 'Consultar por WhatsApp');
    assert.equal(getOrderWhatsappActionLabel('delivered'), null);
    assert.equal(getOrderWhatsappActionLabel('cancelled'), null);
  });

  it('builds complete WhatsApp URL from saved order fields and omits terminal states', () => {
    const pendingUrl = buildSavedOrderWhatsappUrl(makeOrder('pending'), '+54 9 3764 112233');
    assert.ok(pendingUrl && pendingUrl.startsWith('https://wa.me/5493764112233?text='));
    const decodedPending = decodeURIComponent(pendingUrl.split('?text=')[1]);
    assert.match(decodedPending, /confirmar mi pedido #ORD12345/i);
    assert.match(decodedPending, /Termo 1L \[Color: Rojo\] x2/);
    assert.match(decodedPending, /Cupón: PROMO10/);
    assert.match(decodedPending, /Correo Argentino a domicilio/);
    assert.match(decodedPending, /Av\. Uruguay 450/);
    assert.match(decodedPending, /Total: \$\s*41\.000/);

    const shippedUrl = buildSavedOrderWhatsappUrl(makeOrder('shipped'), '+54 9 3764 112233');
    assert.ok(shippedUrl);
    const decodedShipped = decodeURIComponent(shippedUrl.split('?text=')[1]);
    assert.match(decodedShipped, /consultar por mi pedido #ORD12345/i);

    assert.equal(buildSavedOrderWhatsappUrl(makeOrder('delivered'), '+54 9 3764 112233'), null);
    assert.equal(buildSavedOrderWhatsappUrl(makeOrder('cancelled'), '+54 9 3764 112233'), null);
    assert.equal(buildSavedOrderWhatsappUrl(makeOrder('pending'), '123'), null);
  });

  it('identifies only delivered and cancelled orders as clearable history', () => {
    const statuses: OrderStatus[] = ['pending', 'confirmed', 'preparing', 'shipped', 'delivered', 'cancelled'];
    assert.deepEqual(
      statuses.filter((s) => isClearableHistoryOrder({ status: s })),
      ['delivered', 'cancelled']
    );

    const key = buildHiddenOrderHistoryStorageKey('uid-1');
    assert.equal(key, 'julu_hidden_order_history_v1_uid-1');
    const serialized = serializeHiddenOrderIds(new Set(['o1', 'o2']));
    assert.deepEqual(Array.from(parseHiddenOrderIds(serialized)), ['o1', 'o2']);
    assert.equal(parseHiddenOrderIds('bad').size, 0);
  });

  it('counts orders by status accurately', () => {
    const counts = countOrdersByStatus([makeOrder('pending', '1'), makeOrder('shipped', '2')]);
    assert.equal(counts.all, 2);
    assert.equal(counts.pending, 1);
    assert.equal(counts.shipped, 1);
  });
});
