import { router } from '../ui/router.js';
export function registerScreens() {
  for (const t of ['home', 'challenge', 'community', 'record', 'settings']) {
    router.register(t, { render(el) { el.innerHTML = `<h1>${t}</h1><button class="btn primary" id="go">하위 화면</button><button class="btn ghost" id="sh">시트</button>`; el.querySelector('#go').onclick = () => router.go('stub-sub'); el.querySelector('#sh').onclick = async () => { const { sheet } = await import('../ui/motion.js'); const d = document.createElement('div'); d.innerHTML = '<p style="height:200px">시트 내용</p>'; sheet({ title: '테스트 시트', content: d }); }; } });
  }
  router.register('stub-sub', { tabbar: false, render(el) { el.innerHTML = '<header class="topbar with-back"><button class="icon-btn back-btn" id="b">‹</button><h1 class="topbar-title">하위</h1></header><input class="input" id="i">'; el.querySelector('#b').onclick = () => router.back(); el.querySelector('#i').oninput = e => router.markDirty(!!e.target.value); } });
}
