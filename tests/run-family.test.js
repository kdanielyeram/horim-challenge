// 러닝 계열(러닝 · 트레드밀 · 인터벌 달리기 · 걷기 · '러닝'으로 올린 기록)은 이름이 달라도 한 덩어리로 친다.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import { challengeShare, workParts, sameExercise } from '../js/core/catalog.js';
import { linkPreview } from '../js/core/quick.js';
import { createLocal } from '../js/data/local.js';

const km = (name, amount = 3) => ({ name, unit: 'km', amount });
// [챌린지 종목, 챌린지 단위, 기록(workout), 더해질 양]
const CASES = [
  ['러닝', 'km', { kind: 'etc', unit: 'km', amount: 3, parts: [km('트레드밀')] }, 3],
  ['러닝', 'km', { kind: 'run', unit: 'km', amount: 5, parts: [km('걷기', 2), km('인터벌 달리기', 3)] }, 5],
  ['러닝', 'km', { kind: 'run', unit: 'km', amount: 4 }, 4],                                   // 세부 종목 없이 '러닝'으로만
  ['러닝', 'km', { kind: 'run', unit: 'km', amount: 6, parts: [km('한강 러닝', 6)] }, 6],       // 러닝 안에 내가 추가한 운동
  ['트레드밀', 'km', { kind: 'run', unit: 'km', amount: 3, parts: [km('러닝')] }, 3],
  ['러닝', 'sec', { kind: 'etc', unit: 'sec', amount: 1800, parts: [{ name: '트레드밀', unit: 'sec', amount: 900, sets: 2 }] }, 1800],
  ['러닝', 'km', { kind: 'etc', unit: 'sec', amount: 1800, parts: [{ name: '트레드밀', unit: 'sec', amount: 1800, sets: 1 }] }, 0],   // 시간은 거리로 못 바꾼다
  ['러닝', 'km', { kind: 'etc', unit: 'km', amount: 3, parts: [km('사이클')] }, 0],
  ['러닝', 'km', { kind: 'etc', unit: 'km', amount: 3 }, 0],
  ['사이클', 'km', { kind: 'run', unit: 'km', amount: 3 }, 0],
  ['푸시업', 'reps', { kind: 'fitness', unit: 'reps', amount: 30, parts: [{ name: '무릎 푸시업', unit: 'reps', amount: 30, sets: 1 }] }, 0],
];
test('running family rule in the app', () => {
  for (const [exercise, unit, w, want] of CASES) assert.equal(challengeShare({ exercise, unit }, workParts(w)), want, `${exercise} ← ${JSON.stringify(w)}`);
  assert.equal(sameExercise('러닝', { name: '왕복달리기' }), false);
});
test('preview says the same thing before saving', () => {
  const ch = { exercise: '러닝', unit: 'km', mode: 'total', target: 100, days: 10 };
  assert.deepEqual(linkPreview([{ ch }], [{ ...km('트레드밀'), amount: '3' }], { date: '2026-12-20' })[0].amount, 3);
  assert.equal(linkPreview([{ ch }], [{ name: '트레드밀', unit: 'sec', amount: 60 }], { date: '2026-12-20' })[0].state, 'mismatch');
});
test('server gives exactly the same answer, and saving, editing, deleting all follow it', async () => {
  const db = new PGlite({ extensions: { pgcrypto } }); const q = async (s, p) => (await db.query(s, p)).rows;
  await db.exec(`create role anon nologin; create role authenticated nologin; create schema auth; create function auth.uid() returns uuid language sql stable as $$ select '00000000-0000-0000-0000-000000000001'::uuid $$;`);
  await db.exec(readFileSync(new URL('../supabase/schema.sql', import.meta.url), 'utf8'));
  for (const [exercise, unit, w, want] of CASES) {
    const [{ s }] = await q(`select _share(jsonb_populate_record(null::challenges, $1::jsonb), _work_parts($2::jsonb))::float s`, [JSON.stringify({ exercise, unit }), JSON.stringify(w)]);
    assert.equal(s, want, `${exercise} ← ${JSON.stringify(w)}`);
  }
  await q(`select register((select _coach_invite('horim-default')), '원사부', '1234', '성인', '', '1단')`);
  await q(`select create_challenge('{"exercise":"러닝","unit":"km","mode":"total","target":100,"days":14}')`);
  await q(`select create_challenge('{"exercise":"러닝","unit":"km","mode":"daily","target":5,"days":14}')`).catch(() => {});
  const total = async () => (await q(`select coalesce(sum(e.amount), 0)::float n from entries e join participations p on p.id = e.participation_id join challenges c on c.id = p.challenge_id where c.mode = 'total'`))[0].n;
  const log = async (kind, amount, parts) => (await q(`select log_workout(p_kind => $1, p_amount => $2, p_unit => 'km', p_parts => $3::jsonb) r`, [kind, amount, parts && JSON.stringify(parts)]))[0].r;
  const a = await log('etc', 3, [km('트레드밀')]); assert.equal(await total(), 3); assert.equal(a.workout.counted[0].title, '러닝');
  const b = await log('run', 4, null); assert.equal(await total(), 7);
  const fix = `select update_workout(p_post_id => $1, p_kind => 'etc', p_amount => 5, p_unit => 'km', p_parts => '[{"name":"트레드밀","unit":"km","amount":5}]')`;
  await q(fix, [a.id]); assert.equal(await total(), 9); await q(fix, [a.id]); assert.equal(await total(), 9, '두 번 고쳐도 한 번만');
  // 예전 서버에서 올라와 챌린지에 안 들어간 기록: 고치기 → 저장이면 들어간다
  await q('delete from entries'); await q(fix, [a.id]); assert.equal(await total(), 9);
  await q(`select remove_post($1)`, [b.id]); assert.equal(await total(), 5);
});
test('demo mode follows the same rule', async () => {
  const o = {}; const api = createLocal({ storage: { getItem: k => o[k] ?? null, setItem: (k, v) => { o[k] = v; }, removeItem: k => delete o[k] }, now: () => new Date('2026-12-20T03:00:00Z') });
  await api.auth.register({ joinCode: '0000', nickname: '원사부', pin: '1234', grade: '성인', cls: '', rank: '1단' });
  await api.challenges.create({ category: 'wod', exercise: '러닝', unit: 'km', mode: 'total', target: 100, days: 14, title: '' });
  const p = await api.workouts.log({ kind: 'etc', unit: 'km', amount: 3, parts: [km('트레드밀')] });
  assert.equal(p.workout.counted[0].amount, 3);
  const r = await api.workouts.log({ kind: 'run', unit: 'km', amount: 4 });
  assert.equal(r.workout.counted[0].amount, 4);
  await api.posts.remove(r.id);
  assert.equal((await api.posts.get(p.id)).workout.counted[0].amount, 3);
});
