// 부트스트랩: 화면 등록 → 첫 화면 → 로그인 상태에 맞는 뿌리 화면.
import { api } from './data/api.js';
import { router } from './ui/router.js';
import { registerOnboarding, rootFor } from './screens/onboarding.js';
import { refreshMe, state } from './state.js';
import { registerScreens } from './screens/index.js';
import { changed } from './screens/shared.js';
import { draft } from './ui/draft.js';
import { refreshPush } from './ui/push.js';
import { showOffline } from './ui/offline.js';
import { syncBarColor, watchBarColor } from './ui/theme.js';
import { setupPullToRefresh } from './ui/pull.js';
import { toast } from './ui/motion.js';
import { dojang, cleanSlug } from './core/dojang.js';
import { backLog } from './ui/router.js';

// 안전망: 어디선가 예상 못 한 오류가 나도 '눌렀는데 아무 일도 없는' 화면이 되지 않게 알려 준다
let lastOops = 0;
const oops = (what, err) => {
  const msg = String(err?.message || err || '');
  backLog.add(`오류(${what}): ${msg.slice(0, 120)}`);
  if (Date.now() - lastOops < 4000) return;
  lastOops = Date.now();
  toast(!navigator.onLine || /fetch|network|Failed to fetch|Load failed/i.test(msg) ? '인터넷 연결을 확인하고 다시 해 주세요' : '잠깐 문제가 생겼어요. 다시 한 번 해 주세요');
};
addEventListener('unhandledrejection', e => oops('처리 안 됨', e.reason));
addEventListener('error', e => { if (e.error) oops('스크립트', e.error); });

const theme = localStorage.getItem('horim:theme');
if (theme && theme !== 'system') document.documentElement.dataset.theme = theme;
watchBarColor();
// 당겨서 새로고침: 내 정보와 지금 화면을 새로 불러온다. 새 버전이 있으면 받아 둔다.
setupPullToRefresh(undefined, async () => {
  navigator.serviceWorker?.getRegistration().then(r => r?.update()).catch(() => {});
  await refreshMe().catch(() => {});
  await router.reload();
});
if (api.mode === 'demo') document.getElementById('demo-ribbon').classList.remove('hidden');

// 지점 가입 링크(?d=horim-sinlim)로 열었으면 그 도장을 기억한다. 이미 로그인한 폰이면 내 도장을 바꾸지 않는다.
const query = new URLSearchParams(location.search);
const linked = cleanSlug(query.get('d'));

registerOnboarding();
registerScreens();

// 시작 화면(로고 + 명언)은 앱을 새로 켤 때마다. 새로고침·업데이트로 다시 불러올 땐 안 보이고 바로 최신 내용.
const LAUNCHED = 'horim:launched';
const reloaded = performance.getEntriesByType?.('navigation')?.[0]?.type === 'reload';
const launch = !reloaded && !sessionStorage.getItem(LAUNCHED);
try { sessionStorage.setItem(LAUNCHED, '1'); } catch { /* 괜찮다 */ }
// 시작 화면은 index.html 에 미리 그려져 있다(폰 아이콘 화면 → 바로 로고, 빈 틈 없이). 짧게 보여 주고 넘어간다.
const SPLASH_MS = 1500;
let splash = document.getElementById('splash');
let skip = () => {};
const held = launch && splash ? new Promise(r => { skip = r; setTimeout(r, SPLASH_MS); }) : null;   // 탭하면 바로 넘김
if (held) splash.addEventListener('click', () => skip());
else { splash?.remove(); splash = null; }

let me, offline = api.mode === 'offline';
if (!offline) {
  try { [me] = await Promise.all([refreshMe(), held]); } catch { offline = true; }
} else await held;
if (!offline && linked && !me) dojang().set(linked);
if (offline) showOffline(); else router.start(rootFor(me));
if (!offline && linked && me?.dojang && me.dojang !== linked) toast(`${me.dojangName}에 로그인돼 있어요. 다른 도장은 로그아웃한 뒤 링크를 다시 열어 주세요`, 4500);
// 쓰던 팝업이 열린 채 앱이 꺼졌으면(홈 버튼 뒤 정리됨 등) 그 팝업을 다시 열어 이어 쓰게 한다
// 폰 알림을 눌러 열었으면 알림 목록으로. 앱이 이미 열려 있을 땐 서비스 워커가 메시지로 알려 준다.
const openNotifs = () => { if (state.me?.status === 'approved') router.go('notifs'); };
const opened = query.get('open') === 'notifs';
if (opened || (query.has('d') && !offline)) history.replaceState(history.state, '', location.pathname);
navigator.serviceWorker?.addEventListener('message', e => { if (e.data?.horim === 'open' && e.data.to === 'notifs') openNotifs(); });
if (!offline && me?.status === 'approved') {
  if (opened) setTimeout(openNotifs, splash ? 300 : 450);
  else setTimeout(() => draft.resume(), splash ? 300 : 450);
  refreshPush();   // 알림을 켜 둔 폰이면 주소를 다시 맡긴다
  // 지우다 실패해 남은 사진(사범은 모두, 회원은 내 것)을 화면이 다 뜬 뒤 조용히 지운다
  setTimeout(() => api.photos?.flush().catch(() => {}), 5000);
}
api.onRemoteChange?.(() => { if (document.visibilityState === 'visible') changed(); });
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') changed(); });
if (splash) {
  await splash.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 220, fill: 'forwards' }).finished;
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
