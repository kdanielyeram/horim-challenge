// 가입 흐름 검사: 처음 화면 → 가입 코드(데모 0000) → 동의 → 프로필 → PIN 두 번 → 환영 → 홈.
// 첫 가입자는 사범이 된다. 끝나면 예시 데이터(회원·챌린지·글)를 넣는다. 반환: 문제 문장 목록.
window.__signup = async function signup() {
  const w = ms => new Promise(r => setTimeout(r, ms));
  const issues = [];
  const top = () => [...document.querySelectorAll('#screen-root .screen')].at(-1);
  const until = async (test, what, ms = 4000) => { for (let t = 0; t < ms; t += 100) { if (test()) return true; await w(100); } issues.push(`[가입] ${what} 이(가) 안 나옴`); return false; };
  const q = sel => top()?.querySelector(sel);
  const audit = label => issues.push(...window.__audit(label));

  await w(500);
  if (!document.getElementById('tabbar').classList.contains('hidden')) return issues;   // 이미 가입한 상태(두 번째 검사)
  if (!await until(() => top()?.dataset.screen === 'welcome', '처음 화면')) return issues;
  audit('처음 화면');
  // 도장 바꾸기: 없는 도장이면 알려 주고, 앱 링크를 붙여 넣으면 1호점
  if (!await until(() => q('.place-name')?.textContent.trim(), '도장 이름')) return issues;
  q('[data-act=place]').click();
  const box = () => document.querySelector('#sheet-root .sheet');
  if (await until(() => box()?.querySelector('[name=place]'), '도장 바꾸기 창')) {
    await w(500); audit('도장 바꾸기');
    const put = v => { box().querySelector('[name=place]').value = v; box().querySelector('.btn.primary').click(); };
    put('no-such-dojang'); await w(300);
    if (!box()?.querySelector('.err-text').textContent.trim()) issues.push('[가입] 없는 도장인데 안내가 없음');
    put(location.origin + '/');
    await until(() => !box(), '도장 바꾸기 창 닫힘');
    await w(300);
  }
  q('[data-go=join-code]').click();
  if (!await until(() => top()?.dataset.screen === 'join-code', '가입 코드 화면')) return issues;
  await w(400); audit('가입 코드');
  q('[data-act=next]').click(); await w(200);
  if (!q('.err-text').textContent.trim()) issues.push('[가입] 코드를 비우고 눌러도 안내가 없음');
  // 틀린 코드는 막아야 한다
  q('[name=code]').value = 'ZZZZ'; q('[data-act=next]').click(); await w(600);
  if (top()?.dataset.screen !== 'join-code') issues.push('[가입] 틀린 코드인데 다음으로 넘어감');
  q('[name=code]').value = '0000'; q('[data-act=next]').click();
  if (!await until(() => top()?.dataset.screen === 'join-consent', '동의 화면')) return issues;
  await w(400); audit('동의');
  if (!q('[data-act=next]').disabled) issues.push('[가입] 동의하기 전에 다음 버튼이 눌림');
  const cb = q('input[type=checkbox]'); cb.checked = true; cb.dispatchEvent(new Event('change', { bubbles: true }));
  q('[data-act=next]').click();
  if (!await until(() => top()?.dataset.screen === 'join-profile', '프로필 화면')) return issues;
  await w(400); audit('프로필');
  q('[data-act=next]').click(); await w(300);
  if (!q('.err-text')?.textContent.trim()) issues.push('[가입] 닉네임 없이 다음을 눌러도 안내가 없음');
  q('[name=nickname]').value = '검사사범';
  q('[data-name=grade] [data-v="성인"]').click(); await w(150);
  const sel = q('[name=rank]'); sel.value = [...sel.options].map(o => o.value).find(v => v === '3단') || sel.options[1].value; sel.dispatchEvent(new Event('change', { bubbles: true }));
  q('[data-act=next]').click();
  if (!await until(() => top()?.dataset.screen === 'join-pin', 'PIN 화면')) return issues;
  await w(400); audit('PIN');
  const key = k => q(`[data-k="${k}"]`).click();
  for (const k of '1357') { key(k); await w(80); }
  await w(500);
  for (const k of '1357') { key(k); await w(80); }
  if (!await until(() => top()?.dataset.screen === 'join-welcome', '가입 완료 화면', 6000)) return issues;
  await w(400); audit('가입 완료');
  q('[data-act=start]').click();
  if (!await until(() => !document.getElementById('tabbar').classList.contains('hidden'), '홈 화면')) return issues;
  // 예시 데이터를 넣고 다시 불러온다 (둘러보기용)
  await (await import('/js/data/demo-seed.js')).seed();
  return issues;
};
