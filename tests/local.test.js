import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createLocal } from '../js/data/local.js';

const memStorage = () => {
  const m = new Map();
  return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k) };
};
const clock = (iso = '2026-12-20T03:00:00Z') => { let t = new Date(iso).getTime(); const f = () => new Date(t); f.adv = ms => { t += ms; }; return f; };

async function setup() {
  const now = clock();
  const api = createLocal({ storage: memStorage(), now });
  const coach = await api.auth.register({ joinCode: '0000', nickname: '관장님', pin: '1111', grade: '사범', cls: '성인', rank: '6단' });
  await api.auth.logout();
  const kid = await api.auth.register({ joinCode: '0000', nickname: '민준', pin: '2222', grade: '고1', cls: '입시반', rank: '2품' });
  await api.auth.logout();
  await api.auth.login({ nickname: '관장님', pin: '1111' });
  await api.admin.approve(kid.id, true);
  await api.auth.logout();
  return { api, now, coach, kid };
}

const daily = { title: '푸시업', category: 'body', exercise: '푸시업', unit: 'reps', perSet: 10, sets: 3, mode: 'daily', days: 7 };

test('first member becomes approved coach', async () => {
  const { api } = await setup();
  const me = await api.auth.login({ nickname: '관장님', pin: '1111' });
  assert.equal(me.role, 'coach');
  assert.equal(me.status, 'approved');
});

test('wrong join code rejected', async () => {
  const { api } = await setup();
  await assert.rejects(api.auth.register({ joinCode: '9999', nickname: 'x', pin: '1234', grade: '고2', cls: '일반', rank: '흰띠' }), /가입 코드가 맞지 않아요/);
});

test('grade below 중3 rejected', async () => {
  const { api } = await setup();
  await assert.rejects(api.auth.register({ joinCode: '0000', nickname: '어린이', pin: '1234', grade: '중2', cls: '일반', rank: '흰띠' }), /중학교 3학년부터/);
});

test('duplicate nickname rejected', async () => {
  const { api } = await setup();
  await assert.rejects(api.auth.register({ joinCode: '0000', nickname: '민준', pin: '1234', grade: '고2', cls: '일반', rank: '흰띠' }), /이미 쓰고 있는 닉네임/);
});

test('pending cannot post', async () => {
  const { api } = await setup();
  await api.auth.register({ joinCode: '0000', nickname: '서연', pin: '3333', grade: '중3', cls: '일반', rank: '흰띠' });
  await assert.rejects(api.posts.create({ text: 'hi', photos: [] }), /사범님 승인 후/);
});

test('pin stored hashed', async () => {
  const storage = memStorage();
  const api = createLocal({ storage, now: clock() });
  await api.auth.register({ joinCode: '0000', nickname: '테스트', pin: '4321', grade: '성인', cls: '성인', rank: '1단' });
  assert.ok(!storage.getItem('horim:db').includes('"4321"'));
});

test('pin lockout after 5 failures for 10 minutes', async () => {
  const { api, now } = await setup();
  for (let i = 0; i < 5; i++) await assert.rejects(api.auth.login({ nickname: '민준', pin: '0000' }));
  await assert.rejects(api.auth.login({ nickname: '민준', pin: '2222' }), /10분/);
  now.adv(10 * 60e3 + 1000);
  const me = await api.auth.login({ nickname: '민준', pin: '2222' });
  assert.equal(me.nickname, '민준');
});

test('entry outside 7-day window rejected and late flag set', async () => {
  const { api } = await setup();
  await api.auth.login({ nickname: '민준', pin: '2222' });
  const ch = await api.challenges.create({ ...daily }, { inviteIds: [], startOption: 'today' });
  const [{ part }] = (await api.challenges.myParticipations()).filter(x => x.ch.id === ch.id);
  // 시작일을 앞당겨 지난 날 기록을 허용
  await api._debugSetStart(part.id, '2026-12-14');
  await assert.rejects(api.entries.add({ partId: part.id, date: '2026-12-13', amount: 30 }), /최근 7일까지만/);
  const e = await api.entries.add({ partId: part.id, date: '2026-12-19', amount: 30 });
  assert.equal(e.late, true);
});

test('cannot record before start date (tomorrow option)', async () => {
  const { api } = await setup();
  await api.auth.login({ nickname: '민준', pin: '2222' });
  const ch = await api.challenges.create({ ...daily }, { inviteIds: [], startOption: 'tomorrow' });
  const { part } = (await api.challenges.myParticipations()).find(x => x.ch.id === ch.id);
  assert.equal(part.startDate, '2026-12-21');
  await assert.rejects(api.entries.add({ partId: part.id, date: '2026-12-20', amount: 30 }), /아직 시작 전/);
});

test('daily day cannot be completed twice', async () => {
  const { api } = await setup();
  await api.auth.login({ nickname: '민준', pin: '2222' });
  const ch = await api.challenges.create({ ...daily }, { inviteIds: [], startOption: 'today' });
  const { part } = (await api.challenges.myParticipations()).find(x => x.ch.id === ch.id);
  await api.entries.add({ partId: part.id, date: '2026-12-20', amount: 30 });
  await assert.rejects(api.entries.add({ partId: part.id, date: '2026-12-20', amount: 30 }), /이미 완료/);
});

test('invite needs accept and notifies', async () => {
  const { api, kid } = await setup();
  await api.auth.login({ nickname: '관장님', pin: '1111' });
  await api.challenges.create({ ...daily }, { inviteIds: [kid.id], startOption: 'today' });
  await api.auth.logout();
  await api.auth.login({ nickname: '민준', pin: '2222' });
  const mine = await api.challenges.myParticipations();
  assert.equal(mine.length, 1);
  assert.equal(mine[0].part.status, 'invited');
  assert.equal(mine[0].inviter.nickname, '관장님');
  assert.ok((await api.notifs.list()).some(n => n.kind === 'invite'));
  await api.challenges.respond(mine[0].part.id, true, 'tomorrow');
  const after = await api.challenges.myParticipations();
  assert.equal(after[0].part.status, 'active');
  assert.equal(after[0].part.startDate, '2026-12-21');
});

test('photo posts appear in both feeds, text posts only in feed', async () => {
  const { api } = await setup();
  await api.auth.login({ nickname: '민준', pin: '2222' });
  await api.workouts.log({ kind: 'kick', amount: 20, intensity: 2, memo: '글만' });
  await api.workouts.log({ kind: 'kick', amount: 20, intensity: 2, memo: '사진', photos: [new Blob(['x'], { type: 'image/jpeg' })] });
  const feed = await api.posts.feed({ filter: 'all' });
  const photos = await api.posts.photoFeed({});
  assert.deepEqual(feed.map(p => p.text), ['사진', '글만']);
  assert.deepEqual(photos.map(p => p.text), ['사진']);
});

test('cheer toggles and notifies author', async () => {
  const { api } = await setup();
  await api.auth.login({ nickname: '민준', pin: '2222' });
  const p = await api.workouts.log({ kind: 'etc', amount: 10, intensity: 2, memo: '오늘 완료' });
  await api.auth.logout();
  await api.auth.login({ nickname: '관장님', pin: '1111' });
  await api.posts.cheer(p.id, true);
  await api.posts.cheer(p.id, true);
  let [f] = await api.posts.feed({ filter: 'all' });
  assert.equal(f.cheers, 1);
  assert.equal(f.cheered, true);
  await api.auth.logout();
  await api.auth.login({ nickname: '민준', pin: '2222' });
  assert.ok((await api.notifs.list()).some(n => n.kind === 'cheer'));
});

test('cannot delete someone else post, coach can hide', async () => {
  const { api } = await setup();
  await api.auth.login({ nickname: '관장님', pin: '1111' });
  const p = await api.workouts.log({ kind: 'etc', amount: 10, intensity: 2, memo: '공지 같은 글' });
  await api.auth.logout();
  await api.auth.login({ nickname: '민준', pin: '2222' });
  await assert.rejects(api.posts.remove(p.id), /본인 글만/);
  const mine = await api.workouts.log({ kind: 'etc', amount: 10, intensity: 2, memo: '내 글' });
  await api.auth.logout();
  await api.auth.login({ nickname: '관장님', pin: '1111' });
  await api.admin.hidePost(mine.id);
  assert.ok(!(await api.posts.feed({ filter: 'all' })).some(x => x.id === mine.id));
});

test('withdraw deletes posts and entries', async () => {
  const { api } = await setup();
  await api.auth.login({ nickname: '민준', pin: '2222' });
  const ch = await api.challenges.create({ ...daily }, { inviteIds: [], startOption: 'today' });
  const { part } = (await api.challenges.myParticipations()).find(x => x.ch.id === ch.id);
  await api.entries.add({ partId: part.id, date: '2026-12-20', amount: 30 });
  await api.workouts.log({ kind: 'etc', amount: 10, intensity: 2, memo: '안녕' });
  await api.auth.withdraw();
  await api.auth.login({ nickname: '관장님', pin: '1111' });
  assert.equal((await api.posts.feed({ filter: 'all' })).length, 0);
  const r = await api.entries.range({ from: '2026-12-01', to: '2026-12-31' });
  assert.equal(r.entries.length, 0);
  assert.ok(!r.members.some(m => m.nickname === '민준'));
});

test('coach resets pin', async () => {
  const { api, kid } = await setup();
  await api.auth.login({ nickname: '관장님', pin: '1111' });
  await api.admin.resetPin(kid.id, '5555');
  await api.auth.logout();
  assert.equal((await api.auth.login({ nickname: '민준', pin: '5555' })).nickname, '민준');
});

test('today status', async () => {
  const { api } = await setup();
  await api.auth.login({ nickname: '민준', pin: '2222' });
  const ch = await api.challenges.create({ ...daily }, { inviteIds: [], startOption: 'today' });
  const { part } = (await api.challenges.myParticipations()).find(x => x.ch.id === ch.id);
  await api.entries.add({ partId: part.id, date: '2026-12-20', amount: 30 });
  await api.auth.logout();
  await api.auth.login({ nickname: '관장님', pin: '1111' });
  const st = await api.admin.todayStatus();
  assert.equal(st.find(s => s.member.nickname === '민준').done, true);
});

test('review: 사범 grade sign-up stays member on approval; coach rights are explicit; coaches cannot be removed', async () => {
  const { api, coach } = await setup();
  const fake = await api.auth.register({ joinCode: '0000', nickname: '가짜사범', pin: '3333', grade: '성인', cls: '성인', rank: '1단' });
  await api.auth.logout();
  await api.auth.login({ nickname: '관장님', pin: '1111' });
  await api.admin.approve(fake.id, true);
  assert.equal((await api.members.list()).find(m => m.id === fake.id).role, 'member');
  await api.admin.setRole(fake.id, true);
  assert.equal((await api.members.list()).find(m => m.id === fake.id).role, 'coach');
  await api.auth.logout();
  await api.auth.login({ nickname: '가짜사범', pin: '3333' });
  await assert.rejects(api.admin.removeMember(coach.id), /사범님은 내보낼 수 없어요/);
});

test('review: challenge tag keeps only a short title and a numeric day', async () => {
  const { api } = await setup();
  await api.auth.login({ nickname: '관장님', pin: '1111' });
  const p = await api.posts.create({ text: 'x', challengeTag: { title: 'a'.repeat(200), day: '<img onerror=1>', evil: 1 } });
  assert.deepEqual(p.challengeTag, { title: 'a'.repeat(60), day: null });
});

const total = { title: '옆차기', category: 'tkd', exercise: '옆차기', unit: 'reps', mode: 'total', target: 300, days: 7 };

test('fix: unknown nickname and wrong PIN give the same message', async () => {
  const { api } = await setup();
  const msg = p => p.then(() => '', e => e.message);
  const a = await msg(api.auth.login({ nickname: '없는사람', pin: '1234' }));
  const b = await msg(api.auth.login({ nickname: '민준', pin: '0000' }));
  assert.equal(a, '닉네임 또는 PIN이 맞지 않아요');
  assert.equal(b, a);
});

test('fix: turning a cheer off and on again notifies once', async () => {
  const { api } = await setup();
  await api.auth.login({ nickname: '민준', pin: '2222' });
  const p = await api.posts.create({ text: '완료' });
  await api.auth.logout();
  await api.auth.login({ nickname: '관장님', pin: '1111' });
  await api.posts.cheer(p.id, true); await api.posts.cheer(p.id, false); await api.posts.cheer(p.id, true);
  await api.auth.logout();
  await api.auth.login({ nickname: '민준', pin: '2222' });
  assert.equal((await api.notifs.list()).filter(n => n.kind === 'cheer').length, 1);
});

test('fix: entries after the end are rejected, daily amount fixed, cumulative capped', async () => {
  const { api } = await setup();
  await api.auth.login({ nickname: '민준', pin: '2222' });
  await api.challenges.create({ ...daily, days: 5 });
  const [x] = await api.challenges.myParticipations();
  await api._debugSetStart(x.part.id, '2026-12-14');
  await assert.rejects(api.entries.add({ partId: x.part.id, date: '2026-12-20', amount: 30 }), /기간이 끝난/);
  const ok = await api.entries.add({ partId: x.part.id, date: '2026-12-18', amount: 99999 });
  assert.equal(ok.amount, 30);
  await api.challenges.create(total);
  const t = (await api.challenges.myParticipations()).find(y => y.ch.mode === 'total');
  await assert.rejects(api.entries.add({ partId: t.part.id, date: '2026-12-20', amount: 10001 }), /최대 10000/);
});

test('fix: accepting a cumulative invite late keeps the shared end date', async () => {
  const { api, kid } = await setup();
  await api.auth.login({ nickname: '관장님', pin: '1111' });
  const c = await api.challenges.create(total, { inviteIds: [kid.id] });
  const db0 = api._load(); db0.challenges.find(y => y.id === c.id).endDate = '2026-12-20'; api._save(db0);
  const before = '2026-12-20';
  await api.auth.logout();
  await api.auth.login({ nickname: '민준', pin: '2222' });
  const [x] = await api.challenges.myParticipations();
  await api.challenges.respond(x.part.id, true, 'tomorrow');
  assert.equal(api._load().challenges.find(y => y.id === c.id).endDate, before);
});

test('fix: range returns the streak seed from entries before the window', async () => {
  const { api } = await setup();
  await api.auth.login({ nickname: '민준', pin: '2222' });
  await api.challenges.create({ ...daily, unit: 'done', days: 100 });
  const [x] = await api.challenges.myParticipations();
  const db = api._load();
  db.parts.find(p => p.id === x.part.id).startDate = '2026-07-01';
  for (const d of ['2026-08-26', '2026-08-27', '2026-08-28', '2026-08-29', '2026-08-30']) {
    db.entries.push({ id: d, participationId: x.part.id, memberId: x.part.memberId, date: d, amount: 1, memo: '', late: false, createdAt: d });
  }
  api._save(db);
  const r = await api.entries.range({ from: '2026-12-09', to: '2026-12-20' });
  assert.equal(r.seeds.date, '2026-08-30');
  assert.equal(r.seeds.byMember[x.part.memberId], 5);
  assert.equal(r.entries.length, 0);
});

test('review2: last coach cannot withdraw; demoting drops the 사범 grade', async () => {
  const { api, kid } = await setup();
  await api.auth.login({ nickname: '관장님', pin: '1111' });
  await assert.rejects(api.auth.withdraw(), /마지막 사범/);
  await api.admin.setRole(kid.id, true);
  await api.auth.logout();
  await api.auth.login({ nickname: '민준', pin: '2222' });
  await api.auth.updateProfile({ grade: '사범', rank: '1단' });
  await api.auth.logout();
  await api.auth.login({ nickname: '관장님', pin: '1111' });
  await api.admin.setRole(kid.id, false);
  assert.equal((await api.members.list()).find(m => m.id === kid.id).grade, '성인');
});

test('review2: only the first member may sign up as 사범', async () => {
  const { api } = await setup();
  await assert.rejects(api.auth.register({ joinCode: '0000', nickname: '사칭', pin: '1234', grade: '사범', cls: '성인', rank: '1단' }), /사범/);
});

test('review2: rejecting only works on pending sign-ups; pending users see only themselves', async () => {
  const { api, kid } = await setup();
  const p = await api.auth.register({ joinCode: '0000', nickname: '새싹', pin: '1234', grade: '고1', cls: '일반', rank: '흰띠' });
  assert.deepEqual((await api.members.list()).map(m => m.id), [p.id]);
  await api.auth.logout();
  await api.auth.login({ nickname: '관장님', pin: '1111' });
  await api.admin.approve(kid.id, false);
  assert.ok((await api.members.list()).some(m => m.id === kid.id));
});

test('review2: hidden posts cannot be cheered or commented', async () => {
  const { api } = await setup();
  await api.auth.login({ nickname: '민준', pin: '2222' });
  const p = await api.posts.create({ text: '숨길 글' });
  await api.auth.logout();
  await api.auth.login({ nickname: '관장님', pin: '1111' });
  await api.admin.hidePost(p.id);
  await assert.rejects(api.posts.cheer(p.id, true), /찾을 수 없어요/);
  await assert.rejects(api.posts.comment(p.id, '응원'), /찾을 수 없어요/);
});

test('review2: today status counts only running challenges; days over 100 refused', async () => {
  const { api, kid } = await setup();
  await api.auth.login({ nickname: '민준', pin: '2222' });
  await api.challenges.create({ ...daily, days: 3 });
  const [x] = await api.challenges.myParticipations();
  await api._debugSetStart(x.part.id, '2026-12-01');
  await assert.rejects(api.challenges.create({ ...daily, days: 365 }), /1~100일/);
  await api.auth.logout();
  await api.auth.login({ nickname: '관장님', pin: '1111' });
  assert.equal((await api.admin.todayStatus()).find(r => r.member.id === kid.id).active, 0);
});

test('checkNickname reports taken names before the PIN step', async () => {
  const { api } = await setup();
  assert.deepEqual(await api.auth.checkNickname({ joinCode: '0000', nickname: '새친구' }), { ok: true });
  await assert.rejects(api.auth.checkNickname({ joinCode: '0000', nickname: '민준' }), /이미 '민준'/);
  await assert.rejects(api.auth.checkNickname({ joinCode: '0000', nickname: '민' }), /2~10자/);
  await assert.rejects(api.auth.checkNickname({ joinCode: '1234', nickname: '새친구' }), /가입 코드/);
});

test('division follows grade; belt is required and must fit the grade', async () => {
  const { api } = await setup();
  await assert.rejects(api.auth.register({ joinCode: '0000', nickname: '띠없음', pin: '1234', grade: '고1', rank: '' }), /띠/);
  await assert.rejects(api.auth.register({ joinCode: '0000', nickname: '어른높은', pin: '1234', grade: '성인', rank: '높은 노란띠' }), /띠/);
  const m = await api.auth.register({ joinCode: '0000', nickname: '부테스트', pin: '1234', grade: '고1', cls: '아무거나', rank: '높은 노란띠' });
  assert.equal(m.cls, '고등부');
  assert.equal((await api.auth.updateProfile({ grade: '성인', rank: '노란띠' })).cls, '성인부');
  await assert.rejects(api.auth.updateProfile({ grade: '중3', rank: '파랑' }), /띠/);
});

test('notices have title, category and pin; pinned come first', async () => {
  const { api } = await setup();
  await api.auth.login({ nickname: '관장님', pin: '1111' });
  const a = await api.notices.create('그냥 글');
  assert.equal(a.category, '공지'); assert.equal(a.pinned, false);
  const b = await api.notices.create({ title: '승급심사', text: '토요일 특강', category: '훈련', pinned: true });
  await assert.rejects(api.notices.create({ text: 'x', category: '광고' }), /종류/);
  const list = await api.notices.list();
  assert.equal(list[0].id, b.id);
  assert.equal(list[0].author.nickname, '관장님');
  await api.notices.pin(a.id, true);
  assert.ok((await api.notices.list()).every(n => n.pinned));
});

test('community feed filters by division and by 지도진 (coaches are not in a division)', async () => {
  const { api } = await setup();
  await api.auth.login({ nickname: '민준', pin: '2222' });   // 고1 → 고등부
  await api.workouts.log({ kind: 'etc', amount: 10, intensity: 2, memo: '고등부 글' });
  await api.auth.logout();
  await api.auth.login({ nickname: '관장님', pin: '1111' }); // 사범 → 지도진
  await api.workouts.log({ kind: 'etc', amount: 10, intensity: 2, memo: '지도진 글' });
  const texts = async filter => (await api.posts.feed({ filter })).map(p => p.text);
  assert.deepEqual(await texts('고등부'), ['고등부 글']);
  assert.deepEqual(await texts('성인부'), []);
  assert.deepEqual(await texts('중등부'), []);
  assert.deepEqual(await texts('coach'), ['지도진 글']);
  assert.deepEqual(await texts('all'), ['지도진 글', '고등부 글']);
});


const today = '2026-12-20';
test('a workout record appears in the community feed by itself', async () => {
  const { api } = await setup();
  await api.auth.login({ nickname: '민준', pin: '2222' });
  await api.workouts.log({ kind: 'poomsae', amount: 40 * 60 + 30, intensity: 7, memo: '고려 5번', date: today });   // 40분 30초
  const [p] = await api.posts.feed({ filter: 'all' });
  assert.deepEqual(p.workout, { kind: 'poomsae', amount: 2430, unit: 'sec', intensity: 7 });
  assert.equal(p.text, '고려 5번');
  assert.equal(p.workDate, today);
  assert.equal(p.late, false);
});

test('workout records are checked: kind, amount, recent 7 days', async () => {
  const { api } = await setup();
  await api.auth.login({ nickname: '민준', pin: '2222' });
  await assert.rejects(api.workouts.log({ kind: 'nap', amount: 10, intensity: 2 }), /운동 종류/);
  await assert.rejects(api.workouts.log({ kind: 'run', amount: 0, intensity: 2 }), /숫자/);
  await assert.rejects(api.workouts.log({ kind: 'run', amount: 301, intensity: 2 }), /최대 300/);
  await assert.rejects(api.workouts.log({ kind: 'run', amount: 5, intensity: 2, date: '2026-12-13' }), /최근 7일/);
  await assert.rejects(api.workouts.log({ kind: 'fitness', amount: 36001, intensity: 2 }), /최대 36000/);
  await assert.rejects(api.workouts.log({ kind: 'kick', amount: 10001, intensity: 2 }), /최대 10000/);
  const late = await api.workouts.log({ kind: 'run', amount: 5.5, intensity: 11, date: '2026-12-18' });
  assert.equal(late.late, true);
  assert.equal(late.workout.unit, 'km');
  assert.equal(late.workout.intensity, 5);   // 1~10 밖의 강도는 가운데(5)로
  assert.equal((await api.workouts.log({ kind: 'fitness', amount: 59.6, intensity: 10 })).workout.amount, 60);   // 초는 정수
  // 발차기는 횟수(회)로 센다
  const kick = await api.workouts.log({ kind: 'kick', amount: 120.4, intensity: 6 });
  assert.deepEqual([kick.workout.amount, kick.workout.unit], [120, 'reps']);
});

test('checking off a challenge posts it to the feed, cancelling it takes the post away', async () => {
  const { api } = await setup();
  await api.auth.login({ nickname: '민준', pin: '2222' });
  const ch = await api.challenges.create({ ...daily }, { inviteIds: [], startOption: 'today' });
  const { part } = (await api.challenges.myParticipations()).find(x => x.ch.id === ch.id);
  const e = await api.entries.add({ partId: part.id, date: today, amount: 30, memo: '끝!' });
  const [p] = await api.posts.feed({ filter: 'all' });
  assert.equal(p.workout.kind, 'challenge');
  assert.equal(p.workout.label, '푸시업');
  assert.equal(p.workout.amount, 30);
  assert.equal(p.text, '끝!');
  await api.entries.remove(e.id);
  assert.equal((await api.posts.feed({ filter: 'all' })).length, 0);
});

test('free posts without a record stay out of the community feed', async () => {
  const { api } = await setup();
  await api.auth.login({ nickname: '민준', pin: '2222' });
  await api.posts.create({ text: '그냥 일기', photos: [] });
  assert.equal((await api.posts.feed({ filter: 'all' })).length, 0);
});

test('home shows how many students trained today', async () => {
  const { api } = await setup();
  await api.auth.login({ nickname: '민준', pin: '2222' });
  await api.workouts.log({ kind: 'kick', amount: 30, intensity: 2, date: today });
  await api.workouts.log({ kind: 'run', amount: 3, intensity: 2, date: today });
  await api.workouts.log({ kind: 'run', amount: 3, intensity: 2, date: '2026-12-19' });
  await api.auth.logout();
  await api.auth.login({ nickname: '관장님', pin: '1111' });
  await api.workouts.log({ kind: 'kick', amount: 30, intensity: 2, date: today });   // 사범님은 수련생 수에 안 들어감
  const t = await api.workouts.today();
  assert.equal(t.count, 1);
  assert.equal(t.total, 1);
  assert.deepEqual(t.names, ['민준']);
});

test('a record keeps the chosen sub-exercises (cleaned, at most 8)', async () => {
  const { api } = await setup();
  await api.auth.login({ nickname: '민준', pin: '2222' });
  const p = await api.workouts.log({ kind: 'kick', amount: 600, intensity: 6, items: [' 540 ', '턴차기', '', '540', 'x'.repeat(40)] });
  assert.deepEqual(p.workout.items, ['540', '턴차기', 'x'.repeat(30)]);
  const many = await api.workouts.log({ kind: 'poomsae', amount: 600, items: Array.from({ length: 12 }, (_, i) => `태극 ${i}장`) });
  assert.equal(many.workout.items.length, 8);
  const none = await api.workouts.log({ kind: 'run', amount: 3 });
  assert.equal(none.workout.items, undefined);
});

test('feedback: students send, only coaches read and clear it', async () => {
  const { api } = await setup();
  await api.auth.login({ nickname: '민준', pin: '2222' });
  await assert.rejects(api.feedback.send('   '), /내용/);
  await api.feedback.send('기록에 줄넘기도 넣어 주세요');
  await assert.rejects(api.feedback.list(), /사범님만/);
  await api.auth.logout();
  await api.auth.login({ nickname: '관장님', pin: '1111' });
  const [f] = await api.feedback.list();
  assert.equal(f.text, '기록에 줄넘기도 넣어 주세요');
  assert.equal(f.author.nickname, '민준');
  await api.feedback.remove(f.id);
  assert.equal((await api.feedback.list()).length, 0);
});

test('demo mode is always up to date with the app (no server to update)', async () => {
  const { SCHEMA_VERSION } = await import('../js/version.js');
  const api = createLocal({ storage: memStorage(), now: clock() });
  assert.equal(await api.serverVersion(), SCHEMA_VERSION);
});

test('profile photo (demo): set, shown on members and today list, and removable', async () => {
  const { api, kid } = await setup();
  await api.auth.login({ nickname: '민준', pin: '2222' });
  const me = await api.auth.setAvatar(new Blob(['jpg'], { type: 'image/jpeg' }));
  assert.match(me.avatarUrl, /^data:image\/jpeg;base64,/);
  await api.workouts.log({ kind: 'kick', amount: 100, intensity: 5 });
  const t = await api.workouts.today();
  assert.deepEqual(t.people.map(p => [p.nickname, !!p.avatarUrl]), [['민준', true]]);
  assert.ok((await api.members.list()).find(m => m.id === kid.id).avatarUrl);
  assert.equal((await api.auth.setAvatar(null)).avatarUrl, null);
});

// ── 다른 사람 프로필 (데모): 서버와 같은 규칙
test('profile (demo): cheer once a day, not yourself; owner gets one notification; resets the next day', async () => {
  const { api, now, coach, kid } = await setup();
  await api.auth.login({ nickname: '관장님', pin: '1111' });
  assert.deepEqual(await api.profiles.cheer(kid.id), { total: 1, already: false });
  assert.deepEqual(await api.profiles.cheer(kid.id), { total: 1, already: true });
  await assert.rejects(api.profiles.cheer(coach.id), /나 자신/);
  let p = await api.profiles.get(kid.id);
  assert.equal(p.member.nickname, '민준'); assert.equal(p.cheers.total, 1); assert.equal(p.cheers.mine, true);
  now.adv(86400e3);
  assert.equal((await api.profiles.get(kid.id)).cheers.mine, false);
  assert.deepEqual(await api.profiles.cheer(kid.id), { total: 2, already: false });
  await api.auth.logout();
  await api.auth.login({ nickname: '민준', pin: '2222' });
  const ns = (await api.notifs.list()).filter(n => n.kind === 'pcheer');
  assert.equal(ns.length, 2); assert.equal(ns[0].from.nickname, '관장님');
});

test('profile (demo): one-line message with an optional photo; writer, owner or coach may remove it', async () => {
  const { api, kid } = await setup();
  await api.auth.login({ nickname: '관장님', pin: '1111' });
  await assert.rejects(api.profiles.write(kid.id, { text: '  ' }), /한 줄/);
  await assert.rejects(api.profiles.write(kid.id, { text: 'x'.repeat(101) }), /100자/);
  const g = await api.profiles.write(kid.id, { text: ' 오늘 멋졌어 ', photo: new Blob(['jpg'], { type: 'image/jpeg' }) });
  assert.equal(g.text, '오늘 멋졌어'); assert.match(g.photo, /^data:image\/jpeg/); assert.equal(g.author.nickname, '관장님');
  for (let i = 0; i < 4; i++) await api.profiles.write(kid.id, { text: `응원 ${i}` });
  await assert.rejects(api.profiles.write(kid.id, { text: '6번째' }), /내일/);
  await api.auth.logout();
  await api.auth.login({ nickname: '민준', pin: '2222' });
  const p = await api.profiles.get(kid.id);
  assert.equal(p.guest.length, 5);
  assert.equal(p.guest[0].text, '응원 3', 'newest first');
  assert.ok(p.guest.every(x => x.canRemove), 'owner may remove any message on their profile');
  assert.equal((await api.notifs.list()).filter(n => n.kind === 'guest').length, 5);
  await api.profiles.remove(g.id);
  assert.equal((await api.profiles.get(kid.id)).guest.length, 4);
});

test('profile (demo): a member\'s recent records, and nothing left behind after they withdraw', async () => {
  const { api, kid, coach } = await setup();
  await api.auth.login({ nickname: '민준', pin: '2222' });
  await api.workouts.log({ kind: 'kick', amount: 100, intensity: 5 });
  await api.profiles.write(coach.id, { text: '감사합니다', photo: new Blob(['jpg'], { type: 'image/jpeg' }) });
  await api.profiles.cheer(coach.id);
  const mine = await api.posts.byMember(kid.id);
  assert.equal(mine.length, 1); assert.equal(mine[0].author.nickname, '민준');
  await api.auth.withdraw();
  await api.auth.login({ nickname: '관장님', pin: '1111' });
  const p = await api.profiles.get(coach.id);
  assert.equal(p.guest.length, 0); assert.equal(p.cheers.total, 0);
  await assert.rejects(api.profiles.get(kid.id), /찾을 수 없어요/);
});

test('demo: a partner hears when I record (once a day), switches turn kinds off, phone push is not offered', async () => {
  const { api, kid } = await setup();
  await api.auth.login({ nickname: '관장님', pin: '1111' });
  await api.challenges.create({ ...daily, mode: 'total', target: 300 }, { inviteIds: [kid.id], startOption: 'today' });
  await api.auth.logout();
  await api.auth.login({ nickname: '민준', pin: '2222' });
  const [x] = await api.challenges.myParticipations();
  await api.challenges.respond(x.part.id, true, 'today');
  await api.entries.add({ partId: x.part.id, date: '2026-12-20', amount: 30 });
  await api.entries.add({ partId: x.part.id, date: '2026-12-20', amount: 10 });
  assert.deepEqual(await api.notifPrefs.get(), []);
  assert.deepEqual(await api.notifPrefs.set('invite', false), ['invite']);
  await assert.rejects(api.notifPrefs.set('nope', false), /알림 종류/);
  assert.equal(api.push.supported, false);
  await api.auth.logout();
  await api.auth.login({ nickname: '관장님', pin: '1111' });
  const partner = (await api.notifs.list()).filter(n => n.kind === 'partner');
  assert.equal(partner.length, 1);
  assert.equal(partner[0].from.nickname, '민준');
  await api.notifPrefs.set('partner', false);
  await api.challenges.create({ ...daily }, { inviteIds: [kid.id], startOption: 'today' });
  const [mine] = (await api.challenges.myParticipations()).filter(m => m.ch.mode === 'total');
  await api.entries.add({ partId: mine.part.id, date: '2026-12-20', amount: 5 });
  await api.auth.logout();
  await api.auth.login({ nickname: '민준', pin: '2222' });
  const kidN = await api.notifs.list();
  assert.equal(kidN.filter(n => n.kind === 'invite').length, 1);    // 끄기 전에 온 것만(두 번째 초대는 안 옴)
  assert.equal(kidN.filter(n => n.kind === 'partner').length, 1);   // 관장님 기록은 민준에게 간다
});

test('demo: a record with several exercises keeps each line in the order picked', async () => {
  const { api } = await setup();
  await api.auth.login({ nickname: '민준', pin: '2222' });
  const p = await api.workouts.log({ kind: 'fitness', amount: 1, parts: [{ name: '딥스', unit: 'reps', amount: 12, sets: 4 }, { name: '플랭크', unit: 'sec', amount: 60, sets: 3 }] });
  assert.deepEqual(p.workout.parts.map(x => x.name), ['딥스', '플랭크']);
  assert.deepEqual([p.workout.unit, p.workout.amount], ['reps', 48]);
  await assert.rejects(api.workouts.log({ kind: 'fitness', amount: 1, parts: [{ name: '딥스', unit: 'reps', amount: 0 }] }), /딥스: 몇 회/);
});

test('total challenge: what everyone who accepted adds counts toward one shared goal', async () => {
  const { api, kid } = await setup();
  await api.auth.login({ nickname: '관장님', pin: '1111' });
  await api.challenges.create({ title: '푸시업 300', category: 'body', exercise: '푸시업', unit: 'reps', mode: 'total', target: 300, days: 7, endDate: '2099-01-01' }, { inviteIds: [kid.id], startOption: 'today' });
  const [mine] = await api.challenges.myParticipations();
  await api.entries.add({ partId: mine.part.id, date: mine.part.startDate, amount: 120 });
  await api.auth.logout();
  await api.auth.login({ nickname: '민준', pin: '2222' });
  let [k] = await api.challenges.myParticipations();
  assert.equal(k.teamEntries.length, 1);   // 수락 전에도 상대 기록이 보이지만(합산 대상)
  await api.challenges.respond(k.part.id, true, 'today');
  [k] = await api.challenges.myParticipations();
  await api.entries.add({ partId: k.part.id, date: k.part.startDate, amount: 200 });
  [k] = await api.challenges.myParticipations();
  const sum = k.teamEntries.reduce((t, e) => t + e.amount, 0);
  assert.equal(sum, 320);   // 120 + 200 → 목표 300 달성
  assert.equal(k.entries.reduce((t, e) => t + e.amount, 0), 200);   // 내 몫은 따로
  await api.auth.logout();
  await api.auth.login({ nickname: '관장님', pin: '1111' });
  const [c] = await api.challenges.myParticipations();
  assert.equal(c.teamEntries.reduce((t, e) => t + e.amount, 0), 320);
});

test('a regular workout record also adds to my running challenge of the same exercise (and leaves with the post)', async () => {
  const { api } = await setup();
  await api.auth.login({ nickname: '관장님', pin: '1111' });
  await api.challenges.create({ title: '푸시업 300', category: 'body', exercise: '푸시업', unit: 'reps', mode: 'total', target: 300, days: 7, endDate: '2099-01-01' }, { startOption: 'today' });
  await api.challenges.create({ ...daily, title: '매일 플랭크', exercise: '플랭크', unit: 'sec', perSet: undefined, sets: undefined, target: 120 }, { startOption: 'today' });
  const p = await api.workouts.log({ kind: 'fitness', amount: 1, parts: [{ name: '푸시업', unit: 'reps', amount: 20, sets: 3 }, { name: '플랭크', unit: 'sec', amount: 60 }] });
  assert.deepEqual(p.workout.counted.map(c => [c.title, c.amount]), [['푸시업 300', 60]]);   // 플랭크 60초는 하루 목표(120초)에 못 미침
  let mine = await api.challenges.myParticipations();
  const push = mine.find(x => x.ch.exercise === '푸시업'), plank = mine.find(x => x.ch.exercise === '플랭크');
  assert.equal(push.entries.reduce((t, e) => t + e.amount, 0), 60);
  assert.equal(plank.entries.length, 0);
  const q = await api.workouts.log({ kind: 'fitness', amount: 1, parts: [{ name: '플랭크', unit: 'sec', amount: 60 }] });   // 같은 날 합쳐서 120초 → 오늘 완료
  assert.deepEqual(q.workout.counted.map(c => c.title), ['매일 플랭크']);
  const again = await api.workouts.log({ kind: 'fitness', amount: 1, parts: [{ name: '플랭크', unit: 'sec', amount: 200 }] });
  assert.equal(again.workout.counted, undefined);   // 이미 완료한 날은 또 안 넣는다
  mine = await api.challenges.myParticipations();
  assert.equal(mine.find(x => x.ch.exercise === '플랭크').entries.length, 1);
  const feed = await api.posts.list?.({}).catch(() => null);
  assert.ok(!feed || !feed.some?.(x => x.workout?.kind === 'challenge'), '일반 기록은 챌린지 글을 따로 만들지 않는다');
  await api.posts.remove(p.id);   // 기록을 지우면 챌린지에 넣은 몫도 빠진다
  mine = await api.challenges.myParticipations();
  assert.equal(mine.find(x => x.ch.exercise === '푸시업').entries.length, 0);
});

// ───────── Phase 1: 기록 고치기 · PIN 변경 잠금
test('demo: fixing a workout record keeps cheers/comments and recounts challenges without doubling', async () => {
  const { api } = await setup();
  await api.auth.login({ nickname: '관장님', pin: '1111' });
  await api.challenges.create({ title: '버피 1000', category: 'body', exercise: '버피', unit: 'reps', mode: 'total', target: 1000, days: 7, endDate: '2099-01-01' }, { startOption: 'today' });
  await api.challenges.create({ ...daily, title: '매일 줄넘기', exercise: '줄넘기', perSet: 100, sets: 1 }, { startOption: 'today' });
  const sumOf = async ex => (await api.challenges.myParticipations()).find(x => x.ch.exercise === ex).entries.reduce((t, e) => t + e.amount, 0);
  const p = await api.workouts.log({ kind: 'fitness', amount: 1, memo: '처음', parts: [{ name: '버피', unit: 'reps', amount: 10, sets: 3 }] });
  await api.posts.cheer(p.id, true);
  await api.posts.comment(p.id, '좋아요');
  const fix = { kind: 'fitness', amount: 1, memo: '고침', parts: [{ name: '버피', unit: 'reps', amount: 20, sets: 3 }, { name: '줄넘기', unit: 'reps', amount: 100 }] };
  const u = await api.workouts.update(p.id, fix);
  assert.equal(u.id, p.id);
  assert.equal(u.text, '고침');
  assert.equal(u.cheers, 1);
  assert.equal(u.comments, 1);
  assert.deepEqual(u.workout.counted.map(c => [c.title, c.amount]), [['버피 1000', 60], ['매일 줄넘기', 100]]);
  await api.workouts.update(p.id, fix);   // 또 고쳐도 두 번 더해지지 않는다
  assert.equal(await sumOf('버피'), 60);
  assert.equal(await sumOf('줄넘기'), 100);
  await api.workouts.update(p.id, { ...fix, parts: [{ name: '버피', unit: 'reps', amount: 5 }] });
  assert.equal(await sumOf('버피'), 5);
  assert.equal(await sumOf('줄넘기'), 0);
  // 두 기록을 합쳐 채운 매일 목표: 앞 기록을 줄이면 완료가 빠진다
  const q1 = await api.workouts.log({ kind: 'fitness', amount: 1, parts: [{ name: '줄넘기', unit: 'reps', amount: 60 }] });
  const q2 = await api.workouts.log({ kind: 'fitness', amount: 1, parts: [{ name: '줄넘기', unit: 'reps', amount: 40 }] });
  assert.equal(await sumOf('줄넘기'), 100);
  await api.workouts.update(q1.id, { kind: 'fitness', amount: 1, parts: [{ name: '줄넘기', unit: 'reps', amount: 10 }] });
  assert.equal(await sumOf('줄넘기'), 0);
  await api.posts.remove(q2.id);
  // 사진: 안 보내면 그대로, 남길 것만 보내면 나머지는 빠진다
  const withPics = await api.workouts.log({ kind: 'kick', amount: 10, photos: [new Blob(['a'], { type: 'image/jpeg' }), new Blob(['b'], { type: 'image/jpeg' })] });
  assert.equal(withPics.photoPaths.length, 2);
  assert.equal((await api.workouts.update(withPics.id, { kind: 'kick', amount: 12 })).photos.length, 2);
  const one = await api.workouts.update(withPics.id, { kind: 'kick', amount: 12, keepPhotos: [withPics.photoPaths[1]] });
  assert.deepEqual(one.photoPaths, [withPics.photoPaths[1]]);
});

test('demo: only my own records from the last 7 days can be fixed; a challenge entry is fixed on its own', async () => {
  const { api, now } = await setup();
  await api.auth.login({ nickname: '관장님', pin: '1111' });
  const p = await api.workouts.log({ kind: 'kick', amount: 30 });
  await api.auth.logout();
  await api.auth.login({ nickname: '민준', pin: '2222' });
  await assert.rejects(api.workouts.update(p.id, { kind: 'kick', amount: 50 }), /본인/);
  await api.auth.logout();
  await api.auth.login({ nickname: '관장님', pin: '1111' });
  await api.challenges.create({ title: '앞차기 500', category: 'tkd', exercise: '앞차기', unit: 'reps', mode: 'total', target: 500, days: 30, endDate: '2099-01-01' }, { startOption: 'today' });
  const x = (await api.challenges.myParticipations()).find(m => m.ch.exercise === '앞차기');
  const e = await api.entries.add({ partId: x.part.id, date: '2026-12-20', amount: 50, memo: '처음' });
  const cp = (await api.posts.feed()).find(f => f.entryId === e.id);
  await assert.rejects(api.workouts.update(cp.id, { kind: 'kick', amount: 1 }), /챌린지/);
  await assert.rejects(api.entries.update(e.id, { amount: 0 }), /숫자/);
  const e2 = await api.entries.update(e.id, { amount: 80, memo: '고침' });
  assert.equal(e2.amount, 80);
  const cp2 = await api.posts.get(cp.id);
  assert.equal(cp2.text, '고침');
  assert.equal(cp2.workout.amount, 80);
  const w = await api.workouts.log({ kind: 'kick', amount: 1, parts: [{ name: '앞차기', unit: 'reps', amount: 10 }] });
  const auto = (await api.challenges.myParticipations()).find(m => m.ch.exercise === '앞차기').entries.find(z => z.postId === w.id);
  await assert.rejects(api.entries.update(auto.id, { amount: 20 }), /운동 기록/);
  now.adv(8 * 864e5);   // 8일 뒤
  await assert.rejects(api.workouts.update(p.id, { kind: 'kick', amount: 50 }), /7일/);
  await assert.rejects(api.entries.update(e.id, { amount: 70 }), /7일/);
});

test('demo: changing the PIN locks after repeated wrong old PINs', async () => {
  const { api } = await setup();
  await api.auth.login({ nickname: '민준', pin: '2222' });
  for (let i = 0; i < 4; i++) await assert.rejects(api.auth.changePin('0000', '3333'), /맞지 않아요/);
  await assert.rejects(api.auth.changePin('0000', '3333'), /잠겼어요/);
  await assert.rejects(api.auth.changePin('2222', '3333'), /잠겼어요/);
});

test('demo leaderboard gives the same result as the app formula over the same records', async () => {
  const { leaderboard } = await import('../js/core/scoring.js');
  const { api } = await setup();
  await api.auth.login({ nickname: '민준', pin: '2222' });
  const ch = await api.challenges.create({ ...daily }, { inviteIds: [], startOption: 'today' });
  const [{ part }] = (await api.challenges.myParticipations()).filter(x => x.ch.id === ch.id);
  await api._debugSetStart(part.id, '2026-12-16');
  for (const d of ['2026-12-17', '2026-12-18', '2026-12-19', '2026-12-20']) await api.entries.add({ partId: part.id, date: d, amount: 30 });
  for (const [from, to, cls] of [['2026-12-01', '2026-12-31'], ['2026-12-19', '2026-12-20', '입시반'], ['2026-12-20', '2026-12-20', '성인']]) {
    const r = await api.entries.range({ from, to });
    const want = leaderboard(r.members, r.challenges, r.parts, r.entries, { from, to, cls, seeds: r.seeds }).map(x => ({ memberId: x.memberId, points: x.points, rank: x.rank }));
    assert.deepEqual(await api.entries.leaderboard({ from, to, cls }), want);
  }
  assert.ok((await api.entries.leaderboard({ from: '2026-12-01', to: '2026-12-31' }))[0].points > 0);
  assert.equal(await api.photos.flush(), 0);   // 데모는 지울 사진이 남지 않는다
});
