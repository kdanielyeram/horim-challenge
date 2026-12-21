import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fitSize, MAX_PHOTOS } from '../js/ui/image.js';

test('landscape phone photo shrinks to 1280 wide', () => assert.deepEqual(fitSize(4000, 3000), { w: 1280, h: 960 }));
test('portrait phone photo shrinks to 1280 tall', () => assert.deepEqual(fitSize(3000, 4000), { w: 960, h: 1280 }));
test('small photo keeps its size', () => assert.deepEqual(fitSize(800, 600), { w: 800, h: 600 }));
test('max 4 photos per post', () => assert.equal(MAX_PHOTOS, 4));

// ── 고효율(HEIC) 사진: 크롬(갤럭시 등)은 직접 못 열어서 '이 사진은 열 수 없어요'가 떴다
import { isHeic, readable } from '../js/ui/image.js';
import { readFileSync, existsSync } from 'node:fs';
const ftyp = brand => new Blob([new Uint8Array([0, 0, 0, 24]), 'ftyp' + brand, new Uint8Array(12)]);

test('fix: HEIC/HEIF photos are recognised by their header, whatever the file name says', async () => {
  for (const b of ['heic', 'heix', 'hevc', 'mif1', 'msf1']) assert.equal(await isHeic(ftyp(b)), true, b);
  assert.equal(await isHeic(new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0])])), false, 'jpeg');
  assert.equal(await isHeic(new Blob([])), false, 'empty');
});

test('fix: ordinary photos pass through untouched (no conversion, no download)', async () => {
  const jpg = new File([new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4, 5, 6, 7, 8])], 'a.jpg', { type: 'image/jpeg' });
  assert.equal(await readable(jpg), jpg);
});

test('fix: the HEIC converter ships with the app but loads only when a HEIC photo is picked', () => {
  const root = new URL('../', import.meta.url);
  assert.ok(existsSync(new URL('vendor/heic-to.js', root)));
  assert.ok(existsSync(new URL('vendor/heic-to-LICENSE', root)));
  const sw = readFileSync(new URL('sw.js', root), 'utf8');
  assert.doesNotMatch(sw, /heic-to/, 'not in the install cache: 3MB for everyone otherwise');
  const img = readFileSync(new URL('js/ui/image.js', root), 'utf8');
  assert.match(img, /import\('\.\.\/\.\.\/vendor\/heic-to\.js'\)/, 'loaded on demand');
  for (const f of ['js/screens/shared.js', 'js/screens/community.js', 'js/screens/settings.js'])
    assert.match(readFileSync(new URL(f, root), 'utf8'), /readable\(/, `${f} must convert before cropping`);
});
