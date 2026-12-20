import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pullOffset, PULL_TRIGGER } from '../js/ui/pull.js';

test('pull-to-refresh: the finger moves more than the page (resistance) and it is capped', () => {
  assert.equal(pullOffset(0), 0);
  assert.equal(pullOffset(-30), 0);
  assert.ok(pullOffset(100) < 100 && pullOffset(100) > 0);
  assert.ok(pullOffset(2000) <= 110);
});

test('pull-to-refresh: a short tug does nothing, a real pull refreshes', () => {
  assert.ok(pullOffset(40) < PULL_TRIGGER);
  assert.ok(pullOffset(200) >= PULL_TRIGGER);
});
