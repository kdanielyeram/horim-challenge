// 안드로이드 뒤로 가기 받침 규칙 (DOM 없음).
// 크롬은 '사용자 동작 없이' 추가된 기록을 뒤로 가기 때 건너뛴다. 터치 화면에서 사용자 동작으로 치는 건
// 손을 뗄 때(pointerup/touchend)와 탭(click), 키 입력뿐이다. 손을 대는 순간(pointerdown)은 아니다.
export const GUARD_BUFFER = 8;
export const GUARD_EVENTS = ['pointerup', 'touchend', 'click', 'keydown'];
// active: navigator.userActivation.isActive (모르는 브라우저는 undefined)
export const needsTopUp = (depth, active) => depth < GUARD_BUFFER && active !== false;
// history 받침은 항상 쓴다. CloseWatcher(폰 뒤로 가기 전용 기능)는 있으면 덧붙인다:
// 크롬은 CloseWatcher 로 먼저 보내 주고, 삼성 인터넷 설치 앱은 CloseWatcher 를 무시하고 history 로 간다.
export const backMethods = win => ({ history: true, watcher: typeof win.CloseWatcher === 'function' });
// 종료 준비: 첫 기록(base)까지만 되감는다 → 다음 뒤로 가기에 폰이 앱을 닫는다. base 너머는 없는 칸이라 아무 일도 안 일어난다.
export const rewindSteps = depth => (depth > 0 ? -depth : 0);
// 새로고침해도 브라우저 기록은 남는다. 그 위에 새 받침을 또 쌓으면 새로고침할 때마다 뒤로 가기가 늘어난다.
// → 지금 칸이 우리 칸이면(새로고침) 원래 받침 위에서 이어 가고, 처음 켤 때만 첫 칸을 받침 바닥으로 삼는다.
export const isFreshStart = state => !state?.horim;
export const startDepth = state => (state?.horim === 'guard' && Number.isInteger(state.i) && state.i > 0 ? state.i : 0);
