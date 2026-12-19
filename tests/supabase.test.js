// supabase/schema.sql 을 진짜 Postgres(PGlite)에서 돌려 보는 테스트.
// Supabase 의 auth.uid() 와 역할(anon/authenticated)만 흉내 낸다.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';

const SCHEMA = readFileSync(new URL('../supabase/schema.sql', import.meta.url), 'utf8');
let db;
const U = { coach: '00000000-0000-0000-0000-00000000000a', kid: '00000000-0000-0000-0000-00000000000b', kid2: '00000000-0000-0000-0000-00000000000c', stranger: '00000000-0000-0000-0000-00000000000d' };

// 한 "기기"(auth uid)로 authenticated 역할이 되어 SQL 실행
async function as(uid, sql, params = []) {
  await db.exec('reset role');
  await db.query(`select set_config('test.uid', $1, false)`, [uid || '']);
  await db.exec(uid ? 'set role authenticated' : 'set role anon');
  try { return (await db.query(sql, params)).rows; } finally { await db.exec('reset role'); }
}
const rpc = async (uid, fn, args = {}) => {
  const keys = Object.keys(args);
  const r = await as(uid, `select ${fn}(${keys.map((k, i) => `${k} => $${i + 1}`).join(', ')}) as r`, Object.values(args));
  return r[0].r;
};
const rejects = (p, re) => assert.rejects(p, e => re.test(e.message));

before(async () => {
  db = new PGlite({ extensions: { pgcrypto } });
  await db.exec(`
    create role anon nologin; create role authenticated nologin;
    create schema auth;
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
    grant usage on schema auth, public to anon, authenticated;
    grant execute on function auth.uid() to anon, authenticated;`);
  await db.exec(SCHEMA);
  await db.exec(SCHEMA); // 두 번 실행해도 괜찮아야 한다
});

test('join code is checkable by anyone, wrong code rejected', async () => {
  assert.equal(await rpc(null, 'check_join_code', { code: '0000' }), true);
  assert.equal(await rpc(null, 'check_join_code', { code: '1111' }), false);
  await rejects(rpc(U.stranger, 'register', { join_code: '9999', nickname: '아무개', pin: '1234', grade: '고1', cls: '일반' }), /가입 코드/);
});

test('first member becomes approved coach, next is pending', async () => {
  const c = await rpc(U.coach, 'register', { join_code: '0000', nickname: '관장님', pin: '1234', grade: '사범', cls: '성인' });
  assert.equal(c.role, 'coach'); assert.equal(c.status, 'approved');
  const k = await rpc(U.kid, 'register', { join_code: '0000', nickname: '민준', pin: '1111', grade: '고1', cls: '입시반' });
  assert.equal(k.role, 'member'); assert.equal(k.status, 'pending');
});

test('under-age grade and duplicate nickname are rejected', async () => {
  await rejects(rpc(U.stranger, 'register', { join_code: '0000', nickname: '꼬마', pin: '1234', grade: '중1', cls: '일반' }), /중학교 3학년/);
  await rejects(rpc(U.stranger, 'register', { join_code: '0000', nickname: '민준', pin: '1234', grade: '고1', cls: '일반' }), /이미 쓰고/);
});

test('pending member cannot read others or write', async () => {
  const rows = await as(U.kid, 'select nickname from members');
  assert.deepEqual(rows.map(r => r.nickname), ['민준']);
  await rejects(rpc(U.kid, 'create_post', { p_text: '안녕' }), /승인/);
});

test('pin_hash is never readable, direct writes blocked', async () => {
  await rejects(as(U.coach, 'select pin_hash from members'), /permission denied/);
  await rejects(as(U.coach, `update members set role = 'coach'`), /permission denied/);
  await rejects(as(U.kid, `insert into entries (participation_id, member_id, date, amount) values (gen_random_uuid(), gen_random_uuid(), now(), 1)`), /permission denied/);
});

test('coach approves; member then reads everyone; member cannot use admin', async () => {
  const [{ id }] = await as(U.coach, `select id from members where nickname = '민준'`);
  await rpc(U.coach, 'admin_approve', { member_id: id, ok: true });
  assert.equal((await as(U.kid, 'select id from members')).length, 2);
  await rejects(rpc(U.kid, 'admin_get_join_code'), /사범님만/);
});

test('PIN: 5 wrong tries lock for 10 minutes, even with the right PIN', async () => {
  for (let i = 1; i <= 4; i++) assert.match((await rpc(U.kid2, 'login', { nickname: '민준', pin: '0000' })).error, new RegExp(`${i}/5`));
  assert.match((await rpc(U.kid2, 'login', { nickname: '민준', pin: '0000' })).error, /잠겼어요/);
  await rejects(rpc(U.kid2, 'login', { nickname: '민준', pin: '1111' }), /잠겼어요/);
  await db.exec(`update members set locked_until = null where nickname = '민준'`);
  const ok = await rpc(U.kid2, 'login', { nickname: '민준', pin: '1111' });
  assert.equal(ok.nickname, '민준');
  assert.equal((await rpc(U.kid2, 'me')).nickname, '민준'); // 두 번째 기기에서도 로그인됨
});

test('challenge: invite, accept with tomorrow start, entry before start rejected', async () => {
  const [{ id: kidId }] = await as(U.coach, `select id from members where nickname = '민준'`);
  const ch = await rpc(U.coach, 'create_challenge', { ch: { exercise: '옆차기', unit: 'reps', mode: 'daily', perSet: 30, sets: 3, days: 14 }, invite_ids: `{${kidId}}` });
  const [inv] = await as(U.kid, `select id, status from participations where challenge_id = $1 and member_id = $2`, [ch.id, kidId]);
  assert.equal(inv.status, 'invited');
  assert.equal((await as(U.kid, 'select kind from notifications'))[0].kind, 'invite');
  await rpc(U.kid, 'respond_invite', { part_id: inv.id, accept: true, start_option: 'tomorrow' });
  const [p] = await as(U.kid, 'select start_date, (select kst_today()) as today from participations where id = $1', [inv.id]);
  assert.equal(new Date(p.start_date) - new Date(p.today), 86400000);
  await rejects(rpc(U.kid, 'add_entry', { part_id: inv.id, d: p.today, amount: 90 }), /시작 전/);
  await rejects(rpc(U.kid, 'respond_invite', { part_id: inv.id, accept: true }), /이미 처리/);
});

test('entries: 7-day window, late flag, no double completion, others cannot use my participation', async () => {
  const ch = await rpc(U.coach, 'create_challenge', { ch: { exercise: '푸시업', unit: 'reps', mode: 'daily', perSet: 20, sets: 3, days: 21 } });
  const [part] = await as(U.coach, 'select id from participations where challenge_id = $1', [ch.id]);
  await db.exec(`update participations set start_date = kst_today() - 10 where id = '${part.id}'`);
  const e1 = await rpc(U.coach, 'add_entry', { part_id: part.id, d: (await as(U.coach, 'select kst_today() - 6 as d'))[0].d, amount: 60 });
  assert.equal(e1.late, true);
  await rejects(rpc(U.coach, 'add_entry', { part_id: part.id, d: (await as(U.coach, 'select kst_today() - 7 as d'))[0].d, amount: 60 }), /7일/);
  await rejects(rpc(U.coach, 'add_entry', { part_id: part.id, d: (await as(U.coach, 'select kst_today() + 1 as d'))[0].d, amount: 60 }), /7일/);
  const today = (await as(U.coach, 'select kst_today() as d'))[0].d;
  const e2 = await rpc(U.coach, 'add_entry', { part_id: part.id, d: today, amount: 60 });
  assert.equal(e2.late, false);
  await rejects(rpc(U.coach, 'add_entry', { part_id: part.id, d: today, amount: 60 }), /이미 완료/);
  await rejects(rpc(U.kid, 'add_entry', { part_id: part.id, d: today, amount: 60 }), /진행 중인/);
  await rejects(rpc(U.kid, 'remove_entry', { entry_id: e2.id }), /본인 기록/);
  await rpc(U.coach, 'remove_entry', { entry_id: e2.id });
});

test('posts: photo path must be own folder, max 4, hidden posts invisible, cheer notifies', async () => {
  const [{ id: kidId }] = await as(U.kid, `select id from members where nickname = '민준'`);
  await rejects(rpc(U.kid, 'create_post', { p_text: 'x', p_photos: `{${U.coach}/a.jpg}` }), /사진 경로/);
  await rejects(rpc(U.kid, 'create_post', { p_text: 'x', p_photos: `{${[1, 2, 3, 4, 5].map(i => `${kidId}/${i}.jpg`).join(',')}}` }), /4장/);
  const post = await rpc(U.kid, 'create_post', { p_text: '옆차기 끝!', p_photos: `{${kidId}/a.jpg}` });
  await rpc(U.coach, 'cheer', { post_id: post.id, turn_on: true });
  await rpc(U.coach, 'cheer', { post_id: post.id, turn_on: true });
  assert.equal((await as(U.kid, `select count(*)::int as n from notifications where kind = 'cheer'`))[0].n, 1);
  await rpc(U.coach, 'report_post', { post_id: post.id, reason: '테스트' });
  assert.equal((await rpc(U.coach, 'admin_reports')).length, 1);
  await rejects(rpc(U.kid, 'admin_hide_post', { post_id: post.id }), /사범님만/);
  await rpc(U.coach, 'admin_hide_post', { post_id: post.id });
  assert.equal((await as(U.kid, 'select id from posts')).length, 0);
  assert.deepEqual(await rpc(U.coach, 'remove_post', { post_id: post.id }), [`${kidId}/a.jpg`]);
});

test('withdraw deletes the member and returns photo paths; device forgets them', async () => {
  const [{ id: kidId }] = await as(U.kid, `select id from members where nickname = '민준'`);
  await rpc(U.kid, 'create_post', { p_text: '', p_photos: `{${kidId}/b.jpg}` });
  assert.deepEqual(await rpc(U.kid, 'withdraw'), [`${kidId}/b.jpg`]);
  assert.equal(await rpc(U.kid, 'me'), null);
  assert.equal(await rpc(U.kid2, 'me'), null);
  assert.equal((await as(U.coach, `select count(*)::int as n from entries e join members m on m.id = e.member_id where m.nickname = '민준'`))[0].n, 0);
});

test('join code change; coach cannot remove self', async () => {
  await rpc(U.coach, 'admin_set_join_code', { code: 'horim26' });
  assert.equal(await rpc(null, 'check_join_code', { code: 'horim26' }), true);
  const [{ id }] = await as(U.coach, `select id from members where nickname = '관장님'`);
  await rejects(rpc(U.coach, 'admin_remove_member', { member_id: id }), /탈퇴/);
  const status = await rpc(U.coach, 'admin_today_status');
  assert.equal(status[0].member.nickname, '관장님');
});

test('internal helpers cannot be called directly (no notification spam, no own hash)', async () => {
  const [{ id }] = await as(U.coach, `select id from members where nickname = '관장님'`);
  await rejects(as(U.coach, `select _notify($1, 'cheer', null, null)`, [id]), /permission denied/);
  await rejects(as(U.coach, `select (_me()).pin_hash`), /permission denied/);
});

test('review: NULL pin never logs in or changes PIN; NULL join code rejected', async () => {
  const r = await rpc(U.stranger, 'login', { nickname: '관장님', pin: null }).catch(e => ({ error: e.message }));
  assert.ok(r.error, 'NULL pin must not log in');
  assert.equal(await rpc(U.stranger, 'me'), null);
  await rejects(rpc(U.coach, 'change_pin', { old_pin: null, new_pin: '9999' }), /맞지 않아요/);
  await rejects(rpc(U.stranger, 'register', { join_code: null, nickname: '널코드', pin: '1234', grade: '고1', cls: '일반' }), /가입 코드/);
});

test('review: challenge tag is reduced to safe typed fields', async () => {
  await rpc(U.coach, 'admin_set_join_code', { code: '0000' });
  const p = await rpc(U.coach, 'create_post', { p_text: 'x', p_tag: { title: 'a'.repeat(200), day: '<img src=x onerror=alert(1)>', evil: 1 } });
  assert.equal(p.challenge_tag.title.length, 60);
  assert.equal(p.challenge_tag.day, null);
  assert.equal(p.challenge_tag.evil, undefined);
  const q = await rpc(U.coach, 'create_post', { p_text: 'y', p_tag: { title: '옆차기', day: 6 } });
  assert.equal(q.challenge_tag.day, 6);
});

test('review: approving a 사범-grade sign-up does not grant coach rights', async () => {
  await rpc(U.kid, 'register', { join_code: '0000', nickname: '가짜사범', pin: '1234', grade: '사범', cls: '성인' });
  const [{ id }] = await as(U.coach, `select id from members where nickname = '가짜사범'`);
  await rpc(U.coach, 'admin_approve', { member_id: id, ok: true });
  const [m] = await as(U.coach, `select role from members where id = $1`, [id]);
  assert.equal(m.role, 'member');
  await rpc(U.coach, 'admin_set_role', { member_id: id, make_coach: true });
  assert.equal((await as(U.coach, `select role from members where id = $1`, [id]))[0].role, 'coach');
  await rejects(rpc(U.kid, 'admin_remove_member', { member_id: (await as(U.coach, `select id from members where nickname = '관장님'`))[0].id }), /사범님은 내보낼 수 없어요/);
});
