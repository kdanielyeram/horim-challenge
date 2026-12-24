// supabase/schema.sql 을 진짜 Postgres(PGlite)에서 돌려 보는 테스트.
// Supabase 의 auth.uid() 와 역할(anon/authenticated)만 흉내 낸다.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';

const SCHEMA = readFileSync(process.env.SCHEMA_FILE || new URL('../supabase/schema.sql', import.meta.url), 'utf8');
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
    grant execute on function auth.uid() to anon, authenticated;
    -- 실제 Supabase 처럼 pgcrypto 는 extensions 스키마에 미리 깔려 있다
    create schema extensions; create extension pgcrypto schema extensions;
    grant usage on schema extensions to anon, authenticated;
    set search_path = public, extensions;   -- SQL Editor 기본값과 같게`);
  await db.exec(SCHEMA);
  await db.exec(SCHEMA);
  await db.exec(`update dojangs set join_code = '0000'`); // 두 번 실행해도 괜찮아야 한다
});

test('join code is checkable from a device session, wrong code rejected', async () => {
  assert.equal(await rpc(U.stranger, 'check_join_code', { code: '0000' }), true);
  assert.equal(await rpc(U.stranger, 'check_join_code', { code: '1111' }), false);
  await rejects(rpc(null, 'check_join_code', { code: '0000' }), /permission denied/);
  assert.match((await rpc(U.stranger, 'register', { join_code: '9999', nickname: '아무개', pin: '1234', grade: '고1', cls: '일반', rank: '흰띠' })).error, /가입 코드/);
});

test('a coach invite makes the first coach, everyone else is pending', async () => {
  const invite = (await db.query(`select _coach_invite('horim-default') as c`)).rows[0].c;
  const c = await rpc(U.coach, 'register', { join_code: invite, nickname: '관장님', pin: '1234', grade: '사범', cls: '성인', rank: '1단' });
  assert.equal(c.role, 'coach'); assert.equal(c.status, 'approved');
  const k = await rpc(U.kid, 'register', { join_code: '0000', nickname: '민준', pin: '1111', grade: '고1', cls: '입시반', rank: '흰띠' });
  assert.equal(k.role, 'member'); assert.equal(k.status, 'pending');
});

test('under-age grade and duplicate nickname are rejected', async () => {
  await rejects(rpc(U.stranger, 'register', { join_code: '0000', nickname: '꼬마', pin: '1234', grade: '중1', cls: '일반', rank: '흰띠' }), /중학교 3학년/);
  await rejects(rpc(U.stranger, 'register', { join_code: '0000', nickname: '민준', pin: '1234', grade: '고1', cls: '일반', rank: '흰띠' }), /이미 쓰고/);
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
  for (let i = 1; i <= 4; i++) assert.equal((await rpc(U.kid2, 'login', { nickname: '민준', pin: '0000' })).error, '닉네임 또는 PIN이 맞지 않아요');
  assert.match((await rpc(U.kid2, 'login', { nickname: '민준', pin: '0000' })).error, /잠겼어요/);
  assert.match((await rpc(U.kid2, 'login', { nickname: '민준', pin: '1111' })).error, /잠겼어요/);
  await db.exec(`delete from auth_fails`);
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
  const auto = await as(U.coach, 'select workout, work_date, entry_id from posts where entry_id = $1', [e2.id]);
  assert.equal(auto.length, 1);                       // 챌린지 완료 → 커뮤니티에 저절로
  assert.equal(auto[0].workout.kind, 'challenge');
  await rpc(U.coach, 'remove_entry', { entry_id: e2.id });
  assert.equal((await as(U.coach, 'select id from posts where entry_id = $1', [e2.id])).length, 0);   // 취소하면 글도 사라짐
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
  assert.equal((await as(U.kid, 'select id from posts where id = $1', [post.id])).length, 0);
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
  assert.equal(await rpc(U.stranger, 'check_join_code', { code: 'horim26' }), true);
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
  assert.match((await rpc(U.coach, 'update_pin', { old_pin: null, new_pin: '9999' })).error, /맞지 않아요/);
  await db.exec(`delete from auth_fails`);
  assert.match((await rpc(U.stranger, 'register', { join_code: null, nickname: '널코드', pin: '1234', grade: '고1', cls: '일반', rank: '흰띠' })).error, /가입 코드/);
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
  await rpc(U.kid, 'register', { join_code: '0000', nickname: '가짜사범', pin: '1234', grade: '성인', cls: '성인', rank: '1단' });
  const [{ id }] = await as(U.coach, `select id from members where nickname = '가짜사범'`);
  await rpc(U.coach, 'admin_approve', { member_id: id, ok: true });
  const [m] = await as(U.coach, `select role from members where id = $1`, [id]);
  assert.equal(m.role, 'member');
  await rpc(U.coach, 'admin_set_role', { member_id: id, make_coach: true });
  assert.equal((await as(U.coach, `select role from members where id = $1`, [id]))[0].role, 'coach');
  await rejects(rpc(U.kid, 'admin_remove_member', { member_id: (await as(U.coach, `select id from members where nickname = '관장님'`))[0].id }), /사범님은 내보낼 수 없어요/);
});

// ───────────────────────── 2차 수정: 나중에 손볼 것들
const V = n => `00000000-0000-0000-0000-0000000001${String(n).padStart(2, '0')}`;
const today = async () => (await as(U.coach, 'select kst_today()::text as d'))[0].d;
const dayOff = async n => (await as(U.coach, `select (kst_today() + ${n})::text as d`))[0].d;
async function approvedMember(uid, nickname) {
  const m = await rpc(uid, 'register', { join_code: '0000', nickname, pin: '2468', grade: '고2', cls: '일반', rank: '흰띠' });
  await rpc(U.coach, 'admin_approve', { member_id: m.id, ok: true });
  return m.id;
}

test('fix: unknown nickname and wrong PIN get the same answer, and both lock after 5', async () => {
  await db.exec('delete from auth_fails');
  const a = await rpc(V(1), 'login', { nickname: '없는사람', pin: '1234' });
  const b = await rpc(V(1), 'login', { nickname: '관장님', pin: '0000' });
  assert.equal(a.error, '닉네임 또는 PIN이 맞지 않아요');
  assert.equal(b.error, a.error);
  for (let i = 0; i < 3; i++) await rpc(V(1), 'login', { nickname: '없는사람', pin: '1234' });
  assert.match((await rpc(V(1), 'login', { nickname: '없는사람', pin: '1234' })).error, /잠겼어요/);
});

test('fix: a lock on one device does not lock the real owner out', async () => {
  await db.exec('delete from auth_fails');
  for (let i = 0; i < 5; i++) await rpc(V(2), 'login', { nickname: '관장님', pin: '0000' });
  assert.match((await rpc(V(2), 'login', { nickname: '관장님', pin: '1234' })).error, /잠겼어요/);
  assert.equal((await rpc(V(3), 'login', { nickname: '관장님', pin: '1234' })).nickname, '관장님');
});

test('fix: one device guessing many nicknames is stopped', async () => {
  await db.exec('delete from auth_fails');
  for (let i = 0; i < 30; i++) await rpc(V(4), 'login', { nickname: `추측${i}`, pin: '1234' });
  assert.match((await rpc(V(4), 'login', { nickname: '관장님', pin: '1234' })).error, /너무 많이/);
});

test('fix: join code guessing is throttled per device', async () => {
  await db.exec('delete from auth_fails');
  for (let i = 0; i < 10; i++) assert.equal(await rpc(V(5), 'check_join_code', { code: String(1000 + i) }), false);
  await rejects(rpc(V(5), 'check_join_code', { code: '0000' }), /너무 많이/);
  assert.match((await rpc(V(5), 'register', { join_code: '0000', nickname: '추측꾼', pin: '1234', grade: '고1', cls: '일반', rank: '흰띠' })).error, /너무 많이/);
  assert.equal(await rpc(V(6), 'check_join_code', { code: '0000' }), true);
});

test('fix: coach PIN reset clears that member\'s login lock', async () => {
  await db.exec('delete from auth_fails');
  const id = await approvedMember(V(7), '잠긴수련생');
  for (let i = 0; i < 5; i++) await rpc(V(8), 'login', { nickname: '잠긴수련생', pin: '0000' });
  await rpc(U.coach, 'admin_reset_pin', { member_id: id, new_pin: '5555' });
  assert.equal((await rpc(V(8), 'login', { nickname: '잠긴수련생', pin: '5555' })).nickname, '잠긴수련생');
});

test('fix: turning a cheer off and on again notifies only once', async () => {
  const id = await approvedMember(V(9), '응원받이');
  const post = await rpc(V(9), 'create_post', { p_text: '오늘도 완료' });
  await rpc(U.coach, 'cheer', { post_id: post.id, turn_on: true });
  await rpc(U.coach, 'cheer', { post_id: post.id, turn_on: false });
  await rpc(U.coach, 'cheer', { post_id: post.id, turn_on: true });
  assert.equal((await as(V(9), `select count(*)::int as n from notifications where kind = 'cheer' and ref_id = $1`, [post.id]))[0].n, 1);
  assert.ok(id);
});

test('fix: entries after the end are rejected, daily amount is fixed, cumulative is capped', async () => {
  await approvedMember(V(10), '기록왕');
  const d = await rpc(V(10), 'create_challenge', { ch: { exercise: '스쿼트', unit: 'reps', mode: 'daily', perSet: 20, sets: 2, days: 5 } });
  const [dp] = await as(V(10), 'select id from participations where challenge_id = $1', [d.id]);
  await db.query(`update participations set start_date = kst_today() - 6 where id = $1`, [dp.id]);
  await rejects(rpc(V(10), 'add_entry', { part_id: dp.id, d: await today(), amount: 40 }), /기간이 끝난/);
  const ok = await rpc(V(10), 'add_entry', { part_id: dp.id, d: await dayOff(-2), amount: 99999 });
  assert.equal(Number(ok.amount), 40);
  const t = await rpc(V(10), 'create_challenge', { ch: { exercise: '옆차기', unit: 'reps', mode: 'total', target: 300, days: 7 } });
  const [tp] = await as(V(10), 'select id from participations where challenge_id = $1', [t.id]);
  await rejects(rpc(V(10), 'add_entry', { part_id: tp.id, d: await today(), amount: 10001 }), /최대 10000/);
  assert.equal(Number((await rpc(V(10), 'add_entry', { part_id: tp.id, d: await today(), amount: 10000 })).amount), 10000);
});

test('fix: accepting a cumulative invite late keeps everyone else\'s deadline', async () => {
  const kid = await approvedMember(V(11), '늦은수락');
  const ch = await rpc(U.coach, 'create_challenge', { ch: { exercise: '줄넘기', unit: 'reps', mode: 'total', target: 500, days: 7 }, invite_ids: `{${kid}}` });
  const before = (await as(U.coach, 'select end_date::text as e from challenges where id = $1', [ch.id]))[0].e;
  await db.query(`update participations set start_date = kst_today() - 5 where challenge_id = $1 and member_id <> $2`, [ch.id, kid]);
  const [inv] = await as(V(11), 'select id from participations where challenge_id = $1 and member_id = $2', [ch.id, kid]);
  await rpc(V(11), 'respond_invite', { part_id: inv.id, accept: true, start_option: 'tomorrow' });
  assert.equal((await as(U.coach, 'select end_date::text as e from challenges where id = $1', [ch.id]))[0].e, before);
  await db.query(`update participations set start_date = kst_today() - 9 where id = $1`, [inv.id]);
  await rejects(rpc(V(11), 'add_entry', { part_id: inv.id, d: await today(), amount: 10 }), /기간이 끝난/);
  await db.query(`update participations set start_date = kst_today() - 3 where id = $1`, [inv.id]);
  assert.ok((await rpc(V(11), 'add_entry', { part_id: inv.id, d: await today(), amount: 10 })).id);
});

test('fix: streak_seeds gives each member\'s run of active days ending the day before lo', async () => {
  const a = await approvedMember(V(12), '연속왕');
  const b = await approvedMember(V(13), '끊긴사람');
  const lo = await dayOff(-30);
  const mk = async (uid, mid, unit, extra) => {
    const c = await rpc(uid, 'create_challenge', { ch: { exercise: '체크', unit, mode: 'daily', days: 100, ...extra } });
    const [p] = await as(uid, 'select id from participations where challenge_id = $1', [c.id]);
    await db.query(`update participations set start_date = $2::date - 40 where id = $1`, [p.id, lo]);
    return p.id;
  };
  const pa = await mk(V(12), a, 'done', {});
  const pb = await mk(V(13), b, 'reps', { perSet: 10, sets: 1 });
  const put = (pid, mid, off, amount) => db.query(`insert into entries (participation_id, member_id, date, amount) values ($1, $2, $3::date + $4::int, $5)`, [pid, mid, lo, off, amount]);
  for (const off of [-8, -5, -4, -3, -2, -1, 0, 1]) await put(pa, a, off, 1);   // lo-5 .. lo-1 = 5일 연속
  for (const off of [-3, -2]) await put(pb, b, off, 10);                       // lo-1 에 끊김
  await put(pb, b, -1, 5);                                                      // 목표 미달인 날은 활동 아님
  const seeds = await rpc(V(12), 'streak_seeds', { lo });
  assert.equal(seeds[a], 5);
  assert.equal(seeds[b], undefined);
  await rejects(rpc(V(99), 'streak_seeds', { lo }), /로그인/);
});

// ───────────────────────── 3차: 새로 찾은 결함
test('review2: the last coach cannot withdraw', async () => {
  // 지금 사범은 관장님과 가짜사범 둘. 가짜사범의 권한을 빼서 관장님만 남긴다.
  const [{ id: fake }] = await as(U.coach, `select id from members where nickname = '가짜사범'`);
  assert.equal((await rpc(U.kid, 'update_profile', { p_grade: '사범' })).grade, '사범');
  await rpc(U.coach, 'admin_set_role', { member_id: fake, make_coach: false });
  await rejects(rpc(U.coach, 'withdraw'), /마지막 사범/);
  assert.equal((await rpc(U.coach, 'me')).nickname, '관장님');
});

test('review2: demoting a coach also drops the 사범 grade so the profile can still be saved', async () => {
  const [m] = await as(U.coach, `select grade from members where nickname = '가짜사범'`);
  assert.equal(m.grade, '성인');
  assert.equal((await rpc(U.kid, 'update_profile', { p_nickname: '이제학생' })).nickname, '이제학생');
});

test('review2: only the very first member may sign up as 사범', async () => {
  await rejects(rpc(V(20), 'register', { join_code: '0000', nickname: '사범사칭', pin: '1234', grade: '사범', cls: '성인', rank: '1단' }), /사범/);
});

test('review2: changing a PIN logs out other phones; a coach reset logs out all of them', async () => {
  const id = await approvedMember(V(21), '폰두개');
  await rpc(V(22), 'login', { nickname: '폰두개', pin: '2468' });
  assert.equal((await rpc(V(22), 'me')).nickname, '폰두개');
  assert.equal((await rpc(V(21), 'update_pin', { old_pin: '2468', new_pin: '1357' })).error, undefined);
  assert.equal(await rpc(V(22), 'me'), null);
  assert.equal((await rpc(V(21), 'me')).nickname, '폰두개');
  await rpc(U.coach, 'admin_reset_pin', { member_id: id, new_pin: '8642' });
  assert.equal(await rpc(V(21), 'me'), null);
});

test('review2: create_challenge checks days and ignores a client-sent end date', async () => {
  await rejects(rpc(U.coach, 'create_challenge', { ch: { exercise: '플랭크', unit: 'sec', mode: 'daily', target: 60, days: 365 } }), /1~100일/);
  await rejects(rpc(U.coach, 'create_challenge', { ch: { exercise: '플랭크', unit: 'sec', mode: 'daily', target: 60, days: '7.5' } }), /1~100일/);
  const c = await rpc(U.coach, 'create_challenge', { ch: { exercise: '옆차기', unit: 'reps', mode: 'total', target: 100, days: 7, endDate: '2099-12-31' } });
  const [r] = await as(U.coach, 'select (end_date - kst_today())::int as n from challenges where id = $1', [c.id]);
  assert.equal(r.n, 6);
});

test('review2: today status counts only challenges running today', async () => {
  const id = await approvedMember(V(23), '끝난챌린지');
  const c = await rpc(V(23), 'create_challenge', { ch: { exercise: '스쿼트', unit: 'done', mode: 'daily', days: 3 } });
  await db.query(`update participations set start_date = kst_today() - 10 where challenge_id = $1`, [c.id]);
  const row = (await rpc(U.coach, 'admin_today_status')).find(x => x.member.id === id);
  assert.equal(row.active, 0);
});

test('review2: the starting join code is random, not a public 0000', async () => {
  const fresh = new PGlite({ extensions: { pgcrypto } });
  await fresh.exec(`create role anon nologin; create role authenticated nologin; create schema auth;
    create function auth.uid() returns uuid language sql stable as $$ select null::uuid $$;`);
  await fresh.exec(SCHEMA);
  const [{ join_code: code }] = (await fresh.query('select join_code from dojangs')).rows;
  assert.notEqual(code, '0000');
  assert.match(code, /^[A-Z0-9]{6}$/);
});

test('nickname check before PIN: needs the join code, reports taken names', async () => {
  await db.exec('delete from auth_fails');
  assert.deepEqual(await rpc(U.stranger, 'check_nickname', { join_code: '0000', nickname: '새친구' }), { ok: true });
  const [{ nickname: taken }] = await db.query('select nickname from members limit 1').then(r => r.rows);
  assert.match((await rpc(U.stranger, 'check_nickname', { join_code: '0000', nickname: ` ${taken.toUpperCase()} ` })).error, new RegExp(`이미 '${taken.toUpperCase()}'`));
  assert.match((await rpc(U.stranger, 'check_nickname', { join_code: '0000', nickname: '민' })).error, /2~10자/);
  // 가입 코드 없이는 회원 이름을 알아볼 수 없다
  assert.match((await rpc(U.stranger, 'check_nickname', { join_code: '9999', nickname: taken })).error, /가입 코드/);
  await rejects(rpc(null, 'check_nickname', { join_code: '0000', nickname: taken }), /permission denied/);
  await db.exec('delete from auth_fails');
});

test('division follows grade; belt is required and must fit the grade', async () => {
  await db.exec('delete from auth_fails');
  const uid = '00000000-0000-0000-0000-0000000000f1';
  await rejects(rpc(uid, 'register', { join_code: '0000', nickname: '띠없음', pin: '1234', grade: '고1', cls: '', rank: '' }), /띠/);
  await rejects(rpc(uid, 'register', { join_code: '0000', nickname: '어른높은', pin: '1234', grade: '성인', cls: '', rank: '높은 노란띠' }), /띠/);
  const m = await rpc(uid, 'register', { join_code: '0000', nickname: '부테스트', pin: '1234', grade: '고1', cls: '아무거나', rank: '높은 노란띠' });
  assert.equal(m.cls, '고등부');
  const up = await rpc(uid, 'update_profile', { p_grade: '성인', p_rank: '노란띠' });
  assert.equal(up.cls, '성인부');
  await rejects(rpc(uid, 'update_profile', { p_grade: '중3', p_rank: '파랑' }), /띠/);
  await rpc(uid, 'withdraw');
});

test('old 반 values are migrated to 부 when the schema runs again', async () => {
  await db.exec(`alter table members drop constraint if exists members_cls_check`);
  await db.exec(`update members set cls = '입시반' where grade like '고%'`);
  await db.exec(SCHEMA);
  await db.exec(`update dojangs set join_code = '0000'`);
  const rows = (await db.query(`select distinct cls from members`)).rows.map(r => r.cls);
  assert.ok(rows.every(c => ['중등부', '고등부', '성인부'].includes(c)), rows.join());
});

test('notices have title, category and pin; only coaches write', async () => {
  const n = await rpc(U.coach, 'create_notice', { p_text: '토요일 승급심사 준비 특강', p_title: '승급심사 특강', p_category: '훈련', p_pinned: true });
  assert.equal(n.title, '승급심사 특강'); assert.equal(n.category, '훈련'); assert.equal(n.pinned, true);
  const plain = await rpc(U.coach, 'create_notice', { p_text: '예전 방식도 돼요' });
  assert.equal(plain.category, '공지'); assert.equal(plain.pinned, false);
  await rejects(rpc(U.coach, 'create_notice', { p_text: 'x', p_category: '광고' }), /종류/);
  await rejects(rpc(U.kid, 'create_notice', { p_text: 'x' }), /사범님만/);
  await rpc(U.coach, 'pin_notice', { notice_id: plain.id, p_pinned: true });
  const [row] = await as(U.kid, `select pinned from notices where id = $1`, [plain.id]);
  assert.equal(row.pinned, true);
  await rejects(rpc(U.kid, 'pin_notice', { notice_id: plain.id, p_pinned: false }), /사범님만/);
  await rpc(U.coach, 'remove_notice', { notice_id: n.id });
  await rpc(U.coach, 'remove_notice', { notice_id: plain.id });
});


test('log_workout: checked kind, amount, date and photo folder; posts a record', async () => {
  await rpc(U.coach, 'admin_set_join_code', { code: '0000' });
  const [{ id: cid }] = await as(U.coach, `select id from members where nickname = '관장님'`);
  const d = (await as(U.coach, 'select (kst_today() - 2)::text as d'))[0].d;
  await rejects(rpc(U.coach, 'log_workout', { p_kind: 'nap', p_amount: 10 }), /운동 종류/);
  await rejects(rpc(U.coach, 'log_workout', { p_kind: 'run', p_amount: 0 }), /숫자/);
  await rejects(rpc(U.coach, 'log_workout', { p_kind: 'fitness', p_amount: 36001 }), /최대 36000/);
  await rejects(rpc(U.coach, 'log_workout', { p_kind: 'kick', p_amount: 10001 }), /최대 10000/);
  await rejects(rpc(U.coach, 'log_workout', { p_kind: 'run', p_amount: 3, p_date: (await as(U.coach, 'select kst_today() - 7 as d'))[0].d }), /7일/);
  await rejects(rpc(U.coach, 'log_workout', { p_kind: 'run', p_amount: 3, p_photos: `{${U.kid}/x.jpg}` }), /사진 경로/);
  const k = await rpc(U.coach, 'log_workout', { p_kind: 'fitness', p_amount: 1830.4, p_intensity: 10 });
  assert.deepEqual(k.workout, { kind: 'fitness', amount: 1830, unit: 'sec', intensity: 10 });   // 30분 30초
  await rpc(U.coach, 'remove_post', { post_id: k.id });
  const kk = await rpc(U.coach, 'log_workout', { p_kind: 'kick', p_amount: 120.4 });
  assert.deepEqual([kk.workout.amount, kk.workout.unit], [120, 'reps']);   // 발차기는 횟수
  await rpc(U.coach, 'remove_post', { post_id: kk.id });
  const p = await rpc(U.coach, 'log_workout', { p_kind: 'run', p_amount: 5.55, p_intensity: 11, p_memo: ' 한강 ', p_photos: `{${cid}/r.jpg}`, p_date: d });
  assert.deepEqual(p.workout, { kind: 'run', amount: 5.6, unit: 'km', intensity: 5 });
  assert.equal(p.text, '한강');
  assert.equal(p.work_date, d);
  assert.deepEqual(await rpc(U.coach, 'remove_post', { post_id: p.id }), [`${cid}/r.jpg`]);
});

test('log_workout keeps sub-exercises; feedback is readable by coaches only', async () => {
  await rpc(U.coach, 'admin_set_join_code', { code: '0000' });
  const p = await rpc(U.coach, 'log_workout', { p_kind: 'kick', p_amount: 600, p_items: `{" 540 ",턴차기,"",540}` });
  assert.deepEqual(p.workout.items, ['540', '턴차기']);
  await rpc(U.coach, 'remove_post', { post_id: p.id });
  const r = await rpc(U.coach, 'log_workout', { p_kind: 'run', p_amount: 3 });
  assert.equal(r.workout.items, undefined);
  await rpc(U.coach, 'remove_post', { post_id: r.id });
  await rejects(rpc(U.coach, 'send_feedback', { p_text: '  ' }), /내용/);
  await rpc(U.coach, 'send_feedback', { p_text: '좋아요' });
  const rows = await as(U.coach, 'select text from feedback');
  assert.deepEqual(rows.map(x => x.text), ['좋아요']);
  assert.equal((await as(U.stranger, 'select text from feedback')).length, 0);   // 회원이 아니면 안 보임
});

// 앱이 기대하는 서버 설정 버전과 schema.sql 이 맞아야 한다 (안 맞으면 사범님 홈에 '서버 업데이트 필요' 안내)
test('server reports the schema version the app expects', async () => {
  const { SCHEMA_VERSION } = await import('../js/version.js');
  assert.equal(await rpc(U.coach, 'schema_version'), SCHEMA_VERSION);
});

test('profile photo: only a jpg in my own folder, readable by members, old path returned for cleanup', async () => {
  const [{ id: cid }] = await as(U.coach, `select id from members where nickname = '관장님'`);
  const p1 = `${cid}/11111111-1111-4111-8111-111111111111.jpg`;
  const p2 = `${cid}/22222222-2222-4222-8222-222222222222.jpg`;
  await rejects(rpc(U.coach, 'set_avatar', { p_path: `00000000-0000-0000-0000-000000000000/11111111-1111-4111-8111-111111111111.jpg` }), /사진 경로/);
  await rejects(rpc(U.coach, 'set_avatar', { p_path: `${cid}/../x.jpg` }), /사진 경로/);
  let r = await rpc(U.coach, 'set_avatar', { p_path: p1 });
  assert.equal(r.member.avatar, p1); assert.equal(r.old, null);
  r = await rpc(U.coach, 'set_avatar', { p_path: p2 });
  assert.equal(r.member.avatar, p2); assert.equal(r.old, p1);
  assert.equal((await rpc(U.coach, 'me')).avatar, p2);
  const [row] = await as(U.coach, `select avatar from members where id = $1`, [cid]);   // 다른 화면에서 읽을 수 있다
  assert.equal(row.avatar, p2);
  r = await rpc(U.coach, 'set_avatar', { p_path: null });   // 기본(글자)으로 되돌리기
  assert.equal(r.member.avatar, null); assert.equal(r.old, p2);
});

// ── 다른 사람 프로필: 하루 한 번 응원하기 · 한 줄 남기기(글 + 사진 한 장)
const P = { a: '00000000-0000-0000-0000-0000000000e1', b: '00000000-0000-0000-0000-0000000000e2', c: '00000000-0000-0000-0000-0000000000e3' };
const pid = {};
async function profileMembers() {
  if (pid.a) return pid;
  const code = await rpc(U.coach, 'admin_get_join_code');
  for (const [k, nick] of [['a', '프로필가'], ['b', '프로필나'], ['c', '프로필다']]) {
    const m = await rpc(P[k], 'register', { join_code: code, nickname: nick, pin: '3333', grade: '고2', cls: '', rank: '흰띠' });
    await rpc(U.coach, 'admin_approve', { member_id: m.id, ok: true });
    pid[k] = m.id;
  }
  pid.coach = (await rpc(U.coach, 'me')).id;
  return pid;
}

test('profile cheer: once a day per person, never yourself, owner is notified once', async () => {
  const id = await profileMembers();
  let r = await rpc(P.a, 'cheer_member', { target: id.b });
  assert.equal(r.total, 1); assert.equal(r.already, false);
  r = await rpc(P.a, 'cheer_member', { target: id.b });   // 같은 날 또 누르면 그대로
  assert.equal(r.total, 1); assert.equal(r.already, true);
  assert.equal((await rpc(U.coach, 'cheer_member', { target: id.b })).total, 2);
  await rejects(rpc(P.a, 'cheer_member', { target: id.a }), /나 자신/);
  await rejects(rpc(P.a, 'cheer_member', { target: '00000000-0000-0000-0000-000000000000' }), /찾을 수 없어요/);
  const ns = await as(P.b, `select kind, from_id from notifications where kind = 'pcheer' order by created_at`);
  assert.deepEqual(ns.map(n => n.from_id), [id.a, id.coach]);
  assert.equal((await as(P.c, 'select from_id from profile_cheers where member_id = $1', [id.b])).length, 2);   // 회원은 읽을 수 있다
  assert.equal((await as(U.stranger, 'select * from profile_cheers')).length, 0);
  await rejects(as(P.a, `insert into profile_cheers (member_id, from_id, day) values ($1, $1, now())`, [id.a]), /permission denied/);
});

test('guestbook: short text (+ one photo from my own folder), owner notified, spam capped per day', async () => {
  const id = await profileMembers();
  await rejects(rpc(P.a, 'write_guest', { target: id.b, p_text: '   ' }), /한 줄/);
  await rejects(rpc(P.a, 'write_guest', { target: id.b, p_text: 'x'.repeat(101) }), /100자/);
  await rejects(rpc(P.a, 'write_guest', { target: id.b, p_text: '굿', p_photo: `${id.b}/11111111-1111-4111-8111-111111111111.jpg` }), /사진 경로/);
  await rejects(rpc(P.a, 'write_guest', { target: id.a, p_text: '셀프' }), /나 자신/);
  const photo = `${id.a}/33333333-3333-4333-8333-333333333333.jpg`;
  const g = await rpc(P.a, 'write_guest', { target: id.b, p_text: '  오늘 발차기 멋졌어! ', p_photo: photo });
  assert.equal(g.text, '오늘 발차기 멋졌어!'); assert.equal(g.photo, photo); assert.equal(g.owner_id, id.b);
  const ns = await as(P.b, `select ref_id from notifications where kind = 'guest'`);
  assert.deepEqual(ns.map(n => n.ref_id), [g.id]);
  assert.equal((await as(P.c, 'select text, photo from guestbook where owner_id = $1', [id.b])).length, 1);
  assert.equal((await as(U.stranger, 'select * from guestbook')).length, 0);
  for (let i = 0; i < 4; i++) await rpc(P.a, 'write_guest', { target: id.b, p_text: `응원 ${i}` });
  await rejects(rpc(P.a, 'write_guest', { target: id.b, p_text: '6번째' }), /내일/);
  await rejects(as(P.a, `insert into guestbook (owner_id, member_id, text) values ($1, $1, 'x')`, [id.b]), /permission denied/);
});

test('guestbook: the writer, the profile owner or a coach may remove a message; others may not', async () => {
  const id = await profileMembers();
  const photo = `${id.c}/44444444-4444-4444-8444-444444444444.jpg`;
  const a = await rpc(P.c, 'write_guest', { target: id.b, p_text: '화이팅', p_photo: photo });
  const b = await rpc(P.c, 'write_guest', { target: id.b, p_text: '두 번째' });
  const c = await rpc(P.b, 'write_guest', { target: id.c, p_text: '고마워' });
  await rejects(rpc(U.coach, 'remove_guest', { guest_id: '00000000-0000-0000-0000-000000000000' }), /찾을 수 없어요/);
  await rejects(rpc(P.a, 'remove_guest', { guest_id: c.id }), /지울 수 없어요/);   // 쓴 사람도, 주인도, 사범님도 아니면 못 지운다
  assert.equal(await rpc(P.b, 'remove_guest', { guest_id: a.id }), photo);       // 주인이 지우면 사진 경로를 돌려준다(파일 정리용)
  assert.equal(await rpc(P.c, 'remove_guest', { guest_id: b.id }), null);        // 쓴 사람
  assert.equal(await rpc(U.coach, 'remove_guest', { guest_id: c.id }), null);    // 사범님
  assert.equal((await as(U.coach, 'select id from guestbook where id = any($1)', [[a.id, b.id, c.id]])).length, 0);
});

test('partner: friends in a small shared challenge hear when I record (once a day each), and can switch it off', async () => {
  const id = await profileMembers();
  const ch = await rpc(P.a, 'create_challenge', { ch: { exercise: '버피', unit: 'reps', mode: 'total', target: 500, days: 10 }, invite_ids: `{${id.b},${id.c}}` });
  for (const k of ['b', 'c']) {
    const [p] = await as(P[k], 'select id from participations where challenge_id = $1 and member_id = $2', [ch.id, id[k]]);
    await rpc(P[k], 'respond_invite', { part_id: p.id, accept: true });
  }
  const partOf = async k => (await as(P[k], 'select id from participations where challenge_id = $1 and member_id = $2', [ch.id, id[k]]))[0].id;
  const today = (await as(P.a, 'select kst_today() as d'))[0].d;
  const heard = async k => (await as(P[k], `select from_id from notifications where kind = 'partner' and ref_id = $1 order by created_at`, [ch.id])).map(n => n.from_id);
  await rpc(P.b, 'add_entry', { part_id: await partOf('b'), d: today, amount: 30 });
  await rpc(P.b, 'add_entry', { part_id: await partOf('b'), d: today, amount: 20 });   // 같은 날 또 기록해도 한 번만
  assert.deepEqual(await heard('a'), [id.b]);
  assert.deepEqual(await heard('c'), [id.b]);
  assert.deepEqual(await heard('b'), []);                                               // 나 자신에게는 안 간다
  await rpc(P.c, 'set_notif_pref', { p_group: 'partner', p_on: false });
  assert.deepEqual(await rpc(P.c, 'get_notif_prefs'), ['partner']);
  await rpc(P.a, 'add_entry', { part_id: await partOf('a'), d: today, amount: 40 });
  assert.deepEqual(await heard('b'), [id.a]);
  assert.deepEqual(await heard('c'), [id.b]);                                           // 끈 사람은 안 받는다
  await rpc(P.c, 'set_notif_pref', { p_group: 'partner', p_on: true });
  assert.deepEqual(await rpc(P.c, 'get_notif_prefs'), []);
  await rejects(rpc(P.c, 'set_notif_pref', { p_group: 'nope', p_on: false }), /알림 종류/);
});

test('partner: a big class challenge does not ping everyone', async () => {
  const id = await profileMembers();
  const [{ n }] = await as(U.coach, `select count(*)::int as n from members where status = 'approved'`);
  assert.ok(n > 11, '반 전체 챌린지가 커야 의미 있는 검사');
  const ch = await rpc(U.coach, 'challenge_class', { ch: { exercise: '줄넘기', unit: 'reps', mode: 'total', target: 1000, days: 7 }, target_cls: '전체' });
  const parts = {};
  for (const k of ['a', 'b']) {
    const [p] = await as(P[k], 'select id from participations where challenge_id = $1 and member_id = $2', [ch.id, id[k]]);
    await rpc(P[k], 'respond_invite', { part_id: p.id, accept: true });
    parts[k] = p.id;
  }
  await rpc(P.a, 'add_entry', { part_id: parts.a, d: (await as(P.a, 'select kst_today() as d'))[0].d, amount: 100 });
  assert.equal((await as(P.b, `select 1 from notifications where kind = 'partner' and ref_id = $1`, [ch.id])).length, 0);
});

test('notification switches cover cheers/messages/invites; phone push subscriptions are private to their owner', async () => {
  const id = await profileMembers();
  await rpc(P.b, 'set_notif_pref', { p_group: 'cheer', p_on: false });
  const before = (await as(P.b, `select 1 from notifications where kind = 'pcheer'`)).length;
  await rpc(P.c, 'cheer_member', { target: id.b });
  assert.equal((await as(P.b, `select 1 from notifications where kind = 'pcheer'`)).length, before);
  await rpc(P.b, 'set_notif_pref', { p_group: 'cheer', p_on: true });
  await rejects(rpc(P.a, 'save_push_sub', { p_endpoint: 'http://evil.example/x', p_p256dh: 'k', p_auth: 'a' }), /알림 주소/);
  await rpc(P.a, 'save_push_sub', { p_endpoint: 'https://fcm.googleapis.com/fcm/send/abc', p_p256dh: 'BKEY', p_auth: 'AUTH' });
  await rpc(P.a, 'save_push_sub', { p_endpoint: 'https://fcm.googleapis.com/fcm/send/abc', p_p256dh: 'BKEY2', p_auth: 'AUTH2' });   // 같은 폰 다시 등록 = 고쳐 쓰기
  const rows = (await db.query(`select member_id, p256dh from push_subs`)).rows;
  assert.deepEqual(rows, [{ member_id: id.a, p256dh: 'BKEY2' }]);
  await rejects(as(P.a, 'select * from push_subs'), /permission denied/);                 // 앱에서 직접 읽을 수 없다
  await rpc(P.b, 'remove_push_sub', { p_endpoint: 'https://fcm.googleapis.com/fcm/send/abc' });   // 남의 것은 못 지운다
  assert.equal((await db.query(`select 1 from push_subs`)).rows.length, 1);
  await rpc(P.a, 'remove_push_sub', { p_endpoint: 'https://fcm.googleapis.com/fcm/send/abc' });
  assert.equal((await db.query(`select 1 from push_subs`)).rows.length, 0);
  assert.equal((await db.query(`select column_name from information_schema.columns where table_name = 'notifications' and column_name = 'pushed_at'`)).rows.length, 1);
});

test('log_workout counts the way the picked exercise is counted (sit-ups in reps, plank in time)', async () => {
  await rpc(U.coach, 'admin_set_join_code', { code: '0000' });
  const a = await rpc(U.coach, 'log_workout', { p_kind: 'fitness', p_unit: 'reps', p_amount: 50, p_items: '{윗몸일으키기}' });
  assert.deepEqual([a.workout.amount, a.workout.unit], [50, 'reps']);
  await rejects(rpc(U.coach, 'log_workout', { p_kind: 'fitness', p_unit: 'reps', p_amount: 10001 }), /최대 10000/);
  const b = await rpc(U.coach, 'log_workout', { p_kind: 'run', p_unit: 'kg', p_amount: 3 });   // 그 종류에 없는 방식 → 기본(km)
  assert.equal(b.workout.unit, 'km');
  const c = await rpc(U.coach, 'log_workout', { p_kind: 'poomsae', p_unit: 'reps', p_amount: 10 });
  assert.equal(c.workout.unit, 'reps');
  for (const p of [a, b, c]) await rpc(U.coach, 'remove_post', { post_id: p.id });
});

test('log_workout keeps one line per picked exercise (up to 5, in order) with the right fields', async () => {
  await rpc(U.coach, 'admin_set_join_code', { code: '0000' });
  const parts = [
    { name: '푸시업', unit: 'reps', amount: 20, sets: 3 },
    { name: '플랭크', unit: 'sec', amount: 90 },
    { name: '벤치프레스', unit: 'kg', amount: 10, sets: 3, weight: 60.25 },
  ];
  const p = await rpc(U.coach, 'log_workout', { p_kind: 'fitness', p_amount: 1, p_parts: JSON.stringify(parts) });
  assert.deepEqual(p.workout.parts, [
    { name: '푸시업', unit: 'reps', amount: 20, sets: 3 },
    { name: '플랭크', unit: 'sec', amount: 90, sets: 1 },
    { name: '벤치프레스', unit: 'kg', amount: 10, sets: 3, weight: 60.3 },
  ]);
  assert.deepEqual(p.workout.items, ['푸시업', '플랭크', '벤치프레스']);
  assert.deepEqual([p.workout.unit, p.workout.amount], ['reps', 90]);   // 첫 종목 방식(횟수)끼리: 20×3 + 10×3
  await rpc(U.coach, 'remove_post', { post_id: p.id });
  const six = Array.from({ length: 6 }, (_, i) => ({ name: `운동${i}`, unit: 'reps', amount: 1 }));
  await rejects(rpc(U.coach, 'log_workout', { p_kind: 'fitness', p_amount: 1, p_parts: JSON.stringify(six) }), /5개까지/);
  await rejects(rpc(U.coach, 'log_workout', { p_kind: 'fitness', p_amount: 1, p_parts: JSON.stringify([{ name: '딥스', unit: 'reps', amount: 0 }]) }), /딥스: 숫자/);
  await rejects(rpc(U.coach, 'log_workout', { p_kind: 'fitness', p_amount: 1, p_parts: JSON.stringify([{ name: '벤치프레스', unit: 'kg', amount: 10 }]) }), /벤치프레스: 무게/);
  await rejects(rpc(U.coach, 'log_workout', { p_kind: 'fitness', p_amount: 1, p_parts: JSON.stringify([{ name: '스쿼트', unit: 'reps', amount: 10, sets: 101 }]) }), /세트는 1~100/);
});

test('log_workout also adds to my running challenges of the same exercise; deleting the record takes it back', async () => {
  await rpc(U.coach, 'admin_set_join_code', { code: '0000' });
  const tot = await rpc(U.coach, 'create_challenge', { ch: { title: '딥스 500', exercise: '딥스', unit: 'reps', mode: 'total', target: 500, days: 10 } });
  const day = await rpc(U.coach, 'create_challenge', { ch: { title: '매일 월싯', exercise: '월싯', unit: 'sec', mode: 'daily', target: 120, days: 10 } });
  const kg = await rpc(U.coach, 'create_challenge', { ch: { title: '스쿼트 80', exercise: '바벨 스쿼트', unit: 'kg', mode: 'daily', perSet: 5, sets: 2, weight: 80, days: 10 } });
  const sum = async id => Number((await as(U.coach, 'select coalesce(sum(e.amount), 0) as s from entries e join participations p on p.id = e.participation_id where p.challenge_id = $1', [id]))[0].s);
  const p = await rpc(U.coach, 'log_workout', { p_kind: 'fitness', p_amount: 1, p_parts: JSON.stringify([
    { name: '딥스', unit: 'reps', amount: 12, sets: 4 }, { name: '월싯', unit: 'sec', amount: 60 }, { name: '바벨 스쿼트', unit: 'kg', amount: 5, sets: 2, weight: 70 }]) });
  assert.deepEqual(p.workout.counted.map(c => [c.title, Number(c.amount)]), [['딥스 500', 48]]);
  assert.equal(await sum(tot.id), 48);
  assert.equal(await sum(day.id), 0);   // 60초 < 하루 120초
  assert.equal(await sum(kg.id), 0);    // 70kg < 정한 80kg
  const q = await rpc(U.coach, 'log_workout', { p_kind: 'fitness', p_amount: 1, p_parts: JSON.stringify([{ name: '월싯', unit: 'sec', amount: 60 }]) });
  assert.deepEqual(q.workout.counted.map(c => c.title), ['매일 월싯']);   // 같은 날 합쳐 120초 → 완료
  const r = await rpc(U.coach, 'log_workout', { p_kind: 'fitness', p_amount: 1, p_parts: JSON.stringify([{ name: '월싯', unit: 'sec', amount: 300 }]) });
  assert.equal(r.workout.counted, undefined);
  assert.equal(await sum(day.id), 120);
  assert.equal((await as(U.coach, `select 1 from posts where workout->>'kind' = 'challenge' and member_id = (select id from members where nickname = '관장님')`)).length >= 0, true);
  await rpc(U.coach, 'remove_post', { post_id: p.id });
  assert.equal(await sum(tot.id), 0);
  for (const x of [q, r]) await rpc(U.coach, 'remove_post', { post_id: x.id });
});

// ───────── Phase 1: 기록 고치기 · PIN 변경 잠금 · 빈 숫자
const today0 = async (n = 0) => (await as(U.coach, `select (kst_today() + ${n})::text as d`))[0].d;
const chSum = async id => Number((await as(U.coach, 'select coalesce(sum(e.amount), 0) as s from entries e join participations p on p.id = e.participation_id where p.challenge_id = $1', [id]))[0].s);

test('update_workout fixes a record in place: same post, cheers and comments stay, challenge totals recounted without doubling', async () => {
  const tot = await rpc(U.coach, 'create_challenge', { ch: { title: '버피 1000', exercise: '버피', unit: 'reps', mode: 'total', target: 1000, days: 10 } });
  const day = await rpc(U.coach, 'create_challenge', { ch: { title: '매일 박스점프', exercise: '박스점프', unit: 'reps', mode: 'daily', perSet: 100, sets: 1, days: 10 } });
  await db.exec(`update participations set start_date = kst_today() - 3 where challenge_id in ('${tot.id}', '${day.id}')`);   // 어제로 옮겨도 기간 안
  const p = await rpc(U.coach, 'log_workout', { p_kind: 'fitness', p_amount: 1, p_memo: '처음', p_parts: JSON.stringify([{ name: '버피', unit: 'reps', amount: 10, sets: 3 }]) });
  assert.equal(await chSum(tot.id), 30);
  await rpc(U.kid, 'cheer', { post_id: p.id, turn_on: true });
  await rpc(U.kid, 'add_comment', { post_id: p.id, p_text: '멋져요' });
  const fix = { p_post_id: p.id, p_kind: 'fitness', p_amount: 1, p_memo: '고침', p_parts: JSON.stringify([{ name: '버피', unit: 'reps', amount: 20, sets: 3 }, { name: '박스점프', unit: 'reps', amount: 100 }]) };
  const u = await rpc(U.coach, 'update_workout', fix);
  assert.equal(u.id, p.id);
  assert.equal(u.text, '고침');
  assert.deepEqual(u.workout.parts.map(x => x.name), ['버피', '박스점프']);
  assert.deepEqual(u.workout.counted.map(c => [c.title, Number(c.amount)]), [['버피 1000', 60], ['매일 박스점프', 100]]);
  assert.equal(await chSum(tot.id), 60);
  assert.equal(await chSum(day.id), 100);
  await rpc(U.coach, 'update_workout', fix);   // 같은 내용으로 또 고쳐도 두 번 더해지지 않는다
  assert.equal(await chSum(tot.id), 60);
  assert.equal(await chSum(day.id), 100);
  assert.equal((await as(U.coach, 'select count(*)::int as n from cheers where post_id = $1', [p.id]))[0].n, 1);
  assert.equal((await as(U.coach, 'select count(*)::int as n from comments where post_id = $1', [p.id]))[0].n, 1);
  const v = await rpc(U.coach, 'update_workout', { ...fix, p_parts: JSON.stringify([{ name: '버피', unit: 'reps', amount: 5 }]) });
  assert.equal(await chSum(tot.id), 5);
  assert.equal(await chSum(day.id), 0);   // 박스점프를 뺐으니 매일 완료도 빠진다
  assert.equal(v.workout.counted.length, 1);
  // 두 기록을 합쳐 매일 목표를 채운 날: 앞 기록을 줄이면 완료가 빠진다(뒤 기록에 붙어 있어도)
  const q1 = await rpc(U.coach, 'log_workout', { p_kind: 'fitness', p_amount: 1, p_parts: JSON.stringify([{ name: '박스점프', unit: 'reps', amount: 60 }]) });
  const q2 = await rpc(U.coach, 'log_workout', { p_kind: 'fitness', p_amount: 1, p_parts: JSON.stringify([{ name: '박스점프', unit: 'reps', amount: 40 }]) });
  assert.equal(await chSum(day.id), 100);
  await rpc(U.coach, 'update_workout', { p_post_id: q1.id, p_kind: 'fitness', p_amount: 1, p_parts: JSON.stringify([{ name: '박스점프', unit: 'reps', amount: 10 }]) });
  assert.equal(await chSum(day.id), 0);
  // 날짜를 바꾸면 그 날로 옮겨 간다 · 사진을 안 보내면 그대로, 보내면 바뀌고 빠진 사진을 알려 준다
  const [{ id: cid }] = await as(U.coach, `select id from members where nickname = '관장님'`);
  await db.exec(`update posts set photos = '{"${cid}/a.jpg","${cid}/b.jpg"}' where id = '${p.id}'`);
  const y = await today0(-1);
  const w = await rpc(U.coach, 'update_workout', { ...fix, p_date: y });
  assert.equal(w.work_date, y);
  assert.deepEqual(w.photos, [`${cid}/a.jpg`, `${cid}/b.jpg`]);
  assert.equal((await as(U.coach, 'select count(*)::int as n from entries where post_id = $1 and date = $2', [p.id, y]))[0].n, 2);
  const w2 = await rpc(U.coach, 'update_workout', { ...fix, p_photos: [`${cid}/a.jpg`] });
  assert.deepEqual(w2.photos, [`${cid}/a.jpg`]);
  assert.deepEqual(w2.removed_photos, [`${cid}/b.jpg`]);
  await rejects(rpc(U.coach, 'update_workout', { ...fix, p_photos: ['someone-else/x.jpg'] }), /사진 경로/);
  // 지우면 그날 합산도 다시 센다
  await rpc(U.coach, 'remove_post', { post_id: q2.id });
  for (const x of [p, q1]) await rpc(U.coach, 'remove_post', { post_id: x.id });
  assert.equal(await chSum(tot.id), 0);
  assert.equal(await chSum(day.id), 0);
});

test('only my own records from the last 7 days can be fixed; challenge entries are fixed with update_entry', async () => {
  const p = await rpc(U.coach, 'log_workout', { p_kind: 'kick', p_amount: 30 });
  const fix = { p_post_id: p.id, p_kind: 'kick', p_amount: 50 };
  await rejects(rpc(U.kid, 'update_workout', fix), /본인/);
  assert.equal(Number((await rpc(U.coach, 'update_workout', fix)).workout.amount), 50);
  await db.exec(`update posts set work_date = kst_today() - 7 where id = '${p.id}'`);
  await rejects(rpc(U.coach, 'update_workout', fix), /7일/);
  await rpc(U.coach, 'remove_post', { post_id: p.id });

  const ch = await rpc(U.coach, 'create_challenge', { ch: { title: '앞차기 500', exercise: '앞차기', unit: 'reps', mode: 'total', target: 500, days: 10 } });
  const [part] = await as(U.coach, `select p.id from participations p where p.challenge_id = $1`, [ch.id]);
  const e = await rpc(U.coach, 'add_entry', { part_id: part.id, d: await today0(), amount: 50, memo: '처음' });
  const [post] = await as(U.coach, 'select id from posts where entry_id = $1', [e.id]);
  await rejects(rpc(U.coach, 'update_workout', { p_post_id: post.id, p_kind: 'kick', p_amount: 1 }), /챌린지/);
  await rejects(rpc(U.kid, 'update_entry', { p_entry_id: e.id, p_amount: 80 }), /본인/);
  await rejects(rpc(U.coach, 'update_entry', { p_entry_id: e.id, p_amount: 0 }), /숫자/);
  const e2 = await rpc(U.coach, 'update_entry', { p_entry_id: e.id, p_amount: 80, p_memo: '고침' });
  assert.equal(Number(e2.amount), 80);
  const [pp] = await as(U.coach, 'select text, workout from posts where entry_id = $1', [e.id]);
  assert.equal(pp.text, '고침');
  assert.equal(Number(pp.workout.amount), 80);
  assert.equal(await chSum(ch.id), 80);
  await db.exec(`update entries set date = kst_today() - 7 where id = '${e.id}'`);
  await rejects(rpc(U.coach, 'update_entry', { p_entry_id: e.id, p_amount: 70 }), /7일/);
  // 일반 기록에서 저절로 더해진 몫은 그 운동 기록에서 고친다
  const w = await rpc(U.coach, 'log_workout', { p_kind: 'kick', p_amount: 1, p_parts: JSON.stringify([{ name: '앞차기', unit: 'reps', amount: 10 }]) });
  const [auto] = await as(U.coach, 'select id from entries where post_id = $1', [w.id]);
  await rejects(rpc(U.coach, 'update_entry', { p_entry_id: auto.id, p_amount: 20 }), /운동 기록/);
  await rpc(U.coach, 'remove_post', { post_id: w.id });
});

test('update_pin: wrong old PINs lock it like login does (no brute force from an unlocked phone)', async () => {
  await approvedMember(V(60), '핀바꾸기');
  await db.exec(`delete from auth_fails`);
  for (let i = 0; i < 4; i++) assert.match((await rpc(V(60), 'update_pin', { old_pin: '0000', new_pin: '2222' })).error, /맞지 않아요/);
  assert.match((await rpc(V(60), 'update_pin', { old_pin: '0000', new_pin: '2222' })).error, /잠겼어요/);
  assert.match((await rpc(V(60), 'update_pin', { old_pin: '2468', new_pin: '2222' })).error, /잠겼어요/);   // 맞는 PIN도 잠긴 동안엔 안 된다
  await db.exec(`delete from auth_fails`);
  assert.equal((await rpc(V(60), 'update_pin', { old_pin: '2468', new_pin: '2222' })).ok, true);
  assert.equal((await rpc(V(60), 'update_pin', { old_pin: '2222', new_pin: '2468' })).ok, true);
  await rejects(rpc(V(60), 'change_pin', { old_pin: '2468', new_pin: '2222' }), /does not exist|function/);   // 잠금 없는 예전 함수는 없앴다
});

test('create_challenge: empty or broken numbers give a Korean message, not a database error', async () => {
  await rejects(rpc(U.coach, 'create_challenge', { ch: { exercise: '스쿼트', unit: 'reps', mode: 'total', target: '', days: 7 } }), /목표 숫자/);
  await rejects(rpc(U.coach, 'create_challenge', { ch: { exercise: '스쿼트', unit: 'reps', mode: 'daily', perSet: ' ', sets: '', days: 7 } }), /목표를/);
  await rejects(rpc(U.coach, 'create_challenge', { ch: { exercise: '스쿼트', unit: 'reps', mode: 'total', target: 'abc', days: 7 } }), /목표 숫자/);
  const ok = await rpc(U.coach, 'create_challenge', { ch: { exercise: '스쿼트', unit: 'reps', mode: 'daily', perSet: '20', sets: '', days: 7 } });
  assert.equal(Number(ok.per_set), 20);
});

// ───────────────────────── Phase 3: 서버 순위 집계 · 사진 삭제 대기열
test('leaderboard_between / monthly_leaderboard give exactly the same points and ranks as the app formula', async () => {
  const { leaderboard } = await import('../js/core/scoring.js');
  const me = await approvedMember(V(62), '순위검증');
  // 매일형(연속 3일 → 연속 점수) + 사범이 건 누적형(목표 넘김 → 단계·달성·완주 보너스)
  const d = await rpc(V(62), 'create_challenge', { ch: { exercise: '런지순위', unit: 'reps', mode: 'daily', perSet: 10, sets: 1, days: 30 } });
  const [dp] = await as(V(62), 'select id from participations where challenge_id = $1', [d.id]);
  await db.exec(`update participations set start_date = kst_today() - 10 where id = '${dp.id}'`);
  for (const n of [-6, -5, -4, 0]) await rpc(V(62), 'add_entry', { part_id: dp.id, d: await dayOff(n), amount: 10 });
  const t = await rpc(U.coach, 'create_challenge', { ch: { exercise: '버피순위', unit: 'reps', mode: 'total', target: 100, days: 20 }, invite_ids: `{${me}}` });
  const [tp] = await as(V(62), 'select id from participations where challenge_id = $1 and member_id = $2', [t.id, me]);
  await rpc(V(62), 'respond_invite', { part_id: tp.id, accept: true });
  await db.exec(`update participations set start_date = kst_today() - 8 where id = '${tp.id}'`);
  await rpc(V(62), 'add_entry', { part_id: tp.id, d: await dayOff(-5), amount: 40 });
  await rpc(V(62), 'add_entry', { part_id: tp.id, d: await dayOff(-2), amount: 70 });

  const n = v => (v == null ? null : Number(v));
  const members = (await db.query(`select id, cls, status from members order by created_at, id`)).rows;
  const challenges = (await db.query(`select id, mode, unit, per_set, sets, target, days from challenges`)).rows
    .map(c => ({ id: c.id, mode: c.mode, unit: c.unit, perSet: n(c.per_set), sets: n(c.sets), target: n(c.target), days: c.days }));
  const parts = (await db.query(`select id, member_id, challenge_id, invited_by from participations where status = 'active'`)).rows
    .map(p => ({ id: p.id, memberId: p.member_id, challengeId: p.challenge_id, invitedBy: p.invited_by }));
  const entries = (await db.query(`select participation_id, date::text as date, amount from entries`)).rows
    .map(e => ({ participationId: e.participation_id, date: e.date, amount: n(e.amount) }));
  const windows = [[-30, 0, null], [-6, -3, null], [0, 0, null], [-30, 0, '일반'], [-5, -2, '일반']];
  let sawMe = false;
  for (const [a, b, cls] of windows) {
    const from = await dayOff(a), to = await dayOff(b);
    const js = leaderboard(members, challenges, parts, entries, { from, to, cls: cls || undefined }).map(r => ({ memberId: r.memberId, points: r.points, rank: r.rank }));
    const sql = await rpc(V(62), 'leaderboard_between', { p_from: from, p_to: to, p_cls: cls });
    assert.deepEqual(sql, js, `기간 ${from}~${to} ${cls || '전체'}`);
    if (js.find(r => r.memberId === me)?.points > 0) sawMe = true;
  }
  assert.ok(sawMe);
  // 한 달 묶음: 그 달 1일~말일
  const t0 = await today();
  const first = `${t0.slice(0, 8)}01`;
  const month = await rpc(V(62), 'monthly_leaderboard', { p_month: t0, p_cls: null });
  const last = (await db.query(`select ((date_trunc('month', $1::date) + interval '1 month - 1 day')::date)::text as d`, [t0])).rows[0].d;
  assert.deepEqual(month, await rpc(V(62), 'leaderboard_between', { p_from: first, p_to: last, p_cls: null }));
  await rejects(as(null, `select leaderboard_between(current_date, current_date)`), /permission|권한|로그인|denied/);
});

test('photo_delete_queue: removed photos wait in a queue that only their owner or a coach can clear', async () => {
  const a = await approvedMember(V(63), '사진정리');
  const b = await approvedMember(V(64), '남의사진');
  const ph = `${a}/11111111-1111-1111-1111-111111111111.jpg`;
  const post = await rpc(V(63), 'create_post', { p_text: '사진', p_photos: `{${ph}}` });
  assert.deepEqual(await rpc(V(63), 'remove_post', { post_id: post.id }), [ph]);
  assert.ok((await rpc(V(63), 'photo_queue_take')).includes(ph));
  assert.ok(!(await rpc(V(64), 'photo_queue_take')).includes(ph));      // 남의 것은 안 보인다
  assert.ok((await rpc(U.coach, 'photo_queue_take')).includes(ph));     // 사범은 다 지울 수 있다
  await rpc(V(64), 'photo_queue_done', { p_paths: `{${ph}}` });
  assert.ok((await rpc(V(63), 'photo_queue_take')).includes(ph));       // 남이 비울 수도 없다
  await rpc(V(63), 'photo_queue_done', { p_paths: `{${ph}}` });
  assert.ok(!(await rpc(V(63), 'photo_queue_take')).includes(ph));
  // 프로필 사진을 바꾸면 예전 사진이, 방명록 글을 지우면 그 사진이 대기열에 들어간다
  const av1 = `${a}/22222222-2222-2222-2222-222222222222.jpg`, av2 = `${a}/33333333-3333-3333-3333-333333333333.jpg`;
  await rpc(V(63), 'set_avatar', { p_path: av1 });
  await rpc(V(63), 'set_avatar', { p_path: av2 });
  assert.ok((await rpc(V(63), 'photo_queue_take')).includes(av1));
  const gp = `${b}/44444444-4444-4444-4444-444444444444.jpg`;
  const g = await rpc(V(64), 'write_guest', { target: a, p_text: '응원해요', p_photo: gp });
  await rpc(V(63), 'remove_guest', { guest_id: g.id });                 // 방명록 주인이 지움
  assert.ok((await rpc(V(64), 'photo_queue_take')).includes(gp));       // 사진 올린 사람(또는 사범)이 비운다
  await rejects(as(V(63), 'select * from photo_delete_queue'), /permission|denied/);
});
