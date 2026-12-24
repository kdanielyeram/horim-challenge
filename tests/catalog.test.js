import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fmtAmount, CATALOG, GRADES, CLASSES, validateChallenge, describe, dailyAmount, DIVISIONS, divisionOf, STUDENT_BELTS, ADULT_BELTS, beltsFor, itemsFor } from '../js/core/catalog.js';

test('grades are exactly 중3 and up', () => {
  assert.deepEqual(GRADES, ['중3', '고1', '고2', '고3', '성인', '사범']);
  assert.ok(!GRADES.some(g => /중[12]|초/.test(g)));
});

test('classes are divisions', () => assert.deepEqual(CLASSES, ['중등부', '고등부', '성인부']));

test('poomsae lists', () => {
  const tkd = CATALOG.find(c => c.id === 'tkd');
  assert.equal(tkd.groups.find(g => g.id === 'poomsae-geup').items.length, 8);
  assert.ok(tkd.groups.find(g => g.id === 'poomsae-dan').items.includes('일여'));
  assert.ok(tkd.groups.find(g => g.id === 'kicks').items.includes('턴차기'));
});

test('categories cover tkd, bodyweight, gym, wod', () => {
  assert.deepEqual(CATALOG.map(c => c.id), ['tkd', 'body', 'gym', 'wod']);
});

test('total mode needs endDate', () => {
  const r = validateChallenge({ title: 'x', mode: 'total', target: 300, exercise: '옆차기', unit: 'reps' });
  assert.equal(r.ok, false);
  assert.equal(r.field, 'endDate');
});

test('daily mode needs days', () => {
  const r = validateChallenge({ mode: 'daily', exercise: '푸시업', unit: 'reps', perSet: 50, sets: 3 });
  assert.equal(r.field, 'days');
});

test('exercise required', () => {
  assert.equal(validateChallenge({ mode: 'daily', unit: 'reps', perSet: 10, sets: 1, days: 3 }).field, 'exercise');
});

test('valid daily', () => {
  assert.deepEqual(validateChallenge({ mode: 'daily', exercise: '푸시업', unit: 'reps', perSet: 50, sets: 3, days: 14 }), { ok: true });
});

test('describe total', () => {
  assert.equal(describe({ mode: 'total', exercise: '옆차기', unit: 'reps', target: 300, days: 7 }), '옆차기 300회 · 7일 안에');
});

test('describe daily sets', () => {
  assert.equal(describe({ mode: 'daily', exercise: '푸시업', unit: 'reps', perSet: 50, sets: 3, days: 14 }), '푸시업 50회 × 3세트 · 매일 · 14일');
});

test('describe side and seconds', () => {
  assert.equal(describe({ mode: 'daily', exercise: '옆차기', side: 'R', unit: 'reps', perSet: 30, sets: 3, days: 14 }), '옆차기 오른발 30회 × 3세트 · 매일 · 14일');
  assert.equal(describe({ mode: 'daily', exercise: '플랭크', unit: 'sec', target: 120, days: 7 }), '플랭크 2분 · 매일 · 7일');
});

test('describe weight and done', () => {
  assert.equal(describe({ mode: 'daily', exercise: '스쿼트', unit: 'kg', weight: 60, perSet: 10, sets: 5, days: 10 }), '스쿼트 60kg 10회 × 5세트 · 매일 · 10일');
  assert.equal(describe({ mode: 'daily', exercise: 'Fran', unit: 'done', days: 5 }), 'Fran 완료 · 매일 · 5일');
});

test('dailyAmount', () => {
  assert.equal(dailyAmount({ unit: 'reps', perSet: 50, sets: 3 }), 150);
  assert.equal(dailyAmount({ unit: 'sec', target: 120 }), 120);
  assert.equal(dailyAmount({ unit: 'done' }), 1);
});

test('review2: days must be a whole number from 1 to 100', () => {
  const base = { mode: 'daily', exercise: '플랭크', unit: 'sec', target: 60 };
  assert.equal(validateChallenge({ ...base, days: 365 }).field, 'days');
  assert.equal(validateChallenge({ ...base, days: 7.5 }).field, 'days');
  assert.equal(validateChallenge({ ...base, days: 100 }).ok, true);
  assert.equal(validateChallenge({ mode: 'total', exercise: '옆차기', unit: 'reps', target: 300, endDate: 'x', days: 0 }).field, 'days');
});

test('division comes from grade', () => {
  assert.deepEqual(DIVISIONS, ['중등부', '고등부', '성인부']);
  assert.equal(divisionOf('중3'), '중등부');
  assert.equal(divisionOf('고2'), '고등부');
  assert.equal(divisionOf('성인'), '성인부');
  assert.equal(divisionOf('사범'), '성인부');
});

test('belt lists: students get 높은 steps then 품·단, adults plain colors then 단', () => {
  assert.deepEqual(STUDENT_BELTS.slice(0, 11), ['흰띠', '높은 흰띠', '노란띠', '높은 노란띠', '초록띠', '높은 초록띠', '파란띠', '높은 파란띠', '빨간띠', '높은 빨간띠', '1품']);
  assert.ok(STUDENT_BELTS.includes('4품') && STUDENT_BELTS.includes('1단'));
  assert.deepEqual(ADULT_BELTS.slice(0, 6), ['흰띠', '노란띠', '초록띠', '파란띠', '빨간띠', '1단']);
  assert.ok(!ADULT_BELTS.some(b => b.startsWith('높은') || b.endsWith('품')));
  assert.equal(beltsFor('고1'), STUDENT_BELTS);
  assert.equal(beltsFor('성인'), ADULT_BELTS);
  assert.ok(ADULT_BELTS.includes('9단'));
});

test('record summary reads minutes and seconds, intensity out of 10', async () => {
  const { workoutSummary, intensityColor } = await import('../js/core/catalog.js');
  assert.equal(workoutSummary({ kind: 'kick', amount: 2430, unit: 'sec', intensity: 7 }), '40분 30초 · 강도 7');
  assert.equal(workoutSummary({ kind: 'kick', amount: 2400, unit: 'sec', intensity: 1 }), '40분 · 강도 1');
  assert.equal(workoutSummary({ kind: 'kick', amount: 45, unit: 'sec', intensity: 3 }), '45초 · 강도 3');
  assert.equal(workoutSummary({ kind: 'run', amount: 5.5, unit: 'km', intensity: 10 }), '5.5km · 강도 10');
  // 쉬울수록 옅고, 힘들수록 진하다
  const alpha = n => Number(intensityColor(n).match(/([\d.]+)\)$/)[1]);
  assert.ok(alpha(1) < alpha(5) && alpha(5) < alpha(10));
});

test('records offer the same sub-exercises as challenges, incl. spinning kicks', async () => {
  const { itemsFor, workoutSummary } = await import('../js/core/catalog.js');
  const kicks = itemsFor('kick').flatMap(g => g.items);
  for (const k of ['턴차기', '뒤후려차기', '540', '720', '역턴', '돌3방', '앞3방', '가위3방', '옆3방']) assert.ok(kicks.includes(k), k);
  const poom = itemsFor('poomsae').flatMap(g => g.items);
  for (const k of ['태극 1장', '태극 2장', '태백', '평원']) assert.ok(poom.includes(k), k);
  assert.deepEqual(itemsFor('run').flatMap(g => g.items), ['러닝', '인터벌 달리기', '걷기']);
  assert.equal(workoutSummary({ kind: 'kick', amount: 1800, unit: 'sec', intensity: 7, items: ['540', '턴차기'] }), '540 · 턴차기 · 30분 · 강도 7');
});

// 종목마다 알맞은 세는 방식이 첫 번째로 나와야 한다 (푸시업을 골라 이름만 턱걸이로 적는 일이 없게)
const findEx = (cat, name) => CATALOG.find(c => c.id === cat).groups.find(g => g.items.includes(name));
test('bodyweight has pull-ups and the right way to count each exercise', () => {
  assert.equal(findEx('body', '턱걸이')?.units[0], 'reps');
  assert.equal(findEx('body', '딥스')?.units[0], 'reps');
  assert.equal(findEx('body', '매달리기')?.units[0], 'sec');
  assert.equal(findEx('body', '플랭크')?.units[0], 'sec');
  assert.equal(findEx('body', '줄넘기')?.units.includes('sec'), true);
  assert.equal(findEx('gym', '랫풀다운')?.units[0], 'kg');
  assert.equal(findEx('tkd', '다리 찢기')?.units[0], 'sec');
  assert.equal(findEx('tkd', '쉐도우 겨루기')?.units[0], 'sec');
  assert.equal(findEx('wod', '러닝')?.units[0], 'km');
});

test('no exercise name repeats inside one category, and every group has a counting method', () => {
  for (const c of CATALOG) {
    const names = c.groups.flatMap(g => g.items);
    assert.equal(new Set(names).size, names.length, c.id);
    for (const g of c.groups) assert.ok(g.units.length && g.units.every(u => ['reps', 'sec', 'km', 'kg', 'done'].includes(u)), g.id);
  }
});

test('record sub-items for fitness include pull-ups and holds', () => {
  const names = itemsFor('fitness').flatMap(g => g.items);
  assert.ok(names.includes('턱걸이') && names.includes('플랭크'));
  assert.ok(itemsFor('etc').flatMap(g => g.items).includes('다리 찢기'));
});

test('every kick is counted in reps, both in challenges and in records', async () => {
  const { CATALOG, workoutKind, workoutSummary } = await import('../js/core/catalog.js');
  const tkd = CATALOG.find(c => c.id === 'tkd');
  for (const id of ['kicks', 'spin']) assert.deepEqual(tkd.groups.find(g => g.id === id).units, ['reps'], id);
  assert.equal(workoutKind('kick').unit, 'reps');
  assert.equal(workoutSummary({ kind: 'kick', amount: 150, unit: 'reps', intensity: 6, items: ['턴차기'] }), '턴차기 · 150회 · 강도 6');
  // 예전에 시간으로 올린 기록은 그대로 시간으로 보인다
  assert.equal(workoutSummary({ kind: 'kick', amount: 90, unit: 'sec', intensity: 6 }), '1분 30초 · 강도 6');
});

test('every exercise has a counting method, and the record input follows the picked one', async () => {
  const { CATALOG, unitsOf, recordUnits, REC_UNITS, UNITS } = await import('../js/core/catalog.js');
  for (const g of CATALOG.flatMap(c => c.groups)) for (const it of g.items) {
    const us = unitsOf(it, g);
    assert.ok(us.length && us.every(u => UNITS[u]), it);
  }
  assert.deepEqual(recordUnits('fitness', ['윗몸일으키기']), ['reps']);
  assert.deepEqual(recordUnits('fitness', ['플랭크']), ['sec']);
  assert.deepEqual(recordUnits('fitness', ['플랭크', '푸시업']), ['reps']);   // 마지막에 고른 종목 기준
  assert.deepEqual(recordUnits('fitness', ['마운틴클라이머']), ['sec', 'reps']);
  assert.deepEqual(recordUnits('fitness', ['벤치프레스']), ['reps']);   // 무게 운동은 횟수로
  assert.deepEqual(recordUnits('kick', ['턴차기']), ['reps']);
  assert.deepEqual(recordUnits('etc', ['다리 찢기']), ['sec']);
  assert.deepEqual(recordUnits('run', []), REC_UNITS.run);
  assert.deepEqual(recordUnits('fitness', ['내 운동'], { '내 운동': 'reps' }), ['reps', 'sec']);
  assert.deepEqual(unitsOf('윗몸일으키기'), ['reps']);
  assert.deepEqual(unitsOf('마운틴클라이머'), ['sec', 'reps']);
});

test('per-exercise lines: fields by method, Korean errors naming the exercise, a total for the feed', async () => {
  const { normParts, partsTotal, partUnits, partText, workoutSummary, MAX_ITEMS } = await import('../js/core/catalog.js');
  assert.equal(MAX_ITEMS, 5);
  assert.deepEqual(partUnits('푸시업'), ['reps']);
  assert.deepEqual(partUnits('딥스'), ['reps']);
  assert.deepEqual(partUnits('플랭크'), ['sec']);
  assert.deepEqual(partUnits('벤치프레스'), ['kg', 'reps']);
  assert.deepEqual(partUnits('러닝'), ['km', 'sec']);
  assert.deepEqual(partUnits('내 운동', 'kg'), ['kg', 'reps']);
  const ps = normParts([{ name: '푸시업', unit: 'reps', amount: '20', sets: '3' }, { name: '플랭크', unit: 'sec', amount: 90, sets: '' }, { name: '벤치프레스', unit: 'kg', amount: 10, sets: 3, weight: '60' }]);
  assert.deepEqual(partsTotal(ps), { unit: 'reps', amount: 90 });
  assert.equal(partText(ps[2]), '60kg 10회 × 3세트');
  assert.equal(workoutSummary({ kind: 'fitness', parts: ps, intensity: 6 }), '푸시업 20회 × 3세트 · 플랭크 1분 30초 · 벤치프레스 60kg 10회 × 3세트 · 강도 6');
  assert.throws(() => normParts([{ name: '딥스', unit: 'reps', amount: '' }]), /딥스: 몇 회/);
  assert.throws(() => normParts([{ name: '벤치프레스', unit: 'kg', amount: 5 }]), /벤치프레스: 무게/);
  assert.throws(() => normParts(Array.from({ length: 6 }, (_, i) => ({ name: `a${i}`, unit: 'reps', amount: 1 }))), /5개까지/);
});

test('a regular record counts toward a challenge only for the same exercise in a matching unit', async () => {
  const { challengeShare } = await import('../js/core/catalog.js');
  const ps = [{ name: '푸시업', unit: 'reps', amount: 20, sets: 3 }, { name: '푸시업', unit: 'reps', amount: 15, sets: 1 }, { name: '플랭크', unit: 'sec', amount: 60, sets: 2 }, { name: '벤치프레스', unit: 'kg', amount: 10, sets: 3, weight: 60 }];
  assert.equal(challengeShare({ exercise: '푸시업', unit: 'reps' }, ps), 75);       // 20×3 + 15
  assert.equal(challengeShare({ exercise: '플랭크', unit: 'sec' }, ps), 120);       // 60초 × 2세트
  assert.equal(challengeShare({ exercise: '플랭크', unit: 'reps' }, ps), 0);        // 세는 방식이 다르면 안 더한다
  assert.equal(challengeShare({ exercise: '스쿼트', unit: 'reps' }, ps), 0);        // 다른 종목
  assert.equal(challengeShare({ exercise: '벤치프레스', unit: 'kg', weight: 60 }, ps), 30);
  assert.equal(challengeShare({ exercise: '벤치프레스', unit: 'kg', weight: 80 }, ps), 0);   // 정한 무게보다 가벼우면 안 친다
  assert.equal(challengeShare({ exercise: '벤치프레스', unit: 'reps' }, ps), 30);
  assert.equal(challengeShare({ exercise: '플랭크', unit: 'done' }, ps), 1);
  assert.equal(challengeShare({ exercise: '러닝', unit: 'km' }, [{ name: '러닝', unit: 'km', amount: 3.25 }]), 3.3);
  assert.equal(challengeShare({ exercise: '푸시업', unit: 'reps' }, null), 0);
});

test('fix: added-up distances never show float dust', () => {
  assert.equal(fmtAmount('km', 0.1 + 0.2), '0.3km');
  assert.equal(fmtAmount('km', 3), '3km');
});
