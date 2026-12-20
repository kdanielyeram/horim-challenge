// 애니메이션 · 시트 · 토스트 · 확인창 · 낙관 찍기.
export const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

// 감쇠 스프링을 프레임 단위로 풀어 WAAPI 키프레임 진행값(0→1)으로 만든다.
export function springCurve({ stiffness = 380, damping = 32, mass = 1, velocity = 0 } = {}) {
  const dt = 1 / 120;
  let x = 0, v = velocity;
  const pts = [0];
  for (let i = 0; i < 240; i++) {
    const f = -stiffness * (x - 1) - damping * v;
    v += (f / mass) * dt;
    x += v * dt;
    if (i % 2 === 1) pts.push(x);
    if (Math.abs(x - 1) < 0.0005 && Math.abs(v) < 0.01) break;
  }
  pts.push(1);
  return { pts, duration: Math.round((pts.length - 1) * (1000 / 60)) };
}

export function spring(el, from, to, opts = {}) {
  if (reduced()) return el.animate([to], { duration: 1, fill: 'forwards' }).finished;
  const { pts, duration } = springCurve(opts);
  const lerp = (a, b, t) => a + (b - a) * t;
  const frames = pts.map(t => {
    const fr = {};
    for (const k of Object.keys(to)) {
      if (k === 'transform') fr.transform = to.transform(t);
      else fr[k] = lerp(from[k], to[k], t);
    }
    return fr;
  });
  return el.animate(frames, { duration, fill: 'forwards', easing: 'linear' }).finished;
}

export const haptic = (ms = 12) => { try { navigator.vibrate?.(ms); } catch { /* 지원 안 함 */ } };

// ── 오버레이 훅: router 가 등록해서 뒤로 가기와 연결한다.
let hooks = { open() {}, closed() {} };
export function setOverlayHooks(h) { hooks = h; }
// 직접 만든 오버레이(사진 보기 등)도 뒤로 가기로 닫히게 등록.
export const overlay = { open: (id, close) => hooks.open(id, close), closed: id => hooks.closed(id) };
let seq = 0;

function backdrop() {
  const b = document.createElement('div');
  b.className = 'backdrop';
  return b;
}

// 아래에서 올라오는 시트. 손잡이·머리글을 끌어내리면 닫힘.
export function sheet({ title = '', content, onClose, tall = false, className = '' } = {}) {
  const root = document.getElementById('sheet-root');
  const id = `sheet-${++seq}`;
  const wrap = document.createElement('div');
  wrap.className = 'overlay';
  const bd = backdrop();
  const el = document.createElement('section');
  el.className = `sheet ${tall ? 'tall' : ''} ${className}`;
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-modal', 'true');
  el.innerHTML = `<div class="sheet-grip" aria-hidden="true"></div>
    ${title ? `<header class="sheet-head"><h2>${title}</h2><button class="icon-btn sheet-x" aria-label="닫기">✕</button></header>` : ''}
    <div class="sheet-body"></div>`;
  el.querySelector('.sheet-body').append(content);
  wrap.append(bd, el);
  root.append(wrap);

  let closed = false;
  const ac = new AbortController();
  const close = async (fromBack = false) => {
    if (closed) return;
    closed = true;
    ac.abort();
    if (!fromBack) hooks.closed(id);
    bd.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 200, fill: 'forwards' });
    const cur = new DOMMatrix(getComputedStyle(el).transform).m42 || 0;
    await el.animate([{ transform: `translateY(${cur}px)` }, { transform: 'translateY(105%)' }],
      { duration: reduced() ? 1 : 240, easing: 'cubic-bezier(.4,0,1,1)', fill: 'forwards' }).finished;
    wrap.remove();
    onClose?.();
  };

  bd.addEventListener('click', () => close());
  el.querySelector('.sheet-x')?.addEventListener('click', () => close());
  hooks.open(id, () => close(true));

  bd.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 220, fill: 'forwards' });
  spring(el, {}, { transform: t => `translateY(${(1 - t) * 100}%)` }, { stiffness: 420, damping: 36 });

  // 끌어내려 닫기
  let startY = null, lastY = 0, lastT = 0, vel = 0, dy = 0;
  const body = el.querySelector('.sheet-body');
  el.addEventListener('pointerdown', e => {
    const onHead = e.target.closest('.sheet-grip, .sheet-head');
    if (!onHead && body.scrollTop > 0) return;
    if (e.target.closest('input, textarea, select, button, a, [data-nodrag]')) return;
    startY = e.clientY; lastY = e.clientY; lastT = performance.now(); dy = 0; vel = 0;
    el.getAnimations().forEach(a => { a.commitStyles?.(); a.cancel(); });
  });
  window.addEventListener('pointermove', e => {
    if (startY == null) return;
    dy = Math.max(0, e.clientY - startY);
    const now = performance.now();
    vel = (e.clientY - lastY) / Math.max(1, now - lastT);
    lastY = e.clientY; lastT = now;
    el.style.transform = `translateY(${dy}px)`;
  }, { signal: ac.signal });
  const end = () => {
    if (startY == null) return;
    startY = null;
    if (dy > el.offsetHeight * 0.3 || vel > 0.5) { close(); return; }
    const from = dy;
    el.style.transform = '';
    spring(el, {}, { transform: t => `translateY(${from * (1 - t)}px)` }, { stiffness: 500, damping: 38 });
  };
  window.addEventListener('pointerup', end, { signal: ac.signal });
  window.addEventListener('pointercancel', end, { signal: ac.signal });

  return { el, body, close: () => close() };
}

export function confirm({ title, body = '', ok = '확인', cancel = '취소', danger = false } = {}) {
  return new Promise(resolve => {
    const root = document.getElementById('sheet-root');
    const id = `dlg-${++seq}`;
    const wrap = document.createElement('div');
    wrap.className = 'overlay center';
    const bd = backdrop();
    const el = document.createElement('div');
    el.className = 'dialog';
    el.setAttribute('role', 'alertdialog');
    el.innerHTML = `<h2>${title}</h2>${body ? `<p class="muted">${body}</p>` : ''}
      <div class="dialog-actions"><button class="btn ghost" data-v="0">${cancel}</button>
      <button class="btn ${danger ? 'danger' : 'primary'}" data-v="1">${ok}</button></div>`;
    wrap.append(bd, el);
    root.append(wrap);
    let done = false;
    const finish = async (v, fromBack = false) => {
      if (done) return;
      done = true;
      if (!fromBack) hooks.closed(id);
      bd.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 160, fill: 'forwards' });
      await el.animate([{ opacity: 1, transform: 'scale(1)' }, { opacity: 0, transform: 'scale(.96)' }], { duration: 140, fill: 'forwards' }).finished;
      wrap.remove();
      resolve(v);
    };
    hooks.open(id, () => finish(false, true));
    bd.addEventListener('click', () => finish(false));
    el.addEventListener('click', e => { const b = e.target.closest('[data-v]'); if (b) finish(b.dataset.v === '1'); });
    bd.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 180, fill: 'forwards' });
    spring(el, { opacity: 0 }, { opacity: 1, transform: t => `scale(${0.9 + 0.1 * t})` }, { stiffness: 520, damping: 30 });
  });
}

export function toast(text, ms = 2000) {
  const root = document.getElementById('toast-root');
  root.querySelectorAll('.toast').forEach(t => t.remove());
  const el = document.createElement('div');
  el.className = 'toast';
  el.textContent = text;
  root.append(el);
  spring(el, { opacity: 0 }, { opacity: 1, transform: t => `translateY(${(1 - t) * 16}px) scale(${0.96 + 0.04 * t})` }, { stiffness: 480, damping: 30 });
  setTimeout(async () => {
    await el.animate([{ opacity: 1 }, { opacity: 0, transform: 'translateY(8px)' }], { duration: 200, fill: 'forwards' }).finished;
    el.remove();
  }, ms);
}

// 붉은 낙관(虎林)이 쾅 찍힌다.
export function stamp(target, { label = '虎林' } = {}) {
  haptic(20);
  const r = target.getBoundingClientRect();
  const app = document.getElementById('app').getBoundingClientRect();
  const s = document.createElement('div');
  s.className = 'seal';
  s.innerHTML = `<span>${label.split('').join('</span><span>')}</span>`;
  const size = Math.min(84, Math.max(56, r.height * 0.9));
  Object.assign(s.style, {
    width: `${size}px`, height: `${size}px`,
    left: `${r.left - app.left + r.width / 2 - size / 2}px`,
    top: `${r.top - app.top + r.height / 2 - size / 2}px`,
  });
  document.getElementById('app').append(s);
  const ring = document.createElement('div');
  ring.className = 'seal-ring';
  Object.assign(ring.style, { left: s.style.left, top: s.style.top, width: s.style.width, height: s.style.height });
  document.getElementById('app').append(ring);
  if (reduced()) {
    s.animate([{ opacity: 0 }, { opacity: 1 }, { opacity: 0 }], { duration: 700 }).finished.then(() => { s.remove(); ring.remove(); });
    return;
  }
  s.animate([
    { transform: 'scale(2.4) rotate(-18deg)', opacity: 0 },
    { transform: 'scale(.9) rotate(-8deg)', opacity: 1, offset: .38 },
    { transform: 'scale(1.04) rotate(-9deg)', opacity: 1, offset: .55 },
    { transform: 'scale(1) rotate(-8deg)', opacity: 1, offset: .75 },
    { transform: 'scale(1) rotate(-8deg)', opacity: 0 },
  ], { duration: 1100, easing: 'cubic-bezier(.2,.9,.3,1)' }).finished.then(() => s.remove());
  ring.animate([
    { transform: 'scale(.6)', opacity: 0 },
    { transform: 'scale(.9)', opacity: .5, offset: .35 },
    { transform: 'scale(1.9)', opacity: 0 },
  ], { duration: 700, easing: 'ease-out' }).finished.then(() => ring.remove());
  target.animate([{ transform: 'scale(1)' }, { transform: 'scale(.97)', offset: .35 }, { transform: 'scale(1)' }], { duration: 420 });
}

export function countUp(el, from, to, ms = 700) {
  if (reduced() || from === to) { el.textContent = to.toLocaleString(); return; }
  const t0 = performance.now();
  const tick = now => {
    const p = Math.min(1, (now - t0) / ms);
    const e = 1 - Math.pow(1 - p, 3);
    el.textContent = Math.round(from + (to - from) * e).toLocaleString();
    if (p < 1) requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

export function pop(el) {
  if (reduced()) return;
  el.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.28)', offset: .4 }, { transform: 'scale(.94)', offset: .7 }, { transform: 'scale(1)' }], { duration: 420, easing: 'ease-out' });
}

// 목록 항목이 차례로 떠오르기
export function stagger(els, { y = 10, step = 28, max = 12 } = {}) {
  if (reduced()) return;
  [...els].slice(0, max).forEach((el, i) => {
    el.animate([{ opacity: 0, transform: `translateY(${y}px)` }, { opacity: 1, transform: 'none' }],
      { duration: 360, delay: i * step, easing: 'cubic-bezier(.22,1,.36,1)', fill: 'backwards' });
  });
}

// 틀렸을 때 살짝 흔들어 알려 주기
export function shake(el) {
  if (!el) return;
  haptic(20);
  if (reduced()) return;
  el.animate([{ transform: 'translateX(0)' }, { transform: 'translateX(-7px)' }, { transform: 'translateX(6px)' }, { transform: 'translateX(-4px)' }, { transform: 'translateX(2px)' }, { transform: 'translateX(0)' }], { duration: 360, easing: 'ease-out' });
}

// 기다리는 동안은 버튼 안에서만 돈다(버튼 크기 그대로, 화면은 안 막는다)
export function busy(btn, on = true) {
  if (on) {
    if (btn.dataset.label == null) btn.dataset.label = btn.innerHTML;
    btn.style.minWidth = `${btn.offsetWidth}px`;
    btn.classList.add('busy');
    btn.disabled = true;
    btn.innerHTML = '<span class="spin" aria-hidden="true"></span><span class="sr">저장하는 중</span>';
  } else {
    btn.classList.remove('busy');
    btn.disabled = false;
    if (btn.dataset.label != null) btn.innerHTML = btn.dataset.label;
    delete btn.dataset.label;
  }
}

// 끝나면 체크가 그려진다
export function drawCheck(btn, text = '') {
  btn.classList.remove('busy');
  btn.classList.add('done');
  btn.innerHTML = `<svg class="draw-check" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.2 4.2L19 7"/></svg>${text}`;
  haptic(12);
}

// 사진 위에서 크게 터지는 응원
export function burst(host, emoji = '👊') {
  if (!host) return;
  haptic(15);
  const b = document.createElement('span');
  b.className = 'burst';
  b.textContent = emoji;
  host.append(b);
  const done = () => b.remove();
  if (reduced()) { setTimeout(done, 400); return; }
  b.animate([
    { transform: 'translate(-50%,-50%) scale(.2)', opacity: 0 },
    { transform: 'translate(-50%,-50%) scale(1.25)', opacity: 1, offset: .35 },
    { transform: 'translate(-50%,-50%) scale(.95)', opacity: 1, offset: .6 },
    { transform: 'translate(-50%,-62%) scale(1.05)', opacity: 0 },
  ], { duration: 820, easing: 'cubic-bezier(.22,1,.36,1)' }).finished.then(done, done);
}
