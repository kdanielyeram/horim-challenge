import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createBackLog, BACKLOG_MAX } from '../js/core/backlog.js';
import { APP_VERSION } from '../js/version.js';

const memStore = () => { const m = new Map(); return { getItem: k => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)) }; };

test('back log keeps the newest events across app restarts', () => {
  const store = memStore();
  let t = 0;
  const a = createBackLog(store, () => ++t);
  for (let i = 0; i < BACKLOG_MAX + 5; i++) a.add(`e${i}`);
  const b = createBackLog(store, () => ++t);     // 앱을 다시 켜도 남아 있다
  const list = b.list();
  assert.equal(list.length, BACKLOG_MAX);
  assert.equal(list.at(-1).ev, `e${BACKLOG_MAX + 4}`);
  assert.equal(list[0].ev, 'e5');
});

test('back log survives a broken or missing store', () => {
  const bad = { getItem: () => '{not json', setItem: () => { throw new Error('full'); } };
  const l = createBackLog(bad);
  l.add('x');
  assert.deepEqual(l.list().map(e => e.ev), ['x']);
});

test('the version shown in the app matches the offline cache version', () => {
  const sw = readFileSync(new URL('../sw.js', import.meta.url), 'utf8');
  assert.equal(`horimch-${APP_VERSION}`, sw.match(/const VERSION = '([^']+)'/)[1]);
});
