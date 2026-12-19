// 여러 화면이 함께 쓰는 데이터 가공 · 시트(기록하기, 초대 수락).
import { api } from '../data/api.js';
import { router } from '../ui/router.js';
import { sheet, stamp, toast, spring } from '../ui/motion.js';
import { esc, on, avatar } from '../ui/dom.js';
import { todayKST, addDays, backfillChoices, canRecordOn, labelOf, recordDate } from '../core/dates.js';
import { describe, goalText, dailyAmount, fmtAmount, categoryOf } from '../core/catalog.js';
import { completedDates, progressOf, isDayComplete } from '../core/scoring.js';
import { state } from '../state.js';

export const bus = new EventTarget();
export const changed = () => bus.dispatchEvent(new Event('changed'));

export function lastDay(part, ch) {
  if (!part.startDate) return null;
  return ch.mode === 'daily' ? addDays(part.startDate, ch.days - 1) : (ch.endDate || addDays(part.startDate, ch.days - 1));
}

export function isActiveOn(part, ch, date) {
  if (part.status !== 'active' || !part.startDate) return false;
  return date >= part.startDate && date <= lastDay(part, ch);
}

export function isFinished(x, today = todayKST()) {
  const { part, ch, entries } = x;
  if (part.status !== 'active') return false;
  if (ch.mode === 'total' && progressOf(ch, entries).ratio >= 1) return true;
  if (ch.mode === 'daily' && completedDates(ch, entries).length >= ch.days) return true;
  return today > lastDay(part, ch);
}

export function dayAmount(entries, date) {
  return entries.filter(e => e.date === date).reduce((s, e) => s + Number(e.amount), 0);
}

export function doneOn(x, date) {
  const { ch, entries } = x;
  if (ch.mode === 'daily') return isDayComplete(ch, dayAmount(entries, date));
  return progressOf(ch, entries).ratio >= 1 || dayAmount(entries, date) > 0;
}

export function catIcon(ch) { return categoryOf(ch.category)?.icon || '🔥'; }

export function progressHTML(x) {
  const { ch, entries } = x;
  const p = progressOf(ch, entries);
  const label = ch.mode === 'daily' ? `${p.done} / ${p.goal}일` : `${fmtAmount(ch.unit, p.done)} / ${fmtAmount(ch.unit, p.goal)}`;
  return `<div class="row between small"><span class="muted">${label}</span><b>${Math.round(p.ratio * 100)}%</b></div>
    <div class="progress ${ch.mode === 'total' ? 'red' : ''}"><i style="width:${p.ratio * 100}%"></i></div>`;
}

// ── 기록하기 시트
export async function openRecord({ partId = null, date = null } = {}) {
  const all = await api.challenges.myParticipations();
  const choices = backfillChoices();
  let curDate = date && canRecordOn(date) ? date : choices[0].key;
  let curPart = partId;

  const body = document.createElement('div');
  const paint = () => {
    const avail = all.filter(x => isActiveOn(x.part, x.ch, curDate));
    if (!avail.some(x => x.part.id === curPart)) curPart = avail[0]?.part.id || null;
    const x = avail.find(a => a.part.id === curPart);
    const done = x && x.ch.mode === 'daily' && doneOn(x, curDate);
    body.innerHTML = `
      <div class="field"><span>언제 한 거예요?</span>
        <div class="chips scroll" data-nodrag>${choices.map(c => `<button class="chip ${c.key === curDate ? 'on' : ''}" data-date="${c.key}">${c.label}</button>`).join('')}</div>
        ${curDate !== choices[0].key ? '<p class="tiny faint">지난 날짜 기록에는 "나중에 기록함" 표시가 붙어요. 최근 7일까지만 남길 수 있어요.</p>' : ''}</div>
      <div class="field"><span>어떤 챌린지?</span>
        ${avail.length ? `<div class="chips">${avail.map(a => `<button class="chip ${a.part.id === curPart ? 'on' : ''}" data-part="${a.part.id}">${catIcon(a.ch)} ${esc(a.ch.title || a.ch.exercise)}</button>`).join('')}</div>`
        : `<p class="muted small">이 날짜에 진행 중인 챌린지가 없어요.</p><button class="btn ghost small" data-act="new">챌린지 만들기</button>`}</div>
      ${x ? `<div class="card flat" style="margin-bottom:14px"><p class="small muted">${esc(describe(x.ch))}</p>
        ${x.ch.mode === 'daily'
          ? `<p style="margin-top:6px;font-weight:800">${done ? '이 날은 이미 완료했어요 ✓' : `오늘 목표: ${esc(goalText(x.ch))}`}</p>`
          : `<label class="field" style="margin:10px 0 0"><span>몇 ${x.ch.unit === 'sec' ? '초' : x.ch.unit === 'km' ? 'km' : '회'} 했어요?</span>
              <input class="input" name="amount" type="number" inputmode="decimal" min="0" placeholder="0"></label>
             <div class="quick">${(x.ch.unit === 'km' ? [1, 3, 5] : x.ch.unit === 'sec' ? [30, 60, 120] : [10, 30, 50, 100]).map(n => `<button data-add="${n}">+${n}</button>`).join('')}</div>`}
        </div>
        <label class="field"><span>한 줄 메모 (선택)</span><input class="input" name="memo" maxlength="80" placeholder="예: 오늘 다리 무거웠는데 끝까지!"></label>
        <label class="check" style="margin-bottom:14px"><input type="checkbox" name="share"> 커뮤니티에도 올리기</label>
        <button class="btn primary block" data-act="save" ${done ? 'disabled' : ''}>${x.ch.mode === 'daily' ? '완료했어요' : '기록 저장'}</button>` : ''}`;
  };
  paint();
  const s = sheet({ title: '기록하기', content: body, tall: false });
  on(body, '[data-date]', 'click', (e, b) => { curDate = b.dataset.date; paint(); });
  on(body, '[data-part]', 'click', (e, b) => { curPart = b.dataset.part; paint(); });
  on(body, '[data-add]', 'click', (e, b) => { const i = body.querySelector('[name=amount]'); i.value = (Number(i.value) || 0) + Number(b.dataset.add); spring(i, {}, { transform: t => `scale(${1.04 - 0.04 * t})` }); });
  on(body, '[data-act=new]', 'click', () => { s.close(); router.go('challenge-new'); });
  on(body, '[data-act=save]', 'click', async (e, btn) => {
    const x = all.find(a => a.part.id === curPart);
    const amount = x.ch.mode === 'daily' ? dailyAmount(x.ch) : Number(body.querySelector('[name=amount]').value);
    const memo = body.querySelector('[name=memo]').value;
    const share = body.querySelector('[name=share]').checked;
    try {
      btn.disabled = true;
      curDate = recordDate({ picked: curDate, openedOn: choices[0].key });
      await api.entries.add({ partId: curPart, date: curDate, amount, memo });
      btn.classList.add('done');
      btn.textContent = '✓ 저장했어요';
      stamp(btn);
      changed();
      setTimeout(() => {
        s.close();
        if (share) {
          const dayN = x.ch.mode === 'daily' ? completedDates(x.ch, [...x.entries, { date: curDate, amount }]).length : null;
          router.go('compose', { tag: { title: goalText(x.ch), day: dayN, date: curDate }, text: memo });
        }
      }, 650);
    } catch (err) {
      btn.disabled = false;
      toast(err.message);
    }
  });
  return s;
}

// ── 받은 챌린지 수락 시트
export function openInvite(x, onDone) {
  const body = document.createElement('div');
  let start = 'today';
  body.innerHTML = `
    <div class="row" style="gap:10px;margin-bottom:12px">${avatar(x.inviter?.nickname || '?', 40)}
      <div><b>${esc(x.inviter?.nickname || '알 수 없음')}</b><span class="muted">님이 챌린지를 걸었어요</span></div></div>
    <div class="card flat preview-card" style="margin-bottom:16px"><p class="small muted">${catIcon(x.ch)} ${esc(categoryOf(x.ch.category)?.label || '')}</p>
      <h3 style="font-size:18px;margin-top:4px">${esc(describe(x.ch))}</h3>
      ${x.ch.mode === 'total' && x.ch.endDate ? `<p class="small muted" style="margin-top:4px">기한: ${labelOf(x.ch.endDate)}까지</p>` : ''}</div>
    <div class="field"><span>언제부터 할까요?</span>
      <div class="seg" data-seg="start"><span class="seg-pill"></span><button class="on" data-v="today">오늘부터</button><button data-v="tomorrow">내일부터</button></div>
      <p class="tiny faint start-hint">지금 바로 시작해요.</p></div>
    <div class="dialog-actions" style="margin-top:8px"><button class="btn ghost" data-act="no">거절</button><button class="btn primary" data-act="yes">수락하기</button></div>`;
  const s = sheet({ title: '받은 챌린지', content: body });
  segControl(body.querySelector('[data-seg=start]'), v => {
    start = v;
    body.querySelector('.start-hint').textContent = v === 'today' ? '지금 바로 시작해요.' : '내일 0시(한국 시간)부터 기록할 수 있어요.';
  });
  on(body, '[data-act]', 'click', async (e, b) => {
    const yes = b.dataset.act === 'yes';
    try {
      await api.challenges.respond(x.part.id, yes, start);
      if (yes) { stamp(b); toast(start === 'today' ? '수락했어요! 오늘부터 시작 🐯' : '수락했어요! 내일부터 시작해요'); } else toast('거절했어요');
      changed();
      setTimeout(() => { s.close(); onDone?.(); }, yes ? 600 : 100);
    } catch (err) { toast(err.message); }
  });
}

// 세그먼트 컨트롤: 움직이는 알약 배경.
export function segControl(seg, onPick) {
  const pill = seg.querySelector('.seg-pill');
  const btns = [...seg.querySelectorAll('button')];
  const place = () => {
    const on = btns.find(b => b.classList.contains('on')) || btns[0];
    if (!pill || !on.offsetWidth) return;
    pill.style.width = `${on.offsetWidth}px`;
    pill.style.transform = `translateX(${on.offsetLeft - 4}px)`;
  };
  btns.forEach(b => b.addEventListener('click', () => {
    btns.forEach(x => x.classList.toggle('on', x === b));
    place();
    onPick(b.dataset.v);
  }));
  requestAnimationFrame(place);
  new ResizeObserver(place).observe(seg);
  return { set(v) { btns.forEach(x => x.classList.toggle('on', x.dataset.v === v)); place(); } };
}

export function memberName(members, id) { return members.find(m => m.id === id)?.nickname || '알 수 없음'; }
export const me = () => state.me;
