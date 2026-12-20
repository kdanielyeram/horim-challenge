// 안드로이드 뒤로 가기 받침 규칙 (DOM 없음).
// 크롬은 '사용자 동작 없이' 추가된 기록을 뒤로 가기 때 건너뛴다. 터치 화면에서 사용자 동작으로 치는 건
// 손을 뗄 때(pointerup/touchend)와 탭(click), 키 입력뿐이다. 손을 대는 순간(pointerdown)은 아니다.
export const GUARD_BUFFER = 8;
export const GUARD_EVENTS = ['pointerup', 'touchend', 'click', 'keydown'];
// active: navigator.userActivation.isActive (모르는 브라우저는 undefined)
export const needsTopUp = (depth, active) => depth < GUARD_BUFFER && active !== false;
// 폰 뒤로 가기 전용 기능(CloseWatcher)이 있으면 그걸 쓴다: 기록을 쌓지 않아 크롬·삼성 인터넷이 건너뛸 일이 없다.
export const backMode = win => (typeof win.CloseWatcher === 'function' ? 'watcher' : 'history');
