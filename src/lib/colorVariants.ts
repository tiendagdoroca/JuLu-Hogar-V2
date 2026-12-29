import { getRelativeLuminance, isValidHexColor, normalizeHex } from './format';
import { PRODUCT_COLOR_HEX, PRODUCT_COLOR_OPTIONS } from '../types/store';

export const CUSTOM_COLOR_MAX_LENGTH = 24;
export const DEFAULT_CUSTOM_COLOR_HEX = '#4F775A';
export const PRODUCT_COLORS_MAX_COUNT = 50;

export interface IndexedColorVariant<T> {
  variant: T;
  index: number;
}

export interface PartitionedColorVariants<T> {
  visible: IndexedColorVariant<T>[];
  overflow: IndexedColorVariant<T>[];
}

export const MAX_INLINE_COLOR_VARIANTS = 4;
export const COLLAPSED_INLINE_COLOR_VARIANTS = 3;

function normalizeColorLookupKey(value: string): string {
  return value
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

const PRESET_HEX_BY_KEY: Record<string, string> = Object.fromEntries(
  Object.entries(PRODUCT_COLOR_HEX).flatMap(([name, hex]) => {
    const exactKey = name.trim().toLowerCase();
    const unaccentedKey = normalizeColorLookupKey(name);
    return exactKey === unaccentedKey
      ? [[exactKey, hex]]
      : [
          [exactKey, hex],
          [unaccentedKey, hex],
        ];
  })
);

const PRESET_NAME_BY_KEY: Record<string, string> = Object.fromEntries(
  PRODUCT_COLOR_OPTIONS.flatMap((name) => {
    const exactKey = name.trim().toLowerCase();
    const unaccentedKey = normalizeColorLookupKey(name);
    return exactKey === unaccentedKey
      ? [[exactKey, name]]
      : [
          [exactKey, name],
          [unaccentedKey, name],
        ];
  })
);

export function sanitizeColorName(raw: unknown, maxLength = CUSTOM_COLOR_MAX_LENGTH): string {
  if (typeof raw !== 'string') return '';
  return raw.trim().replace(/\s+/g, ' ').slice(0, maxLength);
}

export function isPresetColorName(colorName: string | null | undefined): boolean {
  if (!colorName) return false;
  const exactKey = colorName.trim().toLowerCase();
  const unaccentedKey = normalizeColorLookupKey(colorName);
  return Boolean(PRESET_NAME_BY_KEY[exactKey] ?? PRESET_NAME_BY_KEY[unaccentedKey]);
}

export function canonicalizeColorName(raw: unknown, maxLength = CUSTOM_COLOR_MAX_LENGTH): string {
  const clean = sanitizeColorName(raw, maxLength);
  if (!clean) return '';
  const exactKey = clean.toLowerCase();
  const unaccentedKey = normalizeColorLookupKey(clean);
  return PRESET_NAME_BY_KEY[exactKey] ?? PRESET_NAME_BY_KEY[unaccentedKey] ?? clean;
}

export function resolveProductColorHex(
  colorName: string | null | undefined,
  variantHex?: string | null
): string | undefined {
  if (typeof variantHex === 'string' && isValidHexColor(variantHex)) {
    return normalizeHex(variantHex);
  }
  if (typeof colorName !== 'string' || !colorName.trim()) {
    return undefined;
  }
  const exactKey = colorName.trim().toLowerCase();
  if (PRESET_HEX_BY_KEY[exactKey]) {
    return PRESET_HEX_BY_KEY[exactKey];
  }
  const unaccentedKey = normalizeColorLookupKey(colorName);
  return PRESET_HEX_BY_KEY[unaccentedKey];
}

export function isLightSwatchHex(hex: string | null | undefined): boolean {
  if (!hex || !isValidHexColor(hex)) return false;
  return getRelativeLuminance(hex) > 0.55;
}

export function isTransparentColorName(colorName: string | null | undefined): boolean {
  if (!colorName) return false;
  return normalizeColorLookupKey(colorName) === 'transparente';
}

export function partitionColorVariants<T>(variants: readonly T[]): PartitionedColorVariants<T> {
  const indexed = variants.map((variant, index) => ({ variant, index }));
  if (indexed.length <= MAX_INLINE_COLOR_VARIANTS) {
    return {
      visible: indexed,
      overflow: [],
    };
  }
  return {
    visible: indexed.slice(0, COLLAPSED_INLINE_COLOR_VARIANTS),
    overflow: indexed.slice(COLLAPSED_INLINE_COLOR_VARIANTS),
  };
}

export function clampImageIndex(currentIndex: number, imageCount: number): number {
  if (imageCount <= 0) return 0;
  if (!Number.isFinite(currentIndex) || currentIndex < 0) return 0;
  return Math.min(Math.floor(currentIndex), imageCount - 1);
}

export function resolveVariantCircleColor(
  baseThemeColor: string,
  variantColor: string | null | undefined,
  selectedColorIndex: number,
  variantHex?: string | null
): string {
  if (selectedColorIndex > 0 && (variantColor || variantHex)) {
    return resolveProductColorHex(variantColor, variantHex) ?? baseThemeColor;
  }
  return baseThemeColor;
}
