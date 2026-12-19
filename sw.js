// 오프라인에서도 앱 화면이 열리게 하는 서비스 워커.
// 앱 파일을 고치면 VERSION 숫자를 올려야 새 버전이 퍼져요.
const VERSION = 'horimch-v1';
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
  './index.html',
  './js/app.js',
  './js/config.js',
  './js/core/catalog.js',
  './js/core/dates.js',
  './js/core/nav.js',
  './js/core/scoring.js',
  './js/data/api.js',
  './js/data/local.js',
  './js/data/supa.js',
  './js/screens/challenge.js',
  './js/screens/community.js',
  './js/screens/home.js',
  './js/screens/index.js',
  './js/screens/onboarding.js',
  './js/screens/record.js',
  './js/screens/settings.js',
  './js/screens/shared.js',
  './js/state.js',
  './js/ui/dom.js',
  './js/ui/draft.js',
  './js/ui/image.js',
  './js/ui/motion.js',
  './js/ui/offline.js',
  './js/ui/router.js',
  './manifest.webmanifest',
  './vendor/supabase.js',
];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== VERSION).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});

// 앱 파일: 캐시 먼저(빠르게) + 뒤에서 새로 받아 두기. 서버 데이터(Supabase)는 건드리지 않음.
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  e.respondWith(caches.open(VERSION).then(async cache => {
    const hit = await cache.match(e.request, { ignoreSearch: true });
    const net = fetch(e.request).then(r => { if (r.ok) cache.put(e.request, r.clone()); return r; }).catch(() => hit);
    return hit || net;
  }));
});
