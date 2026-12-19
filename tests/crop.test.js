import { test } from 'node:test';
import assert from 'node:assert/strict';
import { RATIOS, ratioOf, frameFor, clampView, sourceRect, outputSize } from '../js/core/crop.js';

test('ratios offered: 원본, 1:1, 4:5, 3:4, 16:9', () => {
  assert.deepEqual(RATIOS.map(r => r.id), ['orig', '1:1', '4:5', '3:4', '16:9']);
  assert.equal(ratioOf('orig', 3000, 4000), 0.75);
  assert.equal(ratioOf('4:5', 3000, 4000), 0.8);
});

test('frame fits the box keeping the ratio', () => {
  assert.deepEqual(frameFor(1, 300, 500), { w: 300, h: 300 });
  assert.deepEqual(frameFor(16 / 9, 320, 400), { w: 320, h: 180 });
  assert.deepEqual(frameFor(0.5, 400, 400), { w: 200, h: 400 });
});

test('zoom never goes below covering the frame, pan never shows empty space', () => {
  const v = clampView({ iw: 4000, ih: 3000, fw: 300, fh: 300, z: 0.5, x: 999, y: -999 });
  assert.equal(v.z, 1);
  // 높이에 맞춰 300px → 너비 400px, 좌우로 50px 까지만 움직임
  assert.equal(v.x, 50);
  assert.equal(v.y, 0);
  assert.equal(clampView({ iw: 4000, ih: 3000, fw: 300, fh: 300, z: 9, x: 0, y: 0 }).z, 5);
});

test('source rect: centered 1:1 crop of a landscape photo', () => {
  const r = sourceRect({ iw: 4000, ih: 3000, fw: 300, fh: 300, z: 1, x: 0, y: 0 });
  assert.deepEqual(r, { sx: 500, sy: 0, sw: 3000, sh: 3000 });
});

test('source rect follows pan and zoom', () => {
  // 2배 확대, 화면에서 오른쪽으로 50px 옮김 → 사진의 왼쪽 부분이 보인다
  const r = sourceRect({ iw: 4000, ih: 3000, fw: 300, fh: 300, z: 2, x: 50, y: 0 });
  assert.equal(r.sw, 1500);
  assert.equal(r.sh, 1500);
  assert.equal(r.sx, 2000 - 750 - 250);
  assert.equal(r.sy, 750);
});

test('output is at most 1280 on the long side and keeps the ratio', () => {
  assert.deepEqual(outputSize({ sw: 3000, sh: 3750 }), { w: 1024, h: 1280 });
  assert.deepEqual(outputSize({ sw: 800, sh: 450 }), { w: 800, h: 450 });
});
