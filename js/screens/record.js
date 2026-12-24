// 기록 탭: 내 다이어리 달력 · 이번 달 숫자 · 날짜별 내 기록(당일 취소 · 7일 안 고치기) · 지난 날 기록
import { api } from '../data/api.js';
import { router } from '../ui/router.js';
import { sheet, toast, confirm, countUp, stagger } from '../ui/motion.js';
import { esc, on, header, emptyState } from '../ui/dom.js';
import { todayKST, monthRange, monthGrid, labelOf, timeKST, canRecordOn } from '../core/dates.js';
import { goalText, fmtAmount, workoutKind, workoutSummary } from '../core/catalog.js';
import { streakOf, activeDatesByMember, seedFor } from '../core/scoring.js';
import { state } from '../state.js';
import { bus, isActiveOn, doneOn, catIcon, openRecord } from './shared.js';

export function registerRecord() {
  router.register('record', {
    render(el) {
      let month = todayKST().slice(0, 7) + '-01';
      let mine = [];
      let r = null;
      let monthPts = 0;   // 이번 달 내 점수(서버가 센 순위에서)
      el.innerHTML = `${header({ title: '기록', right: '<button class="btn primary small" data-act="rec">+ 기록하기</button>' })}
        <div class="stat-row"><div class="stat"><b data-s="days">0</b><span>이번 달 완료일</span></div>
          <div class="stat"><b data-s="streak">0</b><span>연속 기록</span></div><div class="stat"><b data-s="pts">0</b><span>이번 달 점수</span></div></div>
        <section class="card" style="margin-top:14px">
          <div class="cal-head"><button class="icon-btn" data-act="prev" aria-label="이전 달">‹</button><h2 class="cal-title"></h2><button class="icon-btn" data-act="next" aria-label="다음 달">›</button></div>
          <div class="cal-grid"></div>
          <div class="row small muted" style="margin-top:10px;gap:14px;justify-content:center"><span class="row" style="gap:4px"><i style="width:12px;height:12px;border-radius:4px;background:var(--accent);display:inline-block"></i>다 했어요</span>
            <span class="row" style="gap:4px"><i style="width:12px;height:12px;border-radius:4px;background:color-mix(in srgb,var(--accent) 22%,transparent);display:inline-block"></i>일부</span>
            <span class="row" style="gap:4px"><i style="width:12px;height:12px;border-radius:4px;border:1.5px dashed var(--text-3);display:inline-block"></i>나중에 기록</span></div></section>
        <div class="section-title"><h2>최근 기록</h2></div>
        <div class="card flat recent" style="padding:4px 14px"></div>`;
      const $ = s => el.querySelector(s);

      const myEntries = () => {
        const myParts = new Set(mine.map(x => x.part.id));
        return r.entries.filter(e => myParts.has(e.participationId));
      };

      const paint = () => {
        const t = todayKST();
        const { from, to } = monthRange(month);
        const actives = mine.filter(x => x.part.status === 'active');
        const es = myEntries();
        const myDates = activeDatesByMember(r.challenges, r.parts.filter(p => p.memberId === state.me.id), r.entries).get(state.me.id) || [];
        const dset = new Set(myDates);
        const monthDays = myDates.filter(d => d >= monthRange(t).from && d <= t);
        countUp($('[data-s=days]'), 0, new Set(monthDays).size);
        countUp($('[data-s=streak]'), 0, streakOf(myDates, t, seedFor(r.seeds, state.me.id)).current);
        countUp($('[data-s=pts]'), 0, monthPts);

        $('.cal-title').textContent = `${Number(month.slice(0, 4))}년 ${Number(month.slice(5, 7))}월`;
        $('.cal-grid').innerHTML = ['일', '월', '화', '수', '목', '금', '토'].map(d => `<div class="cal-dow">${d}</div>`).join('') +
          monthGrid(month).map((d, i) => {
            if (!d) return '<div></div>';
            const dayActs = actives.filter(x => isActiveOn(x.part, x.ch, d));
            const full = dayActs.length > 0 && dayActs.every(x => doneOn(x, d));
            const some = dset.has(d);
            const late = es.some(e => e.date === d && e.late);
            const cls = full ? 'mine-full' : some ? `mine ${late ? 'late' : ''}` : '';
            return `<button class="cal-day ${cls} ${d === t ? 'today' : ''} ${d > t ? 'future' : ''} ${i % 7 === 0 ? 'sun' : ''}" data-day="${d}"><span class="n">${Number(d.slice(8))}</span></button>`;
          }).join('');

        const recent = [...es].sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1)).slice(0, 12);
        const chOf = e => mine.find(x => x.part.id === e.participationId)?.ch;
        $('.recent').innerHTML = recent.length ? recent.map(e => {
          const ch = chOf(e);
          return ch ? `<div class="list-item"><span style="font-size:22px">${catIcon(ch)}</span><div class="grow"><p style="font-weight:700">${esc(goalText(ch))}</p>
            <p class="tiny muted">${labelOf(e.date)} · ${ch.mode === 'daily' ? '완료' : fmtAmount(ch.unit, e.amount)}${e.memo ? ` · “${esc(e.memo)}”` : ''}</p></div>${e.late ? '<span class="late-tag">나중에 기록함</span>' : ''}</div>` : '';
        }).join('') : emptyState('아직 기록이 없어요', '+ 기록하기로 첫 기록을 남겨 보세요');
        stagger($('.recent').children);
        void from; void to;
      };

      const openDay = day => {
        const es = myEntries().filter(e => e.date === day);
        const t = todayKST();
        const body = document.createElement('div');
        const chOf = e => mine.find(x => x.part.id === e.participationId)?.ch;
        body.innerHTML = `${es.length ? es.map(e => {
          const ch = chOf(e);
          const canUndo = !e.postId && e.createdAt && labelOf(e.createdAt.slice(0, 10)) && todayKST(new Date(e.createdAt)) === t;
          const fix = canRecordOn(day) ? (e.postId ? `data-fixp="${e.postId}"` : `data-fixe="${e.id}"`) : '';
          return `<div class="list-item"><span style="font-size:22px">${catIcon(ch)}</span><div class="grow"><p style="font-weight:700">${esc(goalText(ch))}</p>
            <p class="tiny muted">${ch.mode === 'daily' ? '하루 목표 완료' : fmtAmount(ch.unit, e.amount)} · ${timeKST(e.createdAt)}에 기록${e.late ? ' · 나중에 기록함' : ''}</p>${e.memo ? `<p class="small">“${esc(e.memo)}”</p>` : ''}</div>
            <div style="display:flex;flex-direction:column;gap:6px">${fix ? `<button class="btn ghost small" ${fix}>수정</button>` : ''}${canUndo ? `<button class="btn ghost small" data-undo="${e.id}">취소</button>` : ''}</div></div>`;
        }).join('') : '<p class="muted day-empty" style="text-align:center;padding:18px 0">이 날은 챌린지 기록이 없어요.</p>'}
          <div class="day-works"></div>
          ${canRecordOn(day) ? `<button class="btn primary block" data-act="add" style="margin-top:14px">${day === t ? '오늘 기록 추가' : '이 날 기록 남기기'}</button>` : day < t ? '<p class="tiny faint" style="text-align:center;margin-top:12px">기록은 최근 7일까지만 남길 수 있어요.</p>' : ''}`;
        const s = sheet({ title: `${labelOf(day)}${labelOf(day).length <= 2 ? ` · ${Number(day.slice(5, 7))}/${Number(day.slice(8))}` : ''}`, content: body });
        on(body, '[data-act=add]', 'click', () => { s.close(); setTimeout(() => openRecord({ date: day }), 260); });
        // 고치기: 챌린지 기록은 그 기록을, 운동 기록에서 더해진 몫은 그 운동 기록을 연다
        const reopen = opts => { s.close(); setTimeout(() => openRecord(opts), 260); };
        on(body, '[data-fixe]', 'click', (e, b) => reopen({ editEntry: { id: b.dataset.fixe } }));
        on(body, '[data-fixp]', 'click', async (e, b) => {
          try { reopen({ editPost: await api.posts.get(b.dataset.fixp) }); } catch (er) { toast(er.message); }
        });
        // 이 날 남긴 내 운동 기록(챌린지 기록 말고): 7일 안이면 고치기
        api.posts.byMember(state.me.id, { limit: 60 }).then(list => {
          const works = list.filter(p => p.workDate === day && p.workout && p.workout.kind !== 'challenge');
          const box = body.querySelector('.day-works');
          if (!works.length || !box) return;
          body.querySelector('.day-empty')?.remove();
          box.innerHTML = `<p class="tiny faint" style="margin:12px 0 2px">운동 기록</p>${works.map(p => {
            const k = workoutKind(p.workout.kind);
            return `<div class="list-item"><span style="font-size:22px">${k?.icon || '💪'}</span><div class="grow"><p style="font-weight:700">${esc(k?.label || '운동')}</p>
              <p class="tiny muted">${esc(workoutSummary(p.workout))} · ${timeKST(p.createdAt)}에 기록</p>${p.text ? `<p class="small">“${esc(p.text)}”</p>` : ''}</div>
              ${canRecordOn(day) ? `<button class="btn ghost small" data-fixw="${p.id}">수정</button>` : ''}</div>`;
          }).join('')}`;
          on(box, '[data-fixw]', 'click', (e, b) => reopen({ editPost: works.find(p => p.id === b.dataset.fixw) }));
        }).catch(() => {});
        on(body, '[data-undo]', 'click', async (e, b) => {
          if (!(await confirm({ title: '이 기록을 취소할까요?', ok: '기록 취소', danger: true }))) return;
          try { await api.entries.remove(b.dataset.undo); toast('기록을 취소했어요'); s.close(); refresh(); } catch (er) { toast(er.message); }
        });
      };

      async function refresh() {
        const t = todayKST();
        const lo = month < monthRange(t).from ? month : monthRange(t).from;
        const hi = monthRange(month).to > t ? monthRange(month).to : t;
        try {
          let lb;
          [mine, r, lb] = await Promise.all([api.challenges.myParticipations(), api.entries.range({ from: lo, to: hi, lookback: 0, member: state.me.id }),
            api.entries.leaderboard(monthRange(t))]);
          monthPts = lb.find(x => x.memberId === state.me.id)?.points || 0;
        } catch (er) { toast(navigator.onLine === false ? '인터넷 연결을 확인해 주세요' : er.message); if (!r) return; }
        paint();
      }

      on(el, '[data-act]', 'click', (e, b) => {
        const a = b.dataset.act;
        if (a === 'rec') openRecord();
        if (a === 'prev' || a === 'next') {
          const [y, m] = month.split('-').map(Number);
          month = new Date(Date.UTC(y, m - 1 + (a === 'next' ? 1 : -1), 1)).toISOString().slice(0, 10);
          const g = $('.cal-grid');
          g.animate([{ opacity: 1 }, { opacity: 0, transform: `translateX(${a === 'next' ? -20 : 20}px)` }], { duration: 120 }).finished.then(async () => {
            await refresh();
            g.animate([{ opacity: 0, transform: `translateX(${a === 'next' ? 20 : -20}px)` }, { opacity: 1, transform: 'none' }], { duration: 220, easing: 'cubic-bezier(.22,1,.36,1)' });
          });
        }
      });
      on(el, '[data-day]', 'click', (e, b) => openDay(b.dataset.day));
      bus.addEventListener('changed', refresh);
      refresh();
      return { refresh, cleanup: () => bus.removeEventListener('changed', refresh) };
    },
  });
}
