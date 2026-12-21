// 사진 맞추기 화면: 비율 고르기 · 끌어서 위치 · 두 손가락(또는 휠·슬라이더)으로 확대 · 두 번 탭하면 2배/원래대로.
// 결과: { ratio, view: { z, nx, ny }, rect } (rect = 원본에서 잘라 낼 픽셀), 취소하면 null.
import { RATIOS, MAX_ZOOM, ratioOf, frameFor, clampView, sourceRect } from '../core/crop.js';
import { overlay, haptic, reduced, toast } from './motion.js';

let seq = 0;

export function cropImage(file, { prev = null, step = '', round = false } = {}) {
  return new Promise(resolve => {
    const root = document.getElementById('sheet-root');
    const url = URL.createObjectURL(file);
    const el = document.createElement('div');
    el.className = `cropper${round ? ' round' : ''}`;
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-label', '사진 맞추기');
    el.innerHTML = `
      <div class="cropper-top">
        <button class="icon-btn" data-x aria-label="이 사진 빼기">✕</button>
        <b>사진 맞추기${step ? ` <span class="faint">${step}</span>` : ''}</b>
        <button class="btn primary small" data-ok>완료</button>
      </div>
      <div class="cropper-stage">
        <img alt="" draggable="false">
        <div class="cropper-frame"><i></i><i></i><i></i><i></i></div>
      </div>
      <div class="cropper-bottom">
        <div class="cropper-ratios" role="radiogroup" aria-label="비율">${RATIOS.map(r => `<button role="radio" data-r="${r.id}"><span class="shape"></span>${r.label}</button>`).join('')}</div>
        <label class="cropper-zoom"><span aria-hidden="true">－</span><input type="range" min="1" max="${MAX_ZOOM}" step="0.01" value="1" aria-label="확대"><span aria-hidden="true">＋</span></label>
        <p class="tiny">끌어서 위치를 맞추고, 두 손가락으로 벌려 확대해요</p>
      </div>`;
    root.append(el);

    const stage = el.querySelector('.cropper-stage');
    const img = el.querySelector('img');
    const frameEl = el.querySelector('.cropper-frame');
    const zoom = el.querySelector('input[type=range]');
    let iw = 0, ih = 0, fw = 0, fh = 0, base = 1;
    let ratio = round ? '1:1' : prev?.ratio || 'orig';   // 프로필 사진은 동그란 1:1 고정
    let v = { z: prev?.view?.z || 1, x: 0, y: 0 };

    const layout = (animate = false) => {
      const pad = 24;
      const box = stage.getBoundingClientRect();
      ({ w: fw, h: fh } = frameFor(ratioOf(ratio, iw, ih), box.width - pad * 2, box.height - pad * 2));
      base = Math.max(fw / iw, fh / ih);
      el.classList.toggle('anim', animate && !reduced());
      frameEl.style.width = `${fw}px`;
      frameEl.style.height = `${fh}px`;
      img.style.width = `${iw * base}px`;
      img.style.height = `${ih * base}px`;
      apply();
    };
    const apply = () => {
      v = clampView({ iw, ih, fw, fh, ...v });
      img.style.transform = `translate(-50%, -50%) translate(${v.x}px, ${v.y}px) scale(${v.z})`;
      zoom.value = v.z;
    };
    const pickRatio = (id, animate = true) => {
      ratio = id;
      el.querySelectorAll('[data-r]').forEach(b => { const on = b.dataset.r === id; b.classList.toggle('on', on); b.setAttribute('aria-checked', on); });
      layout(animate);
    };

    img.onload = () => {
      iw = img.naturalWidth; ih = img.naturalHeight;
      el.querySelectorAll('[data-r]').forEach(b => {
        const r = ratioOf(b.dataset.r, iw, ih);
        const s = b.querySelector('.shape');
        s.style.width = `${r >= 1 ? 18 : Math.round(18 * r)}px`;
        s.style.height = `${r >= 1 ? Math.round(18 / r) : 18}px`;
      });
      pickRatio(ratio, false);
      if (prev?.view) { v.x = (prev.view.nx || 0) * fw; v.y = (prev.view.ny || 0) * fh; apply(); }
      el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 200, easing: 'ease-out' });
      img.animate([{ opacity: 0, scale: 0.96 }, { opacity: 1, scale: 1 }], { duration: 320, easing: 'cubic-bezier(.22,1,.36,1)' });
    };
    img.onerror = () => { toast('이 사진은 열 수 없어요'); finish(null); };
    img.src = url;

    // ── 손가락 · 마우스
    const pts = new Map();
    let start = null;
    const snapshot = () => {
      const [a, b] = [...pts.values()];
      return { v: { ...v }, a: { ...a }, d: b ? Math.hypot(a.x - b.x, a.y - b.y) : 0, m: b ? { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } : { ...a } };
    };
    let down = null, lastTap = 0;
    stage.addEventListener('pointerdown', e => {
      if (!iw) return;
      down = pts.size ? null : { x: e.clientX, y: e.clientY, t: Date.now() };
      stage.setPointerCapture(e.pointerId);
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      el.classList.remove('anim');
      start = snapshot();
    });
    stage.addEventListener('pointermove', e => {
      if (!pts.has(e.pointerId)) return;
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      const now = snapshot();
      if (pts.size >= 2 && start.d) {
        const z = start.v.z * (now.d / start.d);
        // 두 손가락 가운데를 기준으로 확대
        const box = stage.getBoundingClientRect();
        const cx = start.m.x - (box.left + box.width / 2), cy = start.m.y - (box.top + box.height / 2);
        const k = Math.min(MAX_ZOOM, Math.max(1, z)) / start.v.z;
        v = { z, x: cx - (cx - start.v.x) * k + (now.m.x - start.m.x), y: cy - (cy - start.v.y) * k + (now.m.y - start.m.y) };
      } else {
        v = { z: start.v.z, x: start.v.x + now.m.x - start.m.x, y: start.v.y + now.m.y - start.m.y };
      }
      apply();
    });
    const up = e => {
      pts.delete(e.pointerId);
      start = pts.size ? snapshot() : null;
      // 짧게 두 번 탭: 2배 ↔ 원래대로
      if (e.type === 'pointerup' && !pts.size && down && Date.now() - down.t < 250 && Math.hypot(e.clientX - down.x, e.clientY - down.y) < 8) {
        if (Date.now() - lastTap < 320) {
          el.classList.add('anim');
          v = v.z > 1.4 ? { z: 1, x: 0, y: 0 } : { ...v, z: 2 };
          apply(); haptic(8);
          lastTap = 0;
        } else lastTap = Date.now();
      }
      if (!pts.size) down = null;
    };
    stage.addEventListener('pointerup', up);
    stage.addEventListener('pointercancel', up);
    stage.addEventListener('wheel', e => { e.preventDefault(); el.classList.remove('anim'); v = { ...v, z: v.z * Math.exp(-e.deltaY * 0.002) }; apply(); }, { passive: false });
    zoom.addEventListener('input', () => { el.classList.remove('anim'); v = { ...v, z: Number(zoom.value) }; apply(); });
    el.querySelector('.cropper-ratios').addEventListener('click', e => { const b = e.target.closest('[data-r]'); if (b && b.dataset.r !== ratio) { haptic(6); pickRatio(b.dataset.r); } });
    const ro = new ResizeObserver(() => iw && layout(false));
    ro.observe(stage);

    // ── 끝내기
    const id = `crop-${++seq}`;
    let done = false;
    async function finish(result, fromBack = false) {
      if (done) return; done = true;
      if (!fromBack) overlay.closed(id);
      ro.disconnect();
      await el.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 180, fill: 'forwards' }).finished.catch(() => {});
      el.remove();
      URL.revokeObjectURL(url);
      resolve(result);
    }
    overlay.open(id, () => finish(null, true));
    el.querySelector('[data-x]').onclick = () => finish(null);
    el.querySelector('[data-ok]').onclick = () => {
      if (!iw) return;
      finish({ ratio, view: { z: v.z, nx: fw ? v.x / fw : 0, ny: fh ? v.y / fh : 0 }, rect: sourceRect({ iw, ih, fw, fh, ...v }) });
    };
  });
}
