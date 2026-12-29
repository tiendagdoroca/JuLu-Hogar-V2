import test from 'node:test';
import assert from 'node:assert/strict';
import {
  clampImageIndex,
  isLightSwatchHex,
  partitionColorVariants,
  resolveProductColorHex,
  resolveVariantCircleColor,
  sanitizeColorName,
} from './colorVariants';
import { PRODUCT_COLOR_HEX, PRODUCT_COLOR_OPTIONS } from '../types/store';

test('partitionColorVariants shows all variants when 4 or fewer', () => {
  for (const size of [0, 1, 2, 3, 4]) {
    const items = Array.from({ length: size }, (_, i) => `c${i}`);
    const result = partitionColorVariants(items);
    assert.equal(result.visible.length, size);
    assert.equal(result.overflow.length, 0);
    assert.deepEqual(
      result.visible.map((v) => v.index),
      items.map((_, i) => i)
    );
  }
});

test('partitionColorVariants keeps first 3 and puts rest in overflow when 5 or more', () => {
  const items = ['Rojo', 'Azul', 'Gris', 'Negro', 'Blanco', 'Verde'];
  const result = partitionColorVariants(items);
  assert.deepEqual(
    result.visible.map((v) => ({ name: v.variant, index: v.index })),
    [
      { name: 'Rojo', index: 0 },
      { name: 'Azul', index: 1 },
      { name: 'Gris', index: 2 },
    ]
  );
  assert.deepEqual(
    result.overflow.map((v) => ({ name: v.variant, index: v.index })),
    [
      { name: 'Negro', index: 3 },
      { name: 'Blanco', index: 4 },
      { name: 'Verde', index: 5 },
    ]
  );
});

test('clampImageIndex preserves valid index and clamps to last photo when shorter', () => {
  assert.equal(clampImageIndex(0, 0), 0);
  assert.equal(clampImageIndex(2, 0), 0);
  assert.equal(clampImageIndex(-1, 3), 0);
  assert.equal(clampImageIndex(1, 3), 1);
  assert.equal(clampImageIndex(2, 3), 2);
  assert.equal(clampImageIndex(3, 2), 1);
  assert.equal(clampImageIndex(4, 1), 0);
});

test('PRODUCT_COLOR_OPTIONS preserves original 9 colors and adds all 18 new colors with valid hexes', () => {
  const expected = [
    'Negro',
    'Blanco',
    'Gris',
    'Azul',
    'Rojo',
    'Rosa',
    'Verde',
    'Marrón',
    'Beige',
    'Amarillo',
    'Naranja',
    'Celeste',
    'Azul marino',
    'Turquesa',
    'Verde claro',
    'Verde oliva',
    'Violeta',
    'Lila',
    'Fucsia',
    'Bordó',
    'Coral',
    'Crema',
    'Gris oscuro',
    'Dorado',
    'Plateado',
    'Cobre',
    'Transparente',
  ] as const;
  assert.deepEqual([...PRODUCT_COLOR_OPTIONS], [...expected]);
  for (const name of expected) {
    assert.match(PRODUCT_COLOR_HEX[name], /^#[0-9A-F]{6}$/i);
  }
});

test('resolveProductColorHex resolves custom hex first, then preset lookup, with accent/case folding', () => {
  assert.equal(resolveProductColorHex('Otro', '#34d399'), '#34D399');
  assert.equal(resolveProductColorHex('Amarillo'), PRODUCT_COLOR_HEX.Amarillo);
  assert.equal(resolveProductColorHex('bordo'), PRODUCT_COLOR_HEX['Bordó']);
  assert.equal(resolveProductColorHex('azul marino'), PRODUCT_COLOR_HEX['Azul marino']);
  assert.equal(resolveProductColorHex('Salmón raro'), undefined);
  assert.equal(sanitizeColorName('  Verde   agua extra largo demasiado  '), 'Verde agua extra largo d');
  assert.equal(isLightSwatchHex(PRODUCT_COLOR_HEX.Amarillo), true);
  assert.equal(isLightSwatchHex(PRODUCT_COLOR_HEX['Azul marino']), false);
});

test('resolveVariantCircleColor uses product themeColor for default variant and variant hex or preset when switched', () => {
  assert.equal(resolveVariantCircleColor('#2C3E2E', null, 0), '#2C3E2E');
  assert.equal(resolveVariantCircleColor('#2C3E2E', 'Azul', 0), '#2C3E2E');
  assert.equal(resolveVariantCircleColor('#2C3E2E', 'Rojo', 1), '#DC2626');
  assert.equal(resolveVariantCircleColor('#2C3E2E', ' negro ', 2), '#161816');
  assert.equal(resolveVariantCircleColor('#2C3E2E', 'TurquesaCustom', 1), '#2C3E2E');
  assert.equal(resolveVariantCircleColor('#2C3E2E', 'Verde agua', 1, '#34d399'), '#34D399');
});
