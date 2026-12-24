// 기록 편의: 최근 기록 그대로 불러오기 · 저장하면 챌린지에 얼마나 반영되는지 미리보기
import { challengeShare, dailyAmount, MAX_ENTRY } from './catalog.js';

export const LAST_REC_KEY = 'horim:last-record';
const MAX_PICK = 5;
const FIELDS = ['unit', 'sm', 'reps', 'sets', 'weight', 'mins', 'secs', 'km'];
const str = v => (v == null ? '' : String(v).slice(0, 12));

// 다시 쓸 것만 남긴다: 종류 · 세는 방식 · 고른 종목과 그 값 · 강도(메모·사진·날짜는 남기지 않는다)
export function packLast({ kind, unit = null, picked = [], pv = {}, level = null, amount = '', mins = '', secs = '' }) {
  const names = picked.filter(n => typeof n === 'string' && n.trim()).slice(0, MAX_PICK);
  const vals = {};
  for (const n of names) {
    const v = pv?.[n];
    if (v && typeof v === 'object') vals[n] = Object.fromEntries(FIELDS.filter(f => v[f] != null && v[f] !== '').map(f => [f, str(v[f])]));
  }
  return { kind, unit: unit || null, picked: names, pv: vals, level: Number(level) || null, amount: str(amount), mins: str(mins), secs: str(secs) };
}

// 저장된 문자열 → 값. 망가졌거나 모르는 종류면 null
export function unpackLast(raw, { isKind }) {
  let o;
  try { o = typeof raw === 'string' ? JSON.parse(raw) : raw; } catch { return null; }
  if (!o || typeof o !== 'object' || !isKind(o.kind)) return null;
  const picked = (Array.isArray(o.picked) ? o.picked : []).filter(n => typeof n === 'string' && n.trim()).slice(0, MAX_PICK);
  const pv = {};
  if (o.pv && typeof o.pv === 'object' && !Array.isArray(o.pv)) {
    for (const n of picked) {
      const v = o.pv[n];
      if (v && typeof v === 'object') pv[n] = Object.fromEntries(FIELDS.filter(f => v[f] != null).map(f => [f, str(v[f])]));
    }
  }
  const lv = Number(o.level);
  return { kind: o.kind, unit: typeof o.unit === 'string' ? o.unit : null, picked, pv, level: Number.isInteger(lv) && lv >= 1 && lv <= 10 ? lv : null,
    amount: str(o.amount), mins: str(o.mins), secs: str(o.secs) };
}

const clean = parts => (parts || []).map(p => ({ ...p, amount: Number(p.amount) || 0, sets: Number(p.sets) || 1, weight: Number(p.weight) || 0 }));

// 저장하면 각 챌린지에 어떻게 들어가는지.
// list: [{ ch, entries, start }] (start: 내가 시작한 날) · parts: 지금 적는 종목 줄 · prior: 그날 내 다른 일반 기록들의 종목 줄
// skipPostId: 고치는 기록(그 기록이 넣었던 몫은 빼고 본다)
// state: add(누적에 +amount) · complete(오늘 목표 달성) · short(하루 목표까지 left 남음) · already(이미 완료한 날)
//        before(내가 시작하기 전 날짜라 안 들어감) · mismatch(세는 방식·무게가 달라 안 들어감) · empty(아직 숫자 없음)
export function linkPreview(list, parts, { date, prior = [], skipPostId = null } = {}) {
  const ps = clean(parts);
  return list.map(({ ch, entries = [], start = null }) => {
    const title = ch.title || ch.exercise;
    const base = { title, mode: ch.mode, unit: ch.unit };
    if (start && date < start) return { ...base, state: 'before', start };
    if (!(challengeShare(ch, ps.map(p => ({ ...p, amount: 1 }))) > 0)) return { ...base, state: 'mismatch' };
    const share = challengeShare(ch, ps);
    if (ch.mode !== 'daily') return share > 0 ? { ...base, state: 'add', amount: Math.min(share, MAX_ENTRY[ch.unit] ?? 1) } : { ...base, state: 'empty' };
    const goal = dailyAmount(ch);
    const had = entries.filter(e => e.date === date && (!skipPostId || e.postId !== skipPostId)).reduce((t, e) => t + Number(e.amount || 0), 0);
    if (had >= goal) return { ...base, state: 'already' };
    if (!(share > 0)) return { ...base, state: 'empty' };
    const sum = share + prior.reduce((t, q) => t + challengeShare(ch, clean(q)), 0);
    return sum >= goal ? { ...base, state: 'complete' } : { ...base, state: 'short', left: goal - sum };
  });
}
