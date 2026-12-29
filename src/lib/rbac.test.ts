import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  aggregateOrderItemQuantities,
  canModifyUserRole,
  canTransitionOrderStatus,
  computeEffectiveUnitPrice,
  computeInventoryTransition,
  computeOrderLineTotal,
  computeOrderTotals,
  decodeFirestoreValue,
  evaluateUserRole,
  getProductAvailableStock,
  isSoleAdmin,
  parseCarrierAvailabilityFromFirestoreDoc,
  parseCouponFromFirestoreDoc,
  parseProductFromFirestoreDoc,
  parsePromoFromFirestoreDoc,
  parseShippingZoneFromFirestoreDoc,
  parseStoreSettingsFromFirestoreDoc,
  recalculateAndValidateOrder,
  sanitizeInventoryValues,
  SOLE_ADMIN_EMAIL,
  validateOrderPayload,
  validateOrderWithFirestore,
  type AuthoritativeProductRecord,
  type AuthoritativePromoRecord,
} from './rbac.ts';
import { buildOrderWhatsappMessage } from './format.ts';
import type { Coupon } from '../types/store.ts';
import {
  cloneDefaultShippingRates,
  doesShippingRequireReacceptOnQtyChange,
  hasShippingQtyChangedForMethod,
  isShippingMethodEnabled,
  resolveCarrierRates,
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

const BASE_CARRIER_SHIPPING = {
  province: 'Misiones',
  postalCode: '3300',
  fullName: 'Sofía Ruiz',
  dni: '33111222',
  phone: '3764556677',
  city: 'Posadas',
  address: 'Av. Uruguay 450',
  branch: '',
};

const BASE_ZONE = {
  id: 'zona-posadas',
  name: 'Posadas',
  cost: 3500,
  active: true,
};

const BASE_ZONE_SHIPPING = {
  province: 'Misiones',
  postalCode: '3300',
  firstName: 'Sofía',
  lastName: 'Ruiz',
  fullName: 'Sofía Ruiz',
  dni: '33111222',
  phone: '3764556677',
  street: 'Av. Uruguay',
  streetNumber: '450',
  floorApt: '2B',
  neighborhood: 'Centro',
  city: 'Posadas',
  address: 'Av. Uruguay 450, 2B',
  references: 'Portón verde',
  shippingZoneId: BASE_ZONE.id,
  shippingZoneName: BASE_ZONE.name,
  mapsUrl: 'https://www.google.com/maps?q=-27.3671,-55.8961',
};

const BASE_PICKUP = {
  enabled: true,
  address: 'Av. Mitre 1234, Posadas',
  mapsUrl: 'https://maps.google.com/?q=Posadas',
};

const BASE_PICKUP_SHIPPING = {
  province: 'Misiones',
  firstName: 'Sofía',
  lastName: 'Ruiz',
  fullName: 'Sofía Ruiz',
  dni: '33111222',
  phone: '3764556677',
  pickupAddress: BASE_PICKUP.address,
  mapsUrl: BASE_PICKUP.mapsUrl,
};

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
      shipping: BASE_CARRIER_SHIPPING,
      isQuote: false,
      total: 87500,
      customerNotes: 'Timbre 2B',
    });
    assert.equal(res.valid, true);
    assert.equal(res.sanitized?.subtotal, 90000);
    assert.equal(res.sanitized?.total, 87500);
    assert.equal(res.sanitized?.couponCode, 'JU10');
  });

  it('rejects tampered totals, negative prices, invalid methods, coordinar, and non-Misiones provinces', () => {
    assert.equal(validateOrderPayload({ items: [], shippingMethod: 'coordinar' }).valid, false);
    assert.equal(
      validateOrderPayload({
        items: [{ productId: 'p1', name: 'Item', qty: 1, unitPrice: 10000 }],
        subtotal: 10000,
        discountAmount: 0,
        shippingCost: 0,
        shippingMethod: 'correoDomicilio',
        shipping: BASE_CARRIER_SHIPPING,
        total: 1,
      }).valid,
      false
    );
    assert.equal(
      validateOrderPayload({
        items: [{ productId: 'p1', name: 'Item', qty: 1, unitPrice: -50 }],
        shippingMethod: 'correoDomicilio',
        shipping: BASE_CARRIER_SHIPPING,
      }).valid,
      false
    );
    assert.equal(
      validateOrderPayload({
        items: [{ productId: 'p1', name: 'Item', qty: 1, unitPrice: 1000 }],
        shippingMethod: 'teletransportacion',
        shipping: BASE_CARRIER_SHIPPING,
      }).valid,
      false
    );
    assert.equal(
      validateOrderPayload({
        items: [{ productId: 'p1', name: 'Item', qty: 1, unitPrice: 1000 }],
        discountAmount: 5000,
        shippingMethod: 'envioZona',
        shipping: BASE_ZONE_SHIPPING,
      }).valid,
      false
    );
    // Rejects legacy coordinar
    assert.equal(
      validateOrderPayload({
        items: [{ productId: 'p1', name: 'Item', qty: 1, unitPrice: 10000 }],
        shippingMethod: 'coordinar',
        shippingCost: 0,
        shipping: BASE_CARRIER_SHIPPING,
        total: 10000,
      }).valid,
      false
    );
    // Rejects non-Misiones province
    assert.equal(
      validateOrderPayload({
        items: [{ productId: 'p1', name: 'Item', qty: 1, unitPrice: 10000 }],
        shippingMethod: 'correoDomicilio',
        shippingCost: 5000,
        shipping: { ...BASE_CARRIER_SHIPPING, province: 'Buenos Aires' },
        total: 15000,
      }).valid,
      false
    );
  });

  it('enforces single-source-of-truth pricing where unitPrice already includes discountPercent', () => {
    assert.equal(computeEffectiveUnitPrice(50000, 10), 45000);
    assert.equal(computeOrderLineTotal(45000, 2), 90000);
    assert.deepEqual(
      computeOrderTotals({
        lineTotals: [90000, 15000],
        discountAmount: 5000,
        shippingCost: 6500,
        isQuote: false,
      }),
      { subtotal: 105000, discountAmount: 5000, shippingCost: 6500, total: 106500 }
    );
    assert.deepEqual(
      computeOrderTotals({
        lineTotals: [20000],
        discountAmount: 5000,
        shippingCost: 6500,
        isQuote: true,
      }),
      { subtotal: 20000, discountAmount: 5000, shippingCost: 0, total: 15000 }
    );

    // Rejects a client lineTotal that attempts to apply item discountPercent a second time
    const doubleDiscountRes = validateOrderPayload({
      items: [
        {
          productId: 'prod_01',
          name: 'Pava Eléctrica',
          qty: 2,
          unitPrice: 45000,
          discountPercent: 10,
          lineTotal: 81000,
        },
      ],
      subtotal: 81000,
      shippingCost: 0,
      shippingMethod: 'retiroVendedor',
      shipping: BASE_PICKUP_SHIPPING,
      total: 81000,
    });
    assert.equal(doubleDiscountRes.valid, false);
    assert.match(doubleDiscountRes.errors.join(' '), /unitPrice × qty/);

    // Rejects positive order-level discountAmount when no couponCode is provided
    const orphanDiscountRes = validateOrderPayload({
      items: [
        {
          productId: 'prod_01',
          name: 'Pava Eléctrica',
          qty: 1,
          unitPrice: 45000,
          discountPercent: 10,
          lineTotal: 45000,
        },
      ],
      subtotal: 45000,
      discountAmount: 4500,
      couponCode: '',
      shippingCost: 0,
      shippingMethod: 'retiroVendedor',
      shipping: BASE_PICKUP_SHIPPING,
      total: 40500,
    });
    assert.equal(orphanDiscountRes.valid, false);
    assert.match(orphanDiscountRes.errors.join(' '), /cupón válido/);

    // Accepts item with discountPercent > 0 when lineTotal == unitPrice * qty and coupon matches
    const validRes = validateOrderPayload(
      {
        items: [
          {
            productId: 'prod_01',
            name: 'Pava Eléctrica',
            qty: 2,
            unitPrice: 45000,
            discountPercent: 10,
            lineTotal: 90000,
          },
        ],
        subtotal: 90000,
        discountAmount: 9000,
        couponCode: 'JULU10',
        shippingCost: 0,
        shippingMethod: 'retiroVendedor',
        shipping: BASE_PICKUP_SHIPPING,
        total: 81000,
      },
      { sellerPickup: BASE_PICKUP }
    );
    assert.equal(validRes.valid, true);
    assert.equal(validRes.sanitized?.items[0].lineTotal, 90000);
    assert.equal(validRes.sanitized?.items[0].discountPercent, 10);
    assert.equal(validRes.sanitized?.total, 81000);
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

describe('Carrier availability, envioZona, retiroVendedor & WhatsApp details', () => {
  it('rejects disabled carriers, coordinar, Firestore read errors, and validates zone/pickup', () => {
    const baseItem = { productId: 'p1', name: 'Set Cocina', qty: 1, unitPrice: 20000 };

    assert.equal(
      validateOrderPayload(
        {
          items: [baseItem],
          shippingMethod: 'correoDomicilio',
          shippingCost: 5000,
          shipping: BASE_CARRIER_SHIPPING,
          total: 25000,
        },
        { correoEnabled: false, andreaniEnabled: true }
      ).valid,
      false
    );
    assert.equal(
      validateOrderPayload(
        {
          items: [baseItem],
          shippingMethod: 'correoSucursal',
          shippingCost: 4000,
          shipping: { ...BASE_CARRIER_SHIPPING, address: '', branch: 'Posadas Centro' },
          total: 24000,
        },
        { correoEnabled: false, andreaniEnabled: true }
      ).valid,
      false
    );
    assert.equal(
      validateOrderPayload(
        {
          items: [baseItem],
          shippingMethod: 'andreaniDomicilio',
          shippingCost: 5000,
          shipping: BASE_CARRIER_SHIPPING,
          total: 25000,
        },
        { correoEnabled: true, andreaniEnabled: false }
      ).valid,
      false
    );
    assert.equal(
      validateOrderPayload(
        {
          items: [baseItem],
          shippingMethod: 'andreaniSucursal',
          shippingCost: 4500,
          shipping: { ...BASE_CARRIER_SHIPPING, address: '', branch: 'Posadas Centro' },
          total: 24500,
        },
        { correoEnabled: true, andreaniEnabled: false }
      ).valid,
      false
    );
    // Fail closed when Firestore settings read failed
    assert.equal(
      validateOrderPayload(
        {
          items: [baseItem],
          shippingMethod: 'correoDomicilio',
          shippingCost: 13293,
          shipping: BASE_CARRIER_SHIPPING,
          total: 33293,
        },
        { correoEnabled: true, andreaniEnabled: true, storeSettingsError: true }
      ).valid,
      false
    );
    // Legacy coordinar is always rejected for new orders
    assert.equal(
      validateOrderPayload(
        {
          items: [baseItem],
          shippingMethod: 'coordinar',
          shippingCost: 0,
          shipping: BASE_CARRIER_SHIPPING,
          total: 20000,
        },
        { correoEnabled: false, andreaniEnabled: false }
      ).valid,
      false
    );
    // Valid envioZona adds zone cost to total
    const zoneOk = validateOrderPayload(
      {
        items: [baseItem],
        shippingMethod: 'envioZona',
        shippingCost: BASE_ZONE.cost,
        shipping: BASE_ZONE_SHIPPING,
        total: 20000 + BASE_ZONE.cost,
      },
      { shippingZone: BASE_ZONE }
    );
    assert.equal(zoneOk.valid, true);
    assert.equal(zoneOk.sanitized?.shippingCost, BASE_ZONE.cost);
    assert.equal(zoneOk.sanitized?.total, 20000 + BASE_ZONE.cost);
    assert.equal(zoneOk.sanitized?.isQuote, false);

    // Rejects inactive zone, missing zone, mismatched city, or mismatched client shippingCost
    assert.equal(
      validateOrderPayload(
        {
          items: [baseItem],
          shippingMethod: 'envioZona',
          shippingCost: BASE_ZONE.cost,
          shipping: BASE_ZONE_SHIPPING,
          total: 20000 + BASE_ZONE.cost,
        },
        { shippingZone: { ...BASE_ZONE, active: false } }
      ).valid,
      false
    );
    assert.equal(
      validateOrderPayload(
        {
          items: [baseItem],
          shippingMethod: 'envioZona',
          shippingCost: BASE_ZONE.cost,
          shipping: BASE_ZONE_SHIPPING,
          total: 20000 + BASE_ZONE.cost,
        },
        { shippingZone: null }
      ).valid,
      false
    );
    assert.equal(
      validateOrderPayload(
        {
          items: [baseItem],
          shippingMethod: 'envioZona',
          shippingCost: 1,
          shipping: BASE_ZONE_SHIPPING,
          total: 20001,
        },
        { shippingZone: BASE_ZONE }
      ).valid,
      false
    );
    assert.equal(
      validateOrderPayload(
        {
          items: [baseItem],
          shippingMethod: 'envioZona',
          shippingCost: BASE_ZONE.cost,
          shipping: { ...BASE_ZONE_SHIPPING, city: 'Oberá' },
          total: 20000 + BASE_ZONE.cost,
        },
        { shippingZone: BASE_ZONE }
      ).valid,
      false
    );

    // Valid retiroVendedor uses cost 0
    const pickupOk = validateOrderPayload(
      {
        items: [baseItem],
        shippingMethod: 'retiroVendedor',
        shippingCost: 0,
        shipping: BASE_PICKUP_SHIPPING,
        total: 20000,
      },
      { sellerPickup: BASE_PICKUP }
    );
    assert.equal(pickupOk.valid, true);
    assert.equal(pickupOk.sanitized?.shippingCost, 0);
    assert.equal(pickupOk.sanitized?.isQuote, false);

    // Rejects disabled pickup, changed address/mapsUrl, or non-zero shippingCost
    assert.equal(
      validateOrderPayload(
        {
          items: [baseItem],
          shippingMethod: 'retiroVendedor',
          shippingCost: 0,
          shipping: BASE_PICKUP_SHIPPING,
          total: 20000,
        },
        { sellerPickup: { ...BASE_PICKUP, enabled: false } }
      ).valid,
      false
    );
    assert.equal(
      validateOrderPayload(
        {
          items: [baseItem],
          shippingMethod: 'retiroVendedor',
          shippingCost: 0,
          shipping: { ...BASE_PICKUP_SHIPPING, pickupAddress: 'Otra calle 999' },
          total: 20000,
        },
        { sellerPickup: BASE_PICKUP }
      ).valid,
      false
    );
    assert.equal(
      validateOrderPayload(
        {
          items: [baseItem],
          shippingMethod: 'retiroVendedor',
          shippingCost: 500,
          shipping: BASE_PICKUP_SHIPPING,
          total: 20500,
        },
        { sellerPickup: BASE_PICKUP }
      ).valid,
      false
    );
  });

  it('parses Firestore REST settings/store carrier booleans, sellerPickup, and shippingZones', () => {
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
    const parsedSettings = parseStoreSettingsFromFirestoreDoc({
      fields: {
        correoEnabled: { booleanValue: true },
        sellerPickup: {
          mapValue: {
            fields: {
              enabled: { booleanValue: true },
              address: { stringValue: 'Av. Mitre 1234' },
              mapsUrl: { stringValue: 'https://maps.google.com/?q=Posadas' },
            },
          },
        },
      },
    });
    assert.deepEqual(parsedSettings.sellerPickup, {
      enabled: true,
      address: 'Av. Mitre 1234',
      mapsUrl: 'https://maps.google.com/?q=Posadas',
    });

    const parsedZone = parseShippingZoneFromFirestoreDoc({
      name: 'projects/p/databases/d/documents/shippingZones/zona-posadas',
      fields: {
        name: { stringValue: 'Posadas' },
        cost: { integerValue: '3500' },
        active: { booleanValue: true },
      },
    });
    assert.deepEqual(parsedZone, {
      id: 'zona-posadas',
      name: 'Posadas',
      cost: 3500,
      active: true,
    });
  });

  it('filters disabled carrier options in resolveCarrierRates and preserves Misiones 1 and 2 unit rates', () => {
    const rates = cloneDefaultShippingRates();
    const onlyAndreani = resolveCarrierRates(rates, 'Misiones', 1, {
      correoEnabled: false,
      andreaniEnabled: true,
    });
    assert.deepEqual(
      onlyAndreani.map((r) => r.key),
      ['andreaniDomicilio', 'andreaniSucursal']
    );

    const misiones1 = resolveCarrierRates(rates, 'Misiones', 1, {
      correoEnabled: true,
      andreaniEnabled: true,
    });
    assert.deepEqual(misiones1, [
      { key: 'correoDomicilio', price: rates.misiones.correo1.domicilio },
      { key: 'correoSucursal', price: rates.misiones.correo1.sucursal },
      { key: 'andreaniDomicilio', price: rates.misiones.andreani1.domicilio },
      { key: 'andreaniSucursal', price: rates.misiones.andreani1.sucursal },
    ]);

    const misiones2 = resolveCarrierRates(rates, 'Misiones', 2, {
      correoEnabled: true,
      andreaniEnabled: true,
    });
    assert.deepEqual(misiones2, [
      { key: 'correoDomicilio', price: rates.misiones.correo2.domicilio },
      { key: 'correoSucursal', price: rates.misiones.correo2.sucursal },
      { key: 'andreaniDomicilio', price: null },
      { key: 'andreaniSucursal', price: null },
    ]);

    const noneEnabled = resolveCarrierRates(rates, 'Misiones', 1, {
      correoEnabled: false,
      andreaniEnabled: false,
    });
    assert.deepEqual(noneEnabled, []);
    assert.equal(isShippingMethodEnabled('correoDomicilio', { correoEnabled: false, andreaniEnabled: true }), false);
    assert.equal(isShippingMethodEnabled('andreaniSucursal', { correoEnabled: true, andreaniEnabled: false }), false);
  });

  it('formats WhatsApp message for envioZona, retiroVendedor, carriers, and historical coordinar', () => {
    const zoneMsg = buildOrderWhatsappMessage({
      orderId: 'abc12345zz',
      items: [{ name: 'Juego de Sábanas', size: 'Único', qty: 1, price: 55000 }],
      subtotal: 55000,
      shipping: {
        method: 'envioZona',
        cost: 3500,
        ...BASE_ZONE_SHIPPING,
        branch: '',
      },
    });
    assert.match(zoneMsg, /Envío \(Envío a domicilio\): \$\s*3\.500$/m);
    assert.doesNotMatch(zoneMsg, /estimado/i);
    assert.match(zoneMsg, /Total: \$\s*58\.500/);
    assert.match(zoneMsg, /Localidad: Posadas/);
    assert.match(zoneMsg, /Av\. Uruguay 450, 2B, Barrio Centro, CP 3300/);
    assert.match(zoneMsg, /Provincia: Misiones/);
    assert.match(zoneMsg, /Referencias: Portón verde/);
    assert.match(zoneMsg, /Google Maps: https:\/\/www\.google\.com\/maps\?q=-27\.3671,-55\.8961/);

    const pickupMsg = buildOrderWhatsappMessage({
      orderId: 'pkp99999zz',
      items: [{ name: 'Termo', size: 'Único', qty: 1, price: 25000 }],
      subtotal: 25000,
      shipping: {
        method: 'retiroVendedor',
        cost: 0,
        fullName: 'Sofía Ruiz',
        dni: '33111222',
        phone: '3764556677',
        province: 'Misiones',
        postalCode: '',
        city: '',
        address: '',
        branch: '',
        pickupAddress: BASE_PICKUP.address,
        mapsUrl: BASE_PICKUP.mapsUrl,
      },
    });
    assert.match(pickupMsg, /Envío \(Retiro en punto del vendedor\): \$\s*0$/m);
    assert.match(pickupMsg, /Punto de retiro: Av\. Mitre 1234, Posadas/);
    assert.match(pickupMsg, /Google Maps: https:\/\/maps\.google\.com\/\?q=Posadas/);
    assert.match(pickupMsg, /Total: \$\s*25\.000/);

    const legacyMsg = buildOrderWhatsappMessage({
      orderId: 'old12345zz',
      items: [{ name: 'Juego de Sábanas', size: 'Único', qty: 1, price: 55000 }],
      subtotal: 55000,
      shipping: {
        method: 'coordinar',
        cost: 0,
        fullName: 'Lucía Fernández',
        dni: '38456123',
        phone: '3764551122',
        province: 'Buenos Aires',
        postalCode: '1000',
        city: 'CABA',
        address: 'Av. Corrientes 1000',
        branch: '',
      },
    });
    assert.match(legacyMsg, /Envío \(Envío anterior\): \$\s*0/);
    assert.doesNotMatch(legacyMsg, /a convenir/i);
    assert.doesNotMatch(legacyMsg, /Coordinar con el vendedor/i);
    assert.match(legacyMsg, /Provincia: Buenos Aires/);
    assert.match(legacyMsg, /Dirección: Av\. Corrientes 1000/);

    const carrierMsg = buildOrderWhatsappMessage({
      orderId: 'car12345zz',
      items: [{ name: 'Juego de Sábanas', size: 'Único', qty: 1, price: 55000 }],
      subtotal: 55000,
      shipping: {
        method: 'correoDomicilio',
        cost: 13293,
        ...BASE_CARRIER_SHIPPING,
      },
    });
    assert.match(carrierMsg, /estimado, se confirma por WhatsApp/);
    const quoteMsg = buildOrderWhatsappMessage({
      orderId: 'quo12345zz',
      items: [{ name: 'Juego de Sábanas', size: 'Único', qty: 2, price: 55000 }],
      subtotal: 110000,
      shipping: {
        method: 'andreaniDomicilio',
        cost: 0,
        isQuote: true,
        ...BASE_CARRIER_SHIPPING,
      },
    });
    assert.match(quoteMsg, /a cotizar/);
  });

  it('keeps envioZona and retiroVendedor acceptance valid across quantity changes while requiring carrier re-accept', () => {
    assert.equal(doesShippingRequireReacceptOnQtyChange('envioZona'), false);
    assert.equal(doesShippingRequireReacceptOnQtyChange('retiroVendedor'), false);
    assert.equal(doesShippingRequireReacceptOnQtyChange(null), false);
    assert.equal(doesShippingRequireReacceptOnQtyChange('correoDomicilio'), true);
    assert.equal(doesShippingRequireReacceptOnQtyChange('andreaniSucursal'), true);

    assert.equal(hasShippingQtyChangedForMethod('envioZona', 1, 10), false);
    assert.equal(hasShippingQtyChangedForMethod('retiroVendedor', 1, 5), false);
    assert.equal(hasShippingQtyChangedForMethod('correoDomicilio', 1, 2), true);
    assert.equal(hasShippingQtyChangedForMethod('andreaniDomicilio', 1, 2), true);

    // Server payload validator permits high quantities with envioZona
    const res = validateOrderPayload(
      {
        items: [{ productId: 'prod-1', name: 'Set x10', qty: 10, unitPrice: 15000 }],
        subtotal: 150000,
        discountAmount: 0,
        shippingMethod: 'envioZona',
        shippingCost: BASE_ZONE.cost,
        shipping: BASE_ZONE_SHIPPING,
        isQuote: false,
        total: 150000 + BASE_ZONE.cost,
      },
      { correoEnabled: false, andreaniEnabled: false, shippingZone: BASE_ZONE }
    );
    assert.equal(res.valid, true);
  });
});

describe('Authoritative server-side order price & stock recalculation', () => {
  const nowMs = Date.UTC(2026, 5, 15, 12, 0, 0);

  function makeProduct(
    overrides: Partial<AuthoritativeProductRecord> = {}
  ): AuthoritativeProductRecord {
    return {
      id: 'prod-1',
      name: 'Termo Acero 1L',
      slug: 'termo-acero-1l',
      price: 50000,
      discountEnabled: false,
      discountPercent: 0,
      active: true,
      unavailable: false,
      availableStock: 10,
      sizes: [{ label: 'Único', stock: 10 }],
      colorVariants: [],
      images: [{ secureUrl: 'https://res.cloudinary.com/demo/image/upload/termo.png' }],
      ...overrides,
    };
  }

  it('ignores manipulated client prices and recalculates authoritative product & promo prices', () => {
    const p1 = makeProduct({
      id: 'prod-1',
      name: 'Pava Eléctrica',
      price: 40000,
      discountEnabled: true,
      discountPercent: 10, // 36.000
      availableStock: 8,
    });
    const p2 = makeProduct({
      id: 'prod-2',
      name: 'Set Mates',
      price: 20000,
      discountEnabled: false,
      discountPercent: 0,
      colorVariants: [
        {
          color: 'Negro',
          stock: 5,
          images: [{ secureUrl: 'https://res.cloudinary.com/demo/image/upload/mate-negro.png' }],
        },
      ],
      sizes: [],
      availableStock: null,
    });
    const promo: AuthoritativePromoRecord = {
      id: 'promo-1',
      productIds: ['prod-2'],
      discountPercent: 25, // overrides prod-2 to 15.000
      active: true,
      startsAt: { toMillis: () => nowMs - 60_000 },
      endsAt: { toMillis: () => nowMs + 60_000 },
    };

    const res = recalculateAndValidateOrder(
      {
        items: [
          {
            productId: 'prod-1',
            size: 'Único',
            qty: 2,
            unitPrice: 1, // tampered client price
            discountPercent: 99,
          },
          {
            productId: 'prod-2',
            size: 'negro', // case-insensitive variant match
            qty: 1,
            unitPrice: 10,
          },
        ],
        subtotal: 12,
        discountAmount: 99999,
        shippingMethod: 'envioZona',
        shippingCost: BASE_ZONE.cost,
        shipping: BASE_ZONE_SHIPPING,
        total: 1,
      },
      {
        productsById: new Map([
          ['prod-1', p1],
          ['prod-2', p2],
        ]),
        promos: [promo],
        coupon: null,
        correoEnabled: true,
        andreaniEnabled: true,
        shippingZone: BASE_ZONE,
        nowMs,
      }
    );

    assert.equal(res.valid, true);
    assert.ok(res.sanitized);
    assert.equal(res.sanitized.items[0].unitPrice, 36000);
    assert.equal(res.sanitized.items[0].discountPercent, 10);
    assert.equal(res.sanitized.items[0].lineTotal, 72000);
    assert.equal(res.sanitized.items[1].size, 'Negro');
    assert.equal(res.sanitized.items[1].unitPrice, 15000);
    assert.equal(res.sanitized.items[1].discountPercent, 25);
    assert.equal(res.sanitized.items[1].imageUrl, 'https://res.cloudinary.com/demo/image/upload/mate-negro.png');
    assert.equal(res.sanitized.subtotal, 87000);
    assert.equal(res.sanitized.discountAmount, 0);
    assert.equal(res.sanitized.shippingCost, BASE_ZONE.cost);
    assert.equal(res.sanitized.isQuote, false);
    assert.equal(res.sanitized.total, 87000 + BASE_ZONE.cost);
  });

  it('validates and applies authoritative coupons and rejects invalid/min-subtotal coupons', () => {
    const product = makeProduct({ id: 'prod-1', price: 30000, availableStock: 5 });
    const productsById = new Map([['prod-1', product]]);
    const validWindow = {
      startsAt: { toMillis: () => nowMs - 86_400_000 } as Coupon['startsAt'],
      endsAt: { toMillis: () => nowMs + 86_400_000 } as Coupon['endsAt'],
    };

    const validRes = recalculateAndValidateOrder(
      {
        items: [{ productId: 'prod-1', size: 'Único', qty: 2 }],
        couponCode: 'julu15',
        shippingMethod: 'retiroVendedor',
        shippingCost: 0,
        shipping: BASE_PICKUP_SHIPPING,
      },
      {
        productsById,
        promos: [],
        coupon: {
          code: 'JULU15',
          title: '15% OFF',
          type: 'percent',
          value: 15,
          minSubtotal: 50000,
          maxDiscount: 8000,
          ...validWindow,
          active: true,
          visible: true,
          excludeDiscounted: false,
        },
        sellerPickup: BASE_PICKUP,
        nowMs,
      }
    );
    assert.equal(validRes.valid, true);
    assert.equal(validRes.sanitized?.subtotal, 60000);
    assert.equal(validRes.sanitized?.couponCode, 'JULU15');
    // 15% of 60000 = 9000, capped by maxDiscount 8000
    assert.equal(validRes.sanitized?.discountAmount, 8000);
    assert.equal(validRes.sanitized?.total, 52000);

    const missingCoupon = recalculateAndValidateOrder(
      {
        items: [{ productId: 'prod-1', size: 'Único', qty: 1 }],
        couponCode: 'NOEXISTE',
        shippingMethod: 'retiroVendedor',
        shippingCost: 0,
        shipping: BASE_PICKUP_SHIPPING,
      },
      { productsById, promos: [], coupon: null, sellerPickup: BASE_PICKUP, nowMs }
    );
    assert.equal(missingCoupon.valid, false);
    assert.match(missingCoupon.errors[0], /no existe|inactivo/i);

    const unmetMinCoupon = recalculateAndValidateOrder(
      {
        items: [{ productId: 'prod-1', size: 'Único', qty: 1 }],
        couponCode: 'JULU15',
        shippingMethod: 'retiroVendedor',
        shippingCost: 0,
        shipping: BASE_PICKUP_SHIPPING,
      },
      {
        productsById,
        promos: [],
        coupon: {
          code: 'JULU15',
          title: '15% OFF',
          type: 'percent',
          value: 15,
          minSubtotal: 50000,
          maxDiscount: 0,
          ...validWindow,
          active: true,
          visible: true,
          excludeDiscounted: false,
        },
        sellerPickup: BASE_PICKUP,
        nowMs,
      }
    );
    assert.equal(unmetMinCoupon.valid, false);
    assert.match(unmetMinCoupon.errors[0], /faltan/i);

    const expiredCoupon = recalculateAndValidateOrder(
      {
        items: [{ productId: 'prod-1', size: 'Único', qty: 2 }],
        couponCode: 'JULU15',
        shippingMethod: 'retiroVendedor',
        shippingCost: 0,
        shipping: BASE_PICKUP_SHIPPING,
      },
      {
        productsById,
        promos: [],
        coupon: {
          code: 'JULU15',
          title: '15% OFF',
          type: 'percent',
          value: 15,
          minSubtotal: 0,
          maxDiscount: 0,
          startsAt: { toMillis: () => nowMs - 172_800_000 } as Coupon['startsAt'],
          endsAt: { toMillis: () => nowMs - 86_400_000 } as Coupon['endsAt'],
          active: true,
          visible: true,
          excludeDiscounted: false,
        },
        sellerPickup: BASE_PICKUP,
        nowMs,
      }
    );
    assert.equal(expiredCoupon.valid, false);
    assert.match(expiredCoupon.errors[0], /vencido/i);
  });

  it('rejects missing, inactive, unavailable, missing-variant, and out-of-stock products cleanly in Spanish', () => {
    const inactiveProd = makeProduct({ id: 'p-inactive', name: 'Taza Baja', active: false });
    const unavailableProd = makeProduct({ id: 'p-unavail', name: 'Olla Hierro', unavailable: true });
    const variantProd = makeProduct({
      id: 'p-var',
      name: 'Vaso Térmico',
      sizes: [],
      colorVariants: [{ color: 'Azul', stock: 2, images: [] }],
      availableStock: 4,
    });

    const missingRes = recalculateAndValidateOrder(
      {
        items: [{ productId: 'unknown-id', size: 'Único', qty: 1 }],
        shippingMethod: 'retiroVendedor',
        shippingCost: 0,
        shipping: BASE_PICKUP_SHIPPING,
      },
      { productsById: new Map(), promos: [], coupon: null, sellerPickup: BASE_PICKUP, nowMs }
    );
    assert.equal(missingRes.valid, false);
    assert.match(missingRes.errors[0], /no existe|no está disponible/i);

    const inactiveRes = recalculateAndValidateOrder(
      {
        items: [{ productId: 'p-inactive', size: 'Único', qty: 1 }],
        shippingMethod: 'retiroVendedor',
        shippingCost: 0,
        shipping: BASE_PICKUP_SHIPPING,
      },
      {
        productsById: new Map([['p-inactive', inactiveProd]]),
        promos: [],
        coupon: null,
        sellerPickup: BASE_PICKUP,
        nowMs,
      }
    );
    assert.equal(inactiveRes.valid, false);
    assert.match(inactiveRes.errors[0], /no está disponible/i);

    const unavailableRes = recalculateAndValidateOrder(
      {
        items: [{ productId: 'p-unavail', size: 'Único', qty: 1 }],
        shippingMethod: 'retiroVendedor',
        shippingCost: 0,
        shipping: BASE_PICKUP_SHIPPING,
      },
      {
        productsById: new Map([['p-unavail', unavailableProd]]),
        promos: [],
        coupon: null,
        sellerPickup: BASE_PICKUP,
        nowMs,
      }
    );
    assert.equal(unavailableRes.valid, false);
    assert.match(unavailableRes.errors[0], /no está disponible/i);

    const wrongColorRes = recalculateAndValidateOrder(
      {
        items: [{ productId: 'p-var', size: 'Rojo', qty: 1 }],
        shippingMethod: 'retiroVendedor',
        shippingCost: 0,
        shipping: BASE_PICKUP_SHIPPING,
      },
      {
        productsById: new Map([['p-var', variantProd]]),
        promos: [],
        coupon: null,
        sellerPickup: BASE_PICKUP,
        nowMs,
      }
    );
    assert.equal(wrongColorRes.valid, false);
    assert.match(wrongColorRes.errors[0], /variante "Rojo"/i);

    // Duplicate lines for same color variant sum up to 3 > variant stock 2
    const overVariantStock = recalculateAndValidateOrder(
      {
        items: [
          { productId: 'p-var', size: 'Azul', qty: 2 },
          { productId: 'p-var', size: 'azul', qty: 1 },
        ],
        shippingMethod: 'retiroVendedor',
        shippingCost: 0,
        shipping: BASE_PICKUP_SHIPPING,
      },
      {
        productsById: new Map([['p-var', variantProd]]),
        promos: [],
        coupon: null,
        sellerPickup: BASE_PICKUP,
        nowMs,
      }
    );
    assert.equal(overVariantStock.valid, false);
    assert.match(overVariantStock.errors[0], /Solo hay 2 unidad/);
  });

  it('recalculates authoritative carrier shipping cost from Misiones shippingRates for 1 and 2 units', () => {
    const product = makeProduct({ id: 'p-ship', price: 25000, availableStock: 5 });
    const shippingRates = cloneDefaultShippingRates();

    const res1 = recalculateAndValidateOrder(
      {
        items: [{ productId: 'p-ship', size: 'Único', qty: 1 }],
        shippingMethod: 'correoDomicilio',
        shippingProvince: 'Misiones',
        shipping: BASE_CARRIER_SHIPPING,
        shippingCost: 1, // manipulated client shipping cost
      },
      {
        productsById: new Map([['p-ship', product]]),
        promos: [],
        coupon: null,
        shippingRates,
        correoEnabled: true,
        andreaniEnabled: true,
        nowMs,
      }
    );

    assert.equal(res1.valid, true);
    assert.ok(res1.sanitized);
    assert.equal(res1.sanitized.shippingCost, shippingRates.misiones.correo1.domicilio);
    assert.equal(
      res1.sanitized.total,
      25000 + (shippingRates.misiones.correo1.domicilio ?? 0)
    );

    // 2 units Andreani in Misiones => null rate => isQuote: true, shippingCost: 0
    const res2 = recalculateAndValidateOrder(
      {
        items: [{ productId: 'p-ship', size: 'Único', qty: 2 }],
        shippingMethod: 'andreaniDomicilio',
        shippingProvince: 'Misiones',
        shipping: BASE_CARRIER_SHIPPING,
        shippingCost: 5000,
      },
      {
        productsById: new Map([['p-ship', product]]),
        promos: [],
        coupon: null,
        shippingRates,
        correoEnabled: true,
        andreaniEnabled: true,
        nowMs,
      }
    );
    assert.equal(res2.valid, true);
    assert.equal(res2.sanitized?.isQuote, true);
    assert.equal(res2.sanitized?.shippingCost, 0);
    assert.equal(res2.sanitized?.total, 50000);

    // Disabled carrier rejected in recalculateAndValidateOrder
    const disabledRes = recalculateAndValidateOrder(
      {
        items: [{ productId: 'p-ship', size: 'Único', qty: 1 }],
        shippingMethod: 'correoDomicilio',
        shippingProvince: 'Misiones',
        shipping: BASE_CARRIER_SHIPPING,
      },
      {
        productsById: new Map([['p-ship', product]]),
        promos: [],
        coupon: null,
        shippingRates,
        correoEnabled: false,
        andreaniEnabled: true,
        nowMs,
      }
    );
    assert.equal(disabledRes.valid, false);

    // storeSettingsError fails closed (never assumes carrier enabled)
    const errRes = recalculateAndValidateOrder(
      {
        items: [{ productId: 'p-ship', size: 'Único', qty: 1 }],
        shippingMethod: 'andreaniDomicilio',
        shippingProvince: 'Misiones',
        shipping: BASE_CARRIER_SHIPPING,
      },
      {
        productsById: new Map([['p-ship', product]]),
        promos: [],
        coupon: null,
        shippingRates,
        correoEnabled: true,
        andreaniEnabled: true,
        storeSettingsError: true,
        nowMs,
      }
    );
    assert.equal(errRes.valid, false);
  });

  it('decodes Firestore REST product, promo, and coupon documents accurately', () => {
    assert.equal(decodeFirestoreValue({ integerValue: '42000' }), 42000);
    assert.equal(decodeFirestoreValue({ booleanValue: true }), true);

    const parsedProd = parseProductFromFirestoreDoc({
      name: 'projects/p/databases/d/documents/products/prod-abc',
      fields: {
        name: { stringValue: 'Set Vasos' },
        slug: { stringValue: 'set-vasos' },
        price: { integerValue: '18500' },
        discountEnabled: { booleanValue: true },
        discountPercent: { integerValue: '20' },
        active: { booleanValue: true },
        unavailable: { booleanValue: false },
        availableStock: { integerValue: '6' },
        colorVariants: {
          arrayValue: {
            values: [
              {
                mapValue: {
                  fields: {
                    color: { stringValue: 'Transparente' },
                    stock: { integerValue: '6' },
                  },
                },
              },
            ],
          },
        },
      },
    });
    assert.ok(parsedProd);
    assert.equal(parsedProd.id, 'prod-abc');
    assert.equal(parsedProd.price, 18500);
    assert.equal(parsedProd.discountEnabled, true);
    assert.equal(parsedProd.discountPercent, 20);
    assert.equal(parsedProd.availableStock, 6);
    assert.equal(parsedProd.colorVariants?.[0]?.color, 'Transparente');

    const parsedPromo = parsePromoFromFirestoreDoc({
      name: 'projects/p/databases/d/documents/promos/promo-x',
      fields: {
        productIds: { arrayValue: { values: [{ stringValue: 'prod-abc' }] } },
        discountPercent: { integerValue: '30' },
        active: { booleanValue: true },
      },
    });
    assert.ok(parsedPromo);
    assert.deepEqual(parsedPromo.productIds, ['prod-abc']);
    assert.equal(parsedPromo.discountPercent, 30);

    const parsedCoupon = parseCouponFromFirestoreDoc({
      name: 'projects/p/databases/d/documents/coupons/BIENVENIDA',
      fields: {
        code: { stringValue: 'BIENVENIDA' },
        title: { stringValue: 'Bienvenida' },
        type: { stringValue: 'fixed' },
        value: { integerValue: '5000' },
        minSubtotal: { integerValue: '20000' },
        maxDiscount: { integerValue: '0' },
        active: { booleanValue: true },
        visible: { booleanValue: true },
        excludeDiscounted: { booleanValue: false },
      },
    });
    assert.ok(parsedCoupon);
    assert.equal(parsedCoupon.code, 'BIENVENIDA');
    assert.equal(parsedCoupon.type, 'fixed');
    assert.equal(parsedCoupon.value, 5000);
  });

  it('validates minimal { productId, size, qty } orders through worker POST /api/orders/validate for envioZona and retiroVendedor', async () => {
    const { generateKeyPairSync, sign } = await import('node:crypto');
    const { default: worker } = await import('../../worker.ts');

    const projectId = 'test-proj-worker';
    const databaseId = 'test-db-worker';
    const mapsUrl = 'https://www.google.com/maps/search/?api=1&query=-27.3671,-55.8961';
    const pickupAddress = 'Av. Uruguay 1234, Posadas';

    const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
    const publicJwk = {
      ...publicKey.export({ format: 'jwk' }),
      kid: 'test-kid-1',
      alg: 'RS256',
      use: 'sig',
    };

    const nowSec = Math.floor(Date.now() / 1000);
    const headerB64 = Buffer.from(JSON.stringify({ alg: 'RS256', typ: 'JWT', kid: 'test-kid-1' })).toString('base64url');
    const payloadB64 = Buffer.from(
      JSON.stringify({
        iss: `https://securetoken.google.com/${projectId}`,
        aud: projectId,
        sub: 'cust-worker-1',
        email: 'comprador@example.com',
        email_verified: true,
        iat: nowSec - 10,
        exp: nowSec + 3600,
      })
    ).toString('base64url');
    const sigB64 = sign('RSA-SHA256', Buffer.from(`${headerB64}.${payloadB64}`), privateKey).toString('base64url');
    const idToken = `${headerB64}.${payloadB64}.${sigB64}`;

    const origFetch = globalThis.fetch;
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;

      if (url.includes('securetoken@system.gserviceaccount.com')) {
        return new Response(JSON.stringify({ keys: [publicJwk] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }

      if (url.endsWith('/settings/store')) {
        return new Response(
          JSON.stringify({
            name: `projects/${projectId}/databases/${databaseId}/documents/settings/store`,
            fields: {
              correoEnabled: { booleanValue: true },
              andreaniEnabled: { booleanValue: true },
              sellerPickup: {
                mapValue: {
                  fields: {
                    enabled: { booleanValue: true },
                    address: { stringValue: pickupAddress },
                    mapsUrl: { stringValue: mapsUrl },
                  },
                },
              },
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }

      if (url.endsWith('/shippingZones/zone-posadas')) {
        return new Response(
          JSON.stringify({
            name: `projects/${projectId}/databases/${databaseId}/documents/shippingZones/zone-posadas`,
            fields: {
              name: { stringValue: 'Posadas' },
              cost: { integerValue: '3500' },
              active: { booleanValue: true },
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }

      if (url.endsWith('/products/prod-sillon')) {
        return new Response(
          JSON.stringify({
            name: `projects/${projectId}/databases/${databaseId}/documents/products/prod-sillon`,
            fields: {
              name: { stringValue: 'Sillón de Playa' },
              slug: { stringValue: 'sillon-de-playa' },
              price: { integerValue: '48000' },
              discountEnabled: { booleanValue: false },
              discountPercent: { integerValue: '0' },
              active: { booleanValue: true },
              unavailable: { booleanValue: false },
              availableStock: { integerValue: '5' },
              sizes: {
                arrayValue: {
                  values: [
                    {
                      mapValue: {
                        fields: {
                          label: { stringValue: 'Único' },
                          stock: { integerValue: '5' },
                        },
                      },
                    },
                  ],
                },
              },
              images: {
                arrayValue: {
                  values: [
                    {
                      mapValue: {
                        fields: {
                          secureUrl: { stringValue: 'https://res.cloudinary.com/dm6vbfbnf/image/upload/v1/sillon.jpg' },
                        },
                      },
                    },
                  ],
                },
              },
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }

      if (url.endsWith(':runQuery')) {
        return new Response(JSON.stringify([]), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }

      return new Response(JSON.stringify({ error: { message: 'Not found' } }), { status: 404 });
    }) as typeof fetch;

    try {
      const env = {
        ASSETS: { fetch: async () => new Response('ok') },
        FIREBASE_PROJECT_ID: projectId,
        FIRESTORE_DATABASE_ID: databaseId,
      };

      // 1) envioZona with minimal { productId, size, qty } item
      const zoneRes = await worker.fetch(
        new Request('https://example.workers.dev/api/orders/validate', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${idToken}`,
          },
          body: JSON.stringify({
            customerName: 'Juan Pérez',
            customerPhone: '3764123456',
            items: [{ productId: 'prod-sillon', size: 'Único', qty: 1 }],
            shippingMethod: 'envioZona',
            shippingCost: 3500,
            shipping: {
              firstName: 'Juan',
              lastName: 'Pérez',
              fullName: 'Juan Pérez',
              dni: '35123456',
              phone: '3764123456',
              street: 'Av. Mitre',
              streetNumber: '1234',
              neighborhood: 'Centro',
              city: 'Posadas',
              postalCode: '3300',
              province: 'Misiones',
              shippingZoneId: 'zone-posadas',
              shippingZoneName: 'Posadas',
            },
          }),
        }),
        env
      );
      assert.equal(zoneRes.status, 200);
      const zoneBody = (await zoneRes.json()) as {
        valid: boolean;
        userId: string;
        customerEmail: string;
        order: {
          subtotal: number;
          shippingCost: number;
          total: number;
          items: Array<{ name: string; unitPrice: number; lineTotal: number }>;
        };
      };
      assert.equal(zoneBody.valid, true);
      assert.equal(zoneBody.userId, 'cust-worker-1');
      assert.equal(zoneBody.customerEmail, 'comprador@example.com');
      assert.equal(zoneBody.order.items[0].name, 'Sillón de Playa');
      assert.equal(zoneBody.order.items[0].unitPrice, 48000);
      assert.equal(zoneBody.order.items[0].lineTotal, 48000);
      assert.equal(zoneBody.order.shippingCost, 3500);
      assert.equal(zoneBody.order.total, 51500);

      // 2) retiroVendedor with minimal { productId, size, qty } item
      const pickupRes = await worker.fetch(
        new Request('https://example.workers.dev/api/orders/validate', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${idToken}`,
          },
          body: JSON.stringify({
            customerName: 'Juan Pérez',
            customerPhone: '3764123456',
            items: [{ productId: 'prod-sillon', size: 'Único', qty: 1 }],
            shippingMethod: 'retiroVendedor',
            shippingCost: 0,
            shipping: {
              firstName: 'Juan',
              lastName: 'Pérez',
              fullName: 'Juan Pérez',
              dni: '35123456',
              phone: '3764123456',
              province: 'Misiones',
              pickupAddress,
              mapsUrl,
            },
          }),
        }),
        env
      );
      assert.equal(pickupRes.status, 200);
      const pickupBody = (await pickupRes.json()) as {
        valid: boolean;
        order: { shippingCost: number; total: number; isQuote: boolean };
      };
      assert.equal(pickupBody.valid, true);
      assert.equal(pickupBody.order.shippingCost, 0);
      assert.equal(pickupBody.order.total, 48000);
      assert.equal(pickupBody.order.isQuote, false);

      // Direct sanity check that validateOrderWithFirestore rejects invalid zone without requiring client name/price
      const badZone = await validateOrderWithFirestore({
        projectId,
        databaseId,
        idToken,
        input: {
          items: [{ productId: 'prod-sillon', size: 'Único', qty: 1 }],
          shippingMethod: 'envioZona',
          shippingCost: 0,
          shipping: {
            firstName: 'Juan',
            lastName: 'Pérez',
            dni: '35123456',
            phone: '3764123456',
            street: 'Av. Mitre',
            streetNumber: '1234',
            neighborhood: 'Centro',
            city: 'Posadas',
            postalCode: '3300',
            province: 'Misiones',
            shippingZoneId: 'zone-posadas',
            shippingZoneName: 'Posadas',
          },
        },
      });
      assert.equal(badZone.valid, false);
    } finally {
      globalThis.fetch = origFetch;
    }
  });
});

