// 알림 설정: 폰 알림(푸시) 켜기/끄기 + 받을 알림 종류 고르기
import { api } from '../data/api.js';
import { router } from '../ui/router.js';
import { toast, shake, stagger } from '../ui/motion.js';
import { header, on } from '../ui/dom.js';
import { pushState, enablePush, disablePush } from '../ui/push.js';

export const NOTIF_KINDS = [
  { g: 'cheer', icon: '🔥', label: '응원', desc: '내 기록이나 프로필에 응원이 오면' },
  { g: 'talk', icon: '💬', label: '댓글 · 한 줄', desc: '내 글에 댓글, 내 프로필에 한 줄이 오면' },
  { g: 'invite', icon: '🥋', label: '받은 챌린지', desc: '누가 나에게 챌린지를 걸면' },
  { g: 'partner', icon: '🤝', label: '함께 하는 친구 기록', desc: '같이 하는 챌린지(10명 이하)에서 친구가 기록하면' },
];
const PUSH_NOTE = {
  on: '이 폰으로 알림을 받고 있어요. 앱을 닫아 둬도 와요.',
  off: '켜면 앱을 닫아 둬도 폰으로 알려 드려요.',
  blocked: '폰에서 이 앱 알림이 막혀 있어요. 폰 설정 → 애플리케이션 → Chrome(또는 HORIM) → 알림을 허용한 뒤 다시 와 주세요.',
  install: '아이폰은 홈 화면에 앱으로 추가한 뒤에 받을 수 있어요. 설정 → 홈 화면에 앱으로 추가하는 법을 봐 주세요.',
  unsupported: '이 브라우저는 폰 알림을 지원하지 않아요. 크롬에서 열거나 홈 화면 앱으로 열어 주세요.',
  demo: '데모 모드에서는 폰 알림을 쓸 수 없어요. 알림 목록(🔔)에는 그대로 쌓여요.',
};
const sw = (on, attrs = '') => `<button class="switch" role="switch" aria-checked="${on}" ${attrs}><i></i></button>`;

export function registerNotify() {
  router.register('notif-settings', {
    tabbar: false,
    render(el) {
      el.innerHTML = `${header({ title: '알림 설정', back: true })}<div class="nset"></div>`;
      el.querySelector('[data-act=back]').onclick = () => router.back();
      const root = el.querySelector('.nset');
      let off = [];
      let push = 'off';
      let busy = false;
      const paint = () => {
        const canPush = push === 'on' || push === 'off';
        root.innerHTML = `
          <div class="card flat nset-card"><div class="nset-row">
            <span class="em">📱</span><div class="grow"><b>폰 알림 받기</b><p class="tiny muted">${PUSH_NOTE[push]}</p></div>
            ${sw(push === 'on', `data-push ${canPush ? '' : 'disabled'} aria-label="폰 알림 받기"`)}</div></div>
          <div class="section-title"><h2>받을 알림</h2></div>
          <div class="card flat nset-card">${NOTIF_KINDS.map(k => `<div class="nset-row">
            <span class="em">${k.icon}</span><div class="grow"><b>${k.label}</b><p class="tiny muted">${k.desc}</p></div>
            ${sw(!off.includes(k.g), `data-g="${k.g}" aria-label="${k.label} 알림"`)}</div>`).join('')}</div>
          <p class="tiny faint" style="margin:10px 4px 0">끈 알림은 폰으로도 안 오고, 알림 목록(🔔)에도 쌓이지 않아요.</p>`;
        stagger(root.children, { step: 20 });
      };
      (async () => {
        [off, push] = await Promise.all([api.notifPrefs.get().catch(() => []), pushState().catch(() => 'unsupported')]);
        paint();
      })();
      on(root, '[data-g]', 'click', async (e, b) => {
        if (busy) return;
        const g = b.dataset.g;
        const turnOn = b.getAttribute('aria-checked') !== 'true';
        b.setAttribute('aria-checked', String(turnOn));   // 바로 바뀐 것처럼 보이고, 실패하면 되돌린다
        busy = true;
        try { off = await api.notifPrefs.set(g, turnOn); } catch (er) { b.setAttribute('aria-checked', String(!turnOn)); shake(b); toast(er.message); } finally { busy = false; }
      });
      on(root, '[data-push]', 'click', async (e, b) => {
        if (busy || b.disabled) return;
        busy = true;
        b.setAttribute('aria-busy', 'true');
        try {
          if (push === 'on') { await disablePush(); toast('이 폰의 알림을 껐어요'); } else { await enablePush(); toast('이제 폰으로 알림이 와요 🔔'); }
        } catch (er) { shake(b); toast(er.message || '알림을 켜지 못했어요. 잠시 뒤 다시 해 주세요'); }
        push = await pushState().catch(() => push);
        busy = false;
        paint();
      });
    },
  });
}
