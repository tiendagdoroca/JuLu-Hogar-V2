export const SHIPPING_PROVINCE_OPTIONS = ['Misiones'] as const;

export type ShippingProvinceOption = (typeof SHIPPING_PROVINCE_OPTIONS)[number];

export interface ShippingCarrierPairRate {
  /** Precio estimado en ARS. `null` indica "a cotizar". */
  domicilio: number | null;
  /** Precio estimado en ARS. `null` indica "a cotizar". */
  sucursal: number | null;
}

export interface ShippingRegionRates {
  correo1: ShippingCarrierPairRate;
  andreani1: ShippingCarrierPairRate;
  correo2: ShippingCarrierPairRate;
  andreani2: ShippingCarrierPairRate;
}

export interface ShippingRates {
  /** Buenos Aires y Entre Ríos */
  baEr: ShippingRegionRates;
  /** Misiones */
  misiones: ShippingRegionRates;
}

export const SHIPPING_MAX_PRICE = 10000000;

export const DEFAULT_SHIPPING_RATES: ShippingRates = {
  baEr: {
    correo1: { domicilio: 11795, sucursal: 9320 },
    andreani1: { domicilio: 10969, sucursal: 8433 },
    correo2: { domicilio: 17929, sucursal: 14893 },
    andreani2: { domicilio: null, sucursal: null },
  },
  misiones: {
    correo1: { domicilio: 13293, sucursal: 10543 },
    andreani1: { domicilio: 12578, sucursal: 9304 },
    correo2: { domicilio: 20090, sucursal: 17943 },
    andreani2: { domicilio: null, sucursal: null },
  },
};

export function sanitizeOptionalRate(
  value: unknown,
  fallback: number | null
): number | null {
  if (value === null) return null;
  if (value === undefined || value === '') return fallback;
  const num = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(num) || num < 0) return fallback;
  return Math.min(SHIPPING_MAX_PRICE, Math.round(num));
}

function sanitizePairRate(
  raw: unknown,
  fallback: ShippingCarrierPairRate
): ShippingCarrierPairRate {
  if (!raw || typeof raw !== 'object') {
    return { ...fallback };
  }
  const obj = raw as Record<string, unknown>;
  return {
    domicilio:
      'domicilio' in obj
        ? sanitizeOptionalRate(obj.domicilio, fallback.domicilio)
        : fallback.domicilio,
    sucursal:
      'sucursal' in obj
        ? sanitizeOptionalRate(obj.sucursal, fallback.sucursal)
        : fallback.sucursal,
  };
}

function sanitizeRegionRates(
  raw: unknown,
  fallback: ShippingRegionRates
): ShippingRegionRates {
  if (!raw || typeof raw !== 'object') {
    return {
      correo1: { ...fallback.correo1 },
      andreani1: { ...fallback.andreani1 },
      correo2: { ...fallback.correo2 },
      andreani2: { ...fallback.andreani2 },
    };
  }
  const obj = raw as Record<string, unknown>;
  return {
    correo1: sanitizePairRate(obj.correo1, fallback.correo1),
    andreani1: sanitizePairRate(obj.andreani1, fallback.andreani1),
    correo2: sanitizePairRate(obj.correo2, fallback.correo2),
    andreani2: sanitizePairRate(obj.andreani2, fallback.andreani2),
  };
}

export function sanitizeShippingRates(raw: unknown): ShippingRates {
  if (!raw || typeof raw !== 'object') {
    return cloneDefaultShippingRates();
  }
  const obj = raw as Record<string, unknown>;
  return {
    baEr: sanitizeRegionRates(obj.baEr, DEFAULT_SHIPPING_RATES.baEr),
    misiones: sanitizeRegionRates(obj.misiones, DEFAULT_SHIPPING_RATES.misiones),
  };
}

export function cloneDefaultShippingRates(): ShippingRates {
  return {
    baEr: {
      correo1: { ...DEFAULT_SHIPPING_RATES.baEr.correo1 },
      andreani1: { ...DEFAULT_SHIPPING_RATES.baEr.andreani1 },
      correo2: { ...DEFAULT_SHIPPING_RATES.baEr.correo2 },
      andreani2: { ...DEFAULT_SHIPPING_RATES.baEr.andreani2 },
    },
    misiones: {
      correo1: { ...DEFAULT_SHIPPING_RATES.misiones.correo1 },
      andreani1: { ...DEFAULT_SHIPPING_RATES.misiones.andreani1 },
      correo2: { ...DEFAULT_SHIPPING_RATES.misiones.correo2 },
      andreani2: { ...DEFAULT_SHIPPING_RATES.misiones.andreani2 },
    },
  };
}

export type ShippingQuoteMethodKey =
  | 'correoDomicilio'
  | 'correoSucursal'
  | 'andreaniDomicilio'
  | 'andreaniSucursal';

export interface ResolvedShippingOptionRate {
  key: ShippingQuoteMethodKey;
  /** `null` means "a cotizar" */
  price: number | null;
}

export function getRegionKeyForProvince(
  province: string
): 'baEr' | 'misiones' | null {
  if (province === 'Buenos Aires' || province === 'Entre Ríos') return 'baEr';
  if (province === 'Misiones') return 'misiones';
  return null;
}

export interface CarrierAvailability {
  correoEnabled?: boolean;
  andreaniEnabled?: boolean;
}

export function isShippingMethodEnabled(
  method: string,
  availability?: CarrierAvailability | null
): boolean {
  if (method === 'coordinar') return true;
  if (method === 'correoDomicilio' || method === 'correoSucursal') {
    return availability?.correoEnabled !== false;
  }
  if (method === 'andreaniDomicilio' || method === 'andreaniSucursal') {
    return availability?.andreaniEnabled !== false;
  }
  return false;
}

const CARRIER_SHIPPING_METHOD_SET = new Set<string>([
  'correoDomicilio',
  'correoSucursal',
  'andreaniDomicilio',
  'andreaniSucursal',
]);

/**
 * Whether changing cart item quantity after accepting this shipping method
 * invalidates acceptance (tier-priced carriers yes; "envioZona", "retiroVendedor", and "coordinar" no).
 */
export function doesShippingRequireReacceptOnQtyChange(
  method: string | null | undefined
): boolean {
  return typeof method === 'string' && CARRIER_SHIPPING_METHOD_SET.has(method);
}

export function hasShippingQtyChangedForMethod(
  method: string | null | undefined,
  acceptedPairCount: number | undefined,
  cartCount: number
): boolean {
  return (
    doesShippingRequireReacceptOnQtyChange(method) &&
    acceptedPairCount !== undefined &&
    acceptedPairCount !== cartCount
  );
}

/**
 * Resolves the available carrier options for the selected province, total unit count,
 * and active carrier switches. Returns an empty array when pairCount >= 3, carriers are
 * disabled, or province is "Otra" / unset, leaving only "Coordinar con el vendedor".
 */
export function resolveCarrierRates(
  ratesInput: ShippingRates | null | undefined,
  province: string,
  pairCount: number,
  availability?: CarrierAvailability | null
): ResolvedShippingOptionRate[] {
  const regionKey = getRegionKeyForProvince(province);
  if (!regionKey) return [];
  if (pairCount <= 0 || pairCount >= 3) return [];

  const correoOn = availability?.correoEnabled !== false;
  const andreaniOn = availability?.andreaniEnabled !== false;

  const rates = sanitizeShippingRates(ratesInput);
  const region = rates[regionKey];
  const correo = pairCount === 1 ? region.correo1 : region.correo2;
  const andreani = pairCount === 1 ? region.andreani1 : region.andreani2;

  const options: ResolvedShippingOptionRate[] = [];
  if (correoOn) {
    options.push(
      { key: 'correoDomicilio', price: correo.domicilio },
      { key: 'correoSucursal', price: correo.sucursal }
    );
  }
  if (andreaniOn) {
    options.push(
      { key: 'andreaniDomicilio', price: andreani.domicilio },
      { key: 'andreaniSucursal', price: andreani.sucursal }
    );
  }
  return options;
}

/**
 * Returns `'coordinar'` when it is the only available shipping option; otherwise `null`.
 */
export function resolveDefaultShippingMethod(
  ratesInput: ShippingRates | null | undefined,
  province: string,
  pairCount: number,
  availability?: CarrierAvailability | null
): 'coordinar' | null {
  return resolveCarrierRates(ratesInput, province, pairCount, availability).length === 0
    ? 'coordinar'
    : null;
}
