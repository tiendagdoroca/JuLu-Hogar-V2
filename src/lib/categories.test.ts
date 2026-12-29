import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  buildCategoryCascadeDeletePlan,
  buildCategoryMap,
  buildCategoryTree,
  canDeleteCategory,
  getCategoryDeleteBlockers,
  getCategoryDescendantIds,
  getCategoryDisplayInfo,
  getRootCategories,
  getSubcategories,
  getValidMoveTargetCategories,
  matchesCategoryFilter,
  splitCategorySelection,
} from './categories.ts';
import type { Category } from '../types/store.ts';

const SAMPLE_CATEGORIES: Category[] = [
  { id: 'cat-clima', name: 'Climatización', slug: 'climatizacion', order: 0, active: true },
  {
    id: 'sub-vent-pie',
    name: 'Ventiladores de pie',
    slug: 'ventiladores-de-pie',
    order: 0,
    active: true,
    parentId: 'cat-clima',
  },
  {
    id: 'sub-estufas',
    name: 'Estufas',
    slug: 'estufas',
    order: 1,
    active: true,
    parentId: 'cat-clima',
  },
  { id: 'cat-cocina', name: 'Cocina', slug: 'cocina', order: 1, active: true },
  { id: 'cat-vacia', name: 'Bazar', slug: 'bazar', order: 2, active: true },
];

describe('Single-level category hierarchy helpers', () => {
  it('separates root categories and nested subcategories', () => {
    assert.deepEqual(
      getRootCategories(SAMPLE_CATEGORIES).map((c) => c.id),
      ['cat-clima', 'cat-cocina', 'cat-vacia']
    );
    assert.deepEqual(
      getSubcategories(SAMPLE_CATEGORIES, 'cat-clima').map((c) => c.id),
      ['sub-vent-pie', 'sub-estufas']
    );
    assert.deepEqual(getSubcategories(SAMPLE_CATEGORIES, 'cat-cocina'), []);
  });

  it('builds grouped category tree and computes descendants', () => {
    const tree = buildCategoryTree(SAMPLE_CATEGORIES);
    assert.equal(tree.length, 3);
    assert.equal(tree[0].parent.id, 'cat-clima');
    assert.deepEqual(
      tree[0].subcategories.map((s) => s.id),
      ['sub-vent-pie', 'sub-estufas']
    );
    assert.deepEqual(
      getCategoryDescendantIds(SAMPLE_CATEGORIES, 'cat-clima'),
      ['cat-clima', 'sub-vent-pie', 'sub-estufas']
    );
  });

  it('matches parent category filter for direct products and all subcategory products', () => {
    const map = buildCategoryMap(SAMPLE_CATEGORIES);
    assert.equal(matchesCategoryFilter('cat-clima', 'cat-clima', map), true);
    assert.equal(matchesCategoryFilter('sub-vent-pie', 'cat-clima', map), true);
    assert.equal(matchesCategoryFilter('sub-estufas', 'cat-clima', map), true);
    assert.equal(matchesCategoryFilter('cat-cocina', 'cat-clima', map), false);

    // Filtering by a specific subcategory only includes that subcategory
    assert.equal(matchesCategoryFilter('sub-vent-pie', 'sub-vent-pie', map), true);
    assert.equal(matchesCategoryFilter('sub-estufas', 'sub-vent-pie', map), false);
    assert.equal(matchesCategoryFilter('cat-clima', 'sub-vent-pie', map), false);
  });

  it('builds display labels and search text including parent + subcategory names', () => {
    const map = buildCategoryMap(SAMPLE_CATEGORIES);
    const subInfo = getCategoryDisplayInfo('sub-vent-pie', map);
    assert.equal(subInfo.fullLabel, 'Climatización › Ventiladores de pie');
    assert.equal(subInfo.searchText, 'Climatización Ventiladores de pie');

    const rootInfo = getCategoryDisplayInfo('cat-cocina', map);
    assert.equal(rootInfo.fullLabel, 'Cocina');
  });

  it('prevents deleting categories with subcategories or assigned products', () => {
    const products = [{ categoryId: 'cat-cocina' }];
    const withSubs = canDeleteCategory('cat-clima', SAMPLE_CATEGORIES, products);
    assert.equal(withSubs.allowed, false);
    assert.equal(withSubs.reason, 'has_subcategories');

    const withProds = canDeleteCategory('cat-cocina', SAMPLE_CATEGORIES, products);
    assert.equal(withProds.allowed, false);
    assert.equal(withProds.reason, 'has_products');

    const cleanLeaf = canDeleteCategory('sub-vent-pie', SAMPLE_CATEGORIES, products);
    assert.equal(cleanLeaf.allowed, true);

    const cleanRoot = canDeleteCategory('cat-vacia', SAMPLE_CATEGORIES, products);
    assert.equal(cleanRoot.allowed, true);
  });

  it('splits existing product categoryId into principal and optional subcategory', () => {
    assert.deepEqual(splitCategorySelection('sub-estufas', SAMPLE_CATEGORIES), {
      parentCategoryId: 'cat-clima',
      subcategoryId: 'sub-estufas',
    });
    assert.deepEqual(splitCategorySelection('cat-cocina', SAMPLE_CATEGORIES), {
      parentCategoryId: 'cat-cocina',
      subcategoryId: '',
    });
  });

  it('lists subcategories and direct products blocking deletion', () => {
    const products = [
      { id: 'p1', categoryId: 'cat-clima', name: 'Aire' },
      { id: 'p2', categoryId: 'sub-vent-pie', name: 'Ventilador' },
      { id: 'p3', categoryId: 'cat-cocina', name: 'Licuadora' },
    ];

    const rootBlockers = getCategoryDeleteBlockers('cat-clima', SAMPLE_CATEGORIES, products);
    assert.equal(rootBlockers.canDelete, false);
    assert.deepEqual(
      rootBlockers.subcategories.map((c) => c.id),
      ['sub-vent-pie', 'sub-estufas']
    );
    assert.deepEqual(
      rootBlockers.products.map((p) => p.id),
      ['p1']
    );

    const subBlockers = getCategoryDeleteBlockers('sub-vent-pie', SAMPLE_CATEGORIES, products);
    assert.equal(subBlockers.canDelete, false);
    assert.deepEqual(subBlockers.subcategories, []);
    assert.deepEqual(
      subBlockers.products.map((p) => p.id),
      ['p2']
    );

    const emptyBlockers = getCategoryDeleteBlockers('cat-vacia', SAMPLE_CATEGORIES, products);
    assert.equal(emptyBlockers.canDelete, true);
    assert.deepEqual(emptyBlockers.subcategories, []);
    assert.deepEqual(emptyBlockers.products, []);
  });

  it('excludes the category and its descendants from valid move destinations', () => {
    assert.deepEqual(
      getValidMoveTargetCategories('cat-clima', SAMPLE_CATEGORIES).map((c) => c.id),
      ['cat-cocina', 'cat-vacia']
    );

    // Deleting a subcategory allows moving its products back to the parent root
    assert.deepEqual(
      getValidMoveTargetCategories('sub-vent-pie', SAMPLE_CATEGORIES).map((c) => c.id),
      ['cat-clima', 'sub-estufas', 'cat-cocina', 'cat-vacia']
    );

    // Single remaining category has no valid move targets
    assert.deepEqual(
      getValidMoveTargetCategories('only-cat', [
        { id: 'only-cat', name: 'Única', slug: 'unica', order: 0, active: true },
      ]),
      []
    );
  });

  it('builds cascade delete plan including subcategories, products, inventory, promos, and featured flag', () => {
    const products = [
      { id: 'p1', name: 'Aire', categoryId: 'cat-clima', featured: true },
      { id: 'p2', name: 'Ventilador', categoryId: 'sub-vent-pie', featured: false },
      { id: 'p3', name: 'Licuadora', categoryId: 'cat-cocina', featured: false },
    ];
    const inventory = [
      { productId: 'p1', reserved: 0 },
      { productId: 'p2', reserved: 0, colorVariants: [{ reserved: 0 }] },
      { productId: 'p3', reserved: 5 },
    ];
    const promos = [
      { id: 'pr1', name: 'Verano', productIds: ['p1', 'p2', 'p3'] },
      { id: 'pr2', name: 'Cocina', productIds: ['p3'] },
    ];

    const plan = buildCategoryCascadeDeletePlan(
      'cat-clima',
      SAMPLE_CATEGORIES,
      products,
      inventory,
      promos
    );
    assert.equal(plan.canDelete, true);
    assert.deepEqual(plan.categoryIds, ['cat-clima', 'sub-vent-pie', 'sub-estufas']);
    assert.deepEqual(
      plan.subcategories.map((c) => c.id),
      ['sub-vent-pie', 'sub-estufas']
    );
    assert.deepEqual(
      plan.products.map((p) => p.id),
      ['p1', 'p2']
    );
    assert.deepEqual(plan.inventoryProductIds, ['p1', 'p2']);
    assert.deepEqual(plan.featuredProductIds, ['p1']);
    assert.deepEqual(plan.reservedBlockers, []);
    assert.deepEqual(plan.affectedPromos, [
      {
        promoId: 'pr1',
        promoName: 'Verano',
        removedProductIds: ['p1', 'p2'],
        nextProductIds: ['p3'],
      },
    ]);
  });

  it('blocks cascade delete when any product has reserved > 0 (top-level or color variant)', () => {
    const products = [
      { id: 'p1', name: 'Aire Split', categoryId: 'cat-clima' },
      { id: 'p2', name: 'Ventilador Turbo', categoryId: 'sub-vent-pie' },
    ];
    const inventory = [
      { productId: 'p1', reserved: 0 },
      { productId: 'p2', reserved: 0, colorVariants: [{ reserved: 2 }, { reserved: 1 }] },
    ];

    const plan = buildCategoryCascadeDeletePlan(
      'cat-clima',
      SAMPLE_CATEGORIES,
      products,
      inventory,
      []
    );
    assert.equal(plan.canDelete, false);
    assert.deepEqual(plan.reservedBlockers, [
      { productId: 'p2', productName: 'Ventilador Turbo', reserved: 3 },
    ]);

    const subPlan = buildCategoryCascadeDeletePlan(
      'sub-vent-pie',
      SAMPLE_CATEGORIES,
      products,
      inventory,
      []
    );
    assert.equal(subPlan.canDelete, false);
    assert.equal(subPlan.categoryIds.length, 1);
    assert.deepEqual(subPlan.reservedBlockers, [
      { productId: 'p2', productName: 'Ventilador Turbo', reserved: 3 },
    ]);
  });
});
