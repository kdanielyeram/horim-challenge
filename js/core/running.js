// 러닝 거리 보기: 주간 · 월간 · 연간으로 나눠 합치고, 주간 · 월간 목표가 얼마나 찼는지 센다.
// days: { 'YYYY-MM-DD': km } — 서버 run_distance 가 하루씩 합쳐 준 값
import { addDays, weekRange, daysBetween } from './dates.js';

const r1 = n => Math.round(n * 10) / 10;
const WD = ['월', '화', '수', '목', '금', '토', '일'];
const two = n => String(n).padStart(2, '0');
const lastOfMonth = from => addDays(movePeriod('month', from, 1), -1);
const sumBetween = (days, from, to) => r1(Object.entries(days || {}).reduce((t, [d, v]) => (d >= from && d <= to ? t + Number(v) : t), 0));

export const RUN_VIEWS = [['week', '주간'], ['month', '월간'], ['year', '연간']];
export const GOAL_MAX = { week: 500, month: 2000 };

export function startOf(kind, day) {
  return kind === 'week' ? weekRange(day).from : kind === 'month' ? `${day.slice(0, 7)}-01` : `${day.slice(0, 4)}-01-01`;
}
export function movePeriod(kind, from, n) {
  if (kind === 'week') return addDays(from, 7 * n);
  const [y, m] = from.split('-').map(Number);
  if (kind === 'year') return `${y + n}-01-01`;
  const k = y * 12 + (m - 1) + n;
  return `${Math.floor(k / 12)}-${two((k % 12) + 1)}-01`;
}

export function runView(days, kind, start, today) {
  const cur = startOf(kind, today);
  const from = start && start <= cur ? startOf(kind, start) : cur;
  const to = addDays(movePeriod(kind, from, 1), -1);
  const md = d => `${Number(d.slice(5, 7))}/${Number(d.slice(8))}`;
  const bars = [];
  if (kind === 'year') {
    for (let m = 1; m <= 12; m++) {
      const f = `${from.slice(0, 4)}-${two(m)}-01`;
      bars.push({ key: f, label: String(m), name: `${m}월`, value: sumBetween(days, f, lastOfMonth(f)), now: f.slice(0, 7) === today.slice(0, 7), future: f > today });
    }
  } else {
    const n = daysBetween(from, to) + 1;
    for (let i = 0; i < n; i++) {
      const d = addDays(from, i);
      bars.push({ key: d, label: kind === 'week' ? WD[i] : i % 7 === 0 ? String(i + 1) : '', name: kind === 'week' ? `${md(d)}(${WD[i]})` : md(d), value: r1(Number(days?.[d]) || 0), now: d === today, future: d > today });
    }
  }
  const run = Object.entries(days || {}).filter(([, v]) => Number(v) > 0).map(([d]) => d);
  const title = kind === 'week' ? (from === cur ? '이번 주' : from === movePeriod('week', cur, -1) ? '지난주' : `${md(from)} ~ ${md(to)}`)
    : kind === 'month' ? `${Number(from.slice(0, 4))}년 ${Number(from.slice(5, 7))}월` : `${from.slice(0, 4)}년`;
  return { kind, from, to, title, bars, total: sumBetween(days, from, to), runDays: run.filter(d => d >= from && d <= to).length, hasPrev: run.some(d => d < from), hasNext: from < cur };
}

export function goalProgress(days, goals, today) {
  return [['week', '이번 주 목표'], ['month', '이번 달 목표']].filter(([k]) => goals?.[`${k}On`] && Number(goals[k]) > 0).map(([kind, label]) => {
    const from = startOf(kind, today), goal = Number(goals[kind]);
    const done = sumBetween(days, from, addDays(movePeriod(kind, from, 1), -1));
    return { kind, label, goal, done, ratio: Math.min(1, done / goal), left: Math.max(0, r1(goal - done)), reached: done >= goal };
  });
}

// 저장할 목표 다듬기(schema.sql set_run_goals 와 같은 규칙). 꺼도 적어 둔 숫자는 남겨 둔다.
export function cleanGoals(g = {}) {
  const out = {};
  for (const [k, name] of [['week', '주간'], ['month', '월간']]) {
    const v = g[k] == null || g[k] === '' ? null : r1(Number(g[k]));
    const on = !!g[`${k}On`], ok = v != null && v >= 1 && v <= GOAL_MAX[k];
    if (on && !ok) throw new Error(`${name} 목표는 1~${GOAL_MAX[k]}km로 적어 주세요`);
    out[`${k}On`] = on; out[k] = ok ? v : null;
  }
  return out;
}
