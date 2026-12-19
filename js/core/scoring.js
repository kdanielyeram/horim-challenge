// 점수 · 연속 기록 · 순위. 설계 7장 값 그대로.
import { addDays } from './dates.js';
import { dailyAmount } from './catalog.js';

export const POINTS = {
  dailyDay: 10,
  totalStep: 2,        // 목표 10%마다
  totalBonus: 20,      // 100% 달성
  streakDay: 2,        // 연속 3일째부터 하루
  streakWeek: 10,      // 7일 연속마다
  invitedFinish: 10,   // 남이 건 챌린지 완주
};

export function isDayComplete(ch, amountSum) {
  if (ch.unit === 'done') return amountSum > 0;
  return amountSum >= dailyAmount(ch);
}

function sumByDate(entries) {
  const m = new Map();
  for (const e of entries) m.set(e.date, (m.get(e.date) || 0) + Number(e.amount || 0));
  return [...m.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1));
}

// 매일형: 하루를 채운 날짜 목록. 누적형: 누적이 목표에 닿은 날짜(한 개) 또는 빈 배열.
export function completedDates(ch, entries) {
  const days = sumByDate(entries);
  if (ch.mode === 'daily') return days.filter(([, s]) => isDayComplete(ch, s)).map(([d]) => d);
  let acc = 0;
  for (const [d, s] of days) { acc += s; if (acc >= ch.target) return [d]; }
  return [];
}

export function progressOf(ch, entries) {
  if (ch.mode === 'daily') {
    const done = completedDates(ch, entries).length;
    return { done, goal: ch.days, ratio: Math.min(1, done / ch.days) };
  }
  const done = entries.reduce((s, e) => s + Number(e.amount || 0), 0);
  return { done, goal: ch.target, ratio: Math.min(1, done / ch.target) };
}

export function entryPoints(ch, part, entries) {
  const days = sumByDate(entries);
  if (ch.mode === 'daily') {
    return days.filter(([, s]) => isDayComplete(ch, s)).map(([date]) => ({ date, points: POINTS.dailyDay }));
  }
  const out = [];
  let acc = 0, stepsGiven = 0, bonusGiven = false;
  for (const [date, s] of days) {
    acc += s;
    const steps = Math.min(10, Math.floor((acc / ch.target) * 10 + 1e-9));
    let pts = (steps - stepsGiven) * POINTS.totalStep;
    stepsGiven = steps;
    if (!bonusGiven && acc >= ch.target) { pts += POINTS.totalBonus; bonusGiven = true; }
    if (pts > 0) out.push({ date, points: pts });
  }
  return out;
}

export function completionBonus(part, ch, entries) {
  if (!part.invitedBy || part.invitedBy === part.memberId) return null;
  const dates = completedDates(ch, entries);
  if (ch.mode === 'daily') {
    if (dates.length < ch.days) return null;
    return { date: dates[ch.days - 1], points: POINTS.invitedFinish };
  }
  return dates.length ? { date: dates[0], points: POINTS.invitedFinish } : null;
}

// dateKeys: 무언가 완료(또는 누적 기록)한 날짜들. today: 오늘 키.
// seed: 불러온 기간 바로 전날까지 이어진 연속 일수 { date, n } (서버의 streak_seeds). 없으면 0부터.
export function streakOf(dateKeys, today, seed = null) {
  const uniq = [...new Set(dateKeys)].sort();
  const byDate = new Map();
  let prev = seed?.n > 0 ? seed.date : null, n = seed?.n > 0 ? seed.n : 0;
  for (const d of uniq) {
    n = prev && addDays(prev, 1) === d ? n + 1 : 1;
    byDate.set(d, n);
    prev = d;
  }
  const current = byDate.get(today) || byDate.get(addDays(today, -1)) || 0;
  return { current, doneToday: byDate.has(today), byDate };
}

export function streakPoints(byDate) {
  const out = [];
  for (const [date, n] of byDate) {
    let pts = 0;
    if (n >= 3) pts += POINTS.streakDay;
    if (n % 7 === 0) pts += POINTS.streakWeek;
    if (pts) out.push({ date, points: pts });
  }
  return out;
}

// 회원별 활동 날짜(완료한 날 + 누적형 기록한 날).
export function activeDatesByMember(challenges, parts, entries) {
  const chById = new Map(challenges.map(c => [c.id, c]));
  const byPart = groupBy(entries, e => e.participationId);
  const out = new Map();
  for (const p of parts) {
    const ch = chById.get(p.challengeId);
    if (!ch) continue;
    const es = byPart.get(p.id) || [];
    const dates = ch.mode === 'daily' ? completedDates(ch, es) : [...new Set(es.map(e => e.date))];
    if (!out.has(p.memberId)) out.set(p.memberId, []);
    out.get(p.memberId).push(...dates);
  }
  return out;
}

export function pointEvents(challenges, parts, entries, seeds = null) {
  const chById = new Map(challenges.map(c => [c.id, c]));
  const byPart = groupBy(entries, e => e.participationId);
  const events = [];
  for (const p of parts) {
    const ch = chById.get(p.challengeId);
    if (!ch) continue;
    const es = byPart.get(p.id) || [];
    for (const ev of entryPoints(ch, p, es)) events.push({ memberId: p.memberId, ...ev });
    const b = completionBonus(p, ch, es);
    if (b) events.push({ memberId: p.memberId, ...b });
  }
  for (const [memberId, dates] of activeDatesByMember(challenges, parts, entries)) {
    const n = seeds?.byMember?.[memberId] || 0;
    const { byDate } = streakOf(dates, dates.length ? dates.sort().at(-1) : '', n ? { date: seeds.date, n } : null);
    for (const ev of streakPoints(byDate)) events.push({ memberId, ...ev });
  }
  return events;
}

export function leaderboard(members, challenges, parts, entries, { from, to, cls, seeds } = {}) {
  const events = pointEvents(challenges, parts, entries, seeds);
  const pool = members.filter(m => m.status === 'approved' && (!cls || m.cls === cls));
  const totals = new Map(pool.map(m => [m.id, 0]));
  for (const ev of events) {
    if (!totals.has(ev.memberId)) continue;
    if (from && ev.date < from) continue;
    if (to && ev.date > to) continue;
    totals.set(ev.memberId, totals.get(ev.memberId) + ev.points);
  }
  const order = new Map(pool.map((m, i) => [m.id, i]));
  const rows = [...totals.entries()]
    .map(([memberId, points]) => ({ memberId, points }))
    .sort((a, b) => b.points - a.points || order.get(a.memberId) - order.get(b.memberId));
  let rank = 0, last = null;
  rows.forEach((r, i) => { if (r.points !== last) { rank = i + 1; last = r.points; } r.rank = rank; });
  return rows;
}

// 한 회원의 seed 를 streakOf 에 넘길 모양으로
export function seedFor(seeds, memberId) {
  const n = seeds?.byMember?.[memberId] || 0;
  return n ? { date: seeds.date, n } : null;
}

function groupBy(arr, f) {
  const m = new Map();
  for (const x of arr) { const k = f(x); if (!m.has(k)) m.set(k, []); m.get(k).push(x); }
  return m;
}
