import assert from 'node:assert/strict';
import fs from 'node:fs';
import { after, before, beforeEach, describe, it } from 'node:test';
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import {
  addDoc,
  collection,
  doc,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';

const PROJECT_ID = 'gen-lang-client-0120734882';
const ADMIN_UID = 'ZEBHr4dnVMZV1VaAL9z9iTq7PAD2';
const ADMIN_EMAIL = 'lisandrogabrielklu2@gmail.com';
const CUSTOMER_UID = 'custUser12345';
const CUSTOMER_EMAIL = 'cliente.test@gmail.com';

function parseHostPort(raw: string | undefined, fallbackHost: string, fallbackPort: number) {
  if (!raw) return { host: fallbackHost, port: fallbackPort };
  const [host, portStr] = raw.split(':');
  const port = Number.parseInt(portStr ?? '', 10);
  return {
    host: host || fallbackHost,
    port: Number.isFinite(port) ? port : fallbackPort,
  };
}

let testEnv: RulesTestEnvironment;

function buildValidOrderItem(idx = 1) {
  const unitPrice = 10000 * idx;
  const qty = 1;
  return {
    productId: `prod_${idx}`,
    slug: `producto-hogar-${idx}`,
    name: `Producto Hogar ${idx}`,
    size: 'Único',
    qty,
    unitPrice,
    discountPercent: 0,
    lineTotal: unitPrice * qty,
    imageUrl: `https://res.cloudinary.com/dm6vbfbnf/image/upload/v1/item_${idx}.jpg`,
  };
}

function buildValidOrderPayload(overrides: Record<string, unknown> = {}) {
  return {
    userId: ADMIN_UID,
    customerEmail: ADMIN_EMAIL,
    customerName: 'Lisandro',
    customerPhone: '3764123456',
    status: 'pending',
    inventoryState: 'none',
    items: [
      {
        productId: 'N4Z84GbYvPNs0HzOYrnI',
        slug: 'luo-fs45-05',
        name: 'LUO FS45-05',
        size: 'Único',
        qty: 1,
        unitPrice: 40000,
        discountPercent: 0,
        lineTotal: 40000,
        imageUrl: 'https://res.cloudinary.com/dm6vbfbnf/image/upload/v1/test.jpg',
      },
    ],
    subtotal: 40000,
    discountAmount: 0,
    couponCode: '',
    shippingMethod: 'correoDomicilio',
    shippingCost: 0,
    isQuote: false,
    shipping: {
      postalCode: '3300',
      fullName: 'Lisandro',
      dni: '35123456',
      phone: '3764123456',
      province: 'Misiones',
      city: 'Posadas',
      address: 'Av. Mitre 123',
      branch: '',
    },
    total: 40000,
    currency: 'ARS',
    customerNotes: '',
    adminNotes: '',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    ...overrides,
  };
}

describe('Firestore Emulator Rules Verification (orders & stock store)', () => {
  before(async () => {
    const { host, port } = parseHostPort(process.env.FIRESTORE_EMULATOR_HOST, '127.0.0.1', 8080);
    testEnv = await initializeTestEnvironment({
      projectId: PROJECT_ID,
      firestore: {
        host,
        port,
        rules: fs.readFileSync('firestore.rules', 'utf8'),
      },
    });
  });

  beforeEach(async () => {
    await testEnv.clearFirestore();
  });

  after(async () => {
    await testEnv?.cleanup();
  });

  it('allows verified user to create 1-item, 3-item, and 10-item orders via addDoc/setDoc', async () => {
    const adminDb = testEnv
      .authenticatedContext(ADMIN_UID, { email: ADMIN_EMAIL, email_verified: true })
      .firestore();
    const ref1 = await assertSucceeds(addDoc(collection(adminDb, 'orders'), buildValidOrderPayload()));
    assert.ok(ref1.id.length > 0);

    await assertSucceeds(
      setDoc(doc(adminDb, 'orders', 'order_explicit_id'), buildValidOrderPayload())
    );

    const customerDb = testEnv
      .authenticatedContext(CUSTOMER_UID, { email: CUSTOMER_EMAIL, email_verified: true })
      .firestore();

    const items10 = Array.from({ length: 10 }, (_, idx) => buildValidOrderItem(idx + 1));
    const subtotal10 = items10.reduce((sum, it) => sum + it.lineTotal, 0);
    const ref10 = await assertSucceeds(
      addDoc(
        collection(customerDb, 'orders'),
        buildValidOrderPayload({
          userId: CUSTOMER_UID,
          customerEmail: CUSTOMER_EMAIL,
          customerName: 'María Gómez',
          items: items10,
          subtotal: subtotal10,
          shippingMethod: 'correoDomicilio',
          shippingCost: 8500,
          shipping: {
            postalCode: '3300',
            fullName: 'María Gómez',
            dni: '35123456',
            phone: '3764000000',
            province: 'Misiones',
            city: 'Posadas',
            address: 'Av. Mitre 123',
            branch: '',
          },
          total: subtotal10 + 8500,
        })
      )
    );
    assert.ok(ref10.id.length > 0);
  });

  it('rejects unauthenticated, unverified, wrong userId/email, non-pending status, or tampered total creates', async () => {
    const unauthDb = testEnv.unauthenticatedContext().firestore();
    await assertFails(addDoc(collection(unauthDb, 'orders'), buildValidOrderPayload()));

    const unverifiedDb = testEnv
      .authenticatedContext(CUSTOMER_UID, { email: CUSTOMER_EMAIL, email_verified: false })
      .firestore();
    await assertFails(
      addDoc(
        collection(unverifiedDb, 'orders'),
        buildValidOrderPayload({ userId: CUSTOMER_UID, customerEmail: CUSTOMER_EMAIL })
      )
    );

    const customerDb = testEnv
      .authenticatedContext(CUSTOMER_UID, { email: CUSTOMER_EMAIL, email_verified: true })
      .firestore();

    // Tampered userId
    await assertFails(addDoc(collection(customerDb, 'orders'), buildValidOrderPayload()));

    // Tampered customerEmail
    await assertFails(
      addDoc(
        collection(customerDb, 'orders'),
        buildValidOrderPayload({
          userId: CUSTOMER_UID,
          customerEmail: ADMIN_EMAIL,
        })
      )
    );

    // Tampered status
    await assertFails(
      addDoc(
        collection(customerDb, 'orders'),
        buildValidOrderPayload({
          userId: CUSTOMER_UID,
          customerEmail: CUSTOMER_EMAIL,
          status: 'confirmed',
        })
      )
    );

    // Tampered total
    await assertFails(
      addDoc(
        collection(customerDb, 'orders'),
        buildValidOrderPayload({
          userId: CUSTOMER_UID,
          customerEmail: CUSTOMER_EMAIL,
          total: 1,
        })
      )
    );
  });

  it('enforces customer pending cancellation and admin Pendiente -> Confirmado -> Enviado -> Entregado / Cancelado transitions', async () => {
    const customerDb = testEnv
      .authenticatedContext(CUSTOMER_UID, { email: CUSTOMER_EMAIL, email_verified: true })
      .firestore();
    const adminDb = testEnv
      .authenticatedContext(ADMIN_UID, { email: ADMIN_EMAIL, email_verified: true })
      .firestore();

    const ref1 = await assertSucceeds(
      addDoc(
        collection(customerDb, 'orders'),
        buildValidOrderPayload({ userId: CUSTOMER_UID, customerEmail: CUSTOMER_EMAIL })
      )
    );
    await assertSucceeds(
      updateDoc(doc(customerDb, 'orders', ref1.id), {
        status: 'cancelled',
        updatedAt: serverTimestamp(),
      })
    );

    const ref2 = await assertSucceeds(
      addDoc(
        collection(customerDb, 'orders'),
        buildValidOrderPayload({ userId: CUSTOMER_UID, customerEmail: CUSTOMER_EMAIL })
      )
    );

    // Cannot skip pending -> delivered
    await assertFails(
      updateDoc(doc(adminDb, 'orders', ref2.id), {
        status: 'delivered',
        inventoryState: 'delivered',
        updatedAt: serverTimestamp(),
      })
    );

    // Admin can confirm with optional statusMessage and cancel with statusMessage
    await assertSucceeds(
      updateDoc(doc(adminDb, 'orders', ref2.id), {
        status: 'confirmed',
        inventoryState: 'reserved',
        statusMessage: 'Confirmamos tu pedido, lo despachamos hoy.',
        updatedAt: serverTimestamp(),
      })
    );

    // Customer cannot write statusMessage on create or update
    await assertFails(
      addDoc(
        collection(customerDb, 'orders'),
        buildValidOrderPayload({
          userId: CUSTOMER_UID,
          customerEmail: CUSTOMER_EMAIL,
          statusMessage: 'Intento cliente',
        })
      )
    );
    await assertFails(
      updateDoc(doc(customerDb, 'orders', ref2.id), {
        status: 'cancelled',
        statusMessage: 'Cliente editando',
        updatedAt: serverTimestamp(),
      })
    );

    // Admin statusMessage exceeding 300 chars fails
    await assertFails(
      updateDoc(doc(adminDb, 'orders', ref2.id), {
        status: 'cancelled',
        statusMessage: 'A'.repeat(301),
        updatedAt: serverTimestamp(),
      })
    );

    // Customer cannot cancel once confirmed
    await assertFails(
      updateDoc(doc(customerDb, 'orders', ref2.id), {
        status: 'cancelled',
        updatedAt: serverTimestamp(),
      })
    );

    await assertSucceeds(
      updateDoc(doc(adminDb, 'orders', ref2.id), {
        status: 'shipped',
        updatedAt: serverTimestamp(),
      })
    );
    await assertSucceeds(
      updateDoc(doc(adminDb, 'orders', ref2.id), {
        status: 'delivered',
        inventoryState: 'delivered',
        updatedAt: serverTimestamp(),
      })
    );

    // Admin can cancel confirmed -> cancelled with statusMessage and release reservation
    const ref3 = await assertSucceeds(
      addDoc(
        collection(customerDb, 'orders'),
        buildValidOrderPayload({ userId: CUSTOMER_UID, customerEmail: CUSTOMER_EMAIL })
      )
    );
    await assertSucceeds(
      updateDoc(doc(adminDb, 'orders', ref3.id), {
        status: 'confirmed',
        inventoryState: 'reserved',
        statusMessage: '',
        updatedAt: serverTimestamp(),
      })
    );
    await assertSucceeds(
      updateDoc(doc(adminDb, 'orders', ref3.id), {
        status: 'cancelled',
        inventoryState: 'released',
        statusMessage: 'Sin stock disponible en depósito.',
        updatedAt: serverTimestamp(),
      })
    );
  });

  it('supports atomic admin inventory + product availableStock + order transaction and settings save', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const seedDb = ctx.firestore();
      await setDoc(doc(seedDb, 'categories', 'cat_hogar'), {
        name: 'Hogar',
        slug: 'hogar',
        order: 1,
        active: true,
      });
      await setDoc(doc(seedDb, 'products', 'prod_stock_1'), {
        name: 'Dispenser Cocina',
        slug: 'dispenser-cocina',
        description: 'Acero inoxidable',
        price: 25000,
        discountEnabled: false,
        discountPercent: 0,
        currency: 'ARS',
        categoryId: 'cat_hogar',
        sizes: [{ label: 'Único', stock: 5 }],
        colors: [],
        specs: [],
        images: [{ secureUrl: 'https://res.cloudinary.com/dm6vbfbnf/image/upload/v1/d.jpg', publicId: 'images_JuLuCargamarta/d' }],
        themeColor: '#253528',
        colorMode: 'manual',
        badge: '',
        featured: true,
        active: true,
        unavailable: false,
        availableStock: 5,
        createdAt: new Date(),
      });
      await setDoc(doc(seedDb, 'inventory', 'prod_stock_1'), {
        productId: 'prod_stock_1',
        productName: 'Dispenser Cocina',
        sku: 'DISP-1',
        stock: 5,
        reserved: 0,
        lowStockThreshold: 1,
        notes: '',
        updatedAt: new Date(),
      });
    });

    const customerDb = testEnv
      .authenticatedContext(CUSTOMER_UID, { email: CUSTOMER_EMAIL, email_verified: true })
      .firestore();
    const adminDb = testEnv
      .authenticatedContext(ADMIN_UID, { email: ADMIN_EMAIL, email_verified: true })
      .firestore();

    const orderRef = await assertSucceeds(
      addDoc(
        collection(customerDb, 'orders'),
        buildValidOrderPayload({
          userId: CUSTOMER_UID,
          customerEmail: CUSTOMER_EMAIL,
          items: [
            {
              productId: 'prod_stock_1',
              slug: 'dispenser-cocina',
              name: 'Dispenser Cocina',
              size: 'Único',
              qty: 2,
              unitPrice: 25000,
              discountPercent: 0,
              lineTotal: 50000,
              imageUrl: 'https://res.cloudinary.com/dm6vbfbnf/image/upload/v1/d.jpg',
            },
          ],
          subtotal: 50000,
          total: 50000,
        })
      )
    );

    // Admin confirms order in transaction: reserves 2 units and updates availableStock to 3
    await assertSucceeds(
      runTransaction(adminDb, async (tx) => {
        tx.update(doc(adminDb, 'inventory', 'prod_stock_1'), {
          stock: 5,
          reserved: 2,
          updatedAt: serverTimestamp(),
        });
        tx.update(doc(adminDb, 'products', 'prod_stock_1'), {
          availableStock: 3,
        });
        tx.update(doc(adminDb, 'orders', orderRef.id), {
          status: 'confirmed',
          inventoryState: 'reserved',
          updatedAt: serverTimestamp(),
        });
      })
    );

    // Admin saves settings/store with correoEnabled and andreaniEnabled toggles
    await assertSucceeds(
      setDoc(
        doc(adminDb, 'settings', 'store'),
        {
          whatsappNumber: '+54 9 376 4123456',
          defaultThemeColor: '#253528',
          priceColor: '#161C17',
          offerPriceColor: '#C81E1E',
          heroPriceColor: '#FBFBF7',
          heroAccentColor: '#FBFBF7',
          introImageUrl: '',
          introSpinFrames: [],
          instagramUrl: '',
          facebookUrl: '',
          tiktokUrl: '',
          termsText: 'Compra directa con stock real.',
          shippingRates: {},
          correoEnabled: false,
          andreaniEnabled: true,
        },
        { merge: true }
      )
    );

    // Updating carrier toggles on settings/store succeeds for admin
    await assertSucceeds(
      updateDoc(doc(adminDb, 'settings', 'store'), {
        correoEnabled: true,
        andreaniEnabled: false,
      })
    );

    // Customer cannot modify settings/store
    await assertFails(
      updateDoc(doc(customerDb, 'settings', 'store'), {
        correoEnabled: false,
      })
    );

    // Invalid non-boolean carrier toggle fails
    await assertFails(
      updateDoc(doc(adminDb, 'settings', 'store'), {
        correoEnabled: 'nope',
      })
    );
  });

  it('enforces single-level category parentId (existing root parent only)', async () => {
    const adminDb = testEnv
      .authenticatedContext(ADMIN_UID, { email: ADMIN_EMAIL, email_verified: true })
      .firestore();
    const customerDb = testEnv
      .authenticatedContext(CUSTOMER_UID, { email: CUSTOMER_EMAIL, email_verified: true })
      .firestore();

    // Create root category without parentId
    await assertSucceeds(
      setDoc(doc(adminDb, 'categories', 'cat_root'), {
        name: 'Climatización',
        slug: 'climatizacion',
        order: 0,
        active: true,
      })
    );

    // Create valid single-level subcategory pointing to cat_root
    await assertSucceeds(
      setDoc(doc(adminDb, 'categories', 'cat_sub'), {
        name: 'Ventiladores',
        slug: 'ventiladores',
        order: 0,
        active: true,
        parentId: 'cat_root',
      })
    );

    // Non-admin cannot create category or subcategory
    await assertFails(
      setDoc(doc(customerDb, 'categories', 'cat_sub_cust'), {
        name: 'Calefactores',
        slug: 'calefactores',
        order: 1,
        active: true,
        parentId: 'cat_root',
      })
    );

    // Missing parentId fails
    await assertFails(
      setDoc(doc(adminDb, 'categories', 'cat_orphan'), {
        name: 'Huérfana',
        slug: 'huerfana',
        order: 0,
        active: true,
        parentId: 'cat_does_not_exist',
      })
    );

    // Level-2 nesting (parentId pointing to a subcategory that already has parentId) fails
    await assertFails(
      setDoc(doc(adminDb, 'categories', 'cat_grandchild'), {
        name: 'De pie',
        slug: 'de-pie',
        order: 0,
        active: true,
        parentId: 'cat_sub',
      })
    );

    // Self-parenting fails
    await assertFails(
      setDoc(doc(adminDb, 'categories', 'cat_self'), {
        name: 'Auto',
        slug: 'auto',
        order: 0,
        active: true,
        parentId: 'cat_self',
      })
    );

    // Updating subcategory fields and preserving/clearing parentId succeeds
    await assertSucceeds(
      updateDoc(doc(adminDb, 'categories', 'cat_sub'), {
        name: 'Ventiladores de pie',
        slug: 'ventiladores-de-pie',
        order: 1,
        active: true,
        parentId: 'cat_root',
      })
    );

    // Updating root to become grandchild under another subcategory fails
    await assertFails(
      updateDoc(doc(adminDb, 'categories', 'cat_root'), {
        parentId: 'cat_sub',
      })
    );
  });

  it('allows admin to update product with 5 colorVariants and 6 images (and rejects non-admin)', async () => {
    const productId = 'R9agVewh0XUt00g3NnTi';
    const categoryId = 'hNSkP2Ul1LqCZX9iPwIM';
    const rootCategoryId = 'NqE9JCDWk6zcPMAAKOpn';

    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const seedDb = ctx.firestore();
      await setDoc(doc(seedDb, 'categories', rootCategoryId), {
        name: 'Playa',
        slug: 'playa',
        order: 2,
        active: true,
      });
      await setDoc(doc(seedDb, 'categories', categoryId), {
        name: 'Conservadora',
        slug: 'conservadora',
        order: 1,
        active: true,
        parentId: rootCategoryId,
      });
      await setDoc(doc(seedDb, 'products', productId), {
        name: 'Gemplast',
        slug: 'gemplast',
        description: '',
        price: 39500,
        discountEnabled: false,
        discountPercent: 0,
        currency: 'ARS',
        categoryId,
        sizes: [{ label: 'Único', stock: 15 }],
        colors: ['Rojo'],
        specs: [
          { label: 'Peso', value: '450g' },
          { label: 'Color', value: 'Rojo' },
          { label: 'Material', value: 'Plástico' },
          { label: 'Origen', value: 'Argentina' },
        ],
        images: [
          { secureUrl: 'https://res.cloudinary.com/dm6vbfbnf/image/upload/v1798404533/xal3wyxcchursomt8oc1.png', publicId: 'xal3wyxcchursomt8oc1' },
          { secureUrl: 'https://res.cloudinary.com/dm6vbfbnf/image/upload/v1798404534/pz2sote2rgrpng8qdjhq.png', publicId: 'pz2sote2rgrpng8qdjhq' },
          { secureUrl: 'https://res.cloudinary.com/dm6vbfbnf/image/upload/v1798404535/blte08cbxrlovdpwxuly.png', publicId: 'blte08cbxrlovdpwxuly' },
          { secureUrl: 'https://res.cloudinary.com/dm6vbfbnf/image/upload/v1798404537/yuh1o9maug840vgwclbj.png', publicId: 'yuh1o9maug840vgwclbj' },
          { secureUrl: 'https://res.cloudinary.com/dm6vbfbnf/image/upload/v1798404538/tfhvickjiys2toufjslo.png', publicId: 'tfhvickjiys2toufjslo' },
          { secureUrl: 'https://res.cloudinary.com/dm6vbfbnf/image/upload/v1798404539/wf3tw37fq7c54pnwkbsx.png', publicId: 'wf3tw37fq7c54pnwkbsx' },
        ],
        themeColor: '#BE0000',
        colorMode: 'auto',
        badge: '',
        featured: false,
        active: true,
        unavailable: false,
        availableStock: 15,
        createdAt: new Date('2026-12-27T20:50:50.103Z'),
      });
    });

    const adminDb = testEnv
      .authenticatedContext(ADMIN_UID, { email: ADMIN_EMAIL, email_verified: true })
      .firestore();
    const customerDb = testEnv
      .authenticatedContext(CUSTOMER_UID, { email: CUSTOMER_EMAIL, email_verified: true })
      .firestore();

    const updatePayload = {
      name: 'Gemplast',
      slug: 'gemplast',
      description: '',
      price: 39500,
      discountEnabled: false,
      discountPercent: 0,
      currency: 'ARS',
      categoryId,
      sizes: [{ label: 'Único', stock: 15 }],
      colors: ['Rojo'],
      colorVariants: [
        {
          color: 'Rojo',
          stock: 3,
          images: [
            { secureUrl: 'https://res.cloudinary.com/dm6vbfbnf/image/upload/v1798404533/xal3wyxcchursomt8oc1.png', publicId: 'xal3wyxcchursomt8oc1' },
          ],
        },
        {
          color: 'Azul',
          stock: 3,
          images: [
            { secureUrl: 'https://res.cloudinary.com/dm6vbfbnf/image/upload/v1798404540/azul.png', publicId: 'images_JuLuCargamarta/azul' },
          ],
        },
        {
          color: 'Verde',
          stock: 3,
          images: [
            { secureUrl: 'https://res.cloudinary.com/dm6vbfbnf/image/upload/v1798404541/verde.png', publicId: 'images_JuLuCargamarta/verde' },
          ],
        },
        {
          color: 'Negro',
          stock: 3,
          images: [
            { secureUrl: 'https://res.cloudinary.com/dm6vbfbnf/image/upload/v1798404542/negro.png', publicId: 'images_JuLuCargamarta/negro' },
          ],
        },
        {
          color: 'Blanco',
          stock: 3,
          images: [
            { secureUrl: 'https://res.cloudinary.com/dm6vbfbnf/image/upload/v1798404543/blanco.png', publicId: 'images_JuLuCargamarta/blanco' },
          ],
        },
      ],
      specs: [
        { label: 'Peso', value: '450g' },
        { label: 'Color', value: 'Rojo' },
        { label: 'Material', value: 'Plástico' },
        { label: 'Origen', value: 'Argentina' },
      ],
      images: [
        { secureUrl: 'https://res.cloudinary.com/dm6vbfbnf/image/upload/v1798404533/xal3wyxcchursomt8oc1.png', publicId: 'xal3wyxcchursomt8oc1' },
        { secureUrl: 'https://res.cloudinary.com/dm6vbfbnf/image/upload/v1798404534/pz2sote2rgrpng8qdjhq.png', publicId: 'pz2sote2rgrpng8qdjhq' },
        { secureUrl: 'https://res.cloudinary.com/dm6vbfbnf/image/upload/v1798404535/blte08cbxrlovdpwxuly.png', publicId: 'blte08cbxrlovdpwxuly' },
        { secureUrl: 'https://res.cloudinary.com/dm6vbfbnf/image/upload/v1798404537/yuh1o9maug840vgwclbj.png', publicId: 'yuh1o9maug840vgwclbj' },
        { secureUrl: 'https://res.cloudinary.com/dm6vbfbnf/image/upload/v1798404538/tfhvickjiys2toufjslo.png', publicId: 'tfhvickjiys2toufjslo' },
        { secureUrl: 'https://res.cloudinary.com/dm6vbfbnf/image/upload/v1798404539/wf3tw37fq7c54pnwkbsx.png', publicId: 'wf3tw37fq7c54pnwkbsx' },
      ],
      themeColor: '#BE0000',
      colorMode: 'auto',
      badge: '',
      featured: false,
      active: true,
      unavailable: false,
    };

    await assertSucceeds(updateDoc(doc(adminDb, 'products', productId), updatePayload));
    await assertFails(updateDoc(doc(customerDb, 'products', productId), { price: 1 }));
    await assertFails(
      updateDoc(doc(adminDb, 'products', productId), {
        colorVariants: Array.from({ length: 21 }, (_, idx) => ({ color: `C${idx}`, stock: 0, images: [] })),
      })
    );

    // Optional brand and model update on existing product succeeds
    await assertSucceeds(
      updateDoc(doc(adminDb, 'products', productId), {
        brand: 'Gemplast',
        model: 'Conservadora 34L',
      })
    );

    // Clearing optional brand/model with empty string succeeds
    await assertSucceeds(
      updateDoc(doc(adminDb, 'products', productId), {
        brand: '',
        model: '',
      })
    );

    // Exceeding 80 chars on brand or model is rejected
    await assertFails(
      updateDoc(doc(adminDb, 'products', productId), {
        brand: 'B'.repeat(81),
      })
    );
    await assertFails(
      updateDoc(doc(adminDb, 'products', productId), {
        model: 'M'.repeat(81),
      })
    );
    // Non-string brand/model is rejected
    await assertFails(
      updateDoc(doc(adminDb, 'products', productId), {
        brand: 12345,
      })
    );
  });

  it('enforces Misiones-only delivery rules for envioZona, retiroVendedor, legacy coordinar, and carrier toggles', async () => {
    const validMapsUrl = 'https://www.google.com/maps/search/?api=1&query=-27.3671,-55.8961';

    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const seedDb = ctx.firestore();
      await setDoc(doc(seedDb, 'shippingZones', 'zone_posadas'), {
        name: 'Posadas',
        cost: 3500,
        active: true,
      });
      await setDoc(doc(seedDb, 'shippingZones', 'zone_inactiva'), {
        name: 'Oberá',
        cost: 5000,
        active: false,
      });
      await setDoc(doc(seedDb, 'settings', 'store'), {
        whatsappNumber: '+54 9 376 4123456',
        defaultThemeColor: '#253528',
        priceColor: '#161C17',
        offerPriceColor: '#C81E1E',
        heroPriceColor: '#FBFBF7',
        heroAccentColor: '#FBFBF7',
        introImageUrl: '',
        introSpinFrames: [],
        instagramUrl: '',
        facebookUrl: '',
        tiktokUrl: '',
        termsText: 'Compra directa.',
        shippingRates: {},
        correoEnabled: true,
        andreaniEnabled: false,
        sellerPickup: {
          enabled: true,
          address: 'Av. Uruguay 1234, Posadas',
          mapsUrl: validMapsUrl,
        },
      });
    });

    const customerDb = testEnv
      .authenticatedContext(CUSTOMER_UID, { email: CUSTOMER_EMAIL, email_verified: true })
      .firestore();

    // Valid envioZona order succeeds
    await assertSucceeds(
      addDoc(
        collection(customerDb, 'orders'),
        buildValidOrderPayload({
          userId: CUSTOMER_UID,
          customerEmail: CUSTOMER_EMAIL,
          shippingMethod: 'envioZona',
          shippingCost: 3500,
          isQuote: false,
          total: 43500,
          shipping: {
            postalCode: '3300',
            fullName: 'María Gómez',
            dni: '35123456',
            phone: '3764000000',
            province: 'Misiones',
            city: 'Posadas',
            address: 'San Lorenzo 456',
            branch: '',
            shippingZoneId: 'zone_posadas',
            shippingZoneName: 'Posadas',
          },
        })
      )
    );

    // envioZona with inactive zone fails
    await assertFails(
      addDoc(
        collection(customerDb, 'orders'),
        buildValidOrderPayload({
          userId: CUSTOMER_UID,
          customerEmail: CUSTOMER_EMAIL,
          shippingMethod: 'envioZona',
          shippingCost: 5000,
          isQuote: false,
          total: 45000,
          shipping: {
            province: 'Misiones',
            city: 'Oberá',
            shippingZoneId: 'zone_inactiva',
            shippingZoneName: 'Oberá',
          },
        })
      )
    );

    // envioZona with missing zone fails
    await assertFails(
      addDoc(
        collection(customerDb, 'orders'),
        buildValidOrderPayload({
          userId: CUSTOMER_UID,
          customerEmail: CUSTOMER_EMAIL,
          shippingMethod: 'envioZona',
          shippingCost: 3500,
          isQuote: false,
          total: 43500,
          shipping: {
            province: 'Misiones',
            city: 'Posadas',
            shippingZoneId: 'zone_missing',
            shippingZoneName: 'Posadas',
          },
        })
      )
    );

    // envioZona with wrong cost fails
    await assertFails(
      addDoc(
        collection(customerDb, 'orders'),
        buildValidOrderPayload({
          userId: CUSTOMER_UID,
          customerEmail: CUSTOMER_EMAIL,
          shippingMethod: 'envioZona',
          shippingCost: 0,
          isQuote: false,
          total: 40000,
          shipping: {
            province: 'Misiones',
            city: 'Posadas',
            shippingZoneId: 'zone_posadas',
            shippingZoneName: 'Posadas',
          },
        })
      )
    );

    // envioZona with wrong city fails
    await assertFails(
      addDoc(
        collection(customerDb, 'orders'),
        buildValidOrderPayload({
          userId: CUSTOMER_UID,
          customerEmail: CUSTOMER_EMAIL,
          shippingMethod: 'envioZona',
          shippingCost: 3500,
          isQuote: false,
          total: 43500,
          shipping: {
            province: 'Misiones',
            city: 'Garupá',
            shippingZoneId: 'zone_posadas',
            shippingZoneName: 'Posadas',
          },
        })
      )
    );

    // envioZona with wrong or missing shippingZoneName fails
    await assertFails(
      addDoc(
        collection(customerDb, 'orders'),
        buildValidOrderPayload({
          userId: CUSTOMER_UID,
          customerEmail: CUSTOMER_EMAIL,
          shippingMethod: 'envioZona',
          shippingCost: 3500,
          isQuote: false,
          total: 43500,
          shipping: {
            province: 'Misiones',
            city: 'Posadas',
            shippingZoneId: 'zone_posadas',
            shippingZoneName: 'Otra',
          },
        })
      )
    );
    await assertFails(
      addDoc(
        collection(customerDb, 'orders'),
        buildValidOrderPayload({
          userId: CUSTOMER_UID,
          customerEmail: CUSTOMER_EMAIL,
          shippingMethod: 'envioZona',
          shippingCost: 3500,
          isQuote: false,
          total: 43500,
          shipping: {
            province: 'Misiones',
            city: 'Posadas',
            shippingZoneId: 'zone_posadas',
          },
        })
      )
    );

    // envioZona with non-Misiones province fails
    await assertFails(
      addDoc(
        collection(customerDb, 'orders'),
        buildValidOrderPayload({
          userId: CUSTOMER_UID,
          customerEmail: CUSTOMER_EMAIL,
          shippingMethod: 'envioZona',
          shippingCost: 3500,
          isQuote: false,
          total: 43500,
          shipping: {
            province: 'Buenos Aires',
            city: 'Posadas',
            shippingZoneId: 'zone_posadas',
            shippingZoneName: 'Posadas',
          },
        })
      )
    );

    // Valid retiroVendedor order succeeds
    await assertSucceeds(
      addDoc(
        collection(customerDb, 'orders'),
        buildValidOrderPayload({
          userId: CUSTOMER_UID,
          customerEmail: CUSTOMER_EMAIL,
          shippingMethod: 'retiroVendedor',
          shippingCost: 0,
          isQuote: false,
          total: 40000,
          shipping: {
            fullName: 'María Gómez',
            dni: '35123456',
            phone: '3764000000',
            province: 'Misiones',
            pickupAddress: 'Av. Uruguay 1234, Posadas',
            mapsUrl: validMapsUrl,
          },
        })
      )
    );

    // retiroVendedor with non-zero cost fails
    await assertFails(
      addDoc(
        collection(customerDb, 'orders'),
        buildValidOrderPayload({
          userId: CUSTOMER_UID,
          customerEmail: CUSTOMER_EMAIL,
          shippingMethod: 'retiroVendedor',
          shippingCost: 1000,
          isQuote: false,
          total: 41000,
          shipping: {
            province: 'Misiones',
            pickupAddress: 'Av. Uruguay 1234, Posadas',
            mapsUrl: validMapsUrl,
          },
        })
      )
    );

    // retiroVendedor with mismatched pickupAddress or mapsUrl fails
    await assertFails(
      addDoc(
        collection(customerDb, 'orders'),
        buildValidOrderPayload({
          userId: CUSTOMER_UID,
          customerEmail: CUSTOMER_EMAIL,
          shippingMethod: 'retiroVendedor',
          shippingCost: 0,
          isQuote: false,
          total: 40000,
          shipping: {
            province: 'Misiones',
            pickupAddress: 'Otra calle 999',
            mapsUrl: validMapsUrl,
          },
        })
      )
    );
    await assertFails(
      addDoc(
        collection(customerDb, 'orders'),
        buildValidOrderPayload({
          userId: CUSTOMER_UID,
          customerEmail: CUSTOMER_EMAIL,
          shippingMethod: 'retiroVendedor',
          shippingCost: 0,
          isQuote: false,
          total: 40000,
          shipping: {
            province: 'Misiones',
            pickupAddress: 'Av. Uruguay 1234, Posadas',
            mapsUrl: 'https://www.google.com/maps/search/?api=1&query=0,0',
          },
        })
      )
    );

    // Legacy coordinar create is rejected
    await assertFails(
      addDoc(
        collection(customerDb, 'orders'),
        buildValidOrderPayload({
          userId: CUSTOMER_UID,
          customerEmail: CUSTOMER_EMAIL,
          shippingMethod: 'coordinar',
          shippingCost: 0,
          total: 40000,
        })
      )
    );

    // Disabled carrier (andreaniEnabled: false) rejects andreani orders
    await assertFails(
      addDoc(
        collection(customerDb, 'orders'),
        buildValidOrderPayload({
          userId: CUSTOMER_UID,
          customerEmail: CUSTOMER_EMAIL,
          shippingMethod: 'andreaniDomicilio',
          shippingCost: 9000,
          total: 49000,
        })
      )
    );

    // Non-Misiones province rejected for carrier orders too
    await assertFails(
      addDoc(
        collection(customerDb, 'orders'),
        buildValidOrderPayload({
          userId: CUSTOMER_UID,
          customerEmail: CUSTOMER_EMAIL,
          shippingMethod: 'correoDomicilio',
          shippingCost: 8500,
          total: 48500,
          shipping: {
            postalCode: '1000',
            fullName: 'María Gómez',
            dni: '35123456',
            phone: '1100000000',
            province: 'Buenos Aires',
            city: 'CABA',
            address: 'Av. Corrientes 123',
            branch: '',
          },
        })
      )
    );

    // Disabling sellerPickup and correo rejects their new orders
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const seedDb = ctx.firestore();
      await updateDoc(doc(seedDb, 'settings', 'store'), {
        correoEnabled: false,
        'sellerPickup.enabled': false,
      });
    });

    await assertFails(
      addDoc(
        collection(customerDb, 'orders'),
        buildValidOrderPayload({
          userId: CUSTOMER_UID,
          customerEmail: CUSTOMER_EMAIL,
          shippingMethod: 'retiroVendedor',
          shippingCost: 0,
          isQuote: false,
          total: 40000,
          shipping: {
            province: 'Misiones',
            pickupAddress: 'Av. Uruguay 1234, Posadas',
            mapsUrl: validMapsUrl,
          },
        })
      )
    );

    await assertFails(
      addDoc(
        collection(customerDb, 'orders'),
        buildValidOrderPayload({
          userId: CUSTOMER_UID,
          customerEmail: CUSTOMER_EMAIL,
          shippingMethod: 'correoDomicilio',
          shippingCost: 8500,
          total: 48500,
        })
      )
    );
  });
});
