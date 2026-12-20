// 폰 맨 위 상태 표시줄 색 = 지금 화면 바탕색(밝게: 한지색, 어둡게: 검정). 시작 화면이 떠 있는 동안은 흰색.
export function syncBarColor(color) {
  const m = document.querySelector('meta[name="theme-color"]');
  if (!m) return;
  m.content = color || getComputedStyle(document.documentElement).getPropertyValue('--bg').trim() || '#F6F1E7';
}
export function watchBarColor() {
  matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', () => syncBarColor());
}
