import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  todayKST, addDays, startDateFor, canRecordOn, isLate, backfillChoices,
  weekRange, monthRange, daysBetween,
} from '../js/core/dates.js';

const at = s => new Date(s);

test('KST date at UTC 15:00 is next day', () => {
  assert.equal(todayKST(at('2026-12-20T15:00:00Z')), '2026-12-21');
  assert.equal(todayKST(at('2026-12-20T14:59:59Z')), '2026-12-20');
});

test('tomorrow start is the next KST day', () => {
  assert.equal(startDateFor('tomorrow', at('2026-12-20T14:59:00Z')), '2026-12-21');
  assert.equal(startDateFor('today', at('2026-12-20T14:59:00Z')), '2026-12-20');
});

test('backfill window is today and the 6 days before', () => {
  const n = at('2026-12-20T03:00:00Z');
  assert.ok(canRecordOn('2026-12-20', n));
  assert.ok(canRecordOn('2026-12-14', n));
  assert.ok(!canRecordOn('2026-12-13', n));
  assert.ok(!canRecordOn('2026-12-21', n));
});

test('isLate for past days only', () => {
  const n = at('2026-12-20T03:00:00Z');
  assert.ok(isLate('2026-12-19', n));
  assert.ok(!isLate('2026-12-20', n));
});

test('backfill choices are 7 with labels', () => {
  const c = backfillChoices(at('2026-12-20T03:00:00Z'));
  assert.equal(c.length, 7);
  assert.deepEqual(c[0], { key: '2026-12-20', label: '오늘' });
  assert.deepEqual(c[1], { key: '2026-12-19', label: '어제' });
  assert.equal(c[6].key, '2026-12-14');
});

test('week starts monday', () => {
  assert.deepEqual(weekRange('2026-12-20'), { from: '2026-12-14', to: '2026-12-20' });
  assert.deepEqual(weekRange('2026-12-14'), { from: '2026-12-14', to: '2026-12-20' });
});

test('month range', () => {
  assert.deepEqual(monthRange('2026-02-10'), { from: '2026-02-01', to: '2026-02-28' });
});

test('addDays crosses month and year', () => {
  assert.equal(addDays('2026-12-31', 1), '2027-01-01');
  assert.equal(addDays('2026-03-01', -1), '2026-02-28');
});

test('daysBetween', () => {
  assert.equal(daysBetween('2026-12-14', '2026-12-20'), 6);
});

test('record uses fresh date', () => {
  assert.notEqual(todayKST(at('2026-12-20T14:59:59Z')), todayKST(at('2026-12-20T15:00:01Z')));
});

test('labelOf says 내일 for tomorrow', async () => {
  const { labelOf } = await import('../js/core/dates.js');
  assert.equal(labelOf('2026-12-21', at('2026-12-20T03:00:00Z')), '내일');
});

test('review: record sheet opened before midnight saves to the new day unless a past day was picked', async () => {
  const { recordDate } = await import('../js/core/dates.js');
  const opened = '2026-12-20';
  const after = at('2026-12-20T15:01:00Z'); // 12/21 00:01 KST
  assert.equal(recordDate({ picked: opened, openedOn: opened, now: after }), '2026-12-21');
  assert.equal(recordDate({ picked: '2026-12-18', openedOn: opened, now: after }), '2026-12-18');
  assert.equal(recordDate({ picked: opened, openedOn: opened, now: at('2026-12-20T10:00:00Z') }), '2026-12-20');
});
