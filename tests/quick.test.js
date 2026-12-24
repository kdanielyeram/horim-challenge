// 기록 편의: 최근 기록 불러오기 · 챌린지 반영 미리보기
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { packLast, unpackLast, linkPreview } from '../js/core/quick.js';

test('last record keeps only what to repeat (kind, counting, exercises, values, intensity) — never memo, photos or date', () => {
  const saved = packLast({ kind: 'fitness', unit: 'reps', picked: ['푸시업', '플랭크'], level: 7, amount: '', mins: '', secs: '',
    pv: { 푸시업: { unit: 'reps', sm: 'sets', reps: '20', sets: '3' }, 플랭크: { unit: 'sec', sm: 'one', mins: '1', secs: '30' }, 안고른것: { unit: 'reps', reps: '9' } },
    memo: '비밀 메모', photos: ['x'], curDate: '2026-12-20' });
  const s = JSON.stringify(saved);
  assert.ok(!/비밀|2026-12-20|photos|memo/.test(s));
  assert.deepEqual(Object.keys(saved.pv), ['푸시업', '플랭크']);   // 고르지 않은 종목 값은 버린다
  const back = unpackLast(s, { isKind: k => k === 'fitness' });
  assert.equal(back.kind, 'fitness');
  assert.deepEqual(back.picked, ['푸시업', '플랭크']);
  assert.equal(back.pv.푸시업.reps, '20');
  assert.equal(back.level, 7);
});

test('last record: broken or unknown data is ignored', () => {
  assert.equal(unpackLast(null, { isKind: () => true }), null);
  assert.equal(unpackLast('{not json', { isKind: () => true }), null);
  assert.equal(unpackLast(JSON.stringify({ kind: 'nope' }), { isKind: k => k === 'fitness' }), null);
  const odd = unpackLast(JSON.stringify({ kind: 'fitness', picked: [1, '', '스쿼트', '런지', '버피', '딥스', '친업', '7번째'], level: 99, pv: 'x' }), { isKind: () => true });
  assert.deepEqual(odd.picked, ['스쿼트', '런지', '버피', '딥스', '친업']);
  assert.equal(odd.level, null);
  assert.deepEqual(odd.pv, {});
});

const total = { title: '푸시업 300', exercise: '푸시업', unit: 'reps', mode: 'total', target: 300 };
const daily = { title: '매일 플랭크', exercise: '플랭크', unit: 'sec', mode: 'daily', target: 120 };
const kg = { title: '스쿼트 80', exercise: '바벨 스쿼트', unit: 'kg', mode: 'daily', perSet: 5, sets: 2, weight: 80 };

test('preview: a total challenge shows how much this record will add', () => {
  const [r] = linkPreview([{ ch: total, entries: [] }], [{ name: '푸시업', unit: 'reps', amount: '20', sets: '3' }], { date: 'd' });
  assert.deepEqual([r.title, r.state, r.amount], ['푸시업 300', 'add', 60]);
  assert.equal(linkPreview([{ ch: total, entries: [] }], [{ name: '푸시업', unit: 'reps', amount: '' }], { date: 'd' })[0].state, 'empty');
});

test('preview: a daily challenge says done today, how much is left, or that today is already done', () => {
  const row = s => [{ name: '플랭크', unit: 'sec', amount: String(s) }];
  assert.deepEqual(linkPreview([{ ch: daily, entries: [] }], row(60), { date: 'd' }).map(r => [r.state, r.left]), [['short', 60]]);
  assert.equal(linkPreview([{ ch: daily, entries: [] }], row(60), { date: 'd', prior: [row(60)] })[0].state, 'complete');   // 아까 기록과 합쳐서
  assert.equal(linkPreview([{ ch: daily, entries: [{ date: 'd', amount: 120 }] }], row(60), { date: 'd' })[0].state, 'already');
  // 고치는 기록이 넣었던 몫은 빼고 본다
  assert.equal(linkPreview([{ ch: daily, entries: [{ date: 'd', amount: 120, postId: 'p' }] }], row(150), { date: 'd', skipPostId: 'p' })[0].state, 'complete');
});

test('preview: a different way of counting or a lighter weight is called out instead of silently ignored', () => {
  assert.equal(linkPreview([{ ch: daily, entries: [] }], [{ name: '플랭크', unit: 'reps', amount: '30' }], { date: 'd' })[0].state, 'mismatch');
  assert.equal(linkPreview([{ ch: kg, entries: [] }], [{ name: '바벨 스쿼트', unit: 'kg', amount: '5', sets: '2', weight: '70' }], { date: 'd' })[0].state, 'mismatch');
  assert.equal(linkPreview([{ ch: kg, entries: [] }], [{ name: '바벨 스쿼트', unit: 'kg', amount: '5', sets: '2', weight: '80' }], { date: 'd' })[0].state, 'complete');
});

test('a record dated before my challenge started says so instead of silently not counting', () => {
  const x = { ch: { exercise: '트레드밀', unit: 'km', mode: 'total', target: 30, days: 7 }, entries: [], start: '2026-12-24' };
  const row = [{ name: '트레드밀', unit: 'km', amount: 8 }];
  const [r] = linkPreview([x], row, { date: '2026-12-23' });
  assert.deepEqual([r.state, r.start], ['before', '2026-12-24']);
  assert.equal(linkPreview([x], row, { date: '2026-12-24' })[0].state, 'add');
});
