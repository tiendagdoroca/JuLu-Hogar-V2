import type { Category } from '../types/store';

export interface CategoryTreeNode {
  parent: Category;
  subcategories: Category[];
}

export function isRootCategory(cat: Category): boolean {
  return !cat.parentId;
}

export function buildCategoryMap(categories: Category[]): Map<string, Category> {
  const map = new Map<string, Category>();
  for (const c of categories) {
    map.set(c.id, c);
  }
  return map;
}

export function getRootCategories(categories: Category[]): Category[] {
  return categories.filter((c) => !c.parentId);
}

export function getSubcategories(
  categories: Category[],
  parentId: string
): Category[] {
  return categories.filter((c) => c.parentId === parentId);
}

export function buildCategoryTree(
  categories: Category[],
  options?: { includeOrphansAsRoot?: boolean }
): CategoryTreeNode[] {
  const roots = getRootCategories(categories);
  const rootIds = new Set(roots.map((r) => r.id));
  const childrenByParent = new Map<string, Category[]>();

  for (const c of categories) {
    if (!c.parentId || !rootIds.has(c.parentId)) continue;
    const list = childrenByParent.get(c.parentId);
    if (list) list.push(c);
    else childrenByParent.set(c.parentId, [c]);
  }

  const nodes: CategoryTreeNode[] = roots.map((parent) => ({
    parent,
    subcategories: childrenByParent.get(parent.id) ?? [],
  }));

  if (options?.includeOrphansAsRoot) {
    for (const c of categories) {
      if (c.parentId && !rootIds.has(c.parentId)) {
        nodes.push({ parent: c, subcategories: [] });
      }
    }
  }

  return nodes;
}

export function getCategoryDescendantIds(
  categories: Category[],
  categoryId: string
): string[] {
  const ids = [categoryId];
  for (const c of categories) {
    if (c.parentId === categoryId) {
      ids.push(c.id);
    }
  }
  return ids;
}

export function matchesCategoryFilter(
  productCategoryId: string,
  selectedCategoryId: string,
  categoriesOrMap: Category[] | Map<string, Category>
): boolean {
  if (selectedCategoryId === 'all') return true;
  if (productCategoryId === selectedCategoryId) return true;
  const prodCategory = Array.isArray(categoriesOrMap)
    ? categoriesOrMap.find((c) => c.id === productCategoryId)
    : categoriesOrMap.get(productCategoryId);
  return prodCategory?.parentId === selectedCategoryId;
}

export interface CategoryDisplayInfo {
  category: Category | null;
  parent: Category | null;
  subcategory: Category | null;
  label: string;
  fullLabel: string;
  searchText: string;
}

export function getCategoryDisplayInfo(
  categoryId: string,
  categoryMap: Map<string, Category>
): CategoryDisplayInfo {
  const cat = categoryMap.get(categoryId) ?? null;
  if (!cat) {
    return {
      category: null,
      parent: null,
      subcategory: null,
      label: '',
      fullLabel: '',
      searchText: '',
    };
  }
  if (cat.parentId) {
    const parent = categoryMap.get(cat.parentId) ?? null;
    if (parent) {
      return {
        category: cat,
        parent,
        subcategory: cat,
        label: cat.name,
        fullLabel: `${parent.name} › ${cat.name}`,
        searchText: `${parent.name} ${cat.name}`,
      };
    }
  }
  return {
    category: cat,
    parent: cat,
    subcategory: null,
    label: cat.name,
    fullLabel: cat.name,
    searchText: cat.name,
  };
}

export interface CategoryDeleteCheck {
  allowed: boolean;
  reason?: 'has_subcategories' | 'has_products';
  subcategoryCount: number;
  productCount: number;
}

export function canDeleteCategory(
  categoryId: string,
  categories: Category[],
  products: Array<{ categoryId: string }>
): CategoryDeleteCheck {
  const subcategoryCount = categories.filter((c) => c.parentId === categoryId).length;
  const productCount = products.filter((p) => p.categoryId === categoryId).length;
  if (subcategoryCount > 0) {
    return {
      allowed: false,
      reason: 'has_subcategories',
      subcategoryCount,
      productCount,
    };
  }
  if (productCount > 0) {
    return {
      allowed: false,
      reason: 'has_products',
      subcategoryCount,
      productCount,
    };
  }
  return {
    allowed: true,
    subcategoryCount: 0,
    productCount: 0,
  };
}

export interface CategoryDeleteBlockers<T extends { categoryId: string }> {
  subcategories: Category[];
  products: T[];
  canDelete: boolean;
}

export function getCategoryDeleteBlockers<T extends { categoryId: string }>(
  categoryId: string,
  categories: Category[],
  products: T[]
): CategoryDeleteBlockers<T> {
  const subcategories = categories.filter((c) => c.parentId === categoryId);
  const directProducts = products.filter((p) => p.categoryId === categoryId);
  return {
    subcategories,
    products: directProducts,
    canDelete: subcategories.length === 0 && directProducts.length === 0,
  };
}

export function getValidMoveTargetCategories(
  categoryId: string,
  categories: Category[]
): Category[] {
  const excludedIds = new Set(getCategoryDescendantIds(categories, categoryId));
  return categories.filter((c) => !excludedIds.has(c.id));
}

export interface CategoryCascadeReservedBlocker {
  productId: string;
  productName: string;
  reserved: number;
}

export interface CategoryCascadePromoUpdate {
  promoId: string;
  promoName: string;
  removedProductIds: string[];
  nextProductIds: string[];
}

export interface CategoryCascadeInventoryLike {
  productId: string;
  reserved: number;
  colorVariants?: Array<{ reserved: number }>;
}

export interface CategoryCascadePromoLike {
  id: string;
  name: string;
  productIds: string[];
}

export interface CategoryCascadeProductLike {
  id: string;
  name: string;
  categoryId: string;
  featured?: boolean;
}

export interface CategoryCascadeDeletePlan<TProduct extends CategoryCascadeProductLike> {
  targetCategory: Category | null;
  categoryIds: string[];
  subcategories: Category[];
  products: TProduct[];
  inventoryProductIds: string[];
  reservedBlockers: CategoryCascadeReservedBlocker[];
  affectedPromos: CategoryCascadePromoUpdate[];
  featuredProductIds: string[];
  canDelete: boolean;
}

export function getReservedQuantity(
  item: CategoryCascadeInventoryLike | undefined
): number {
  if (!item) return 0;
  const topReserved = Number.isFinite(item.reserved) ? Math.max(0, item.reserved) : 0;
  const variantsReserved = Array.isArray(item.colorVariants)
    ? item.colorVariants.reduce(
        (sum, v) => sum + (Number.isFinite(v.reserved) ? Math.max(0, v.reserved) : 0),
        0
      )
    : 0;
  return Math.max(topReserved, variantsReserved);
}

export function buildCategoryCascadeDeletePlan<TProduct extends CategoryCascadeProductLike>(
  categoryId: string,
  categories: Category[],
  products: TProduct[],
  inventory: CategoryCascadeInventoryLike[],
  promos: CategoryCascadePromoLike[]
): CategoryCascadeDeletePlan<TProduct> {
  const targetCategory = categories.find((c) => c.id === categoryId) ?? null;
  if (!targetCategory) {
    return {
      targetCategory: null,
      categoryIds: [],
      subcategories: [],
      products: [],
      inventoryProductIds: [],
      reservedBlockers: [],
      affectedPromos: [],
      featuredProductIds: [],
      canDelete: false,
    };
  }

  const subcategories = categories.filter((c) => c.parentId === categoryId);
  const categoryIds = [categoryId, ...subcategories.map((s) => s.id)];
  const categoryIdSet = new Set(categoryIds);

  const cascadeProducts = products.filter((p) => categoryIdSet.has(p.categoryId));
  const productIdSet = new Set(cascadeProducts.map((p) => p.id));

  const invByProductId = new Map<string, CategoryCascadeInventoryLike>();
  for (const inv of inventory) {
    invByProductId.set(inv.productId, inv);
  }

  const inventoryProductIds: string[] = [];
  const reservedBlockers: CategoryCascadeReservedBlocker[] = [];
  const featuredProductIds: string[] = [];

  for (const prod of cascadeProducts) {
    const inv = invByProductId.get(prod.id);
    if (inv) {
      inventoryProductIds.push(prod.id);
      const reserved = getReservedQuantity(inv);
      if (reserved > 0) {
        reservedBlockers.push({
          productId: prod.id,
          productName: prod.name,
          reserved,
        });
      }
    }
    if (prod.featured) {
      featuredProductIds.push(prod.id);
    }
  }

  const affectedPromos: CategoryCascadePromoUpdate[] = [];
  for (const promo of promos) {
    const removedProductIds = promo.productIds.filter((pid) => productIdSet.has(pid));
    if (removedProductIds.length > 0) {
      affectedPromos.push({
        promoId: promo.id,
        promoName: promo.name,
        removedProductIds,
        nextProductIds: promo.productIds.filter((pid) => !productIdSet.has(pid)),
      });
    }
  }

  return {
    targetCategory,
    categoryIds,
    subcategories,
    products: cascadeProducts,
    inventoryProductIds,
    reservedBlockers,
    affectedPromos,
    featuredProductIds,
    canDelete: reservedBlockers.length === 0,
  };
}

export function splitCategorySelection(
  categoryId: string,
  categories: Category[]
): { parentCategoryId: string; subcategoryId: string } {
  if (!categoryId) return { parentCategoryId: '', subcategoryId: '' };
  const target = categories.find((c) => c.id === categoryId);
  if (!target) return { parentCategoryId: '', subcategoryId: '' };
  if (target.parentId && categories.some((c) => c.id === target.parentId && !c.parentId)) {
    return { parentCategoryId: target.parentId, subcategoryId: target.id };
  }
  return { parentCategoryId: target.id, subcategoryId: '' };
}
