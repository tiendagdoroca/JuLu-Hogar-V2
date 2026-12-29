import test from 'node:test';
import assert from 'node:assert/strict';
import { buildCloudinarySrcSet, buildCloudinaryUrl } from './cloudinary';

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
