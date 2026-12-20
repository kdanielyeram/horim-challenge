import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GUARD_BUFFER, GUARD_EVENTS, needsTopUp, backMode } from '../js/core/guard.js';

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

test('use the phone back-button API when the browser has it, history otherwise', () => {
  assert.equal(backMode({ CloseWatcher: function () {} }), 'watcher');
  assert.equal(backMode({}), 'history');
});
