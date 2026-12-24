// 화면 둘러보기: 데모 앱에서 탭과 하위 화면·팝업을 하나씩 열어 audit.js 로 검사하고,
// 뒤로 가기·새로고침 규칙도 확인한다. 브라우저 안에서 돈다. 반환: 문제 문장 목록(비면 통과).
window.__tour = async function tour({ coach = true } = {}) {
  const w = ms => new Promise(r => setTimeout(r, ms));
  const issues = [];
  const errs = window.__errs || (window.__errs = []);
  if (!window.__errHooked) {
    window.__errHooked = true;
    addEventListener('error', e => errs.push(`JS 오류: ${e.message}`));
    addEventListener('unhandledrejection', e => errs.push(`처리 안 된 오류: ${e.reason?.message || e.reason}`));
  }
  const top = () => [...document.querySelectorAll('#screen-root .screen')].filter(s => s.style.visibility !== 'hidden').at(-1);
  const sheetOpen = () => !!document.querySelector('#sheet-root .overlay');
  // 화면이 미끄러지는 중에 재면 잘린 것처럼 보이니, 움직임이 끝날 때까지 기다린다
  const settle = async () => { for (let i = 0; i < 20 && document.getAnimations().some(a => a.playState === 'running' && a.effect?.getTiming().iterations !== Infinity); i++) await w(100); };
  const check = async label => {
    await settle();
    issues.push(...window.__audit(label));
    const sc = sheetOpen() ? document.querySelector('#sheet-root .sheet-body') : top();
    if (sc && sc.scrollHeight > sc.clientHeight + 10) { sc.scrollTop = sc.scrollHeight; await w(250); issues.push(...window.__audit(`${label} (맨 아래)`)); sc.scrollTop = 0; }
  };
  // 진짜 손가락처럼: 자동 검사(check.mjs)에선 크롬에 실제 탭·뒤로 가기(Esc)를 보낸다. 없으면 흉내만 낸다.
  let n = 0;
  window.__cdpDone = window.__cdpDone || {};
  const viaCdp = msg => new Promise(res => { const id = ++n; window.__cdpDone[id] = res; window.__cdp(JSON.stringify({ id, ...msg })); });
  const tap = async el => {
    el.scrollIntoView({ block: 'center' }); await w(120);
    const r = el.getBoundingClientRect();
    if (window.__cdp) await viaCdp({ type: 'tap', x: r.left + r.width / 2, y: r.top + r.height / 2 }); else el.click();
  };
  const pressBack = async () => { if (window.__cdp) await viaCdp({ type: 'back' }); else history.back(); };
  const tab = async t => { await tap(document.querySelector(`#tabbar [data-tab=${t}]`)); await w(650); };
  const label = b => `${b.getAttribute('aria-label') || ''} ${b.textContent}`.replace(/\s+/g, ' ');
  const find = txt => [...document.querySelectorAll('#sheet-root button, #screen-root .screen:not([style*="hidden"]) :is(button, a, [role=button], article)')]
    .find(b => b.getClientRects().length && getComputedStyle(b).visibility !== 'hidden' && label(b).includes(txt));   // 화면에 붙은 버튼(position:fixed)도 찾게
  const back = async () => { await pressBack(); await w(700); };
  const visit = async (t, path) => {
    await tab(t);
    for (const p of path) {
      const b = find(p);
      if (!b) { issues.push(`[${t} > ${path.join(' > ')}] '${p}' 을(를) 못 찾음`); return; }
      await tap(b); await w(800);
    }
    await check([t, ...path].join(' > '));
    for (let i = 0; i < path.length; i++) await back();
    if (sheetOpen()) { issues.push(`[${t} > ${path.join(' > ')}] 뒤로 가기로 팝업이 안 닫힘`); document.querySelector('#sheet-root .sheet-x')?.click(); await w(400); }
  };

  for (const t of ['home', 'challenge', 'community', 'record', 'settings']) await visit(t, []);
  await visit('home', ['공지사항']);
  await visit('home', ['알림']);
  await visit('home', ['내 현황']);
  await visit('home', ['+ 기록하기']);
  await visit('home', ['오늘 훈련한 수련생']);
  await visit('home', ['서연 프로필']);
  await visit('home', ['서연 프로필', '한 줄 남기기']);
  await visit('home', ['내 현황', '받은 응원']);
  await visit('challenge', ['만들기']);
  await visit('challenge', ['받은 챌린지']);
  await visit('challenge', ['끝난 것']);
  await visit('challenge', ['푸시업 20회']);
  await visit('community', ['＋ 기록']);
  await visit('settings', ['내 정보 고치기']);
  await visit('settings', ['내 정보 고치기', '프로필 사진 바꾸기']);
  await visit('settings', ['PIN 바꾸기']);
  await visit('settings', ['알림 설정']);
  await visit('settings', ['러닝 목표']);
  await visit('settings', ['내 프로필']);
  await visit('settings', ['내 프로필', '월간']);
  await visit('settings', ['내 프로필', '러닝 목표 정하기']);
  await visit('home', ['알림', '설정']);
  if (coach) await visit('settings', ['회원 · 공지']);
  await visit('settings', ['피드백 보내기']);
  if (coach) await visit('settings', ['받은 피드백']);
  await visit('settings', ['개인정보']);
  await visit('settings', ['홈 화면에 앱으로']);

  // 기록 고치기: 내 기록을 하나 남기고 커뮤니티 ⋯ → 기록 수정하기, 기록 탭 오늘 → 수정
  {
    const { api } = await import('/js/data/api.js');
    const { changed } = await import('/js/screens/shared.js');
    await api.workouts.log({ kind: 'kick', amount: 10, parts: [{ name: '돌려차기', unit: 'reps', amount: 10 }] });
    changed(); await w(600);
    await visit('community', ['더보기', '기록 수정하기']);
    if (sheetOpen()) { document.querySelector('#sheet-root .sheet-x')?.click(); await w(400); }
    await tab('record');
    const today = document.querySelector('#screen-root .cal-day.today');
    if (!today) issues.push('[기록 > 오늘] 오늘 칸을 못 찾음');
    else {
      await tap(today); await w(1200);
      await check('기록 > 오늘');
      const fix = find('수정');
      if (!fix) issues.push('[기록 > 오늘] 수정 버튼을 못 찾음');
      else { await tap(fix); await w(900); await check('기록 > 오늘 > 수정'); }
      await back();
      if (sheetOpen()) { issues.push('[기록 > 오늘 > 수정] 뒤로 가기로 팝업이 안 닫힘'); document.querySelector('#sheet-root .sheet-x')?.click(); await w(400); }
    }
  }

  // 사범 관리: 오늘 미인증만 보기
  if (coach) await visit('settings', ['회원 · 공지', '오늘 미인증만 보기']);
  // 기록하기: ⚡ 최근 기록 그대로 불러오기 → 값이 채워진 채로 + 챌린지 반영 미리보기
  {
    const { draft } = await import('/js/ui/draft.js');
    draft.clear('record');   // 쓰던 기록이 있으면 그걸 먼저 보여 주므로, 빈 상태에서 시작
    localStorage.setItem('horim:last-record', JSON.stringify({ kind: 'fitness', picked: ['푸시업'], pv: { 푸시업: { unit: 'reps', sm: 'sets', reps: '20', sets: '3' } }, level: 6 }));
    await tab('home');
    const rec = find('+ 기록하기');
    if (rec) {
      await tap(rec); await w(900);
      const last = find('최근 기록 그대로 불러오기');
      if (!last) issues.push('[기록하기] 최근 기록 불러오기 버튼이 없음');
      else {
        await tap(last); await w(700);
        if (!document.querySelector('#sheet-root [data-row="푸시업"] [data-pf=reps]')?.value) issues.push('[기록하기 > 최근 기록] 값이 안 채워짐');
        await check('기록하기 > 최근 기록 불러오기');
      }
      await back();
      if (sheetOpen()) { document.querySelector('#sheet-root .sheet-x')?.click(); await w(400); }
    }
    localStorage.removeItem('horim:last-record');
    draft.clear('record');
  }

  // 뒤로 가기: 다른 탭 → 홈 → 종료 안내
  await tab('record');
  await back();
  if (document.querySelector('#tabbar .on')?.dataset.tab !== 'home') issues.push('[뒤로 가기] 다른 탭에서 뒤로 가기가 홈으로 안 감');
  await back();
  if (!/한 번 더 누르면/.test(document.getElementById('toast-root')?.textContent || '')) issues.push('[뒤로 가기] 홈에서 종료 안내가 안 뜸');
  await w(2600);   // 종료 대기 시간이 지나게
  return [...issues, ...errs];
};
