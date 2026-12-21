// 데모 모드 미리보기용 예시 데이터. 콘솔에서 (await import('/js/data/demo-seed.js')).seed() 로 넣는다.
import { api } from './api.js';
import { todayKST, addDays } from '../core/dates.js';

const svg = (bg, emoji, text) => `data:image/svg+xml;utf8,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="900" height="1200"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${bg[0]}"/><stop offset="1" stop-color="${bg[1]}"/></linearGradient></defs><rect width="900" height="1200" fill="url(#g)"/><text x="450" y="560" font-size="260" text-anchor="middle">${emoji}</text><text x="450" y="760" font-size="64" fill="#fff" text-anchor="middle" font-family="sans-serif" font-weight="700">${text}</text></svg>`)}`;

export async function seed() {
  if (api.mode !== 'demo') throw new Error('데모 모드에서만 써요');
  const db = api._load();
  const me = db.members.find(m => m.role === 'coach');
  if (!me) throw new Error('먼저 사범으로 가입해 주세요');
  const t = todayKST();
  const now = Date.now();
  const iso = d => new Date(now - d * 86400e3 - Math.random() * 6 * 3600e3).toISOString();
  const id = () => crypto.randomUUID();
  const people = [['민준', '고1', '고등부', '2품'], ['서연', '중3', '중등부', '높은 빨간띠'], ['지호', '고2', '고등부', '3품'], ['하린', '성인', '성인부', '1단'], ['도윤', '고3', '고등부', '3단']]
    .map(([nickname, grade, cls, rank]) => ({ id: id(), nickname, grade, cls, rank, role: 'member', status: 'approved', pinHash: me.pinHash, failed: 0, lockedUntil: 0, createdAt: iso(12) }));
  // 예시 프로필 사진 두 명 (나머지는 이름 첫 글자)
  const face = (bg, e) => `data:image/svg+xml;utf8,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200"><rect width="200" height="200" fill="${bg}"/><text x="100" y="128" font-size="96" text-anchor="middle">${e}</text></svg>`)}`;
  people[1].avatar = face('#F4C9CC', '🐯');
  people[3].avatar = face('#C9D3F4', '🥋');
  db.members.push(...people, { id: id(), nickname: '새싹', grade: '중3', cls: '중등부', rank: '흰띠', role: 'member', status: 'pending', pinHash: me.pinHash, failed: 0, lockedUntil: 0, createdAt: iso(0) });
  const all = [me, ...people];
  const chs = [
    { id: id(), title: '옆차기', category: 'tkd', exercise: '옆차기', side: 'both', unit: 'reps', mode: 'daily', perSet: 30, sets: 3, days: 14, createdBy: me.id, createdAt: iso(10) },
    { id: id(), title: '푸시업', category: 'body', exercise: '푸시업', unit: 'reps', mode: 'daily', perSet: 20, sets: 3, days: 21, createdBy: people[0].id, createdAt: iso(9) },
    { id: id(), title: '턴차기', category: 'tkd', exercise: '턴차기', side: 'R', unit: 'reps', mode: 'total', target: 300, days: 7, endDate: addDays(t, 3), createdBy: me.id, createdAt: iso(4) },
    { id: id(), title: '플랭크', category: 'body', exercise: '플랭크', unit: 'sec', mode: 'daily', target: 120, days: 14, createdBy: people[3].id, createdAt: iso(8) },
  ];
  db.challenges.push(...chs);
  const start = (n) => addDays(t, -n);
  const join = (ch, m, s, invitedBy = null) => { const p = { id: id(), challengeId: ch.id, memberId: m.id, status: 'active', startDate: start(s), invitedBy }; db.parts.push(p); return p; };
  const amt = ch => ch.mode === 'daily' ? (ch.unit === 'reps' ? ch.perSet * ch.sets : ch.target) : 0;
  const fill = (p, ch, rate, back) => {
    for (let d = back; d >= 0; d--) {
      if (Math.random() > rate) continue;
      const date = addDays(t, -d);
      if (date < p.startDate) continue;
      const a = ch.mode === 'daily' ? amt(ch) : [30, 50, 60, 40][d % 4];
      db.entries.push({ id: id(), participationId: p.id, memberId: p.memberId, date, amount: a, memo: '', late: Math.random() < .12 && d > 0, createdAt: new Date(now - d * 86400e3 - Math.random() * 5 * 3600e3).toISOString() });
    }
  };
  all.forEach((m, i) => fill(join(chs[0], m, 10, m.id === me.id ? null : me.id), chs[0], [.5, .95, .7, .85, .6, .9][i], 10));
  [people[0], people[2], people[4], me].forEach((m, i) => fill(join(chs[1], m, 9, m.id === people[0].id ? null : people[0].id), chs[1], [.9, .6, .75, .5][i], 9));
  [people[0], people[2], people[4]].forEach(m => fill(join(chs[2], m, 3, me.id), chs[2], .8, 3));
  [people[3], people[1]].forEach(m => fill(join(chs[3], m, 8), chs[3], .7, 8));
  db.parts.push({ id: id(), challengeId: chs[3].id, memberId: me.id, status: 'invited', startDate: null, invitedBy: people[3].id });
  db.notifs.push({ id: id(), memberId: me.id, kind: 'invite', refId: db.parts.at(-1).id, fromId: people[3].id, read: false, createdAt: iso(0) });
  const photo = (bg, e, tx) => { const path = `${me.id}/${id()}.jpg`; db.photos[path] = svg(bg, e, tx); return path; };
  const day = d => addDays(t, -Math.floor(d));
  const rec = (m, d, workout, text, photos = []) => ({ id: id(), memberId: m.id, text, photos, challengeTag: null, createdAt: iso(d), hidden: false, workDate: day(d), workout });
  db.posts.push(
    rec(people[1], 0.1, { kind: 'challenge', label: '옆차기', amount: 180, unit: 'reps', daily: true }, '다리가 후들후들하지만 내일도 간다 🔥', [photo(['#1F2E7A', '#3D52C4'], '🦵', '옆차기 DAY 6')]),
    rec(people[0], 0.3, { kind: 'fitness', amount: 2400, unit: 'sec', intensity: 3 }, '푸시업·스쿼트 서킷'),
    rec(people[3], 0.4, { kind: 'run', amount: 5.2, unit: 'km', intensity: 2 }, '퇴근하고 한강', [photo(['#B3202A', '#E0565E'], '🏃', '5.2km'), photo(['#141414', '#3A3A3A'], '⏱', '28:40')]),
    rec(me, 0.6, { kind: 'kick', amount: 200, unit: 'reps', intensity: 3, items: ['턴차기'] }, '턴차기 오른발 기준, 왼 무릎 먼저!'),
    rec(people[4], 1.2, { kind: 'poomsae', amount: 3600, unit: 'sec', intensity: 4 }, '입시 품새 고려 10번', [photo(['#2C3F9E', '#141414'], '🥋', '고려 ×10')]),
    rec(people[2], 1.5, { kind: 'kyorugi', amount: 2700, unit: 'sec', intensity: 3 }, '스텝 연습'),
  );
  db.cheers.push({ postId: db.posts[0].id, memberId: people[0].id }, { postId: db.posts[0].id, memberId: me.id }, { postId: db.posts[2].id, memberId: people[1].id });
  db.comments.push({ id: id(), postId: db.posts[0].id, memberId: people[2].id, text: '와 6일째 대박', createdAt: iso(0.05) });
  db.notices.push({ id: id(), text: '이번 주 토요일 승급심사 준비 특강 있어요. 품새 챌린지 꼭 참여!', memberId: me.id, createdAt: iso(0.5) });
  api._save(db);
  return '예시 데이터를 넣었어요. 새로고침하세요.';
}
