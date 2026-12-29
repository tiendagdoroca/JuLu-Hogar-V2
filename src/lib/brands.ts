import { getCategoryDisplayInfo, matchesCategoryFilter } from './categories';
import type { Category } from '../types/store';

export const BRAND_MODEL_MAX_LENGTH = 80;

export function cleanBrandValue(value: unknown, maxLength = BRAND_MODEL_MAX_LENGTH): string {
  if (typeof value !== 'string') return '';
  return value.trim().replace(/\s+/g, ' ').slice(0, maxLength);
}

export function cleanModelValue(value: unknown, maxLength = BRAND_MODEL_MAX_LENGTH): string {
  if (typeof value !== 'string') return '';
  return value.trim().replace(/\s+/g, ' ').slice(0, maxLength);
}

export function normalizeBrandKey(value: unknown): string {
  const cleaned = cleanBrandValue(value);
  return cleaned ? cleaned.toLocaleLowerCase('es') : '';
}

export function extractUniqueBrands(
  products: ReadonlyArray<{ brand?: string }>,
  extraBrands: ReadonlyArray<string | undefined> = []
): string[] {
  const variantCounts = new Map<string, Map<string, { label: string; count: number; order: number }>>();
  let orderCounter = 0;

  const pushCandidate = (raw: unknown, weight: number) => {
    const cleaned = cleanBrandValue(raw);
    if (!cleaned) return;
    const key = cleaned.toLocaleLowerCase('es');
    let variants = variantCounts.get(key);
    if (!variants) {
      variants = new Map();
      variantCounts.set(key, variants);
    }
    const existing = variants.get(cleaned);
    if (existing) {
      existing.count += weight;
    } else {
      variants.set(cleaned, { label: cleaned, count: weight, order: orderCounter++ });
    }
  };

  for (const product of products) {
    pushCandidate(product.brand, 1);
  }
  for (const extra of extraBrands) {
    pushCandidate(extra, 0);
  }

  const canonical: string[] = [];
  for (const variants of variantCounts.values()) {
    let best: { label: string; count: number; order: number } | null = null;
    for (const entry of variants.values()) {
      if (
        !best ||
        entry.count > best.count ||
        (entry.count === best.count && entry.order < best.order)
      ) {
        best = entry;
      }
    }
    if (best) canonical.push(best.label);
  }

  return canonical.sort((a, b) => a.localeCompare(b, 'es', { sensitivity: 'base' }));
}

export function resolveCanonicalBrand(
  rawInput: string,
  existingBrands: ReadonlyArray<string>,
  maxLength = BRAND_MODEL_MAX_LENGTH
): string {
  const cleaned = cleanBrandValue(rawInput, maxLength);
  if (!cleaned) return '';
  const targetKey = cleaned.toLocaleLowerCase('es');
  for (const brand of existingBrands) {
    const candidate = cleanBrandValue(brand, maxLength);
    if (candidate && candidate.toLocaleLowerCase('es') === targetKey) {
      return candidate;
    }
  }
  return cleaned;
}

export function getBrandsForCategory(
  products: ReadonlyArray<{ brand?: string; categoryId: string }>,
  selectedCategoryId: string,
  categoryMap: Map<string, Category>
): string[] {
  const matching = products.filter((p) =>
    matchesCategoryFilter(p.categoryId, selectedCategoryId, categoryMap)
  );
  return extractUniqueBrands(matching);
}

export function pruneSelectedBrands(
  selectedBrands: ReadonlyArray<string>,
  availableBrands: ReadonlyArray<string>
): string[] {
  if (selectedBrands.length === 0 || availableBrands.length === 0) return [];
  const availableByKey = new Map<string, string>();
  for (const brand of availableBrands) {
    const key = normalizeBrandKey(brand);
    if (key && !availableByKey.has(key)) {
      availableByKey.set(key, cleanBrandValue(brand));
    }
  }
  const next: string[] = [];
  const seen = new Set<string>();
  for (const selected of selectedBrands) {
    const key = normalizeBrandKey(selected);
    if (!key || seen.has(key)) continue;
    const canonical = availableByKey.get(key);
    if (canonical) {
      seen.add(key);
      next.push(canonical);
    }
  }
  return next;
}

export function matchesBrandFilter(
  productBrand: string | undefined,
  selectedBrands: ReadonlyArray<string>
): boolean {
  if (selectedBrands.length === 0) return true;
  const productKey = normalizeBrandKey(productBrand);
  if (!productKey) return false;
  return selectedBrands.some((selected) => normalizeBrandKey(selected) === productKey);
}

function normalizeSpecLabelKey(label: string): string {
  return label
    .trim()
    .toLocaleLowerCase('es')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[:.\s]+/g, '');
}

const RESERVED_HEADER_SPEC_KEYS = new Set(['marca', 'modelo']);

export function filterCatalogSpecs<T extends { label: string; value: string }>(
  specs: ReadonlyArray<T> | undefined
): T[] {
  if (!Array.isArray(specs) || specs.length === 0) return [];
  return specs.filter((spec) => {
    const label = spec.label.trim();
    const value = spec.value.trim();
    if (!label || !value) return false;
    return !RESERVED_HEADER_SPEC_KEYS.has(normalizeSpecLabelKey(label));
  });
}

export function matchesProductSearch(
  product: {
    name: string;
    brand?: string;
    model?: string;
    description: string;
    badge: string;
    categoryId: string;
  },
  rawQuery: string,
  categoryMap: Map<string, Category>
): boolean {
  const q = rawQuery.trim().toLocaleLowerCase('es');
  if (!q) return true;
  const catSearch = getCategoryDisplayInfo(product.categoryId, categoryMap).searchText.toLocaleLowerCase('es');
  return (
    product.name.toLocaleLowerCase('es').includes(q) ||
    cleanBrandValue(product.brand).toLocaleLowerCase('es').includes(q) ||
    cleanModelValue(product.model).toLocaleLowerCase('es').includes(q) ||
    product.description.toLocaleLowerCase('es').includes(q) ||
    product.badge.toLocaleLowerCase('es').includes(q) ||
    catSearch.includes(q)
  );
}
