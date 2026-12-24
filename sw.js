// 오프라인에서도 앱 화면이 열리게 하는 서비스 워커.
// 앱 파일을 고치면 VERSION 숫자를 올려야 새 버전이 퍼져요.
const VERSION = 'horimch-v46';
const SHELL = [
  './',
  './assets/logo-black.png',
  './assets/logo-color.png',
  './css/base.css',
  './css/components.css',
  './css/motion.css',
  './css/tokens.css',
  './icons/favicon-64.png',
  './icons/icon-180.png',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
  './icons/splash-512.png',
  './index.html',
  './js/app.js',
  './js/version.js',
  './js/config.js',
  './js/core/dojang.js',
  './js/core/catalog.js',
  './js/core/quick.js',
  './js/core/running.js',
  './js/core/myex.js',
  './js/core/crop.js',
  './js/core/guard.js',
  './js/core/backlog.js',
  './js/core/dates.js',
  './js/core/nav.js',
  './js/core/where.js',
  './js/core/faces.js',
  './js/ui/push.js',
  './js/screens/notify.js',
  './js/core/scoring.js',
  './js/data/api.js',
  './js/data/local.js',
  './js/data/supa.js',
  './js/screens/challenge.js',
  './js/screens/community.js',
  './js/screens/home.js',
  './js/screens/index.js',
  './js/screens/onboarding.js',
  './js/screens/board.js',
  './js/screens/feedback.js',
  './js/screens/record.js',
  './js/screens/settings.js',
  './js/screens/shared.js',
  './js/screens/profile.js',
  './js/screens/running.js',
  './js/state.js',
  './js/ui/cropper.js',
  './js/ui/dom.js',
  './js/ui/draft.js',
  './js/ui/image.js',
  './js/ui/motion.js',
  './js/ui/offline.js',
  './js/ui/router.js',
  './js/ui/theme.js',
  './js/ui/pull.js',
  './manifest.webmanifest',
  './vendor/supabase.js',
];

self.addEventListener('install', e => {
  // cache: 'reload' = 브라우저가 잠깐 들고 있던 옛 파일 말고 서버에서 새로 받는다(새 버전 칸에 옛 파일이 섞이지 않게)
  e.waitUntil(caches.open(VERSION)
    .then(c => c.addAll(SHELL.map(u => new Request(u, { cache: 'reload' }))))
    .then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k.startsWith('horimch-') && k !== VERSION).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});

// 앱 파일: 이 버전의 캐시에서 바로(빠르고, 한 버전의 파일끼리만 섞임). 없는 것만 네트워크에서 받아 담아 둔다.
// 같은 사이트의 다른 앱(컵 게임 등) 캐시는 지우지 않는다. 서버 데이터(Supabase)는 건드리지 않음. 새 버전은 VERSION 을 올려 배포 → 앱이 알아서 새로 고침.
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  e.respondWith(caches.open(VERSION).then(async cache => {
    const hit = await cache.match(e.request, { ignoreSearch: true });
    if (hit) return hit;
    const r = await fetch(e.request, { cache: 'no-cache' });   // 서버에 확인하고 받기(옛 사본 X)
    if (r.ok) cache.put(e.request, r.clone());
    return r;
  }));
});

// 폰 알림(푸시): 서버가 보낸 내용을 알림으로 띄운다. 누르면 앱을 열고(이미 열려 있으면 앞으로) 알림 목록으로 간다.
self.addEventListener('push', e => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch { d = { body: e.data?.text() || '' }; }
  e.waitUntil(self.registration.showNotification(d.title || 'HORIM Challenge', {
    body: d.body || '새 알림이 있어요',
    icon: './icons/icon-192.png',
    tag: d.tag || undefined,
    renotify: !!d.tag,
    data: { url: d.url || './?open=notifs' },
  }));
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  const url = new URL(e.notification.data?.url || './?open=notifs', self.registration.scope).href;
  e.waitUntil((async () => {
    const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const w = wins.find(c => c.url.startsWith(self.registration.scope));
    if (w) { await w.focus(); w.postMessage({ horim: 'open', to: 'notifs' }); return; }
    await self.clients.openWindow(url);
  })());
});
