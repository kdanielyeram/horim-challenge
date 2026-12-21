// 피드백 보내기(회원 → 사범님) · 받은 피드백(사범님) · 도장 인스타그램
import { api } from '../data/api.js';
import { sheet, toast, confirm, shake, busy, drawCheck } from '../ui/motion.js';
import { esc, on, avatar, emptyState } from '../ui/dom.js';
import { relTime } from '../core/dates.js';
import { draft } from '../ui/draft.js';

export const INSTAGRAM = 'https://www.instagram.com/horim_taekwondo/';

export function openFeedback() {
  const body = document.createElement('div');
  body.innerHTML = `<p class="small muted" style="margin-bottom:10px">불편한 점, 있었으면 하는 기능, 고쳐야 할 점을 적어 주세요. <b>사범님만</b> 읽어요.</p>
    <textarea class="input" name="fb" maxlength="1000" placeholder="예: 기록할 때 줄넘기도 고를 수 있으면 좋겠어요" style="min-height:130px"></textarea>
    <button class="btn primary block" data-act="send" style="margin-top:12px">보내기</button>
    <a class="btn ghost block" href="${INSTAGRAM}" target="_blank" rel="noopener" style="margin-top:8px">📷 인스타그램 DM으로 보내기</a>`;
  const box = body.querySelector('[name=fb]');
  let finished = false;
  const s = sheet({ title: '💌 피드백 보내기', content: body, onClose: () => {
    draft.closed(openTok);
    if (!finished && box.value.trim()) toast('쓰던 피드백은 저장해 뒀어요. 다시 열면 이어서 쓸 수 있어요');
  } });
  const openTok = draft.opened({ type: 'feedback', key: 'feedback' });
  const saved = draft.get('feedback');
  if (saved?.t) { box.value = saved.t; toast('쓰던 피드백을 불러왔어요'); }
  box.addEventListener('input', () => { if (finished) return; if (box.value.trim()) draft.set('feedback', { t: box.value }); else draft.clear('feedback'); });
  on(body, '[data-act=send]', 'click', async (e, btn) => {
    if (!box.value.trim()) { shake(box); toast('내용을 적어 주세요'); return; }
    busy(btn);
    try {
      await api.feedback.send(box.value);
      finished = true;
      draft.clear('feedback');
      drawCheck(btn, '보냈어요. 고마워요!');
      setTimeout(() => s.close(), 900);
    } catch (er) { busy(btn, false); shake(btn); toast(er.message); }
  });
  return s;
}
draft.onResume('feedback', () => openFeedback());

export async function openFeedbackInbox() {
  const body = document.createElement('div');
  const paint = list => {
    body.innerHTML = list.length ? `<div class="list">${list.map(f => `<div class="fb-item" data-id="${f.id}">
      <div class="row" style="gap:10px">${avatar(f.author?.nickname || '?', 32)}<div class="grow"><p class="small"><b>${esc(f.author?.nickname || '탈퇴한 회원')}</b> <span class="faint tiny">${relTime(f.createdAt)}</span></p></div>
      <button class="link small" data-del>확인 완료</button></div>
      <p class="fb-text">${esc(f.text)}</p></div>`).join('')}</div>` : emptyState('받은 피드백이 없어요', '회원이 보내면 여기에 모여요');
  };
  let list = [];
  try { list = await api.feedback.list(); } catch (er) { toast(er.message); return; }
  paint(list);
  const s = sheet({ title: '📥 받은 피드백', content: body, tall: true });
  on(body, '[data-del]', 'click', async (e, b) => {
    const id = b.closest('[data-id]').dataset.id;
    if (!await confirm({ title: '확인한 피드백을 지울까요?', ok: '지우기' })) return;
    try { await api.feedback.remove(id); list = list.filter(f => f.id !== id); paint(list); } catch (er) { toast(er.message); }
  });
  return s;
}
