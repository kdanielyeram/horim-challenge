import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fitSize, MAX_PHOTOS } from '../js/ui/image.js';

test('landscape phone photo shrinks to 1280 wide', () => assert.deepEqual(fitSize(4000, 3000), { w: 1280, h: 960 }));
test('portrait phone photo shrinks to 1280 tall', () => assert.deepEqual(fitSize(3000, 4000), { w: 960, h: 1280 }));
test('small photo keeps its size', () => assert.deepEqual(fitSize(800, 600), { w: 800, h: 600 }));
test('max 4 photos per post', () => assert.equal(MAX_PHOTOS, 4));
