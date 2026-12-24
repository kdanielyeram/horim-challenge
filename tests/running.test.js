// 러닝 보기(주간·월간·연간)와 주간·월간 목표
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import { runView, movePeriod, goalProgress, cleanGoals } from '../js/core/running.js';
import { createLocal } from '../js/data/local.js';

const TODAY = '2026-12-24';   // 목요일
const DAYS = { '2025-12-31': 10, '2026-02-28': 4, '2026-11-30': 7, '2026-12-01': 2, '2026-12-20': 5, '2026-12-21': 0.1, '2026-12-22': 0.2, '2026-12-24': 8 };

test('week, month and year each add up only their own days', () => {
  const w = runView(DAYS, 'week', null, TODAY);
  assert.deepEqual([w.from, w.to, w.title, w.total, w.runDays], ['2026-12-21', '2026-12-27', '이번 주', 8.3, 3]);
  assert.deepEqual(w.bars.map(b => b.value), [0.1, 0.2, 0, 8, 0, 0, 0]);
  assert.deepEqual(w.bars.map(b => b.label), ['월', '화', '수', '목', '금', '토', '일']);
  assert.equal(w.bars[3].now, true); assert.equal(w.bars[4].future, true);
  const m = runView(DAYS, 'month', null, TODAY);
  assert.deepEqual([m.from, m.to, m.total, m.bars.length], ['2026-12-01', '2026-12-31', 15.3, 31]);
  const y = runView(DAYS, 'year', null, TODAY);
  assert.deepEqual([y.from, y.to, y.total, y.bars.length], ['2026-01-01', '2026-12-31', 26.3, 12]);
  assert.deepEqual([y.bars[1].value, y.bars[10].value, y.bars[11].value], [4, 7, 15.3]);
});
test('moving back and forward stops at the first record and at today', () => {
  assert.equal(movePeriod('week', '2026-12-21', -1), '2026-12-14');
  assert.equal(movePeriod('month', '2026-01-01', -1), '2025-12-01');
  assert.equal(movePeriod('month', '2025-12-01', 1), '2026-01-01');
  assert.equal(movePeriod('year', '2026-01-01', -1), '2025-01-01');
  const now = runView(DAYS, 'year', null, TODAY); assert.deepEqual([now.hasPrev, now.hasNext], [true, false]);
  const old = runView(DAYS, 'year', '2025-01-01', TODAY); assert.deepEqual([old.hasPrev, old.hasNext, old.total], [false, true, 10]);
  assert.equal(runView(DAYS, 'month', '2026-02-01', TODAY).bars.length, 28);
  assert.equal(runView(DAYS, 'week', '2026-12-14', TODAY).title, '지난주');
  const none = runView({}, 'week', null, TODAY); assert.deepEqual([none.total, none.hasPrev], [0, false]);
});
test('goals show only when switched on', () => {
  assert.deepEqual(goalProgress(DAYS, { weekOn: false, week: 20, monthOn: false, month: 50 }, TODAY), []);
  const [w, m] = goalProgress(DAYS, { weekOn: true, week: 20, monthOn: true, month: 15 }, TODAY);
  assert.deepEqual([w.kind, w.done, w.goal, w.left, w.reached], ['week', 8.3, 20, 11.7, false]);
  assert.deepEqual([m.kind, m.done, m.ratio, m.left, m.reached], ['month', 15.3, 1, 0, true]);
  assert.deepEqual(cleanGoals({ weekOn: true, week: '20.04', monthOn: false, month: '' }), { weekOn: true, week: 20, monthOn: false, month: null });
  assert.throws(() => cleanGoals({ weekOn: true, week: '' }), /주간 목표/);
  assert.throws(() => cleanGoals({ monthOn: true, month: 2001 }), /월간 목표/);
});
test('server: daily distances are shared, goals are private to me', async () => {
  const db = new PGlite({ extensions: { pgcrypto } }); const q = async (s, p) => (await db.query(s, p)).rows;
  await db.exec(`create role anon nologin; create role authenticated nologin; create schema auth; create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$; grant usage on schema auth to authenticated; grant execute on function auth.uid() to authenticated;`);
  await db.exec(readFileSync(new URL('../supabase/schema.sql', import.meta.url), 'utf8'));
  await db.exec(`create or replace function kst_today() returns date language sql stable as $$ select '2026-12-24'::date $$;`);
  const as = n => q(`select set_config('test.uid', $1, false)`, [`00000000-0000-0000-0000-00000000000${n}`]);
  const code = (await q('select join_code c from dojangs'))[0].c;
  await as(1); const [{ r: me }] = await q(`select register((select _coach_invite('horim-default')), '원사부', '1234', '성인', '', '1단') r`);
  await as(2); const [{ r: kid }] = await q(`select register($1, '민준', '1234', '고1', '', '1단') r`, [code]);
  await as(1); await q(`select admin_approve(member_id => $1, ok => true)`, [kid.id]);
  await q(`select log_workout(p_kind => 'run', p_unit => 'km', p_amount => 3, p_date => '2026-12-22')`);
  await q(`select log_workout(p_kind => 'run', p_unit => 'km', p_amount => 1.5, p_date => '2026-12-22')`);
  await q(`select log_workout(p_kind => 'run', p_unit => 'km', p_amount => 8, p_date => '2026-12-24')`);
  const get = async () => (await q('select run_distance(p_member => $1) r', [me.id]))[0].r;
  assert.deepEqual((await get()).days, { '2026-12-22': 4.5, '2026-12-24': 8 });
  assert.deepEqual((await get()).goals, { weekOn: false, week: null, monthOn: false, month: null });
  const set = async (...a) => (await q('select set_run_goals(p_week_on => $1, p_week => $2, p_month_on => $3, p_month => $4) r', a))[0].r;
  const G = { weekOn: true, week: 20, monthOn: false, month: 80.5 };
  assert.deepEqual(await set(true, 20, false, 80.5), G); assert.deepEqual((await get()).goals, G);   // 꺼도 적어 둔 숫자는 남는다
  await assert.rejects(() => set(true, null, false, null), /주간 목표/); await assert.rejects(() => set(false, null, true, 2001), /월간 목표/);
  await as(2); const other = await get(); assert.equal(other.total, 12.5); assert.equal('goals' in other, false, '남의 목표는 안 보인다');
  await db.exec('set role authenticated'); await assert.rejects(() => q('select run_goals from members'), /permission denied/); await db.exec('reset role');
});
test('demo keeps the same shape', async () => {
  const o = {}; let now = '2026-12-24T03:00:00Z'; const api = createLocal({ storage: { getItem: k => o[k] ?? null, setItem: (k, v) => { o[k] = v; }, removeItem: k => delete o[k] }, now: () => new Date(now) });
  await api.auth.register({ joinCode: '0000', nickname: '원사부', pin: '1234', grade: '성인', cls: '', rank: '1단' });
  const me = await api.auth.me();
  await api.workouts.log({ kind: 'run', unit: 'km', amount: 3, date: '2026-12-22' }); await api.workouts.log({ kind: 'run', unit: 'km', amount: 1.5, date: '2026-12-22' });
  const r = await api.profiles.run(me.id);
  assert.deepEqual(r.days, { '2026-12-22': 4.5 }); assert.deepEqual(r.goals, { weekOn: false, week: null, monthOn: false, month: null });
  await api.profiles.setRunGoals({ weekOn: true, week: 20, monthOn: false, month: '' });
  assert.deepEqual((await api.profiles.get(me.id)).run.goals, { weekOn: true, week: 20, monthOn: false, month: null });
  assert.equal(JSON.stringify(await api.auth.me()).includes('weekOn'), false);
});
