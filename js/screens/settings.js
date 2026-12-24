// 설정 · 내 정보 · PIN 바꾸기 · 개인정보 안내 · 탈퇴 · 사범 관리
import { api } from '../data/api.js';
import { router, backLog, backInfo } from '../ui/router.js';
import { APP_VERSION } from '../version.js';
import { syncBarColor } from '../ui/theme.js';
import { sheet, toast, confirm, stagger } from '../ui/motion.js';
import { esc, on, avatar, header, emptyState, beltOptions, profileLink } from '../ui/dom.js';
import { GRADES, divisionOf, beltsFor } from '../core/catalog.js';
import { relTime } from '../core/dates.js';
import { state, refreshMe, isCoach } from '../state.js';
import { changed, segControl } from './shared.js';
import { enterApp } from './onboarding.js';
import { joinLink } from '../core/dojang.js';
import { cropImage } from '../ui/cropper.js';
import { prepare, readable } from '../ui/image.js';
import { openRunGoals } from './running.js';
import { openFeedback, openFeedbackInbox, INSTAGRAM } from './feedback.js';

// 앱 점검: 뒤로 가기 문제를 원격으로 찾기 위한 화면(캡처해서 보내 주면 된다)
function checkSheet() {
  const i = backInfo();
  const ua = navigator.userAgent;
  const browser = (ua.match(/SamsungBrowser\/[\d.]+/) || ua.match(/Chrome\/[\d.]+/) || ['?'])[0];
  const hhmmss = t => new Date(t).toLocaleTimeString('ko-KR', { hour12: false });
  const log = backLog.list().reverse();
  const d = document.createElement('div');
  d.innerHTML = `<div class="check-grid small">
      <span>앱 버전</span><b>${APP_VERSION}</b>
      <span>브라우저</span><b>${esc(browser)}</b>
      <span>실행 모양</span><b>${esc(i.displayMode)}</b>
      <span>뒤로 가기 방식</span><b>${i.mode}${i.armed ? ' (켜짐)' : ''}</b>
      <span>CloseWatcher</span><b>${i.closeWatcher}</b>
      <span>받침 / 기록 수</span><b>${i.depth} / ${i.historyLength}</b></div>
    <p class="tiny muted" style="margin:14px 0 6px">최근 기록 (위가 최신)</p>
    <div class="check-log">${log.length ? log.map(e => `<p><span>${hhmmss(e.t)}</span>${esc(e.ev)}</p>`).join('') : '<p>아직 기록이 없어요</p>'}</div>`;
  sheet({ title: '앱 점검', content: d });
}

function privacySheet() {
  const d = document.createElement('div');
  d.innerHTML = `<div class="stack small" style="gap:10px">
    <p><b>받는 정보</b> · 닉네임, PIN(암호화), 학년, 반, 급·단, 내가 올린 기록·글·사진</p>
    <p><b>받지 않는 정보</b> · 실명, 전화번호, 생년월일, 위치</p>
    <p><b>쓰는 곳</b> · 호림태권도 수련생 확인, 챌린지 기록·달력·순위·커뮤니티 표시</p>
    <p><b>보는 사람</b> · 사범님이 승인한 호림태권도 회원만</p>
    <p><b>사진</b> · 올릴 때 위치 정보를 지우고 크기를 줄여 저장해요</p>
    <p><b>참여 나이</b> · 현재는 중학교 3학년(만 14세 이상)부터</p>
    <p><b>지우기</b> · 설정 › 탈퇴하면 기록·글·사진이 바로 모두 지워져요</p></div>`;
  sheet({ title: '개인정보 안내', content: d });
}

export function registerSettings() {
  router.register('settings', {
    render(el) {
      const paint = () => {
        const me = state.me;
        const theme = localStorage.getItem('horim:theme') || 'system';
        el.innerHTML = `${header({ title: '설정' })}
          <section class="card row press" style="gap:14px" data-go="my-status">${avatar(me.nickname, 56)}<div class="grow"><h2>${esc(me.nickname)}</h2>
            <p class="small muted">${esc(me.grade)} · ${esc(me.cls)}${me.rank ? ` · ${esc(me.rank)}` : ''}${me.role === 'coach' ? ' · <b style="color:var(--accent)">사범</b>' : ''}</p></div></section>
          ${isCoach() ? '<div class="section-title"><h2>사범 관리</h2></div><div class="card flat" style="padding:0 14px"><button class="menu-item" data-go="admin">🛡 회원 · 공지 · 오늘 현황</button><button class="menu-item" data-act="inbox">📥 받은 피드백</button></div>' : ''}
          <div class="section-title"><h2>내 계정</h2></div>
          <div class="card flat" style="padding:0 14px">
            <button class="menu-item" data-act="my-profile">🏃 내 프로필 · 러닝 거리</button>
            <button class="menu-item" data-go="settings-profile">내 정보 고치기</button>
            <button class="menu-item" data-go="settings-pin">PIN 바꾸기</button>
            <button class="menu-item" data-act="run-goal">🎯 러닝 목표</button>
            <button class="menu-item" data-go="notif-settings">🔔 알림 설정</button></div>
          <div class="section-title"><h2>화면</h2></div>
          <div class="seg" data-seg="theme"><span class="seg-pill"></span><button data-v="system" class="${theme === 'system' ? 'on' : ''}">기기 설정</button><button data-v="light" class="${theme === 'light' ? 'on' : ''}">밝게</button><button data-v="dark" class="${theme === 'dark' ? 'on' : ''}">어둡게</button></div>
          <div class="section-title"><h2>정보</h2></div>
          <div class="card flat" style="padding:0 14px">
            <button class="menu-item" data-go="notices">📢 공지사항</button>
            <button class="menu-item" data-act="feedback">💌 피드백 보내기</button>
            <a class="menu-item" href="${INSTAGRAM}" target="_blank" rel="noopener">📷 호림태권도 인스타그램</a>
            <button class="menu-item" data-act="privacy">개인정보 안내</button>
            <button class="menu-item" data-act="check">🔧 앱 점검 (뒤로 가기)</button>
            <button class="menu-item" data-act="install">홈 화면에 앱으로 추가하는 법</button>
            <button class="menu-item plain" data-act="logout">로그아웃</button>
            <button class="menu-item plain danger" data-act="withdraw">탈퇴하기</button></div>
          <p class="tiny faint" style="text-align:center;margin-top:18px">HORIM Challenge ${APP_VERSION} · 테스트판${api.mode === 'demo' ? ' · 데모 모드' : ''}</p>`;
        segControl(el.querySelector('[data-seg=theme]'), v => {
          localStorage.setItem('horim:theme', v);
          if (v === 'system') delete document.documentElement.dataset.theme; else document.documentElement.dataset.theme = v;
          syncBarColor();
        });
      };
      on(el, '[data-go]', 'click', (e, b) => router.go(b.dataset.go));
      on(el, '[data-act]', 'click', async (e, b) => {
        const a = b.dataset.act;
        if (a === 'privacy') privacySheet();
        if (a === 'my-profile') router.go('profile', { id: state.me.id });
        if (a === 'run-goal') { try { openRunGoals((await api.profiles.run(state.me.id)).goals || {}); } catch (er) { toast(er.message); } }
        if (a === 'feedback') openFeedback();
        if (a === 'inbox') openFeedbackInbox();
        if (a === 'check') checkSheet();
        if (a === 'install') {
          const d = document.createElement('div');
          d.innerHTML = `<div class="stack small" style="gap:12px"><div><b>아이폰</b><p class="muted">사파리로 열기 → 아래 공유 버튼 → '홈 화면에 추가'</p></div>
            <div><b>갤럭시 · 안드로이드</b><p class="muted">크롬으로 열기 → 오른쪽 위 ⋮ → '홈 화면에 추가' 또는 '앱 설치'</p></div>
            <p class="muted">카카오톡 안에서 바로 열면 설치가 안 돼요. 링크를 길게 눌러 사파리·크롬으로 열어 주세요.</p></div>`;
          sheet({ title: '앱으로 추가하기', content: d });
        }
        if (a === 'logout' && await confirm({ title: '로그아웃할까요?', ok: '로그아웃' })) { await api.auth.logout(); await enterApp(); }
        if (a === 'withdraw') {
          if (!(await confirm({ title: '정말 탈퇴할까요?', body: '내 기록, 글, 사진, 댓글이 모두 바로 지워지고 되돌릴 수 없어요.', ok: '다음', danger: true }))) return;
          if (!(await confirm({ title: '마지막 확인', body: `${esc(state.me.nickname)} 계정을 지울게요.`, ok: '탈퇴하기', danger: true }))) return;
          try { await api.auth.withdraw(); toast('탈퇴했어요. 그동안 고마웠어요'); await enterApp(); } catch (er) { toast(er.message); }
        }
      });
      paint();
      return { refresh: paint };
    },
  });

  router.register('settings-profile', {
    tabbar: false,
    render(el) {
      const me = state.me;
      const grades = me.role === 'coach' ? GRADES : GRADES.filter(g => g !== '사범');
      el.innerHTML = `${header({ title: '내 정보 고치기', back: true })}
        <div class="avatar-edit"><button type="button" class="cam press" data-act="photo" aria-label="프로필 사진 바꾸기">${avatar(me.nickname, 96, me.avatarUrl)}</button>
          <button type="button" class="link small" data-act="photo">프로필 사진 바꾸기</button>
          <input type="file" accept="image/*" capture="user" hidden data-pick="camera"><input type="file" accept="image/*" hidden data-pick="album"></div>
        <form onsubmit="return false">
          <label class="field"><span>닉네임</span><input class="input" name="nickname" maxlength="10" value="${esc(me.nickname)}"></label>
          <div class="field"><span>학년</span><div class="chips">${grades.map(g => `<button type="button" class="chip ${g === me.grade ? 'on' : ''}" data-grade="${g}">${g}</button>`).join('')}</div></div>
          <p class="tiny faint div-hint" style="margin:-6px 2px 12px">${divisionOf(me.grade)} 순위에 들어가요.</p>
          <label class="field"><span>띠 (필수)</span><select class="input" name="rank">${beltOptions(beltsFor(me.grade), me.rank || '')}</select></label>
          <p class="err-text"></p>
          <button class="btn primary block" data-act="save">저장</button></form>`;
      let grade = me.grade;
      // 프로필 사진: 사진 찍기 / 앨범에서 고르기 → 동그랗게 맞추기 → 바로 저장
      const paintFace = () => { el.querySelector('.avatar-edit .cam').innerHTML = avatar(state.me.nickname, 96, state.me.avatarUrl); };
      const savePhoto = async blob => {
        try {
          toast(blob ? '사진을 올리는 중…' : '사진을 빼는 중…', 1200);
          state.me = await api.auth.setAvatar(blob);
          await refreshMe().catch(() => {});
          paintFace();
          toast(blob ? '프로필 사진을 바꿨어요' : '기본 프로필로 되돌렸어요');
          changed();
        } catch (er) { toast(er.message || '사진을 저장하지 못했어요'); }
      };
      el.querySelectorAll('[data-pick]').forEach(inp => inp.addEventListener('change', async () => {
        let f = inp.files?.[0];
        inp.value = '';
        if (!f) return;
        try { f = await readable(f, () => toast('고효율 사진을 바꾸는 중이에요…', 2500)); } catch (er) { return toast(er.message); }
        const crop = await cropImage(f, { round: true });
        if (!crop) return;
        let blob;
        try { blob = await prepare(f, crop.rect, 400); } catch { return toast('이 사진은 쓸 수 없어요'); }
        savePhoto(blob);
      }));
      on(el, '[data-act=photo]', 'click', () => {
        const body = document.createElement('div');
        body.innerHTML = `<div class="menu-list"><button class="menu-item" data-p="camera">📷  사진 찍기</button><button class="menu-item" data-p="album">🖼️  앨범에서 고르기</button>
          ${state.me.avatarUrl ? '<button class="menu-item" data-p="remove" style="color:var(--crimson)">기본 프로필로 되돌리기</button>' : ''}</div>
          <p class="tiny faint" style="margin-top:10px">사진은 우리 도장 회원에게만 보여요.</p>`;
        const s = sheet({ title: '프로필 사진', content: body });
        body.addEventListener('click', e => {
          const b = e.target.closest('[data-p]');
          if (!b) return;
          s.close();
          if (b.dataset.p === 'remove') savePhoto(null);
          else el.querySelector(`[data-pick=${b.dataset.p}]`).click();
        });
      });
      const beltSel = el.querySelector('[name=rank]');
      el.querySelector('[data-act=back]').onclick = () => router.back();
      const dirty = () => router.markDirty(true, { saved: false });
      el.querySelector('form').addEventListener('input', dirty);
      on(el, '[data-grade]', 'click', (e, b) => {
        grade = b.dataset.grade; el.querySelectorAll('[data-grade]').forEach(c => c.classList.toggle('on', c === b));
        el.querySelector('.div-hint').textContent = `${divisionOf(grade)} 순위에 들어가요.`;
        beltSel.innerHTML = beltOptions(beltsFor(grade), beltsFor(grade).includes(beltSel.value) ? beltSel.value : '');
        dirty();
      });
      el.querySelector('[data-act=save]').onclick = async () => {
        try {
          if (!beltSel.value) throw new Error('띠를 골라 주세요');
          await api.auth.updateProfile({ nickname: el.querySelector('[name=nickname]').value, grade, rank: beltSel.value });
          await refreshMe();
          router.markDirty(false);
          toast('저장했어요');
          changed();
          router.back();
        } catch (er) { el.querySelector('.err-text').textContent = er.message; }
      };
    },
  });

  router.register('settings-pin', {
    tabbar: false,
    render(el) {
      el.innerHTML = `${header({ title: 'PIN 바꾸기', back: true })}
        <label class="field"><span>지금 PIN</span><input class="input" name="old" type="password" inputmode="numeric" maxlength="4" autocomplete="current-password"></label>
        <label class="field"><span>새 PIN (숫자 4자리)</span><input class="input" name="new1" type="password" inputmode="numeric" maxlength="4" autocomplete="new-password"></label>
        <label class="field"><span>새 PIN 한 번 더</span><input class="input" name="new2" type="password" inputmode="numeric" maxlength="4" autocomplete="new-password"></label>
        <p class="err-text"></p><button class="btn primary block" data-act="save">바꾸기</button>`;
      const v = n => el.querySelector(`[name=${n}]`).value;
      el.querySelector('[data-act=back]').onclick = () => router.back();
      el.addEventListener('input', () => router.markDirty(true, { saved: false }));   // PIN 은 임시 저장하지 않는다
      el.querySelector('[data-act=save]').onclick = async () => {
        const err = el.querySelector('.err-text');
        if (v('new1') !== v('new2')) return (err.textContent = '새 PIN이 서로 달라요');
        try { await api.auth.changePin(v('old'), v('new1')); router.markDirty(false); toast('PIN을 바꿨어요'); router.back(); } catch (er) { err.textContent = er.message; }
      };
    },
  });

  router.register('admin', {
    tabbar: false,
    render(el) {
      let onlyMissing = false;   // 오늘 미인증만 보기(진행 중인 챌린지가 있는데 오늘 기록이 없는 사람)
      const missing = s => !s.done && s.active > 0;
      const statusHtml = status => {
        const list = onlyMissing ? status.filter(missing) : status;
        return list.length ? list.map(s => `<div class="status-cell ${s.done ? 'ok' : ''}">${esc(s.member.nickname)}<br><span class="tiny">${s.done ? '했어요 ✓' : s.active ? '아직' : '챌린지 없음'}</span></div>`).join('')
          : `<p class="small muted" style="grid-column:1/-1;padding:8px 2px">${onlyMissing ? '오늘 아직 안 한 사람이 없어요 🎉' : '승인된 회원이 없어요.'}</p>`;
      };
      const link = () => joinLink(location.origin + location.pathname, state.me?.dojang);
      let lastStatus = [];
      const paint = async () => {
        const [pending, all, status, code, notices, reports] = await Promise.all([
          api.members.list({ status: 'pending' }), api.members.list({ status: 'approved' }), api.admin.todayStatus(),
          api.admin.getJoinCode(), api.notices.list(), api.admin.reports(),
        ]);
        const done = status.filter(s => s.done).length;
        lastStatus = status;
        const miss = status.filter(missing).length;
        el.innerHTML = `${header({ title: '사범 관리', back: true })}
          <div class="section-title" style="margin-top:4px"><h2>가입 승인 대기 ${pending.length ? `<span class="tag red">${pending.length}</span>` : ''}</h2></div>
          <div class="card flat" style="padding:4px 14px">${pending.length ? pending.map(m => `<div class="list-item">${avatar(m.nickname, 36)}<div class="grow"><b>${esc(m.nickname)}</b>
            <p class="tiny muted">${esc(m.grade)} · ${esc(m.cls)}${m.rank ? ` · ${esc(m.rank)}` : ''} · ${relTime(m.createdAt)} 신청</p></div>
            <button class="btn ghost small" data-no="${m.id}">거절</button><button class="btn primary small" data-ok="${m.id}">승인</button></div>`).join('') : '<p class="small muted" style="padding:12px 0">대기 중인 신청이 없어요.</p>'}</div>
          <div class="section-title"><h2>오늘 현황</h2><span class="small muted">${done} / ${status.length}명 기록</span></div>
          <div class="chips" style="margin:0 0 10px"><button class="chip ${onlyMissing ? '' : 'on'}" data-miss="">전체</button><button class="chip ${onlyMissing ? 'on' : ''}" data-miss="1">오늘 미인증만 보기 · ${miss}명</button></div>
          <div class="status-grid">${statusHtml(status)}</div>
          <div class="section-title"><h2>챌린지 · 공지</h2></div>
          <div class="card flat" style="padding:0 14px">
            <button class="menu-item" data-act="class">🥋 부 전체에 챌린지 걸기</button>
            <button class="menu-item" data-act="notice">📢 공지 올리기</button></div>
          ${notices.length ? `<div class="card flat" style="padding:4px 14px;margin-top:8px">${notices.map(n => `<div class="list-item"><span class="grow small">${esc(n.text)}</span><button class="btn ghost small" data-rmn="${n.id}">내리기</button></div>`).join('')}</div>` : ''}
          ${reports.length ? `<div class="section-title"><h2>신고된 글 <span class="tag red">${reports.length}</span></h2></div><div class="card flat" style="padding:4px 14px">${reports.map(r => `<div class="list-item"><span class="grow small">${esc(r.post.text || '(사진 글)')}</span><button class="btn ghost small" data-view="${r.post.id}">보기</button><button class="btn danger small" data-hide="${r.post.id}">숨기기</button></div>`).join('')}</div>` : ''}
          <div class="section-title"><h2>회원 (${all.length}명)</h2></div>
          <div class="card flat" style="padding:4px 14px">${all.map(m => `<div class="list-item">${profileLink(m, avatar(m.nickname, 32))}<div class="grow">${profileLink(m, `<b>${esc(m.nickname)}</b>`)} ${m.role === 'coach' ? '<span class="tag navy">사범</span>' : ''}<p class="tiny muted">${esc(m.grade)} · ${esc(m.cls)}</p></div>
            ${m.id !== state.me.id ? `<button class="btn ghost small" data-role="${m.id}" data-coach="${m.role === 'coach' ? 1 : ''}" data-name="${esc(m.nickname)}">${m.role === 'coach' ? '사범 해제' : '사범 지정'}</button><button class="btn ghost small" data-pin="${m.id}" data-name="${esc(m.nickname)}">PIN 초기화</button><button class="icon-btn" data-out="${m.id}" data-name="${esc(m.nickname)}" aria-label="내보내기" style="font-size:15px">✕</button>` : ''}</div>`).join('')}</div>
          <div class="section-title"><h2>가입 코드</h2></div>
          <div class="card flat row"><b class="grow" style="font-size:20px;letter-spacing:.1em">${esc(code)}</b><button class="btn ghost small" data-act="code">바꾸기</button></div>
          <div class="card flat row" style="margin-top:8px"><div class="grow" style="min-width:0"><b>가입 링크</b><p class="tiny muted" style="overflow-wrap:anywhere">${esc(link())}</p></div><button class="btn ghost small" data-act="link">복사</button></div>
          <p class="tiny faint" style="margin:8px 2px">코드를 바꿔도 이미 가입한 회원은 그대로예요.</p>`;
        el.querySelector('[data-act=back]').onclick = () => router.back();
        stagger(el.querySelectorAll('.card, .status-grid'), { step: 30 });
      };
      const ask = (title, ph, { type = 'text', max = 300, area = false } = {}) => new Promise(res => {
        const d = document.createElement('div');
        d.innerHTML = `${area ? `<textarea class="input" maxlength="${max}" placeholder="${ph}"></textarea>` : `<input class="input" type="${type}" maxlength="${max}" placeholder="${ph}" ${type === 'tel' ? 'inputmode="numeric"' : ''}>`}<div style="height:12px"></div><button class="btn primary block">확인</button>`;
        let val = null;
        const s = sheet({ title, content: d, onClose: () => res(val) });
        d.querySelector('button').onclick = () => { val = d.querySelector('.input').value.trim(); s.close(); };
        setTimeout(() => d.querySelector('.input').focus(), 300);
      });
      // 사범 동작은 모두 실패하면 이유를 알려 준다(조용히 멈추지 않게).
      const safe = fn => async (e, b) => { try { await fn(e, b); } catch (er) { toast(er.message); } };
      const name = b => esc(b.dataset.name);
      on(el, '[data-ok]', 'click', safe(async (e, b) => { await api.admin.approve(b.dataset.ok, true); toast('승인했어요'); changed(); await paint(); }));
      on(el, '[data-no]', 'click', safe(async (e, b) => { if (await confirm({ title: '가입 신청을 거절할까요?', body: '신청 정보가 지워져요.', ok: '거절', danger: true })) { await api.admin.approve(b.dataset.no, false); await paint(); } }));
      on(el, '[data-pin]', 'click', safe(async (e, b) => {
        if (!(await confirm({ title: `${name(b)}님 PIN 초기화`, body: '새 PIN 4자리를 만들어요. 이 회원의 다른 폰은 모두 로그아웃돼요.', ok: '초기화' }))) return;
        const pin = String(Math.floor(1000 + Math.random() * 9000));
        await api.admin.resetPin(b.dataset.pin, pin);
        // 서버에 저장된 다음에만 보여 준다
        const d = document.createElement('div');
        d.innerHTML = `<p class="muted small">${name(b)}님에게 알려 주고, 설정에서 바꾸도록 안내해 주세요.</p><p style="font-size:40px;font-weight:900;letter-spacing:.2em;text-align:center;margin:18px 0">${pin}</p>`;
        sheet({ title: '새 PIN', content: d });
      }));
      on(el, '[data-role]', 'click', safe(async (e, b) => {
        const make = !b.dataset.coach;
        if (!(await confirm({ title: make ? `${name(b)}님을 사범으로 지정할까요?` : `${name(b)}님의 사범 권한을 뺄까요?`,
          body: make ? '회원 승인·내보내기·공지·가입 코드 변경을 모두 할 수 있게 돼요.' : '일반 회원으로 바뀌어요.', ok: make ? '지정' : '해제', danger: make }))) return;
        await api.admin.setRole(b.dataset.role, make); toast(make ? '사범으로 지정했어요' : '사범 권한을 뺐어요'); await paint();
      }));
      on(el, '[data-out]', 'click', safe(async (e, b) => {
        if (!(await confirm({ title: `${name(b)}님을 내보낼까요?`, body: '이 회원의 기록·글·사진이 모두 지워져요.', ok: '내보내기', danger: true }))) return;
        await api.admin.removeMember(b.dataset.out); changed(); await paint();
      }));
      on(el, '[data-rmn]', 'click', safe(async (e, b) => { await api.notices.remove(b.dataset.rmn); changed(); await paint(); }));
      on(el, '[data-hide]', 'click', safe(async (e, b) => { await api.admin.hidePost(b.dataset.hide); toast('숨겼어요'); changed(); await paint(); }));
      on(el, '[data-view]', 'click', (e, b) => router.go('post', { id: b.dataset.view }));
      on(el, '[data-miss]', 'click', (e, b) => {   // 다시 불러오지 않고 그 자리에서 거른다
        onlyMissing = !!b.dataset.miss;
        el.querySelectorAll('[data-miss]').forEach(c => c.classList.toggle('on', c === b));
        el.querySelector('.status-grid').innerHTML = statusHtml(lastStatus);
      });
      on(el, '[data-act]', 'click', async (e, b) => {
        const a = b.dataset.act;
        if (a === 'class') router.go('challenge-new', { classMode: true });
        if (a === 'notice') router.go('notice-new');
        if (a === 'link') { try { await navigator.clipboard.writeText(link()); toast('가입 링크를 복사했어요'); } catch { toast('복사하지 못했어요. 링크를 길게 눌러 복사해 주세요'); } }
        if (a === 'code') { const c = await ask('새 가입 코드', '4~12자', { max: 12 }); if (c) { try { await api.admin.setJoinCode(c); toast('가입 코드를 바꿨어요'); paint(); } catch (er) { toast(er.message); } } }
      });
      paint();
      return { refresh: paint };
    },
  });
}
