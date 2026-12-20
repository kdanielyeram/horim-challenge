// 화면 검사: 지금 보이는 화면에서 사람이 보면 '오류 같다'고 느낄 만한 것을 찾는다.
// 브라우저 안에서 돈다 (자동 검사 check.mjs 와 사람이 직접 돌릴 때 같이 씀). 반환: 문제 문장 목록.
window.__audit = function audit(label) {
  const out = [];
  const add = (msg, el) => out.push(`[${label}] ${msg}${el ? ` ← ${describe(el)}` : ''}`);
  const describe = el => {
    const t = (el.getAttribute?.('aria-label') || el.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 40);
    return `${el.tagName.toLowerCase()}${el.className && typeof el.className === 'string' ? '.' + el.className.trim().split(/\s+/).join('.') : ''}${t ? ` "${t}"` : ''}`;
  };
  const vw = innerWidth, vh = innerHeight;
  const visible = el => { const r = el.getBoundingClientRect(); const cs = getComputedStyle(el); return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none' && Number(cs.opacity) > 0.05; };
  const screens = [...document.querySelectorAll('#screen-root .screen')].filter(s => s.style.visibility !== 'hidden');
  const screen = screens[screens.length - 1];
  const sheets = [...document.querySelectorAll('#sheet-root .sheet, #sheet-root [role=dialog]')];
  const scope = sheets.length ? sheets[sheets.length - 1] : screen;
  if (!scope) { add('화면이 비어 있음'); return out; }

  // 1) 페이지 자체가 밀리면 안 된다 (아래 탭이 숨는 원인)
  if (document.scrollingElement.scrollTop > 0) add(`페이지 전체가 ${document.scrollingElement.scrollTop}px 밀림`);
  // 2) 아래 탭이 보여야 할 때 화면 안에 있는가
  const tab = document.getElementById('tabbar');
  if (tab && !tab.classList.contains('hidden') && !sheets.length) {
    const r = tab.getBoundingClientRect();
    if (r.bottom > vh + 1 || r.top < vh * 0.5) add(`아래 탭이 화면 밖 (top ${r.top | 0}, bottom ${r.bottom | 0}, 화면 ${vh})`);
  }
  // 3) 옆으로 넘치는 것 (가로 스크롤·잘린 글자)
  if (screen.scrollWidth > screen.clientWidth + 2) add(`화면이 옆으로 ${screen.scrollWidth - screen.clientWidth}px 넘침`);
  const app = document.getElementById('app').getBoundingClientRect();
  // 옆으로 넘겨 보는 줄(카드 줄·칩 줄) 안은 넘치는 게 정상
  const inScrollX = el => { for (let e = el.parentElement; e && e !== scope; e = e.parentElement) { const o = getComputedStyle(e).overflowX; if (o === 'auto' || o === 'scroll') return true; } return false; };
  for (const el of scope.querySelectorAll('*')) {
    if (!visible(el) || inScrollX(el)) continue;
    const r = el.getBoundingClientRect();
    if (r.right > app.right + 2 && r.left < app.right) { add('오른쪽이 잘림', el); break; }
  }
  // 4) 사람에게 보이면 안 되는 글자
  const text = scope.innerText || '';
  for (const bad of ['undefined', 'NaN', '[object Object]', 'null', 'Invalid Date', 'Infinity']) {
    const re = new RegExp(`(^|[^A-Za-z])${bad.replace(/[[\]]/g, '\\$&')}([^A-Za-z]|$)`);
    if (re.test(text)) add(`화면에 "${bad}" 글자가 보임`);
  }
  if (/\$\{|<\/?[a-z]+[ >]/i.test(text)) add('화면에 코드 조각이 그대로 보임');
  // 5) 깨진 이미지
  for (const img of scope.querySelectorAll('img')) if (img.complete && img.naturalWidth === 0 && visible(img) && img.getAttribute('src')) add('이미지가 깨짐', img);
  // 6) 글자색과 바탕색이 너무 비슷한 것 (어두운 화면에서 자주 생김)
  // rgb(0~255) 와 color(srgb 0~1) 두 가지 표기를 다 읽는다
  const rgb = c => { const m = c.match(/[\d.]+/g); if (!m) return null; const v = m.slice(0, 3).map(Number); return c.startsWith('color(') ? v.map(x => x * 255) : v; };
  const lum = c => { const m = rgb(c); if (!m) return null; const [r, g, b] = m.map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  const alpha = c => { const m = c.replace(/^color\(srgb/, '').match(/[\d.]+/g); return m && m.length > 3 ? Number(m[3]) : 1; };
  // 그라데이션·사진 바탕이면 색을 알 수 없으니 건너뛴다(null)
  const bgOf = el => { for (let e = el; e; e = e.parentElement) { const cs = getComputedStyle(e); if (cs.backgroundImage !== 'none') return null; if (alpha(cs.backgroundColor) > 0.5) return cs.backgroundColor; } return getComputedStyle(document.body).backgroundColor; };
  let low = 0;
  for (const el of scope.querySelectorAll('*')) {
    if (low >= 3) break;
    const own = [...el.childNodes].some(n => n.nodeType === 3 && n.textContent.trim());
    if (!own || !visible(el)) continue;
    const cs = getComputedStyle(el);
    // .seg 는 움직이는 알약(따로 그려진 바탕) 위에 글자가 있어서 바탕색을 알 수 없다
    if (alpha(cs.color) < 0.3 || el.closest('[aria-hidden=true], .faint, .skeleton, [disabled], .seg')) continue;
    const bg = bgOf(el);
    if (!bg || alpha(bg) < 0.95) continue;
    const a = lum(cs.color), b = lum(bg);
    if (a == null || b == null) continue;
    const ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
    if (ratio < 2.2) { add(`글자가 바탕과 거의 같은 색 (대비 ${ratio.toFixed(1)})`, el); low++; }
  }
  // 7) 누르기 너무 작은 버튼
  let tiny = 0;
  for (const b of scope.querySelectorAll('button, a[href], [role=button]')) {
    if (!visible(b) || tiny >= 2) continue;
    const r = b.getBoundingClientRect();
    if ((r.width < 24 || r.height < 24) && !b.closest('.cal-grid')) { add(`버튼이 너무 작음 (${r.width | 0}×${r.height | 0})`, b); tiny++; }
  }
  // 8) 이름 없는 버튼 (화면 읽기·검사에서 무엇인지 알 수 없음)
  for (const b of scope.querySelectorAll('button')) {
    if (visible(b) && !(b.textContent.trim() || b.getAttribute('aria-label') || b.title || b.querySelector('img[alt]:not([alt=""])'))) { add(`이름 없는 버튼: ${b.outerHTML.slice(0, 120)}`); break; }
  }
  return out;
};
