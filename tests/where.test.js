import { test } from 'node:test';
import assert from 'node:assert/strict';
import { snapshot, restorePlan } from '../js/core/where.js';

const TABS = ['home', 'challenge', 'community', 'record', 'settings'];

test('remembers the tab and the screens opened on top of it', () => {
  const s = snapshot({ tab: 'community', stack: [{ id: 'post', params: { id: 'p1' }, dirty: false }], overlays: [{ id: 'x' }] });
  assert.deepEqual(s, { tab: 'community', stack: [{ id: 'post', params: { id: 'p1' } }] });
});

test('after a reload a logged-in member goes back to where they were', () => {
  const saved = { tab: 'record', stack: [{ id: 'challenge-detail', params: { id: 'c1' } }] };
  assert.deepEqual(restorePlan(saved, 'home', TABS), saved);
});

test('nothing is restored before login, for unknown tabs, or from broken data', () => {
  assert.equal(restorePlan({ tab: 'record', stack: [] }, 'welcome', TABS), null);
  assert.equal(restorePlan({ tab: 'nowhere', stack: [] }, 'home', TABS), null);
  assert.equal(restorePlan(null, 'home', TABS), null);
  assert.equal(restorePlan('garbage', 'home', TABS), null);
});

test('a bad stack entry is dropped, and at most 5 screens come back', () => {
  const stack = [{ id: 'a' }, { nope: 1 }, ...Array.from({ length: 8 }, (_, i) => ({ id: `s${i}`, params: {} }))];
  const p = restorePlan({ tab: 'home', stack }, 'home', TABS);
  assert.equal(p.stack.length, 5);
  assert.ok(p.stack.every(x => typeof x.id === 'string'));
});
