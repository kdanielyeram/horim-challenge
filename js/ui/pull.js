// 당겨서 새로고침. 앱 틀을 화면에 고정하면서 브라우저 자체 새로고침이 사라졌으므로 직접 만든다.
// 화면 맨 위에서 아래로 당기면 동그라미가 내려오고, 충분히 당긴 채 놓으면 보던 화면을 새로 불러온다.
export const PULL_TRIGGER = 72;
const MAX = 110;
// 손가락이 움직인 거리 → 화면이 움직이는 거리 (갈수록 무거워지게)
export const pullOffset = dy => (dy <= 0 ? 0 : Math.min(MAX, MAX * (1 - Math.exp(-dy / 160))));

export function setupPullToRefresh(root = document.getElementById('screen-root'), refresh = () => location.reload()) {
  const ring = document.createElement('div');
  ring.className = 'ptr';
  ring.setAttribute('aria-hidden', 'true');
  ring.innerHTML = '<svg viewBox="0 0 24 24"><path d="M20 12a8 8 0 1 1-2.34-5.66M20 4v4h-4"/></svg>';
  document.getElementById('app').appendChild(ring);
  let sy = null, sx = 0, off = 0, scroller = null;
  const paint = (o, animate) => {
    ring.style.transition = animate ? 'transform .25s cubic-bezier(.22,1,.36,1), opacity .2s' : 'none';
    ring.style.opacity = o > 4 ? Math.min(1, o / PULL_TRIGGER) : 0;
    ring.style.transform = `translate(-50%, ${o - 44}px) rotate(${o * 3}deg)`;
    ring.classList.toggle('ready', o >= PULL_TRIGGER);
  };
  root.addEventListener('touchstart', e => {
    scroller = e.target.closest('.screen');
    // 맨 위에 있을 때만, 그리고 팝업이 떠 있지 않을 때만
    if (!scroller || scroller.scrollTop > 0 || document.querySelector('#sheet-root .overlay') || e.touches.length > 1) { sy = null; return; }
    sy = e.touches[0].clientY; sx = e.touches[0].clientX; off = 0;
  }, { passive: true });
  root.addEventListener('touchmove', e => {
    if (sy == null) return;
    const dy = e.touches[0].clientY - sy, dx = Math.abs(e.touches[0].clientX - sx);
    if (scroller.scrollTop > 0 || (off === 0 && dx > Math.abs(dy))) { sy = null; paint(0, true); return; }   // 옆으로 미는 건 새로고침 아님
    off = pullOffset(dy);
    if (off > 0 && e.cancelable) e.preventDefault();
    paint(off);
  }, { passive: false });
  const end = () => {
    if (sy == null) return;
    sy = null;
    if (off >= PULL_TRIGGER) {
      ring.classList.add('spin');
      paint(PULL_TRIGGER, true);
      navigator.vibrate?.(10);
      const t0 = Date.now();
      Promise.resolve().then(refresh).catch(e => console.error(e)).finally(() => {
        setTimeout(() => { ring.classList.remove('spin'); paint(0, true); }, Math.max(0, 450 - (Date.now() - t0)));   // 너무 순식간이면 돈 것처럼 안 보여서 잠깐 보여 준다
      });
    } else paint(0, true);
    off = 0;
  };
  root.addEventListener('touchend', end);
  root.addEventListener('touchcancel', end);
}
