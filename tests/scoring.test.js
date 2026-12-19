import { test } from 'node:test';
import assert from 'node:assert/strict';
import { entryPoints, streakOf, streakPoints, completionBonus, leaderboard, isDayComplete } from '../js/core/scoring.js';

const daily = { id: 'c1', mode: 'daily', unit: 'reps', perSet: 50, sets: 3, days: 14 };
const total = { id: 'c2', mode: 'total', unit: 'reps', target: 300, days: 7, endDate: '2026-12-20' };
const part = (o = {}) => ({ id: 'p1', challengeId: 'c1', memberId: 'm1', status: 'active', startDate: '2026-12-01', ...o });
const e = (date, amount, o = {}) => ({ id: date + amount + Math.random(), participationId: 'p1', memberId: 'm1', date, amount, late: false, ...o });
const sum = arr => arr.reduce((s, x) => s + x.points, 0);

test('daily day = 10', () => {
  assert.equal(sum(entryPoints(daily, part(), [e('2026-12-10', 150)])), 10);
});

test('daily incomplete day = 0', () => {
  assert.equal(sum(entryPoints(daily, part(), [e('2026-12-10', 100)])), 0);
});

test('duplicate day counts once', () => {
  assert.equal(sum(entryPoints(daily, part(), [e('2026-12-10', 150), e('2026-12-10', 150)])), 10);
});

test('total 10% steps', () => {
  assert.equal(sum(entryPoints(total, part({ challengeId: 'c2' }), [e('2026-12-15', 90)])), 6);
});

test('total 100% bonus', () => {
  const pts = entryPoints(total, part({ challengeId: 'c2' }), [e('2026-12-15', 150), e('2026-12-16', 150)]);
  assert.equal(sum(pts), 40);
  assert.equal(sum(pts.filter(p => p.date === '2026-12-16')), 30);
});

test('total beyond target caps', () => {
  assert.equal(sum(entryPoints(total, part({ challengeId: 'c2' }), [e('2026-12-15', 900)])), 40);
});

test('streak day3 +2, day7 +10', () => {
  const days = ['2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05', '2026-12-06', '2026-12-07'];
  const { byDate } = streakOf(days, '2026-12-07');
  assert.equal(byDate.get('2026-12-07'), 7);
  assert.equal(sum(streakPoints(byDate)), 20);
});

test('streak resets after a gap and current counts through yesterday', () => {
  const s = streakOf(['2026-12-01', '2026-12-02', '2026-12-04', '2026-12-05'], '2026-12-06');
  assert.equal(s.byDate.get('2026-12-04'), 1);
  assert.equal(s.current, 2);
  assert.equal(streakOf(['2026-12-01'], '2026-12-06').current, 0);
});

test('invited completion +10', () => {
  const p = part({ invitedBy: 'm2' });
  const entries = Array.from({ length: 14 }, (_, i) => e(`2026-12-${String(i + 1).padStart(2, '0')}`, 150));
  assert.deepEqual(completionBonus(p, daily, entries), { date: '2026-12-14', points: 10 });
  assert.equal(completionBonus(part(), daily, entries), null);
  assert.equal(completionBonus(p, daily, entries.slice(0, 13)), null);
});

test('late entries same points', () => {
  assert.equal(sum(entryPoints(daily, part(), [e('2026-12-10', 150, { late: true })])), 10);
});

test('done unit completes with any entry', () => {
  assert.ok(isDayComplete({ unit: 'done', mode: 'daily' }, 1));
});

const members = [
  { id: 'm1', nickname: 'a', cls: '입시반', status: 'approved' },
  { id: 'm2', nickname: 'b', cls: '일반', status: 'approved' },
  { id: 'm3', nickname: 'c', cls: '입시반', status: 'approved' },
  { id: 'm4', nickname: 'd', cls: '입시반', status: 'pending' },
];
const parts = [
  { id: 'p1', challengeId: 'c1', memberId: 'm1', status: 'active', startDate: '2026-12-01' },
  { id: 'p2', challengeId: 'c1', memberId: 'm2', status: 'active', startDate: '2026-12-01' },
  { id: 'p3', challengeId: 'c1', memberId: 'm3', status: 'active', startDate: '2026-12-01' },
];
const entries = [
  { participationId: 'p1', memberId: 'm1', date: '2026-12-10', amount: 150 },
  { participationId: 'p2', memberId: 'm2', date: '2026-12-10', amount: 150 },
];

test('ties share rank and pending excluded', () => {
  const lb = leaderboard(members, [daily], parts, entries, { from: '2026-12-10', to: '2026-12-10' });
  assert.deepEqual(lb.map(r => [r.memberId, r.points, r.rank]), [['m1', 10, 1], ['m2', 10, 1], ['m3', 0, 3]]);
});

test('cls filter', () => {
  const lb = leaderboard(members, [daily], parts, entries, { from: '2026-12-10', to: '2026-12-10', cls: '입시반' });
  assert.deepEqual(lb.map(r => r.memberId), ['m1', 'm3']);
});

test('range excludes outside dates', () => {
  const lb = leaderboard(members, [daily], parts, entries, { from: '2026-12-11', to: '2026-12-12' });
  assert.ok(lb.every(r => r.points === 0));
});

test('fix: streak continues from a run that ended just before the loaded window', () => {
  const st = streakOf(['2026-12-10', '2026-12-11'], '2026-12-11', { date: '2026-12-09', n: 5 });
  assert.equal(st.current, 7);
  assert.equal(st.byDate.get('2026-12-11'), 7);
  assert.equal(streakOf(['2026-12-11'], '2026-12-11', { date: '2026-12-09', n: 5 }).current, 1);
});

test('fix: leaderboard counts the 7-day bonus using the seed', () => {
  const ch = { id: 'c1', mode: 'daily', unit: 'done', days: 30 };
  const ms = [{ id: 'm1', status: 'approved', cls: '일반' }];
  const es = [e('2026-12-10', 1), e('2026-12-11', 1)];
  const range = { from: '2026-12-11', to: '2026-12-11' };
  assert.equal(leaderboard(ms, [ch], [part()], es, range)[0].points, 10);
  const seeds = { date: '2026-12-09', byMember: { m1: 5 } };
  assert.equal(leaderboard(ms, [ch], [part()], es, { ...range, seeds })[0].points, 10 + 2 + 10);
});
