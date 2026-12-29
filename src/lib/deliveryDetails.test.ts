import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  buildOrderShippingPayload,
  composeFullName,
  composeStreetAddress,
  hydrateShippingDetails,
  isSellerPickupConfigured,
  validateDeliveryDetails,
} from './deliveryDetails.ts';
import {
  SHIPPING_PROVINCE_OPTIONS,
  doesShippingRequireReacceptOnQtyChange,
} from './shippingRates.ts';

describe('validateDeliveryDetails', () => {
  const baseBuyer = {
    fullName: 'Juan Pérez',
    dni: '30123456',
    phone: '3764123456',
    province: 'Misiones',
  };

  it('accepts valid envioZona orders including S/N and optional fields', () => {
    const errors = validateDeliveryDetails('envioZona', {
      ...baseBuyer,
      shippingZoneId: 'zone-posadas',
      shippingZoneName: 'Posadas',
      city: 'Posadas',
      street: 'Av. Uruguay',
      streetNumber: 'S/N',
      neighborhood: 'Villa Sarita',
      postalCode: 'N3300',
      floorApt: '2B',
      references: 'Portón negro',
      mapsUrl: 'https://maps.app.goo.gl/Posadas123',
    });
    assert.deepEqual(errors, []);
  });

  it('rejects envioZona missing required fields, mismatched city, or invalid postal code', () => {
    const errors = validateDeliveryDetails('envioZona', {
      ...baseBuyer,
      shippingZoneId: 'zone-obera',
      shippingZoneName: 'Oberá',
      city: 'Posadas',
      street: '',
      streetNumber: '',
      neighborhood: '',
      postalCode: 'ABC',
    });
    assert.equal(errors.some((e) => e.includes('coincidir con la zona')), true);
    assert.equal(errors.some((e) => e.includes('calle')), true);
    assert.equal(errors.some((e) => e.includes('número')), true);
    assert.equal(errors.some((e) => e.includes('barrio')), true);
    assert.equal(errors.some((e) => e.includes('código postal')), true);
  });

  it('accepts valid retiroVendedor without buyer address or postal code', () => {
    const errors = validateDeliveryDetails('retiroVendedor', {
      ...baseBuyer,
      pickupAddress: 'San Martín 1234, Posadas',
      mapsUrl: 'https://www.google.com/maps/place/San+Martin+1234',
    });
    assert.deepEqual(errors, []);
  });

  it('rejects retiroVendedor missing pickupAddress or invalid mapsUrl', () => {
    const errors = validateDeliveryDetails('retiroVendedor', {
      ...baseBuyer,
      pickupAddress: '',
      mapsUrl: 'javascript:alert(1)',
    });
    assert.equal(errors.length, 2);
  });

  it('validates carrier domicile and branch methods strictly within Misiones', () => {
    assert.deepEqual(
      validateDeliveryDetails('correoDomicilio', {
        ...baseBuyer,
        postalCode: '3300',
        city: 'Posadas',
        address: 'Colón 456',
      }),
      []
    );
    assert.deepEqual(
      validateDeliveryDetails('andreaniSucursal', {
        ...baseBuyer,
        postalCode: '3360',
        city: 'Oberá',
        branch: 'Sucursal Oberá Centro',
      }),
      []
    );

    const outOfProvince = validateDeliveryDetails('correoDomicilio', {
      ...baseBuyer,
      province: 'Buenos Aires',
      postalCode: '1414',
      city: 'CABA',
      address: 'Corrientes 1234',
    });
    assert.equal(outOfProvince.some((e) => e.includes('Misiones')), true);

    const missingBranch = validateDeliveryDetails('correoSucursal', {
      ...baseBuyer,
      postalCode: '3300',
      city: 'Posadas',
      address: 'Av. Mitre 100',
    });
    assert.equal(missingBranch.some((e) => e.includes('sucursal')), true);
  });

  it('rejects coordinar, unknown methods, missing buyer fields, and bad optional mapsUrl', () => {
    const errors = validateDeliveryDetails('coordinar', {
      fullName: '',
      dni: '',
      phone: '',
      province: 'Misiones',
      mapsUrl: 'https://evil.example/maps',
    });
    assert.equal(errors.some((e) => e.includes('Coordinar')), true);
    assert.equal(errors.some((e) => e.includes('nombre')), true);
    assert.equal(errors.some((e) => e.includes('DNI')), true);
    assert.equal(errors.some((e) => e.includes('teléfono')), true);
    assert.equal(errors.some((e) => e.includes('Google Maps')), true);
  });
});

describe('Cart delivery composition and hydration helpers', () => {
  it('composes fullName and street address respecting length limits', () => {
    assert.equal(composeFullName('  Lucía ', ' Gómez  '), 'Lucía Gómez');
    assert.equal(composeFullName('A'.repeat(100), 'B'.repeat(50)).length, 120);
    assert.equal(composeStreetAddress('Av. Uruguay', '2450', '3B'), 'Av. Uruguay 2450, 3B');
    assert.equal(composeStreetAddress('Av. Uruguay', 'S/N', ''), 'Av. Uruguay S/N');
    assert.equal(
      composeStreetAddress('X'.repeat(120), 'Y'.repeat(120), 'Z'.repeat(50)).length,
      200
    );
  });

  it('builds isolated per-method payloads without leaking stale fields', () => {
    const mixed = {
      postalCodeRaw: 'N3300ABC',
      postalCode: '3300',
      fullName: 'Viejo Nombre',
      firstName: 'Ana',
      lastName: 'Silva',
      dni: '32111222',
      phone: '3764998877',
      province: 'Buenos Aires',
      city: 'Otra Ciudad',
      address: 'Dirección vieja',
      branch: 'Sucursal vieja',
      street: 'San Lorenzo',
      streetNumber: '123',
      floorApt: 'PB',
      neighborhood: 'Centro',
      references: 'Frente a plaza',
      shippingZoneId: 'z-pos',
      shippingZoneName: 'Posadas',
      mapsUrl: 'https://maps.app.goo.gl/BuyerPin',
      pickupAddress: 'Mitre 500, Posadas',
    };

    const zona = buildOrderShippingPayload('envioZona', mixed);
    assert.equal(zona.province, 'Misiones');
    assert.equal(zona.fullName, 'Ana Silva');
    assert.equal(zona.address, 'San Lorenzo 123, PB');
    assert.equal(zona.city, 'Posadas');
    assert.equal(zona.postalCode, '3300');
    assert.equal(zona.branch, undefined);
    assert.equal(zona.pickupAddress, undefined);
    assert.deepEqual(validateDeliveryDetails('envioZona', zona), []);

    const retiro = buildOrderShippingPayload('retiroVendedor', mixed);
    assert.equal(retiro.province, 'Misiones');
    assert.equal(retiro.fullName, 'Ana Silva');
    assert.equal(retiro.pickupAddress, 'Mitre 500, Posadas');
    assert.equal(retiro.mapsUrl, 'https://maps.app.goo.gl/BuyerPin');
    assert.equal(retiro.postalCode, undefined);
    assert.equal(retiro.city, undefined);
    assert.equal(retiro.address, undefined);
    assert.equal(retiro.shippingZoneId, undefined);
    assert.deepEqual(validateDeliveryDetails('retiroVendedor', retiro), []);

    const branch = buildOrderShippingPayload('correoSucursal', mixed);
    assert.equal(branch.province, 'Misiones');
    assert.equal(branch.fullName, 'Viejo Nombre');
    assert.equal(branch.branch, 'Sucursal vieja');
    assert.equal(branch.address, undefined);
    assert.equal(branch.mapsUrl, undefined);
    assert.equal(branch.shippingZoneId, undefined);
    assert.deepEqual(validateDeliveryDetails('correoSucursal', branch), []);
  });

  it('validates seller pickup completeness strictly', () => {
    assert.equal(isSellerPickupConfigured(undefined), false);
    assert.equal(
      isSellerPickupConfigured({
        enabled: false,
        address: 'Mitre 123',
        mapsUrl: 'https://maps.app.goo.gl/abc',
      }),
      false
    );
    assert.equal(
      isSellerPickupConfigured({
        enabled: true,
        address: '   ',
        mapsUrl: 'https://maps.app.goo.gl/abc',
      }),
      false
    );
    assert.equal(
      isSellerPickupConfigured({
        enabled: true,
        address: 'Mitre 123',
        mapsUrl: 'https://evil.example/maps',
      }),
      false
    );
    assert.equal(
      isSellerPickupConfigured({
        enabled: true,
        address: 'Mitre 123, Posadas',
        mapsUrl: 'https://maps.app.goo.gl/abc',
      }),
      true
    );
  });

  it('hydrates legacy localStorage shipping safely without losing contact fields', () => {
    const defaults = {
      method: null as string | null,
      cost: 0,
      isQuote: false,
      province: 'Misiones',
      fullName: '',
      dni: '',
      phone: '',
      accepted: false,
      acceptedPairCount: undefined as number | undefined,
    };

    const fromCoordinar = hydrateShippingDetails(
      {
        method: 'coordinar',
        cost: 5000,
        province: 'Buenos Aires',
        fullName: 'María López',
        dni: '33000111',
        phone: '3764000111',
        accepted: true,
        acceptedPairCount: 2,
      },
      defaults
    );
    assert.equal(fromCoordinar.province, 'Misiones');
    assert.equal(fromCoordinar.method, null);
    assert.equal(fromCoordinar.cost, 0);
    assert.equal(fromCoordinar.accepted, false);
    assert.equal(fromCoordinar.fullName, 'María López');
    assert.equal(fromCoordinar.dni, '33000111');

    const fromOtherProvince = hydrateShippingDetails(
      {
        method: 'correoDomicilio',
        cost: 12000,
        province: 'Entre Ríos',
        accepted: true,
        acceptedPairCount: 1,
      },
      defaults
    );
    assert.equal(fromOtherProvince.province, 'Misiones');
    assert.equal(fromOtherProvince.method, 'correoDomicilio');
    assert.equal(fromOtherProvince.accepted, false);
  });

  it('restricts province list to Misiones and skips qty re-accept for fixed new methods', () => {
    assert.deepEqual([...SHIPPING_PROVINCE_OPTIONS], ['Misiones']);
    assert.equal(doesShippingRequireReacceptOnQtyChange('envioZona'), false);
    assert.equal(doesShippingRequireReacceptOnQtyChange('retiroVendedor'), false);
    assert.equal(doesShippingRequireReacceptOnQtyChange('coordinar'), false);
    assert.equal(doesShippingRequireReacceptOnQtyChange(null), false);
    assert.equal(doesShippingRequireReacceptOnQtyChange('correoDomicilio'), true);
    assert.equal(doesShippingRequireReacceptOnQtyChange('correoSucursal'), true);
    assert.equal(doesShippingRequireReacceptOnQtyChange('andreaniDomicilio'), true);
    assert.equal(doesShippingRequireReacceptOnQtyChange('andreaniSucursal'), true);
  });
});
