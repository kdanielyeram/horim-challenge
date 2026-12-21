// 폰 알림 보내기(Supabase Edge Function 'push'). 알림이 생기면 DB 트리거가 { id } 만 보내 부른다.
// 아직 안 보낸, 10분 안의 알림일 때만 보낸다 → 주소를 아는 누구도 가짜 알림을 만들거나 같은 알림을 두 번 보낼 수 없다.
// 비밀 설정(Edge Functions → Secrets): VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY. SUPABASE_URL · SUPABASE_SECRET_KEYS 는 자동으로 들어 있다.
// 실패는 조용히 넘기지 않고 로그(함수 → 로그 탭)에 남긴다.
import webpush from 'npm:web-push@3.6.7';
import { createClient } from 'npm:@supabase/supabase-js@2';

// 새 키 방식(sb_secret_)을 먼저 쓰고, 없으면 예전 service_role 키
const secretKey = (() => {
  try { const keys = JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') || '{}'); return keys.default || Object.values(keys)[0]; } catch { return undefined; }
})() || Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const sb = createClient(Deno.env.get('SUPABASE_URL')!, secretKey, { auth: { persistSession: false } });
webpush.setVapidDetails('https://kdanielyeram.github.io/horim-challenge/', Deno.env.get('VAPID_PUBLIC_KEY')!, Deno.env.get('VAPID_PRIVATE_KEY')!);

const TEXT: Record<string, string> = {
  cheer: '님이 내 기록을 응원했어요 👊',
  comment: '님이 댓글을 남겼어요 💬',
  invite: '님이 챌린지를 걸었어요 🥋',
  pcheer: '님이 나를 응원했어요 🔥',
  guest: '님이 내 프로필에 한 줄을 남겼어요 ✍️',
  partner: '님이 같이 하는 챌린지를 기록했어요 🔥',
};

Deno.serve(async req => {
  let id = '';
  try { id = String((await req.json())?.id || ''); } catch { /* 빈 요청 */ }
  if (!/^[0-9a-f-]{36}$/i.test(id)) return new Response('skip', { status: 200 });
  const since = new Date(Date.now() - 10 * 60 * 1000).toISOString();
  const { data: rows, error } = await sb.from('notifications').update({ pushed_at: new Date().toISOString() })
    .eq('id', id).is('pushed_at', null).gt('created_at', since).select('member_id, kind, from_id, ref_id');
  if (error) { console.error('알림 읽기 실패:', error.message); return new Response(`db-error: ${error.message}`, { status: 200 }); }
  const n = rows?.[0];
  if (!n) return new Response('skip', { status: 200 });
  const [{ data: from }, { data: subs }] = await Promise.all([
    sb.from('members').select('nickname').eq('id', n.from_id).maybeSingle(),
    sb.from('push_subs').select('endpoint, p256dh, auth').eq('member_id', n.member_id),
  ]);
  const body = `${from?.nickname || '누군가'}${TEXT[n.kind] || '님의 새 알림이 있어요'}`;
  const payload = JSON.stringify({ title: 'HORIM Challenge', body, tag: `${n.kind}-${n.ref_id || n.from_id}`, url: './?open=notifs' });
  if (!subs?.length) console.log('이 회원은 알림 받을 폰이 없음');
  let sent = 0;
  await Promise.all((subs || []).map(async s => {
    try {
      await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload, { TTL: 86400, urgency: 'high' });
      sent++;
    } catch (e) {
      const code = (e as { statusCode?: number }).statusCode;
      console.error('폰으로 보내기 실패:', code, (e as { body?: string }).body || (e as Error).message);
      if (code === 404 || code === 410) await sb.from('push_subs').delete().eq('endpoint', s.endpoint);   // 앱을 지웠거나 알림을 끈 폰
    }
  }));
  return new Response(`ok ${sent}/${subs?.length || 0}`, { status: 200 });
});
