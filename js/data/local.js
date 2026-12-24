// localStorage 데모 백엔드. Supabase 백엔드(supa.js)와 같은 인터페이스.
import { DEFAULT_DOJANG } from '../core/dojang.js';
import { todayKST, startDateFor, canRecordOn, isLate, addDays, weekRange } from '../core/dates.js';
import { SCHEMA_VERSION } from '../version.js';
import { rememberFaces } from '../core/faces.js';
import { cleanGoals } from '../core/running.js';

async function dataUrl(blob) {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return `data:image/jpeg;base64,${btoa(bin)}`;
}
import { GRADES, divisionOf, beltsFor, NOTICE_KINDS, feedMatch, workoutKind, WORKOUT_MAX , REC_UNITS, normParts, partsTotal, challengeShare, workParts, sameExercise } from '../core/catalog.js';
import { isDayComplete, activeDatesByMember, streakOf, leaderboard } from '../core/scoring.js';
import { dailyAmount, MAX_ENTRY } from '../core/catalog.js';

const DB_KEY = 'horim:db';
const SESSION_KEY = 'horim:session';
const LOCK_FAILS = 5;
const LOCK_MS = 10 * 60e3;

const NOTIF_GROUP = { cheer: 'cheer', pcheer: 'cheer', comment: 'talk', guest: 'talk', invite: 'invite', partner: 'partner' };
const NOTIF_GROUPS = ['cheer', 'talk', 'invite', 'partner'];
const fresh = () => ({
  settings: { joinCode: '0000' },
  members: [], challenges: [], parts: [], entries: [],
  posts: [], photos: {}, cheers: [], comments: [], reports: [], notices: [], notifs: [],
  pcheers: [], guestbook: [],   // 프로필 응원(하루 한 번) · 한 줄 남기기
  notifPrefs: {},   // 회원 → 끈 알림 종류(cheer · talk · invite · partner)
  loginFails: {},   // 닉네임(소문자) → { failed, lockedUntil }. 없는 닉네임도 똑같이 센다.
});

// 프로필 러닝 거리(km). schema.sql run_distance 와 같은 규칙: 일반 기록 + 챌린지에 직접 적은 기록(함께 더해진 몫은 빼서 한 번만)
function runDistance(db, memberId, today) {
  const run = p => p.unit === 'km' && sameExercise('러닝', p);
  const rows = db.posts.filter(p => p.memberId === memberId && p.workout && p.workout.kind !== 'challenge')
    .flatMap(p => (workParts(p.workout) || []).filter(run).map(x => [p.workDate || todayKST(new Date(p.createdAt)), Number(x.amount)]));
  for (const e of db.entries) {
    if (e.memberId !== memberId || e.postId) continue;
    const part = db.parts.find(p => p.id === e.participationId), c = part && db.challenges.find(x => x.id === part.challengeId);
    if (c && run({ name: c.exercise, unit: c.unit })) rows.push([e.date, Number(e.amount)]);
  }
  const from = d => Math.round(rows.filter(([day]) => day >= d).reduce((t, [, v]) => t + v, 0) * 10) / 10;
  const days = {};
  for (const [d, v] of rows) days[d] = Math.round(((days[d] || 0) + v) * 10) / 10;
  return { week: from(weekRange(today).from), month: from(`${today.slice(0, 7)}-01`), total: from(''), days };
}

const runOf = (db, me, memberId, today) => ({ ...runDistance(db, memberId, today), ...(me.id === memberId ? { goals: { weekOn: false, week: null, monthOn: false, month: null, ...me.runGoals } } : {}) });

export function createLocal({ storage = globalThis.localStorage, now = () => new Date() } = {}) {
  const load = () => { try { return { ...fresh(), ...JSON.parse(storage.getItem(DB_KEY)) }; } catch { return fresh(); } };
  const save = db => storage.setItem(DB_KEY, JSON.stringify(db));
  const uid = () => globalThis.crypto.randomUUID();
  const iso = () => now().toISOString();
  const fail = msg => { throw new Error(msg); };
  const hash = async pin => {
    const buf = await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(`horim:${pin}`));
    return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
  };
  const pub = m => { if (!m) return m; const x = { id: m.id, nickname: m.nickname, grade: m.grade, cls: m.cls, rank: m.rank, role: m.role, status: m.status, createdAt: m.createdAt, avatarUrl: m.avatar || null }; rememberFaces([x]); return x; };
  const sessionId = () => storage.getItem(SESSION_KEY);
  const meIn = db => db.members.find(m => m.id === sessionId()) || null;
  const needMe = db => meIn(db) || fail('다시 로그인해 주세요');
  const needApproved = db => { const me = needMe(db); if (me.status !== 'approved') fail('사범님 승인 후 이용할 수 있어요'); return me; };
  const needCoach = db => { const me = needApproved(db); if (me.role !== 'coach') fail('사범님만 할 수 있어요'); return me; };
  const notify = (db, memberId, kind, refId, fromId) => {
    if (memberId === fromId) return;
    if ((db.notifPrefs?.[memberId] || []).includes(NOTIF_GROUP[kind] || kind)) return;   // 끈 종류는 만들지 않는다
    db.notifs.push({ id: uid(), memberId, kind, refId, fromId, read: false, createdAt: iso() });
  };
  const checkPin = pin => { if (!/^\d{4}$/.test(String(pin))) fail('PIN은 숫자 4자리예요'); };
  const checkNick = (db, nickname, selfId) => {
    const n = String(nickname || '').trim();
    if (n.length < 2 || n.length > 10) fail('닉네임은 2~10자로 정해 주세요');
    if (db.members.some(m => m.id !== selfId && m.nickname.toLowerCase() === n.toLowerCase())) fail('이미 쓰고 있는 닉네임이에요');
    return n;
  };
  const blobToDataUrl = async blob => {
    const b = new Uint8Array(await blob.arrayBuffer());
    let s = '';
    for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
    return `data:${blob.type || 'image/jpeg'};base64,${globalThis.btoa(s)}`;
  };
  const postView = (db, p, me) => {
    const author = db.members.find(m => m.id === p.memberId);
    return {
      id: p.id, text: p.text, challengeTag: p.challengeTag || null, createdAt: p.createdAt,
      workout: p.workout || null, workDate: p.workDate || null, late: !!p.workDate && p.workDate < todayKST(new Date(p.createdAt)),
      photos: p.photos.map(path => db.photos[path]).filter(Boolean),
      photoPaths: p.photos.filter(path => db.photos[path]),   // 고칠 때 남길 사진을 고르는 데 쓴다(photos 와 같은 순서)
      entryId: p.entryId || null,
      author: pub(author),
      cheers: db.cheers.filter(c => c.postId === p.id).length,
      cheered: !!me && db.cheers.some(c => c.postId === p.id && c.memberId === me.id),
      comments: db.comments.filter(c => c.postId === p.id).length,
      mine: !!me && p.memberId === me.id,
    };
  };
  const guestView = (db, g, me) => ({
    id: g.id, ownerId: g.ownerId, text: g.text, photo: g.photo ? db.photos[g.photo] || null : null, createdAt: g.createdAt,
    author: pub(db.members.find(m => m.id === g.memberId)),
    canRemove: g.memberId === me.id || g.ownerId === me.id || me.role === 'coach',
  });
  const removeMemberData = (db, memberId) => {
    const myPosts = db.posts.filter(p => p.memberId === memberId);
    for (const p of myPosts) p.photos.forEach(path => delete db.photos[path]);
    const postIds = new Set(myPosts.map(p => p.id));
    const partIds = new Set(db.parts.filter(p => p.memberId === memberId).map(p => p.id));
    db.posts = db.posts.filter(p => p.memberId !== memberId);
    db.cheers = db.cheers.filter(c => c.memberId !== memberId && !postIds.has(c.postId));
    db.comments = db.comments.filter(c => c.memberId !== memberId && !postIds.has(c.postId));
    db.reports = db.reports.filter(r => r.memberId !== memberId && !postIds.has(r.postId));
    db.entries = db.entries.filter(e => !partIds.has(e.participationId));
    db.parts = db.parts.filter(p => p.memberId !== memberId);
    db.notifs = db.notifs.filter(n => n.memberId !== memberId && n.fromId !== memberId);
    db.feedback = (db.feedback || []).filter(f => f.memberId !== memberId);
    db.pcheers = (db.pcheers || []).filter(c => c.memberId !== memberId && c.fromId !== memberId);
    for (const g of (db.guestbook || []).filter(x => x.memberId === memberId || x.ownerId === memberId)) if (g.photo) delete db.photos[g.photo];
    db.guestbook = (db.guestbook || []).filter(x => x.memberId !== memberId && x.ownerId !== memberId);
    if (db.notifPrefs) delete db.notifPrefs[memberId];
    db.members = db.members.filter(m => m.id !== memberId);
  };
  const dayDone = (db, part, ch, date) => {
    const sum = db.entries.filter(e => e.participationId === part.id && e.date === date).reduce((s, e) => s + Number(e.amount), 0);
    return ch.mode === 'daily' && isDayComplete(ch, sum);
  };

  // 함께 하는 친구들에게 알림(10명 이하 챌린지만 · 친구마다 하루 한 번)
  const tellPartners = (db, ch, me) => {
    const crew = db.parts.filter(p => p.challengeId === ch.id && p.status !== 'declined');
    if (crew.length > 10) return;
    const today = todayKST(now());
    for (const q of crew) {
      if (q.status !== 'active' || q.memberId === me.id) continue;
      const told = db.notifs.some(n => n.memberId === q.memberId && n.kind === 'partner' && n.refId === ch.id && n.fromId === me.id && todayKST(new Date(n.createdAt)) === today);
      if (!told) notify(db, q.memberId, 'partner', ch.id, me.id);
    }
  };
  // 일반 운동 기록을 그날 진행 중인 내 챌린지에도 넣는다(같은 종목 · 맞는 세는 방식). 피드 글은 따로 만들지 않는다.
  // 누적형은 그 몫만큼, 매일형은 그날 일반 기록을 합쳐 하루 목표를 채웠을 때 완료로.
  const addToChallenges = (db, me, post, tell = true) => {
    const parts = workParts(post.workout);
    if (!parts.length) return [];
    const d = post.workDate, out = [];
    for (const part of db.parts.filter(p => p.memberId === me.id && p.status === 'active' && p.startDate && p.startDate <= d)) {
      const ch = db.challenges.find(c => c.id === part.challengeId);
      if (!ch || d > addDays(part.startDate, ch.days - 1) || !(challengeShare(ch, parts) > 0)) continue;
      let n;
      if (ch.mode === 'daily') {
        if (dayDone(db, part, ch, d)) continue;
        const upTo = db.posts.indexOf(post);   // 이 기록까지(앞선 기록 + 이 기록)
        const todays = db.posts.filter((p, i) => p.memberId === me.id && p.workDate === d && p.workout && (upTo < 0 || i <= upTo)).reduce((t, p) => t + challengeShare(ch, workParts(p.workout)), 0);
        if (todays < dailyAmount(ch)) continue;
        n = dailyAmount(ch);
      } else n = Math.min(challengeShare(ch, parts), MAX_ENTRY[ch.unit] ?? 1);
      db.entries.push({ id: uid(), participationId: part.id, memberId: me.id, date: d, amount: n, memo: post.text.slice(0, 80), late: d < todayKST(new Date(post.createdAt)), createdAt: post.createdAt, postId: post.id });   // 다시 세도 기록한 때는 원래 기록 그대로
      if (tell) tellPartners(db, ch, me);
      out.push({ title: String(ch.title || ch.exercise || '').slice(0, 60), amount: n, unit: ch.unit, daily: ch.mode === 'daily' });
    }
    return out;
  };
  // 그날 그 사람의 일반 기록들이 챌린지에 넣은 몫을 처음부터 다시 센다(기록을 고치거나 지운 뒤). 두 번 더해지지 않는다.
  const recountDay = (db, member, d) => {
    if (!member || !d) return;
    const posts = db.posts.filter(p => p.memberId === member.id && p.workDate === d && p.workout);
    const ids = new Set(posts.map(p => p.id));
    db.entries = db.entries.filter(e => !e.postId || !ids.has(e.postId));
    for (const p of posts) {
      delete p.workout.counted;
      if (!workParts(p.workout).length) continue;
      const cnt = addToChallenges(db, member, p, false);
      if (cnt.length) p.workout.counted = cnt;
    }
  };
  // 운동 기록 내용 검사 → workout (기록하기 · 고치기 공용)
  const buildWorkout = ({ kind, unit = null, amount, intensity = 5, items = [], parts = null }) => {
    const k = workoutKind(kind);
    if (!k) fail('운동 종류를 골라 주세요');
    const ps = normParts(parts);   // 종목별 기록(고른 순서대로, 최대 5개)
    let u = REC_UNITS[k.key].includes(unit) ? unit : k.unit;   // 세부 종목에 맞춘 세는 방식(없거나 안 맞으면 종류 기본)
    let n = u === 'km' ? Math.round(Number(amount) * 10) / 10 : Math.round(Number(amount));
    if (ps.length) ({ unit: u, amount: n } = partsTotal(ps));
    if (!(n > 0)) fail('숫자를 적어 주세요');
    if (!ps.length && n > WORKOUT_MAX[u]) fail(`한 번에 기록할 수 있는 숫자를 넘었어요 (최대 ${WORKOUT_MAX[u]})`);
    const lv = Number.isInteger(Number(intensity)) && intensity >= 1 && intensity <= 10 ? Number(intensity) : 5;
    const w = { kind: k.key, amount: n, unit: u, intensity: lv };
    const its = ps.length ? ps.map(x => x.name) : [...new Set((items || []).map(x => String(x).trim().slice(0, 30)).filter(Boolean))].slice(0, 8);
    if (ps.length) w.parts = ps;
    if (its.length) w.items = its;
    return w;
  };
  const storePhotos = async (db, me, photos) => {
    const paths = [];
    for (const b of photos) {
      const path = `${me.id}/${uid()}.jpg`;
      db.photos[path] = await blobToDataUrl(b);
      paths.push(path);
    }
    return paths;
  };
  const pinFails = (db, me) => (db.loginFails[me.nickname.toLowerCase()] ||= { failed: 0, lockedUntil: 0 });

  const api = {
    mode: 'demo',
    serverVersion: async () => SCHEMA_VERSION,   // 데모는 서버가 없어서 늘 최신
    dojang: { info: async (slug = DEFAULT_DOJANG) => (slug === DEFAULT_DOJANG ? { slug, name: '호림태권도' } : null) },   // 데모는 1호점 하나뿐
    auth: {
      async checkCode(code) { const db = load(); return String(code).trim() === db.settings.joinCode ? { coach: !db.members.length, name: '호림태권도' } : null; },
      async checkNickname({ joinCode, nickname }) {
        const db = load();
        if (String(joinCode).trim() !== db.settings.joinCode) fail('가입 코드가 맞지 않아요. 처음부터 다시 해 주세요');
        const n = String(nickname || '').trim();
        if (n.length < 2 || n.length > 10) fail('닉네임은 2~10자로 정해 주세요');
        if (db.members.some(m => m.nickname.toLowerCase() === n.toLowerCase())) fail(`이미 '${n}' 닉네임을 쓰는 회원이 있어요. ${n}07, ${n}_입시처럼 숫자나 글자를 붙여 주세요`);
        return { ok: true };
      },
      async register({ joinCode, nickname, pin, grade, cls, rank }) {
        const db = load();
        if (String(joinCode).trim() !== db.settings.joinCode) fail('가입 코드가 맞지 않아요');
        if (!GRADES.includes(grade)) fail('현재는 중학교 3학년부터 참여할 수 있어요');
        if (grade === '사범' && db.members.length) fail('사범님도 먼저 성인으로 가입해 주세요. 다른 사범님이 "사범 지정"을 해 드려요');
        if (!beltsFor(grade).includes(String(rank || '').trim())) fail('띠를 골라 주세요 (흰띠부터 단까지)');
        checkPin(pin);
        const n = checkNick(db, nickname);
        const first = db.members.length === 0;
        const m = {
          id: uid(), nickname: n, grade, cls: divisionOf(grade), rank: String(rank).trim(),
          role: first ? 'coach' : 'member',
          status: first ? 'approved' : 'pending',
          pinHash: await hash(pin), failed: 0, lockedUntil: 0, createdAt: iso(),
        };
        db.members.push(m);
        save(db);
        storage.setItem(SESSION_KEY, m.id);
        return pub(m);
      },
      async login({ nickname, pin }) {
        const db = load();
        const k = String(nickname || '').trim().toLowerCase();
        const m = db.members.find(x => x.nickname.toLowerCase() === k);
        const t = now().getTime();
        const f = (db.loginFails[k] ||= { failed: 0, lockedUntil: 0 });
        if (f.lockedUntil > t) fail('PIN을 여러 번 틀려서 잠겼어요. 10분쯤 뒤에 다시 해 주세요');
        if (!m || m.pinHash !== await hash(pin)) {
          f.failed += 1;
          if (f.failed >= LOCK_FAILS) { f.lockedUntil = t + LOCK_MS; f.failed = 0; save(db); fail('PIN을 여러 번 틀려서 잠겼어요. 10분쯤 뒤에 다시 해 주세요'); }
          save(db);
          fail('닉네임 또는 PIN이 맞지 않아요');
        }
        delete db.loginFails[k];
        save(db);
        storage.setItem(SESSION_KEY, m.id);
        return pub(m);
      },
      async logout() { storage.removeItem(SESSION_KEY); },
      async me() { return pub(meIn(load())); },
      // 프로필 사진(데모: 이 기기에 작은 JPEG 로 저장). null 이면 글자로 되돌림
      async setAvatar(blob) {
        const db = load();
        const me = needApproved(db);
        me.avatar = blob ? await dataUrl(blob) : null;
        save(db);
        return pub(me);
      },
      async updateProfile({ nickname, grade, cls, rank }) {
        const db = load();
        const me = needMe(db);
        if (nickname != null) me.nickname = checkNick(db, nickname, me.id);
        if (grade != null) { if (!GRADES.includes(grade)) fail('학년을 골라 주세요'); if (grade === '사범' && me.role !== 'coach' && me.grade !== '사범') fail('사범 학년은 사범님만 고를 수 있어요'); }
        const g = grade ?? me.grade;
        const r = rank != null ? String(rank).trim() : me.rank;
        if ((rank != null || (grade != null && r)) && !beltsFor(g).includes(r)) fail('띠를 다시 골라 주세요');
        Object.assign(me, { grade: g, cls: divisionOf(g), rank: r });
        save(db);
        return pub(me);
      },
      async changePin(oldPin, newPin) {
        const db = load();
        const me = needMe(db);
        const f = pinFails(db, me), t = now().getTime();   // 로그인처럼 틀린 횟수를 세서 잠근다
        if (f.lockedUntil > t) fail('PIN을 여러 번 틀려서 잠겼어요. 10분쯤 뒤에 다시 해 주세요');
        if (me.pinHash !== await hash(oldPin)) {
          f.failed += 1;
          if (f.failed >= LOCK_FAILS) { f.lockedUntil = t + LOCK_MS; f.failed = 0; save(db); fail('PIN을 여러 번 틀려서 잠겼어요. 10분쯤 뒤에 다시 해 주세요'); }
          save(db);
          fail('지금 PIN이 맞지 않아요');
        }
        checkPin(newPin);
        me.pinHash = await hash(newPin);
        delete db.loginFails[me.nickname.toLowerCase()];
        save(db);
      },
      async withdraw() {
        const db = load();
        const me = needMe(db);
        if (me.role === 'coach' && !db.members.some(m => m.role === 'coach' && m.status === 'approved' && m.id !== me.id)) fail('마지막 사범님은 탈퇴할 수 없어요. 다른 분을 먼저 사범으로 지정해 주세요');
        removeMemberData(db, me.id);
        save(db);
        storage.removeItem(SESSION_KEY);
      },
    },

    members: {
      async list({ status } = {}) {
        const db = load();
        const me = needMe(db);
        if (me.status !== 'approved') return [pub(me)];   // 승인 전에는 다른 회원이 안 보임(서버와 같음)
        return db.members.filter(m => !status || m.status === status).map(pub);
      },
    },

    challenges: {
      async create(ch, { inviteIds = [], startOption = 'today', joinSelf = true } = {}) {
        const db = load();
        const me = needApproved(db);
        if (!/^\d{1,3}$/.test(String(ch.days)) || ch.days < 1 || ch.days > 100) fail('기간은 1~100일로 정해 주세요');
        const c = { ...ch, days: Number(ch.days), id: uid(), createdBy: me.id, createdAt: iso() };
        if (c.mode === 'total') c.endDate = addDays(startDateFor(startOption, now()), c.days - 1);
        db.challenges.push(c);
        if (joinSelf) db.parts.push({ id: uid(), challengeId: c.id, memberId: me.id, status: 'active', startDate: startDateFor(startOption, now()), invitedBy: null });
        for (const mid of new Set(inviteIds)) {
          if (mid === me.id || !db.members.some(m => m.id === mid && m.status === 'approved')) continue;
          const p = { id: uid(), challengeId: c.id, memberId: mid, status: 'invited', startDate: null, invitedBy: me.id };
          db.parts.push(p);
          notify(db, mid, 'invite', p.id, me.id);
        }
        save(db);
        return c;
      },
      async myParticipations() {
        const db = load();
        const me = needMe(db);
        return db.parts.filter(p => p.memberId === me.id).map(part => {
          const ch = db.challenges.find(c => c.id === part.challengeId);
          if (!ch) return { ch: null };
          const inviter = pub(db.members.find(m => m.id === part.invitedBy));
          const entries = db.entries.filter(e => e.participationId === part.id);
          const others = db.parts.filter(p => p.challengeId === ch.id && p.memberId !== me.id && p.status !== 'declined')
            .map(p => pub(db.members.find(m => m.id === p.memberId))).filter(Boolean);
          // 누적형: 함께 하는(수락한) 사람들의 기록을 합쳐서 목표를 채운다
          const team = new Set(db.parts.filter(p => p.challengeId === ch.id && p.memberId !== me.id && p.status === 'active').map(p => p.id));
          const teamEntries = ch.mode === 'total' ? [...entries, ...db.entries.filter(e => team.has(e.participationId))] : null;
          return { part, ch, inviter, entries, others, teamEntries };
        }).filter(x => x.ch);
      },
      async respond(partId, accept, startOption = 'today') {
        const db = load();
        const me = needApproved(db);
        const p = db.parts.find(x => x.id === partId && x.memberId === me.id);
        if (!p || p.status !== 'invited') fail('이미 처리한 챌린지예요');
        p.status = accept ? 'active' : 'declined';
        p.startDate = accept ? startDateFor(startOption, now()) : null;
        save(db);
        return p;
      },
      async leave(partId) {
        const db = load();
        const me = needMe(db);
        const p = db.parts.find(x => x.id === partId && x.memberId === me.id);
        if (!p) fail('챌린지를 찾을 수 없어요');
        db.entries = db.entries.filter(e => e.participationId !== p.id);
        db.parts = db.parts.filter(x => x.id !== p.id);
        save(db);
      },
    },

    entries: {
      async add({ partId, date, amount, memo = '' }) {
        const db = load();
        const me = needApproved(db);
        const part = db.parts.find(p => p.id === partId && p.memberId === me.id);
        if (!part || part.status !== 'active') fail('진행 중인 챌린지가 아니에요');
        const ch = db.challenges.find(c => c.id === part.challengeId);
        if (!canRecordOn(date, now())) fail('최근 7일까지만 기록할 수 있어요');
        if (date < part.startDate) fail('아직 시작 전인 챌린지예요');
        if (date > addDays(part.startDate, ch.days - 1)) fail('챌린지 기간이 끝난 날이에요');
        if (dayDone(db, part, ch, date)) fail('이미 완료한 날이에요');
        let n = Number(amount);
        if (ch.mode === 'daily') n = dailyAmount(ch);
        else {
          if (!(n > 0)) fail('숫자를 적어 주세요');
          const cap = MAX_ENTRY[ch.unit] ?? 1;
          if (n > cap) fail(`한 번에 기록할 수 있는 숫자를 넘었어요 (최대 ${cap})`);
        }
        const e = { id: uid(), participationId: part.id, memberId: me.id, date, amount: n, memo: String(memo).slice(0, 80), late: isLate(date, now()), createdAt: iso() };
        db.entries.push(e);
        tellPartners(db, ch, me);
        const unitOf = ch.mode === 'daily' ? null : ch.unit;
        db.posts.push({ id: uid(), memberId: me.id, text: e.memo, photos: [], challengeTag: null, hidden: false, createdAt: e.createdAt, workDate: date, entryId: e.id,
          workout: { kind: 'challenge', label: String(ch.title || ch.exercise || '').slice(0, 60), amount: n, unit: unitOf || ch.unit, daily: ch.mode === 'daily' } });
        save(db);
        return e;
      },
      async remove(entryId) {
        const db = load();
        const me = needMe(db);
        const e = db.entries.find(x => x.id === entryId);
        if (!e || e.memberId !== me.id) fail('본인 기록만 지울 수 있어요');
        if (e.createdAt.slice(0, 10) && todayKST(new Date(e.createdAt)) !== todayKST(now())) fail('기록한 당일에만 취소할 수 있어요');
        db.entries = db.entries.filter(x => x.id !== entryId);
        const gone = new Set(db.posts.filter(p => p.entryId === entryId).map(p => p.id));
        db.posts = db.posts.filter(p => !gone.has(p.id));
        db.cheers = db.cheers.filter(c => !gone.has(c.postId));
        db.comments = db.comments.filter(c => !gone.has(c.postId));
        save(db);
      },
      // 챌린지 기록 고치기(최근 7일 안의 내 기록): 숫자·메모. 커뮤니티 글도 같이 맞춘다. 매일형은 메모만.
      async update(entryId, { amount, memo = '' }) {
        const db = load();
        const me = needApproved(db);
        const e = db.entries.find(x => x.id === entryId);
        if (!e || e.memberId !== me.id) fail('본인 기록만 고칠 수 있어요');
        if (e.postId) fail('운동 기록에서 함께 더해진 몫이에요. 그 운동 기록을 고쳐 주세요');
        if (!canRecordOn(e.date, now())) fail('최근 7일 안의 기록만 고칠 수 있어요');
        const part = db.parts.find(p => p.id === e.participationId);
        const ch = db.challenges.find(c => c.id === part?.challengeId);
        let n = e.amount;
        if (ch?.mode !== 'daily') {
          n = Number(amount);
          if (!(n > 0)) fail('숫자를 적어 주세요');
          const cap = MAX_ENTRY[ch?.unit] ?? 1;
          if (n > cap) fail(`한 번에 기록할 수 있는 숫자를 넘었어요 (최대 ${cap})`);
        }
        e.amount = n;
        e.memo = String(memo || '').trim().slice(0, 80);
        for (const p of db.posts.filter(x => x.entryId === e.id)) { p.text = e.memo; p.workout = { ...p.workout, amount: n }; }
        save(db);
        return e;
      },
      async range({ from, to, lookback = 100, member = null }) {
        const db = load();
        needMe(db);
        // 챌린지는 최대 100일이라 from 100일 전부터면 점수가 정확하다. 그 전의 연속 기록은 seeds 로 이어 센다.
        const lo = addDays(from, -lookback);
        const members = db.members.filter(m => m.status === 'approved').map(pub);
        const ids = new Set(members.map(m => m.id));
        const allParts = db.parts.filter(p => ids.has(p.memberId) && p.status === 'active');
        const chIds = new Set(allParts.map(p => p.challengeId));
        const challenges = db.challenges.filter(c => chIds.has(c.id));
        const byId = new Map(challenges.map(c => [c.id, c]));
        const parts = allParts.filter(p => p.startDate && addDays(p.startDate, (byId.get(p.challengeId)?.days || 1) - 1) >= lo);
        const partIds = new Set(parts.map(p => p.id));
        const entries = db.entries.filter(e => partIds.has(e.participationId) && e.date >= lo && e.date <= to && (!member || parts.find(p => p.id === e.participationId)?.memberId === member));
        const seedDate = addDays(lo, -1);
        const old = db.entries.filter(e => e.date < lo);
        const byMember = {};
        for (const [mid, dates] of activeDatesByMember(challenges, allParts, old)) {
          const n = streakOf(dates, seedDate).byDate.get(seedDate) || 0;
          if (n) byMember[mid] = n;
        }
        return { members, parts, entries, challenges: challenges.filter(c => parts.some(p => p.challengeId === c.id)), seeds: { date: seedDate, byMember } };
      },
      // 서버의 leaderboard_between 과 같은 결과(데모는 기기에 기록이 다 있어 그대로 센다)
      async leaderboard({ from, to, cls = null }) {
        const r = await this.range({ from, to });
        return leaderboard(r.members, r.challenges, r.parts, r.entries, { from, to, cls: cls || undefined, seeds: r.seeds }).map(x => ({ memberId: x.memberId, points: x.points, rank: x.rank }));
      },
    },

    photos: { async flush() { return 0; } },   // 데모는 사진을 기기에 바로 지워서 남는 게 없다

    workouts: {
      async log({ kind, unit = null, amount, intensity = 5, memo = '', photos = [], date = null, items = [], parts = null }) {
        const db = load();
        const me = needApproved(db);
        const w = buildWorkout({ kind, unit, amount, intensity, items, parts });
        const d = date || todayKST(now());
        if (!canRecordOn(d, now())) fail('최근 7일까지만 기록할 수 있어요');
        if (photos.length > 4) fail('사진은 4장까지 올릴 수 있어요');
        const paths = await storePhotos(db, me, photos);
        const p = { id: uid(), memberId: me.id, text: String(memo).trim().slice(0, 200), photos: paths, challengeTag: null, hidden: false, createdAt: iso(), workDate: d, workout: w };
        db.posts.push(p);
        const counted = addToChallenges(db, me, p);
        if (counted.length) p.workout.counted = counted;
        save(db);
        return postView(db, p, me);
      },
      // 운동 기록 고치기: 같은 글(응원·댓글 그대로)에서 숫자·종목·날짜·사진·메모를 바꾸고 챌린지 몫을 다시 센다.
      // keepPhotos: 남길 사진 경로(null 이면 그대로) · photos: 새로 더할 사진
      async update(postId, { kind, unit = null, amount, intensity = 5, memo = '', keepPhotos = null, photos = [], date = null, items = [], parts = null }) {
        const db = load();
        const me = needApproved(db);
        const p = db.posts.find(x => x.id === postId && !x.hidden);
        if (!p) fail('글을 찾을 수 없어요');
        if (p.memberId !== me.id) fail('본인 기록만 고칠 수 있어요');
        if (!p.workout) fail('운동 기록이 아니에요');
        if (p.workout.kind === 'challenge') fail('챌린지 기록은 챌린지 기록 고치기로 바꿔 주세요');
        const od = p.workDate || todayKST(new Date(p.createdAt));
        if (!canRecordOn(od, now())) fail('최근 7일 안의 기록만 고칠 수 있어요');
        const d = date || od;
        const w = buildWorkout({ kind, unit, amount, intensity, items, parts });
        if (!canRecordOn(d, now())) fail('최근 7일까지만 기록할 수 있어요');
        const keep = keepPhotos == null ? p.photos : p.photos.filter(x => keepPhotos.includes(x));
        if (keep.length + photos.length > 4) fail('사진은 4장까지 올릴 수 있어요');
        const added = await storePhotos(db, me, photos);
        p.photos.filter(x => !keep.includes(x)).forEach(x => delete db.photos[x]);
        Object.assign(p, { text: String(memo || '').trim().slice(0, 200), photos: [...keep, ...added], workout: w, workDate: d });
        recountDay(db, me, od);
        if (d !== od) recountDay(db, me, d);
        save(db);
        return postView(db, p, me);
      },
      async today() {
        const db = load();
        needApproved(db);
        const t = todayKST(now());
        const students = db.members.filter(m => m.status === 'approved' && m.role !== 'coach');
        const ids = new Set(db.posts.filter(p => !p.hidden && p.workout && p.workDate === t).map(p => p.memberId));
        const people = students.filter(m => ids.has(m.id)).map(pub);
        return { count: people.length, total: students.length, names: people.map(m => m.nickname), people };
      },
    },

    feedback: {
      async send(text) {
        const db = load();
        const me = needApproved(db);
        const t = String(text || '').trim();
        if (!t) fail('내용을 적어 주세요');
        (db.feedback ||= []).push({ id: uid(), memberId: me.id, text: t.slice(0, 1000), createdAt: iso() });
        save(db);
      },
      async list() {
        const db = load();
        needCoach(db);
        return (db.feedback || []).slice().reverse().map(f => ({ ...f, author: pub(db.members.find(m => m.id === f.memberId)) || null }));
      },
      async remove(id) {
        const db = load();
        needCoach(db);
        db.feedback = (db.feedback || []).filter(f => f.id !== id);
        save(db);
      },
    },

    posts: {
      async create({ text = '', photos = [], challengeTag = null }) {
        const db = load();
        const me = needApproved(db);
        const t = String(text).trim();
        if (!t && !photos.length) fail('글이나 사진을 넣어 주세요');
        if (photos.length > 4) fail('사진은 4장까지 올릴 수 있어요');
        const paths = [];
        for (const b of photos) {
          const path = `${me.id}/${uid()}.jpg`;
          db.photos[path] = await blobToDataUrl(b);
          paths.push(path);
        }
        const tag = challengeTag && typeof challengeTag === 'object'
          ? { title: String(challengeTag.title || '').slice(0, 60), day: /^\d{1,3}$/.test(String(challengeTag.day)) ? Number(challengeTag.day) : null } : null;
        const p = { id: uid(), memberId: me.id, text: t.slice(0, 1000), photos: paths, challengeTag: tag, createdAt: iso(), hidden: false };
        db.posts.push(p);
        save(db);
        return postView(db, p, me);
      },
      async feed({ filter = 'all', before = null, limit = 20 } = {}) {
        const db = load();
        const me = needApproved(db);
        const byId = new Map(db.members.map(m => [m.id, m]));
        return db.posts
          .filter(p => !p.hidden && p.workout && byId.has(p.memberId))
          .filter(p => feedMatch(filter, byId.get(p.memberId)))
          .filter(p => !before || p.createdAt < before)
          .sort((a, b) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : db.posts.indexOf(b) - db.posts.indexOf(a)))
          .slice(0, limit)
          .map(p => postView(db, p, me));
      },
      async photoFeed({ before = null, limit = 30 } = {}) {
        const db = load();
        const me = needApproved(db);
        const ok = new Set(db.members.map(m => m.id));
        return db.posts
          .filter(p => !p.hidden && p.workout && p.photos.length && ok.has(p.memberId))
          .filter(p => !before || p.createdAt < before)
          .sort((a, b) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : db.posts.indexOf(b) - db.posts.indexOf(a)))
          .slice(0, limit)
          .map(p => postView(db, p, me));
      },
      async byMember(memberId, { limit = 12 } = {}) {
        const db = load();
        const me = needApproved(db);
        return db.posts
          .filter(p => !p.hidden && p.workout && p.memberId === memberId)
          .sort((a, b) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : db.posts.indexOf(b) - db.posts.indexOf(a)))
          .slice(0, limit)
          .map(p => postView(db, p, me));
      },
      async get(postId) {
        const db = load();
        const me = needApproved(db);
        const p = db.posts.find(x => x.id === postId && !x.hidden);
        if (!p) fail('글을 찾을 수 없어요');
        return postView(db, p, me);
      },
      async update(postId, { text }) {
        const db = load();
        const me = needApproved(db);
        const p = db.posts.find(x => x.id === postId);
        if (!p || p.memberId !== me.id) fail('본인 글만 고칠 수 있어요');
        p.text = String(text).trim().slice(0, 1000);
        save(db);
        return postView(db, p, me);
      },
      async cheer(postId, on) {
        const db = load();
        const me = needApproved(db);
        const p = db.posts.find(x => x.id === postId && !x.hidden);
        if (!p) fail('글을 찾을 수 없어요');
        const has = db.cheers.some(c => c.postId === postId && c.memberId === me.id);
        const told = db.notifs.some(n => n.kind === 'cheer' && n.refId === postId && n.fromId === me.id);
        if (on && !has) { db.cheers.push({ postId, memberId: me.id, createdAt: iso() }); if (!told) notify(db, p.memberId, 'cheer', postId, me.id); }
        if (!on && has) db.cheers = db.cheers.filter(c => !(c.postId === postId && c.memberId === me.id));
        save(db);
      },
      async comments(postId) {
        const db = load();
        needApproved(db);
        return db.comments.filter(c => c.postId === postId)
          .map(c => ({ ...c, author: pub(db.members.find(m => m.id === c.memberId)) }))
          .filter(c => c.author);
      },
      async comment(postId, text) {
        const db = load();
        const me = needApproved(db);
        const p = db.posts.find(x => x.id === postId && !x.hidden);
        if (!p) fail('글을 찾을 수 없어요');
        const t = String(text).trim();
        if (!t) fail('댓글을 적어 주세요');
        const c = { id: uid(), postId, memberId: me.id, text: t.slice(0, 300), createdAt: iso() };
        db.comments.push(c);
        notify(db, p.memberId, 'comment', postId, me.id);
        save(db);
        return { ...c, author: pub(me) };
      },
      async removeComment(commentId) {
        const db = load();
        const me = needApproved(db);
        const c = db.comments.find(x => x.id === commentId);
        if (!c || (c.memberId !== me.id && me.role !== 'coach')) fail('본인 댓글만 지울 수 있어요');
        db.comments = db.comments.filter(x => x.id !== commentId);
        save(db);
      },
      async remove(postId) {
        const db = load();
        const me = needApproved(db);
        const p = db.posts.find(x => x.id === postId);
        if (!p) fail('글을 찾을 수 없어요');
        if (p.memberId !== me.id && me.role !== 'coach') fail('본인 글만 지울 수 있어요');
        p.photos.forEach(path => delete db.photos[path]);
        db.posts = db.posts.filter(x => x.id !== postId);
        db.entries = db.entries.filter(e => e.postId !== postId);   // 일반 기록에서 챌린지에 넣은 몫도 같이 뺀다
        if (workParts(p.workout).length) recountDay(db, db.members.find(m => m.id === p.memberId), p.workDate);   // 그날 합쳐 채운 매일 목표도 다시 센다
        db.cheers = db.cheers.filter(c => c.postId !== postId);
        db.comments = db.comments.filter(c => c.postId !== postId);
        save(db);
      },
      async report(postId, reason = '') {
        const db = load();
        const me = needApproved(db);
        if (!db.reports.some(r => r.postId === postId && r.memberId === me.id)) db.reports.push({ id: uid(), postId, memberId: me.id, reason, createdAt: iso() });
        save(db);
      },
      photoUrl: async url => url,
    },

    notices: {
      async list() {
        const db = load();
        needMe(db);
        return [...db.notices]
          .map(n => ({ title: '', category: '공지', pinned: false, ...n, author: pub(db.members.find(m => m.id === n.memberId)) }))
          .sort((a, b) => (a.pinned !== b.pinned ? (a.pinned ? -1 : 1) : a.createdAt < b.createdAt ? 1 : -1));
      },
      async create(input) {
        const db = load();
        const me = needCoach(db);
        const { text = '', title = '', category = '공지', pinned = false } = typeof input === 'string' ? { text: input } : input || {};
        if (!NOTICE_KINDS.includes(category)) fail('공지 종류를 골라 주세요');
        const n = { id: uid(), text: String(text).trim().slice(0, 1000), title: String(title).trim().slice(0, 40), category, pinned: !!pinned, memberId: me.id, createdAt: iso() };
        if (!n.text) fail('공지 내용을 적어 주세요');
        db.notices.push(n);
        save(db);
        return n;
      },
      async pin(id, pinned) {
        const db = load();
        needCoach(db);
        const n = db.notices.find(x => x.id === id);
        if (n) n.pinned = !!pinned;
        save(db);
      },
      async remove(id) {
        const db = load();
        needCoach(db);
        db.notices = db.notices.filter(n => n.id !== id);
        save(db);
      },
    },

    // 다른 사람 프로필: 응원하기(한 사람에게 하루 한 번) · 한 줄 남기기(100자 + 사진 한 장)
    profiles: {
      async run(memberId) { const db = load(); return runOf(db, needApproved(db), memberId, todayKST(now())); },
      async setRunGoals(g) { const db = load(); const me = needApproved(db); me.runGoals = cleanGoals(g); save(db); return me.runGoals; },
      async get(memberId) {
        const db = load();
        const me = needApproved(db);
        const m = db.members.find(x => x.id === memberId);
        if (!m) fail('회원을 찾을 수 없어요');
        const today = todayKST(now());
        const cs = (db.pcheers || []).filter(c => c.memberId === memberId);
        const guest = (db.guestbook || []).map((g, i) => ({ g, i })).filter(({ g }) => g.ownerId === memberId)
          .sort((a, b) => (a.g.createdAt < b.g.createdAt ? 1 : a.g.createdAt > b.g.createdAt ? -1 : b.i - a.i)).slice(0, 50)
          .map(({ g }) => guestView(db, g, me)).filter(x => x.author);
        return { member: pub(m), cheers: { total: cs.length, mine: cs.some(c => c.fromId === me.id && c.day === today) }, guest, run: runOf(db, me, memberId, today) };
      },
      async cheer(memberId) {
        const db = load();
        const me = needApproved(db);
        if (!db.members.some(x => x.id === memberId && x.status === 'approved')) fail('회원을 찾을 수 없어요');
        if (memberId === me.id) fail('나 자신은 응원할 수 없어요');
        const day = todayKST(now());
        db.pcheers ||= [];
        const already = db.pcheers.some(c => c.memberId === memberId && c.fromId === me.id && c.day === day);
        if (!already) { db.pcheers.push({ memberId, fromId: me.id, day, createdAt: iso() }); notify(db, memberId, 'pcheer', null, me.id); save(db); }
        return { total: db.pcheers.filter(c => c.memberId === memberId).length, already };
      },
      async write(memberId, { text = '', photo = null } = {}) {
        const db = load();
        const me = needApproved(db);
        if (!db.members.some(x => x.id === memberId && x.status === 'approved')) fail('회원을 찾을 수 없어요');
        if (memberId === me.id) fail('나 자신에게는 남길 수 없어요');
        const t = String(text || '').trim();
        if (!t) fail('한 줄을 적어 주세요');
        if (t.length > 100) fail('100자까지 남길 수 있어요');
        db.guestbook ||= [];
        const today = todayKST(now());
        if (db.guestbook.filter(g => g.ownerId === memberId && g.memberId === me.id && todayKST(new Date(g.createdAt)) === today).length >= 5) fail('오늘은 이 친구에게 충분히 남겼어요. 내일 또 남겨 주세요');
        let path = null;
        if (photo) { path = `${me.id}/${uid()}.jpg`; db.photos[path] = await blobToDataUrl(photo); }
        const g = { id: uid(), ownerId: memberId, memberId: me.id, text: t, photo: path, createdAt: iso() };
        db.guestbook.push(g);
        notify(db, memberId, 'guest', g.id, me.id);
        save(db);
        return guestView(db, g, me);
      },
      async remove(guestId) {
        const db = load();
        const me = needApproved(db);
        const g = (db.guestbook || []).find(x => x.id === guestId);
        if (!g) fail('글을 찾을 수 없어요');
        if (g.memberId !== me.id && g.ownerId !== me.id && me.role !== 'coach') fail('이 글은 지울 수 없어요');
        if (g.photo) delete db.photos[g.photo];
        db.guestbook = db.guestbook.filter(x => x.id !== guestId);
        save(db);
      },
    },

    // 알림 켜기/끄기(종류별). 데모에선 폰 알림(푸시)은 못 쓴다.
    notifPrefs: {
      async get() { const db = load(); const me = needMe(db); return [...(db.notifPrefs?.[me.id] || [])]; },
      async set(group, on) {
        if (!NOTIF_GROUPS.includes(group)) fail('알림 종류가 올바르지 않아요');
        const db = load();
        const me = needApproved(db);
        db.notifPrefs ||= {};
        const off = new Set(db.notifPrefs[me.id] || []);
        if (on) off.delete(group); else off.add(group);
        db.notifPrefs[me.id] = [...off];
        save(db);
        return [...off];
      },
    },
    push: { supported: false, async save() { fail('데모 모드에서는 폰 알림을 쓸 수 없어요'); }, async remove() {} },

    notifs: {
      async list() {
        const db = load();
        const me = needMe(db);
        return db.notifs.filter(n => n.memberId === me.id)
          .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1))
          .map(n => ({ ...n, from: pub(db.members.find(m => m.id === n.fromId)) }));
      },
      async markRead() {
        const db = load();
        const me = needMe(db);
        db.notifs.forEach(n => { if (n.memberId === me.id) n.read = true; });
        save(db);
      },
    },

    admin: {
      async approve(memberId, ok) {
        const db = load();
        needCoach(db);
        const m = db.members.find(x => x.id === memberId);
        if (!m) fail('회원을 찾을 수 없어요');
        if (ok) m.status = 'approved';
        else if (m.status === 'pending') removeMemberData(db, memberId);
        save(db);
      },
      async resetPin(memberId, newPin) {
        const db = load();
        needCoach(db);
        checkPin(newPin);
        const m = db.members.find(x => x.id === memberId);
        if (!m) fail('회원을 찾을 수 없어요');
        m.pinHash = await hash(newPin); m.failed = 0; m.lockedUntil = 0;
        delete db.loginFails[m.nickname.toLowerCase()];
        save(db);
      },
      async removeMember(memberId) {
        const db = load();
        const me = needCoach(db);
        if (memberId === me.id) fail('본인은 설정에서 탈퇴해 주세요');
        if (db.members.some(m => m.id === memberId && m.role === 'coach')) fail('사범님은 내보낼 수 없어요. 먼저 사범 권한을 빼 주세요');
        removeMemberData(db, memberId);
        save(db);
      },
      async setRole(memberId, makeCoach) {
        const db = load();
        const me = needCoach(db);
        if (memberId === me.id && !makeCoach) fail('본인의 사범 권한은 뺄 수 없어요');
        const m = db.members.find(x => x.id === memberId && x.status === 'approved');
        if (!m) fail('승인된 회원만 바꿀 수 있어요');
        m.role = makeCoach ? 'coach' : 'member';
        if (!makeCoach && m.grade === '사범') m.grade = '성인';
        save(db);
      },
      async getJoinCode() { const db = load(); needCoach(db); return db.settings.joinCode; },
      async setJoinCode(code) {
        const db = load();
        needCoach(db);
        const c = String(code).trim();
        if (c.length < 4 || c.length > 12) fail('가입 코드는 4~12자로 정해 주세요');
        db.settings.joinCode = c;
        save(db);
      },
      async todayStatus() {
        const db = load();
        needCoach(db);
        const t = todayKST(now());
        return db.members.filter(m => m.status === 'approved').map(m => {
          const mine = db.parts.filter(p => p.memberId === m.id && p.status === 'active');
          const partIds = new Set(mine.map(p => p.id));
          const running = mine.filter(p => { const c = db.challenges.find(x => x.id === p.challengeId); return c && p.startDate <= t && addDays(p.startDate, c.days - 1) >= t; });
          return { member: pub(m), done: db.entries.some(e => partIds.has(e.participationId) && e.date === t), active: running.length };
        });
      },
      async hidePost(postId) {
        const db = load();
        needCoach(db);
        const p = db.posts.find(x => x.id === postId);
        if (p) p.hidden = true;
        save(db);
      },
      async reports() {
        const db = load();
        needCoach(db);
        return db.reports.map(r => ({ ...r, post: db.posts.find(p => p.id === r.postId) })).filter(r => r.post && !r.post.hidden);
      },
      async challengeClass(ch, cls, startOption = 'today') {
        const db = load();
        const me = needCoach(db);
        const ids = db.members.filter(m => m.status === 'approved' && m.id !== me.id && (cls === '전체' || m.cls === cls)).map(m => m.id);
        return api.challenges.create(ch, { inviteIds: ids, startOption, joinSelf: false });
      },
    },

    // 테스트·데모 전용
    async _debugSetStart(partId, date) { const db = load(); const p = db.parts.find(x => x.id === partId); p.startDate = date; save(db); },
    _load: load,
    _save: save,
    _session: id => storage.setItem(SESSION_KEY, id),
  };
  return api;
}
