import { extractPostalCodeDigits } from './format.ts';
import { isValidGoogleMapsUrl } from './googleMaps.ts';
import type { OrderShippingSummary } from '../types/store.ts';

const ALLOWED_NEW_ORDER_SHIPPING_METHODS = new Set([
  'correoDomicilio',
  'correoSucursal',
  'andreaniDomicilio',
  'andreaniSucursal',
  'envioZona',
  'retiroVendedor',
]);

function trimmed(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

/**
 * Shared delivery details validation for new orders (province restricted to Misiones).
 * Pure helper with no browser dependencies; used by checkout (part 3) and server validation (part 4).
 */
export function validateDeliveryDetails(
  shippingMethod: string,
  shipping: OrderShippingSummary
): string[] {
  const errors: string[] = [];
  const method = trimmed(shippingMethod);

  if (method === 'coordinar') {
    errors.push('La opción "Coordinar con el vendedor" ya no está disponible para pedidos nuevos.');
  } else if (!ALLOWED_NEW_ORDER_SHIPPING_METHODS.has(method)) {
    errors.push('Seleccioná un método de entrega válido.');
  }

  const s = shipping && typeof shipping === 'object' ? shipping : {};
  const province = trimmed(s.province);
  const fullName = trimmed(s.fullName);
  const dni = trimmed(s.dni);
  const phone = trimmed(s.phone);
  const city = trimmed(s.city);
  const postalCode = trimmed(s.postalCode);
  const address = trimmed(s.address);
  const branch = trimmed(s.branch);
  const street = trimmed(s.street);
  const streetNumber = trimmed(s.streetNumber);
  const neighborhood = trimmed(s.neighborhood);
  const shippingZoneId = trimmed(s.shippingZoneId);
  const shippingZoneName = trimmed(s.shippingZoneName);
  const mapsUrl = trimmed(s.mapsUrl);
  const pickupAddress = trimmed(s.pickupAddress);

  if (province !== 'Misiones') {
    errors.push('Por el momento solo realizamos entregas en la provincia de Misiones.');
  }

  if (!fullName) {
    errors.push('Ingresá tu nombre y apellido.');
  }

  if (!dni) {
    errors.push('Ingresá tu DNI.');
  }

  if (!phone) {
    errors.push('Ingresá un teléfono de contacto.');
  }

  if (method === 'envioZona') {
    if (!shippingZoneId) {
      errors.push('Seleccioná una zona de entrega.');
    }
    if (!shippingZoneName) {
      errors.push('Falta el nombre de la zona de entrega.');
    }
    if (!city) {
      errors.push('Ingresá la localidad.');
    }
    if (city && shippingZoneName && city !== shippingZoneName) {
      errors.push('La localidad debe coincidir con la zona de entrega seleccionada.');
    }
    if (!street) {
      errors.push('Ingresá la calle.');
    }
    if (!streetNumber) {
      errors.push('Ingresá el número de calle (o "S/N").');
    }
    if (!neighborhood) {
      errors.push('Ingresá el barrio.');
    }
    if (!postalCode) {
      errors.push('Ingresá el código postal.');
    } else if (!extractPostalCodeDigits(postalCode)) {
      errors.push('El código postal no tiene un formato válido.');
    }
  } else if (method === 'retiroVendedor') {
    if (!pickupAddress) {
      errors.push('Falta la dirección del punto de retiro.');
    }
    if (!mapsUrl) {
      errors.push('Falta el enlace de Google Maps del punto de retiro.');
    } else if (!isValidGoogleMapsUrl(mapsUrl)) {
      errors.push('El enlace de Google Maps del punto de retiro no es válido.');
    }
  } else if (
    method === 'correoDomicilio' ||
    method === 'correoSucursal' ||
    method === 'andreaniDomicilio' ||
    method === 'andreaniSucursal'
  ) {
    if (!postalCode) {
      errors.push('Ingresá el código postal.');
    } else if (!extractPostalCodeDigits(postalCode)) {
      errors.push('El código postal no tiene un formato válido.');
    }
    if (!city) {
      errors.push('Ingresá la localidad.');
    }
    if (method === 'correoDomicilio' || method === 'andreaniDomicilio') {
      if (!address) {
        errors.push('Ingresá la dirección de entrega.');
      }
    } else if (!branch) {
      errors.push('Indicá la sucursal de retiro.');
    }
  }

  if (method !== 'retiroVendedor' && mapsUrl && !isValidGoogleMapsUrl(mapsUrl)) {
    errors.push('El enlace de Google Maps debe ser una URL válida de Google Maps (https).');
  }

  return errors;
}

function trimLimit(value: unknown, maxLen: number): string {
  return typeof value === 'string' ? value.trim().slice(0, maxLen) : '';
}

export function isSellerPickupConfigured(
  pickup?: { enabled?: boolean; address?: string; mapsUrl?: string } | null
): boolean {
  if (!pickup || pickup.enabled !== true) return false;
  const address = trimLimit(pickup.address, 200);
  const mapsUrl = trimLimit(pickup.mapsUrl, 1000);
  return Boolean(address && mapsUrl && isValidGoogleMapsUrl(mapsUrl));
}

export function composeFullName(firstName?: string, lastName?: string): string {
  return [trimLimit(firstName, 120), trimLimit(lastName, 120)]
    .filter(Boolean)
    .join(' ')
    .slice(0, 120);
}

export function composeStreetAddress(
  street?: string,
  streetNumber?: string,
  floorApt?: string
): string {
  const streetLine = [trimLimit(street, 120), trimLimit(streetNumber, 120)]
    .filter(Boolean)
    .join(' ');
  return [streetLine, trimLimit(floorApt, 120)]
    .filter(Boolean)
    .join(', ')
    .slice(0, 200);
}

/**
 * Builds a clean OrderShippingSummary containing only the fields belonging to the selected method
 * so no stale data from a previous method choice ever leaks into orders or WhatsApp messages.
 */
export function buildOrderShippingPayload(
  method: string | null | undefined,
  shipping: {
    postalCodeRaw?: string;
    postalCode?: string;
    fullName?: string;
    dni?: string;
    phone?: string;
    province?: string;
    city?: string;
    address?: string;
    branch?: string;
    firstName?: string;
    lastName?: string;
    street?: string;
    streetNumber?: string;
    floorApt?: string;
    neighborhood?: string;
    references?: string;
    shippingZoneId?: string;
    shippingZoneName?: string;
    mapsUrl?: string;
    pickupAddress?: string;
  }
): OrderShippingSummary {
  const province = 'Misiones';
  const dni = trimLimit(shipping.dni, 24);
  const phone = trimLimit(shipping.phone, 40);
  const postalDigits = extractPostalCodeDigits(
    shipping.postalCodeRaw?.trim() || shipping.postalCode?.trim() || ''
  ).slice(0, 16);

  if (method === 'envioZona') {
    const firstName = trimLimit(shipping.firstName, 120);
    const lastName = trimLimit(shipping.lastName, 120);
    const fullName = composeFullName(firstName, lastName);
    const street = trimLimit(shipping.street, 120);
    const streetNumber = trimLimit(shipping.streetNumber, 120);
    const floorApt = trimLimit(shipping.floorApt, 120);
    const address = composeStreetAddress(street, streetNumber, floorApt);
    const neighborhood = trimLimit(shipping.neighborhood, 120);
    const references = trimLimit(shipping.references, 200);
    const shippingZoneId = trimLimit(shipping.shippingZoneId, 120);
    const shippingZoneName = trimLimit(shipping.shippingZoneName, 120);
    const mapsUrl = trimLimit(shipping.mapsUrl, 1000);

    return {
      province,
      fullName,
      dni,
      phone,
      postalCode: postalDigits,
      city: shippingZoneName,
      address,
      ...(firstName ? { firstName } : {}),
      ...(lastName ? { lastName } : {}),
      ...(street ? { street } : {}),
      ...(streetNumber ? { streetNumber } : {}),
      ...(floorApt ? { floorApt } : {}),
      ...(neighborhood ? { neighborhood } : {}),
      ...(references ? { references } : {}),
      ...(shippingZoneId ? { shippingZoneId } : {}),
      ...(shippingZoneName ? { shippingZoneName } : {}),
      ...(mapsUrl ? { mapsUrl } : {}),
    };
  }

  if (method === 'retiroVendedor') {
    const firstName = trimLimit(shipping.firstName, 120);
    const lastName = trimLimit(shipping.lastName, 120);
    const fullName = composeFullName(firstName, lastName);
    const pickupAddress = trimLimit(shipping.pickupAddress, 200);
    const mapsUrl = trimLimit(shipping.mapsUrl, 1000);

    return {
      province,
      fullName,
      dni,
      phone,
      ...(firstName ? { firstName } : {}),
      ...(lastName ? { lastName } : {}),
      ...(pickupAddress ? { pickupAddress } : {}),
      ...(mapsUrl ? { mapsUrl } : {}),
    };
  }

  if (method === 'correoDomicilio' || method === 'andreaniDomicilio') {
    return {
      province,
      fullName: trimLimit(shipping.fullName, 120),
      dni,
      phone,
      postalCode: postalDigits,
      city: trimLimit(shipping.city, 80),
      address: trimLimit(shipping.address, 200),
    };
  }

  if (method === 'correoSucursal' || method === 'andreaniSucursal') {
    return {
      province,
      fullName: trimLimit(shipping.fullName, 120),
      dni,
      phone,
      postalCode: postalDigits,
      city: trimLimit(shipping.city, 80),
      branch: trimLimit(shipping.branch, 200),
    };
  }

  return {
    province,
    fullName: trimLimit(shipping.fullName, 120),
    dni,
    phone,
  };
}

/**
 * Hydrates saved ShippingDetails from localStorage:
 * - Always fixes province to 'Misiones'.
 * - Resets legacy 'coordinar' (or unknown methods) to null / cost 0 / accepted false.
 * - Marks accepted false if the previously saved province was not 'Misiones'.
 */
export function hydrateShippingDetails<
  T extends {
    method: string | null;
    cost: number;
    isQuote?: boolean;
    province: string;
    accepted: boolean;
    acceptedPairCount?: number;
  },
>(raw: unknown, defaults: T): T {
  if (!raw || typeof raw !== 'object') {
    return { ...defaults, province: 'Misiones', method: null };
  }
  const stored = raw as Partial<T>;
  const savedProvince = typeof stored.province === 'string' ? stored.province.trim() : '';
  const savedMethod = typeof stored.method === 'string' ? stored.method : null;
  const isLegacyOrInvalid =
    savedMethod === 'coordinar' ||
    (savedMethod !== null && !ALLOWED_NEW_ORDER_SHIPPING_METHODS.has(savedMethod));
  const provinceChanged = Boolean(savedProvince) && savedProvince !== 'Misiones';

  const merged = {
    ...defaults,
    ...stored,
    province: 'Misiones',
  } as T;

  if (isLegacyOrInvalid) {
    return {
      ...merged,
      method: null,
      cost: 0,
      isQuote: false,
      accepted: false,
      acceptedPairCount: undefined,
    };
  }

  if (provinceChanged) {
    return {
      ...merged,
      accepted: false,
    };
  }

  return merged;
}
