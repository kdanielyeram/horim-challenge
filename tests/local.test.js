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
  await assert.rejects(api.auth.register({ joinCode: '9999', nickname: 'x', pin: '1234', grade: '고2', cls: '일반', rank: '' }), /가입 코드가 맞지 않아요/);
});

test('grade below 중3 rejected', async () => {
  const { api } = await setup();
  await assert.rejects(api.auth.register({ joinCode: '0000', nickname: '어린이', pin: '1234', grade: '중2', cls: '일반', rank: '' }), /중학교 3학년부터/);
});

test('duplicate nickname rejected', async () => {
  const { api } = await setup();
  await assert.rejects(api.auth.register({ joinCode: '0000', nickname: '민준', pin: '1234', grade: '고2', cls: '일반', rank: '' }), /이미 쓰고 있는 닉네임/);
});

test('pending cannot post', async () => {
  const { api } = await setup();
  await api.auth.register({ joinCode: '0000', nickname: '서연', pin: '3333', grade: '중3', cls: '일반', rank: '' });
  await assert.rejects(api.posts.create({ text: 'hi', photos: [] }), /사범님 승인 후/);
});

test('pin stored hashed', async () => {
  const storage = memStorage();
  const api = createLocal({ storage, now: clock() });
  await api.auth.register({ joinCode: '0000', nickname: '테스트', pin: '4321', grade: '성인', cls: '성인', rank: '' });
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
  await api._debugSetStart(part.id, '2026-12-01');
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
  await api.posts.create({ text: '글만', photos: [] });
  await api.posts.create({ text: '사진', photos: [new Blob(['x'], { type: 'image/jpeg' })] });
  const feed = await api.posts.feed({ filter: 'all' });
  const photos = await api.posts.photoFeed({});
  assert.deepEqual(feed.map(p => p.text), ['사진', '글만']);
  assert.deepEqual(photos.map(p => p.text), ['사진']);
});

test('cheer toggles and notifies author', async () => {
  const { api } = await setup();
  await api.auth.login({ nickname: '민준', pin: '2222' });
  const p = await api.posts.create({ text: '오늘 완료', photos: [] });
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
  const p = await api.posts.create({ text: '공지 같은 글', photos: [] });
  await api.auth.logout();
  await api.auth.login({ nickname: '민준', pin: '2222' });
  await assert.rejects(api.posts.remove(p.id), /본인 글만/);
  const mine = await api.posts.create({ text: '내 글', photos: [] });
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
  await api.posts.create({ text: '안녕', photos: [] });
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
  const fake = await api.auth.register({ joinCode: '0000', nickname: '가짜사범', pin: '3333', grade: '사범', cls: '성인', rank: '' });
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
