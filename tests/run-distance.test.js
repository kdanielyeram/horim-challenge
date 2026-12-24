// 프로필 러닝 거리: 러닝 계열은 이름이 달라도 모두 합치고, 챌린지에 함께 더해진 기록은 한 번만 센다.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import { createLocal } from '../js/data/local.js';

const km = (name, amount) => ({ name, unit: 'km', amount });
// 2026-12-24(목) 기준. 이번 주는 21일(월)부터
const LOGS = [
  ['etc', 'km', 3, [km('트레드밀', 3)], '2026-12-24'],
  ['run', 'km', 4.2, null, '2026-12-22'],
  ['run', 'km', 3, [km('걷기', 1), km('한강 러닝', 2)], '2026-12-19'],          // 지난주 · 이번 달
  ['etc', 'km', 9, [km('사이클', 9)], '2026-12-24'],                            // 러닝 아님
  ['etc', 'sec', 1800, [{ name: '트레드밀', unit: 'sec', amount: 1800, sets: 1 }], '2026-12-24'],   // 시간은 거리가 아님
];
const sum3 = ({ week, month, total }) => ({ week, month, total });
const WANT = { week: 12.2, month: 15.2, total: 15.2 };   // 일반 10.2 + 챌린지에 직접 적은 5

test('server: run_distance adds the whole running family once', async () => {
  const db = new PGlite({ extensions: { pgcrypto } }); const q = async (s, p) => (await db.query(s, p)).rows;
  await db.exec(`create role anon nologin; create role authenticated nologin; create schema auth; create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;`);
  await db.exec(readFileSync(new URL('../supabase/schema.sql', import.meta.url), 'utf8'));
  await db.exec(`create or replace function kst_today() returns date language sql stable as $$ select '2026-12-24'::date $$;`);
  const as = n => q(`select set_config('test.uid', $1, false)`, [`00000000-0000-0000-0000-00000000000${n}`]);
  await as(1);
  const [{ r: me }] = await q(`select register((select _coach_invite('horim-default')), '원사부', '1234', '성인', '', '1단') r`);
  await q(`select create_challenge('{"exercise":"트레드밀","unit":"km","mode":"total","target":30,"days":7}')`);
  for (const [kind, unit, amount, parts, d] of LOGS) await q(`select log_workout(p_kind => $1, p_unit => $2, p_amount => $3, p_parts => $4::jsonb, p_date => $5)`, [kind, unit, amount, parts && JSON.stringify(parts), d]);
  await q(`select add_entry((select id from participations), '2026-12-24', 5)`);
  const get = async id => sum3((await q('select run_distance(p_member => $1) r', [id]))[0].r);
  assert.deepEqual(await get(me.id), WANT);
  await q(`update posts set work_date = '2026-11-30' where work_date = '2026-12-19'`);
  assert.deepEqual(await get(me.id), { week: 12.2, month: 12.2, total: 15.2 });
  // 다른 도장 회원의 거리는 보이지 않는다
  await q(`select _open_dojang('other', '다른 도장')`);
  await as(2);
  await q(`select register((select _coach_invite('other')), '다른이', '1234', '성인', '', '1단')`);
  await assert.rejects(() => get(me.id), /회원을 찾을 수 없어요/);
});

test('demo: profile gives the same distance, and editing or deleting follows', async () => {
  const o = {}; const api = createLocal({ storage: { getItem: k => o[k] ?? null, setItem: (k, v) => { o[k] = v; }, removeItem: k => delete o[k] }, now: () => new Date('2026-12-24T03:00:00Z') });
  await api.auth.register({ joinCode: '0000', nickname: '원사부', pin: '1234', grade: '성인', cls: '', rank: '1단' });
  const me = await api.auth.me();
  assert.deepEqual(sum3((await api.profiles.get(me.id)).run), { week: 0, month: 0, total: 0 });
  await api.challenges.create({ category: 'wod', exercise: '트레드밀', unit: 'km', mode: 'total', target: 30, days: 7, title: '' });
  const posts = [];
  for (const [kind, unit, amount, parts, date] of LOGS) posts.push(await api.workouts.log({ kind, unit, amount, parts: parts || undefined, date }));
  const [x] = await api.challenges.myParticipations();
  await api.entries.add({ partId: x.part.id, date: '2026-12-24', amount: 5 });
  assert.deepEqual(sum3((await api.profiles.get(me.id)).run), WANT);
  await api.posts.remove(posts[0].id);
  assert.deepEqual(sum3((await api.profiles.get(me.id)).run), { week: 9.2, month: 12.2, total: 12.2 });
});
