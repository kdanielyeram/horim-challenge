// nav 상태기계를 브라우저 history · 화면 DOM · 애니메이션에 연결.
import { GUARD_EVENTS, needsTopUp, backMethods, rewindSteps, startDepth, isFreshStart } from '../core/guard.js';
import { createBackLog } from '../core/backlog.js';
import { createNav } from '../core/nav.js';
import { snapshot, restorePlan } from '../core/where.js';

const WHERE = 'horim:where';
import { setOverlayHooks, confirm, toast, reduced } from './motion.js';

const TABS = ['home', 'challenge', 'community', 'record', 'settings'];
const defs = new Map();
let dirtySaved = true;
let nav = createNav();
const overlayClosers = new Map();   // id → close(fromBack)
let root, tabbar;
let layers = [];                    // [{id, el, inst}] — 0번은 탭 루트
let busy = Promise.resolve();
let depth = 0;                      // base 위로 쌓인 가드 수
const listeners = new Set();

export const router = {
  register(id, def) { defs.set(id, def); },
  start(rootId = 'home') {
    root = document.getElementById('screen-root');
    tabbar = document.getElementById('tabbar');
    tabbar.addEventListener('click', e => {
      const b = e.target.closest('[data-tab]');
      if (b) router.tab(b.dataset.tab);
    });
    setOverlayHooks({
      open(id, close) { overlayClosers.set(id, close); nav.openOverlay({ id }); },
      closed(id) { overlayClosers.delete(id); nav.closeOverlay(id); },
    });
    // 새로고침이면 이미 쌓인 받침을 그대로 이어 쓴다 (새로 쌓지 않음)
    const fresh = isFreshStart(history.state);
    if (fresh) history.replaceState({ horim: 'base', i: 0 }, '');
    depth = startDepth(history.state);
    addEventListener('popstate', onPop);
    backLog.add(`시작 · 방식 ${mode} · history ${history.length} · 받침 ${depth}${depth ? ' (새로고침, 이어 씀)' : ''}`);
    addEventListener('pagehide', () => backLog.add(`앱 닫힘/숨김 · history ${history.length} · 받침 ${depth}`));
    if (methods.watcher) arm();
    // 탭할 때마다: 받침을 한 칸 채우고(history), 뒤로 가기 감시도 다시 켠다(watcher)
    const onTap = () => {
      if (needsTopUp(depth, navigator.userActivation?.isActive)) pushGuard();
      if (methods.watcher) arm();
    };
    GUARD_EVENTS.forEach(ev => addEventListener(ev, onTap, { capture: true, passive: true }));
    setupEdgeSwipe();
    nav = createNav({ home: rootId });
    // 새로고침이면 보던 탭·화면을 그대로 다시 연다
    let plan = null;
    if (!fresh) { try { plan = restorePlan(JSON.parse(sessionStorage.getItem(WHERE) || 'null'), rootId, TABS); } catch { plan = null; } }
    if (!plan) { renderTab(rootId, 'none'); return; }
    if (plan.tab !== rootId) nav.switchTab(plan.tab);
    renderTab(plan.tab, 'none');
    for (const x of plan.stack) {
      if (!defs.has(x.id)) break;
      try {
        const under = layers[layers.length - 1];
        const layer = mount(x.id, x.params);
        nav.push({ id: x.id, params: x.params });
        layers.push(layer);
        if (under) under.el.style.visibility = 'hidden';
      } catch (e) { console.error(e); break; }
    }
    updateTabbar();
    backLog.add(`새로고침 → ${plan.tab}${plan.stack.length ? ` + 화면 ${plan.stack.length}개` : ''} 그대로`);
  },
  // 당겨서 새로고침: 보던 화면을 그 자리에서 새로 그린다 (탭·열린 화면·뒤로 가기 그대로)
  reload() {
    if (nav.top()?.dirty) { toast('작성 중일 땐 새로고침하지 않아요'); return Promise.resolve(); }   // 적던 내용 보호
    closeAllOverlays();
    return queue(async () => {
      const top = layers[layers.length - 1];
      if (!top) return;
      const fresh = mount(top.id, top.params);
      fresh.el.scrollTop = 0;
      layers[layers.length - 1] = fresh;
      unmount(top);
      fresh.el.animate([{ opacity: 0.4 }, { opacity: 1 }], { duration: 220 });
      updateTabbar();
    });
  },
  tab(t) {
    if (!TABS.includes(t)) return;
    const s = nav.state();
    if (s.tab === t && !s.stack.length) { layers[0]?.inst?.scrollTop?.(); scrollTop(layers[0]?.el); return; }
    closeAllOverlays();
    nav.switchTab(t);
    queue(() => renderTab(t, 'fade'));
  },
  go(id, params = {}) {
    hideKeyboard();
    nav.push({ id, params });
    queue(() => pushLayer(id, params));
  },
  // 머리글의 ← 버튼: 하드웨어 뒤로 가기와 같은 규칙.
  back() { handleBack(); },
  // saved: 나가도 임시 저장이 되는 화면인지(아니면 "사라져요"라고 정직하게 안내)
  markDirty(v, { saved = true } = {}) { nav.setDirty(v); dirtySaved = saved; },
  isDirty: () => !!nav.top()?.dirty,
  refresh() { layers.forEach(l => l.inst?.refresh?.()); },
  current: () => nav.state(),
  onChange(f) { listeners.add(f); return () => listeners.delete(f); },
  // 로그인 전/후처럼 뿌리 화면 자체가 바뀔 때. home 이 뒤로 가기의 마지막 화면이 된다.
  reset(rootId, mode = 'fade') { hideKeyboard(); closeAllOverlays(); nav = createNav({ home: rootId }); return queue(() => renderTab(rootId, mode)); },
};

// 화면이 바뀌면 폰 키보드를 내린다(앞 화면 입력칸이 포커스를 쥐고 있으면 다음 화면 키패드 위로 키보드가 뜬다).
function hideKeyboard() { const a = document.activeElement; if (a && a !== document.body && a.matches?.('input, textarea, select')) a.blur(); }

function queue(fn) { busy = busy.then(fn).catch(e => console.error(e)); return busy; }

// ── 안드로이드 뒤로 가기
// 1) CloseWatcher(폰 뒤로 가기 전용 기능)가 있으면: 뒤로 가기를 직접 받는다. 한 번 받으면 다시 켠다.
// 2) 없으면 history 받침: 크롬·삼성 인터넷은 '사용자 동작 없이' 쌓인 기록을 건너뛰고,
//    탭 한 번에 건너뛰지 않는 기록은 한 칸뿐이라 탭할 때마다 한 칸씩만 채운다.
const methods = backMethods(window);
const mode = methods.watcher ? 'history+watcher' : 'history';
export const backLog = createBackLog(localStorage);
// 점검 화면용: 이 폰의 뒤로 가기 관련 정보
export const backInfo = () => ({ mode, closeWatcher: typeof window.CloseWatcher, userActivation: !!navigator.userActivation, depth, historyLength: history.length, armed: !!watcher,
  displayMode: ['standalone', 'minimal-ui', 'browser'].find(m => matchMedia(`(display-mode: ${m})`).matches) || '?' });
let watcher = null;
function arm() {
  if (watcher) return;
  try {
    watcher = new CloseWatcher();
    watcher.onclose = () => { watcher = null; backLog.add('뒤로 가기 받음(CloseWatcher)'); handleBack({ from: 'watcher' }); };
    backLog.add('뒤로 가기 감시 켬');
  } catch (e) { watcher = null; backLog.add(`감시 켜기 실패: ${e?.name || e}`); }
}

function disarm() { if (watcher) { const w = watcher; watcher = null; w.onclose = null; try { w.destroy(); } catch { /* 괜찮다 */ } } }

function pushGuard() {
  depth += 1;
  history.pushState({ horim: 'guard', i: depth }, '');
  backLog.add(`받침 쌓음 → ${depth} (사용자 동작 ${navigator.userActivation ? navigator.userActivation.isActive : '알 수 없음'})`);
}

let rewinding = false;
// 종료 준비: 감시를 끄고 첫 기록까지 되감는다 → 다음 뒤로 가기는 폰이 받아 앱을 닫는다
function readyToExit() {
  disarm();
  const n = rewindSteps(depth);
  if (n) { rewinding = true; history.go(n); }
  backLog.add(`종료 준비 · 되감기 ${n}`);
}

function onPop(e) {
  depth = e.state?.horim ? e.state.i : 0;
  if (rewinding) { rewinding = false; backLog.add(`되감기 끝 → 받침 ${depth}`); return; }
  backLog.add(`뒤로 가기 받음(history) → 받침 ${depth}`);
  handleBack({ from: 'history' });
}

async function handleBack({ from = 'button' } = {}) {
  const fromHistory = from === 'history';
  hideKeyboard();
  const s = nav.state();
  const topOverlay = s.overlays[s.overlays.length - 1];
  const r = nav.back();
  backLog.add(`처리: ${r.action}${r.tab ? ' ' + r.tab : ''} (${from})`);
  // 앱 안에 머무를 때: 다음 뒤로 가기도 앱이 받게 한다
  const keep = () => { if (from === 'watcher') arm(); else if (fromHistory && depth === 0) pushGuard(); };
  switch (r.action) {
    case 'close-overlay': {
      keep();
      const c = overlayClosers.get(topOverlay.id);
      overlayClosers.delete(topOverlay.id);
      c?.();
      break;
    }
    case 'confirm-leave': {
      keep();
      const ok = await confirm(dirtySaved
        ? { title: '작성 중인 내용이 있어요', body: '나가도 임시 저장돼서 다시 들어오면 이어서 쓸 수 있어요.', ok: '나가기', cancel: '계속 쓰기' }
        : { title: '바꾼 내용이 저장되지 않았어요', body: '지금 나가면 고친 내용은 사라져요.', ok: '나가기', danger: true, cancel: '계속 고치기' });
      if (ok) { nav.forceBack(); queue(() => popLayer()); }
      break;
    }
    case 'pop': keep(); queue(() => popLayer()); break;
    case 'to-home':
      keep();
      queue(() => renderTab(nav.state().tab, 'fade'));   // 로그인 전엔 첫 화면이 '홈'이다
      break;
    case 'exit-hint':
    case 'exit':
      if (from === 'button') { toast('한 번 더 누르면 앱이 종료돼요'); break; }   // 화면 속 ← 버튼으론 앱을 닫지 않는다
      readyToExit();
      toast('한 번 더 누르면 앱이 종료돼요');
      break;
  }
}

function closeAllOverlays() {
  for (const [id, c] of [...overlayClosers]) { overlayClosers.delete(id); nav.closeOverlay(id); c(); }
}

function mount(id, params) {
  const def = defs.get(id);
  if (!def) throw new Error(`화면 없음: ${id}`);
  const el = document.createElement('div');
  el.className = `screen ${def.tabbar === false ? 'no-tabbar' : ''}`;
  el.dataset.screen = id;
  root.append(el);
  const inst = def.render(el, params, router) || {};
  return { id, el, inst, def, params };
}

function unmount(layer) {
  layer.inst?.cleanup?.();
  layer.el.remove();
}

function updateTabbar() {
  const s = nav.state();
  const top = layers[layers.length - 1];
  const show = top && top.def.tabbar !== false;
  tabbar.classList.toggle('hidden', !show);
  tabbar.querySelectorAll('[data-tab]').forEach(b => b.classList.toggle('on', b.dataset.tab === s.tab));
  listeners.forEach(f => f(s));
  try { sessionStorage.setItem(WHERE, JSON.stringify(snapshot(s))); } catch { /* 저장 못 해도 괜찮다 */ }
}

async function renderTab(tab, mode) {
  const old = layers;
  layers = [];
  const layer = mount(tab, {});
  layers.push(layer);
  updateTabbar();
  if (mode === 'fade' && !reduced() && old.length) {
    const outs = old.map(l => l.el.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 120, fill: 'forwards' }).finished);
    layer.el.animate([{ opacity: 0, transform: 'translateY(10px)' }, { opacity: 1, transform: 'none' }],
      { duration: 280, easing: 'cubic-bezier(.22,1,.36,1)' });
    await Promise.all(outs);
  }
  old.forEach(unmount);
}

async function pushLayer(id, params) {
  const under = layers[layers.length - 1];
  const layer = mount(id, params);
  layers.push(layer);
  updateTabbar();
  if (reduced()) { layer.el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 150 }); return; }
  const dur = 320, easing = 'cubic-bezier(.22,1,.36,1)';
  layer.el.style.boxShadow = '-12px 0 32px rgba(0,0,0,.10)';
  under?.el.animate([{ transform: 'none', filter: 'brightness(1)' }, { transform: 'translateX(-28%)', filter: 'brightness(.92)' }], { duration: dur, easing, fill: 'forwards' });
  await layer.el.animate([{ transform: 'translateX(100%)' }, { transform: 'none' }], { duration: dur, easing }).finished;
  layer.el.style.boxShadow = '';
  if (under) under.el.style.visibility = 'hidden';
}

async function popLayer() {
  if (layers.length < 2) return;
  const top = layers.pop();
  const under = layers[layers.length - 1];
  under.el.style.visibility = '';
  under.el.getAnimations().forEach(a => a.cancel());
  updateTabbar();
  under.inst?.refresh?.();
  if (reduced()) { unmount(top); return; }
  const dur = 280, easing = 'cubic-bezier(.32,.72,0,1)';
  under.el.animate([{ transform: 'translateX(-28%)', filter: 'brightness(.92)' }, { transform: 'none', filter: 'brightness(1)' }], { duration: dur, easing });
  const cur = new DOMMatrix(getComputedStyle(top.el).transform).m41 || 0;
  await top.el.animate([{ transform: `translateX(${cur}px)` }, { transform: 'translateX(100%)' }], { duration: dur, easing, fill: 'forwards' }).finished;
  unmount(top);
}

function scrollTop(el) { el?.scrollTo({ top: 0, behavior: reduced() ? 'auto' : 'smooth' }); }

// 아이폰 홈 화면 앱에는 뒤로 버튼이 없어서, 왼쪽 끝에서 밀면 뒤로 가기.
function setupEdgeSwipe() {
  let sx = null, sy = 0, layer = null, dx = 0;
  addEventListener('touchstart', e => {
    const t = e.touches[0];
    const appLeft = document.getElementById('app').getBoundingClientRect().left;
    if (t.clientX - appLeft > 22 || layers.length < 2 || nav.state().overlays.length) return;
    sx = t.clientX; sy = t.clientY; dx = 0; layer = layers[layers.length - 1];
  }, { passive: true });
  addEventListener('touchmove', e => {
    if (sx == null) return;
    const t = e.touches[0];
    dx = Math.max(0, t.clientX - sx);
    if (Math.abs(t.clientY - sy) > 40 && dx < 20) { sx = null; return; }
    layer.el.style.transform = `translateX(${dx}px)`;
  }, { passive: true });
  addEventListener('touchend', () => {
    if (sx == null) return;
    sx = null;
    const w = layer.el.offsetWidth;
    if (dx > w * 0.33) {
      if (nav.top()?.dirty) { layer.el.style.transform = ''; handleBack(); return; }
      handleBack();
    } else {
      const from = dx;
      layer.el.style.transform = '';
      layer.el.animate([{ transform: `translateX(${from}px)` }, { transform: 'none' }], { duration: 200, easing: 'ease-out' });
    }
  });
}
