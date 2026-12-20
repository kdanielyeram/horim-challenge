// 뒤로 가기 상태기계 (DOM 없음). 설계 8장 순서:
// 시트/팝업 → 작성 중 확인 → 이전 화면 → (다른 탭이면) 홈 → 홈에서 한 번 더(종료 안내) → 또 한 번 = 종료
export const EXIT_WINDOW_MS = 2000;

export function createNav({ now = () => Date.now(), home = 'home' } = {}) {
  let tab = home;
  let stack = [];
  let overlays = [];
  let hintAt = -Infinity;

  return {
    state: () => ({ tab, stack: [...stack], overlays: [...overlays] }),
    switchTab(t) {
      tab = t; stack = []; overlays = []; hintAt = -Infinity;
    },
    push(screen) { stack.push({ dirty: false, ...screen }); hintAt = -Infinity; },
    openOverlay(o) { overlays.push(o); },
    closeOverlay(id) { overlays = overlays.filter(o => o.id !== id); },
    setDirty(v) { if (stack.length) stack[stack.length - 1].dirty = !!v; },
    top: () => stack[stack.length - 1] || null,
    forceBack() { stack.pop(); },
    back() {
      if (overlays.length) { overlays.pop(); return { action: 'close-overlay' }; }
      const top = stack[stack.length - 1];
      if (top) {
        if (top.dirty) return { action: 'confirm-leave' };
        stack.pop();
        return { action: 'pop' };
      }
      // 다른 탭에서는 바로 홈으로(본 탭들을 거슬러 돌아다니지 않는다 — 안드로이드 앱 관례)
      if (tab !== home) tab = home;
      else {
        const t = now();
        if (t - hintAt <= EXIT_WINDOW_MS) { hintAt = -Infinity; return { action: 'exit' }; }
        hintAt = t;
        return { action: 'exit-hint' };
      }
      hintAt = -Infinity;   // 홈에 도착만. 종료 안내는 홈에서 한 번 더 눌렀을 때
      return { action: 'to-home' };
    },
  };
}
