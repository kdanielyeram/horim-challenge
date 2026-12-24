// 여러 도장(지점) 분리: 진짜 Postgres 에서 "다른 도장 것은 읽지도 바꾸지도 못한다"를 확인한다.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';

const read = p => readFileSync(new URL(p, import.meta.url), 'utf8');
const SCHEMA = read('../supabase/schema.sql'), OLD = read('./fixtures/schema-v28.sql'), ROLLBACK = read('../supabase/rollback-to-28.sql');
const BOOT = `
  create role anon nologin; create role authenticated nologin;
  create schema auth;
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
  grant usage on schema auth, public to anon, authenticated;
  grant execute on function auth.uid() to anon, authenticated;
  create schema extensions; create extension pgcrypto schema extensions;
  grant usage on schema extensions to anon, authenticated;
  set search_path = public, extensions;`;
const STORAGE = `
  create schema storage;
  create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
  create table storage.objects (bucket_id text, name text, primary key (bucket_id, name));
  alter table storage.objects enable row level security;
  create function storage.foldername(name text) returns text[] language sql immutable as $$ select (string_to_array(name, '/'))[1:cardinality(string_to_array(name, '/')) - 1] $$;
  grant usage on schema storage to authenticated; grant select, insert, delete on storage.objects to authenticated;
  grant execute on function storage.foldername(text) to authenticated;`;
const make = async (storage = true) => { const d = new PGlite({ extensions: { pgcrypto } }); await d.exec(BOOT); if (storage) await d.exec(STORAGE); return d; };
const client = db => {
  const as = async (uid, sql, params = []) => {
    await db.exec('reset role'); await db.query(`select set_config('test.uid', $1, false)`, [uid || '']);
    await db.exec(uid ? 'set role authenticated' : 'set role anon');
    try { return (await db.query(sql, params)).rows; } finally { await db.exec('reset role'); }
  };
  const rpc = async (uid, fn, args = {}) => { const k = Object.keys(args); return (await as(uid, `select ${fn}(${k.map((x, i) => `${x} => $${i + 1}`).join(', ')}) as r`, Object.values(args)))[0].r; };
  const root = async (sql, params) => (await db.query(sql, params)).rows;
  return { as, rpc, root };
};
const U = n => `00000000-0000-0000-0000-0000000009${String(n).padStart(2, '0')}`;
const rejects = (p, re) => assert.rejects(p, e => { assert.match(e.message, re); return true; });
const PIC = '11111111-1111-1111-1111-111111111111.jpg';

let db, as, rpc, root, inviteB;
const A = { coach: U(1), kid: U(2) }, B = { coach: U(3), kid: U(4) };
const id = {};
const reg = (uid, code, nickname, dojang, extra = {}) => rpc(uid, 'register', { join_code: code, nickname, pin: '1234', grade: '고1', cls: '', rank: '흰띠', ...(dojang ? { p_dojang: dojang } : {}), ...extra });

before(async () => {
  db = await make(); await db.exec(SCHEMA); await db.exec(SCHEMA);
  ({ as, rpc, root } = client(db));
  await db.exec(`update dojangs set join_code = 'AAAA' where slug = 'horim-default'`);
  const inviteA = (await root(`select _coach_invite('horim-default') as c`))[0].c;
  inviteB = (await root(`select * from _open_dojang('horim-sinlim', '호림 신림점', 'BBBB')`))[0].coach_code;
  id.ac = (await reg(A.coach, inviteA, '관장', 'horim-default', { grade: '사범' })).id;
  id.bc = (await reg(B.coach, inviteB, '관장', 'horim-sinlim', { grade: '사범' })).id;   // 같은 닉네임도 도장이 다르면 괜찮다
  id.ak = (await reg(A.kid, 'AAAA', '민준', null)).id;
  id.bk = (await reg(B.kid, 'BBBB', '민준', 'horim-sinlim')).id;
  await rpc(A.coach, 'admin_approve', { member_id: id.ak, ok: true });
  await rpc(B.coach, 'admin_approve', { member_id: id.bk, ok: true });
  for (const [x, c, k, ci, ki] of [['a', A.coach, A.kid, id.ac, id.ak], ['b', B.coach, B.kid, id.bc, id.bk]]) {
    const ch = await rpc(c, 'create_challenge', { ch: { exercise: '푸시업', unit: 'reps', mode: 'total', target: 100, days: 10 }, invite_ids: `{${ki}}` });
    id[`${x}ch`] = ch.id;
    id[`${x}part`] = (await root(`select id from participations where challenge_id = $1 and member_id = $2`, [ch.id, ci]))[0].id;
    id[`${x}inv`] = (await root(`select id from participations where challenge_id = $1 and member_id = $2`, [ch.id, ki]))[0].id;
    id[`${x}e`] = (await rpc(c, 'add_entry', { part_id: id[`${x}part`], d: (await root('select kst_today()::text d'))[0].d, amount: x === 'a' ? 50 : 100 })).id;
    id[`${x}p`] = (await rpc(k, 'create_post', { p_text: `${x} 글`, p_photos: `{${ki}/${PIC}}` })).id;
    await rpc(c, 'cheer', { post_id: id[`${x}p`], turn_on: true });
    id[`${x}cmt`] = (await rpc(c, 'add_comment', { post_id: id[`${x}p`], p_text: `${x} 댓글` })).id;
    id[`${x}n`] = (await rpc(c, 'create_notice', { p_text: `${x} 공지` })).id;
    await rpc(k, 'send_feedback', { p_text: `${x} 의견` });
    id[`${x}f`] = (await root('select id from feedback where member_id = $1', [ki]))[0].id;
    await rpc(c, 'cheer_member', { target: ki });
    id[`${x}g`] = (await rpc(c, 'write_guest', { target: ki, p_text: `${x} 한 줄` })).id;
    await rpc(c, 'report_post', { post_id: id[`${x}p`], reason: x });
    await db.query(`insert into storage.objects values ('photos', $1)`, [`${ki}/${PIC}`]);
  }
});

const TENANT = ['members', 'challenges', 'participations', 'entries', 'posts', 'cheers', 'comments', 'notices', 'feedback', 'profile_cheers', 'guestbook'];
test('every readable table shows only my own dojang', async () => {
  const [{ id: da }] = await root(`select id from dojangs where slug = 'horim-default'`), [{ id: dbb }] = await root(`select id from dojangs where slug = 'horim-sinlim'`);
  for (const t of TENANT) {
    for (const [who, mine, other] of [[A.coach, da, dbb], [B.coach, dbb, da]]) {
      const all = await root(`select dojang_id from ${t}`);
      assert.ok(all.some(r => r.dojang_id === other), `${t}: 다른 도장 자료가 있어야 검사가 된다`);
      const col = t === 'members' ? 'id' : t === 'cheers' ? 'post_id' : t === 'profile_cheers' ? 'member_id' : 'id';
      const seen = (await as(who, `select ${col} as k from ${t}`)).map(r => r.k);
      const want = (await root(`select ${col} as k from ${t} where dojang_id = $1`, [mine])).map(r => r.k);
      assert.deepEqual(seen.sort(), want.sort(), t);
    }
  }
});

test('no new readable table can slip in without a dojang filter', async () => {
  const open = (await root(`select distinct table_name as t from information_schema.column_privileges where grantee = 'authenticated' and table_schema = 'public' and privilege_type = 'SELECT'`)).map(r => r.t).sort();
  assert.deepEqual(open, [...TENANT, 'notifications'].sort());
  const loose = await root(`select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity`);
  assert.deepEqual(loose, [], '모든 표에 행 보안이 켜져 있어야 한다');
  const writable = await root(`select table_name from information_schema.table_privileges where grantee in ('authenticated', 'anon') and table_schema = 'public' and privilege_type in ('INSERT','UPDATE','DELETE','TRUNCATE')`);
  assert.deepEqual(writable, []);
});

test('a coach of another dojang cannot act on anything by its id', async () => {
  const snap = async () => JSON.stringify(await Promise.all([...TENANT, 'reports', 'notifications', 'coach_invites'].map(t => root(`select * from ${t} order by 1::text, 2::text`))));
  const before = await snap();
  const today = (await root('select kst_today()::text d'))[0].d;
  const tries = {
    admin_approve: { member_id: id.ak, ok: false }, admin_reset_pin: { member_id: id.ak, new_pin: '9999' }, admin_remove_member: { member_id: id.ak },
    admin_set_role: { member_id: id.ak, make_coach: true }, admin_hide_post: { post_id: id.ap },
    remove_post: { post_id: id.ap }, update_post: { post_id: id.ap, p_text: 'x' }, cheer: { post_id: id.ap, turn_on: true }, add_comment: { post_id: id.ap, p_text: 'x' },
    remove_comment: { comment_id: id.acmt }, report_post: { post_id: id.ap }, pin_notice: { notice_id: id.an, p_pinned: true }, remove_notice: { notice_id: id.an },
    remove_feedback: { feedback_id: id.af }, cheer_member: { target: id.ak }, write_guest: { target: id.ak, p_text: 'x' }, remove_guest: { guest_id: id.ag },
    respond_invite: { part_id: id.ainv, accept: true }, leave_challenge: { part_id: id.apart }, add_entry: { part_id: id.apart, d: today, amount: 1 },
    remove_entry: { entry_id: id.ae }, update_entry: { p_entry_id: id.ae, p_amount: 1 }, update_workout: { p_post_id: id.ap, p_kind: 'kick', p_amount: 1 },
    run_distance: { p_member: id.ak },
  };
  for (const [fn, args] of Object.entries(tries)) await rpc(B.coach, fn, args).catch(e => assert.doesNotMatch(e.message, /does not exist/, fn));
  assert.equal(await snap(), before, '아무것도 바뀌지 않아야 한다');
  await assert.rejects(rpc(B.coach, 'run_distance', { p_member: id.ak }), /회원을 찾을 수 없어요/);   // 읽기만 하는 함수라 거절되는지도 본다
  assert.equal((await rpc(A.coach, 'run_distance', { p_member: id.ak })).total, 0);
  // 번호(uuid)를 받는 함수가 새로 생기면 위 목록에도 넣어야 통과한다
  const fns = (await root(`select distinct p.proname as f from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname not like '\\_%' and has_function_privilege('authenticated', p.oid, 'execute')
      and 'uuid'::regtype = any (p.proargtypes::oid[])`)).map(r => r.f).sort();
  assert.deepEqual(fns, Object.keys(tries).sort());
});

test('inviting someone from another dojang is ignored; class challenges stay inside', async () => {
  const ch = await rpc(B.coach, 'create_challenge', { ch: { exercise: '런지', unit: 'reps', mode: 'total', target: 10, days: 3 }, invite_ids: `{${id.ak},${id.bk}}` });
  assert.deepEqual((await root(`select member_id from participations where challenge_id = $1 and status = 'invited'`, [ch.id])).map(r => r.member_id), [id.bk]);
  const all = await rpc(B.coach, 'challenge_class', { ch: { exercise: '스쿼트', unit: 'reps', mode: 'total', target: 10, days: 3 }, target_cls: '전체' });
  assert.deepEqual((await root(`select member_id from participations where challenge_id = $1`, [all.id])).map(r => r.member_id), [id.bk]);
});

test('ranking, today status, reports, streaks and join code are per dojang', async () => {
  const d = (await root('select kst_today()::text d'))[0].d;
  const ids = async (u, fn, args) => (await rpc(u, fn, args)).map(x => x.memberId || x.member?.id || x.postId).sort();
  assert.deepEqual(await ids(A.kid, 'leaderboard_between', { p_from: d, p_to: d }), [id.ac, id.ak].sort());
  assert.deepEqual(await ids(B.kid, 'monthly_leaderboard', { p_month: d }), [id.bc, id.bk].sort());
  assert.deepEqual(await ids(A.coach, 'admin_today_status'), [id.ac, id.ak].sort());
  assert.deepEqual(await ids(B.coach, 'admin_reports'), [id.bp]);
  const tomorrow = (await root('select (kst_today() + 1)::text d'))[0].d;
  assert.deepEqual(Object.keys(await rpc(B.kid, 'streak_seeds', { lo: tomorrow })), [id.bc]);
  assert.equal(await rpc(B.coach, 'admin_get_join_code'), 'BBBB');
  await rpc(B.coach, 'admin_set_join_code', { code: 'BBB2' });
  assert.equal(await rpc(A.coach, 'admin_get_join_code'), 'AAAA');
});

test('same nickname in two dojangs: login, lock and PIN reset never cross', async () => {
  assert.equal((await rpc(U(10), 'login', { nickname: '민준', pin: '1234', p_dojang: 'horim-sinlim' })).id, id.bk);
  assert.equal((await rpc(U(11), 'login', { nickname: '민준', pin: '1234' })).id, id.ak);           // 예전 앱(도장 없이) = 1호점
  for (let i = 0; i < 5; i++) await rpc(U(12), 'login', { nickname: '민준', pin: '0000', p_dojang: 'horim-sinlim' });
  assert.match((await rpc(U(12), 'login', { nickname: '민준', pin: '1234', p_dojang: 'horim-sinlim' })).error, /잠겼어요/);
  assert.equal((await rpc(U(12), 'login', { nickname: '민준', pin: '1234', p_dojang: 'horim-default' })).id, id.ak);
  await rpc(A.coach, 'admin_reset_pin', { member_id: id.ak, new_pin: '1234' });                     // 1호점 초기화가 신림점 잠금을 풀지 않는다
  assert.match((await rpc(U(12), 'login', { nickname: '민준', pin: '1234', p_dojang: 'horim-sinlim' })).error, /잠겼어요/);
  assert.match((await rpc(U(13), 'login', { nickname: '민준', pin: '1234', p_dojang: 'no-such' })).error, /맞지 않아요|도장/);
  await db.exec('delete from auth_fails'); await rpc(A.kid, 'login', { nickname: '민준', pin: '1234' });
});

test('photos: other dojang cannot see or delete files; a coach can still clean up after a removed member', async () => {
  const names = async u => (await as(u, 'select name from storage.objects')).map(r => r.name);
  assert.deepEqual(await names(A.kid), [`${id.ak}/${PIC}`]);
  assert.deepEqual(await names(B.coach), [`${id.bk}/${PIC}`]);
  await as(B.coach, `delete from storage.objects where name = $1`, [`${id.ak}/${PIC}`]);
  assert.equal((await root(`select count(*)::int n from storage.objects where name = $1`, [`${id.ak}/${PIC}`]))[0].n, 1);
  // 내보낸 회원: 같은 도장 사범만 남은 사진을 본다·지운다
  const x = await reg(U(20), 'AAAA', '나갈사람', 'horim-default'); await rpc(A.coach, 'admin_approve', { member_id: x.id, ok: true });
  const f = `${x.id}/${PIC}`; await db.query(`insert into storage.objects values ('photos', $1)`, [f]);
  await rpc(U(20), 'create_post', { p_text: '', p_photos: `{${f}}` });
  await rpc(A.coach, 'admin_remove_member', { member_id: x.id });
  assert.ok((await rpc(A.coach, 'photo_queue_take')).includes(f));
  assert.ok(!(await rpc(B.coach, 'photo_queue_take')).includes(f));
  await rpc(B.coach, 'photo_queue_done', { p_paths: `{${f}}` });
  assert.ok((await rpc(A.coach, 'photo_queue_take')).includes(f));
  assert.ok(!(await names(A.kid)).includes(f)); assert.ok(!(await names(B.coach)).includes(f));
  await as(A.coach, `delete from storage.objects where name = $1`, [f]);
  assert.equal((await root(`select count(*)::int n from storage.objects where name = $1`, [f]))[0].n, 0);
});

test('coach invite: one use, expires, unguessable to clients; no "first sign-up becomes coach"', async () => {
  const again = await reg(U(30), inviteB, '또사범', 'horim-sinlim');
  assert.match(again.error, /가입 코드/);
  const [o] = await root(`select * from _open_dojang('horim-test', '시험점', 'TTTT')`);
  assert.match(o.coach_code, /^HC(-[0-9A-F]{5}){4}$/);
  assert.deepEqual(await rpc(U(31), 'check_code', { code: ` ${o.coach_code.toLowerCase()} `, p_dojang: 'horim-default' }), { ok: true, coach: true, dojang: 'horim-test', name: '시험점' });
  const kid = await reg(U(32), 'TTTT', '첫회원', 'horim-test');
  assert.deepEqual([kid.role, kid.status], ['member', 'pending']);                              // 맨 처음 가입해도 사범이 되지 않는다
  await db.exec(`update coach_invites set expires_at = now() - interval '1 minute' where used_at is null`);
  assert.match((await reg(U(33), o.coach_code, '늦은사범', 'horim-test')).error, /가입 코드/);
  const n1 = (await root(`select _coach_invite('horim-test') c`))[0].c, n2 = (await root(`select _coach_invite('horim-test') c`))[0].c;
  assert.match((await reg(U(33), n1, '옛초대', 'horim-test')).error, /가입 코드/);               // 새로 만들면 예전 것은 못 쓴다
  const c = await reg(U(33), n2, '새사범', 'horim-default', { grade: '사범' });                 // 주소를 잘못 열었어도 초대한 도장으로
  assert.deepEqual([c.role, c.status, c.dojang], ['coach', 'approved', 'horim-test']);
  assert.ok(!(await root('select token_hash from coach_invites')).some(r => r.token_hash.includes(n2.replace(/-/g, ''))), '원문은 저장하지 않는다');
  for (const q of [`select _coach_invite('horim-test')`, `select * from _open_dojang('x-y', 'z')`, 'select * from coach_invites', 'select * from dojangs']) await rejects(as(A.coach, q), /permission denied/);
  await rejects(reg(U(34), 'TTTT', '사칭', 'horim-test', { grade: '사범' }), /사범/);
});

test('a wrong invite leaves the member untouched, a bad form does not burn the invite', async () => {
  const c = (await root(`select _coach_invite('horim-test') c`))[0].c;
  await rejects(reg(U(40), c, '띠없음', 'horim-test', { rank: '' }), /띠/);
  assert.equal((await rpc(U(40), 'check_code', { code: c })).coach, true);
});

test('a paused dojang is closed to its members but they can still leave', async () => {
  await db.exec(`update dojangs set active = false where slug = 'horim-test'`);
  assert.deepEqual(await as(U(33), 'select id from posts'), []);
  assert.equal((await as(U(33), 'select id from members')).length, 1);
  await rejects(rpc(U(33), 'create_post', { p_text: 'x' }), /쓸 수 없어요/);
  assert.equal(await rpc(U(50), 'dojang_info', { p_slug: 'horim-test' }), null);
  await rpc(U(32), 'withdraw');
  await db.exec(`update dojangs set active = true where slug = 'horim-test'`);
  await rejects(rpc(U(33), 'withdraw'), /마지막 사범님/);          // 다른 도장에 사범이 있어도 이 도장의 마지막 사범
});

test('the database itself refuses a row that mixes two dojangs, even from server code', async () => {
  await rejects(root(`insert into participations (challenge_id, member_id, status) values ($1, $2, 'active')`, [id.ach, id.bc]), /다른 도장/);
  await rejects(root(`insert into comments (post_id, member_id, text) values ($1, $2, 'x')`, [id.ap, id.bk]), /다른 도장/);
  await rejects(root(`insert into guestbook (owner_id, member_id, text) values ($1, $2, 'x')`, [id.ak, id.bk]), /다른 도장/);
});

test('security: hidden posts hide their comments; waiting sign-ups are visible to coaches only', async () => {
  const w = await reg(U(60), 'AAAA', '대기자', 'horim-default');
  assert.equal((await as(A.kid, 'select id from members where id = $1', [w.id])).length, 0);
  assert.equal((await as(A.coach, 'select id from members where id = $1', [w.id])).length, 1);
  const p = await rpc(A.kid, 'create_post', { p_text: '숨길 글' });
  await rpc(A.coach, 'add_comment', { post_id: p.id, p_text: '비밀' });
  await rpc(A.coach, 'admin_hide_post', { post_id: p.id });
  assert.equal((await as(A.kid, 'select id from comments where post_id = $1', [p.id])).length, 0);
});

test('security: phone alerts only go to real push services; photo paths cannot climb folders; all server code pins its search path', async () => {
  const sub = e => rpc(A.kid, 'save_push_sub', { p_endpoint: e, p_p256dh: 'k', p_auth: 'a' });
  for (const e of ['https://evil.example/x', 'https://fcm.googleapis.com@evil.example/x', 'https://fcm.googleapis.com.evil.example/x', 'https://127.0.0.1/x']) await rejects(sub(e), /알림 주소/);
  for (const e of ['https://fcm.googleapis.com/fcm/send/a', 'https://web.push.apple.com/abc', 'https://updates.push.services.mozilla.com/wpush/v2/a', 'https://wns2-by3p.notify.windows.com/w/?token=a']) await sub(e);
  await rejects(rpc(A.kid, 'create_post', { p_text: 'x', p_photos: [`${id.ak}/../${id.ac}/${PIC}`] }), /사진 경로/);
  const bad = await root(`select p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.prosecdef
    and not coalesce(p.proconfig::text ~ 'pg_temp', false)`);
  assert.deepEqual(bad, []);
});

test('security: a PIN cannot be guessed slowly over a day from many phones', async () => {
  await db.exec('delete from auth_fails');
  const [{ id: d }] = await root(`select id from dojangs where slug = 'horim-default'`);
  await root(`insert into auth_fails (auth_uid, kind, key, at) select gen_random_uuid(), 'login', $1, now() - interval '3 hours' from generate_series(1, 60)`, [`${d}:민준`]);
  assert.match((await rpc(U(61), 'login', { nickname: '민준', pin: '1234' })).error, /잠겼어요/);
  await rpc(A.coach, 'admin_reset_pin', { member_id: id.ak, new_pin: '1234' });
  assert.equal((await rpc(U(61), 'login', { nickname: '민준', pin: '1234' })).id, id.ak);
});

// ── 지금 쓰는 서버(28) → 29 로 올리기, 그리고 되돌리기
test('upgrade keeps every row and login; rollback returns to 28; upgrading again works', async () => {
  const old = await make(); await old.exec(OLD); const c = client(old);
  const code = (await c.root('select join_code from settings'))[0].join_code;
  const m = await c.rpc(U(70), 'register', { join_code: code, nickname: '원조관장', pin: '1234', grade: '사범', cls: '', rank: '5단' });
  await c.rpc(U(70), 'create_challenge', { ch: { exercise: '푸시업', unit: 'reps', mode: 'total', target: 100, days: 10 } });
  await c.root(`insert into challenges (exercise, unit, mode, target, days) values ('주인없는', 'reps', 'total', 5, 5)`);   // 만든 사람이 탈퇴한 챌린지
  await c.rpc(U(70), 'log_workout', { p_kind: 'kick', p_amount: 1, p_parts: JSON.stringify([{ name: '푸시업', unit: 'reps', amount: 30 }]) });
  await c.rpc(U(70), 'create_notice', { p_text: '공지' });
  const count = async () => { const o = {}; for (const t of [...TENANT, 'settings', 'devices', 'notifications']) o[t] = (await c.root(`select count(*)::int n from ${t}`))[0].n; return o; };
  const was = await count();
  const res = await old.exec(SCHEMA);
  assert.deepEqual(await count(), was);
  assert.equal((await c.root('select join_code from dojangs'))[0].join_code, code);
  const last = res.filter(r => r.rows?.length).at(-1).rows[0];
  assert.equal(Object.values(last).includes(code), true); assert.equal(Object.values(last).at(-1), null);   // 사범이 이미 있으면 초대 코드를 만들지 않는다
  assert.equal((await c.rpc(U(70), 'me')).nickname, '원조관장');
  assert.equal((await c.as(U(70), 'select id from challenges')).length, 2);
  await c.rpc(U(70), 'admin_set_join_code', { code: 'NEW1' });
  await old.exec(ROLLBACK); await old.exec(OLD);
  assert.equal(await c.rpc(U(70), 'schema_version'), 28);
  assert.equal(await c.rpc(U(71), 'check_join_code', { code: 'NEW1' }), true);
  await c.rpc(U(71), 'register', { join_code: 'NEW1', nickname: '새회원', pin: '1234', grade: '고1', cls: '', rank: '흰띠' });
  assert.equal((await c.rpc(U(70), 'login', { nickname: '원조관장', pin: '1234' })).id, m.id);
  await old.exec(SCHEMA);
  assert.equal((await c.as(U(70), 'select id from members')).length, 2);
});

test('rollback refuses when a second dojang already has members (their records would mix)', async () => {
  await rejects(db.exec(ROLLBACK), /지점/);
  assert.equal((await root('select count(*)::int n from dojangs'))[0].n, 3);
});

test('a brand-new server shows a coach invite in the last result, once per missing coach', async () => {
  const d = await make(false); const r = await d.exec(SCHEMA);
  assert.match(Object.values(r.filter(x => x.rows?.length).at(-1).rows[0]).at(-1), /^HC-/);
});
