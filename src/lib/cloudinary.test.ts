import test from 'node:test';
import assert from 'node:assert/strict';
import { buildCloudinarySrcSet, buildCloudinaryUrl, uploadProductImage } from './cloudinary';

const SAMPLE_URL =
  'https://res.cloudinary.com/dm6vbfbnf/image/upload/v1798479946/d4qhs3s38xom3qn5rz8t.png';

test('buildCloudinaryUrl keeps existing behavior when trim is false or omitted', () => {
  assert.equal(
    buildCloudinaryUrl(SAMPLE_URL, 960),
    'https://res.cloudinary.com/dm6vbfbnf/image/upload/f_auto,q_auto,fl_preserve_transparency,w_960,c_limit/v1798479946/d4qhs3s38xom3qn5rz8t.png'
  );
  assert.equal(
    buildCloudinaryUrl(SAMPLE_URL),
    'https://res.cloudinary.com/dm6vbfbnf/image/upload/f_auto,q_auto,fl_preserve_transparency/v1798479946/d4qhs3s38xom3qn5rz8t.png'
  );
});

test('buildCloudinaryUrl prepends e_trim before scale transforms when trim is enabled and stays idempotent', () => {
  const trimmed = buildCloudinaryUrl(SAMPLE_URL, 960, { trim: true });
  assert.equal(
    trimmed,
    'https://res.cloudinary.com/dm6vbfbnf/image/upload/e_trim/f_auto,q_auto,fl_preserve_transparency,w_960,c_limit/v1798479946/d4qhs3s38xom3qn5rz8t.png'
  );
  assert.equal(buildCloudinaryUrl(trimmed, 640, { trim: true }),
    'https://res.cloudinary.com/dm6vbfbnf/image/upload/e_trim/f_auto,q_auto,fl_preserve_transparency,w_640,c_limit/v1798479946/d4qhs3s38xom3qn5rz8t.png'
  );
  assert.equal(buildCloudinaryUrl(trimmed, 640, { trim: false }),
    'https://res.cloudinary.com/dm6vbfbnf/image/upload/f_auto,q_auto,fl_preserve_transparency,w_640,c_limit/v1798479946/d4qhs3s38xom3qn5rz8t.png'
  );
});

test('buildCloudinarySrcSet forwards trim option to all responsive candidates', () => {
  const srcSet = buildCloudinarySrcSet(SAMPLE_URL, [360, 960], { trim: true });
  assert.equal(
    srcSet,
    'https://res.cloudinary.com/dm6vbfbnf/image/upload/e_trim/f_auto,q_auto,fl_preserve_transparency,w_360,c_limit/v1798479946/d4qhs3s38xom3qn5rz8t.png 360w, https://res.cloudinary.com/dm6vbfbnf/image/upload/e_trim/f_auto,q_auto,fl_preserve_transparency,w_960,c_limit/v1798479946/d4qhs3s38xom3qn5rz8t.png 960w'
  );
});

test('buildCloudinaryUrl leaves non-cloudinary and e_gen_recolor URLs untouched', () => {
  assert.equal(buildCloudinaryUrl('https://example.com/a.png', 960, { trim: true }), 'https://example.com/a.png');
  const recolorUrl =
    'https://res.cloudinary.com/dm6vbfbnf/image/upload/b_white,f_jpg/e_gen_recolor:prompt_chair;to-color_DC2626/b_transparent,e_background_removal/f_png/v1/x.png';
  assert.equal(buildCloudinaryUrl(recolorUrl, 960, { trim: true }), recolorUrl);
});

test('uploadProductImage prefers signed upload via validate-upload -> sign-upload -> Cloudinary', async () => {
  const calls: { url: string; body?: unknown; form?: FormData }[] = [];
  const fakeFetch: typeof fetch = async (input, init) => {
    const url = String(input);
    if (url === '/api/cloudinary/validate-upload') {
      calls.push({ url, body: init?.body });
      return new Response(
        JSON.stringify({
          valid: true,
          cloudName: 'dm6vbfbnf',
          uploadPreset: 'images_JuLuprincipal',
          assetFolder: 'images_JuLuCargamarta',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    if (url === '/api/cloudinary/sign-upload') {
      calls.push({ url, body: init?.body });
      return new Response(
        JSON.stringify({
          cloudName: 'dm6vbfbnf',
          apiKey: 'pub_api_key_123',
          assetFolder: 'images_JuLuCargamarta',
          timestamp: 1798480000,
          signature: 'abc123sig',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    if (url === 'https://api.cloudinary.com/v1_1/dm6vbfbnf/image/upload') {
      const form = init?.body as FormData;
      calls.push({ url, form });
      return new Response(
        JSON.stringify({
          secure_url: 'https://res.cloudinary.com/dm6vbfbnf/image/upload/v1798480001/foto123.png',
          public_id: 'foto123',
          asset_folder: 'images_JuLuCargamarta',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    throw new Error(`Unexpected URL: ${url}`);
  };

  const file = new File([new Uint8Array([1, 2, 3])], 'producto.png', { type: 'image/png' });
  const result = await uploadProductImage(file, 'admin-jwt-token', undefined, { fetchImpl: fakeFetch });

  assert.deepEqual(result, {
    secureUrl: 'https://res.cloudinary.com/dm6vbfbnf/image/upload/v1798480001/foto123.png',
    publicId: 'foto123',
  });
  assert.deepEqual(
    calls.map((c) => c.url),
    [
      '/api/cloudinary/validate-upload',
      '/api/cloudinary/sign-upload',
      'https://api.cloudinary.com/v1_1/dm6vbfbnf/image/upload',
    ]
  );
  const uploadForm = calls[2].form!;
  assert.equal(uploadForm.get('api_key'), 'pub_api_key_123');
  assert.equal(uploadForm.get('timestamp'), '1798480000');
  assert.equal(uploadForm.get('signature'), 'abc123sig');
  assert.equal(uploadForm.get('asset_folder'), 'images_JuLuCargamarta');
  assert.equal(uploadForm.get('upload_preset'), null);
});

test('uploadProductImage falls back to unsigned upload only when sign-upload returns 503 missing secrets', async () => {
  let uploadForm: FormData | undefined;
  const fakeFetch: typeof fetch = async (input, init) => {
    const url = String(input);
    if (url === '/api/cloudinary/validate-upload') {
      return new Response(
        JSON.stringify({
          valid: true,
          cloudName: 'dm6vbfbnf',
          uploadPreset: 'images_JuLuprincipal',
          assetFolder: 'images_JuLuCargamarta',
        }),
        { status: 200 }
      );
    }
    if (url === '/api/cloudinary/sign-upload') {
      return new Response(
        JSON.stringify({
          signedConfigured: false,
          missingSecrets: ['CLOUDINARY_API_KEY', 'CLOUDINARY_API_SECRET'],
          error: 'Faltan credenciales privadas en el servidor.',
        }),
        { status: 503 }
      );
    }
    if (url === 'https://api.cloudinary.com/v1_1/dm6vbfbnf/image/upload') {
      uploadForm = init?.body as FormData;
      return new Response(
        JSON.stringify({
          secure_url: 'https://res.cloudinary.com/dm6vbfbnf/image/upload/v1798480001/dev123.webp',
          public_id: 'images_JuLuCargamarta/dev123',
          asset_folder: 'images_JuLuCargamarta',
        }),
        { status: 200 }
      );
    }
    throw new Error(`Unexpected URL: ${url}`);
  };

  const file = new File([new Uint8Array([1, 2, 3])], 'producto.webp', { type: 'image/webp' });
  const result = await uploadProductImage(file, 'admin-jwt-token', undefined, { fetchImpl: fakeFetch });

  assert.equal(uploadForm?.get('upload_preset'), 'images_JuLuprincipal');
  assert.equal(uploadForm?.get('asset_folder'), 'images_JuLuCargamarta');
  assert.equal(uploadForm?.get('signature'), null);
  assert.equal(result.publicId, 'images_JuLuCargamarta/dev123');
});

test('uploadProductImage does not fall back to unsigned when sign-upload denies auth (403)', async () => {
  let cloudinaryCalled = false;
  const fakeFetch: typeof fetch = async (input) => {
    const url = String(input);
    if (url === '/api/cloudinary/validate-upload') {
      return new Response(JSON.stringify({ valid: true }), { status: 200 });
    }
    if (url === '/api/cloudinary/sign-upload') {
      return new Response(JSON.stringify({ error: 'Acceso denegado.' }), { status: 403 });
    }
    cloudinaryCalled = true;
    throw new Error('Should not upload to Cloudinary');
  };

  const file = new File([new Uint8Array([1, 2, 3])], 'producto.png', { type: 'image/png' });
  await assert.rejects(
    () => uploadProductImage(file, 'non-admin-token', undefined, { fetchImpl: fakeFetch }),
    /Acceso denegado/
  );
  assert.equal(cloudinaryCalled, false);
});

test('uploadProductImage rejects Cloudinary responses from unexpected cloud, folder, or mismatched public_id', async () => {
  const wrongCloudFetch: typeof fetch = async (input) => {
    const url = String(input);
    if (url === '/api/cloudinary/validate-upload') {
      return new Response(
        JSON.stringify({
          valid: true,
          cloudName: 'dm6vbfbnf',
          uploadPreset: 'images_JuLuprincipal',
          assetFolder: 'images_JuLuCargamarta',
        }),
        { status: 200 }
      );
    }
    if (url === '/api/cloudinary/sign-upload') {
      return new Response(
        JSON.stringify({
          cloudName: 'dm6vbfbnf',
          apiKey: 'k',
          assetFolder: 'images_JuLuCargamarta',
          timestamp: 1798480000,
          signature: 's',
        }),
        { status: 200 }
      );
    }
    return new Response(
      JSON.stringify({
        secure_url: 'https://res.cloudinary.com/evil_cloud/image/upload/v1/foto.png',
        public_id: 'foto',
        asset_folder: 'images_JuLuCargamarta',
      }),
      { status: 200 }
    );
  };

  const file = new File([new Uint8Array([1, 2, 3])], 'producto.png', { type: 'image/png' });
  await assert.rejects(
    () => uploadProductImage(file, 'admin-jwt', undefined, { fetchImpl: wrongCloudFetch }),
    /cloud o carpeta/i
  );

  const wrongFolderFetch: typeof fetch = async (input) => {
    const url = String(input);
    if (url === '/api/cloudinary/validate-upload' || url === '/api/cloudinary/sign-upload') {
      return wrongCloudFetch(input);
    }
    return new Response(
      JSON.stringify({
        secure_url: 'https://res.cloudinary.com/dm6vbfbnf/image/upload/v1/foto.png',
        public_id: 'foto',
        asset_folder: 'otra_carpeta',
      }),
      { status: 200 }
    );
  };

  await assert.rejects(
    () => uploadProductImage(file, 'admin-jwt', undefined, { fetchImpl: wrongFolderFetch }),
    /carpeta/i
  );
});

