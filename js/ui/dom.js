// 작은 DOM 도우미.
import { faceOf } from '../core/faces.js';
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function el(html) {
  const t = document.createElement('template');
  t.innerHTML = html.trim();
  return t.content.firstElementChild;
}

export function frag(html) {
  const t = document.createElement('template');
  t.innerHTML = html.trim();
  return t.content;
}

const HUES = [228, 352, 30, 160, 270, 200, 12, 95];
export function avatar(name = '?', size = 36, url = null) {
  const n = String(name);
  const photo = url || faceOf(n);
  if (photo) return `<span class="avatar photo" style="--s:${size}px" aria-hidden="true"><img src="${esc(photo)}" alt="" decoding="async"></span>`;
  let h = 0;
  for (const ch of n) h = (h * 31 + ch.codePointAt(0)) >>> 0;
  const hue = HUES[h % HUES.length];
  return `<span class="avatar" style="--s:${size}px;--h:${hue}" aria-hidden="true">${esc(n.slice(0, 1))}</span>`;
}

// 누르면 그 사람 프로필이 열리는 이름·얼굴 (screens/profile.js 가 data-profile 을 받아 연다)
export const profileLink = (m, inner) => (m?.id ? `<span class="pf-link" data-profile="${esc(m.id)}" role="button" tabindex="0" aria-label="${esc(m.nickname)} 프로필">${inner}</span>` : inner);

export function header({ title = '', back = false, right = '' } = {}) {
  return `<header class="topbar ${back ? 'with-back' : ''}">
    ${back ? '<button class="icon-btn back-btn" data-act="back" aria-label="뒤로">‹</button>' : ''}
    <h1 class="topbar-title">${title}</h1>
    <div class="topbar-right">${right}</div>
  </header>`;
}

export function on(root, sel, type, fn) {
  root.addEventListener(type, e => {
    const t = e.target.closest(sel);
    if (t && root.contains(t)) fn(e, t);
  });
}

// 띠 고르기(학년에 맞는 목록). 고른 띠가 새 목록에 없으면 비운다.
export function beltOptions(belts, value = '') {
  return `<option value="">띠를 골라 주세요</option>${belts.map(b => `<option value="${b}" ${b === value ? 'selected' : ''}>${b}</option>`).join('')}`;
}

export function emptyState(text, sub = '') {
  return `<div class="empty"><img src="assets/logo-black.png" alt="" class="empty-logo"><p>${text}</p>${sub ? `<p class="small faint">${sub}</p>` : ''}</div>`;
}
