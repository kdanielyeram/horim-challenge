import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GUARD_BUFFER, GUARD_EVENTS, needsTopUp, backMethods, rewindSteps, startDepth, isFreshStart } from '../js/core/guard.js';

test('guards are filled only on events that count as a user action on phones', () => {
  // 터치 화면에서 pointerdown 은 '사용자 동작'이 아니다 → 크롬이 그때 쌓은 기록을 건너뛴다
  assert.ok(!GUARD_EVENTS.includes('pointerdown'));
  for (const e of ['pointerup', 'touchend', 'click', 'keydown']) assert.ok(GUARD_EVENTS.includes(e));
});

test('top up only while the user action is live and the buffer is not full', () => {
  assert.equal(needsTopUp(0, true), true);
  assert.equal(needsTopUp(GUARD_BUFFER, true), false);
  assert.equal(needsTopUp(3, false), false);        // 사용자 동작이 아닐 땐 쌓지 않는다
  assert.equal(needsTopUp(3, undefined), true);     // 확인할 수 없는 브라우저는 쌓는다
});

test('history guards are always used; CloseWatcher only in addition', () => {
  // 삼성 인터넷 31(설치 앱)은 CloseWatcher 가 있어도 뒤로 가기를 보내 주지 않는다(앱 점검 기록으로 확인)
  assert.deepEqual(backMethods({ CloseWatcher: function () {} }), { history: true, watcher: true });
  assert.deepEqual(backMethods({}), { history: true, watcher: false });
});

test('to let the next back close the app, rewind exactly to the first entry, never past it', () => {
  // 설치 앱에서 첫 기록보다 앞으로 가라는 명령은 아무 일도 안 일어난다 → 홈에서 아무리 눌러도 안 꺼졌던 원인
  assert.equal(rewindSteps(5), -5);
  assert.equal(rewindSteps(0), 0);
});

// 새로고침해도 뒤로 가기 받침이 다시 쌓이면 안 된다: 원래 받침 위에서 이어 간다
test('after a refresh the app keeps the guards it already had instead of starting a new pile', () => {
  assert.equal(startDepth({ horim: 'guard', i: 5 }), 5);
  assert.equal(startDepth({ horim: 'base', i: 0 }), 0);
  assert.equal(startDepth(null), 0);
  assert.equal(startDepth({ other: 1 }), 0);
  assert.equal(startDepth({ horim: 'guard', i: -2 }), 0);
  assert.equal(startDepth({ horim: 'guard', i: 99 }), 99);
});

test('a fresh launch marks its first entry as the base; a refresh does not', () => {
  assert.equal(isFreshStart(null), true);
  assert.equal(isFreshStart({ other: 1 }), true);
  assert.equal(isFreshStart({ horim: 'base', i: 0 }), false);
  assert.equal(isFreshStart({ horim: 'guard', i: 3 }), false);
});
