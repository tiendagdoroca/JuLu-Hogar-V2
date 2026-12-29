import test from 'node:test';
import assert from 'node:assert/strict';
import { parseIntegerInput, sanitizeIntegerInput } from './numericInput';

test('sanitizeIntegerInput allows empty string and strips non-digits and leading zeros', () => {
  assert.equal(sanitizeIntegerInput(''), '');
  assert.equal(sanitizeIntegerInput('abc'), '');
  assert.equal(sanitizeIntegerInput('0'), '0');
  assert.equal(sanitizeIntegerInput('00'), '0');
  assert.equal(sanitizeIntegerInput('000'), '0');
  assert.equal(sanitizeIntegerInput('05'), '5');
  assert.equal(sanitizeIntegerInput('00120'), '120');
  assert.equal(sanitizeIntegerInput('-4'), '4');
  assert.equal(sanitizeIntegerInput('12.5'), '125');
});

test('parseIntegerInput converts empty to fallback (0) and parses clean integers', () => {
  assert.equal(parseIntegerInput(''), 0);
  assert.equal(parseIntegerInput('abc'), 0);
  assert.equal(parseIntegerInput('', 5), 5);
  assert.equal(parseIntegerInput('0'), 0);
  assert.equal(parseIntegerInput('00'), 0);
  assert.equal(parseIntegerInput('05'), 5);
  assert.equal(parseIntegerInput('120'), 120);
  assert.equal(parseIntegerInput('-4'), 4);
});
