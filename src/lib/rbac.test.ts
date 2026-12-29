import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  aggregateOrderItemQuantities,
  canModifyUserRole,
  canTransitionOrderStatus,
  computeInventoryTransition,
  evaluateUserRole,
  getProductAvailableStock,
  isSoleAdmin,
  parseCarrierAvailabilityFromFirestoreDoc,
  sanitizeInventoryValues,
  SOLE_ADMIN_EMAIL,
  validateOrderPayload,
} from './rbac.ts';
import { buildOrderWhatsappMessage } from './format.ts';
import {
  cloneDefaultShippingRates,
  doesShippingRequireReacceptOnQtyChange,
  hasShippingQtyChangedForMethod,
  isShippingMethodEnabled,
  resolveCarrierRates,
  resolveDefaultShippingMethod,
} from './shippingRates.ts';

describe('RBAC sole administrator policy', () => {
  it('grants admin only to verified sole admin email', () => {
    const result = evaluateUserRole({
      uid: 'admin-1',
      email: SOLE_ADMIN_EMAIL,
      emailVerified: true,
    });
    assert.equal(result.role, 'admin');
    assert.equal(result.isAdmin, true);
    assert.equal(result.reason, 'sole_admin_verified');
    assert.equal(result.customClaimMatches, false);
  });

  it('normalizes email case/whitespace for sole admin', () => {
    assert.equal(
      isSoleAdmin({
        uid: 'admin-1',
        email: `  ${SOLE_ADMIN_EMAIL.toUpperCase()} `,
        emailVerified: true,
        roleClaim: 'admin',
      }),
      true
    );
    const evaluated = evaluateUserRole({
      uid: 'admin-1',
      email: SOLE_ADMIN_EMAIL,
      emailVerified: true,
      roleClaim: 'admin',
    });
    assert.equal(evaluated.customClaimMatches, true);
  });

  it('denies admin if email is unverified', () => {
    const result = evaluateUserRole({
      uid: 'admin-spoof',
      email: SOLE_ADMIN_EMAIL,
      emailVerified: false,
      roleClaim: 'admin',
    });
    assert.equal(result.role, 'customer');
    assert.equal(result.isAdmin, false);
    assert.equal(result.reason, 'unverified_email');
  });

  it('denies admin to non-admin email even with spoofed admin claim', () => {
    const result = evaluateUserRole({
      uid: 'cust-1',
      email: 'brdropshippingmisiones@gmail.com',
      emailVerified: true,
      roleClaim: 'admin',
    });
    assert.equal(result.role, 'customer');
    assert.equal(result.isAdmin, false);
    assert.equal(result.reason, 'non_admin_email');
  });

  it('revokes admin when sole admin has explicit non-admin custom claim', () => {
    const result = evaluateUserRole({
      uid: 'admin-1',
      email: SOLE_ADMIN_EMAIL,
      emailVerified: true,
      roleClaim: 'customer',
    });
    assert.equal(result.role, 'customer');
    assert.equal(result.isAdmin, false);
    assert.equal(result.reason, 'admin_claim_revoked');
  });

  it('denies unauthenticated users and treats them as non-admin customers', () => {
    const result = evaluateUserRole(null);
    assert.equal(result.isAdmin, false);
    assert.equal(result.reason, 'unauthenticated');
  });

  it('prevents client-side role self-escalation', () => {
    assert.equal(
      canModifyUserRole(
        { uid: 'cust-1', email: 'cliente@test.com', emailVerified: true },
        'cust-1',
        'admin'
      ),
      false
    );
  });
});

describe('Order status transition policy', () => {
  it('allows customer to cancel only pending orders', () => {
    assert.equal(canTransitionOrderStatus('pending', 'cancelled', 'customer'), true);
    assert.equal(canTransitionOrderStatus('confirmed', 'cancelled', 'customer'), false);
    assert.equal(canTransitionOrderStatus('pending', 'confirmed', 'customer'), false);
    assert.equal(canTransitionOrderStatus('pending', 'delivered', 'customer'), false);
  });

  it('allows admin forward transitions and cancellation until terminal state', () => {
    assert.equal(canTransitionOrderStatus('pending', 'confirmed', 'admin'), true);
    assert.equal(canTransitionOrderStatus('confirmed', 'shipped', 'admin'), true);
    assert.equal(canTransitionOrderStatus('shipped', 'delivered', 'admin'), true);
    assert.equal(canTransitionOrderStatus('confirmed', 'cancelled', 'admin'), true);
    assert.equal(canTransitionOrderStatus('shipped', 'cancelled', 'admin'), true);
    assert.equal(canTransitionOrderStatus('pending', 'delivered', 'admin'), false);
  });

  it('locks terminal states delivered and cancelled', () => {
    assert.equal(canTransitionOrderStatus('delivered', 'cancelled', 'admin'), false);
    assert.equal(canTransitionOrderStatus('delivered', 'shipped', 'admin'), false);
    assert.equal(canTransitionOrderStatus('cancelled', 'pending', 'admin'), false);
    assert.equal(canTransitionOrderStatus('cancelled', 'confirmed', 'admin'), false);
  });
});

describe('Order payload validation', () => {
  it('accepts valid order payload and computes canonical totals', () => {
    const res = validateOrderPayload({
      items: [
        {
          productId: 'prod_01',
          slug: 'pava-electrica',
          name: 'Pava Eléctrica Acero',
          size: 'Único',
          qty: 2,
          unitPrice: 45000,
          discountPercent: 10,
          imageUrl: 'https://res.cloudinary.com/demo/image/upload/pava.png',
        },
      ],
      subtotal: 90000,
      discountAmount: 9000,
      couponCode: 'JU10',
      shippingCost: 6500,
      shippingMethod: 'correoDomicilio',
      isQuote: false,
      total: 87500,
      customerNotes: 'Timbre 2B',
    });
    assert.equal(res.valid, true);
    assert.equal(res.sanitized?.subtotal, 90000);
    assert.equal(res.sanitized?.total, 87500);
    assert.equal(res.sanitized?.couponCode, 'JU10');
  });

  it('rejects tampered totals, negative prices, invalid methods, and empty items', () => {
    assert.equal(validateOrderPayload({ items: [], shippingMethod: 'coordinar' }).valid, false);
    assert.equal(
      validateOrderPayload({
        items: [{ productId: 'p1', name: 'Item', qty: 1, unitPrice: 10000 }],
        subtotal: 10000,
        discountAmount: 0,
        shippingCost: 0,
        shippingMethod: 'correoDomicilio',
        total: 1,
      }).valid,
      false
    );
    assert.equal(
      validateOrderPayload({
        items: [{ productId: 'p1', name: 'Item', qty: 1, unitPrice: -50 }],
        shippingMethod: 'correoDomicilio',
      }).valid,
      false
    );
    assert.equal(
      validateOrderPayload({
        items: [{ productId: 'p1', name: 'Item', qty: 1, unitPrice: 1000 }],
        shippingMethod: 'teletransportacion',
      }).valid,
      false
    );
    assert.equal(
      validateOrderPayload({
        items: [{ productId: 'p1', name: 'Item', qty: 1, unitPrice: 1000 }],
        discountAmount: 5000,
        shippingMethod: 'coordinar',
      }).valid,
      false
    );
  });
});

describe('Inventory sanitization and transactional transitions', () => {
  it('clamps reserved stock to total stock and computes available units', () => {
    const res = sanitizeInventoryValues({ stock: 12, reserved: 20, lowStockThreshold: 3 });
    assert.equal(res.stock, 12);
    assert.equal(res.reserved, 12);
    assert.equal(res.available, 0);
    assert.equal(res.lowStockThreshold, 3);
  });

  it('aggregates duplicate product quantities across sizes', () => {
    const agg = aggregateOrderItemQuantities([
      { productId: 'p1', name: 'Termo', qty: 2 },
      { productId: 'p2', name: 'Mate', qty: 1 },
      { productId: 'p1', name: 'Termo', qty: 3 },
    ]);
    assert.deepEqual(agg, [
      { productId: 'p1', name: 'Termo', qty: 5 },
      { productId: 'p2', name: 'Mate', qty: 1 },
    ]);
  });

  it('reserves on confirmed and is idempotent on repeated confirm/shipped', () => {
    const first = computeInventoryTransition({
      currentState: 'none',
      nextStatus: 'confirmed',
      currentStock: 10,
      currentReserved: 2,
      qty: 3,
      productName: 'Termo',
    });
    assert.equal(first.ok, true);
    if (!first.ok) return;
    assert.equal(first.nextStock, 10);
    assert.equal(first.nextReserved, 5);
    assert.equal(first.nextAvailable, 5);
    assert.equal(first.nextState, 'reserved');
    assert.equal(first.changed, true);

    const repeat = computeInventoryTransition({
      currentState: 'reserved',
      nextStatus: 'shipped',
      currentStock: 10,
      currentReserved: 5,
      qty: 3,
    });
    assert.equal(repeat.ok, true);
    if (!repeat.ok) return;
    assert.equal(repeat.nextReserved, 5);
    assert.equal(repeat.changed, false);
  });

  it('rejects confirmation when available stock is insufficient', () => {
    const res = computeInventoryTransition({
      currentState: 'none',
      nextStatus: 'confirmed',
      currentStock: 5,
      currentReserved: 4,
      qty: 2,
      productName: 'Auriculares',
    });
    assert.equal(res.ok, false);
  });

  it('subtracts stock and reserved on delivered, never twice and never negative', () => {
    const fromReserved = computeInventoryTransition({
      currentState: 'reserved',
      nextStatus: 'delivered',
      currentStock: 10,
      currentReserved: 3,
      qty: 3,
    });
    assert.equal(fromReserved.ok, true);
    if (!fromReserved.ok) return;
    assert.equal(fromReserved.nextStock, 7);
    assert.equal(fromReserved.nextReserved, 0);
    assert.equal(fromReserved.nextAvailable, 7);
    assert.equal(fromReserved.nextState, 'delivered');

    const second = computeInventoryTransition({
      currentState: 'delivered',
      nextStatus: 'delivered',
      currentStock: 7,
      currentReserved: 0,
      qty: 3,
    });
    assert.equal(second.ok, true);
    if (!second.ok) return;
    assert.equal(second.nextStock, 7);
    assert.equal(second.changed, false);

    const clamped = computeInventoryTransition({
      currentState: 'reserved',
      nextStatus: 'delivered',
      currentStock: 1,
      currentReserved: 1,
      qty: 5,
    });
    assert.equal(clamped.ok, true);
    if (!clamped.ok) return;
    assert.equal(clamped.nextStock, 0);
    assert.equal(clamped.nextReserved, 0);
    assert.equal(clamped.nextAvailable, 0);
  });

  it('delivers from none only if available stock suffices', () => {
    const fail = computeInventoryTransition({
      currentState: 'none',
      nextStatus: 'delivered',
      currentStock: 4,
      currentReserved: 3,
      qty: 2,
    });
    assert.equal(fail.ok, false);

    const ok = computeInventoryTransition({
      currentState: 'none',
      nextStatus: 'delivered',
      currentStock: 4,
      currentReserved: 1,
      qty: 2,
    });
    assert.equal(ok.ok, true);
    if (!ok.ok) return;
    assert.equal(ok.nextStock, 2);
    assert.equal(ok.nextReserved, 1);
    assert.equal(ok.nextAvailable, 1);
    assert.equal(ok.nextState, 'delivered');
  });

  it('releases reservation on cancelled only when previously reserved', () => {
    const fromReserved = computeInventoryTransition({
      currentState: 'reserved',
      nextStatus: 'cancelled',
      currentStock: 10,
      currentReserved: 4,
      qty: 3,
    });
    assert.equal(fromReserved.ok, true);
    if (!fromReserved.ok) return;
    assert.equal(fromReserved.nextStock, 10);
    assert.equal(fromReserved.nextReserved, 1);
    assert.equal(fromReserved.nextAvailable, 9);
    assert.equal(fromReserved.nextState, 'released');

    const fromNone = computeInventoryTransition({
      currentState: 'none',
      nextStatus: 'cancelled',
      currentStock: 10,
      currentReserved: 1,
      qty: 3,
    });
    assert.equal(fromNone.ok, true);
    if (!fromNone.ok) return;
    assert.equal(fromNone.nextReserved, 1);
    assert.equal(fromNone.changed, false);

    const fromDelivered = computeInventoryTransition({
      currentState: 'delivered',
      nextStatus: 'cancelled',
      currentStock: 7,
      currentReserved: 0,
      qty: 3,
    });
    assert.equal(fromDelivered.ok, true);
    if (!fromDelivered.ok) return;
    assert.equal(fromDelivered.nextStock, 7);
    assert.equal(fromDelivered.nextReserved, 0);
    assert.equal(fromDelivered.changed, false);
  });

  it('reads public availableStock safely', () => {
    assert.equal(getProductAvailableStock({}), null);
    assert.equal(getProductAvailableStock({ availableStock: null }), null);
    assert.equal(getProductAvailableStock({ availableStock: 0 }), 0);
    assert.equal(getProductAvailableStock({ availableStock: 4.8 }), 4);
    assert.equal(getProductAvailableStock({ availableStock: -2 }), 0);
  });
});

describe('Carrier availability toggles & coordinar WhatsApp details', () => {
  it('rejects disabled carriers in validateOrderPayload while keeping coordinar active', () => {
    const baseItem = { productId: 'p1', name: 'Set Cocina', qty: 1, unitPrice: 20000 };

    assert.equal(
      validateOrderPayload(
        { items: [baseItem], shippingMethod: 'correoDomicilio', shippingCost: 5000, total: 25000 },
        { correoEnabled: false, andreaniEnabled: true }
      ).valid,
      false
    );
    assert.equal(
      validateOrderPayload(
        { items: [baseItem], shippingMethod: 'correoSucursal', shippingCost: 4000, total: 24000 },
        { correoEnabled: false, andreaniEnabled: true }
      ).valid,
      false
    );
    assert.equal(
      validateOrderPayload(
        { items: [baseItem], shippingMethod: 'andreaniDomicilio', shippingCost: 5000, total: 25000 },
        { correoEnabled: true, andreaniEnabled: false }
      ).valid,
      false
    );
    assert.equal(
      validateOrderPayload(
        { items: [baseItem], shippingMethod: 'andreaniSucursal', shippingCost: 4500, total: 24500 },
        { correoEnabled: true, andreaniEnabled: false }
      ).valid,
      false
    );
    assert.equal(
      validateOrderPayload(
        { items: [baseItem], shippingMethod: 'coordinar', shippingCost: 0, total: 20000 },
        { correoEnabled: false, andreaniEnabled: false }
      ).valid,
      true
    );
  });

  it('parses Firestore REST settings/store carrier booleans with true defaults', () => {
    assert.deepEqual(parseCarrierAvailabilityFromFirestoreDoc(null), {
      correoEnabled: true,
      andreaniEnabled: true,
    });
    assert.deepEqual(
      parseCarrierAvailabilityFromFirestoreDoc({
        fields: {
          correoEnabled: { booleanValue: false },
          andreaniEnabled: { booleanValue: true },
        },
      }),
      { correoEnabled: false, andreaniEnabled: true }
    );
    assert.deepEqual(
      parseCarrierAvailabilityFromFirestoreDoc({
        fields: {
          andreaniEnabled: { booleanValue: false },
        },
      }),
      { correoEnabled: true, andreaniEnabled: false }
    );
  });

  it('filters disabled carrier options in resolveCarrierRates while preserving coordinar', () => {
    const rates = cloneDefaultShippingRates();
    const onlyAndreani = resolveCarrierRates(rates, 'Misiones', 1, {
      correoEnabled: false,
      andreaniEnabled: true,
    });
    assert.deepEqual(
      onlyAndreani.map((r) => r.key),
      ['andreaniDomicilio', 'andreaniSucursal']
    );

    const noneEnabled = resolveCarrierRates(rates, 'Misiones', 1, {
      correoEnabled: false,
      andreaniEnabled: false,
    });
    assert.deepEqual(noneEnabled, []);
    assert.equal(isShippingMethodEnabled('coordinar', { correoEnabled: false, andreaniEnabled: false }), true);
    assert.equal(isShippingMethodEnabled('correoDomicilio', { correoEnabled: false, andreaniEnabled: true }), false);
    assert.equal(isShippingMethodEnabled('andreaniSucursal', { correoEnabled: true, andreaniEnabled: false }), false);
  });

  it('includes full delivery details in WhatsApp message for coordinar', () => {
    const msg = buildOrderWhatsappMessage({
      orderId: 'abc12345zz',
      items: [{ name: 'Juego de Sábanas', size: 'Único', qty: 1, price: 55000 }],
      subtotal: 55000,
      shipping: {
        method: 'coordinar',
        cost: 0,
        fullName: 'Lucía Fernández',
        dni: '38456123',
        phone: '3764551122',
        province: 'Misiones',
        postalCode: '3300',
        city: 'Posadas',
        address: 'Av. Uruguay 2450',
        branch: '',
      },
    });

    assert.match(msg, /pedido #ABC12345/i);
    assert.match(msg, /Envío: Coordinar con el vendedor \(a convenir\)/);
    assert.match(msg, /Nombre: Lucía Fernández/);
    assert.match(msg, /DNI: 38456123/);
    assert.match(msg, /Teléfono: 3764551122/);
    assert.match(msg, /Provincia: Misiones/);
    assert.match(msg, /Código postal: 3300/);
    assert.match(msg, /Localidad: Posadas/);
    assert.match(msg, /Dirección: Av\. Uruguay 2450/);
  });

  it('preselects coordinar only when it is the sole shipping option', () => {
    const rates = cloneDefaultShippingRates();
    assert.equal(
      resolveDefaultShippingMethod(rates, '', 1, { correoEnabled: true, andreaniEnabled: true }),
      'coordinar'
    );
    assert.equal(
      resolveDefaultShippingMethod(rates, 'Otra', 1, { correoEnabled: true, andreaniEnabled: true }),
      'coordinar'
    );
    assert.equal(
      resolveDefaultShippingMethod(rates, 'Misiones', 3, { correoEnabled: true, andreaniEnabled: true }),
      'coordinar'
    );
    assert.equal(
      resolveDefaultShippingMethod(rates, 'Misiones', 1, { correoEnabled: false, andreaniEnabled: false }),
      'coordinar'
    );
    assert.equal(
      resolveDefaultShippingMethod(rates, 'Misiones', 1, { correoEnabled: true, andreaniEnabled: false }),
      null
    );
    assert.equal(
      resolveDefaultShippingMethod(rates, 'Buenos Aires', 2, { correoEnabled: false, andreaniEnabled: true }),
      null
    );
  });

  it('keeps coordinar acceptance valid across quantity changes while requiring carrier re-accept', () => {
    assert.equal(doesShippingRequireReacceptOnQtyChange('coordinar'), false);
    assert.equal(doesShippingRequireReacceptOnQtyChange(null), false);
    assert.equal(doesShippingRequireReacceptOnQtyChange('correoDomicilio'), true);
    assert.equal(doesShippingRequireReacceptOnQtyChange('andreaniSucursal'), true);

    // Coordinar never invalidates acceptance on qty change (1 -> 3 -> 10)
    assert.equal(hasShippingQtyChangedForMethod('coordinar', 1, 3), false);
    assert.equal(hasShippingQtyChangedForMethod('coordinar', 1, 10), false);
    assert.equal(hasShippingQtyChangedForMethod('coordinar', undefined, 5), false);

    // Carriers keep quantity change re-acceptance check
    assert.equal(hasShippingQtyChangedForMethod('correoDomicilio', 1, 1), false);
    assert.equal(hasShippingQtyChangedForMethod('correoDomicilio', 1, 2), true);
    assert.equal(hasShippingQtyChangedForMethod('andreaniDomicilio', 1, 2), true);

    // Server payload validator permits high quantities with coordinar
    const res = validateOrderPayload(
      {
        items: [
          { productId: 'prod-1', name: 'Set x10', qty: 10, unitPrice: 15000 },
        ],
        subtotal: 150000,
        discountAmount: 0,
        shippingMethod: 'coordinar',
        shippingCost: 0,
        isQuote: false,
        total: 150000,
      },
      { correoEnabled: false, andreaniEnabled: false }
    );
    assert.equal(res.valid, true);
  });
});
