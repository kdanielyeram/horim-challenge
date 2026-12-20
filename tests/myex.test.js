import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createMyExercises, unitsFor } from '../js/core/myex.js';

const mem = () => { const m = new Map(); return { getItem: k => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)) }; };

test('an added exercise shows up in its category with the chosen counting method first', () => {
  const my = createMyExercises(mem());
  my.add('body', '  핸드스탠드 푸시업 ', 'reps');
  my.add('body', '물구나무 버티기', 'sec');
  assert.deepEqual(my.list('body').map(x => [x.name, x.units]), [['핸드스탠드 푸시업', ['reps', 'sec']], ['물구나무 버티기', ['sec', 'reps']]]);
  assert.deepEqual(my.list('gym'), []);
});

test('it survives a restart (kept on the device)', () => {
  const s = mem();
  createMyExercises(s).add('gym', '힙 쓰러스트', 'kg');
  assert.equal(createMyExercises(s).list('gym')[0].name, '힙 쓰러스트');
});

test('blank, too long, duplicates and names already in the list are refused', () => {
  const my = createMyExercises(mem());
  assert.throws(() => my.add('body', '   ', 'reps'), /이름/);
  assert.throws(() => my.add('body', 'x'.repeat(21), 'reps'), /20자/);
  assert.throws(() => my.add('body', '턱걸이', 'reps'), /이미/);
  my.add('body', '버피 점프', 'reps');
  assert.throws(() => my.add('body', '버피 점프', 'sec'), /이미/);
  assert.throws(() => my.add('body', '새 운동', 'lbs'), /세는 방식/);
});

test('removing takes it off the list', () => {
  const my = createMyExercises(mem());
  my.add('wod', '로프 클라이밍', 'reps');
  my.remove('wod', '로프 클라이밍');
  assert.deepEqual(my.list('wod'), []);
});

test('counting methods for each choice', () => {
  assert.deepEqual(unitsFor('kg'), ['kg', 'reps']);
  assert.deepEqual(unitsFor('km'), ['km', 'sec']);
});

test('a broken saved list does not crash the app', () => {
  const s = mem(); s.setItem('horim:my-ex', '{broken');
  assert.deepEqual(createMyExercises(s).list('body'), []);
});
