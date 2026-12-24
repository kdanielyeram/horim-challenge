// Supabase 백엔드. local.js 와 같은 인터페이스.
// 쓰기는 전부 supabase/schema.sql 의 RPC 함수로, 읽기는 RLS 로 보호된 테이블에서.
import { DEFAULT_DOJANG, dojang as sharedDojang } from '../core/dojang.js';
import { feedMatch } from '../core/catalog.js';
import { rememberFaces } from '../core/faces.js';
import { todayKST } from '../core/dates.js';
import { leaderboard } from '../core/scoring.js';

const BUCKET = 'photos';
const SIGN_SECONDS = 3600;
const PAGE = 1000;

async function loadClientLib() {
  if (globalThis.supabase?.createClient) return globalThis.supabase;
  await new Promise((ok, no) => {
    const s = document.createElement('script');
    s.src = new URL('../../vendor/supabase.js', import.meta.url).href;
    s.onload = ok; s.onerror = () => no(new Error('서버 연결 도구를 불러오지 못했어요'));
    document.head.append(s);
  });
  return globalThis.supabase;
}

const num = v => (v == null ? null : Number(v));
const mem = r => r && ({ id: r.id, nickname: r.nickname, grade: r.grade, cls: r.cls, rank: r.rank, role: r.role, status: r.status, createdAt: r.created_at ?? r.createdAt, avatar: r.avatar || null, avatarUrl: null, ...(r.dojang ? { dojang: r.dojang, dojangName: r.dojangName } : {}) });
const chal = r => r && ({
  id: r.id, createdBy: r.created_by, title: r.title, category: r.category, exercise: r.exercise, side: r.side,
  unit: r.unit, mode: r.mode, perSet: num(r.per_set), sets: num(r.sets), weight: num(r.weight), target: num(r.target),
  days: r.days, endDate: r.end_date, createdAt: r.created_at,
});
const part = r => r && ({ id: r.id, challengeId: r.challenge_id, memberId: r.member_id, status: r.status, startDate: r.start_date, invitedBy: r.invited_by });
const runView1 = r => ({ week: Number(r.week), month: Number(r.month), total: Number(r.total), days: r.days || null, goals: r.goals || null });
const entry = r => r && ({ id: r.id, participationId: r.participation_id, memberId: r.member_id, date: r.date, amount: Number(r.amount), memo: r.memo, late: r.late, createdAt: r.created_at, postId: r.post_id || null });

export async function createSupa({ url, key, client, now = Date.now, dojang = sharedDojang() } = {}) {
  const sb = client || (await loadClientLib()).createClient(url, key, { auth: { persistSession: true, autoRefreshToken: true } });

  // 기기마다 익명 세션 하나. 회원 정보는 서버의 devices 표가 이 세션과 회원을 이어 준다.
  const { data: { session } } = await sb.auth.getSession();
  if (!session) {
    const { error } = await sb.auth.signInAnonymously();
    if (error) throw new Error('서버에 연결하지 못했어요. 잠시 뒤 다시 열어 주세요');
  }

  const fail = msg => { throw new Error(msg); };
  // 앱이 서버보다 먼저 올라가 새 표·기능이 아직 없을 때: 영어 오류 대신 알아듣는 말로
  const OLD_SERVER = '사범님이 서버 업데이트를 마치면 쓸 수 있어요';
  const missing = e => ['PGRST205', 'PGRST202', '42P01', '42883'].includes(e?.code) || /schema cache/.test(e?.message || '');
  const failWith = (error, fallback) => {
    if (missing(error)) { const e = new Error(OLD_SERVER); e.oldServer = true; throw e; }
    fail(error.message || fallback);
  };
  const call = async (fn, args = {}) => {
    const { data, error } = await sb.rpc(fn, args);
    if (error) failWith(error, '잠시 뒤 다시 해 주세요');
    return data;
  };
  const rows = async q => { const { data, error } = await q; if (error) failWith(error, '잠시 뒤 다시 해 주세요'); return data || []; };
  const orOld = p => p.catch(e => { if (e.oldServer) return null; throw e; });   // 없으면 null
  const allRows = async build => {
    const out = [];
    for (let i = 0; ; i += PAGE) {
      const page = await rows(build().range(i, i + PAGE - 1));
      out.push(...page);
      if (page.length < PAGE) return out;
    }
  };
  // 프로필 사진 주소(서명 주소)는 경로별로 기억해 둔다: 매번 새로 받으면 사진이 깜빡이며 다시 내려받아진다.
  const faceUrls = new Map();
  const withFaces = async list => {
    const need = [...new Set(list.filter(m => m?.avatar && !(faceUrls.get(m.avatar)?.exp > Date.now())).map(m => m.avatar))];
    if (need.length) {
      const got = await sign(need);
      for (const p of need) if (got.get(p)) faceUrls.set(p, { url: got.get(p), exp: Date.now() + (SIGN_SECONDS - 600) * 1000 });
    }
    for (const m of list) if (m) m.avatarUrl = m.avatar ? faceUrls.get(m.avatar)?.url || null : null;
    rememberFaces(list);
    return list;
  };
  let meCache = null;
  const me = async () => (meCache ||= (await withFaces([mem(await call('me'))]))[0]);
  const myId = async () => (await me())?.id || fail('다시 로그인해 주세요');
  // 회원 목록은 화면마다 쓰므로 1분 동안 기억해 둔다(회원이 500명이어도 매번 다 받지 않게). 회원이 바뀌는 동작 뒤엔 바로 비운다.
  const MEMBER_TTL = 60_000;
  let memCache = null;
  const fetchMembers = async () => new Map((await withFaces((await allRows(() => sb.from('members').select('id, nickname, grade, cls, rank, role, status, created_at, avatar').order('created_at'))).map(mem))).map(m => [m.id, m]));
  const memberMap = async () => {
    if (memCache && now() - memCache.at < MEMBER_TTL) return new Map(await memCache.p);
    const p = fetchMembers();
    memCache = { at: now(), p };
    p.catch(() => { if (memCache?.p === p) memCache = null; });
    return new Map(await p);
  };
  const dropMembers = () => { memCache = null; };
  const changesMembers = fn => async (...a) => { try { return await fn(...a); } finally { dropMembers(); } };
  const sign = async paths => {
    if (!paths.length) return new Map();
    const { data, error } = await sb.storage.from(BUCKET).createSignedUrls(paths, SIGN_SECONDS);
    if (error) return new Map();
    return new Map(data.filter(d => d.signedUrl).map(d => [d.path, d.signedUrl]));
  };
  const removePhotos = async paths => {
    if (!paths?.length) return;
    const { error } = await sb.storage.from(BUCKET).remove(paths);
    if (error) throw new Error(error.message || '사진을 지우지 못했어요');
  };
  // 서버가 지울 사진 대기열(photo_delete_queue)에 넣어 둔 경로: 지우고 나서 대기열을 비운다. 실패하면 다음에 앱을 열 때 다시.
  const dropPhotos = async paths => {
    const list = (paths || []).filter(Boolean);
    if (!list.length) return;
    try { await removePhotos(list); await call('photo_queue_done', { p_paths: list }); } catch { /* 대기열에 남아 다음에 다시 */ }
  };
  // 회원 폴더의 사진을 전부 지움(숨긴 글·올리다 실패한 사진 포함). 실패하면 멈춘다.
  const clearFolder = async memberId => {
    for (;;) {
      const { data, error } = await sb.storage.from(BUCKET).list(memberId, { limit: 100 });
      if (error) fail('사진 목록을 불러오지 못했어요. 다시 해 주세요');
      if (!data?.length) return;
      const { error: e2 } = await sb.storage.from(BUCKET).remove(data.map(f => `${memberId}/${f.name}`));
      if (e2) fail('사진을 지우지 못했어요. 다시 해 주세요');
      if (data.length < 100) return;
    }
  };

  const POST_COLS = '*, cheers(member_id), comments(count)';
  const views = async list => {
    const [members, urls, mid] = await Promise.all([memberMap(), sign(list.flatMap(p => p.photos || [])), myId()]);
    return list.filter(p => members.has(p.member_id)).map(p => ({
      id: p.id, text: p.text, challengeTag: p.challenge_tag || null, createdAt: p.created_at,
      workout: p.workout || null, workDate: p.work_date || null, late: !!p.work_date && p.work_date < todayKST(new Date(p.created_at)),
      photos: (p.photos || []).map(x => urls.get(x)).filter(Boolean),
      photoPaths: (p.photos || []).filter(x => urls.get(x)),   // 고칠 때 남길 사진을 고르는 데 쓴다(photos 와 같은 순서)
      entryId: p.entry_id || null,
      author: members.get(p.member_id),
      cheers: (p.cheers || []).length,
      cheered: (p.cheers || []).some(c => c.member_id === mid),
      comments: p.comments?.[0]?.count ?? 0,
      mine: p.member_id === mid,
    }));
  };
  const guestView = (g, members, urls, me) => ({
    id: g.id, ownerId: g.owner_id, text: g.text, photo: g.photo ? urls.get(g.photo) || null : null, createdAt: g.created_at,
    author: members.get(g.member_id),
    canRemove: g.member_id === me.id || g.owner_id === me.id || me.role === 'coach',
  });
  const comment = (r, members) => ({ id: r.id, postId: r.post_id, memberId: r.member_id, text: r.text, createdAt: r.created_at, author: members.get(r.member_id) });

  // 사진 올리기(실패하면 올린 것까지 지우고 멈춤)
  const upload = async photos => {
    if (photos.length > 4) fail('사진은 4장까지 올릴 수 있어요');
    const mid = await myId();
    const paths = [];
    try {
      for (const blob of photos) {
        const path = `${mid}/${globalThis.crypto.randomUUID()}.jpg`;
        const { error } = await sb.storage.from(BUCKET).upload(path, blob, { contentType: 'image/jpeg', upsert: false });
        if (error) fail('사진을 올리지 못했어요. 인터넷 연결을 확인해 주세요');
        paths.push(path);
      }
      return paths;
    } catch (e) {
      await removePhotos(paths).catch(() => {});
      throw e;
    }
  };

  // 1호점은 도장 주소를 보내지 않는다 → 서버 SQL 을 아직 안 올렸어도 가입·로그인이 그대로 된다
  const at = () => (dojang.get() === DEFAULT_DOJANG ? {} : { p_dojang: dojang.get() });
  const settle = r => { if (r?.dojang) dojang.set(r.dojang); return mem(r); };   // 내 도장을 이 폰에 기억

  const api = {
    mode: 'server',
    dojang: {
      // 도장 이름·로고. 없는 도장이면 null, 서버가 예전이면 { slug, name: '' }
      async info(slug = dojang.get()) {
        try { return await call('dojang_info', { p_slug: slug }); } catch (e) { if (e.oldServer) return slug === DEFAULT_DOJANG ? { slug, name: '' } : null; throw e; }
      },
    },
    // 서버 설정 버전. 함수가 아예 없으면(아주 예전 설정) 0
    serverVersion: () => call('schema_version').then(Number).catch(() => 0),
    feedback: {
      send: text => call('send_feedback', { p_text: String(text || '') }),
      async list() {
        const [list, members] = await Promise.all([rows(sb.from('feedback').select('*').order('created_at', { ascending: false }).limit(200)), memberMap()]);
        return list.map(f => ({ id: f.id, memberId: f.member_id, text: f.text, createdAt: f.created_at, author: members.get(f.member_id) || null }));
      },
      remove: id => call('remove_feedback', { feedback_id: id }),
    },
    workouts: {
      async log({ kind, unit, amount, intensity = 5, memo = '', photos = [], date = null, items = [], parts = null }) {
        const paths = await upload(photos);
        try {
          const args = { p_kind: kind, p_unit: unit || null, p_amount: Number(amount), p_intensity: Number(intensity), p_memo: memo, p_photos: paths, p_date: date, p_items: items };
          if (parts?.length) args.p_parts = parts;
          // 서버 SQL을 아직 안 올렸으면 모르는 칸을 하나씩 빼고 예전 방식으로라도 기록한다(종목별 → 세는 방식 → 기본)
          const tryCall = async drop => {
            try { return await call('log_workout', args); } catch (e) {
              const k = drop.find(x => x in args);
              if (!e.oldServer || !k) throw e;
              delete args[k];
              return tryCall(drop);
            }
          };
          const p = await tryCall(['p_parts', 'p_unit']);
          return api.posts.get(p.id);
        } catch (e) {
          await removePhotos(paths).catch(() => {});
          throw e;
        }
      },
      // 운동 기록 고치기. keepPhotos: 남길 사진 경로(null 이면 그대로) · photos: 새로 더할 사진
      async update(postId, { kind, unit, amount, intensity = 5, memo = '', keepPhotos = null, photos = [], date = null, items = [], parts = null }) {
        const paths = await upload(photos);
        try {
          const keep = keepPhotos == null && !paths.length ? null : [...(keepPhotos || []), ...paths];
          const r = await call('update_workout', { p_post_id: postId, p_kind: kind, p_unit: unit || null, p_amount: Number(amount), p_intensity: Number(intensity),
            p_memo: memo, p_photos: keep, p_date: date, p_items: items, p_parts: parts?.length ? parts : null });
          if (r?.removed_photos?.length) await dropPhotos(r.removed_photos);
          return api.posts.get(postId);
        } catch (e) {
          await removePhotos(paths).catch(() => {});
          throw e;
        }
      },
      async today() {
        const t = todayKST();
        const [list, members] = await Promise.all([allRows(() => sb.from('posts').select('member_id').eq('work_date', t)), memberMap()]);
        const ids = new Set(list.map(r => r.member_id));
        const students = [...members.values()].filter(m => m.status === 'approved' && m.role !== 'coach');
        const people = students.filter(m => ids.has(m.id));
        return { count: people.length, total: students.length, names: people.map(m => m.nickname), people };
      },
    },
    auth: {
      // 가입 코드(또는 사범 초대 코드) 확인. 맞으면 { coach, name }, 틀리면 null
      async checkCode(code) {
        let r;
        try { r = await call('check_code', { code: String(code), ...at() }); } catch (e) {
          if (!e.oldServer) throw e;
          return (await call('check_join_code', { code: String(code) })) ? { coach: false, name: '' } : null;
        }
        if (r?.error) { if (/맞지 않아요/.test(r.error)) return null; fail(r.error); }
        return { coach: !!r.coach, name: r.name || '' };
      },
      async checkNickname({ joinCode, nickname }) {
        const r = await call('check_nickname', { join_code: String(joinCode), nickname: String(nickname || ''), ...at() });
        if (r?.error) fail(r.error);
        return { ok: true };
      },
      async register({ joinCode, nickname, pin, grade, cls, rank }) {
        const r = await call('register', { join_code: String(joinCode), nickname, pin: String(pin), grade, cls, rank: rank || '', ...at() });
        if (r?.error) fail(r.error);
        meCache = settle(r);
        dropMembers();
        return meCache;
      },
      async login({ nickname, pin }) {
        const r = await call('login', { nickname, pin: String(pin), ...at() });
        if (r?.error) fail(r.error);
        dropMembers();   // 같은 폰에서 다른 도장 회원으로 들어와도 앞 사람의 명단이 남지 않게
        meCache = settle(r);
        return meCache;
      },
      async logout() { await call('logout'); meCache = null; dropMembers(); },
      async me() { meCache = (await withFaces([settle(await call('me'))]))[0]; return meCache; },
      // 프로필 사진: 새 사진을 올리고 → 서버에 경로 저장 → 예전 사진 파일 지우기. null 이면 글자로 되돌림
      async setAvatar(blob) {
        const [path] = blob ? await upload([blob]) : [null];
        let r;
        try { r = await call('set_avatar', { p_path: path }); } catch (e) { if (path) await removePhotos([path]).catch(() => {}); throw e; }
        if (r.old) await dropPhotos([r.old]);
        dropMembers();
        meCache = (await withFaces([mem(r.member)]))[0];
        return meCache;
      },
      async updateProfile({ nickname, grade, cls, rank }) {
        dropMembers();
        meCache = (await withFaces([mem(await call('update_profile', { p_nickname: nickname ?? null, p_grade: grade ?? null, p_cls: cls ?? null, p_rank: rank ?? null }))]))[0];
        return meCache;
      },
      // PIN 바꾸기: 틀리면 로그인처럼 잠긴다(서버가 {error}로 알려 줌). 서버를 아직 안 올렸으면 예전 함수로.
      async changePin(oldPin, newPin) {
        const args = { old_pin: String(oldPin), new_pin: String(newPin) };
        let r;
        try { r = await call('update_pin', args); } catch (e) { if (!e.oldServer) throw e; return call('change_pin', args); }
        if (r?.error) fail(r.error);
      },
      async withdraw() {
        await clearFolder(await myId());
        await call('withdraw');
        meCache = null;
        dropMembers();
      },
    },

    members: {
      async list({ status } = {}) {
        const list = [...(await memberMap()).values()];
        return status ? list.filter(m => m.status === status) : list;
      },
    },

    challenges: {
      async create(ch, { inviteIds = [], startOption = 'today', joinSelf = true } = {}) {
        return chal(await call('create_challenge', { ch, invite_ids: [...new Set(inviteIds)], start_option: startOption, join_self: joinSelf }));
      },
      // 긴 id 목록을 주소에 싣지 않도록(챌린지가 수백 개가 돼도 안 깨지게) 묶어서 한 번에 받는다.
      async myParticipations() {
        const mid = await myId();
        const [mineRows, ents, members] = await Promise.all([
          allRows(() => sb.from('participations').select('*, challenges(*, participations(id, member_id, status))').eq('member_id', mid).order('created_at')),
          allRows(() => sb.from('entries').select('*').eq('member_id', mid).order('date')),
          memberMap(),
        ]);
        // 누적형은 함께 하는 사람들의 기록을 합쳐서 목표를 채운다 → 같은 챌린지에 참여한(수락한) 사람들의 기록도 읽는다
        const teamIds = mineRows.filter(r => r.challenges?.mode === 'total')
          .flatMap(r => (r.challenges.participations || []).filter(o => o.member_id !== mid && o.status === 'active').map(o => o.id));
        const teamRows = teamIds.length ? await allRows(() => sb.from('entries').select('*').in('participation_id', teamIds).order('date')).catch(() => []) : [];
        return mineRows.filter(r => r.challenges).map(r => {
          const p = part(r);
          const mineEs = ents.filter(e => e.participation_id === p.id).map(entry);
          const ids = new Set((r.challenges.participations || []).filter(o => o.member_id !== mid && o.status === 'active').map(o => o.id));
          return {
            part: p,
            ch: chal(r.challenges),
            inviter: members.get(p.invitedBy) || null,
            entries: mineEs,
            teamEntries: r.challenges.mode === 'total' ? [...mineEs, ...teamRows.filter(e => ids.has(e.participation_id)).map(entry)] : null,
            others: (r.challenges.participations || []).filter(o => o.member_id !== mid && o.status !== 'declined').map(o => members.get(o.member_id)).filter(Boolean),
          };
        });
      },
      respond: (partId, accept, startOption = 'today') => call('respond_invite', { part_id: partId, accept, start_option: startOption }),
      leave: partId => call('leave_challenge', { part_id: partId }),
    },

    entries: {
      async add({ partId, date, amount, memo = '' }) {
        return entry(await call('add_entry', { part_id: partId, d: date, amount: Number(amount), memo }));
      },
      remove: entryId => call('remove_entry', { entry_id: entryId }),
      async update(entryId, { amount, memo = '' }) { return entry(await call('update_entry', { p_entry_id: entryId, p_amount: Number(amount), p_memo: memo })); },
      // 챌린지는 최대 100일이라 from 100일 전부터면 점수가 정확하다. 그 전의 연속 기록은 서버가 센 seeds 로 이어 센다.
      // lookback: 순위를 앱에서 셀 때만 100일(순위는 leaderboard 가 서버에서 센다). member: 한 사람 기록만.
      async range({ from, to, lookback = 100, member = null }) {
        const day = n => new Date(Date.parse(`${from}T00:00:00Z`) + n * 86400e3).toISOString().slice(0, 10);
        const lo = day(-lookback);
        const only = q => (member ? q.eq('member_id', member) : q);
        const [members, parts, ents, seeds] = await Promise.all([
          memberMap(),
          allRows(() => only(sb.from('participations').select('*, challenges(*)').eq('status', 'active').gte('start_date', day(-200))).order('created_at')),
          allRows(() => only(sb.from('entries').select('*').gte('date', lo).lte('date', to)).order('date')),
          call('streak_seeds', { lo }),
        ]);
        const approved = [...members.values()].filter(m => m.status === 'approved');
        const ids = new Set(approved.map(m => m.id));
        const chById = new Map();
        const ps = [];
        for (const r of parts) {
          if (!r.challenges || !ids.has(r.member_id)) continue;
          const c = chal(r.challenges);
          const p = part(r);
          const last = new Date(Date.parse(`${p.startDate}T00:00:00Z`) + (c.days - 1) * 86400e3).toISOString().slice(0, 10);
          if (last < lo) continue;
          chById.set(c.id, c);
          ps.push(p);
        }
        const partIds = new Set(ps.map(p => p.id));
        return { members: approved, parts: ps, entries: ents.filter(e => partIds.has(e.participation_id)).map(entry), challenges: [...chById.values()], seeds: { date: day(-lookback - 1), byMember: seeds || {} } };
      },
      // 순위: 서버가 센 결과만 받는다. 서버 SQL을 아직 안 올렸으면 예전처럼 기록을 받아 앱에서 센다.
      async leaderboard({ from, to, cls = null }) {
        try { return await call('leaderboard_between', { p_from: from, p_to: to, p_cls: cls || null }); } catch (e) {
          if (!e.oldServer) throw e;
          const r = await api.entries.range({ from, to });
          return leaderboard(r.members, r.challenges, r.parts, r.entries, { from, to, cls: cls || undefined, seeds: r.seeds }).map(x => ({ memberId: x.memberId, points: x.points, rank: x.rank }));
        }
      },
    },

    posts: {
      async create({ text = '', photos = [], challengeTag = null }) {
        const paths = await upload(photos);
        try {
          const p = await call('create_post', { p_text: text, p_photos: paths, p_tag: challengeTag });
          return api.posts.get(p.id);
        } catch (e) {
          await removePhotos(paths).catch(() => {});
          throw e;
        }
      },
      async feed({ filter = 'all', before = null, limit = 20 } = {}) {
        let q = sb.from('posts').select(POST_COLS).not('workout', 'is', null).order('created_at', { ascending: false }).limit(limit);
        if (before) q = q.lt('created_at', before);
        if (filter !== 'all') {
          const members = await memberMap();
          const ids = [...members.values()].filter(x => feedMatch(filter, x)).map(x => x.id);
          q = q.in('member_id', ids);
        }
        return views(await rows(q));
      },
      async photoFeed({ before = null, limit = 30 } = {}) {
        let q = sb.from('posts').select(POST_COLS).not('workout', 'is', null).not('photos', 'eq', '{}').order('created_at', { ascending: false }).limit(limit);
        if (before) q = q.lt('created_at', before);
        return views(await rows(q));
      },
      async byMember(memberId, { limit = 12 } = {}) {
        return views(await rows(sb.from('posts').select(POST_COLS).eq('member_id', memberId).not('workout', 'is', null).order('created_at', { ascending: false }).limit(limit)));
      },
      async get(postId) {
        const r = await rows(sb.from('posts').select(POST_COLS).eq('id', postId).maybeSingle());
        const [v] = r && !Array.isArray(r) ? await views([r]) : await views(r);
        return v || fail('글을 찾을 수 없어요');
      },
      async update(postId, { text }) { await call('update_post', { post_id: postId, p_text: text }); return api.posts.get(postId); },
      cheer: (postId, on) => call('cheer', { post_id: postId, turn_on: !!on }),
      async comments(postId) {
        const [list, members] = await Promise.all([rows(sb.from('comments').select('*').eq('post_id', postId).order('created_at')), memberMap()]);
        return list.map(r => comment(r, members)).filter(c => c.author);
      },
      async comment(postId, text) { const r = await call('add_comment', { post_id: postId, p_text: text }); return comment(r, await memberMap()); },
      removeComment: id => call('remove_comment', { comment_id: id }),
      async remove(postId) { await dropPhotos(await call('remove_post', { post_id: postId })); },
      report: (postId, reason = '') => call('report_post', { post_id: postId, reason }),
      photoUrl: async u => u,
    },

    // 다른 사람 프로필: 응원하기(하루 한 번) · 한 줄 남기기(글 + 사진 한 장)
    profiles: {
      run: memberId => call('run_distance', { p_member: memberId }).then(runView1),
      setRunGoals: g => call('set_run_goals', { p_week_on: g.weekOn, p_week: g.week, p_month_on: g.monthOn, p_month: g.month }),
      async get(memberId) {
        const [members, me, run, cheers, guest] = await Promise.all([
          memberMap(), api.auth.me(),
          api.profiles.run(memberId).catch(() => null),   // 서버 업데이트 전이거나 못 받으면 거리 칸만 감춘다
          orOld(allRows(() => sb.from('profile_cheers').select('from_id, day').eq('member_id', memberId))),
          orOld(rows(sb.from('guestbook').select('*').eq('owner_id', memberId).order('created_at', { ascending: false }).limit(50))),
        ]);
        const pending = !cheers || !guest;   // 서버 업데이트 전: 프로필은 보여 주고 응원·한 줄만 잠근다
        if (pending) return { member: members.get(memberId) || fail('회원을 찾을 수 없어요'), pending, cheers: { total: 0, mine: false }, guest: [], run };
        const member = members.get(memberId) || fail('회원을 찾을 수 없어요');
        const urls = await sign(guest.map(g => g.photo).filter(Boolean));
        const today = todayKST();
        return {
          member,
          cheers: { total: cheers.length, mine: cheers.some(c => c.from_id === me.id && c.day === today) },
          guest: guest.map(g => guestView(g, members, urls, me)).filter(g => g.author),
          run,
        };
      },
      cheer: memberId => call('cheer_member', { target: memberId }).then(r => ({ total: Number(r.total), already: !!r.already })),
      async write(memberId, { text = '', photo = null } = {}) {
        const paths = photo ? await upload([photo]) : [];
        let g;
        try { g = await call('write_guest', { target: memberId, p_text: String(text || ''), p_photo: paths[0] || null }); } catch (e) { await removePhotos(paths).catch(() => {}); throw e; }
        const [members, urls, me] = await Promise.all([memberMap(), sign(paths), api.auth.me()]);
        return guestView(g, members, urls, me);
      },
      // 사진 파일부터 지운다(글이 있어야 프로필 주인도 남이 올린 사진을 지울 수 있다)
      async remove(guestId) {
        const [g] = await rows(sb.from('guestbook').select('photo').eq('id', guestId));
        const gone = g?.photo ? await removePhotos([g.photo]).then(() => true, () => false) : false;
        await call('remove_guest', { guest_id: guestId });
        if (gone) await call('photo_queue_done', { p_paths: [g.photo] }).catch(() => {});
      },
    },

    notices: {
      async list() {
        return (await rows(sb.from('notices').select('*, members(nickname)').order('pinned', { ascending: false }).order('created_at', { ascending: false }).limit(60)))
          .map(n => ({ id: n.id, title: n.title || '', text: n.text, category: n.category || '공지', pinned: !!n.pinned, memberId: n.member_id, createdAt: n.created_at, author: n.members ? { nickname: n.members.nickname } : null }));
      },
      create(input) {
        const { text = '', title = '', category = '공지', pinned = false } = typeof input === 'string' ? { text: input } : input || {};
        return call('create_notice', { p_text: text, p_title: title, p_category: category, p_pinned: !!pinned });
      },
      pin: (id, pinned) => call('pin_notice', { notice_id: id, p_pinned: !!pinned }),
      remove: id => call('remove_notice', { notice_id: id }),
    },

    // 알림 켜기/끄기(종류별: cheer · talk · invite · partner) · 이 폰의 푸시 주소 등록/해제
    notifPrefs: {
      get: async () => (await call('get_notif_prefs')) || [],
      set: async (group, on) => (await call('set_notif_pref', { p_group: group, p_on: !!on })) || [],
    },
    push: {
      supported: true,
      save: sub => call('save_push_sub', { p_endpoint: sub.endpoint, p_p256dh: sub.keys?.p256dh || '', p_auth: sub.keys?.auth || '' }),
      remove: endpoint => call('remove_push_sub', { p_endpoint: endpoint }),
    },

    notifs: {
      async list() {
        const [list, members] = await Promise.all([rows(sb.from('notifications').select('*').order('created_at', { ascending: false }).limit(100)), memberMap()]);
        return list.map(n => ({ id: n.id, memberId: n.member_id, kind: n.kind, refId: n.ref_id, fromId: n.from_id, read: n.read, createdAt: n.created_at, from: members.get(n.from_id) || null }));
      },
      markRead: () => call('mark_notifs_read'),
    },

    photos: {
      // 지우지 못하고 남은 사진(서버 대기열)을 조용히 지운다. 앱을 열 때 한 번. 지운 개수를 돌려준다.
      async flush() {
        let paths;
        try { paths = await call('photo_queue_take'); } catch { return 0; }
        if (!paths?.length) return 0;
        try { await removePhotos(paths); await call('photo_queue_done', { p_paths: paths }); return paths.length; } catch { return 0; }
      },
    },

    admin: {
      approve: changesMembers((memberId, ok) => call('admin_approve', { member_id: memberId, ok })),
      resetPin: (memberId, pin) => call('admin_reset_pin', { member_id: memberId, new_pin: String(pin) }),
      removeMember: changesMembers(async memberId => {
        await call('admin_remove_member', { member_id: memberId });
        await clearFolder(memberId).catch(() => {});
        api.photos.flush().catch(() => {});   // 이미 지운 폴더의 대기열도 비운다
      }),
      setRole: changesMembers((memberId, makeCoach) => call('admin_set_role', { member_id: memberId, make_coach: !!makeCoach })),
      getJoinCode: () => call('admin_get_join_code'),
      setJoinCode: code => call('admin_set_join_code', { code }),
      todayStatus: () => call('admin_today_status'),
      hidePost: postId => call('admin_hide_post', { post_id: postId }),
      reports: () => call('admin_reports'),
      async challengeClass(ch, cls, startOption = 'today') { return chal(await call('challenge_class', { ch, target_cls: cls, start_option: startOption })); },
    },

    // 다른 사람이 기록하거나 글을 올리면 알려 줌(홈·피드 새로고침용)
    onRemoteChange(fn) {
      let t = null;
      const ping = () => { clearTimeout(t); t = setTimeout(fn, 400); };
      sb.channel('horim-live')
        .on('postgres_changes', { event: '*', schema: 'public', table: 'entries' }, ping)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'posts' }, ping)
        .subscribe();
    },
  };
  return api;
}
