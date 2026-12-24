// js/data/supa.js 가 서버 응답(snake_case)을 화면이 쓰는 모양(camelCase)으로 바꾸는지 확인.
// 실제 서버 대신 호출을 기록하는 가짜 클라이언트를 쓴다.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createSupa } from '../js/data/supa.js';

function fakeClient(tables = {}, rpcs = {}) {
  const calls = [];
  const query = (table) => {
    const q = { table, filters: [], range: null };
    const b = {
      select() { return b; }, order() { return b; }, limit() { return b; },
      eq(c, v) { q.filters.push(['eq', c, v]); return b; }, neq(c, v) { q.filters.push(['neq', c, v]); return b; },
      in(c, v) { q.filters.push(['in', c, v]); return b; }, gte(c, v) { q.filters.push(['gte', c, v]); return b; },
      lte(c, v) { q.filters.push(['lte', c, v]); return b; }, lt(c, v) { q.filters.push(['lt', c, v]); return b; },
      not(c, op, v) { q.filters.push(['not', c, v]); return b; },
      range(a, z) { q.range = [a, z]; return b; },
      maybeSingle() { q.single = true; return b; },
      then(res, rej) {
        calls.push(q);
        if (tables[table]?.error) return Promise.resolve({ data: null, error: tables[table].error }).then(res, rej);
        let rows = (tables[table] || []).filter(r => q.filters.every(([op, c, v]) =>
          op === 'eq' ? r[c] === v : op === 'neq' ? r[c] !== v : op === 'in' ? v.includes(r[c]) : op === 'gte' ? r[c] >= v : op === 'lte' ? r[c] <= v : op === 'lt' ? r[c] < v : true));
        if (q.range) rows = rows.slice(q.range[0], q.range[1] + 1);
        return Promise.resolve({ data: q.single ? rows[0] || null : rows, error: null }).then(res, rej);
      },
    };
    return b;
  };
  const rec = { removed: [], uploaded: [] };
  return {
    calls, rec,
    auth: { getSession: async () => ({ data: { session: { user: { id: 'u' } } } }), signInAnonymously: async () => ({ data: {}, error: null }) },
    from: query,
    rpc: async (fn, args) => { calls.push({ rpc: fn, args }); const h = rpcs[fn]; if (!h) return { data: null, error: null }; try { return { data: await h(args), error: null }; } catch (e) { return { data: null, error: { message: e.message, code: e.code } }; } },
    storage: { from: () => ({
      upload: async (path) => { rec.uploaded.push(path); return { error: null }; },
      remove: async (paths) => { rec.removed.push(...paths); return { error: null }; },
      createSignedUrls: async (paths) => ({ data: paths.map(p => ({ path: p, signedUrl: `https://signed/${p}` })), error: null }),
    }) },
    channel: () => ({ on() { return this; }, subscribe() { return this; } }),
  };
}
const ME = { id: 'm1', nickname: '관장님', grade: '사범', cls: '성인', rank: '', role: 'coach', status: 'approved', createdAt: 't' };

test('login error in the result becomes a thrown Korean error', async () => {
  const api = await createSupa({ client: fakeClient({}, { login: () => ({ error: '닉네임 또는 PIN이 맞지 않아요 (1/5)' }) }) });
  await assert.rejects(api.auth.login({ nickname: 'x', pin: '0000' }), /1\/5/);
});

test('server error message is passed through as-is', async () => {
  const api = await createSupa({ client: fakeClient({}, { add_entry: () => { throw new Error('이미 완료한 날이에요'); }, me: () => ME }) });
  await assert.rejects(api.entries.add({ partId: 'p', date: '2026-12-20', amount: 1 }), /이미 완료/);
});

const C1 = { id: 'c1', created_by: 'm1', title: '', category: 'tkd', exercise: '옆차기', side: 'both', unit: 'reps', mode: 'daily', per_set: '30', sets: '3', weight: null, target: null, days: 14, end_date: null, created_at: 't' };
test('entries.range maps rows to camelCase and keeps only active participations still running in the window', async () => {
  const c = fakeClient({
    members: [{ id: 'm1', nickname: '관장님', grade: '사범', cls: '성인', rank: '', role: 'coach', status: 'approved', created_at: 't' }],
    participations: [
      { id: 'p1', challenge_id: 'c1', member_id: 'm1', status: 'active', start_date: '2026-12-10', invited_by: null, challenges: C1 },
      { id: 'p3', challenge_id: 'c1', member_id: 'm1', status: 'active', start_date: '2026-05-01', invited_by: null, challenges: C1 },
      { id: 'p2', challenge_id: 'c1', member_id: 'm1', status: 'invited', start_date: null, invited_by: 'm2', challenges: C1 }],
    entries: [{ id: 'e1', participation_id: 'p1', member_id: 'm1', date: '2026-12-19', amount: '90', memo: '', late: true, created_at: 't' }],
  }, { me: () => ME });
  const api = await createSupa({ client: c });
  const r = await api.entries.range({ from: '2026-12-01', to: '2026-12-31' });
  assert.equal(r.parts.length, 1);
  assert.deepEqual(r.parts[0], { id: 'p1', challengeId: 'c1', memberId: 'm1', status: 'active', startDate: '2026-12-10', invitedBy: null });
  assert.deepEqual(r.entries[0], { id: 'e1', participationId: 'p1', memberId: 'm1', date: '2026-12-19', amount: 90, memo: '', late: true, createdAt: 't', postId: null });
  assert.equal(r.challenges[0].perSet, 30);
  assert.equal(r.challenges[0].sets, 3);
  assert.equal(r.challenges[0].target, null);
  assert.equal(r.members[0].createdAt, 't');
});

test('posts.create uploads photos under my folder, then creates the post', async () => {
  const c = fakeClient({ posts: [], members: [] }, { me: () => ME, create_post: a => ({ id: 'post1', ...a }) });
  const api = await createSupa({ client: c });
  c.from = new Proxy(c.from, { apply: (f, t, [table]) => f(table) });
  await api.posts.create({ text: 'hi', photos: [new Blob(['x'], { type: 'image/jpeg' })] }).catch(() => {});
  assert.equal(c.rec.uploaded.length, 1);
  assert.match(c.rec.uploaded[0], /^m1\/.+\.jpg$/);
  const call = c.calls.find(x => x.rpc === 'create_post');
  assert.deepEqual(call.args.p_photos, c.rec.uploaded);
});

test('feed turns photo paths into signed URLs and counts cheers', async () => {
  const c = fakeClient({
    members: [{ id: 'm1', nickname: '관장님', grade: '사범', cls: '성인', rank: '', role: 'coach', status: 'approved', created_at: 't' }],
    posts: [{ id: 'p', member_id: 'm1', text: 'hi', photos: ['m1/a.jpg'], challenge_tag: null, created_at: 't', cheers: [{ member_id: 'm1' }, { member_id: 'm9' }], comments: [{ count: 2 }] }],
  }, { me: () => ME });
  const api = await createSupa({ client: c });
  const [p] = await api.posts.feed({});
  assert.deepEqual(p.photos, ['https://signed/m1/a.jpg']);
  assert.equal(p.cheers, 2); assert.equal(p.cheered, true); assert.equal(p.comments, 2); assert.equal(p.mine, true);
  assert.equal(p.author.nickname, '관장님');
});

test('review: withdraw clears the whole photo folder (hidden posts, orphans) and aborts if removal fails', async () => {
  const order = [];
  const c = fakeClient({}, { me: () => ME, withdraw: () => { order.push('withdraw'); return []; } });
  let failRemove = false;
  c.storage.from = () => ({
    list: async (folder) => ({ data: folder === 'm1' ? [{ name: 'a.jpg' }, { name: 'orphan.jpg' }] : [], error: null }),
    remove: async p => { if (failRemove) return { error: { message: 'x' } }; order.push('remove:' + p.join(',')); return { error: null }; },
  });
  const api = await createSupa({ client: c });
  await api.auth.withdraw();
  assert.deepEqual(order, ['remove:m1/a.jpg,m1/orphan.jpg', 'withdraw']);
  order.length = 0; failRemove = true;
  await assert.rejects(api.auth.withdraw(), /사진/);
  assert.deepEqual(order, []);
});

test('fix: register error in the result becomes a thrown error', async () => {
  const api = await createSupa({ client: fakeClient({}, { register: () => ({ error: '가입 코드가 맞지 않아요' }) }) });
  await assert.rejects(api.auth.register({ joinCode: '1', nickname: '새싹', pin: '1234', grade: '고1', cls: '일반', rank: '흰띠' }), /가입 코드/);
});

test('fix: range loads entries from 100 days back and asks the server for streak seeds', async () => {
  const c = fakeClient({ members: [], participations: [], entries: [], challenges: [] }, { me: () => ME, streak_seeds: ({ lo }) => ({ m1: 4, lo }) });
  const api = await createSupa({ client: c });
  const r = await api.entries.range({ from: '2026-12-01', to: '2026-12-31' });
  assert.deepEqual(r.seeds, { date: '2026-08-22', byMember: { m1: 4, lo: '2026-08-23' } });
  const q = c.calls.find(x => x.table === 'entries');
  assert.deepEqual(q.filters.find(f => f[0] === 'gte'), ['gte', 'date', '2026-08-23']);
});

test('feed filter by division and 지도진 asks the server only for those authors', async () => {
  const c = fakeClient({
    members: [
      { id: 'm1', nickname: '관장님', grade: '사범', cls: '성인부', rank: '', role: 'coach', status: 'approved', created_at: 't' },
      { id: 'm2', nickname: '민준', grade: '고1', cls: '고등부', rank: '', role: 'member', status: 'approved', created_at: 't' },
    ],
    posts: [
      { id: 'p1', member_id: 'm1', text: '지도진 글', photos: [], challenge_tag: null, created_at: '2', cheers: [], comments: [{ count: 0 }] },
      { id: 'p2', member_id: 'm2', text: '고등부 글', photos: [], challenge_tag: null, created_at: '1', cheers: [], comments: [{ count: 0 }] },
    ],
  }, { me: () => ME });
  const api = await createSupa({ client: c });
  assert.deepEqual((await api.posts.feed({ filter: '고등부' })).map(p => p.text), ['고등부 글']);
  assert.deepEqual((await api.posts.feed({ filter: 'coach' })).map(p => p.text), ['지도진 글']);
  assert.deepEqual((await api.posts.feed({ filter: '성인부' })).map(p => p.text), []);
});

test('a workout record goes to the server as one log_workout call and comes back with its record', async () => {
  const c = fakeClient({
    members: [{ id: 'm1', nickname: '민준', grade: '고1', cls: '고등부', rank: '', role: 'member', status: 'approved', created_at: 't' }],
    posts: [{ id: 'p', member_id: 'm1', text: '고려', photos: [], challenge_tag: null, created_at: '2026-12-20T03:00:00Z', work_date: '2026-12-19',
      workout: { kind: 'poomsae', amount: 40, unit: 'min', intensity: 3 }, cheers: [], comments: [{ count: 0 }] }],
  }, { me: () => ME, log_workout: () => ({ id: 'p' }) });
  const api = await createSupa({ client: c });
  const p = await api.workouts.log({ kind: 'poomsae', amount: 40, intensity: 3, memo: '고려', date: '2026-12-19' });
  const call = c.calls.find(x => x.rpc === 'log_workout');
  assert.deepEqual(call.args, { p_kind: 'poomsae', p_unit: null, p_amount: 40, p_intensity: 3, p_memo: '고려', p_photos: [], p_date: '2026-12-19', p_items: [] });
  assert.deepEqual(p.workout, { kind: 'poomsae', amount: 40, unit: 'min', intensity: 3 });
  assert.equal(p.workDate, '2026-12-19');
  assert.equal(p.late, true);
});

test('today counts students (not coaches) with a record dated today', async () => {
  const { todayKST } = await import('../js/core/dates.js');
  const t = todayKST();
  const c = fakeClient({
    members: [
      { id: 'c1', nickname: '관장님', grade: '사범', cls: '성인부', rank: '', role: 'coach', status: 'approved', created_at: 't' },
      { id: 'm1', nickname: '민준', grade: '고1', cls: '고등부', rank: '', role: 'member', status: 'approved', created_at: 't' },
      { id: 'm2', nickname: '서연', grade: '중3', cls: '중등부', rank: '', role: 'member', status: 'approved', created_at: 't' },
      { id: 'm3', nickname: '새싹', grade: '중3', cls: '중등부', rank: '', role: 'member', status: 'pending', created_at: 't' },
    ],
    posts: [{ member_id: 'c1', work_date: t }, { member_id: 'm1', work_date: t }, { member_id: 'm1', work_date: t }, { member_id: 'm2', work_date: '2000-01-01' }],
  }, { me: () => ME });
  const api = await createSupa({ client: c });
  const r = await api.workouts.today();
  assert.deepEqual({ count: r.count, total: r.total, names: r.names }, { count: 1, total: 2, names: ['민준'] });
  assert.deepEqual(r.people.map(p => p.nickname), ['민준']);   // 홈 카드에 얼굴로 보여 줄 사람들
});

// ── 다른 사람 프로필 (서버 연결)
const MEM = [
  { id: 'm1', nickname: '관장님', grade: '사범', cls: '성인부', rank: '', role: 'coach', status: 'approved', created_at: 't', avatar: null },
  { id: 'm2', nickname: '민준', grade: '고1', cls: '고등부', rank: '흰띠', role: 'member', status: 'approved', created_at: 't', avatar: 'm2/a.jpg' },
];
test('profile: member, cheer count (and whether I cheered today), messages with signed photos', async () => {
  const { todayKST } = await import('../js/core/dates.js');
  const c = fakeClient({
    members: MEM,
    profile_cheers: [{ member_id: 'm2', from_id: 'm1', day: todayKST() }, { member_id: 'm2', from_id: 'm9', day: '2026-01-01' }],
    guestbook: [{ id: 'g1', owner_id: 'm2', member_id: 'm1', text: '멋져', photo: 'm1/p.jpg', created_at: 't2' }, { id: 'g2', owner_id: 'm1', member_id: 'm2', text: '남의 것', photo: null, created_at: 't1' }],
  }, { me: () => ME });
  const api = await createSupa({ client: c });
  const p = await api.profiles.get('m2');
  assert.equal(p.member.nickname, '민준'); assert.equal(p.member.avatarUrl, 'https://signed/m2/a.jpg');
  assert.deepEqual(p.cheers, { total: 2, mine: true });
  assert.equal(p.guest.length, 1);
  assert.deepEqual({ ...p.guest[0], author: p.guest[0].author.nickname }, { id: 'g1', ownerId: 'm2', text: '멋져', photo: 'https://signed/m1/p.jpg', createdAt: 't2', author: '관장님', canRemove: true });
  await assert.rejects(api.profiles.get('nobody'), /찾을 수 없어요/);
});

test('profile: cheer and write go through the server; a failed write removes the uploaded photo; remove cleans the file first', async () => {
  const c = fakeClient({ members: MEM, guestbook: [{ id: 'g1', owner_id: 'm1', member_id: 'm2', text: 'x', photo: 'm2/p.jpg', created_at: 't' }] }, {
    me: () => ME, cheer_member: a => ({ total: 3, already: false, a }),
    write_guest: a => { if (a.p_text === 'bad') throw new Error('100자까지 남길 수 있어요'); return { id: 'g9', owner_id: a.target, member_id: 'm1', text: a.p_text, photo: a.p_photo, created_at: 't' }; },
    remove_guest: () => 'm2/p.jpg',
  });
  const api = await createSupa({ client: c });
  assert.equal((await api.profiles.cheer('m2')).total, 3);
  assert.deepEqual(c.calls.find(x => x.rpc === 'cheer_member').args, { target: 'm2' });
  const g = await api.profiles.write('m2', { text: '굿', photo: new Blob(['x'], { type: 'image/jpeg' }) });
  assert.match(g.photo, /^https:\/\/signed\/m1\/.+\.jpg$/); assert.equal(g.author.nickname, '관장님');
  await assert.rejects(api.profiles.write('m2', { text: 'bad', photo: new Blob(['x'], { type: 'image/jpeg' }) }), /100자/);
  assert.equal(c.rec.removed.length, 1, 'photo of the failed message is removed');
  await api.profiles.remove('g1');
  assert.deepEqual(c.rec.removed.slice(1), ['m2/p.jpg']);
  assert.ok(c.calls.some(x => x.rpc === 'remove_guest'));
});

test('profile: a member\'s recent records come from their own posts only', async () => {
  const c = fakeClient({ members: MEM, posts: [
    { id: 'a', member_id: 'm2', text: '', photos: [], workout: { kind: 'kick', amount: 100, unit: 'reps' }, created_at: 't2', cheers: [], comments: [{ count: 0 }] },
    { id: 'b', member_id: 'm1', text: '', photos: [], workout: { kind: 'kick', amount: 50, unit: 'reps' }, created_at: 't1', cheers: [], comments: [{ count: 0 }] }] }, { me: () => ME });
  const api = await createSupa({ client: c });
  const list = await api.posts.byMember('m2');
  assert.deepEqual(list.map(p => p.id), ['a']);
});

test('profile before the server update: the profile still opens, cheer/write say the coach must update', async () => {
  const gone = t => ({ error: { code: 'PGRST205', message: `Could not find the table 'public.${t}' in the schema cache` } });
  const noFn = () => { const e = new Error('Could not find the function public.cheer_member(target) in the schema cache'); e.code = 'PGRST202'; throw e; };
  const c = fakeClient({ members: MEM, profile_cheers: gone('profile_cheers'), guestbook: gone('guestbook') }, { me: () => ME, cheer_member: noFn });
  const api = await createSupa({ client: c });
  const p = await api.profiles.get('m2');
  assert.equal(p.member.nickname, '민준');
  assert.equal(p.pending, true);
  assert.deepEqual(p.cheers, { total: 0, mine: false });
  assert.deepEqual(p.guest, []);
  await assert.rejects(api.profiles.cheer('m2'), err => /서버 업데이트/.test(err.message) && !/schema cache/.test(err.message));
});

test('notification switches and phone push go through the server', async () => {
  const c = fakeClient({ members: MEM }, { get_notif_prefs: () => ['partner'], set_notif_pref: a => (a.p_on ? [] : [a.p_group]) });
  const api = await createSupa({ client: c });
  assert.deepEqual(await api.notifPrefs.get(), ['partner']);
  assert.deepEqual(await api.notifPrefs.set('cheer', false), ['cheer']);
  assert.equal(api.push.supported, true);
  await api.push.save({ endpoint: 'https://fcm.googleapis.com/x', keys: { p256dh: 'P', auth: 'A' } });
  await api.push.remove('https://fcm.googleapis.com/x');
  const calls = c.calls.filter(x => x.rpc).map(x => [x.rpc, x.args]);
  assert.deepEqual(calls.slice(-4), [
    ['get_notif_prefs', {}], ['set_notif_pref', { p_group: 'cheer', p_on: false }],
    ['save_push_sub', { p_endpoint: 'https://fcm.googleapis.com/x', p_p256dh: 'P', p_auth: 'A' }], ['remove_push_sub', { p_endpoint: 'https://fcm.googleapis.com/x' }],
  ]);
});

test('recording still works on a server that does not know the counting method yet', async () => {
  const seen = [];
  const c = fakeClient({}, { me: () => ME, log_workout: args => { seen.push(args); if ('p_unit' in args) throw Object.assign(new Error('Could not find the function public.log_workout'), { code: 'PGRST202' }); return { id: 'p' }; } });
  const api = await createSupa({ client: c });
  await api.workouts.log({ kind: 'fitness', unit: 'reps', amount: 50, items: ['윗몸일으키기'], date: '2026-12-19' }).catch(() => {});
  assert.equal(seen.length, 2);
  assert.equal('p_unit' in seen[1], false);
});

test('fixing a record: kept + new photos go to update_workout, dropped photos are removed from storage', async () => {
  const c = fakeClient({
    members: [{ id: 'm1', nickname: '민준', grade: '고1', cls: '고등부', rank: '', role: 'member', status: 'approved', created_at: 't' }],
    posts: [{ id: 'p', member_id: 'm1', text: '고침', photos: ['m1/a.jpg'], entry_id: null, challenge_tag: null, created_at: '2026-12-20T03:00:00Z', work_date: '2026-12-20',
      workout: { kind: 'kick', amount: 50, unit: 'reps', intensity: 5 }, cheers: [{ member_id: 'm2' }], comments: [{ count: 2 }] }],
  }, { me: () => ({ ...ME, id: 'm1' }), update_workout: () => ({ id: 'p', removed_photos: ['m1/b.jpg'] }) });
  const api = await createSupa({ client: c });
  const p = await api.workouts.update('p', { kind: 'kick', amount: 50, memo: '고침', keepPhotos: ['m1/a.jpg'], photos: [new Blob(['x'])] });
  const call = c.calls.find(x => x.rpc === 'update_workout');
  assert.equal(call.args.p_post_id, 'p');
  assert.equal(call.args.p_photos.length, 2);
  assert.equal(call.args.p_photos[0], 'm1/a.jpg');
  assert.deepEqual(c.rec.removed, ['m1/b.jpg']);
  assert.deepEqual(p.photoPaths, ['m1/a.jpg']);
  assert.equal(p.cheers, 1);
  // 사진을 건드리지 않으면 p_photos 는 null(그대로)
  await api.workouts.update('p', { kind: 'kick', amount: 50 });
  assert.equal(c.calls.filter(x => x.rpc === 'update_workout')[1].args.p_photos, null);
});

test('PIN change: a server error in the result is thrown; an old server still uses change_pin', async () => {
  const api = await createSupa({ client: fakeClient({}, { me: () => ME, update_pin: () => ({ error: 'PIN을 여러 번 틀려서 잠겼어요' }) }) });
  await assert.rejects(api.auth.changePin('0000', '1234'), /잠겼어요/);
  const old = fakeClient({}, { me: () => ME, update_pin: () => { throw Object.assign(new Error('Could not find the function'), { code: 'PGRST202' }); }, change_pin: () => null });
  await (await createSupa({ client: old })).auth.changePin('1111', '1234');
  assert.ok(old.calls.some(x => x.rpc === 'change_pin'));
});

// ───────────────────────── Phase 3
const memRow = { id: 'm1', nickname: '관장님', grade: '사범', cls: '성인', rank: '', role: 'coach', status: 'approved', created_at: 't', avatar: null };
const noFn3 = () => { throw Object.assign(new Error('Could not find the function'), { code: 'PGRST202' }); };

test('member list is fetched once a minute, and again right after a member change', async () => {
  let t = 1_000_000;
  const c = fakeClient({ members: [memRow] }, { me: () => ME, admin_approve: () => null, update_profile: () => memRow });
  const api = await createSupa({ client: c, now: () => t });
  const n = () => c.calls.filter(q => q.table === 'members').length;
  await api.members.list(); await api.members.list({ status: 'approved' });
  assert.equal(n(), 1);
  t += 61_000; await api.members.list();
  assert.equal(n(), 2);
  await api.admin.approve('x', true); await api.members.list();
  assert.equal(n(), 3);
  await api.auth.updateProfile({ nickname: '관장님' }); await api.members.list();
  assert.equal(n(), 4);
});

test('rankings come from the server; an old server falls back to counting in the app', async () => {
  const c = fakeClient({}, { me: () => ME, leaderboard_between: () => [{ memberId: 'm1', points: 12, rank: 1 }] });
  const api = await createSupa({ client: c });
  assert.deepEqual(await api.entries.leaderboard({ from: '2026-12-01', to: '2026-12-31', cls: '성인' }), [{ memberId: 'm1', points: 12, rank: 1 }]);
  assert.deepEqual(c.calls.find(x => x.rpc === 'leaderboard_between').args, { p_from: '2026-12-01', p_to: '2026-12-31', p_cls: '성인' });
  const old = await createSupa({ client: fakeClient({ members: [memRow] }, { me: () => ME, leaderboard_between: noFn3, streak_seeds: () => ({}) }) });
  assert.deepEqual(await old.entries.leaderboard({ from: '2026-12-01', to: '2026-12-31' }), [{ memberId: 'm1', points: 0, rank: 1 }]);
});

test('queued photos are deleted from storage, then cleared; failures stay queued; old server is quiet', async () => {
  const c = fakeClient({}, { me: () => ME, photo_queue_take: () => ['m1/a.jpg', 'm1/b.jpg'], photo_queue_done: () => null, remove_post: () => ['m1/c.jpg'] });
  const api = await createSupa({ client: c });
  assert.equal(await api.photos.flush(), 2);
  assert.deepEqual(c.rec.removed, ['m1/a.jpg', 'm1/b.jpg']);
  assert.deepEqual(c.calls.find(x => x.rpc === 'photo_queue_done').args, { p_paths: ['m1/a.jpg', 'm1/b.jpg'] });
  await api.posts.remove('p1');
  assert.deepEqual(c.calls.filter(x => x.rpc === 'photo_queue_done').at(-1).args, { p_paths: ['m1/c.jpg'] });

  const bad = fakeClient({}, { me: () => ME, photo_queue_take: () => ['m1/a.jpg'], photo_queue_done: () => null });
  bad.storage.from = () => ({ remove: async () => ({ error: { message: 'network' } }) });
  assert.equal(await (await createSupa({ client: bad })).photos.flush(), 0);
  assert.ok(!bad.calls.some(x => x.rpc === 'photo_queue_done'));
  assert.equal(await (await createSupa({ client: fakeClient({}, { me: () => ME, photo_queue_take: noFn3 }) })).photos.flush(), 0);
});
