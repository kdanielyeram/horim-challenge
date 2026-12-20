// 뒤로 가기 점검 기록: 폰에서 뒤로 가기를 눌렀을 때 앱에 무엇이 들어왔는지 남긴다(이 폰에만 저장, 서버 X).
export const BACKLOG_MAX = 40;
const KEY = 'horim:backlog';

export function createBackLog(store, now = () => Date.now()) {
  let items = [];
  try { const v = JSON.parse(store.getItem(KEY) || '[]'); if (Array.isArray(v)) items = v; } catch { /* 깨졌으면 새로 */ }
  return {
    add(ev) {
      items.push({ t: now(), ev: String(ev) });
      if (items.length > BACKLOG_MAX) items = items.slice(-BACKLOG_MAX);
      try { store.setItem(KEY, JSON.stringify(items)); } catch { /* 저장 못 해도 화면 기록은 유지 */ }
    },
    list: () => [...items],
  };
}
