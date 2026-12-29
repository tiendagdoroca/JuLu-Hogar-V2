import assert from 'node:assert/strict';
import test from 'node:test';
import {
  cleanBrandValue,
  cleanModelValue,
  extractUniqueBrands,
  filterCatalogSpecs,
  getBrandsForCategory,
  matchesBrandFilter,
  matchesProductSearch,
  pruneSelectedBrands,
  resolveCanonicalBrand,
} from './brands';
import type { Category } from '../types/store';

function buildCategoryMap(list: Category[]): Map<string, Category> {
  const map = new Map<string, Category>();
  for (const c of list) map.set(c.id, c);
  return map;
}

const CATEGORIES: Category[] = [
  { id: 'cat_cocina', name: 'Cocina', slug: 'cocina', order: 0, active: true },
  { id: 'sub_licuadoras', name: 'Licuadoras', slug: 'licuadoras', order: 0, active: true, parentId: 'cat_cocina' },
  { id: 'cat_playa', name: 'Playa', slug: 'playa', order: 1, active: true },
  { id: 'sub_conservadoras', name: 'Conservadoras', slug: 'conservadoras', order: 0, active: true, parentId: 'cat_playa' },
];

test('cleanBrandValue and cleanModelValue trim, collapse extra whitespace, and enforce max length', () => {
  assert.equal(cleanBrandValue('  Black   Decker  '), 'Black Decker');
  assert.equal(cleanModelValue('  FS-45  Pro '), 'FS-45 Pro');
  assert.equal(cleanBrandValue(undefined), '');
  assert.equal(cleanBrandValue('A'.repeat(120)).length, 80);
});

test('extractUniqueBrands deduplicates by case and whitespace without altering casing needlessly', () => {
  const products = [
    { brand: '  Gemplast  ' },
    { brand: 'gemplast' },
    { brand: 'Gemplast' },
    { brand: 'LUO' },
    { brand: 'luo  ' },
    { brand: 'Atma' },
    { brand: '' },
    {},
  ];
  assert.deepEqual(extractUniqueBrands(products), ['Atma', 'Gemplast', 'LUO']);
});

test('resolveCanonicalBrand reuses existing canonical spelling when differing only by case/spaces', () => {
  const existing = ['Atma', 'Gemplast', 'Philips'];
  assert.equal(resolveCanonicalBrand('  gemplast ', existing), 'Gemplast');
  assert.equal(resolveCanonicalBrand('Oster ', existing), 'Oster');
  assert.equal(resolveCanonicalBrand('   ', existing), '');
});

test('getBrandsForCategory scopes brands to selected root or subcategory and prunes stale picks', () => {
  const categoryMap = buildCategoryMap(CATEGORIES);
  const products = [
    { categoryId: 'sub_licuadoras', brand: 'Philips' },
    { categoryId: 'cat_cocina', brand: 'Atma' },
    { categoryId: 'sub_conservadoras', brand: 'Gemplast' },
    { categoryId: 'sub_conservadoras', brand: 'gemplast ' },
  ];

  assert.deepEqual(getBrandsForCategory(products, 'all', categoryMap), ['Atma', 'Gemplast', 'Philips']);
  assert.deepEqual(getBrandsForCategory(products, 'cat_cocina', categoryMap), ['Atma', 'Philips']);
  assert.deepEqual(getBrandsForCategory(products, 'sub_conservadoras', categoryMap), ['Gemplast']);

  assert.deepEqual(
    pruneSelectedBrands(['gemplast', 'Philips'], ['Atma', 'Philips']),
    ['Philips']
  );
  assert.equal(matchesBrandFilter('  gemplast ', ['Gemplast']), true);
  assert.equal(matchesBrandFilter(undefined, ['Gemplast']), false);
});

test('matchesProductSearch matches brand and model in addition to name and category', () => {
  const categoryMap = buildCategoryMap(CATEGORIES);
  const product = {
    name: 'Conservadora Térmica 34L',
    brand: 'Gemplast',
    model: 'GT-3400',
    description: 'Ideal camping',
    badge: 'Nuevo',
    categoryId: 'sub_conservadoras',
  };

  assert.equal(matchesProductSearch(product, 'gemp', categoryMap), true);
  assert.equal(matchesProductSearch(product, 'gt-3400', categoryMap), true);
  assert.equal(matchesProductSearch(product, 'playa', categoryMap), true);
  assert.equal(matchesProductSearch(product, 'atma', categoryMap), false);
});

test('filterCatalogSpecs removes Marca and Modelo entries so ProductDetailPage does not duplicate them', () => {
  const specs = [
    { label: 'Marca', value: 'Gemplast' },
    { label: 'modelo:', value: 'GT-3400' },
    { label: 'Capacidad', value: '34 L' },
    { label: 'Origen', value: 'Argentina' },
    { label: 'Peso', value: '   ' },
  ];
  assert.deepEqual(filterCatalogSpecs(specs), [
    { label: 'Capacidad', value: '34 L' },
    { label: 'Origen', value: 'Argentina' },
  ]);
});
