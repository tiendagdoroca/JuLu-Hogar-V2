import type { Category, Product } from '../types/store';
import { normalizeHex } from './format';

export const LAST_HERO_STORAGE_KEY = 'julu_last_hero';
const LAST_HERO_THEME_STORAGE_KEY = 'julu_last_hero_theme';
const HEX_COLOR_REGEX = /^#[0-9a-fA-F]{6}$/;

export interface LastHeroSnapshot {
  id: string | null;
  themeColor: string | null;
}

export function buildHeroProducts(products: Product[], categories: Category[]): Product[] {
  const activeProducts = products.filter((p) => p.active);
  const featured = activeProducts.filter((p) => p.featured);
  if (featured.length === 0) return activeProducts;

  const categoryOrderMap = new Map<string, number>();
  const categoryRankMap = new Map<string, number>();
  categories.forEach((c, idx) => {
    categoryOrderMap.set(c.id, c.order);
    categoryRankMap.set(c.id, idx);
  });

  const productIndexMap = new Map<string, number>();
  activeProducts.forEach((p, idx) => productIndexMap.set(p.id, idx));

  return [...featured].sort((a, b) => {
    const orderA = categoryOrderMap.get(a.categoryId) ?? Number.MAX_SAFE_INTEGER;
    const orderB = categoryOrderMap.get(b.categoryId) ?? Number.MAX_SAFE_INTEGER;
    if (orderA !== orderB) return orderA - orderB;
    const rankA = categoryRankMap.get(a.categoryId) ?? Number.MAX_SAFE_INTEGER;
    const rankB = categoryRankMap.get(b.categoryId) ?? Number.MAX_SAFE_INTEGER;
    if (rankA !== rankB) return rankA - rankB;
    return (productIndexMap.get(a.id) ?? 0) - (productIndexMap.get(b.id) ?? 0);
  });
}

export function readLastHero(): LastHeroSnapshot {
  if (typeof window === 'undefined') {
    return { id: null, themeColor: null };
  }
  try {
    const rawId = window.sessionStorage.getItem(LAST_HERO_STORAGE_KEY)?.trim() ?? '';
    if (!rawId) {
      return { id: null, themeColor: null };
    }
    const rawTheme = window.sessionStorage.getItem(LAST_HERO_THEME_STORAGE_KEY)?.trim() ?? '';
    const themeColor = HEX_COLOR_REGEX.test(rawTheme) ? rawTheme.toUpperCase() : null;
    return { id: rawId, themeColor };
  } catch {
    return { id: null, themeColor: null };
  }
}

export function saveLastHero(id: string, themeColor?: string): void {
  if (typeof window === 'undefined') return;
  const trimmedId = id.trim();
  if (!trimmedId) return;
  try {
    window.sessionStorage.setItem(LAST_HERO_STORAGE_KEY, trimmedId);
    if (themeColor && themeColor.trim()) {
      window.sessionStorage.setItem(
        LAST_HERO_THEME_STORAGE_KEY,
        normalizeHex(themeColor, '#2C3E2E')
      );
    }
  } catch {
    // Ignore storage access errors in restricted environments
  }
}

export function clearLastHero(): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.removeItem(LAST_HERO_STORAGE_KEY);
    window.sessionStorage.removeItem(LAST_HERO_THEME_STORAGE_KEY);
  } catch {
    // Ignore storage access errors
  }
}
