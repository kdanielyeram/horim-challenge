// 홈: 공지 · 받은 챌린지 · 인사와 연속 기록 · 오늘의 챌린지 · 달력 · 순위
import { api } from '../data/api.js';
import { router } from '../ui/router.js';
import { sheet, stamp, toast, countUp, stagger } from '../ui/motion.js';
import { esc, on, avatar, emptyState, profileLink } from '../ui/dom.js';
import { todayKST, addDays, monthRange, weekRange, monthGrid, labelOf, timeKST } from '../core/dates.js';
import { describe, goalText, dailyAmount, fmtAmount, CLASSES } from '../core/catalog.js';
import { streakOf, activeDatesByMember, completedDates, seedFor } from '../core/scoring.js';
import { unreadNotices, noticeTitle } from './board.js';
import { state, isCoach } from '../state.js';
import { SCHEMA_VERSION } from '../version.js';
import { bus, isActiveOn, doneOn, progressHTML, catIcon, openRecord, openInvite, segControl } from './shared.js';

const PAW = '<svg viewBox="0 0 24 24"><ellipse cx="12" cy="16" rx="5" ry="4.2"/><circle cx="6" cy="10.5" r="2.1"/><circle cx="18" cy="10.5" r="2.1"/><circle cx="9.3" cy="6.6" r="2"/><circle cx="14.7" cy="6.6" r="2"/></svg>';

export function registerHome() {
  router.register('home', {
    render(el) {
      let month = todayKST().slice(0, 7) + '-01';
      let rankRange = 'week';
      let rankCls = '';
      let data = null;
      let mine = [];
      let lastPoints = new Map();

      el.innerHTML = `
        <header class="topbar home-top"><div class="grow"><p class="small muted hello-date"></p><h1 class="hello-name"></h1></div>
          <div class="topbar-right"><button class="icon-btn top-ic" data-act="notices" aria-label="공지사항"><svg viewBox="0 0 24 24"><path d="M4 10v4a1 1 0 0 0 1 1h2.5L15 19V5L7.5 9H5a1 1 0 0 0-1 1z"/><path d="M7.5 15l1 4.2"/><path d="M18.5 9.5a3.5 3.5 0 0 1 0 5"/></svg><span class="badge-dot nb-dot hidden"></span></button>
            <button class="icon-btn top-ic" data-act="notifs" aria-label="알림"><svg viewBox="0 0 24 24"><path d="M6 16.5V11a6 6 0 0 1 12 0v5.5l1.5 1.5h-15z"/><path d="M10 20.5a2 2 0 0 0 4 0"/></svg><span class="badge-dot nf-dot hidden"></span></button>
            <button class="me-btn" data-act="me" aria-label="내 현황"></button></div></header>
        <div class="banners"></div>
        <section class="card ink streak-card"></section>
        <button class="card trained-card press" data-act="trained"></button>
        <div class="section-title"><h2>순위</h2><span class="small muted">꾸준할수록 올라가요</span></div>
        <div class="seg" data-seg="range"><span class="seg-pill"></span><button data-v="day">오늘</button><button class="on" data-v="week">이번 주</button><button data-v="month">이번 달</button></div>
        <div class="chips scroll" style="margin-top:10px">${['', ...CLASSES].map(c => `<button class="chip ${c === '' ? 'on' : ''}" data-cls="${c}">${c || '전체'}</button>`).join('')}</div>
        <section class="rank-area"></section>
        <div class="section-title"><h2>오늘의 챌린지</h2><button class="link" data-act="record">+ 기록하기</button></div>
        <div class="hscroll today-list"></div>
        <div class="section-title"><h2>호림 달력</h2><span class="small muted">날짜를 누르면 누가 했는지 보여요</span></div>
        <section class="card cal-card">
          <div class="cal-head"><button class="icon-btn" data-act="prev" aria-label="이전 달">‹</button><h2 class="cal-title"></h2><button class="icon-btn" data-act="next" aria-label="다음 달">›</button></div>
          <div class="cal-grid"></div></section>
        <button class="fab fab-wide" data-act="record" aria-label="기록하기">＋ 기록</button>`;

      const $ = s => el.querySelector(s);

      const paintHeader = async () => {
        const t = todayKST();
        $('.hello-date').textContent = `${labelOf(t).replace('오늘', '')}${t.replace(/-/g, '. ')}`.trim();
        const nm = state.me.nickname;
        $('.hello-name').innerHTML = `<span>${esc(nm)}${/님$/.test(nm) ? '' : '님'},</span> <span class="nowrap">오늘도 한 판!</span>`;   // 줄이 바뀌면 이름 뒤에서
        const ns = await api.notifs.list();
        $('.nf-dot').classList.toggle('hidden', !ns.some(n => !n.read));
        $('.me-btn').innerHTML = avatar(nm, 38, state.me.avatarUrl);
      };

      const paintBanners = async () => {
        // 사범님만: 서버 설정이 앱보다 예전이면 맨 위에 알린다 (기록·커뮤니티 같은 새 기능이 서버에서 막히기 전에)
        const [notices, sv] = await Promise.all([api.notices.list(), isCoach() ? api.serverVersion() : SCHEMA_VERSION]);
        $('.nb-dot').classList.toggle('hidden', !unreadNotices(notices));
        const invites = mine.filter(x => x.part.status === 'invited');
        const box = $('.banners');
        box.innerHTML = `${sv < SCHEMA_VERSION ? '<button class="banner warn press" data-act="server"><span>⚠️</span><span class="grow"><b>서버 설정 업데이트가 필요해요</b> · 눌러서 방법 보기</span><span class="faint">›</span></button>' : ''}${notices[0] ? `<button class="banner notice press" data-act="notice"><span>📢</span><span class="grow">${notices[0].pinned ? '📌 ' : ''}${esc(noticeTitle(notices[0]))}</span><span class="faint">›</span></button>` : ''}
          ${invites.length ? `<button class="banner invite press" data-act="invites"><span>🥋</span><span class="grow"><b>${esc(invites[0].inviter?.nickname || '')}</b>님${invites.length > 1 ? ` 외 ${invites.length - 1}명이 건 챌린지` : '이 건 챌린지가'} 수락을 기다려요</span><span class="faint">›</span></button>` : ''}`;
        box.onclick = e => {
          const b = e.target.closest('[data-act]');
          if (!b) return;
          if (b.dataset.act === 'server') openServerHelp(sv);
          else if (b.dataset.act === 'notice') router.go('notice', { id: notices[0].id });
          else openInvite(invites[0], refresh);
        };
      };

      const paintStreak = () => {
        const t = todayKST();
        const myDates = activeDatesByMember(data.challenges, data.parts.filter(p => p.memberId === state.me.id), data.entries).get(state.me.id) || [];
        const st = streakOf(myDates, t, seedFor(data.seeds, state.me.id));
        const today = mine.filter(x => isActiveOn(x.part, x.ch, t));
        const left = today.filter(x => !doneOn(x, t)).length;
        const week = weekRange(t);
        const days = Array.from({ length: 7 }, (_, i) => addDays(week.from, i));
        const set = new Set(myDates);
        $('.streak-card').innerHTML = `
          <div class="grow"><p class="small muted">연속 기록</p>
            <div class="row" style="align-items:baseline;gap:4px"><span class="streak-num">0</span><b>일</b></div>
            <div class="paws" style="margin-top:8px">${days.map(d => PAW.replace('<svg', `<svg class="${set.has(d) ? 'on' : ''}" aria-label="${d}"`)).join('')}</div></div>
          <div style="text-align:right"><p class="small muted">오늘 남은 챌린지</p><p style="font-size:28px;font-weight:900">${left}<span style="font-size:15px">개</span></p>
            <p class="tiny muted">${st.doneToday ? '오늘 몫 완료 🐯' : st.current ? '오늘 하면 이어져요' : '오늘부터 시작!'}</p></div>`;
        countUp($('.streak-num'), 0, st.current, 800);
        stagger($('.streak-card').querySelectorAll('.paws svg'), { y: 6, step: 40 });
      };

      // 오늘 훈련한 수련생 수(운동 기록·챌린지 완료를 남긴 사람)
      let lastTrained = 0;
      const paintTrained = async () => {
        let t;
        try { t = await api.workouts.today(); } catch { return; }
        const pct = t.total ? Math.round((t.count / t.total) * 100) : 0;
        const people = t.people || t.names.map(nickname => ({ nickname }));
        const FACES = 8;
        $('.trained-card').innerHTML = `<div class="row between"><p class="small muted">오늘 훈련한 수련생</p><span class="faint small">커뮤니티 ›</span></div>
          <div class="row" style="align-items:baseline;gap:4px;margin-top:2px"><span class="trained-num">${lastTrained}</span><b>명</b><span class="small muted">&nbsp;/ 전체 ${t.total}명</span></div>
          <div class="progress" style="margin-top:8px"><i style="width:${pct}%"></i></div>
          ${t.count ? `<div class="trained-faces" aria-label="오늘 기록한 사람: ${esc(t.names.join(', '))}">${people.slice(0, FACES).map(p => profileLink(p, avatar(p.nickname, 30, p.avatarUrl))).join('')}${people.length > FACES ? `<span class="tiny muted more">+${people.length - FACES}명</span>` : ''}</div>
          <p class="tiny muted" style="margin-top:6px">${people.slice(0, 5).map(p => esc(p.nickname)).join(' · ')}${people.length > 5 ? ` 외 ${people.length - 5}명` : ''}</p>` : '<p class="tiny muted" style="margin-top:8px">아직 아무도 기록하지 않았어요. 첫 기록을 남겨 보세요!</p>'}`;
        countUp($('.trained-num'), lastTrained, t.count, 700);   // 숫자는 툭 바꾸지 않고 굴린다
        lastTrained = t.count;
      };

      const paintToday = () => {
        const t = todayKST();
        const list = mine.filter(x => isActiveOn(x.part, x.ch, t));
        const box = $('.today-list');
        if (!list.length) {
          const upcoming = mine.filter(x => x.part.status === 'active' && x.part.startDate > t);
          box.innerHTML = `<div class="card today-card" style="width:100%;max-width:none"><p class="muted">${upcoming.length ? `내일부터 시작하는 챌린지가 ${upcoming.length}개 있어요.` : '오늘 진행 중인 챌린지가 없어요.'}</p>
            <button class="btn primary small" data-act="new" style="align-self:flex-start">챌린지 만들기</button></div>`;
          return;
        }
        list.sort((a, b) => doneOn(a, t) - doneOn(b, t));
        box.innerHTML = list.map(x => {
          const done = doneOn(x, t) && x.ch.mode === 'daily';
          return `<article class="card today-card press ${done ? 'is-done' : ''}" data-part="${x.part.id}" role="button" tabindex="0" aria-label="${esc(goalText(x.ch))} 자세히 보기">
            <p class="cat row between"><span>${catIcon(x.ch)} ${x.ch.mode === 'daily' ? '매일' : '누적'}${x.inviter ? ` · ${esc(x.inviter.nickname)}님이 건` : ''}</span><span class="faint">자세히 ›</span></p>
            <h3>${esc(goalText(x.ch))}</h3>
            ${progressHTML(x)}
            ${x.ch.mode === 'daily'
              ? `<button class="btn ${done ? 'done' : 'primary'} small" data-act="check" ${done ? 'disabled' : ''}>${done ? '✓ 오늘 완료' : '완료했어요'}</button>`
              : `<button class="btn primary small" data-act="add">+ 기록하기</button>`}</article>`;
        }).join('');
        stagger(box.children, { y: 0, step: 50 });
      };

      const paintCalendar = () => {
        const { from, to } = monthRange(month);
        const t = todayKST();
        $('.cal-title').textContent = `${Number(month.slice(0, 4))}년 ${Number(month.slice(5, 7))}월`;
        const perDay = new Map();
        const chById = new Map(data.challenges.map(c => [c.id, c]));
        const byPart = new Map();
        data.entries.forEach(e => { if (!byPart.has(e.participationId)) byPart.set(e.participationId, []); byPart.get(e.participationId).push(e); });
        for (const p of data.parts) {
          const ch = chById.get(p.challengeId);
          const es = byPart.get(p.id) || [];
          const dates = ch.mode === 'daily' ? completedDates(ch, es) : [...new Set(es.map(e => e.date))];
          for (const d of dates) { if (d < from || d > to) continue; if (!perDay.has(d)) perDay.set(d, new Set()); perDay.get(d).add(p.memberId); }
        }
        const cells = monthGrid(month);
        $('.cal-grid').innerHTML = ['일', '월', '화', '수', '목', '금', '토'].map(d => `<div class="cal-dow">${d}</div>`).join('') +
          cells.map((d, i) => {
            if (!d) return '<div></div>';
            const who = perDay.get(d);
            const n = who ? who.size : 0;
            const me = who?.has(state.me.id);
            return `<button class="cal-day ${d === t ? 'today' : ''} ${d > t ? 'future' : ''} ${i % 7 === 0 ? 'sun' : ''} ${me ? 'mine' : ''}" data-day="${d}" aria-label="${d} ${n}명 완료">
              <span class="n">${Number(d.slice(8))}</span>
              <span class="cal-dots">${'<i></i>'.repeat(Math.min(3, n))}${n > 3 ? `<b>+${n - 3}</b>` : ''}</span></button>`;
          }).join('');
      };

      const openDay = day => {
        const chById = new Map(data.challenges.map(c => [c.id, c]));
        const partById = new Map(data.parts.map(p => [p.id, p]));
        const memById = new Map(data.members.map(m => [m.id, m]));
        const groups = new Map();
        for (const e of data.entries.filter(x => x.date === day)) {
          const k = e.participationId;
          if (!groups.has(k)) groups.set(k, []);
          groups.get(k).push(e);
        }
        let filter = 'all';
        const body = document.createElement('div');
        const paint = () => {
          const rows = [...groups.entries()].map(([pid, es]) => {
            const p = partById.get(pid); const ch = chById.get(p.challengeId); const m = memById.get(p.memberId);
            return { p, ch, m, es, amount: es.reduce((s, e) => s + Number(e.amount), 0), time: es.map(e => e.createdAt).sort()[0], late: es.some(e => e.late) };
          }).filter(r => r.m && (filter === 'all' || (filter === 'cls' ? r.m.cls === state.me.cls : r.m.id === state.me.id)))
            .sort((a, b) => (a.time < b.time ? -1 : 1));
          body.querySelector('.day-list').innerHTML = rows.length ? rows.map(r => `
            <div class="day-entry">${avatar(r.m.nickname, 38)}
              <div class="grow"><div class="row"><b>${esc(r.m.nickname)}</b><span class="tag">${esc(r.m.cls)}</span>${r.late ? '<span class="late-tag">나중에 기록함</span>' : ''}</div>
              <p class="small">${catIcon(r.ch)} ${esc(goalText(r.ch))}</p>
              <p class="tiny muted">${r.ch.mode === 'daily' ? '하루 목표 완료' : `${fmtAmount(r.ch.unit, r.amount)} 기록`} · ${timeKST(r.time)}${r.es.find(e => e.memo) ? ` · “${esc(r.es.find(e => e.memo).memo)}”` : ''}</p></div></div>`).join('')
            : `<p class="muted" style="padding:24px 0;text-align:center">이 날 기록이 아직 없어요.</p>`;
          stagger(body.querySelectorAll('.day-entry'));
        };
        body.innerHTML = `<div class="seg" data-seg="f"><span class="seg-pill"></span><button class="on" data-v="all">전체</button><button data-v="cls">내 부</button><button data-v="me">나만</button></div><div class="day-list" style="margin-top:8px"></div>`;
        sheet({ title: labelOf(day) + (labelOf(day).includes('/') ? '' : ` · ${Number(day.slice(5, 7))}/${Number(day.slice(8))}`), content: body });
        segControl(body.querySelector('[data-seg=f]'), v => { filter = v; paint(); });
        paint();
      };

      // 순위는 서버가 센 결과만 받는다(회원 전체 기록을 내려받지 않게). 같은 기간·부는 새로고침 전까지 기억.
      let rankCache = new Map(), rankTok = 0;
      const paintRank = async () => {
        const t = todayKST();
        const r = rankRange === 'day' ? { from: t, to: t } : rankRange === 'week' ? weekRange(t) : monthRange(t);
        const key = `${r.from}|${r.to}|${rankCls || ''}`;
        const tok = ++rankTok;
        let rows = rankCache.get(key);
        if (!rows) {
          try { rows = await api.entries.leaderboard({ ...r, cls: rankCls || null }); } catch (er) { toast(navigator.onLine === false ? '인터넷 연결을 확인해 주세요' : er.message); return; }
          rankCache.set(key, rows);
        }
        if (tok !== rankTok) return;   // 그사이 다른 기간을 골랐으면 늦게 온 결과는 버린다
        const memById = new Map(data.members.map(m => [m.id, m]));
        rows = rows.filter(x => memById.has(x.memberId));
        const top = rows.slice(0, 3);
        const myRow = rows.find(x => x.memberId === state.me.id);
        const medal = ['🥇', '🥈', '🥉'];
        const order = [1, 0, 2].filter(i => top[i]);
        const area = $('.rank-area');
        area.innerHTML = rows.length ? `
          ${myRow ? `<div class="rank-row rank-me"><span class="rk">${myRow.rank}<small>위</small></span>${avatar(state.me.nickname, 30)}<span>나</span><span class="muted small">${rankRange === 'day' ? '오늘' : rankRange === 'week' ? '이번 주' : '이번 달'}</span><span class="pt"><span data-count="${myRow.points}" data-me>0</span>점</span></div>` : ''}
          <div class="rank-top">${order.map(i => `<div class="podium p${i + 1}"><div class="medal">${medal[i]}</div>${profileLink(memById.get(top[i].memberId), avatar(memById.get(top[i].memberId)?.nickname, i === 0 ? 52 : 42))}
            <p class="nm">${profileLink(memById.get(top[i].memberId), esc(memById.get(top[i].memberId)?.nickname))}</p><p class="pt"><span data-count="${top[i].points}">0</span>점</p></div>`).join('')}</div>
          <div class="card flat" style="padding:4px 12px">${rows.slice(3, 20).map(x => `<div class="rank-row${x.memberId === state.me.id ? ' is-me' : ''}"><span class="rk">${x.rank}</span>${profileLink(memById.get(x.memberId), avatar(memById.get(x.memberId)?.nickname, 30))}${profileLink(memById.get(x.memberId), `<span>${esc(memById.get(x.memberId)?.nickname)}</span>`)}<span class="tag">${esc(memById.get(x.memberId)?.cls)}</span><span class="pt">${x.points}점</span></div>`).join('') || '<p class="small muted" style="padding:10px 0">4위부터는 여기에 보여요</p>'}</div>`
          : emptyState('아직 순위가 없어요');
        area.querySelectorAll('[data-count]').forEach(s => {
          const k = s.hasAttribute('data-me') ? 'me' : s.closest('.podium')?.className;
          const to = Number(s.dataset.count);
          countUp(s, lastPoints.get(k) ?? 0, to, 700);
          lastPoints.set(k, to);
        });
        stagger(area.querySelectorAll('.podium, .rank-row'), { step: 30 });
      };

      async function refresh() {
        const t = todayKST();
        const lo = monthRange(month).from < monthRange(t).from ? monthRange(month).from : monthRange(t).from;
        const hi = monthRange(month).to > t ? monthRange(month).to : t;
        try {
          [data, mine] = await Promise.all([api.entries.range({ from: lo, to: hi, lookback: 0 }), api.challenges.myParticipations()]);
          rankCache = new Map();
        } catch (er) { toast(navigator.onLine === false ? '인터넷 연결을 확인해 주세요' : er.message); if (!data) return; }
        paintHeader(); paintBanners(); paintStreak(); paintTrained(); paintToday(); paintCalendar(); paintRank();
      }

      on(el, '[data-act]', 'click', async (e, b) => {
        const act = b.dataset.act;
        if (act === 'notifs') router.go('notifs');
        if (act === 'notices') router.go('notices');
        if (act === 'me') router.go('my-status');
        else if (act === 'record') openRecord();
        else if (act === 'trained') router.go('community');
        else if (act === 'new') router.go('challenge-new');
        else if (act === 'prev' || act === 'next') {
          const [y, m] = month.split('-').map(Number);
          const d = new Date(Date.UTC(y, m - 1 + (act === 'next' ? 1 : -1), 1));
          month = d.toISOString().slice(0, 10);
          const g = $('.cal-grid');
          g.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: `translateX(${act === 'next' ? -24 : 24}px)` }], { duration: 120 }).finished.then(async () => {
            await refresh();
            g.animate([{ opacity: 0, transform: `translateX(${act === 'next' ? 24 : -24}px)` }, { opacity: 1, transform: 'none' }], { duration: 220, easing: 'cubic-bezier(.22,1,.36,1)' });
          });
        } else if (act === 'check') {
          const card = b.closest('[data-part]');
          const x = mine.find(m => m.part.id === card.dataset.part);
          try {
            b.disabled = true;
            await api.entries.add({ partId: x.part.id, date: todayKST(), amount: dailyAmount(x.ch) });
            b.classList.replace('primary', 'done');
            b.textContent = '✓ 오늘 완료';
            stamp(card);
            setTimeout(refresh, 900);
          } catch (err) { b.disabled = false; toast(err.message); }
        } else if (act === 'add') {
          openRecord({ partId: b.closest('[data-part]').dataset.part });
        }
      });
      // 오늘의 챌린지 카드: 버튼 말고 카드 아무 곳이나 누르면 그 챌린지 자세히 보기로
      const openCard = card => router.go('challenge-detail', { partId: card.dataset.part });
      on(el, '.today-card[data-part]', 'click', (e, card) => { if (!e.target.closest('[data-act], a')) openCard(card); });
      on(el, '.today-card[data-part]', 'keydown', (e, card) => { if ((e.key === 'Enter' || e.key === ' ') && e.target === card) { e.preventDefault(); openCard(card); } });
      on(el, '[data-day]', 'click', (e, b) => openDay(b.dataset.day));
      on(el, '[data-cls]', 'click', (e, b) => {
        rankCls = b.dataset.cls;
        el.querySelectorAll('[data-cls]').forEach(c => c.classList.toggle('on', c === b));
        paintRank();
      });
      segControl($('[data-seg=range]'), v => { rankRange = v; paintRank(); });

      // 달력 좌우로 밀어 달 이동
      let sx = null;
      $('.cal-grid').addEventListener('touchstart', e => { sx = e.touches[0].clientX; }, { passive: true });
      $('.cal-grid').addEventListener('touchend', e => {
        if (sx == null) return;
        const dx = e.changedTouches[0].clientX - sx; sx = null;
        if (Math.abs(dx) > 50) el.querySelector(`[data-act=${dx < 0 ? 'next' : 'prev'}]`).click();
      });

      const onChange = () => refresh();
      bus.addEventListener('changed', onChange);
      refresh();
      return { refresh, cleanup: () => bus.removeEventListener('changed', onChange) };
    },
  });
}

// 서버 설정 업데이트 방법 (사범님용)
function openServerHelp(sv) {
  const body = document.createElement('div');
  body.innerHTML = `<p class="small muted">앱은 새 버전인데 서버 설정은 예전 그대로예요 (서버 ${sv || '예전'} · 앱 ${SCHEMA_VERSION}). 이대로면 수련생들의 운동 기록·커뮤니티·피드백 같은 새 기능이 오류가 나요.</p>
    <ol class="small" style="margin:14px 0 0;padding-left:20px;line-height:1.9">
      <li>컴퓨터에서 Supabase 프로젝트 → <b>SQL Editor</b> 열기</li>
      <li>앱 폴더의 <b>supabase/schema.sql</b> 파일 내용을 전부 복사해 붙여 넣기 (⌘A → ⌘V)</li>
      <li><b>Run</b> 누르기 → 끝나면 이 앱을 당겨서 새로고침</li>
    </ol>
    <p class="tiny faint" style="margin-top:12px">여러 번 실행해도 기존 회원·기록은 그대로 남아요. 이 안내는 사범님께만 보여요.</p>`;
  sheet({ title: '서버 설정 업데이트', content: body });
}
