// 이 폰이 어느 도장(지점)의 앱인지. 주소 끝의 ?d=horim-sinlim 으로 정해지고, 폰에 기억해 둔다. 없으면 1호점.
export const DEFAULT_DOJANG = 'horim-default';
const KEY = 'horim:dojang';
export const cleanSlug = s => { const v = String(s ?? '').trim().toLowerCase(); return /^[a-z0-9][a-z0-9-]{1,29}$/.test(v) ? v : null; };
// 붙여 넣은 것이 링크 전체여도, 도장 주소(horim-sinlim)만이어도 알아듣는다. 앱 주소만 있으면 1호점.
export function slugFrom(text) {
  const t = String(text ?? '').trim();
  if (!/[/?=]/.test(t)) return cleanSlug(t);
  const m = t.match(/[?&]d=([^&#\s]*)/);
  return m ? cleanSlug(m[1]) : /^https?:\/\//.test(t) ? DEFAULT_DOJANG : null;
}
export const joinLink = (base, slug) => { const u = new URL(base); u.search = ''; u.hash = ''; if (slug && slug !== DEFAULT_DOJANG) u.searchParams.set('d', slug); return u.href; };

export function createDojang(storage) {
  let slug = null;
  try { slug = cleanSlug(storage.getItem(KEY)); } catch { /* 저장소를 못 쓰면 1호점 */ }
  return {
    get: () => slug || DEFAULT_DOJANG,
    set(v) { slug = cleanSlug(v) || DEFAULT_DOJANG; try { storage.setItem(KEY, slug); } catch { /* 이번에만 기억 */ } return slug; },
  };
}
let shared;
export const dojang = () => (shared ||= createDojang(globalThis.localStorage));
