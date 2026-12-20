// 새로고침해도 보던 화면 그대로: 지금 탭과 그 위에 연 화면들을 기억했다가 다시 연다 (DOM 없음).
const MAX_STACK = 5;
export const snapshot = s => ({ tab: s.tab, stack: s.stack.map(x => ({ id: x.id, params: x.params || {} })) });
// rootId 가 탭(로그인한 회원)일 때만 되살린다. 처음 화면·가입 화면에선 하지 않는다.
export function restorePlan(saved, rootId, tabs) {
  if (!tabs.includes(rootId) || !saved || typeof saved !== 'object' || !tabs.includes(saved.tab)) return null;
  const stack = (Array.isArray(saved.stack) ? saved.stack : [])
    .filter(x => x && typeof x.id === 'string')
    .map(x => ({ id: x.id, params: x.params && typeof x.params === 'object' ? x.params : {} }));
  return { tab: saved.tab, stack: stack.slice(-MAX_STACK) };
}
