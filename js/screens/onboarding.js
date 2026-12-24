// 첫 화면 · 가입(코드 → 안내 동의 → 프로필 → PIN) · 로그인 · 승인 대기
import { api } from '../data/api.js';
import { router } from '../ui/router.js';
import { header, esc, on, beltOptions } from '../ui/dom.js';
import { toast, haptic, spring, stamp, sheet } from '../ui/motion.js';
import { GRADES, divisionOf, beltsFor } from '../core/catalog.js';
import { state, refreshMe } from '../state.js';
import { dojang, slugFrom, DEFAULT_DOJANG } from '../core/dojang.js';

const join = { code: '', nickname: '', grade: '', cls: '', rank: '', coach: false };

// 지금 이 폰이 보고 있는 도장. 이름은 서버에서 받아 기억해 둔다.
let place = null;
async function loadPlace() {
  const slug = dojang().get();
  if (place?.slug === slug && place.name) return place;
  try {
    const p = await api.dojang.info(slug);
    if (p) place = p;
    else if (slug !== DEFAULT_DOJANG) { dojang().set(DEFAULT_DOJANG); toast('이 도장 주소를 찾지 못했어요. 받은 링크를 다시 확인해 주세요', 4000); return loadPlace(); }
  } catch { /* 이름을 못 받아도 가입·로그인은 된다 */ }
  return place;
}
// 도장 이름 한 줄 + 바꾸기(아이폰은 홈 화면에 추가하면 링크의 도장을 잊어서, 여기서 다시 고를 수 있어야 한다)
const placeLine = () => '<p class="small muted place-line" style="text-align:center;min-height:44px"><span class="place-name"></span><button type="button" class="link" data-act="place" style="min-height:44px;padding:0 8px">다른 도장이에요</button></p>';
async function bindPlace(el, onName = () => {}) {
  const paint = async () => {
    const p = await loadPlace();
    if (!el.isConnected || !p) return;
    el.querySelector('.place-line').classList.toggle('hidden', !p.name);   // 서버가 아직 도장 하나짜리면 고를 것이 없다
    if (!p.name) return;
    el.querySelector('.place-name').textContent = p.name;
    onName(p);
  };
  on(el, '[data-act=place]', 'click', () => {
    const d = document.createElement('div');
    d.innerHTML = `<p class="small muted">도장에서 받은 가입 링크를 그대로 붙여 넣어 주세요.</p><div style="height:10px"></div>
      <input class="input" name="place" autocomplete="off" autocapitalize="none" spellcheck="false" enterkeyhint="done" maxlength="200" placeholder="가입 링크 또는 도장 주소" aria-label="가입 링크 또는 도장 주소">
      <p class="err-text"></p><button class="btn primary block">이 도장으로 바꾸기</button>`;
    const s = sheet({ title: '도장 바꾸기', content: d });
    const btn = d.querySelector('button');
    btn.onclick = async () => {
      const err = d.querySelector('.err-text');
      const slug = slugFrom(d.querySelector('input').value);
      if (!slug) { err.textContent = '링크를 다시 확인해 주세요'; return; }
      btn.disabled = true; err.textContent = '';
      try {
        const p = await api.dojang.info(slug);
        if (!p) { err.textContent = '이 도장을 찾지 못했어요. 링크를 다시 확인해 주세요'; return; }
        place = p; dojang().set(slug); join.code = '';
        s.close(); await paint(); toast(p.name ? `${p.name}(으)로 바꿨어요` : '바꿨어요');
      } catch (e) { err.textContent = e.message; } finally { btn.disabled = false; }
    };
    d.querySelector('input').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); btn.click(); } });
    setTimeout(() => d.querySelector('input').focus(), 300);
  });
  await paint();
}

// 이 폰에서 마지막으로 쓴 닉네임(로그인 칸을 미리 채운다). PIN 은 저장하지 않는다.
const LAST_NICK = 'horim:last-nick';
const rememberNick = n => { try { localStorage.setItem(LAST_NICK, n); } catch { /* 저장 못 해도 괜찮다 */ } };
const nim = n => (String(n || '').endsWith('님') ? String(n || '') : `${n || ''}님`);   // '관장님님' 방지
const lastNick = () => { try { return localStorage.getItem(LAST_NICK) || ''; } catch { return ''; } };

export const rootFor = me => (!me ? 'welcome' : me.status !== 'approved' ? 'pending' : 'home');

export async function enterApp() {
  const me = await refreshMe();
  return router.reset(rootFor(me));
}

// 숫자 4자리 키패드. onDone(pin) 이 false/에러면 흔들고 비운다.
function keypad(host, { onDone }) {
  host.innerHTML = `<div class="pin-dots">${'<i></i>'.repeat(4)}</div>
    <div class="keypad">${[1, 2, 3, 4, 5, 6, 7, 8, 9].map(n => `<button data-k="${n}">${n}</button>`).join('')}
    <button class="fn" data-k="clear">전체 지움</button><button data-k="0">0</button><button class="fn" data-k="del" aria-label="지우기">⌫</button></div>`;
  let pin = '';
  let lock = false;
  const dots = host.querySelector('.pin-dots');
  const paint = () => dots.querySelectorAll('i').forEach((d, i) => d.classList.toggle('on', i < pin.length));
  const shake = () => { dots.classList.remove('err'); void dots.offsetWidth; dots.classList.add('err'); haptic(40); };
  // 손가락이 닿는 순간 바로 입력한다(click 은 폰에서 두 번 누르기 확대를 기다리느라 늦고, 같은 숫자를 빨리 두 번 누르면 하나를 삼킨다).
  const press = (b) => {
    b.classList.remove('hit'); void b.offsetWidth; b.classList.add('hit');
    handle(b);
  };
  host.addEventListener('pointerdown', e => {
    const b = e.target.closest('[data-k]');
    if (!b || !host.contains(b) || e.button > 0) return;
    e.preventDefault();          // 포커스·이어지는 click 막기
    if (document.activeElement?.matches?.('input, textarea')) document.activeElement.blur();   // 폰 키보드 내리기
    press(b);
  });
  host.addEventListener('click', e => {   // 키보드(Enter·Space)로 누른 경우만
    const b = e.target.closest('[data-k]');
    if (b && e.detail === 0) press(b);
  });
  async function handle(b) {
    if (lock) return;
    const k = b.dataset.k;
    if (k === 'del') pin = pin.slice(0, -1);
    else if (k === 'clear') pin = '';
    else if (pin.length < 4) { pin += k; haptic(6); }
    paint();
    if (pin.length === 4) {
      lock = true;
      const busy = setTimeout(() => dots.classList.add('busy'), 150);   // 서버를 기다리면 점이 숨 쉬듯 깜빡인다
      const ok = await Promise.resolve(onDone(pin)).catch(() => false);
      clearTimeout(busy); dots.classList.remove('busy');
      if (ok === false) { shake(); pin = ''; setTimeout(paint, 250); }
      lock = false;
    }
  }
  return { reset() { pin = ''; paint(); } };
}

function chips(name, list, value) {
  return `<div class="chips" data-name="${name}">${list.map(v => `<button type="button" class="chip ${v === value ? 'on' : ''}" data-v="${esc(v)}">${esc(v)}</button>`).join('')}</div>`;
}
function bindChips(root, onPick) {
  on(root, '.chips[data-name] .chip', 'click', (e, b) => {
    const box = b.parentElement;
    box.querySelectorAll('.chip').forEach(c => c.classList.toggle('on', c === b));
    spring(b, {}, { transform: t => `scale(${0.92 + 0.08 * t})` }, { stiffness: 600, damping: 22 });
    onPick(box.dataset.name, b.dataset.v);
  });
}

export function registerOnboarding() {
  router.register('welcome', {
    tabbar: false,
    render(el) {
      el.innerHTML = `<div class="onb">
        <div class="grow-space"></div>
        <img src="assets/logo-color.png" alt="호림태권도" class="onb-logo" style="width:78%;max-width:340px">
        <h1 style="text-align:center">HORIM Challenge</h1>
        <p class="muted" style="text-align:center">오늘 한 만큼, 함께 쌓여요.<br>호림 수련생만의 매일 챌린지</p>
        <div class="grow-space"></div>
        <div class="stack onb-foot" style="gap:10px">
          ${placeLine()}
          <button class="btn primary block" data-go="join-code">처음이에요 · 가입하기</button>
          <button class="btn ghost block" data-go="login">이미 가입했어요 · 로그인</button>
          ${api.mode === 'demo' ? '<p class="tiny faint" style="text-align:center">데모 모드 가입 코드는 0000 이에요. 처음 가입한 사람이 사범(관리자)이 돼요.</p>' : ''}
        </div></div>`;
      on(el, '[data-go]', 'click', (e, b) => router.go(b.dataset.go));
      bindPlace(el, p => { if (p.logo) { const i = el.querySelector('.onb-logo'); i.src = p.logo; i.alt = p.name; i.classList.add('own'); } });
    },
  });

  router.register('join-code', {
    tabbar: false,
    render(el) {
      el.innerHTML = `${header({ title: '', back: true })}
        <div class="onb"><h1>가입 코드를 알려 주세요</h1>
        <p class="muted">도장에서 받은 코드를 입력해야 가입할 수 있어요.</p>
        <label class="field" style="margin-top:22px"><span>가입 코드</span>
        <input class="input" name="code" autocomplete="off" inputmode="text" value="${esc(join.code)}" placeholder="사범님께 받은 코드"></label>
        <p class="err-text"></p>${placeLine()}<div class="grow-space"></div>
        <button class="btn primary block" data-act="next">다음</button></div>`;
      bindPlace(el);
      const input = el.querySelector('input');
      const err = el.querySelector('.err-text');
      el.querySelector('[data-act=back]').onclick = () => router.back();
      const next = el.querySelector('[data-act=next]');
      const wrong = msg => { err.textContent = msg; input.classList.remove('err'); void input.offsetWidth; input.classList.add('err'); };
      next.onclick = async () => {
        if (!input.value.trim()) return wrong('가입 코드를 적어 주세요');
        err.textContent = '';
        next.disabled = true;   // 두 번 눌러 화면이 두 장 열리지 않게
        try {
          const r = await api.auth.checkCode(input.value);
          if (!r) return wrong('가입 코드가 맞지 않아요. 도장에 다시 확인해 주세요.');
          join.code = input.value.trim(); join.coach = r.coach;
          if (!r.coach && join.grade === '사범') Object.assign(join, { grade: '', cls: '', rank: '' });
          router.go('join-consent');
        } catch (e) { wrong(e.message); } finally { next.disabled = false; }
      };
      input.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); next.click(); } });
      setTimeout(() => input.focus(), 350);
    },
  });

  router.register('join-consent', {
    tabbar: false,
    render(el) {
      el.innerHTML = `${header({ title: '', back: true })}
        <div class="onb"><h1>이런 정보만 받아요</h1>
        <p class="muted">호림태권도 수련생인지 확인하고 챌린지 기록을 보여주는 데만 써요.</p>
        <ul class="consent-list card flat" style="padding:16px">
          <li><b>닉네임</b><span class="muted">친구들이 알아볼 이름 (실명 아니어도 돼요)</span></li>
          <li><b>PIN 4자리</b><span class="muted">내 기록을 지키는 비밀번호 (암호화해서 보관)</span></li>
          <li><b>학년</b><span class="muted">중3부터 참여 가능, 중등부·고등부·성인부로 나눠 순위를 매겨요</span></li>
          <li><b>띠 (급 · 품 · 단)</b><span class="muted">품새 챌린지 추천용 (필수)</span></li>
          <li><b>올린 글 · 사진</b><span class="muted">우리 도장 승인 회원에게만 보여요</span></li>
        </ul>
        <p class="small muted">실명, 전화번호, 생년월일은 받지 않아요. 설정에서 탈퇴하면 기록·글·사진이 모두 바로 지워져요.</p>
        <div class="grow-space"></div>
        <label class="check"><input type="checkbox"> 위 내용을 읽고 동의해요</label>
        <div style="height:10px"></div>
        <button class="btn primary block" data-act="next" disabled>다음</button></div>`;
      const cb = el.querySelector('input[type=checkbox]');
      const next = el.querySelector('[data-act=next]');
      cb.onchange = () => { next.disabled = !cb.checked; };
      el.querySelector('[data-act=back]').onclick = () => router.back();
      next.onclick = () => router.go('join-profile');
    },
  });

  router.register('join-profile', {
    tabbar: false,
    render(el) {
      el.innerHTML = `${header({ title: '', back: true })}
        <div class="onb"><h1>나를 소개해 주세요</h1>
        <label class="field" style="margin-top:18px"><span>닉네임 · 로그인 아이디 (2~10자)</span>
          <input class="input" name="nickname" maxlength="10" autocomplete="username" enterkeyhint="next" value="${esc(join.nickname)}" placeholder="친구들이 알아볼 이름"></label>
        <p class="tiny faint nick-help">로그인할 때 이 닉네임과 PIN을 써요. 같은 이름이 이미 있으면 '민준07'처럼 숫자나 글자를 붙여 주세요.</p>
        <div class="field"><span>학년</span>${chips('grade', GRADES.filter(g => g !== '사범' || join.coach), join.grade)}
          <p class="tiny faint div-hint">${join.grade ? `${divisionOf(join.grade)} 순위에 들어가요.` : '현재는 중학교 3학년부터 참여할 수 있어요.'}</p></div>
        <label class="field"><span>띠 (필수)</span>
          <select class="input" name="rank" ${join.grade ? '' : 'disabled'}>${join.grade ? beltOptions(beltsFor(join.grade), join.rank) : '<option value="">학년을 먼저 골라 주세요</option>'}</select></label>
        <p class="err-text"></p><div class="grow-space"></div>
        <button class="btn primary block" data-act="next">다음</button></div>`;
      const err = el.querySelector('.err-text');
      const beltSel = el.querySelector('[name=rank]');
      bindChips(el, (name, v) => {
        join[name] = v;
        if (name !== 'grade') return;
        join.cls = divisionOf(v);
        el.querySelector('.div-hint').textContent = `${join.cls} 순위에 들어가요.`;
        const keep = beltsFor(v).includes(beltSel.value) ? beltSel.value : '';
        beltSel.disabled = false;
        beltSel.innerHTML = beltOptions(beltsFor(v), keep);
      });
      el.querySelector('[data-act=back]').onclick = () => router.back();
      const nextBtn = el.querySelector('[data-act=next]');
      nextBtn.onclick = async () => {
        join.nickname = el.querySelector('[name=nickname]').value.trim();
        join.rank = beltSel.value;
        if (join.nickname.length < 2) return (err.textContent = '닉네임을 2자 이상 적어 주세요');
        if (!join.grade) return (err.textContent = '학년을 골라 주세요');
        if (!join.rank) return (err.textContent = '띠를 골라 주세요');
        err.textContent = '';
        // PIN 을 두 번 누르기 전에 닉네임이 비었는지 먼저 확인한다
        nextBtn.disabled = true; nextBtn.textContent = '확인하는 중…';
        try {
          await api.auth.checkNickname({ joinCode: join.code, nickname: join.nickname });
          router.go('join-pin');
        } catch (e) {
          err.textContent = e.message;
          el.querySelector('[name=nickname]').focus();
        } finally { nextBtn.disabled = false; nextBtn.textContent = '다음'; }
      };
    },
  });

  router.register('join-pin', {
    tabbar: false,
    render(el) {
      el.innerHTML = `${header({ title: '', back: true })}
        <div class="onb"><h1 class="pin-title">PIN 4자리를 정해 주세요</h1>
        <p class="muted pin-sub">로그인할 때 쓰는 비밀번호예요.</p><div class="pad"></div><p class="err-text" style="text-align:center"></p></div>`;
      el.querySelector('[data-act=back]').onclick = () => router.back();
      let first = null;
      const title = el.querySelector('.pin-title');
      const sub = el.querySelector('.pin-sub');
      const err = el.querySelector('.err-text');
      const pad = keypad(el.querySelector('.pad'), {
        async onDone(pin) {
          if (!first) {
            first = pin;
            title.textContent = '한 번 더 입력해 주세요';
            sub.textContent = '방금 정한 PIN을 똑같이 눌러 주세요.';
            setTimeout(() => pad.reset(), 180);
            return true;
          }
          if (pin !== first) {
            err.textContent = 'PIN이 서로 달라요. 처음부터 다시 정해 주세요.';
            first = null;
            title.textContent = 'PIN 4자리를 정해 주세요';
            sub.textContent = '로그인할 때 쓰는 비밀번호예요.';
            return false;
          }
          try {
            await api.auth.register({ joinCode: join.code, nickname: join.nickname, pin, grade: join.grade, cls: join.cls, rank: join.rank });
            rememberNick(join.nickname);
            Object.assign(join, { code: '', nickname: '', grade: '', cls: '', rank: '', coach: false });
            await refreshMe();
            await router.reset('join-welcome');
            return true;
          } catch (e) {
            err.textContent = e.message;
            first = null;
            title.textContent = 'PIN 4자리를 정해 주세요';
            return false;
          }
        },
      });
    },
  });

  router.register('login', {
    tabbar: false,
    render(el) {
      el.innerHTML = `${header({ title: '', back: true })}
        <div class="onb"><h1>다시 만나서 반가워요</h1>
        <label class="field" style="margin-top:18px"><span>닉네임</span>
          <input class="input" name="nickname" maxlength="10" autocomplete="username" enterkeyhint="done" placeholder="가입할 때 정한 닉네임" value="${esc(lastNick())}"></label>
        <p class="small muted" style="text-align:center;margin-top:6px">PIN 4자리</p>
        <div class="pad"></div><p class="err-text" style="text-align:center"></p>
        <p class="tiny faint" style="text-align:center">PIN을 잊었다면 사범님께 말해 주세요. 바로 초기화해 드려요.</p>${placeLine()}</div>`;
      bindPlace(el);
      el.querySelector('[data-act=back]').onclick = () => router.back();
      const nick = el.querySelector('[name=nickname]');
      const err = el.querySelector('.err-text');
      keypad(el.querySelector('.pad'), {
        async onDone(pin) {
          if (!nick.value.trim()) { err.textContent = '닉네임을 먼저 적어 주세요'; return false; }
          try {
            await api.auth.login({ nickname: nick.value, pin });
            rememberNick(nick.value.trim());
            await enterApp();
            return true;
          } catch (e) { err.textContent = e.message; return false; }
        },
      });
      nick.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); nick.blur(); } });   // 엔터 → 키보드 내리고 키패드로
      if (!nick.value) setTimeout(() => nick.focus(), 350);
    },
  });

  // 가입 직후: 바로 이어서 쓰게 환영하고, 로그인 정보가 무엇인지 한 번 알려 준다.
  router.register('join-welcome', {
    tabbar: false,
    render(el) {
      const me = state.me || {};
      const ok = me.status === 'approved';
      const coach = me.role === 'coach';
      el.innerHTML = `<div class="onb welcome-done" style="text-align:center">
        <div class="grow-space"></div>
        <img src="assets/logo-black.png" alt="" class="onb-logo dark-logo-invert">
        <h1>환영해요, ${esc(nim(me.nickname))}!</h1>
        <p class="muted">${coach ? '사범님(관리자)으로 시작해요.' : ok ? '오늘부터 HORIM Challenge를 함께해요.' : '가입 신청이 들어갔어요. 사범님이 승인하면 바로 시작할 수 있어요.'}</p>
        <div class="card flat login-info">
          <p class="small"><b>로그인 정보</b></p>
          <p class="small muted">아이디는 닉네임 <b>${esc(me.nickname || '')}</b>, 비밀번호는 방금 정한 <b>PIN 4자리</b>예요.<br>이 폰에서는 다음부터 자동으로 들어와요.</p>
          ${coach ? '<p class="small muted">학생들에게 알려 주기 전에 <b>설정 → 사범 관리</b>에서 학생용 가입 코드를 새로 정해 주세요.</p>' : ''}
        </div>
        <div class="grow-space"></div>
        <button class="btn primary block" data-act="start">${ok ? '시작하기' : '확인'}</button></div>`;
      el.querySelector('[data-act=start]').onclick = () => enterApp();
      setTimeout(() => { const h = el.querySelector('h1'); if (h?.isConnected) stamp(h); }, 380);
    },
  });

  router.register('pending', {
    tabbar: false,
    render(el) {
      el.innerHTML = `<div class="onb" style="text-align:center">
        <div class="grow-space"></div>
        <img src="assets/logo-black.png" alt="" class="onb-logo dark-logo-invert" style="opacity:.85">
        <h1>사범님 승인을 기다리고 있어요</h1>
        <p class="muted">${esc(nim(state.me?.nickname))}, 가입 신청이 들어갔어요.<br>도장에서 사범님이 확인하면 바로 시작할 수 있어요.</p>
        <div class="grow-space"></div>
        <div class="stack" style="gap:10px"><button class="btn primary block" data-act="re">승인됐는지 확인하기</button>
        <button class="btn ghost block" data-act="out">다른 닉네임으로 로그인</button></div></div>`;
      el.querySelector('[data-act=re]').onclick = async () => {
        const me = await refreshMe();
        if (!me) { await enterApp(); toast('가입 신청이 거절됐어요. 사범님께 여쭤봐 주세요'); } else if (me.status === 'approved') { await enterApp(); toast('승인됐어요! 환영해요 🐯'); } else toast('아직 승인 전이에요');
      };
      el.querySelector('[data-act=out]').onclick = async () => { await api.auth.logout(); await enterApp(); };
    },
  });
}
