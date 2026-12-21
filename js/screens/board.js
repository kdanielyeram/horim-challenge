// 공지사항 게시판(목록 · 본문 · 사범님 글쓰기)과 '내 현황'(진행 상황 한눈에)
import { api } from '../data/api.js';
import { openFeedback } from './feedback.js';
import { router } from '../ui/router.js';
import { toast, confirm, countUp, stagger } from '../ui/motion.js';
import { esc, on, header, avatar, emptyState } from '../ui/dom.js';
import { todayKST, labelOf, weekRange, monthRange, addDays, daysBetween } from '../core/dates.js';
import { NOTICE_KINDS, goalText, fmtAmount } from '../core/catalog.js';
import { leaderboard, streakOf, activeDatesByMember, seedFor, progressOf } from '../core/scoring.js';
import { state, isCoach } from '../state.js';
import { bus, changed, catIcon, progressHTML, lastDay } from './shared.js';
import { draft } from '../ui/draft.js';

// ── 읽은 공지 (이 폰에만 기억, 서버에 보내지 않음)
const READ_KEY = 'horim:notice-read';
const readSet = () => { try { return new Set(JSON.parse(localStorage.getItem(READ_KEY) || '[]')); } catch { return new Set(); } };
export function markNoticeRead(id) {
  const s = readSet(); s.add(id);
  try { localStorage.setItem(READ_KEY, JSON.stringify([...s].slice(-300))); } catch { /* 괜찮다 */ }
}
// 2주 안에 올라온, 아직 안 읽은 공지 수
export function unreadNotices(list) {
  const s = readSet();
  const since = Date.now() - 14 * 86400e3;
  return list.filter(n => !s.has(n.id) && new Date(n.createdAt).getTime() > since).length;
}

const KIND_CLASS = { 공지: 'navy', 훈련: 'green', 이벤트: 'red', 정보: 'gold' };
const kindTag = k => `<span class="tag ${KIND_CLASS[k] || ''}">${esc(k)}</span>`;
export const noticeTitle = n => n.title || String(n.text).split('\n')[0].slice(0, 40);
const dateText = iso => {
  const d = todayKST(new Date(iso));
  const l = labelOf(d);
  return l === '오늘' || l === '어제' ? l : `${Number(d.slice(5, 7))}.${Number(d.slice(8))}`;
};

export function noticeRow(n, read) {
  return `<button class="notice-row ${n.pinned ? 'pinned' : ''}" data-notice="${n.id}">
    <div class="grow">
      <p class="nt">${!read ? '<i class="new-dot" aria-label="새 공지"></i>' : ''}${n.pinned ? '📌 ' : ''}${esc(noticeTitle(n))}</p>
      <p class="nm">${kindTag(n.category)}<span>${esc(n.author?.nickname || '사범님')} · ${dateText(n.createdAt)}</span></p>
    </div><span class="faint">›</span></button>`;
}

export function registerBoard() {
  // ── 공지 목록
  router.register('notices', {
    tabbar: false,
    render(el) {
      let kind = '';
      let list = [];
      el.innerHTML = `${header({ title: '공지사항', back: true, right: isCoach() ? '<button class="btn primary small" data-act="new">+ 공지</button>' : '' })}
        <div class="chips scroll">${['', ...NOTICE_KINDS].map(k => `<button class="chip ${k === '' ? 'on' : ''}" data-kind="${k}">${k || '전체'}</button>`).join('')}</div>
        <div class="notice-list card flat" style="padding:0 4px;margin-top:12px"></div>`;
      const box = el.querySelector('.notice-list');
      const paint = () => {
        const read = readSet();
        const shown = list.filter(n => !kind || n.category === kind);
        box.innerHTML = (shown.length ? shown.map(n => noticeRow(n, read.has(n.id))).join('') : emptyState(kind ? `${kind} 글이 아직 없어요` : '아직 공지가 없어요'))
          + '<button class="btn ghost block" data-fb style="margin:20px 0 8px">💌 피드백 보내기</button>';
        box.querySelector('[data-fb]').onclick = () => openFeedback();
        stagger(box.children);
      };
      async function refresh() {
        try { list = await api.notices.list(); } catch (e) { toast(e.message); }
        paint();
      }
      el.querySelector('[data-act=back]').onclick = () => router.back();
      on(el, '[data-act=new]', 'click', () => router.go('notice-new'));
      on(el, '[data-kind]', 'click', (e, b) => {
        kind = b.dataset.kind;
        el.querySelectorAll('[data-kind]').forEach(c => c.classList.toggle('on', c === b));
        paint();
      });
      on(el, '[data-notice]', 'click', (e, b) => router.go('notice', { id: b.dataset.notice }));
      bus.addEventListener('changed', refresh);
      refresh();
      return { refresh, cleanup: () => bus.removeEventListener('changed', refresh) };
    },
  });

  // ── 공지 본문
  router.register('notice', {
    tabbar: false,
    render(el, { id }) {
      el.innerHTML = `${header({ title: '공지', back: true })}<article class="notice-body"></article>`;
      el.querySelector('[data-act=back]').onclick = () => router.back();
      const body = el.querySelector('.notice-body');
      const paint = n => {
        if (!n) { body.innerHTML = emptyState('내려간 공지예요'); return; }
        markNoticeRead(n.id);
        body.innerHTML = `<p class="row" style="gap:6px">${kindTag(n.category)}${n.pinned ? '<span class="tag">📌 고정</span>' : ''}</p>
          <h2 class="nb-title">${esc(noticeTitle(n))}</h2>
          <p class="small muted">${esc(n.author?.nickname || '사범님')} · ${labelOf(todayKST(new Date(n.createdAt)))} ${todayKST(new Date(n.createdAt)).replace(/-/g, '.')}</p>
          <div class="nb-text">${esc(n.text).replace(/\n/g, '<br>')}</div>
          ${isCoach() ? `<div class="row" style="gap:8px;margin-top:22px"><button class="btn ghost small" data-act="pin">${n.pinned ? '고정 풀기' : '맨 위에 고정'}</button>
            <button class="btn ghost small danger-text" data-act="rm">공지 내리기</button></div>` : ''}`;
        on(body, '[data-act=pin]', 'click', async () => {
          try { await api.notices.pin(n.id, !n.pinned); toast(n.pinned ? '고정을 풀었어요' : '맨 위에 고정했어요'); changed(); load(); } catch (e) { toast(e.message); }
        });
        on(body, '[data-act=rm]', 'click', async () => {
          if (!(await confirm({ title: '이 공지를 내릴까요?', body: '모든 회원에게서 사라져요.', ok: '내리기', danger: true }))) return;
          try { await api.notices.remove(n.id); toast('공지를 내렸어요'); changed(); router.back(); } catch (e) { toast(e.message); }
        });
      };
      async function load() {
        try { paint((await api.notices.list()).find(x => x.id === id)); } catch (e) { toast(e.message); }
      }
      load();
    },
  });

  // ── 사범님 공지 쓰기
  router.register('notice-new', {
    tabbar: false,
    render(el) {
      let kind = '공지';
      el.innerHTML = `${header({ title: '공지 올리기', back: true })}
        <form onsubmit="return false"><input type="hidden" name="kind" value="">
          <div class="field"><span>종류</span><div class="chips">${NOTICE_KINDS.map(k => `<button type="button" class="chip ${k === kind ? 'on' : ''}" data-kind="${k}">${k}</button>`).join('')}</div></div>
          <label class="field"><span>제목 (선택, 40자)</span><input class="input" name="title" maxlength="40" placeholder="예: 토요일 승급심사 특강"></label>
          <label class="field"><span>내용</span><textarea class="input" name="text" maxlength="1000" rows="7" placeholder="회원들에게 알릴 내용을 적어 주세요"></textarea></label>
          <label class="check"><input type="checkbox" name="pin"> 맨 위에 고정하기</label>
          <p class="err-text"></p>
          <button class="btn primary block" data-act="save">올리기</button></form>`;
      el.querySelector('[data-act=back]').onclick = () => router.back();
      const form = el.querySelector('form');
      const pickKind = k => { kind = NOTICE_KINDS.includes(k) ? k : '공지'; form.elements.kind.value = kind === '공지' ? '' : kind; el.querySelectorAll('[data-kind]').forEach(c => c.classList.toggle('on', c.dataset.kind === kind)); };
      // 쓰던 공지는 임시 저장(종류는 고르기만 해선 '쓴 것'으로 치지 않는다)
      const d = draft.bind(form, 'notice', () => router.markDirty(!!(form.elements.title.value.trim() || form.elements.text.value.trim() || form.elements.pin.checked)));
      if (d.restored) { pickKind(form.elements.kind.value || '공지'); toast('쓰던 공지를 불러왔어요'); }
      on(el, '[data-kind]', 'click', (e, b) => { pickKind(b.dataset.kind); d.save(); });
      const save = el.querySelector('[data-act=save]');
      save.onclick = async () => {
        const f = n => el.querySelector(`[name=${n}]`);
        if (!f('text').value.trim()) return (el.querySelector('.err-text').textContent = '내용을 적어 주세요');
        save.disabled = true;
        try {
          await api.notices.create({ title: f('title').value, text: f('text').value, category: kind, pinned: f('pin').checked });
          draft.clear('notice');
          router.markDirty(false);
          toast('공지를 올렸어요');
          changed();
          router.back();
        } catch (e) { el.querySelector('.err-text').textContent = e.message; } finally { save.disabled = false; }
      };
    },
  });

  // ── 내 현황
  router.register('my-status', {
    tabbar: false,
    render(el) {
      el.innerHTML = `${header({ title: '내 현황', back: true, right: '<button class="link" data-act="edit">수정</button>' })}<div class="ms"></div>`;
      el.querySelector('[data-act=back]').onclick = () => router.back();
      on(el, '[data-act=edit]', 'click', () => router.go('settings-profile'));
      const root = el.querySelector('.ms');

      const paint = (mine, r, notices) => {
        const me = state.me;
        const t = todayKST();
        const myParts = r.parts.filter(p => p.memberId === me.id);
        const myDates = activeDatesByMember(r.challenges, myParts, r.entries).get(me.id) || [];
        const wk = weekRange(t);
        const weekDays = new Set(myDates.filter(d => d >= wk.from && d <= t)).size;
        const streak = streakOf(myDates, t, seedFor(r.seeds, me.id)).current;
        const lb = leaderboard(r.members, r.challenges, r.parts, r.entries, { ...wk, cls: me.cls, seeds: r.seeds });
        const myRank = lb.find(x => x.memberId === me.id)?.rank;
        const monthPts = leaderboard(r.members, r.challenges, r.parts, r.entries, { ...monthRange(t), seeds: r.seeds }).find(x => x.memberId === me.id)?.points || 0;

        const active = mine.filter(x => x.part.status === 'active');
        const success = active.filter(x => progressOf(x.ch, x.entries).ratio >= 1);
        const mates = new Set(success.flatMap(x => (x.others || []).map(o => o.id)).filter(id => id !== me.id));
        const running = active.filter(x => x.part.startDate && t <= lastDay(x.part, x.ch) && progressOf(x.ch, x.entries).ratio < 1);
        const recent = mine.flatMap(x => x.entries.map(e => ({ e, ch: x.ch })))
          .sort((a, b) => (a.e.createdAt < b.e.createdAt ? 1 : -1)).slice(0, 5);
        const read = readSet();

        root.innerHTML = `
          <section class="ms-head">${avatar(me.nickname, 64)}<div class="grow"><h2>${esc(me.nickname)}${me.role === 'coach' ? ' <span class="tag navy">사범</span>' : ''}</h2>
            <p class="small muted">${esc(me.grade)} · ${esc(me.cls)}${me.rank ? ` · ${esc(me.rank)}` : ''}</p></div></section>
          <section class="card ms-card">
            <div class="ms-stats">
              <div><span>이번 주 완료</span><b><i data-n="${weekDays}">0</i>일</b></div>
              <div><span>연속 기록</span><b><i data-n="${streak}">0</i>일</b></div>
              <div><span>${esc(me.cls)} 순위</span><b>${myRank ? `<i data-n="${myRank}">0</i>위` : '-'}</b></div>
            </div>
            <button class="ms-line" data-go-tab="challenge"><span class="lbl">챌린지</span><span class="grow">🏅 <b>${success.length}번 성공</b>${mates.size ? ` <span class="muted small">${mates.size}명과 함께</span>` : ''}</span><span class="more">보기 ›</span></button>
            <button class="ms-line" data-act="my-profile"><span class="lbl">응원</span><span class="grow">🔥 <b>받은 응원 · 한 줄</b></span><span class="more">내 프로필 ›</span></button>
            <button class="ms-line" data-go-tab="record"><span class="lbl">점수</span><span class="grow">🐯 <b>${monthPts}점</b> <span class="muted small">이번 달</span></span><span class="more">기록 ›</span></button>
          </section>

          <div class="section-title"><h2>진행 중인 챌린지 <span class="accent-num">${running.length}</span></h2></div>
          <div class="stack" style="gap:10px">${running.length ? running.map(x => {
            const left = daysBetween(t, lastDay(x.part, x.ch));
            const people = [me, ...(x.others || []).filter(o => o.id !== me.id)].slice(0, 3);
            return `<button class="card ms-ch press" data-part="${x.part.id}">
              <div class="row" style="gap:10px"><div class="faces">${people.map(p => avatar(p.nickname, 28)).join('')}</div>
                <div class="grow"><p class="small"><b>${catIcon(x.ch)} ${esc(goalText(x.ch))}</b></p></div><span class="dday">${left === 0 ? 'D-DAY' : `D-${left}`}</span></div>
              <div style="margin-top:10px">${progressHTML(x)}</div></button>`;
          }).join('') : `<div class="card flat">${emptyState('진행 중인 챌린지가 없어요', '챌린지 탭에서 새로 시작해 보세요')}</div>`}</div>

          <div class="section-title"><h2>공지사항</h2><button class="link" data-act="notices">전체 보기 ›</button></div>
          <div class="card flat" style="padding:0 4px">${notices.length ? notices.slice(0, 3).map(n => noticeRow(n, read.has(n.id))).join('') : '<p class="small muted" style="padding:14px 10px">아직 공지가 없어요</p>'}</div>

          <div class="section-title"><h2>최근 기록</h2><button class="link" data-go-tab="record">더보기 ›</button></div>
          <div class="card flat" style="padding:4px 14px">${recent.length ? recent.map(({ e, ch }) => `<div class="list-item"><span style="font-size:20px">${catIcon(ch)}</span>
            <div class="grow"><p style="font-weight:700">${esc(goalText(ch))}</p><p class="tiny muted">${ch.mode === 'daily' ? '하루 목표 완료' : fmtAmount(ch.unit, e.amount)}</p></div>
            <span class="tiny faint">${labelOf(e.date)}</span></div>`).join('') : '<p class="small muted" style="padding:10px 0">아직 기록이 없어요</p>'}</div>`;
        root.querySelectorAll('[data-n]').forEach(i => countUp(i, 0, Number(i.dataset.n), 600));
        stagger(root.children, { step: 18 });
      };

      async function refresh() {
        const t = todayKST();
        try {
          const lo = addDays(t, -40) < monthRange(t).from ? addDays(t, -40) : monthRange(t).from;
          const [mine, r, notices] = await Promise.all([api.challenges.myParticipations(), api.entries.range({ from: lo, to: t }), api.notices.list()]);
          paint(mine, r, notices);
        } catch (e) { toast(navigator.onLine === false ? '인터넷 연결을 확인해 주세요' : e.message); }
      }
      on(el, '[data-go-tab]', 'click', (e, b) => router.tab(b.dataset.goTab));
      on(el, '[data-act=notices]', 'click', () => router.go('notices'));
      on(el, '[data-act=my-profile]', 'click', () => router.go('profile', { id: state.me.id }));
      on(el, '[data-notice]', 'click', (e, b) => router.go('notice', { id: b.dataset.notice }));
      on(el, '[data-part]', 'click', (e, b) => router.go('challenge-detail', { partId: b.dataset.part }));
      bus.addEventListener('changed', refresh);
      refresh();
      return { refresh, cleanup: () => bus.removeEventListener('changed', refresh) };
    },
  });
}
