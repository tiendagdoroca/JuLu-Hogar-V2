import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { isValidGoogleMapsUrl } from './googleMaps.ts';

describe('isValidGoogleMapsUrl', () => {
  it('accepts supported HTTPS Google Maps domains and paths', () => {
    const valid = [
      'https://google.com/maps',
      'https://google.com/maps/place/Posadas/@-27.367,-55.896,15z',
      'https://www.google.com/maps?q=-27.367,-55.896',
      'https://google.com.ar/maps/dir//Obera',
      'https://www.google.com.ar/maps/search/?api=1&query=Posadas',
      'https://maps.google.com/?q=Posadas,Misiones',
      'https://maps.google.com/maps?cid=12345',
      'https://maps.app.goo.gl/AbCdEf123456',
      'https://goo.gl/maps/XyZ789',
    ];
    for (const url of valid) {
      assert.equal(isValidGoogleMapsUrl(url), true, `expected valid: ${url}`);
    }
  });

  it('rejects non-HTTPS, javascript:, credentials, ports, wrong domains, wrong paths, and >1000 chars', () => {
    const invalid = [
      '',
      '   ',
      'http://maps.google.com/?q=Posadas',
      'http://www.google.com/maps',
      'javascript:alert(1)',
      'data:text/html,<script>alert(1)</script>',
      'https://evil.com/maps',
      'https://google.com.evil.com/maps',
      'https://www.google.com/search?q=maps',
      'https://www.google.com/maps-fake',
      'https://goo.gl/other/123',
      'https://goo.gl/maps/',
      'https://maps.app.goo.gl/',
      'https://user:pass@maps.google.com/?q=1',
      'https://maps.google.com:8443/?q=1',
      `https://maps.google.com/?q=${'a'.repeat(1000)}`,
    ];
    for (const url of invalid) {
      assert.equal(isValidGoogleMapsUrl(url), false, `expected invalid: ${url}`);
    }
  });
});
