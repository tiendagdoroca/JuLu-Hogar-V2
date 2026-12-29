import { isValidGoogleMapsUrl } from './googleMaps.ts';

const SLUG_REGEX = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const HEX_COLOR_REGEX = /^#[0-9a-fA-F]{6}$/;
const WHATSAPP_REGEX = /^[0-9+\-\s()]*$/;
const NUMERIC_SIZE_REGEX = /^\d+(?:[.,]\d+)?$/;
const ONE_SIZE_REGEX = /^[uú]nico$/i;

export function isAllowedSizeLabel(label: string): boolean {
  const trimmed = label.trim();
  if (!trimmed) return false;
  return ONE_SIZE_REGEX.test(trimmed) || NUMERIC_SIZE_REGEX.test(trimmed);
}

export function normalizeSizeLabel(label: string): string {
  const trimmed = label.trim();
  if (ONE_SIZE_REGEX.test(trimmed)) return 'Único';
  return trimmed;
}

export function filterAllowedSizes<T extends { label: string }>(sizes: T[]): T[] {
  return sizes
    .filter((s) => isAllowedSizeLabel(s.label))
    .map((s) => ({ ...s, label: normalizeSizeLabel(s.label) }));
}

export const FIELD_LIMITS = {
  productName: 120,
  productSlug: 120,
  productBrand: 80,
  productModel: 80,
  productDescription: 2000,
  productBadge: 40,
  productMaxPrice: 100000000,
  productMaxSizes: 30,
  productMaxImages: 12,
  productMaxSpecs: 20,
  specLabel: 60,
  specValue: 160,
  sizeLabel: 24,
  sizeMaxStock: 100000,
  imageUrl: 1000,
  imagePublicId: 300,
  categoryName: 80,
  categorySlug: 80,
  categoryMaxOrder: 10000,
  whatsappNumber: 30,
  introMaxSpinFrames: 36,
  promoName: 80,
  promoDescription: 400,
  promoMaxProducts: 100,
  couponCodeMin: 3,
  couponCodeMax: 20,
  couponTitle: 80,
  couponMaxAmount: 100000000,
  discountMinPercent: 1,
  discountMaxPercent: 90,
  termsText: 5000,
  shippingMaxZones: 50,
  shippingZoneName: 80,
  shippingMaxPrice: 10000000,
  orderStatusMessage: 300,
} as const;

export function isPromoActiveNow(
  promo: {
    active: boolean;
    startsAt?: { toMillis?: () => number } | null;
    endsAt?: { toMillis?: () => number } | null;
  },
  nowMs = Date.now()
): boolean {
  if (!promo.active) return false;
  const startMs = promo.startsAt?.toMillis?.() ?? null;
  const endMs = promo.endsAt?.toMillis?.() ?? null;
  if (startMs === null || endMs === null) return false;
  return startMs <= nowMs && nowMs <= endMs;
}

export type DiscountSource = 'own' | 'promo' | null;

export interface EffectiveDiscountDetails<
  TPromo extends {
    productIds: string[];
    discountPercent: number;
    active: boolean;
    startsAt?: { toMillis?: () => number } | null;
    endsAt?: { toMillis?: () => number } | null;
  } = {
    productIds: string[];
    discountPercent: number;
    active: boolean;
    startsAt?: { toMillis?: () => number } | null;
    endsAt?: { toMillis?: () => number } | null;
  },
> {
  percent: number;
  source: DiscountSource;
  ownPercent: number;
  bestPromoPercent: number;
  bestPromo: TPromo | null;
}

export function getEffectiveDiscountDetails<
  TPromo extends {
    productIds: string[];
    discountPercent: number;
    active: boolean;
    startsAt?: { toMillis?: () => number } | null;
    endsAt?: { toMillis?: () => number } | null;
  },
>(
  product: {
    id: string;
    discountEnabled?: boolean;
    discountPercent?: number;
  },
  promos: TPromo[] = [],
  nowMs = Date.now()
): EffectiveDiscountDetails<TPromo> {
  const ownRaw =
    product.discountEnabled === true && Number.isFinite(product.discountPercent)
      ? Math.round(Number(product.discountPercent))
      : 0;
  const ownPercent =
    ownRaw >= FIELD_LIMITS.discountMinPercent && ownRaw <= FIELD_LIMITS.discountMaxPercent
      ? ownRaw
      : 0;

  let bestPromoPercent = 0;
  let bestPromo: TPromo | null = null;
  for (const promo of promos) {
    if (!isPromoActiveNow(promo, nowMs)) continue;
    if (!promo.productIds.includes(product.id)) continue;
    const rawPct = Number.isFinite(promo.discountPercent)
      ? Math.round(promo.discountPercent)
      : 0;
    if (
      rawPct >= FIELD_LIMITS.discountMinPercent &&
      rawPct <= FIELD_LIMITS.discountMaxPercent &&
      rawPct > bestPromoPercent
    ) {
      bestPromoPercent = rawPct;
      bestPromo = promo;
    }
  }

  if (bestPromoPercent > ownPercent) {
    return {
      percent: bestPromoPercent,
      source: 'promo',
      ownPercent,
      bestPromoPercent,
      bestPromo,
    };
  }
  if (ownPercent > 0) {
    return {
      percent: ownPercent,
      source: 'own',
      ownPercent,
      bestPromoPercent,
      bestPromo,
    };
  }
  return {
    percent: 0,
    source: null,
    ownPercent: 0,
    bestPromoPercent: 0,
    bestPromo: null,
  };
}

export function getEffectiveDiscountPercent(
  product: {
    id: string;
    discountEnabled?: boolean;
    discountPercent?: number;
  },
  promos: {
    productIds: string[];
    discountPercent: number;
    active: boolean;
    startsAt?: { toMillis?: () => number } | null;
    endsAt?: { toMillis?: () => number } | null;
  }[] = [],
  nowMs = Date.now()
): number {
  return getEffectiveDiscountDetails(product, promos, nowMs).percent;
}

export function applyPromosToProduct<
  T extends {
    id: string;
    discountEnabled?: boolean;
    discountPercent?: number;
  },
>(
  product: T,
  promos: {
    productIds: string[];
    discountPercent: number;
    active: boolean;
    startsAt?: { toMillis?: () => number } | null;
    endsAt?: { toMillis?: () => number } | null;
  }[],
  nowMs = Date.now()
): T {
  const effectivePercent = getEffectiveDiscountPercent(product, promos, nowMs);
  if (effectivePercent >= FIELD_LIMITS.discountMinPercent) {
    return {
      ...product,
      discountEnabled: true,
      discountPercent: effectivePercent,
    };
  }
  if (product.discountEnabled === true || (product.discountPercent ?? 0) > 0) {
    return {
      ...product,
      discountEnabled: false,
      discountPercent: 0,
    };
  }
  return product;
}

// Canonical pricing model: returns the net unit price after applying item-level discountPercent
// (matches computeEffectiveUnitPrice in src/lib/rbac.ts; order lineTotal = unitPrice * qty).
export function getFinalPrice(product: {
  price: number;
  discountEnabled?: boolean;
  discountPercent?: number;
}): number {
  const basePrice = Number.isFinite(product.price) ? Math.max(0, product.price) : 0;
  const pct = Number.isFinite(product.discountPercent) ? Number(product.discountPercent) : 0;
  if (
    product.discountEnabled === true &&
    pct >= FIELD_LIMITS.discountMinPercent &&
    pct <= FIELD_LIMITS.discountMaxPercent
  ) {
    return Math.round(basePrice * (1 - pct / 100));
  }
  return basePrice;
}

export function formatARS(amount: number): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  return new Intl.NumberFormat('es-AR', {
    style: 'currency',
    currency: 'ARS',
    maximumFractionDigits: 0,
  }).format(safe);
}

export function slugify(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 120);
}

export function isValidSlug(value: string, maxLen = 120): boolean {
  return value.length > 0 && value.length <= maxLen && SLUG_REGEX.test(value);
}

export function isValidHexColor(value: string): boolean {
  return HEX_COLOR_REGEX.test(value.trim());
}

export function normalizeHex(value: string, fallback = '#253528'): string {
  const trimmed = value.trim();
  if (HEX_COLOR_REGEX.test(trimmed)) return trimmed.toUpperCase();
  return fallback;
}

export function isValidHttpsUrl(value: string): boolean {
  const trimmed = value.trim();
  return trimmed.length > 0 && trimmed.length <= FIELD_LIMITS.imageUrl && trimmed.startsWith('https://');
}

export function isValidWhatsappInput(value: string): boolean {
  return value.length <= FIELD_LIMITS.whatsappNumber && WHATSAPP_REGEX.test(value);
}

export function sanitizeWhatsappDigits(value: string): string {
  return value.replace(/\D/g, '');
}

export function buildWhatsappUrl(
  whatsappNumber: string,
  message: string
): string | null {
  const digits = sanitizeWhatsappDigits(whatsappNumber);
  if (digits.length < 8) return null;
  return `https://wa.me/${digits}?text=${encodeURIComponent(message)}`;
}

export const SHIPPING_METHOD_LABELS: Record<
  | 'correoDomicilio'
  | 'correoSucursal'
  | 'andreaniDomicilio'
  | 'andreaniSucursal'
  | 'envioZona'
  | 'retiroVendedor'
  | 'coordinar',
  string
> = {
  correoDomicilio: 'Correo Argentino a domicilio',
  correoSucursal: 'Correo Argentino a sucursal',
  andreaniDomicilio: 'Andreani a domicilio',
  andreaniSucursal: 'Andreani a sucursal',
  envioZona: 'Envío a domicilio',
  retiroVendedor: 'Retiro en punto del vendedor',
  coordinar: 'Envío anterior',
};

export function extractPostalCodeDigits(input: string): string {
  const cleaned = input.trim().toUpperCase().replace(/\s+/g, '');
  if (!cleaned) return '';
  const cpaMatch = cleaned.match(/^[A-Z](\d{4})[A-Z]{0,3}$/);
  if (cpaMatch) return cpaMatch[1];
  const digitsMatch = cleaned.match(/^(\d{4})$/);
  if (digitsMatch) return digitsMatch[1];
  return '';
}

export function buildOrderWhatsappMessage(params: {
  items: {
    name: string;
    size: string;
    qty: number;
    price: number;
    discountPercent?: number;
  }[];
  subtotal: number;
  coupon?: {
    code: string;
    discountAmount: number;
  } | null;
  shipping?: {
    method:
      | 'correoDomicilio'
      | 'correoSucursal'
      | 'andreaniDomicilio'
      | 'andreaniSucursal'
      | 'envioZona'
      | 'retiroVendedor'
      | 'coordinar';
    cost: number;
    isQuote?: boolean;
    postalCode: string;
    fullName: string;
    dni: string;
    phone: string;
    province: string;
    city: string;
    address: string;
    branch: string;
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
  } | null;
  orderId?: string;
  intent?: 'confirm' | 'inquiry';
}): string {
  const { items, subtotal, coupon, shipping, orderId, intent = 'confirm' } = params;
  const cleanOrderNumber = orderId ? orderId.trim().slice(0, 8).toUpperCase() : '';
  const couponDiscount =
    coupon && Number.isFinite(coupon.discountAmount) && coupon.discountAmount > 0
      ? Math.min(subtotal, Math.round(coupon.discountAmount))
      : 0;
  const discountedSubtotal = Math.max(0, subtotal - couponDiscount);

  const itemLines = items.map((item) => {
    const colorNote = item.size && item.size !== 'Único' ? ` [Color: ${item.size}]` : '';
    const discountNote =
      item.discountPercent && item.discountPercent > 0
        ? ` (-${item.discountPercent}%)`
        : '';
    return `• ${item.name}${colorNote} x${item.qty} (${formatARS(item.price * item.qty)}${discountNote})`;
  });

  const headerLine = cleanOrderNumber
    ? intent === 'inquiry'
      ? `Hola, quiero consultar por mi pedido #${cleanOrderNumber} en JU LU HOGAR:`
      : `Hola, quiero confirmar mi pedido #${cleanOrderNumber} en JU LU HOGAR:`
    : 'Hola, quiero hacer este pedido en JU LU HOGAR:';

  const lines: string[] = [
    headerLine,
    '',
    ...itemLines,
    '',
    `Subtotal: ${formatARS(subtotal)}`,
  ];

  if (coupon && couponDiscount > 0) {
    lines.push(`Cupón: ${coupon.code} (-${formatARS(couponDiscount)})`);
  }

  if (shipping) {
    const isBranch =
      shipping.method === 'correoSucursal' || shipping.method === 'andreaniSucursal';
    const shippingCost = Number.isFinite(shipping.cost) ? Math.max(0, shipping.cost) : 0;
    const totalWithShipping = discountedSubtotal + shippingCost;
    const safeMapsUrl =
      shipping.mapsUrl && isValidGoogleMapsUrl(shipping.mapsUrl)
        ? shipping.mapsUrl.trim()
        : '';

    if (shipping.method === 'envioZona') {
      lines.push(`Envío (${SHIPPING_METHOD_LABELS.envioZona}): ${formatARS(shippingCost)}`);
      lines.push(`Total: ${formatARS(totalWithShipping)}`);
      lines.push('');
      lines.push('Datos de entrega:');
      lines.push(`• Nombre: ${shipping.fullName.trim()}`);
      if (shipping.dni.trim()) lines.push(`• DNI: ${shipping.dni.trim()}`);
      if (shipping.phone.trim()) lines.push(`• Teléfono: ${shipping.phone.trim()}`);
      const locality = (shipping.shippingZoneName || shipping.city || '').trim();
      if (locality) lines.push(`• Localidad: ${locality}`);
      const streetMain = [shipping.street?.trim(), shipping.streetNumber?.trim()]
        .filter(Boolean)
        .join(' ');
      const floorApt = shipping.floorApt?.trim() ? `, ${shipping.floorApt.trim()}` : '';
      const streetLine = streetMain ? `${streetMain}${floorApt}` : shipping.address.trim();
      const addrParts = [
        streetLine,
        shipping.neighborhood?.trim() ? `Barrio ${shipping.neighborhood.trim()}` : '',
        shipping.postalCode.trim() ? `CP ${shipping.postalCode.trim()}` : '',
      ].filter(Boolean);
      if (addrParts.length > 0) lines.push(`• Dirección: ${addrParts.join(', ')}`);
      if (shipping.province.trim()) lines.push(`• Provincia: ${shipping.province.trim()}`);
      if (shipping.references?.trim()) {
        lines.push(`• Referencias: ${shipping.references.trim()}`);
      }
      if (safeMapsUrl) {
        lines.push(`• Google Maps: ${safeMapsUrl}`);
      }
    } else if (shipping.method === 'retiroVendedor') {
      lines.push(`Envío (${SHIPPING_METHOD_LABELS.retiroVendedor}): ${formatARS(0)}`);
      lines.push(`Total: ${formatARS(discountedSubtotal)}`);
      lines.push('');
      lines.push('Datos de retiro:');
      lines.push(`• Nombre: ${shipping.fullName.trim()}`);
      if (shipping.dni.trim()) lines.push(`• DNI: ${shipping.dni.trim()}`);
      if (shipping.phone.trim()) lines.push(`• Teléfono: ${shipping.phone.trim()}`);
      const pickupAddr = (shipping.pickupAddress || shipping.address || '').trim();
      if (pickupAddr) lines.push(`• Punto de retiro: ${pickupAddr}`);
      if (safeMapsUrl) {
        lines.push(`• Google Maps: ${safeMapsUrl}`);
      }
    } else if (shipping.method === 'coordinar') {
      if (shipping.isQuote) {
        lines.push(`Envío (${SHIPPING_METHOD_LABELS.coordinar}): a cotizar`);
        lines.push(`Total: ${formatARS(discountedSubtotal)} (más envío a cotizar)`);
      } else {
        lines.push(`Envío (${SHIPPING_METHOD_LABELS.coordinar}): ${formatARS(shippingCost)}`);
        lines.push(`Total: ${formatARS(totalWithShipping)}`);
      }
      lines.push('');
      lines.push('Datos de entrega:');
      lines.push(`• Nombre: ${shipping.fullName.trim()}`);
      if (shipping.dni.trim()) lines.push(`• DNI: ${shipping.dni.trim()}`);
      if (shipping.phone.trim()) lines.push(`• Teléfono: ${shipping.phone.trim()}`);
      if (shipping.province.trim()) lines.push(`• Provincia: ${shipping.province.trim()}`);
      if (shipping.postalCode.trim()) lines.push(`• Código postal: ${shipping.postalCode.trim()}`);
      if (shipping.city.trim()) lines.push(`• Localidad: ${shipping.city.trim()}`);
      if (shipping.branch.trim()) {
        lines.push(`• Sucursal: ${shipping.branch.trim()}`);
      } else if (shipping.address.trim()) {
        lines.push(`• Dirección: ${shipping.address.trim()}`);
      }
      if (safeMapsUrl) {
        lines.push(`• Google Maps: ${safeMapsUrl}`);
      }
    } else {
      if (shipping.isQuote) {
        lines.push(`Envío (${SHIPPING_METHOD_LABELS[shipping.method]}): a cotizar`);
        lines.push(`Total: ${formatARS(discountedSubtotal)} (más envío a cotizar)`);
      } else {
        lines.push(
          `Envío (${SHIPPING_METHOD_LABELS[shipping.method]}): ${formatARS(shippingCost)} (estimado, se confirma por WhatsApp)`
        );
        lines.push(`Total: ${formatARS(totalWithShipping)}`);
      }
      lines.push('');
      lines.push('Datos de entrega:');
      lines.push(`• Nombre: ${shipping.fullName.trim()}`);
      if (shipping.dni.trim()) lines.push(`• DNI: ${shipping.dni.trim()}`);
      if (shipping.phone.trim()) lines.push(`• Teléfono: ${shipping.phone.trim()}`);
      if (shipping.province.trim()) lines.push(`• Provincia: ${shipping.province.trim()}`);
      if (shipping.postalCode.trim()) lines.push(`• Código postal: ${shipping.postalCode.trim()}`);
      if (shipping.city.trim()) lines.push(`• Localidad: ${shipping.city.trim()}`);
      if (isBranch) {
        if (shipping.branch.trim()) lines.push(`• Sucursal preferida: ${shipping.branch.trim()}`);
      } else if (shipping.address.trim()) {
        lines.push(`• Dirección: ${shipping.address.trim()}`);
      }
    }
  } else {
    lines.push(`Total: ${formatARS(discountedSubtotal)}`);
  }

  return lines.join('\n');
}

export function hexToRgb(hex: string): { r: number; g: number; b: number } {
  const clean = normalizeHex(hex).slice(1);
  const num = parseInt(clean, 16);
  return {
    r: (num >> 16) & 255,
    g: (num >> 8) & 255,
    b: num & 255,
  };
}

export function hexToRgba(hex: string, alpha: number): string {
  const { r, g, b } = hexToRgb(hex);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

export function getColorDistance(hexA: string, hexB: string): number {
  const a = hexToRgb(hexA);
  const b = hexToRgb(hexB);
  const dr = a.r - b.r;
  const dg = a.g - b.g;
  const db = a.b - b.b;
  return Math.sqrt(0.299 * dr * dr + 0.587 * dg * dg + 0.114 * db * db);
}

function srgbToLinear(channel: number): number {
  const c = channel / 255;
  return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

export function getRelativeLuminance(hex: string): number {
  const { r, g, b } = hexToRgb(hex);
  return 0.2126 * srgbToLinear(r) + 0.7152 * srgbToLinear(g) + 0.0722 * srgbToLinear(b);
}

export function getWcagContrastRatio(hexA: string, hexB: string): number {
  const l1 = getRelativeLuminance(hexA);
  const l2 = getRelativeLuminance(hexB);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

/**
 * Picks dark or light ink maximizing WCAG AA contrast (>= 4.5:1) against any dynamic themeColor.
 */
export function getContrastTextColor(hex: string): string {
  const darkInk = '#121814';
  const lightInk = '#FBFBF7';
  const darkRatio = getWcagContrastRatio(hex, darkInk);
  const lightRatio = getWcagContrastRatio(hex, lightInk);
  return darkRatio >= lightRatio ? darkInk : lightInk;
}

function rgbToHsl(r: number, g: number, b: number): { h: number; s: number; l: number } {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  if (max === min) return { h: 0, s: 0, l };
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h = 0;
  switch (max) {
    case rn:
      h = (gn - bn) / d + (gn < bn ? 6 : 0);
      break;
    case gn:
      h = (bn - rn) / d + 2;
      break;
    default:
      h = (rn - gn) / d + 4;
      break;
  }
  return { h: h / 6, s, l };
}

function hslToHex(h: number, s: number, l: number): string {
  const hue2rgb = (p: number, q: number, t: number) => {
    let tn = t;
    if (tn < 0) tn += 1;
    if (tn > 1) tn -= 1;
    if (tn < 1 / 6) return p + (q - p) * 6 * tn;
    if (tn < 1 / 2) return q;
    if (tn < 2 / 3) return p + (q - p) * (2 / 3 - tn) * 6;
    return p;
  };
  let r: number;
  let g: number;
  let b: number;
  if (s === 0) {
    r = g = b = l;
  } else {
    const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
    const p = 2 * l - q;
    r = hue2rgb(p, q, h + 1 / 3);
    g = hue2rgb(p, q, h);
    b = hue2rgb(p, q, h - 1 / 3);
  }
  const toHex = (n: number) =>
    Math.min(255, Math.max(0, Math.round(n * 255)))
      .toString(16)
      .padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`.toUpperCase();
}

/**
 * Keeps the configured color if readable on backgroundHex; otherwise lightens
 * that same hue until it reaches readable contrast (or darkens on bright backgrounds).
 */
export function getReadablePriceColor(
  colorHex: string,
  backgroundHex: string,
  minRatio = 4.5
): string {
  const baseColor = normalizeHex(colorHex, '#161C17');
  const bg = normalizeHex(backgroundHex, '#FBFBF7');
  if (getWcagContrastRatio(baseColor, bg) >= minRatio) {
    return baseColor;
  }

  const { r, g, b } = hexToRgb(baseColor);
  const { h, s, l } = rgbToHsl(r, g, b);
  const whiteContrast = getWcagContrastRatio('#FFFFFF', bg);

  if (whiteContrast >= 3.2) {
    const targetRatio = Math.min(minRatio, Math.max(3.2, whiteContrast - 0.05));
    let low = l;
    let high = 0.98;
    let best = hslToHex(h, s, high);
    for (let i = 0; i < 16; i += 1) {
      const mid = (low + high) / 2;
      const candidate = hslToHex(h, s, mid);
      if (getWcagContrastRatio(candidate, bg) >= targetRatio) {
        best = candidate;
        high = mid;
      } else {
        low = mid;
      }
    }
    return best;
  }

  let low = 0.06;
  let high = l;
  let best = hslToHex(h, s, low);
  for (let i = 0; i < 16; i += 1) {
    const mid = (low + high) / 2;
    const candidate = hslToHex(h, s, mid);
    if (getWcagContrastRatio(candidate, bg) >= minRatio) {
      best = candidate;
      low = mid;
    } else {
      high = mid;
    }
  }
  return best;
}

export function getSoftAccent(hex: string): string {
  const { r, g, b } = hexToRgb(hex);
  const lum = getRelativeLuminance(hex);
  // If theme background is already light (e.g. lime/yellow/peach), pair it with a deeper grounded pill;
  // otherwise pair with a soft botanical cream tint derived from the theme color.
  if (lum > 0.45) {
    const darken = (channel: number) => Math.round(channel * 0.22);
    const toHex = (n: number) => Math.min(255, Math.max(0, n)).toString(16).padStart(2, '0');
    return `#${toHex(darken(r))}${toHex(darken(g))}${toHex(darken(b))}`;
  }
  const mix = (channel: number) => Math.round(channel + (244 - channel) * 0.8);
  const toHex = (n: number) => Math.min(255, Math.max(0, n)).toString(16).padStart(2, '0');
  return `#${toHex(mix(r))}${toHex(mix(g))}${toHex(mix(b))}`;
}

export function getRichTone(hex: string): string {
  const { r, g, b } = hexToRgb(hex);
  const lum = getRelativeLuminance(hex);
  if (lum < 0.04) {
    const lift = (channel: number) => Math.round(channel + (110 - channel) * 0.25);
    const toHex = (n: number) => Math.min(255, Math.max(0, n)).toString(16).padStart(2, '0');
    return `#${toHex(lift(r))}${toHex(lift(g))}${toHex(lift(b))}`;
  }
  return normalizeHex(hex);
}

export interface DynamicThemeVars {
  '--theme': string;
  '--theme-on': string;
  '--theme-muted': string;
  '--theme-soft': string;
  '--theme-soft-on': string;
  '--theme-border': string;
  '--theme-chip': string;
  '--theme-chip-on': string;
}

export function computeDynamicThemeVars(themeColor: string): DynamicThemeVars {
  const theme = normalizeHex(themeColor, '#2C3E2E');
  const onTheme = getContrastTextColor(theme);
  const isLightTheme = onTheme === '#121814';
  const soft = getSoftAccent(theme);
  const softOn = getContrastTextColor(soft);

  return {
    '--theme': theme,
    '--theme-on': onTheme,
    '--theme-muted': isLightTheme ? 'rgba(18, 24, 20, 0.72)' : 'rgba(251, 251, 247, 0.80)',
    '--theme-soft': soft,
    '--theme-soft-on': softOn,
    '--theme-border': isLightTheme ? 'rgba(18, 24, 20, 0.16)' : 'rgba(251, 251, 247, 0.22)',
    '--theme-chip': isLightTheme ? 'rgba(18, 24, 20, 0.08)' : 'rgba(251, 251, 247, 0.12)',
    '--theme-chip-on': onTheme,
  };
}

export function darkenToMaxLuminance(hex: string, maxLuminance = 0.07): string {
  const base = normalizeHex(hex, '#2C3E2E');
  if (getRelativeLuminance(base) <= maxLuminance) {
    return base;
  }

  const { r, g, b } = hexToRgb(base);
  const { h, s, l } = rgbToHsl(r, g, b);
  let low = 0;
  let high = l;
  let best = hslToHex(h, s, 0);

  for (let i = 0; i < 24; i += 1) {
    const mid = (low + high) / 2;
    const candidate = hslToHex(h, s, mid);
    if (getRelativeLuminance(candidate) <= maxLuminance) {
      best = candidate;
      low = mid;
    } else {
      high = mid;
    }
  }

  return best;
}

export function computeStorefrontThemeVars(themeColor: string): DynamicThemeVars {
  const theme = darkenToMaxLuminance(themeColor, 0.07);

  return {
    '--theme': theme,
    '--theme-on': '#FFFFFF',
    '--theme-muted': 'rgba(255, 255, 255, 0.78)',
    '--theme-soft': 'rgba(255, 255, 255, 0.92)',
    '--theme-soft-on': '#121814',
    '--theme-border': 'rgba(255, 255, 255, 0.22)',
    '--theme-chip': 'rgba(255, 255, 255, 0.14)',
    '--theme-chip-on': '#FFFFFF',
  };
}

function extractDominantColorFromImageElement(img: HTMLImageElement): string | null {
  try {
    const size = 64;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return null;

    ctx.drawImage(img, 0, 0, size, size);
    const { data } = ctx.getImageData(0, 0, size, size);

    // Quantize vibrant pixels into hue-weighted buckets to find the true dominant product color
    const buckets = new Map<string, { r: number; g: number; b: number; weight: number }>();

    for (let i = 0; i < data.length; i += 4) {
      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];
      const a = data[i + 3];

      // Ignore transparent / semi-transparent pixels
      if (a < 200) continue;

      const max = Math.max(r, g, b);
      const min = Math.min(r, g, b);
      const delta = max - min;
      const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
      const sat = max === 0 ? 0 : delta / max;

      // Ignore near-white, near-black, and neutral gray pixels
      if (lum > 0.88 || lum < 0.09) continue;
      if (sat < 0.18 || delta < 22) continue;

      // Bucket RGB into coarse 24-step bins so the dominant color wins over mixed averages
      const qr = Math.round(r / 24) * 24;
      const qg = Math.round(g / 24) * 24;
      const qb = Math.round(b / 24) * 24;
      const key = `${qr}-${qg}-${qb}`;

      const weight = 0.4 + sat * sat * 3.0;
      const prev = buckets.get(key);
      if (prev) {
        prev.r += r * weight;
        prev.g += g * weight;
        prev.b += b * weight;
        prev.weight += weight;
      } else {
        buckets.set(key, { r: r * weight, g: g * weight, b: b * weight, weight });
      }
    }

    if (buckets.size === 0) return null;

    let best: { r: number; g: number; b: number; weight: number } | null = null;
    for (const bucket of buckets.values()) {
      if (!best || bucket.weight > best.weight) {
        best = bucket;
      }
    }

    if (!best || best.weight === 0) return null;

    const r = Math.round(best.r / best.weight);
    const g = Math.round(best.g / best.weight);
    const b = Math.round(best.b / best.weight);
    const toHex = (n: number) => Math.min(255, Math.max(0, n)).toString(16).padStart(2, '0');
    return `#${toHex(r)}${toHex(g)}${toHex(b)}`.toUpperCase();
  } catch {
    return null;
  }
}

/**
 * Extracts the dominant non-neutral color from a remote HTTPS image URL using Canvas API.
 * Uses crossOrigin="anonymous" and ignores transparent, near-white, near-black, and gray pixels.
 */
export async function extractDominantColor(imageUrl: string): Promise<string | null> {
  if (!isValidHttpsUrl(imageUrl)) return null;

  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    const timeout = window.setTimeout(() => resolve(null), 6000);

    img.onload = () => {
      window.clearTimeout(timeout);
      resolve(extractDominantColorFromImageElement(img));
    };

    img.onerror = () => {
      window.clearTimeout(timeout);
      resolve(null);
    };

    // Append cache-buster only when needed? Keep exact URL so Cloudinary cached CORS header matches.
    img.src = imageUrl;
  });
}

/**
 * Extracts the dominant color directly from a local File object before/during upload.
 */
export async function extractDominantColorFromFile(file: File): Promise<string | null> {
  const objectUrl = URL.createObjectURL(file);
  try {
    return await new Promise<string | null>((resolve) => {
      const img = new Image();
      const timeout = window.setTimeout(() => resolve(null), 4000);
      img.onload = () => {
        window.clearTimeout(timeout);
        resolve(extractDominantColorFromImageElement(img));
      };
      img.onerror = () => {
        window.clearTimeout(timeout);
        resolve(null);
      };
      img.src = objectUrl;
    });
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export function getTotalStock(sizes: { label: string; stock: number }[]): number {
  return sizes.reduce((acc, s) => acc + (Number.isFinite(s.stock) ? Math.max(0, s.stock) : 0), 0);
}
