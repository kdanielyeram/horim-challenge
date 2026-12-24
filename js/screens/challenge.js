// 챌린지 탭 · 만들기 · 상세
import { api } from '../data/api.js';
import { router } from '../ui/router.js';
import { stamp, toast, confirm, stagger, spring } from '../ui/motion.js';
import { esc, on, avatar, header, emptyState, profileLink } from '../ui/dom.js';
import { draft } from '../ui/draft.js';
import { todayKST, addDays, labelOf, startDateFor } from '../core/dates.js';
import { CATALOG, CLASSES, SIDES, describe, goalText, validateChallenge, categoryOf, fmtAmount, unitsOf } from '../core/catalog.js';
import { createMyExercises, MY_UNITS } from '../core/myex.js';
import { completedDates, progressOf } from '../core/scoring.js';
import { state, isCoach } from '../state.js';
import { bus, changed, isFinished, lastDay, progressHTML, catIcon, openInvite, openRecord, segControl, dayAmount, teamProgress } from './shared.js';

export function registerChallenge() {
  router.register('challenge', {
    render(el) {
      let tab = 'active';
      el.innerHTML = `${header({ title: '챌린지', right: '<button class="btn primary small" data-act="new">+ 만들기</button>' })}
        <div class="seg" data-seg="tab"><span class="seg-pill"></span><button class="on" data-v="active">진행 중</button><button data-v="invited">받은 챌린지</button><button data-v="done">끝난 것</button></div>
        <div class="ch-list" style="margin-top:14px"></div>`;
      const list = el.querySelector('.ch-list');
      const seg = segControl(el.querySelector('[data-seg=tab]'), v => { tab = v; paint(); });
      let mine = [];
      const paint = () => {
        const t = todayKST();
        const groups = {
          active: mine.filter(x => x.part.status === 'active' && !isFinished(x, t)),
          invited: mine.filter(x => x.part.status === 'invited'),
          done: mine.filter(x => x.part.status === 'active' && isFinished(x, t)),
        };
        const inv = groups.invited.length;
        el.querySelector('[data-v=invited]').textContent = inv ? `받은 챌린지 ${inv}` : '받은 챌린지';
        const rows = groups[tab];
        if (!rows.length) {
          list.innerHTML = emptyState(tab === 'active' ? '진행 중인 챌린지가 없어요' : tab === 'invited' ? '받은 챌린지가 없어요' : '아직 끝난 챌린지가 없어요',
            tab === 'active' ? '오른쪽 위 + 만들기로 나에게, 친구에게 챌린지를 걸어 보세요' : '');
          return;
        }
        list.innerHTML = rows.map(x => {
          const notStarted = x.part.startDate && x.part.startDate > t;
          const pct = teamProgress(x).ratio;
          return `<button class="card ch-card press" data-part="${x.part.id}">
            <div class="top"><span class="small muted">${catIcon(x.ch)} ${esc(categoryOf(x.ch.category)?.label || '')} · ${x.ch.mode === 'daily' ? '매일형' : '누적형'}</span>
              ${tab === 'invited' ? '<span class="tag red">수락 대기</span>' : notStarted ? '<span class="tag navy">내일부터</span>' : tab === 'done' ? `<span class="tag ${pct >= 1 ? 'navy' : ''}">${pct >= 1 ? '완주 🏅' : '기간 끝'}</span>` : ''}</div>
            <h3 style="font-size:17px">${esc(goalText(x.ch))}</h3>
            ${tab === 'invited' ? `<p class="small muted">${esc(x.inviter?.nickname || '')}님이 걸었어요 · ${esc(describe(x.ch))}</p>` : progressHTML(x)}
            <div class="row small muted">${x.others.slice(0, 5).map(o => avatar(o.nickname, 22)).join('')}
              <span>${x.others.length ? `${x.others.length}명과 함께` : '나 혼자'}${x.part.startDate ? ` · ${labelOf(lastDay(x.part, x.ch))}까지` : ''}</span></div></button>`;
        }).join('');
        stagger(list.children);
      };
      const refresh = async () => { mine = await api.challenges.myParticipations(); paint(); };
      on(el, '[data-act=new]', 'click', () => router.go('challenge-new'));
      on(el, '[data-part]', 'click', (e, b) => {
        const x = mine.find(m => m.part.id === b.dataset.part);
        if (x.part.status === 'invited') openInvite(x, refresh);
        else router.go('challenge-detail', { partId: x.part.id });
      });
      bus.addEventListener('changed', refresh);
      refresh();
      return { refresh, cleanup: () => bus.removeEventListener('changed', refresh) };
    },
  });

  // ── 만들기: 한 화면에서 차례로 고른다. 입력은 임시저장된다.
  router.register('challenge-new', {
    tabbar: false,
    render(el, params) {
      const classMode = !!params.classMode && isCoach();
      const key = classMode ? 'challenge-new-class' : 'challenge-new';
      el.innerHTML = `${header({ title: classMode ? '부 전체에 챌린지 걸기' : '챌린지 만들기', back: true })}
        <form class="ch-form" autocomplete="off" onsubmit="return false">
          <input type="hidden" name="category"><input type="hidden" name="group"><input type="hidden" name="exercise"><input type="hidden" name="side">
          <input type="hidden" name="unit"><input type="hidden" name="mode" value="daily"><input type="hidden" name="start" value="today">
          <input type="hidden" name="who" value="${classMode ? 'class' : 'me'}"><input type="hidden" name="invite"><input type="hidden" name="cls" value="${classMode ? '전체' : ''}">
          <p class="step-title">1. 어떤 운동?</p>
          <div class="grid-pick cat-pick">${CATALOG.map(c => `<button type="button" class="pick" data-cat="${c.id}"><span class="ic">${c.icon}</span>${c.label}</button>`).join('')}</div>
          <div class="sec-ex hidden"><p class="step-title" style="margin-top:26px">2. 종목</p><div class="ex-box"></div>
            <div class="my-add hidden"><p class="small" style="font-weight:700">목록에 없는 운동 추가</p>
              <input class="input" name="myName" maxlength="20" placeholder="예: 핸드스탠드 푸시업" style="margin-top:8px">
              <p class="tiny faint" style="margin:10px 2px 6px">어떻게 세나요?</p>
              <div class="chips">${Object.entries(MY_UNITS).map(([u, l], i) => `<button type="button" class="chip ${i ? '' : 'on'}" data-myunit="${u}">${l}</button>`).join('')}</div>
              <div class="row" style="gap:8px;margin-top:12px"><button type="button" class="btn ghost grow" data-act="my-cancel">취소</button><button type="button" class="btn primary grow" data-act="my-save">추가하기</button></div>
              <p class="tiny faint" style="margin-top:8px">추가한 운동은 이 폰에 저장돼서 다음에도 목록에 나와요.</p></div>
            <div class="side-box hidden field"><span>어느 발?</span><div class="chips">${Object.entries(SIDES).map(([k, v]) => `<button type="button" class="chip" data-side="${k}">${v}</button>`).join('')}</div></div></div>
          <div class="sec-goal hidden"><p class="step-title" style="margin-top:26px">3. 목표</p>
            <div class="seg" data-seg="mode"><span class="seg-pill"></span><button type="button" class="on" data-v="daily">매일형</button><button type="button" data-v="total">누적형</button></div>
            <p class="tiny faint mode-hint" style="margin:6px 2px 12px">매일 정해진 만큼 하고 했다/안 했다를 체크해요.</p>
            <div class="unit-box field"></div><div class="goal-box"></div>
            <div class="field"><span class="days-label">며칠 동안?</span><div class="chips days-chips">${[3, 7, 14, 21, 30].map(d => `<button type="button" class="chip" data-days="${d}">${d}일</button>`).join('')}</div>
              <input class="input" name="days" type="number" inputmode="numeric" min="1" max="100" placeholder="직접 입력 (일)" style="margin-top:8px"></div></div>
          <div class="sec-start hidden"><p class="step-title" style="margin-top:26px">4. 언제부터 · 누구와</p>
            <div class="seg" data-seg="start"><span class="seg-pill"></span><button type="button" class="on" data-v="today">오늘부터</button><button type="button" data-v="tomorrow">내일부터</button></div>
            <p class="tiny faint start-hint" style="margin:6px 2px 14px">지금 바로 시작해요.</p>
            ${classMode ? `<div class="field"><span>어느 부에?</span><div class="chips">${['전체', ...CLASSES].map(c => `<button type="button" class="chip ${c === '전체' ? 'on' : ''}" data-cls="${c}">${c}</button>`).join('')}</div>
              <p class="tiny faint">받은 사람이 수락하면 시작돼요.</p></div>`
              : `<div class="seg" data-seg="who"><span class="seg-pill"></span><button type="button" class="on" data-v="me">나만</button><button type="button" data-v="pick">함께할 사람 고르기</button></div>
              <div class="people-box hidden" style="margin-top:10px"><input class="input" placeholder="닉네임 찾기" data-search style="margin-bottom:8px"><div class="people"></div>
              <p class="tiny faint">고른 사람에게 챌린지가 걸리고, 수락하면 같이 시작해요.</p></div>`}</div>
          <div class="sec-preview hidden" style="margin-top:22px"><div class="card flat preview-card"><p class="small muted">미리보기</p><h3 class="pv" style="font-size:18px;margin-top:4px"></h3><p class="small muted pv2"></p></div></div>
          <p class="err-text" style="margin-top:10px"></p>
          <div class="wizard-foot"><button type="button" class="btn primary block" data-act="create" disabled>챌린지 시작하기</button></div>
        </form>`;
      const form = el.querySelector('form');
      const f = n => form.elements[n];
      const err = el.querySelector('.err-text');
      el.querySelector('[data-act=back]').onclick = () => router.back();
      let members = [];
      let invite = new Set();

      const show = (sel, v = true) => {
        const s = el.querySelector(sel);
        if (v && s.classList.contains('hidden')) {
          s.classList.remove('hidden');
          s.animate([{ opacity: 0, transform: 'translateY(12px)' }, { opacity: 1, transform: 'none' }], { duration: 320, easing: 'cubic-bezier(.22,1,.36,1)' });
        } else if (!v) s.classList.add('hidden');
      };
      // 내가 추가한 운동은 하나씩 자기 묶음(my:이름)으로, 고른 세는 방식이 기본이 된다
      const my = createMyExercises(localStorage);
      const mine = () => my.list(f('category').value).map(x => ({ id: `my:${x.name}`, label: '내가 추가한 운동', units: x.units, items: [x.name] }));
      const groupOf = () => [...(categoryOf(f('category').value)?.groups || []), ...mine()].find(g => g.id === f('group').value);
      let myUnit = 'reps';

      const paintEx = () => {
        const cat = categoryOf(f('category').value);
        el.querySelectorAll('[data-cat]').forEach(b => b.classList.toggle('on', b.dataset.cat === f('category').value));
        if (!cat) return;
        const chip = (it, gid) => `<button type="button" class="chip ${f('exercise').value === it && f('group').value === gid ? 'on' : ''}" data-ex="${esc(it)}" data-group="${esc(gid)}">${esc(it)}</button>`;
        el.querySelector('.ex-box').innerHTML = cat.groups.map(g => `<p class="small muted" style="margin:10px 2px 6px;font-weight:700">${g.label}</p>
          <div class="chips">${g.items.map(it => chip(it, g.id)).join('')}</div>`).join('')
          + `<p class="small muted" style="margin:14px 2px 6px;font-weight:700">내가 추가한 운동</p>
          <div class="chips">${mine().map(g => `<span class="my-chip">${chip(g.items[0], g.id)}<button type="button" class="my-del" data-delmy="${esc(g.items[0])}" aria-label="${esc(g.items[0])} 지우기">✕</button></span>`).join('')}
            <button type="button" class="chip add-chip" data-act="my-open">＋ 운동 추가</button></div>`;
        show('.sec-ex');
        const g = groupOf();
        show('.side-box', !!g?.sided);
        el.querySelectorAll('[data-side]').forEach(b => b.classList.toggle('on', b.dataset.side === f('side').value));
      };

      const paintGoal = () => {
        const g = groupOf();
        if (!f('exercise').value) return;
        // 직접 적은 종목은 어떤 방식이든 고를 수 있게
        // 종목마다 실제로 세는 방식(윗몸일으키기 → 횟수, 플랭크 → 시간, 마운틴클라이머 → 시간·횟수)
        const own = g && !g.id.startsWith('my:') ? unitsOf(f('exercise').value, g) : g?.units;
        const units = f('mode').value === 'total' ? (own || ['reps', 'sec', 'km']).filter(u => u !== 'done' && u !== 'kg') : (own || ['reps', 'sec', 'km', 'done']);
        const unitsAll = units.length ? units : ['reps'];
        if (!unitsAll.includes(f('unit').value)) f('unit').value = unitsAll[0];
        const label = { reps: '횟수 × 세트', sec: '시간', km: '거리', kg: '무게 × 횟수 × 세트', done: '완료만 체크' };
        // 시간은 분과 초로 나눠 적는다 (30분을 1800초로 계산하지 않아도 되게)
        const t0 = Number(draftVals.target ?? form.elements.target?.value) || 0;
        const clockIn = ph => `<input type="hidden" name="target" value="${t0 || ''}"><div class="field"><span>${ph}</span><div class="row" style="gap:10px"><div class="row grow"><input class="input" name="tMin" type="number" inputmode="numeric" min="0" value="${t0 >= 60 ? Math.floor(t0 / 60) : ''}"><span class="muted">분</span></div><div class="row grow"><input class="input" name="tSec" type="number" inputmode="numeric" min="0" max="59" value="${t0 % 60 || ''}"><span class="muted">초</span></div></div></div>`;
        el.querySelector('.unit-box').innerHTML = unitsAll.length > 1 ? `<span>세는 방식</span><div class="chips">${unitsAll.map(u => `<button type="button" class="chip ${u === f('unit').value ? 'on' : ''}" data-unit="${u}">${f('mode').value === 'total' && u === 'reps' ? '총 횟수' : label[u]}</button>`).join('')}</div>` : '';
        const u = f('unit').value;
        const keep = n => esc(draftVals[n] ?? form.elements[n]?.value ?? '');
        const num = (n, ph, unit) => `<label class="field grow"><span>${ph}</span><div class="row"><input class="input" name="${n}" type="number" inputmode="decimal" min="0" value="${keep(n)}"><span class="muted">${unit}</span></div></label>`;
        let html = '';
        if (f('mode').value === 'total') html = u === 'sec' ? clockIn('기간 안에 채울 시간') : num('target', '기간 안에 채울 목표', u === 'km' ? 'km' : '회');
        else if (u === 'reps') html = `<div class="row" style="gap:10px">${num('perSet', '한 세트', '회')}${num('sets', '세트', '세트')}</div>`;
        else if (u === 'kg') html = `${num('weight', '무게', 'kg')}<div class="row" style="gap:10px">${num('perSet', '한 세트', '회')}${num('sets', '세트', '세트')}</div>`;
        else if (u === 'sec') html = clockIn('하루 목표 시간');
        else if (u === 'km') html = num('target', '하루 목표 거리', 'km');
        else html = '<p class="small muted">하루에 한 번 했다/안 했다만 체크해요.</p>';
        el.querySelector('.goal-box').innerHTML = html;
        draftVals = {};
        el.querySelector('.days-label').textContent = f('mode').value === 'total' ? '며칠 안에?' : '며칠 동안?';
        el.querySelectorAll('[data-days]').forEach(b => b.classList.toggle('on', b.dataset.days === f('days').value));
        show('.sec-goal');
      };

      const build = () => {
        const ex = f('exercise').value;
        const o = {
          title: ex, category: f('category').value, exercise: ex, side: groupOf()?.sided ? (f('side').value || 'both') : undefined,
          unit: f('unit').value, mode: f('mode').value, days: Number(f('days').value),
          perSet: Number(form.elements.perSet?.value) || undefined, sets: Number(form.elements.sets?.value) || undefined,
          weight: Number(form.elements.weight?.value) || undefined, target: Number(form.elements.target?.value) || undefined,
        };
        if (o.mode === 'total' && o.days) o.endDate = addDays(startDateFor(f('start').value), o.days - 1);
        return o;
      };

      const paintPreview = () => {
        const o = build();
        const v = validateChallenge(o);
        const ready = !!o.exercise && !!o.days;
        if (o.exercise && o.unit) show('.sec-start', !!o.days || !el.querySelector('.sec-start').classList.contains('hidden'));
        show('.sec-preview', ready && v.ok);
        if (ready && v.ok) {
          el.querySelector('.pv').textContent = describe(o);
          const st = startDateFor(f('start').value);
          el.querySelector('.pv2').textContent = `${labelOf(st)} 시작 → ${labelOf(addDays(st, o.days - 1))}까지 · ${classMode ? `${f('cls').value} 반에 걸기` : f('who').value === 'pick' ? `나 + ${invite.size}명` : '나 혼자'}`;
        }
        const pickOk = classMode || f('who').value === 'me' || invite.size > 0;
        el.querySelector('[data-act=create]').disabled = !(ready && v.ok && pickOk);
        err.textContent = ready && !v.ok ? v.msg : '';
      };

      const paintPeople = (q = '') => {
        const box = el.querySelector('.people');
        if (!box) return;
        const list = members.filter(m => m.id !== state.me.id && m.status === 'approved' && m.nickname.includes(q));
        box.innerHTML = list.length ? list.map(m => `<button type="button" class="person ${invite.has(m.id) ? 'on' : ''}" data-mid="${m.id}">${avatar(m.nickname, 34)}<span><b>${esc(m.nickname)}</b> <span class="tag">${esc(m.cls)}</span>${m.role === 'coach' ? ' <span class="tag navy">사범</span>' : ''}</span><span class="tick">✓</span></button>`).join('')
          : '<p class="small muted" style="padding:12px 4px">함께할 수 있는 회원이 아직 없어요.</p>';
      };

      // 임시저장 복원 후 화면 다시 그리기
      let draftVals = {};
      const saved = draft.get(key);
      if (saved) draftVals = saved;
      const d = draft.bind(form, key, dirty => router.markDirty(dirty));
      if (saved?.invite) invite = new Set(saved.invite.split(',').filter(Boolean));
      const syncInvite = () => { f('invite').value = [...invite].join(','); d.save(); };

      const segMode = segControl(el.querySelector('[data-seg=mode]'), v => {
        f('mode').value = v;
        el.querySelector('.mode-hint').textContent = v === 'daily' ? '매일 정해진 만큼 하고 했다/안 했다를 체크해요.' : '기간 안에 목표 숫자를 나눠서 채워요. 예: 일주일 안에 옆차기 300회';
        paintGoal(); paintPreview(); d.save();
      });
      const segStart = segControl(el.querySelector('[data-seg=start]'), v => {
        f('start').value = v;
        el.querySelector('.start-hint').textContent = v === 'today' ? '지금 바로 시작해요.' : '내일 0시(한국 시간)부터 기록할 수 있어요.';
        paintPreview(); d.save();
      });
      const whoSeg = el.querySelector('[data-seg=who]');
      const segWho = whoSeg && segControl(whoSeg, v => {
        f('who').value = v; show('.people-box', v === 'pick'); paintPeople(); paintPreview(); d.save();
      });

      on(el, '[data-cat]', 'click', (e, b) => {
        if (f('category').value !== b.dataset.cat) { f('exercise').value = ''; f('group').value = ''; f('unit').value = ''; }
        f('category').value = b.dataset.cat;
        spring(b, {}, { transform: t => `scale(${0.94 + 0.06 * t})` }, { stiffness: 600, damping: 20 });
        paintEx(); d.save();
        setTimeout(() => el.querySelector('.sec-ex').scrollIntoView({ behavior: 'smooth', block: 'start' }), 120);
      });
      on(el, '[data-ex]', 'click', (e, b) => {
        if (f('exercise').value !== b.dataset.ex || f('group').value !== b.dataset.group) f('unit').value = '';   // 다른 종목이면 그 종목의 기본 세는 방식으로
        f('exercise').value = b.dataset.ex; f('group').value = b.dataset.group; show('.my-add', false);
        paintEx(); paintGoal(); paintPreview(); d.save();
      });
      on(el, '[data-act=my-open]', 'click', () => {
        show('.my-add'); form.elements.myName.focus();
        setTimeout(() => el.querySelector('.my-add').scrollIntoView({ behavior: 'smooth', block: 'center' }), 60);
      });
      on(el, '[data-act=my-cancel]', 'click', () => { form.elements.myName.value = ''; show('.my-add', false); });
      on(el, '[data-myunit]', 'click', (e, b) => { myUnit = b.dataset.myunit; el.querySelectorAll('[data-myunit]').forEach(c => c.classList.toggle('on', c === b)); });
      on(el, '[data-act=my-save]', 'click', (e, b) => {
        try {
          const x = my.add(f('category').value, form.elements.myName.value, myUnit);
          form.elements.myName.value = ''; show('.my-add', false);
          f('exercise').value = x.name; f('group').value = `my:${x.name}`; f('unit').value = '';   // 추가하자마자 골라 둔다
          paintEx(); paintGoal(); paintPreview(); d.save();
          toast(`'${x.name}' 추가했어요`);
        } catch (err) { toast(err.message); b.animate([{ transform: 'translateX(0)' }, { transform: 'translateX(-6px)' }, { transform: 'translateX(6px)' }, { transform: 'translateX(0)' }], { duration: 260 }); }
      });
      on(el, '[data-delmy]', 'click', async (e, b) => {
        const name = b.dataset.delmy;
        if (!(await confirm({ title: `'${esc(name)}' 지울까요?`, body: '내가 추가한 운동 목록에서만 빠져요. 이미 만든 챌린지는 그대로예요.', ok: '지우기', danger: true }))) return;
        my.remove(f('category').value, name);
        if (f('group').value === `my:${name}`) { f('exercise').value = ''; f('group').value = ''; }
        paintEx(); paintPreview(); d.save();
      });
      on(el, '[data-side]', 'click', (e, b) => { f('side').value = b.dataset.side; paintEx(); paintPreview(); d.save(); });
      on(el, '[data-unit]', 'click', (e, b) => { f('unit').value = b.dataset.unit; paintGoal(); paintPreview(); d.save(); });
      on(el, '[data-days]', 'click', (e, b) => { f('days').value = b.dataset.days; el.querySelectorAll('[data-days]').forEach(c => c.classList.toggle('on', c === b)); paintPreview(); d.save(); });
      on(el, '[data-cls]', 'click', (e, b) => { f('cls').value = b.dataset.cls; el.querySelectorAll('[data-cls]').forEach(c => c.classList.toggle('on', c === b)); paintPreview(); d.save(); });
      on(el, '[data-mid]', 'click', (e, b) => { const id = b.dataset.mid; invite.has(id) ? invite.delete(id) : invite.add(id); b.classList.toggle('on'); syncInvite(); paintPreview(); });
      el.querySelector('[data-search]')?.addEventListener('input', e => paintPeople(e.target.value.trim()));
      form.addEventListener('input', e => {
        if (e.target.name === 'tMin' || e.target.name === 'tSec') f('target').value = (Number(f('tMin').value) || 0) * 60 + Math.min(59, Number(f('tSec').value) || 0) || '';
        if (e.target.name === 'days') el.querySelectorAll('[data-days]').forEach(c => c.classList.toggle('on', c.dataset.days === e.target.value)); paintPreview(); });

      el.querySelector('[data-act=create]').onclick = async e => {
        const o = build();
        const btn = e.currentTarget;
        try {
          btn.disabled = true;
          if (classMode) await api.admin.challengeClass(o, f('cls').value, f('start').value);
          else await api.challenges.create(o, { inviteIds: f('who').value === 'pick' ? [...invite] : [], startOption: f('start').value });
          draft.clear(key);
          router.markDirty(false);
          stamp(btn);
          toast(classMode ? '부 전체에 챌린지를 걸었어요' : f('who').value === 'pick' ? `챌린지 시작! ${invite.size}명에게 걸었어요` : '챌린지 시작!');
          changed();
          setTimeout(() => router.back(), 700);
        } catch (er) { btn.disabled = false; err.textContent = er.message; }
      };

      api.members.list({ status: 'approved' }).then(ms => { members = ms; paintPeople(); });
      // 복원 상태 반영
      if (saved) {
        segMode.set(f('mode').value || 'daily');
        segStart.set(f('start').value || 'today');
        if (segWho) { segWho.set(f('who').value || 'me'); show('.people-box', f('who').value === 'pick'); }
        paintEx(); paintGoal(); paintPreview();
        if (d.restored) toast('쓰던 내용을 불러왔어요');
      }
    },
  });

  router.register('challenge-detail', {
    tabbar: false,
    render(el, { partId }) {
      const paint = async () => {
        const all = await api.challenges.myParticipations();
        const x = all.find(m => m.part.id === partId);
        if (!x) { el.innerHTML = `${header({ title: '', back: true })}${emptyState('챌린지를 찾을 수 없어요')}`; el.querySelector('[data-act=back]').onclick = () => router.back(); return; }
        const t = todayKST();
        const end = lastDay(x.part, x.ch);
        const days = [];
        for (let d = x.part.startDate; d <= end && days.length < 100; d = addDays(d, 1)) days.push(d);
        const done = new Set(x.ch.mode === 'daily' ? completedDates(x.ch, x.entries) : x.entries.map(e => e.date));
        const r = await api.entries.range({ from: x.part.startDate, to: end > t ? t : end });
        const others = r.parts.filter(p => p.challengeId === x.ch.id && p.memberId !== state.me.id);
        el.innerHTML = `${header({ title: esc(x.ch.title || x.ch.exercise), back: true })}
          <section class="card ink"><p class="small muted">${catIcon(x.ch)} ${esc(categoryOf(x.ch.category)?.label || '')} · ${x.ch.mode === 'daily' ? '매일형' : '누적형'}</p>
            <h2 style="font-size:21px;margin:6px 0 12px">${esc(describe(x.ch))}</h2>
            <p class="small muted">${labelOf(x.part.startDate)} 시작 · ${labelOf(end)}까지${x.inviter ? ` · ${esc(x.inviter.nickname)}님이 건 챌린지` : ''}</p></section>
          <div class="card" style="margin-top:12px">${progressHTML(x)}</div>
          <div class="section-title"><h2>${x.ch.mode === 'daily' ? '날짜별 체크' : '기록한 날'}</h2></div>
          <div class="card flat"><div class="cal-grid" style="grid-template-columns:repeat(7,1fr)">${days.map(d => `<div class="cal-day ${done.has(d) ? 'mine-full' : ''} ${d === t ? 'today' : ''} ${d > t ? 'future' : ''}" title="${d}"><span class="n">${Number(d.slice(8))}</span>${x.ch.mode === 'total' && dayAmount(x.entries, d) ? `<span class="tiny" style="color:inherit">${dayAmount(x.entries, d)}</span>` : ''}</div>`).join('')}</div></div>
          ${others.length && x.ch.mode === 'total' ? `<div class="section-title"><h2>함께 채운 양</h2><span class="small muted">모두 합쳐서 목표를 채워요</span></div><div class="card flat" style="padding:4px 14px">${[{ memberId: state.me.id, me: true, es: x.entries }, ...others.filter(p => p.status === 'active').map(p => ({ memberId: p.memberId, es: (x.teamEntries || []).filter(e => e.participationId === p.id) }))].map(o => {
            const m = o.me ? state.me : r.members.find(mm => mm.id === o.memberId);
            const amt = o.es.reduce((t, e) => t + Number(e.amount || 0), 0);
            return m ? `<div class="rank-row">${profileLink(m, avatar(m.nickname, 30, m.avatarUrl))}<span class="grow">${profileLink(m, esc(m.nickname))}${o.me ? ' <span class="tiny faint">나</span>' : ''}</span><div style="width:80px" class="progress red"><i style="width:${Math.min(1, amt / x.ch.target) * 100}%"></i></div><span class="small" style="min-width:56px;text-align:right;font-weight:700">${fmtAmount(x.ch.unit, amt)}</span></div>` : '';
          }).join('')}</div>` : others.length ? `<div class="section-title"><h2>함께하는 사람</h2></div><div class="card flat" style="padding:4px 14px">${others.map(p => {
            const m = r.members.find(mm => mm.id === p.memberId);
            const pr = progressOf(x.ch, r.entries.filter(e => e.participationId === p.id));
            return m ? `<div class="rank-row">${profileLink(m, avatar(m.nickname, 30))}<span class="grow">${profileLink(m, esc(m.nickname))}</span><div style="width:90px" class="progress"><i style="width:${pr.ratio * 100}%"></i></div><span class="small" style="width:40px;text-align:right">${Math.round(pr.ratio * 100)}%</span></div>` : '';
          }).join('')}</div>` : ''}
          <div class="stack" style="margin-top:22px;gap:10px">
            ${t >= x.part.startDate && t <= end ? '<button class="btn primary block" data-act="rec">기록하기</button>' : x.part.startDate > t ? '<p class="muted small" style="text-align:center">내일 0시부터 기록할 수 있어요</p>' : ''}
            <button class="btn ghost block" data-act="leave" style="color:var(--crimson)">이 챌린지 그만두기</button></div>`;
        el.querySelector('[data-act=back]').onclick = () => router.back();
        el.querySelector('[data-act=rec]')?.addEventListener('click', () => openRecord({ partId }));
        el.querySelector('[data-act=leave]').onclick = async () => {
          if (!(await confirm({ title: '챌린지를 그만둘까요?', body: '이 챌린지의 내 기록이 지워져요.', ok: '그만두기', danger: true }))) return;
          try {
            await api.challenges.leave(partId);
            changed();
            toast('챌린지를 그만뒀어요');
            router.back();
          } catch (er) { toast(er.message); }
        };
        stagger(el.querySelectorAll('.card, .section-title'), { step: 40 });
      };
      bus.addEventListener('changed', paint);
      paint();
      return { cleanup: () => bus.removeEventListener('changed', paint) };
    },
  });
}
