import type { CatalogSortOrder } from '../components/store/CatalogFilterSheet';
import type { Category, Product, Promo, StoreSettings } from '../types/store';

const VIEW_STATE_STORAGE_KEY = 'julu_storefront_view_state_v1';
const PENDING_RESTORE_KEY = 'julu_storefront_restore_pending_v1';

export interface StorefrontViewState {
  scrollTop: number;
  selectedCategoryId: string;
  selectedPromoId: string | null;
  searchQuery: string;
  searchOpen: boolean;
  selectedColors: string[];
  selectedBrands?: string[];
  selectedSizes?: string[];
  minPriceText: string;
  maxPriceText: string;
  sortOrder: CatalogSortOrder;
  savedAt: number;
}

export interface StorefrontDataCache {
  settings: StoreSettings | null;
  categories: Category[] | null;
  products: Product[] | null;
  promos: Promo[] | null;
  hasLoaded: boolean;
}

const dataCache: StorefrontDataCache = {
  settings: null,
  categories: null,
  products: null,
  promos: null,
  hasLoaded: false,
};

const seenCardIds = new Set<string>();

export function getStorefrontCache(): StorefrontDataCache {
  return dataCache;
}

export function setStorefrontCache(partial: Partial<StorefrontDataCache>): void {
  if (partial.settings !== undefined) dataCache.settings = partial.settings;
  if (partial.categories !== undefined) dataCache.categories = partial.categories;
  if (partial.products !== undefined) dataCache.products = partial.products;
  if (partial.promos !== undefined) dataCache.promos = partial.promos;
  if (partial.hasLoaded !== undefined) dataCache.hasLoaded = partial.hasLoaded;
}

export function hasCardBeenSeen(productId: string): boolean {
  return seenCardIds.has(productId);
}

export function markCardSeen(productId: string): void {
  if (productId) seenCardIds.add(productId);
}

const VALID_SORT_ORDERS = new Set<CatalogSortOrder>([
  'default',
  'price_asc',
  'price_desc',
  'discount_desc',
  'name_asc',
]);

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === 'string');
}

export function saveStorefrontViewState(
  state: Omit<StorefrontViewState, 'savedAt'>,
  markPending = true
): void {
  if (typeof window === 'undefined') return;
  try {
    const payload: StorefrontViewState = {
      scrollTop: Number.isFinite(state.scrollTop) ? Math.max(0, state.scrollTop) : 0,
      selectedCategoryId:
        typeof state.selectedCategoryId === 'string' && state.selectedCategoryId
          ? state.selectedCategoryId
          : 'all',
      selectedPromoId:
        typeof state.selectedPromoId === 'string' && state.selectedPromoId
          ? state.selectedPromoId
          : null,
      searchQuery: typeof state.searchQuery === 'string' ? state.searchQuery : '',
      searchOpen: state.searchOpen === true,
      selectedColors: isStringArray(state.selectedColors) ? state.selectedColors : [],
      selectedBrands: isStringArray(state.selectedBrands) ? state.selectedBrands : [],
      selectedSizes: isStringArray(state.selectedSizes) ? state.selectedSizes : [],
      minPriceText: typeof state.minPriceText === 'string' ? state.minPriceText : '',
      maxPriceText: typeof state.maxPriceText === 'string' ? state.maxPriceText : '',
      sortOrder: VALID_SORT_ORDERS.has(state.sortOrder) ? state.sortOrder : 'default',
      savedAt: Date.now(),
    };
    window.sessionStorage.setItem(VIEW_STATE_STORAGE_KEY, JSON.stringify(payload));
    if (markPending) {
      window.sessionStorage.setItem(PENDING_RESTORE_KEY, '1');
    }
  } catch {
    // Ignore storage quota or private mode failures
  }
}

export function readPendingStorefrontRestore(): StorefrontViewState | null {
  if (typeof window === 'undefined') return null;
  try {
    if (window.sessionStorage.getItem(PENDING_RESTORE_KEY) !== '1') {
      return null;
    }
    const raw = window.sessionStorage.getItem(VIEW_STATE_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StorefrontViewState>;
    if (!parsed || typeof parsed !== 'object') return null;
    return {
      scrollTop:
        typeof parsed.scrollTop === 'number' && Number.isFinite(parsed.scrollTop)
          ? Math.max(0, parsed.scrollTop)
          : 0,
      selectedCategoryId:
        typeof parsed.selectedCategoryId === 'string' && parsed.selectedCategoryId
          ? parsed.selectedCategoryId
          : 'all',
      selectedPromoId:
        typeof parsed.selectedPromoId === 'string' && parsed.selectedPromoId
          ? parsed.selectedPromoId
          : null,
      searchQuery: typeof parsed.searchQuery === 'string' ? parsed.searchQuery : '',
      searchOpen: parsed.searchOpen === true,
      selectedColors: isStringArray(parsed.selectedColors) ? parsed.selectedColors : [],
      selectedBrands: isStringArray(parsed.selectedBrands) ? parsed.selectedBrands : [],
      selectedSizes: isStringArray(parsed.selectedSizes) ? parsed.selectedSizes : [],
      minPriceText: typeof parsed.minPriceText === 'string' ? parsed.minPriceText : '',
      maxPriceText: typeof parsed.maxPriceText === 'string' ? parsed.maxPriceText : '',
      sortOrder:
        parsed.sortOrder && VALID_SORT_ORDERS.has(parsed.sortOrder)
          ? parsed.sortOrder
          : 'default',
      savedAt: typeof parsed.savedAt === 'number' ? parsed.savedAt : Date.now(),
    };
  } catch {
    return null;
  }
}

export function clearPendingStorefrontRestore(): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.removeItem(PENDING_RESTORE_KEY);
  } catch {
    // Ignore storage failures
  }
}
