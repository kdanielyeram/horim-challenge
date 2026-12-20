// 부트스트랩: 화면 등록 → 첫 화면 → 로그인 상태에 맞는 뿌리 화면.
import { api } from './data/api.js';
import { router } from './ui/router.js';
import { registerOnboarding, rootFor } from './screens/onboarding.js';
import { refreshMe } from './state.js';
import { registerScreens } from './screens/index.js';
import { changed } from './screens/shared.js';
import { showOffline } from './ui/offline.js';
import { syncBarColor, watchBarColor } from './ui/theme.js';

const theme = localStorage.getItem('horim:theme');
if (theme && theme !== 'system') document.documentElement.dataset.theme = theme;
watchBarColor();
if (api.mode === 'demo') document.getElementById('demo-ribbon').classList.remove('hidden');

registerOnboarding();
registerScreens();

// 시작 화면(로고 + 명언)은 앱을 새로 켤 때마다. 새로고침·업데이트로 다시 불러올 땐 안 보이고 바로 최신 내용.
const LAUNCHED = 'horim:launched';
const reloaded = performance.getEntriesByType?.('navigation')?.[0]?.type === 'reload';
const launch = !reloaded && !sessionStorage.getItem(LAUNCHED);
try { sessionStorage.setItem(LAUNCHED, '1'); } catch { /* 괜찮다 */ }
let splash = null;
let skip = () => {};
const held = launch ? new Promise(r => { skip = r; setTimeout(r, 2600); }) : null;   // 읽을 시간, 탭하면 바로 넘김
if (launch) {
  splash = document.createElement('div');
  splash.className = 'splash';
  splash.innerHTML = `<div class="splash-in"><img src="icons/splash-512.png" alt="호림태권도">
    <blockquote>시작하기 위해 위대해질 필요는 없지만,<br>위대해지기 위해서는 시작해야 한다.</blockquote>
    <cite>레스 브라운 (Les Brown)</cite></div>`;
  splash.addEventListener('click', () => skip());
  document.getElementById('app').append(splash);
  splash.querySelector('.splash-in').animate(
    [{ opacity: 0, transform: 'translateY(8px)' }, { opacity: 1, transform: 'none' }],
    { duration: 700, easing: 'cubic-bezier(.22,1,.36,1)', fill: 'forwards' });
}

let me, offline = api.mode === 'offline';
if (!offline) {
  try { [me] = await Promise.all([refreshMe(), held]); } catch { offline = true; }
} else await held;
if (offline) showOffline(); else router.start(rootFor(me));
api.onRemoteChange?.(() => { if (document.visibilityState === 'visible') changed(); });
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') changed(); });
if (splash) {
  await splash.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 320, fill: 'forwards' }).finished;
  splash.remove();
}
syncBarColor();   // 시작 화면(흰색)이 끝나면 위 상태 표시줄을 화면 바탕색으로

// 새 버전 배포: 열 때·돌아올 때마다 확인 → 새 버전이 자리 잡으면(controllerchange) 바로 바꾼다.
// 쓰던 글이 있으면 끊지 않고 위쪽 버튼으로 알려 준다.
if ('serviceWorker' in navigator && location.protocol === 'https:') {
  const hadController = !!navigator.serviceWorker.controller;
  let pending = false;
  const reloadNow = () => location.reload();
  const offer = () => {
    if (document.querySelector('.update-bar')) return;
    const b = document.createElement('button');
    b.className = 'new-pill update-bar';
    b.textContent = '새 버전이 준비됐어요 · 눌러서 바꾸기';
    b.onclick = reloadNow;
    document.getElementById('app').append(b);
  };
  // 안전한 때 = 맨 앞 화면(첫 화면·탭)에 있고, 열린 창도 쓰던 글도 없을 때. 가입·글쓰기 도중에는 절대 새로고침하지 않는다.
  const safe = () => { const s = router.current(); return !s.stack.length && !s.overlays.length && !router.isDirty(); };
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController || pending) return;   // 처음 설치는 그냥 둔다
    pending = true;
    if (safe()) return reloadNow();
    if (router.isDirty()) offer();             // 글 쓰는 중이면 버튼으로만 알려 준다
    const stop = router.onChange(() => { if (safe()) { stop(); reloadNow(); } });
  });
  navigator.serviceWorker.register('sw.js').then(reg => {
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') reg.update().catch(() => {}); });
  }).catch(() => {});
}
