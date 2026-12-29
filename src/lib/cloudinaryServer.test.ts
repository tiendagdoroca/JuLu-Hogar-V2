import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  DEFAULT_CLOUDINARY_ASSET_FOLDER,
  DEFAULT_CLOUDINARY_CLOUD_NAME,
  DEFAULT_CLOUDINARY_UPLOAD_PRESET,
  getCloudinaryServerConfig,
  isAllowedCloudinaryUrl,
  isAllowedProductImageRecord,
  isValidProductPublicId,
  isValidPublicId,
  MAX_CLOUDINARY_IMAGE_BYTES,
  sanitizeAndValidateProductImages,
  signCloudinaryParams,
  validateUploadMetadata,
} from './cloudinaryServer.ts';

describe('Cloudinary server configuration', () => {
  it('uses provided JU LU HOGAR defaults and flags missing private secrets', () => {
    const cfg = getCloudinaryServerConfig({});
    assert.equal(cfg.cloudName, DEFAULT_CLOUDINARY_CLOUD_NAME);
    assert.equal(cfg.uploadPreset, DEFAULT_CLOUDINARY_UPLOAD_PRESET);
    assert.equal(cfg.assetFolder, DEFAULT_CLOUDINARY_ASSET_FOLDER);
    assert.equal(cfg.signedReady, false);
    assert.deepEqual(cfg.missingSecrets, ['CLOUDINARY_API_KEY', 'CLOUDINARY_API_SECRET']);
  });

  it('marks signedReady true only when both API key and secret are present', () => {
    const partial = getCloudinaryServerConfig({ CLOUDINARY_API_KEY: '12345' });
    assert.equal(partial.signedReady, false);
    assert.deepEqual(partial.missingSecrets, ['CLOUDINARY_API_SECRET']);

    const full = getCloudinaryServerConfig({
      CLOUDINARY_CLOUD_NAME: 'dm6vbfbnf',
      CLOUDINARY_API_KEY: '12345',
      CLOUDINARY_API_SECRET: 'test_secret_value',
    });
    assert.equal(full.signedReady, true);
    assert.deepEqual(full.missingSecrets, []);
  });
});

describe('Cloudinary public_id and URL validation', () => {
  it('accepts valid dynamic/nested public IDs and rejects traversal or invalid chars', () => {
    assert.equal(isValidPublicId('nmqpvxcsobnijlyx7ptw'), true);
    assert.equal(isValidPublicId('images_JuLuCargamarta/pava-01_main'), true);

    assert.equal(isValidPublicId(''), false);
    assert.equal(isValidPublicId('../secret'), false);
    assert.equal(isValidPublicId('/leading'), false);
    assert.equal(isValidPublicId('trailing/'), false);
    assert.equal(isValidPublicId('a//b'), false);
    assert.equal(isValidPublicId('id?foo=bar'), false);
    assert.equal(isValidPublicId('a'.repeat(301)), false);
  });

  it('validates res.cloudinary.com URLs strictly against cloud name, asset_folder, and public_id pattern', () => {
    assert.equal(
      isAllowedCloudinaryUrl('https://res.cloudinary.com/dm6vbfbnf/image/upload/v1/abc.png'),
      true
    );
    assert.equal(
      isAllowedCloudinaryUrl(
        'https://res.cloudinary.com/dm6vbfbnf/image/upload/v1798404540/images_JuLuCargamarta/azul.png',
        {
          cloudName: 'dm6vbfbnf',
          assetFolder: 'images_JuLuCargamarta',
          publicId: 'images_JuLuCargamarta/azul',
        }
      ),
      true
    );
    assert.equal(
      isAllowedCloudinaryUrl(
        'https://res.cloudinary.com/dm6vbfbnf/image/upload/v1798404540/azul.png',
        {
          cloudName: 'dm6vbfbnf',
          assetFolder: 'images_JuLuCargamarta',
          publicId: 'images_JuLuCargamarta/azul',
        }
      ),
      true
    );
    assert.equal(
      isAllowedCloudinaryUrl(
        'https://res.cloudinary.com/dm6vbfbnf/image/upload/f_auto,q_auto/v1798404533/xal3wyxcchursomt8oc1.png',
        {
          cloudName: 'dm6vbfbnf',
          assetFolder: 'images_JuLuCargamarta',
          publicId: 'xal3wyxcchursomt8oc1',
        }
      ),
      true
    );

    assert.equal(
      isAllowedCloudinaryUrl('https://res.cloudinary.com/ssuzjqce/image/upload/v1/abc.png'),
      false
    );
    assert.equal(
      isAllowedCloudinaryUrl('http://res.cloudinary.com/dm6vbfbnf/image/upload/v1/abc.png'),
      false
    );
    assert.equal(isAllowedCloudinaryUrl('https://evil.example/dm6vbfbnf/image/upload/a.png'), false);
    assert.equal(
      isAllowedCloudinaryUrl('https://res.cloudinary.com/dm6vbfbnf/image/upload/v1/other_folder/abc.png'),
      false
    );
    assert.equal(
      isAllowedCloudinaryUrl('https://res.cloudinary.com/dm6vbfbnf/video/upload/v1/abc.mp4'),
      false
    );
    assert.equal(
      isAllowedCloudinaryUrl('https://res.cloudinary.com/dm6vbfbnf/image/upload/v1/abc.svg'),
      false
    );
    assert.equal(
      isAllowedCloudinaryUrl('https://res.cloudinary.com/dm6vbfbnf/image/upload/v1/abc.png', {
        publicId: 'other_folder/abc',
      }),
      false
    );
    assert.equal(
      isAllowedCloudinaryUrl('https://res.cloudinary.com/dm6vbfbnf/image/upload/v1/abc.png', {
        publicId: 'different_id',
      }),
      false
    );
    assert.equal(isValidProductPublicId('other_folder/abc', 'images_JuLuCargamarta'), false);
  });

  it('validates and sanitizes product image records, rejecting untrusted URLs', () => {
    assert.equal(
      isAllowedProductImageRecord({
        secureUrl: 'https://res.cloudinary.com/dm6vbfbnf/image/upload/v1/xal3wyxcchursomt8oc1.png',
        publicId: 'xal3wyxcchursomt8oc1',
      }),
      true
    );

    const sanitized = sanitizeAndValidateProductImages([
      {
        secureUrl: 'https://res.cloudinary.com/dm6vbfbnf/image/upload/v1/images_JuLuCargamarta/termo.webp',
        publicId: 'images_JuLuCargamarta/termo',
      },
    ]);
    assert.equal(sanitized.length, 1);

    assert.throws(
      () =>
        sanitizeAndValidateProductImages([
          {
            secureUrl: 'https://res.cloudinary.com/other_cloud/image/upload/v1/termo.png',
            publicId: 'termo',
          },
        ]),
      /Cloudinary configurados/
    );
  });
});

describe('Cloudinary upload metadata validation', () => {
  it('accepts valid MIME type, matching extension, and bounded size', () => {
    assert.equal(
      validateUploadMetadata({ mimeType: 'image/webp', filename: 'cafetera.webp', bytes: 250_000 }).valid,
      true
    );
    assert.equal(
      validateUploadMetadata({ mimeType: 'image/jpeg', filename: 'foto.JPG', bytes: MAX_CLOUDINARY_IMAGE_BYTES }).valid,
      true
    );
  });

  it('rejects disallowed MIME types, mismatched extensions, empty, and oversized files', () => {
    assert.equal(
      validateUploadMetadata({ mimeType: 'image/svg+xml', filename: 'xss.svg', bytes: 100 }).valid,
      false
    );
    assert.equal(
      validateUploadMetadata({ mimeType: 'application/pdf', filename: 'doc.pdf', bytes: 100 }).valid,
      false
    );
    assert.equal(
      validateUploadMetadata({ mimeType: 'image/png', filename: 'fake.jpg', bytes: 100 }).valid,
      false
    );
    assert.equal(
      validateUploadMetadata({ mimeType: 'image/png', filename: 'empty.png', bytes: 0 }).valid,
      false
    );
    assert.equal(
      validateUploadMetadata({
        mimeType: 'image/png',
        filename: 'huge.png',
        bytes: MAX_CLOUDINARY_IMAGE_BYTES + 1,
      }).valid,
      false
    );
  });
});

describe('Cloudinary SHA-1 request signature', () => {
  it('computes canonical alphabetically-sorted signature matching Cloudinary spec', async () => {
    const { createHash } = await import('node:crypto');
    const expected = createHash('sha1')
      .update('public_id=sample&timestamp=1315060510abcd')
      .digest('hex');
    const sig = signCloudinaryParams(
      { timestamp: 1315060510, public_id: 'sample', emptyField: '', omitted: undefined },
      'abcd'
    );
    assert.equal(sig, expected);
  });
});
