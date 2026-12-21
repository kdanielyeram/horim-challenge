import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const store = new Map();
globalThis.localStorage = { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: k => store.delete(k) };
const { draft } = await import('../js/ui/draft.js');
beforeEach(() => store.clear());

test('a draft survives until it is cleared', () => {
  draft.set('record', { memo: '고려 5번' });
  assert.equal(draft.get('record').memo, '고려 5번');
  draft.clear('record');
  assert.equal(draft.get('record'), null);
});

test('a popup left open (app shut down) reopens on the next launch, once', () => {
  const seen = [];
  draft.onResume('guest', spec => seen.push(spec.id));
  draft.set('guest:m2', { t: '멋져' });
  draft.opened({ type: 'guest', id: 'm2', key: 'guest:m2' });
  draft.resume();
  draft.resume();
  assert.deepEqual(seen, ['m2']);
});

test('a popup closed by the person does not reopen; nor one with nothing written, nor a stale one', () => {
  const seen = [];
  draft.onResume('feedback', () => seen.push('fb'));
  draft.set('feedback', { t: '줄넘기 추가해 주세요' });
  const t = draft.opened({ type: 'feedback', key: 'feedback' });
  draft.closed(t);
  draft.resume();
  draft.opened({ type: 'feedback', key: 'nothing-written' });
  draft.resume();
  draft.opened({ type: 'feedback', key: 'feedback' });
  const o = JSON.parse(store.get('horim:draft-open')); o.at -= 13 * 3600e3; store.set('horim:draft-open', JSON.stringify(o));
  draft.resume();
  assert.deepEqual(seen, []);
});

test('a popup that finishes closing late does not erase the one reopened right after it', () => {
  const seen = [];
  draft.onResume('record', () => seen.push('rec'));
  draft.set('record', { memo: 'x' });
  const first = draft.opened({ type: 'record', key: 'record' });
  draft.opened({ type: 'record', key: 'record' });   // 다시 열었다
  draft.closed(first);                               // 앞 팝업의 닫힘이 늦게 도착
  draft.resume();
  assert.deepEqual(seen, ['rec']);
});

test('every writing popup and screen keeps a draft', () => {
  const src = f => readFileSync(new URL(`../js/screens/${f}`, import.meta.url), 'utf8');
  assert.match(src('shared.js'), /draft\.opened\(\{ type: 'record'/);
  assert.match(src('profile.js'), /draft\.opened\(\{ type: 'guest'/);
  assert.match(src('feedback.js'), /draft\.opened\(\{ type: 'feedback'/);
  assert.match(src('board.js'), /draft\.bind\(/);
  assert.match(readFileSync(new URL('../js/app.js', import.meta.url), 'utf8'), /draft\.resume\(\)/);
});
