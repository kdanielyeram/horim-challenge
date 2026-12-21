// 폰 알림(푸시) 켜기/끄기. 이 폰의 알림 주소를 서버에 맡겨 두면, 응원·댓글 같은 알림이 생길 때 서버가 폰으로 보낸다.
import { api } from '../data/api.js';
import { VAPID_PUBLIC_KEY } from '../config.js';

export const b64ToBytes = b64 => {
  const s = (b64 + '='.repeat((4 - (b64.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/');
  return Uint8Array.from(atob(s), ch => ch.charCodeAt(0));
};

const standalone = () => matchMedia?.('(display-mode: standalone)').matches || navigator.standalone === true;
const ios = () => /iphone|ipad|ipod/i.test(navigator.userAgent);

// 지금 상태: on(받는 중) · off · blocked(브라우저에서 막음) · install(아이폰은 홈 화면 앱에서만) · unsupported · demo
export async function pushState() {
  if (!api.push?.supported) return 'demo';
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) return ios() && !standalone() ? 'install' : 'unsupported';
  if (Notification.permission === 'denied') return 'blocked';
  const reg = await navigator.serviceWorker.getRegistration();
  const sub = await reg?.pushManager.getSubscription();
  return sub && Notification.permission === 'granted' ? 'on' : 'off';
}

export async function enablePush() {
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') throw new Error(perm === 'denied' ? '알림이 막혀 있어요. 폰 설정에서 이 앱의 알림을 허용해 주세요' : '알림을 허용해야 받을 수 있어요');
  const reg = await navigator.serviceWorker.ready;
  let sub = await reg.pushManager.getSubscription();
  if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(VAPID_PUBLIC_KEY) });
  await api.push.save(sub.toJSON());
}

export async function disablePush() {
  const reg = await navigator.serviceWorker.getRegistration();
  const sub = await reg?.pushManager.getSubscription();
  if (!sub) return;
  await api.push.remove(sub.endpoint).catch(() => {});
  await sub.unsubscribe();
}

// 로그인한 채로 앱을 열 때: 알림을 켜 둔 폰이면 주소를 다시 맡긴다(주소가 바뀌었거나 다른 사람이 이 폰에서 로그인했을 수 있다)
export async function refreshPush() {
  try { if ((await pushState()) === 'on') await enablePush(); } catch { /* 조용히 */ }
}
