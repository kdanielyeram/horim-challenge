// 부트스트랩: 화면 등록 → 첫 화면 → 로그인 상태에 맞는 뿌리 화면.
import { api } from './data/api.js';
import { router } from './ui/router.js';
import { registerOnboarding, rootFor } from './screens/onboarding.js';
import { refreshMe } from './state.js';
import { registerScreens } from './screens/index.js';
import { changed } from './screens/shared.js';
import { showOffline } from './ui/offline.js';

const theme = localStorage.getItem('horim:theme');
if (theme && theme !== 'system') document.documentElement.dataset.theme = theme;
if (api.mode === 'demo') document.getElementById('demo-ribbon').classList.remove('hidden');

registerOnboarding();
registerScreens();

const splash = document.createElement('div');
splash.className = 'splash';
splash.innerHTML = '<img src="assets/logo-color.png" alt="호림태권도">';
document.getElementById('app').append(splash);
splash.querySelector('img').animate(
  [{ opacity: 0, transform: 'scale(.94)' }, { opacity: 1, transform: 'scale(1)' }],
  { duration: 600, easing: 'cubic-bezier(.22,1,.36,1)', fill: 'forwards' });

let me, offline = api.mode === 'offline';
if (!offline) {
  try { [me] = await Promise.all([refreshMe(), new Promise(r => setTimeout(r, 900))]); } catch { offline = true; }
}
if (offline) showOffline(); else router.start(rootFor(me));
api.onRemoteChange?.(() => { if (document.visibilityState === 'visible') changed(); });
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') changed(); });
await splash.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 320, fill: 'forwards' }).finished;
splash.remove();

if ('serviceWorker' in navigator && location.protocol === 'https:') {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}
