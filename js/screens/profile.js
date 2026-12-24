// 다른 사람 프로필: 얼굴·띠·숫자(연속 기록·이번 주·받은 응원) · 🔥 응원하기(하루 한 번) · ✍️ 한 줄 남기기(글 + 사진 한 장)
// · 진행 중인 챌린지(같이 하는 챌린지는 '함께 하는 중') · 최근 기록. 이름이나 얼굴을 누르면 어디서든 열린다(data-profile).
import { api } from '../data/api.js';
import { router } from '../ui/router.js';
import { sheet, toast, confirm, countUp, stagger, pop, burst, busy, shake } from '../ui/motion.js';
import { esc, on, avatar, header, emptyState, profileLink } from '../ui/dom.js';
import { prepare, readable } from '../ui/image.js';
import { cropImage } from '../ui/cropper.js';
import { todayKST, addDays, weekRange, relTime, daysBetween } from '../core/dates.js';
import { goalText, workoutKind, workoutSummary, fmtAmount } from '../core/catalog.js';
import { streakOf, activeDatesByMember, seedFor } from '../core/scoring.js';
import { state } from '../state.js';
import { bus, catIcon, progressHTML, lastDay, isActiveOn } from './shared.js';
import { openViewer } from './community.js';
import { draft } from '../ui/draft.js';

const GUEST_MAX = 100;
const CONSENT_KEY = 'horim:photo-consent-seen';

// 이름·얼굴 어디든 data-profile="회원 id"(dom.js 의 profileLink)를 붙이면 누를 때 프로필이 열린다(감싸는 버튼의 다른 동작보다 먼저).
let linked = false;
function linkProfiles() {
  if (linked) return;
  linked = true;
  const open = (e, t) => {
    e.preventDefault(); e.stopPropagation();
    const id = t.dataset.profile;
    const top = router.current().stack.at(-1);
    if (top?.id === 'profile' && top.params?.id === id) return;   // 지금 보고 있는 프로필이면 그대로
    router.go('profile', { id });
  };
  document.addEventListener('click', e => { const t = e.target.closest?.('[data-profile]'); if (t) open(e, t); }, true);
  document.addEventListener('keydown', e => { if (e.key !== 'Enter') return; const t = e.target.closest?.('[data-profile]'); if (t) open(e, t); }, true);
}

function workLine(p) {
  const w = p.workout;
  const k = w.kind === 'challenge' ? { icon: '🔥', label: '챌린지' } : workoutKind(w.kind) || { icon: '✨', label: '운동' };
  return `<button class="list-item pf-rec" data-post="${p.id}"><span style="font-size:20px">${k.icon}</span>
    <div class="grow"><p style="font-weight:700">${w.kind === 'challenge' ? `${esc(w.label)} · ` : `${k.label} · `}${esc(workoutSummary(w))}</p>
    <p class="tiny muted">${relTime(p.createdAt)}${p.cheers ? ` · 👊 ${p.cheers}` : ''}${p.comments ? ` · 💬 ${p.comments}` : ''}</p></div>
    ${p.photos[0] ? `<img class="pf-rec-ph" src="${p.photos[0]}" data-pid="${p.id}" data-i="0" alt="" loading="lazy">` : '<span class="faint">›</span>'}</button>`;
}

function guestHTML(g) {
  return `<div class="pf-guest" data-g="${g.id}">${profileLink(g.author, avatar(g.author.nickname, 34, g.author.avatarUrl))}
    <div class="grow"><p class="small">${profileLink(g.author, `<b>${esc(g.author.nickname)}</b>`)} <span class="tiny faint">${relTime(g.createdAt)}</span></p>
      <p class="pf-guest-text">${esc(g.text)}</p>
      ${g.photo ? `<button class="pf-guest-ph" data-gph="${g.id}"><img src="${g.photo}" alt="${esc(g.author.nickname)}님이 남긴 사진" loading="lazy"></button>` : ''}</div>
    ${g.canRemove ? `<button class="icon-btn" data-rmg="${g.id}" aria-label="지우기" style="font-size:14px">✕</button>` : ''}</div>`;
}

// ── 한 줄 남기기 시트: 100자 + 사진 한 장(사진 맞추기 거침)
let writing = false;   // 한 줄 남기기 창은 한 번에 하나만(복원 경로가 둘이어도 겹쳐 열리지 않게)
function openWrite(member, onDone) {
  if (writing) return;
  writing = true;
  let photo = null;   // { file, crop, blob, url }
  const key = `guest:${member.id}`;   // 쓰던 한 줄은 사람마다 따로 보관
  let finished = false;
  const body = document.createElement('div');
  body.innerHTML = `<p class="small muted" style="margin-bottom:10px">${esc(member.nickname)}님에게 하고 싶은 말을 남겨요. 프로필에 보여요.</p>
    <textarea class="input pf-ta" maxlength="${GUEST_MAX}" rows="3" placeholder="예: 오늘 턴차기 진짜 멋졌어! 내일도 같이 하자 🔥"></textarea>
    <div class="row between" style="margin-top:6px"><div class="pf-ph-slot"></div><span class="tiny faint pf-count">0/${GUEST_MAX}</span></div>
    <button class="btn primary block" data-act="send" style="margin-top:14px">남기기</button>`;
  const ta = body.querySelector('textarea');
  const hasContent = () => !!(ta.value.trim() || photo);
  const s = sheet({ title: '✍️ 한 줄 남기기', content: body, onClose: () => {
    writing = false;
    draft.closed(openTok);
    if (!finished && hasContent()) toast('쓰던 한 줄은 저장해 뒀어요. 다시 열면 이어서 쓸 수 있어요');
  } });
  const openTok = draft.opened({ type: 'guest', id: member.id, key });
  const persist = () => {
    if (finished) return;
    if (hasContent()) draft.set(key, { t: ta.value, at: Date.now() }); else draft.clear(key);
    if (photo) draft.putFiles(key, [{ file: photo.file, crop: photo.crop, blob: photo.blob }]); else draft.putFiles(key, []);
  };
  const slot = body.querySelector('.pf-ph-slot');
  const paintPhoto = () => {
    slot.innerHTML = photo
      ? `<div class="thumb"><img src="${photo.url}" alt=""><button type="button" data-rmph aria-label="사진 빼기">✕</button></div>`
      : '<label class="add-photo press pf-add" aria-label="사진 넣기">📷<input type="file" accept="image/*" hidden></label>';
  };
  const count = () => { body.querySelector('.pf-count').textContent = `${ta.value.length}/${GUEST_MAX}`; };
  const saved = draft.get(key);
  if (saved?.t) { ta.value = saved.t.slice(0, GUEST_MAX); count(); }
  draft.getFiles(key).then(([it]) => { if (it?.blob && !photo) { photo = { ...it, url: URL.createObjectURL(it.blob) }; paintPhoto(); } });
  if (saved) toast('쓰던 한 줄을 불러왔어요');
  paintPhoto();
  ta.addEventListener('input', () => { count(); persist(); });
  setTimeout(() => ta.focus(), 300);
  on(body, '[data-rmph]', 'click', () => { URL.revokeObjectURL(photo.url); photo = null; paintPhoto(); persist(); });
  body.addEventListener('change', async e => {
    if (e.target.type !== 'file') return;
    let f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    if (!localStorage.getItem(CONSENT_KEY)) {
      const ok = await confirm({ title: '사진 올리기 전에', body: '다른 사람 얼굴이 나오면 그 사람에게 동의를 받았나요? 사진은 우리 도장 회원에게만 보여요.', ok: '네, 확인했어요', cancel: '다시 볼게요' });
      if (!ok) return;
      localStorage.setItem(CONSENT_KEY, '1');
    }
    try { f = await readable(f, () => toast('고효율 사진을 바꾸는 중이에요…', 2500)); } catch (er) { return toast(er.message); }
    const crop = await cropImage(f);
    if (!crop) return;
    try { const blob = await prepare(f, crop.rect); photo = { file: f, crop, blob, url: URL.createObjectURL(blob) }; paintPhoto(); persist(); } catch { toast('이 사진은 쓸 수 없어요'); }
  });
  on(body, '[data-act=send]', 'click', async (e, btn) => {
    const text = ta.value.trim();
    if (!text) { shake(ta); return toast('한 줄을 적어 주세요'); }
    try {
      busy(btn);
      await api.profiles.write(member.id, { text, photo: photo?.blob || null });
      finished = true;
      draft.clear(key);
      if (photo) URL.revokeObjectURL(photo.url);
      s.close();
      toast(`${member.nickname}님에게 남겼어요 ✍️`);
      onDone?.();
    } catch (er) { busy(btn, false); shake(btn); toast(er.message); }
  });
}

export function registerProfile() {
  linkProfiles();
  // 이미 그 프로필이 떠 있으면(새로고침으로 화면이 복원됨) 같은 화면에서 열고, 아니면 프로필로 가서 연다
  draft.onResume('guest', ({ id }) => {
    const top = router.current().stack.at(-1);
    if (top?.id === 'profile' && top.params?.id === id) dispatchEvent(new CustomEvent('horim:guest-write', { detail: id }));
    else router.go('profile', { id, write: true });
  });
  router.register('profile', {
    tabbar: false,
    render(el, { id, write }) {
      const self = id === state.me?.id;
      el.innerHTML = `${header({ title: self ? '내 프로필' : '프로필', back: true })}<div class="pf"></div>`;
      el.querySelector('[data-act=back]').onclick = () => router.back();
      const root = el.querySelector('.pf');
      let prof = null;
      // 화면이 아직 불러오는 중이면 다 불러온 뒤에 연다
      const onResumeWrite = e => { if (e.detail !== id) return; if (!prof) { write = true; return; } if (!prof.pending) openWrite(prof.member, refresh); };
      addEventListener('horim:guest-write', onResumeWrite);
      let cheering = false;

      const paint = (r, mine, posts) => {
        const m = prof.member;
        const t = todayKST();
        const dates = activeDatesByMember(r.challenges, r.parts.filter(p => p.memberId === id), r.entries).get(id) || [];
        const wk = weekRange(t);
        const weekDays = new Set(dates.filter(d => d >= wk.from && d <= t)).size;
        const streak = streakOf(dates, t, seedFor(r.seeds, id)).current;
        const chById = new Map(r.challenges.map(c => [c.id, c]));
        const myCh = new Map(mine.filter(x => x.part.status === 'active').map(x => [x.ch.id, x.part.id]));
        const running = r.parts.filter(p => p.memberId === id && chById.has(p.challengeId))
          .map(p => ({ part: p, ch: chById.get(p.challengeId), entries: r.entries.filter(e => e.participationId === p.id) }))
          .filter(x => x.part.startDate && x.part.startDate <= t && t <= lastDay(x.part, x.ch))
          .sort((a, b) => myCh.has(b.ch.id) - myCh.has(a.ch.id));
        const doneToday = running.some(x => isActiveOn(x.part, x.ch, t) && x.entries.some(e => e.date === t)) || posts.some(p => todayKST(new Date(p.createdAt)) === t);

        root.innerHTML = `
          <section class="pf-head">
            <button class="pf-face" data-act="face" aria-label="프로필 사진 크게 보기">${avatar(m.nickname, 88, m.avatarUrl)}${doneToday ? '<span class="pf-today" title="오늘 운동했어요">🔥</span>' : ''}</button>
            <h2>${esc(m.nickname)} ${m.role === 'coach' ? '<span class="tag navy">사범</span>' : `<span class="tag">${esc(m.cls)}</span>`}</h2>
            <p class="small muted">${esc(m.grade)}${m.rank ? ` · ${esc(m.rank)}` : ''}${doneToday ? ' · <b class="accent">오늘 운동 완료</b>' : ''}</p>
            <div class="pf-actions">${self
              ? '<button class="btn ghost" data-act="edit">내 정보 고치기</button><button class="btn ghost" data-act="status">내 현황 보기</button>'
              : prof.pending ? `<p class="small muted pf-pending">🔧 응원하기 · 한 줄 남기기는 사범님이 서버 업데이트를 마치면 쓸 수 있어요</p>`
              : `<button class="btn ${prof.cheers.mine ? 'done' : 'primary'} pf-cheer" data-act="cheer" ${prof.cheers.mine ? 'aria-pressed="true"' : ''}><span class="em">🔥</span><span class="lbl">${prof.cheers.mine ? '오늘 응원했어요' : '응원하기'}</span></button>
                 <button class="btn ghost" data-act="write">✍️ 한 줄 남기기</button>`}</div>
          </section>
          <section class="card ms-card"><div class="ms-stats">
            <div><span>연속 기록</span><b><i data-n="${streak}">0</i>일</b></div>
            <div><span>이번 주 완료</span><b><i data-n="${weekDays}">0</i>일</b></div>
            <div><span>받은 응원</span><b class="pf-total"><i data-n="${prof.cheers.total}">0</i>번</b></div>
          </div></section>
          ${prof.run ? `<section class="card ms-card pf-run" aria-label="러닝 거리" style="margin-top:10px"><p class="small" style="padding-top:12px"><b>🏃 러닝 거리</b> <span class="tiny faint">러닝 · 트레드밀 · 걷기 모두 합쳐요</span></p><div class="ms-stats">
            ${[['이번 주', 'week'], ['이번 달', 'month'], ['전체', 'total']].map(([l, k]) => `<div><span>${l}</span><b>${fmtAmount('km', prof.run[k])}</b></div>`).join('')}
          </div></section>` : ''}

          <div class="section-title"><h2>진행 중인 챌린지 <span class="accent-num">${running.length}</span></h2></div>
          <div class="stack" style="gap:10px">${running.length ? running.map(x => {
            const left = daysBetween(t, lastDay(x.part, x.ch));
            const shared = myCh.get(x.ch.id);
            return `<${shared ? `button class="card ms-ch press" data-part="${shared}"` : 'div class="card ms-ch"'}>
              <div class="row" style="gap:10px"><div class="grow"><p class="small"><b>${catIcon(x.ch)} ${esc(goalText(x.ch))}</b></p>
                ${shared && !self ? '<p class="tiny pf-together">🤝 나도 함께 하는 중</p>' : ''}</div><span class="dday">${left === 0 ? 'D-DAY' : `D-${left}`}</span></div>
              <div style="margin-top:10px">${progressHTML(x)}</div></${shared ? 'button' : 'div'}>`;
          }).join('') : `<div class="card flat">${emptyState('진행 중인 챌린지가 없어요')}</div>`}</div>

          <div class="section-title"><h2>한 줄 응원 <span class="accent-num">${prof.guest.length}</span></h2>${self || prof.pending ? '' : '<button class="link" data-act="write">남기기 ›</button>'}</div>
          <div class="card flat pf-guests">${prof.guest.length ? prof.guest.map(guestHTML).join('')
            : `<p class="small muted" style="padding:14px 4px">${prof.pending ? '서버 업데이트가 끝나면 여기에 한 줄 응원이 모여요.' : self ? '아직 받은 한 줄이 없어요.' : `${esc(m.nickname)}님에게 첫 한 줄을 남겨 보세요!`}</p>`}</div>

          <div class="section-title"><h2>최근 기록</h2></div>
          <div class="card flat" style="padding:4px 14px">${posts.length ? posts.map(workLine).join('') : '<p class="small muted" style="padding:10px 0">아직 기록이 없어요</p>'}</div>`;
        root.querySelectorAll('[data-n]').forEach(i => countUp(i, 0, Number(i.dataset.n), 600));
        stagger(root.children, { step: 18 });
      };

      async function refresh() {
        const t = todayKST();
        try {
          const [p, r, mine, posts] = await Promise.all([
            api.profiles.get(id), api.entries.range({ from: addDays(t, -40), to: t }), api.challenges.myParticipations(), api.posts.byMember(id, { limit: 10 }),
          ]);
          prof = p;
          paint(r, mine, posts);
          if (write && !self && !p.pending && draft.has(`guest:${id}`)) { write = false; openWrite(p.member, refresh); }   // 앱이 꺼졌다 켜지면 쓰던 한 줄 다시 열기
        } catch (e) {
          if (!prof) { root.innerHTML = emptyState(e.message || '프로필을 불러오지 못했어요'); return; }
          toast(navigator.onLine === false ? '인터넷 연결을 확인해 주세요' : e.message);
        }
      }

      on(el, '[data-act]', 'click', async (e, b) => {
        const a = b.dataset.act;
        if (a === 'edit') router.go('settings-profile');
        else if (a === 'status') router.go('my-status');
        else if (a === 'write') openWrite(prof.member, refresh);
        else if (a === 'face' && prof?.member.avatarUrl) openViewer([prof.member.avatarUrl], 0, '', b);
        else if (a === 'cheer') {
          if (cheering) return;
          if (prof.cheers.mine) { toast('응원은 하루에 한 번이에요. 내일 또 응원해 주세요!'); return; }
          cheering = true;
          burst(root.querySelector('.pf-face'), '🔥');
          pop(b.querySelector('.em'));
          try {
            const r = await api.profiles.cheer(id);
            prof.cheers = { total: r.total, mine: true };
            b.classList.replace('primary', 'done');
            b.querySelector('.lbl').textContent = '오늘 응원했어요';
            const tot = root.querySelector('.pf-total i');
            countUp(tot, Number(tot.textContent) || 0, r.total, 500);
            toast(`${prof.member.nickname}님을 응원했어요 🔥`);
          } catch (er) { toast(er.message); } finally { cheering = false; }
        }
      });
      on(el, '[data-rmg]', 'click', async (e, b) => {
        if (!(await confirm({ title: '이 한 줄을 지울까요?', body: '사진도 함께 지워져요.', ok: '지우기', danger: true }))) return;
        try { await api.profiles.remove(b.dataset.rmg); toast('지웠어요'); refresh(); } catch (er) { toast(er.message); }
      });
      on(el, '[data-gph]', 'click', (e, b) => {
        const g = prof.guest.find(x => x.id === b.dataset.gph);
        if (g?.photo) openViewer([g.photo], 0, '', b);
      });
      on(el, '[data-post]', 'click', (e, b) => router.go('post', { id: b.dataset.post }));
      on(el, '[data-part]', 'click', (e, b) => router.go('challenge-detail', { partId: b.dataset.part }));
      bus.addEventListener('changed', refresh);
      refresh();
      return { refresh, cleanup: () => { bus.removeEventListener('changed', refresh); removeEventListener('horim:guest-write', onResumeWrite); } };
    },
  });
}
