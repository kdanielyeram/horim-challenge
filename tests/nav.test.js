import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createNav } from '../js/core/nav.js';

const clock = () => { let t = 0; const f = () => t; f.adv = ms => { t += ms; }; return f; };

test('overlay closes first', () => {
  const nav = createNav();
  nav.push({ id: 'detail' });
  nav.openOverlay({ id: 'sheet' });
  assert.equal(nav.back().action, 'close-overlay');
  assert.equal(nav.state().overlays.length, 0);
  assert.equal(nav.state().stack.length, 1);
});

test('dirty screen asks before leaving and keeps state', () => {
  const nav = createNav();
  nav.push({ id: 'compose' });
  nav.setDirty(true);
  assert.equal(nav.back().action, 'confirm-leave');
  assert.equal(nav.state().stack.length, 1);
  nav.forceBack();
  assert.equal(nav.state().stack.length, 0);
});

test('pop then to-home', () => {
  const nav = createNav();
  nav.switchTab('settings');
  nav.push({ id: 'settings-profile' });
  assert.equal(nav.back().action, 'pop');
  assert.equal(nav.state().tab, 'settings');
  assert.equal(nav.back().action, 'to-home');
  assert.equal(nav.state().tab, 'home');
});

test('home: exit hint then exit within 2s', () => {
  const now = clock();
  const nav = createNav({ now });
  assert.equal(nav.back().action, 'exit-hint');
  now.adv(1500);
  assert.equal(nav.back().action, 'exit');
});

test('home: second press after 2s is a new hint', () => {
  const now = clock();
  const nav = createNav({ now });
  nav.back();
  now.adv(2500);
  assert.equal(nav.back().action, 'exit-hint');
});

test('rapid back presses handle one step each', () => {
  const nav = createNav();
  nav.switchTab('community');
  nav.push({ id: 'post' });
  nav.openOverlay({ id: 'photo' });
  nav.openOverlay({ id: 'menu' });
  const acts = [nav.back(), nav.back(), nav.back(), nav.back()].map(r => r.action);
  assert.deepEqual(acts, ['close-overlay', 'close-overlay', 'pop', 'to-home']);
});

test('switching tab clears the stack', () => {
  const nav = createNav();
  nav.push({ id: 'a' });
  nav.switchTab('record');
  assert.equal(nav.state().stack.length, 0);
});

test('closeOverlay by id removes that overlay', () => {
  const nav = createNav();
  nav.openOverlay({ id: 'x' });
  nav.openOverlay({ id: 'y' });
  nav.closeOverlay('x');
  assert.deepEqual(nav.state().overlays.map(o => o.id), ['y']);
});

test('back from any tab goes straight home, not through every visited tab', () => {
  const now = clock();
  const nav = createNav({ now });
  nav.switchTab('record');
  nav.switchTab('challenge');
  nav.switchTab('settings');
  nav.switchTab('home');
  nav.switchTab('community');
  assert.deepEqual(nav.back(), { action: 'to-home' });   // 커뮤니티 → 바로 홈
  assert.equal(nav.state().tab, 'home');
  assert.equal(nav.back().action, 'exit-hint');           // 홈에서 한 번 더 → 종료 안내
  now.adv(500);
  assert.equal(nav.back().action, 'exit');
});

test('a detail screen goes back one step, then its tab goes home', () => {
  const nav = createNav();
  nav.switchTab('settings');
  nav.push({ id: 'notices' });
  nav.push({ id: 'notice' });
  assert.equal(nav.back().action, 'pop');
  assert.equal(nav.back().action, 'pop');
  assert.deepEqual(nav.back(), { action: 'to-home' });
});
