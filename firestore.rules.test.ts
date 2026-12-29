import assert from 'node:assert/strict';
import fs from 'node:fs';
import { describe, it } from 'node:test';

const rules = fs.readFileSync('firestore.rules', 'utf8');

describe('Firestore security rules static & policy invariants', () => {
  it('uses rules_version 2 and default-deny catch-all', () => {
    assert.match(rules, /rules_version\s*=\s*'2';/);
    assert.match(rules, /match\s+\/\{document=\*\*\}\s*\{\s*allow\s+read,\s*write:\s*if\s+false;\s*\}/);
  });

  it('authorizes ONLY verified lisandrogabrielklu2@gmail.com and honors revoked role claims', () => {
    assert.match(rules, /request\.auth\.token\.email\s*==\s*'lisandrogabrielklu2@gmail\.com'/);
    assert.match(rules, /request\.auth\.token\.email_verified\s*==\s*true/);
    assert.match(rules, /!\('role'\s+in\s+request\.auth\.token\)\s*\|\|\s*request\.auth\.token\.role\s*==\s*'admin'/);
    assert.equal(rules.includes('brdropshippingmisiones@gmail.com'), false);
  });

  it('declares all 10 required collections', () => {
    for (const col of [
      'users',
      'products',
      'categories',
      'shippingZones',
      'orders',
      'carts',
      'inventory',
      'promos',
      'coupons',
      'settings',
    ]) {
      assert.match(rules, new RegExp(`match\\s+\\/${col}\\/\\{[^}]+\\}`), `missing match rule for ${col}`);
    }
  });

  it('blocks customer role self-escalation and cross-tenant user listing', () => {
    const usersBlock = rules.slice(rules.indexOf('match /users/{uid}'), rules.indexOf('match /products/{productId}'));
    assert.match(usersBlock, /allow list:\s*if isAdmin\(\);/);
    assert.match(usersBlock, /incoming\(\)\.role\s*==\s*existing\(\)\.role/);
    assert.match(usersBlock, /incoming\(\)\.email\s*==\s*existing\(\)\.email/);
    assert.match(usersBlock, /incoming\(\)\.uid\s*==\s*existing\(\)\.uid/);
    assert.match(usersBlock, /!\s*isAdmin\(\)\s*&&\s*incoming\(\)\.role\s*==\s*'customer'/);
  });

  it('isolates orders by owner or admin and enforces total math, server timestamps, and terminal states', () => {
    const ordersBlock = rules.slice(rules.indexOf('match /orders/{orderId}'), rules.indexOf('match /carts/{uid}'));
    assert.match(ordersBlock, /allow get:.*resource\.data\.userId\s*==\s*request\.auth\.uid/);
    assert.match(ordersBlock, /allow list:.*resource\.data\.userId\s*==\s*request\.auth\.uid/);
    assert.match(ordersBlock, /request\.resource\.data\.status\s*==\s*'pending'/);
    assert.match(ordersBlock, /request\.resource\.data\.createdAt\s*==\s*request\.time/);
    assert.match(ordersBlock, /request\.resource\.data\.updatedAt\s*==\s*request\.time/);
    assert.match(ordersBlock, /resource\.data\.status\s*==\s*'pending'/);
    assert.match(ordersBlock, /request\.resource\.data\.status\s*==\s*'cancelled'/);
    assert.match(ordersBlock, /isValidAdminOrderTransition\(resource\.data\.status,\s*request\.resource\.data\.status\)/);
    assert.match(ordersBlock, /allow delete:\s*if false;/);
    assert.match(rules, /item\.lineTotal\s*==\s*item\.unitPrice\s*\*\s*item\.qty/);
    assert.match(rules, /data\.couponCode\.size\(\)\s*>\s*0\s*\|\|\s*data\.discountAmount\s*==\s*0/);
    assert.match(rules, /data\.total\s*==\s*data\.subtotal\s*-\s*data\.discountAmount\s*\+\s*data\.shippingCost/);
  });

  it('isolates carts strictly to owner and denies listing', () => {
    const cartsBlock = rules.slice(rules.indexOf('match /carts/{uid}'), rules.indexOf('match /inventory/{productId}'));
    assert.match(cartsBlock, /allow get:\s*if isValidId\(uid\) && isOwner\(uid\);/);
    assert.match(cartsBlock, /allow list:\s*if false;/);
    assert.match(cartsBlock, /incoming\(\)\.updatedAt\s*==\s*request\.time/);
  });

  it('restricts inventory strictly to verified admin', () => {
    const invBlock = rules.slice(rules.indexOf('match /inventory/{productId}'), rules.indexOf('match /promos/{promoId}'));
    assert.match(invBlock, /allow get:\s*if isAdmin\(\)/);
    assert.match(invBlock, /allow list:\s*if isAdmin\(\)/);
    assert.match(invBlock, /allow create:\s*if isAdmin\(\)/);
    assert.match(invBlock, /allow update:\s*if isAdmin\(\)/);
    assert.match(invBlock, /allow delete:\s*if isAdmin\(\)/);
    assert.match(rules, /data\.reserved\s*<=\s*data\.stock/);
  });

  it('exposes only availableStock on products and enforces inventoryState=none on order create', () => {
    const productsBlock = rules.slice(rules.indexOf('match /products/{productId}'), rules.indexOf('match /categories/{categoryId}'));
    assert.match(productsBlock, /'availableStock'/);
    assert.match(rules, /data\.availableStock\s*>=\s*0/);
    const ordersBlock = rules.slice(rules.indexOf('match /orders/{orderId}'), rules.indexOf('match /carts/{uid}'));
    assert.match(ordersBlock, /request\.resource\.data\.inventoryState\s*==\s*'none'/);
    assert.match(ordersBlock, /hasOnly\(\['status',\s*'updatedAt'\]\)/);
    assert.match(ordersBlock, /hasOnly\(\['status',\s*'inventoryState',\s*'adminNotes',\s*'statusMessage',\s*'updatedAt'\]\)/);
  });

  it('protects settings deletion, validates carrier toggles, and keeps public read scoped to settings/store', () => {
    const settingsBlock = rules.slice(rules.indexOf('match /settings/{settingId}'));
    assert.match(settingsBlock, /settingId\s*==\s*'store'/);
    assert.match(settingsBlock, /allow list:\s*if isAdmin\(\)/);
    assert.match(settingsBlock, /allow delete:\s*if false;/);
    assert.match(rules, /'correoEnabled'/);
    assert.match(rules, /'andreaniEnabled'/);
  });

  it('allows single-level category parentId and checks existing non-nested parent', () => {
    const catBlock = rules.slice(
      rules.indexOf('match /categories/{categoryId}'),
      rules.indexOf('match /orders/{orderId}')
    );
    assert.match(rules, /function isValidParentCategory\(parentId\)/);
    assert.match(rules, /'parentId'\s+in\s+get\(/);
    assert.match(catBlock, /'parentId'/);
    assert.match(catBlock, /isValidParentCategory\(incoming\(\)\.parentId\)/);
  });

  it('allows all expanded and custom product colors plus optional variant hex without nested product loops', () => {
    const colorVariantFn = rules.slice(
      rules.indexOf('function isValidColorVariantEntry(entry)'),
      rules.indexOf('function isValidSpecEntry(entry)')
    );
    const productFn = rules.slice(
      rules.indexOf('function isValidProduct(data)'),
      rules.indexOf('/* ==================== CATEGORIES ==================== */')
    );
    assert.match(colorVariantFn, /hasOnly\(\['color',\s*'stock',\s*'images',\s*'hex'\]\)/);
    assert.match(colorVariantFn, /isValidHexColor\(entry\.hex\)/);
    assert.match(productFn, /data\.colors\.size\(\)\s*<=\s*50/);
    assert.equal(productFn.includes('isValidColorVariantEntry'), false);
  });

  it('protects shippingZones and sellerPickup and restricts new orders to Misiones without coordinar', () => {
    const zonesBlock = rules.slice(
      rules.indexOf('match /shippingZones/{zoneId}'),
      rules.indexOf('match /orders/{orderId}')
    );
    assert.match(zonesBlock, /allow get:\s*if isValidId\(zoneId\)\s*&&\s*\(isAdmin\(\)\s*\|\|\s*resource\.data\.active == true\);/);
    assert.match(zonesBlock, /allow list:\s*if isAdmin\(\)\s*\|\|\s*resource\.data\.active == true;/);
    assert.match(zonesBlock, /allow create:\s*if isAdmin\(\)/);
    assert.match(zonesBlock, /allow update:\s*if isAdmin\(\)/);
    assert.match(zonesBlock, /allow delete:\s*if isAdmin\(\)\s*&&\s*isValidId\(zoneId\);/);

    assert.match(rules, /function isValidShippingZone\(data\)/);
    assert.match(rules, /data\.cost is int && data\.cost >= 0 && data\.cost <= 10000000/);

    const settingsBlock = rules.slice(rules.indexOf('match /settings/{settingId}'));
    assert.match(rules, /function isValidSellerPickup\(p\)/);
    assert.match(settingsBlock, /'sellerPickup'/);

    const shippingMethodFn = rules.slice(
      rules.indexOf('function isValidShippingMethod(method)'),
      rules.indexOf('function isValidOrderItem(item)')
    );
    assert.match(shippingMethodFn, /'envioZona'/);
    assert.match(shippingMethodFn, /'retiroVendedor'/);

    const ordersBlock = rules.slice(
      rules.indexOf('match /orders/{orderId}'),
      rules.indexOf('match /carts/{uid}')
    );
    const createPart = ordersBlock.slice(0, ordersBlock.indexOf('allow update:'));
    const updatePart = ordersBlock.slice(ordersBlock.indexOf('allow update:'));
    assert.match(createPart, /isValidNewOrderDelivery\(request\.resource\.data\)/);
    assert.equal(updatePart.includes('isValidNewOrderDelivery'), false);

    assert.match(rules, /data\.shippingMethod != 'coordinar'/);
    assert.match(rules, /data\.shipping\.province == 'Misiones'/);
    assert.match(rules, /get\(settingsPath\)\.data\.correoEnabled != false/);
    assert.match(rules, /get\(settingsPath\)\.data\.andreaniEnabled != false/);
    assert.match(rules, /get\(settingsPath\)\.data\.sellerPickup\.enabled == true/);
    assert.match(rules, /s\.pickupAddress == get\(settingsPath\)\.data\.sellerPickup\.address/);
    assert.match(rules, /s\.mapsUrl == get\(settingsPath\)\.data\.sellerPickup\.mapsUrl/);
    assert.match(rules, /s\.city == get\(\/databases\/\$\(database\)\/documents\/shippingZones\/\$\(s\.shippingZoneId\)\)\.data\.name/);
    assert.match(rules, /s\.shippingZoneName == get\(\/databases\/\$\(database\)\/documents\/shippingZones\/\$\(s\.shippingZoneId\)\)\.data\.name/);
    assert.match(rules, /data\.shippingCost == get\(\/databases\/\$\(database\)\/documents\/shippingZones\/\$\(s\.shippingZoneId\)\)\.data\.cost/);

    const mapsMatch = rules.match(/function isValidGoogleMapsUrl\(url\)[\s\S]*?url\.matches\('([^']+)'\)/);
    assert.ok(mapsMatch, 'missing isValidGoogleMapsUrl regex');
    const mapsRegex = new RegExp(mapsMatch[1].replace(/\\\\/g, '\\'));
    assert.equal(mapsRegex.test('https://www.google.com/maps/place/Posadas'), true);
    assert.equal(mapsRegex.test('https://google.com.ar/maps?q=1'), true);
    assert.equal(mapsRegex.test('https://maps.google.com/?q=Posadas'), true);
    assert.equal(mapsRegex.test('https://maps.app.goo.gl/abc123'), true);
    assert.equal(mapsRegex.test('https://goo.gl/maps/abc123'), true);
    assert.equal(mapsRegex.test('http://maps.google.com/?q=Posadas'), false);
    assert.equal(mapsRegex.test('javascript:alert(1)'), false);
    assert.equal(mapsRegex.test('https://evil.com/maps'), false);
    assert.equal(mapsRegex.test('https://www.google.com/search?q=posadas'), false);
  });
});
