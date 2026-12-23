// 커뮤니티: 사진 인증 + 운동 기록 피드(기록하기·챌린지 완료가 저절로 올라옴) · 기록 고치기 · 글 상세(댓글) · 사진 모아보기 · 알림
import { DIVISIONS, workoutKind, workoutSummary, partText, fmtAmount } from '../core/catalog.js';
import { api } from '../data/api.js';
import { router } from '../ui/router.js';
import { sheet, toast, confirm, pop, stagger, overlay, burst, reduced } from '../ui/motion.js';
import { esc, on, avatar, header, emptyState, el as h, profileLink } from '../ui/dom.js';
import { draft } from '../ui/draft.js';
import { prepare, readable, MAX_PHOTOS } from '../ui/image.js';
import { cropImage } from '../ui/cropper.js';
import { relTime, canRecordOn } from '../core/dates.js';
import { state, isCoach } from '../state.js';
// 홈 화면과 똑같은 알림 아이콘(선 아이콘 + 안 읽은 알림 빨간 점)
const BELL = '<button class="icon-btn top-ic" data-act="notifs" aria-label="알림"><svg viewBox="0 0 24 24"><path d="M6 16.5V11a6 6 0 0 1 12 0v5.5l1.5 1.5h-15z"/><path d="M10 20.5a2 2 0 0 0 4 0"/></svg><span class="badge-dot nf-dot hidden"></span></button>';
import { bus, changed, openRecord } from './shared.js';

const CONSENT_KEY = 'horim:photo-consent-seen';

// 기록 한 줄: [🥋 품새] 40분 · 힘듦  /  [🔥 챌린지] 푸시업 · 오늘 몫 완료
function workHTML(p) {
  const w = p.workout;
  const k = w.kind === 'challenge' ? { icon: '🔥', label: '챌린지' } : workoutKind(w.kind) || { icon: '✨', label: '운동' };
  if (w.parts?.length) {   // 종목별 기록: 한 줄에 한 종목씩
    return `<div class="work-line"><span class="work-kind">${k.icon} ${k.label}</span><b>강도 ${w.intensity || 5}</b>${p.late ? '<span class="tiny faint">나중에 기록</span>' : ''}</div>
      <ul class="work-parts">${w.parts.map(x => `<li><span>${esc(x.name)}</span><b>${esc(partText(x))}</b></li>`).join('')}</ul>
      ${w.counted?.length ? `<p class="work-counted">🔥 ${w.counted.map(c => `${esc(c.title)} ${c.daily ? '오늘 완료' : `+${esc(fmtAmount(c.unit, Number(c.amount)))}`}`).join(' · ')}</p>` : ''}`;
  }
  return `<div class="work-line"><span class="work-kind">${k.icon} ${k.label}</span><b>${w.kind === 'challenge' ? `${esc(w.label)} · ` : ''}${esc(workoutSummary(w))}</b>${p.late ? '<span class="tiny faint">나중에 기록</span>' : ''}</div>`;
}

function postHTML(p, { full = false } = {}) {
  const n = p.photos.length;
  return `<article class="post" data-post="${p.id}">
    <div class="post-head">${profileLink(p.author, avatar(p.author.nickname, 38, p.author.avatarUrl))}<div class="grow"><p class="who">${profileLink(p.author, esc(p.author.nickname))} ${p.author.role === 'coach' ? '<span class="tag navy">사범</span>' : `<span class="tag">${esc(p.author.cls)}</span>`}</p>
      <p class="tiny muted">${relTime(p.createdAt)}</p></div><button class="icon-btn" data-menu aria-label="더보기" style="font-size:18px">⋯</button></div>
    ${p.workout ? workHTML(p) : ''}
    ${p.challengeTag ? `<div class="ch-tag">🔥 ${esc(p.challengeTag.title)}${p.challengeTag.day ? ` · ${esc(p.challengeTag.day)}일째` : ''}</div>` : ''}
    ${p.text ? `<p class="post-text">${esc(full ? p.text : p.text.length > 240 ? p.text.slice(0, 240) + '…' : p.text)}</p>` : ''}
    ${n ? `<div class="post-photos n${n}">${p.photos.map((u, i) => `<button data-photo="${i}"><img src="${u}" data-pid="${p.id}" data-i="${i}" alt="인증 사진 ${i + 1}" loading="lazy"></button>`).join('')}</div>` : ''}
    <div class="post-actions"><button data-cheer class="${p.cheered ? 'on' : ''}" aria-label="응원"><span class="em">👊</span><span class="cnt">${p.cheers || ''}</span> 파이팅</button>
      <button data-comments aria-label="댓글"><span class="em">💬</span>${p.comments || ''}</button></div></article>`;
}

// 사진 전체 화면으로 넘겨 보기
export function openViewer(urls, index = 0, pid = '', from = null) {
  const root = document.getElementById('sheet-root');
  const v = h(`<div class="viewer" role="dialog" aria-label="사진 보기"><button class="icon-btn" aria-label="닫기">✕</button>
    <div class="viewer-track">${urls.map((u, i) => `<img src="${u}" data-pid="${pid}" data-i="${i}" alt="">`).join('')}</div></div>`);
  root.append(v);
  const track = v.querySelector('.viewer-track');
  requestAnimationFrame(() => { track.scrollLeft = track.clientWidth * index; });
  // 누른 사진 자리에서 그대로 펼쳐진다
  const r = from?.getBoundingClientRect();
  if (r && !reduced()) {
    v.style.transformOrigin = `${r.left + r.width / 2}px ${r.top + r.height / 2}px`;
    v.animate([{ opacity: 0, transform: `scale(${Math.max(.15, r.width / innerWidth)})` }, { opacity: 1, transform: 'none' }], { duration: 300, easing: 'cubic-bezier(.22,1,.36,1)' });
  } else v.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 200 });
  let closed = false;
  const id = `viewer-${Date.now()}`;
  const close = async (fromBack = false) => {
    if (closed) return; closed = true;
    if (!fromBack) overlay.closed(id);
    await v.animate([{ opacity: 1 }, { opacity: 0, transform: r ? `scale(${Math.max(.15, r.width / innerWidth)})` : 'scale(.97)' }], { duration: 220, easing: 'cubic-bezier(.4,0,1,1)', fill: 'forwards' }).finished;
    v.remove();
  };
  overlay.open(id, () => close(true));
  v.querySelector('.icon-btn').onclick = () => close();
}
const cheering = new Set();   // 글마다 한 번에 하나씩만 보낸다(빠른 연타로 순서가 꼬이지 않게)
function bindPostList(root, getPosts, refresh) {
  const cheer = async (art, onlyOn = false) => {
    const b = art.querySelector('[data-cheer]');
    const p = getPosts().find(x => x.id === art.dataset.post);
    if (!p || cheering.has(p.id) || (onlyOn && p.cheered)) return;
    cheering.add(p.id);
    const paintCheer = () => { b.classList.toggle('on', p.cheered); b.querySelector('.cnt').textContent = p.cheers || ''; };
    p.cheered = !p.cheered;
    p.cheers += p.cheered ? 1 : -1;
    paintCheer();
    pop(b.querySelector('.em'));
    try { await api.posts.cheer(p.id, p.cheered); } catch (er) {
      p.cheered = !p.cheered; p.cheers += p.cheered ? 1 : -1; paintCheer();   // 실패하면 되돌림
      toast(er.message);
    } finally { cheering.delete(p.id); }
  };
  on(root, '[data-cheer]', 'click', (e, b) => cheer(b.closest('[data-post]')));
  on(root, '[data-comments]', 'click', (e, b) => router.go('post', { id: b.closest('[data-post]').dataset.post, focus: true }));
  on(root, '.post-text', 'click', (e, b) => router.go('post', { id: b.closest('[data-post]').dataset.post }));
  // 한 번 탭 = 크게 보기(누른 자리에서 펼쳐짐) · 두 번 탭 = 사진 위에서 👊 응원
  let tapTimer = 0, tapEl = null;
  on(root, '[data-photo]', 'click', (e, b) => {
    const art = b.closest('[data-post]');
    if (tapEl === b && tapTimer) {
      clearTimeout(tapTimer); tapTimer = 0; tapEl = null;
      burst(b); cheer(art, true);
      return;
    }
    tapEl = b;
    tapTimer = setTimeout(() => {
      tapTimer = 0; tapEl = null;
      const p = getPosts().find(x => x.id === art.dataset.post);
      if (p) openViewer(p.photos, Number(b.dataset.photo), p.id, b);
    }, 260);
  });
  on(root, '[data-menu]', 'click', (e, b) => {
    const p = getPosts().find(x => x.id === b.closest('[data-post]').dataset.post);
    postMenu(p, refresh);
  });
}

// 최근 7일 안의 내 운동 기록·챌린지 기록은 내용까지 고칠 수 있다(그보다 오래된 건 메모만)
export const canFixRecord = p => !!(p?.mine && p.workout && p.workDate && canRecordOn(p.workDate) && (p.workout.kind !== 'challenge' || p.entryId));
export function fixRecord(p) {
  return p.workout.kind === 'challenge' ? openRecord({ editEntry: { id: p.entryId } }) : openRecord({ editPost: p });
}

function postMenu(p, refresh) {
  const body = document.createElement('div');
  const fix = canFixRecord(p);
  body.innerHTML = `<div class="list">
    ${p.mine ? `<button class="menu-item plain" data-m="${fix ? 'fix' : 'edit'}">${fix ? '✏️ 기록 수정하기' : '✏️ 메모 고치기'}</button><button class="menu-item plain danger" data-m="del">🗑 지우기</button>` : '<button class="menu-item plain" data-m="report">🚩 신고하기</button>'}
    ${isCoach() && !p.mine ? '<button class="menu-item plain danger" data-m="hide">🙈 사범 권한으로 숨기기</button>' : ''}</div>`;
  const s = sheet({ content: body });
  on(body, '[data-m]', 'click', async (e, b) => {
    const m = b.dataset.m;
    s.close();
    try {
      if (m === 'fix') setTimeout(() => fixRecord(p), 260);   // 메뉴가 내려간 뒤 연다
      if (m === 'edit') router.go('compose', { editId: p.id, text: p.text });
      if (m === 'del' && await confirm({ title: '이 글을 지울까요?', body: '사진과 댓글도 함께 지워져요.', ok: '지우기', danger: true })) { await api.posts.remove(p.id); toast('지웠어요'); changed(); refresh?.(); }
      if (m === 'report' && await confirm({ title: '이 글을 신고할까요?', body: '사범님이 확인해요.', ok: '신고' })) { await api.posts.report(p.id); toast('신고했어요. 고마워요'); }
      if (m === 'hide' && await confirm({ title: '이 글을 숨길까요?', body: '모든 회원에게 안 보이게 돼요.', ok: '숨기기', danger: true })) { await api.admin.hidePost(p.id); toast('숨겼어요'); changed(); refresh?.(); }
    } catch (er) { toast(er.message); }
  });
}

// 사진 주소(서버 서명)는 1시간 뒤 만료된다. 오래 켜 둔 화면에서 사진이 깨지면 새 주소를 받아 다시 보여 준다.
let photoFix = false;
function fixExpiredPhotos() {
  if (photoFix) return;
  photoFix = true;
  document.addEventListener('error', async e => {
    const img = e.target;
    if (!(img instanceof HTMLImageElement) || !img.dataset.pid || img.dataset.retried) return;
    img.dataset.retried = '1';
    try {
      const p = await api.posts.get(img.dataset.pid);
      const u = p.photos[Number(img.dataset.i || 0)];
      if (u && u !== img.src) img.src = u;
    } catch { /* 지워진 글 */ }
  }, true);
  document.addEventListener('load', e => { if (e.target instanceof HTMLImageElement) { delete e.target.dataset.retried; e.target.classList.add('loaded'); } }, true);
}

export function registerCommunity() {
  fixExpiredPhotos();
  router.register('community', {
    render(el) {
      let filter = 'all';
      let posts = [];
      let proofs = [];
      let loading = false;
      let end = false;
      el.innerHTML = `${header({ title: '커뮤니티', right: BELL })}
        <div class="section-title" style="margin-top:4px"><h2>사진 인증</h2><button class="link" data-act="grid">전체 보기 ›</button></div>
        <div class="proof-strip"></div>
        <div class="section-title"><h2>운동 기록</h2><span class="small muted">기록하면 저절로 올라와요</span></div>
        <div class="chips scroll">${['all', ...DIVISIONS, 'coach'].map(f => `<button class="chip ${f === 'all' ? 'on' : ''}" data-f="${f}">${f === 'all' ? '전체' : f === 'coach' ? '지도진' : f}</button>`).join('')}</div>
        <button class="new-pill hidden" data-act="fresh">새 소식이 있어요 ↑</button>
        <div class="feed">${'<div class="post"><div class="row" style="gap:10px"><i class="skeleton" style="width:38px;height:38px;border-radius:50%"></i><div class="grow"><i class="skeleton" style="display:block;width:40%;height:12px"></i><i class="skeleton" style="display:block;width:24%;height:10px;margin-top:6px"></i></div></div><i class="skeleton" style="display:block;width:55%;height:22px;margin-top:12px"></i></div>'.repeat(3)}</div><div class="feed-more small muted" style="text-align:center;padding:16px"></div>
        <button class="fab fab-wide" data-act="write" aria-label="기록하기">＋ 기록</button>`;
      const $ = s => el.querySelector(s);
      const paintProofs = () => {
        $('.proof-strip').innerHTML = proofs.length ? proofs.map(p => `<button class="proof press" data-proof="${p.id}"><img src="${p.photos[0]}" data-pid="${p.id}" data-i="0" alt="" loading="lazy">
          <span class="cap">${avatar(p.author.nickname, 20)}${esc(p.author.nickname)}</span></button>`).join('')
          : '<div class="card flat" style="width:100%"><p class="small muted">기록할 때 사진을 붙이면 여기에 모여요 📸</p></div>';
        stagger($('.proof-strip').children, { y: 0, step: 40 });
      };
      const paintFeed = (append = []) => {
        if (!append.length) $('.feed').innerHTML = posts.length ? posts.map(p => postHTML(p)).join('') : emptyState('아직 기록이 없어요', '오른쪽 아래 ＋ 기록으로 오늘 운동을 남겨 보세요');
        else $('.feed').insertAdjacentHTML('beforeend', append.map(p => postHTML(p)).join(''));
        stagger(append.length ? [...$('.feed').children].slice(-append.length) : $('.feed').children);
        $('.feed-more').textContent = end ? (posts.length > 5 ? '여기까지예요' : '') : '';
      };
      const refresh = async () => {
        $('.new-pill').classList.add('hidden');
        api.notifs.list().then(ns => $('.nf-dot')?.classList.toggle('hidden', !ns.some(n => !n.read))).catch(() => {});
        try {
          const [ps, pr] = await Promise.all([api.posts.feed({ filter }), api.posts.photoFeed({ limit: 12 })]);
          posts = ps; proofs = pr;
        } catch (er) { toast(er.message); return; }
        end = posts.length < 20;
        paintProofs(); paintFeed();
      };
      // 다른 사람이 글을 올려도, 아래로 읽는 중이면 자리를 지키고 "새 소식" 버튼만 띄운다.
      const onChanged = () => {
        if (el.scrollTop < 200 || !posts.length) refresh();
        else $('.new-pill').classList.remove('hidden');
      };
      const more = async () => {
        if (loading || end || !posts.length) return;
        loading = true;
        $('.feed-more').textContent = '불러오는 중…';
        try {
          const next = await api.posts.feed({ filter, before: posts.at(-1).createdAt });
          end = next.length < 20;
          posts.push(...next);
          paintFeed(next);
        } catch {
          $('.feed-more').textContent = '더 불러오지 못했어요. 아래로 다시 내려 보세요';
        } finally { loading = false; }
      };
      el.addEventListener('scroll', () => { if (el.scrollTop + el.clientHeight > el.scrollHeight - 400) more(); }, { passive: true });
      on(el, '[data-f]', 'click', (e, b) => { filter = b.dataset.f; el.querySelectorAll('[data-f]').forEach(c => c.classList.toggle('on', c === b)); refresh(); });
      on(el, '[data-act]', 'click', (e, b) => {
        const a = b.dataset.act;
        if (a === 'write') openRecord();
        if (a === 'grid') router.go('photos');
        if (a === 'notifs') router.go('notifs');
        if (a === 'fresh') { el.scrollTo({ top: 0, behavior: 'smooth' }); refresh(); }
      });
      on(el, '[data-proof]', 'click', (e, b) => router.go('post', { id: b.dataset.proof }));
      bindPostList(el, () => posts, refresh);
      bus.addEventListener('changed', onChanged);
      refresh();
      return { refresh, cleanup: () => bus.removeEventListener('changed', onChanged) };
    },
  });

  router.register('compose', {
    tabbar: false,
    render(el, params) {
      const editId = params.editId || null;
      const key = editId ? `compose-edit-${editId}` : 'compose';
      const files = [];   // { file(원본), crop(맞춘 상태), blob(올릴 사진), url(미리보기) }
      el.innerHTML = `${header({ title: editId ? '메모 고치기' : '글쓰기', back: true, right: '<button class="btn primary small" data-act="post">올리기</button>' })}
        <form onsubmit="return false">
          ${params.tag ? `<div class="ch-tag" style="margin:0 0 10px">🔥 ${esc(params.tag.title)}${params.tag.day ? ` · ${esc(params.tag.day)}일째` : ''}</div>` : ''}
          <textarea class="input" name="text" maxlength="1000" placeholder="오늘 운동 어땠어요? 한 줄이어도 좋아요" style="min-height:140px"></textarea>
          ${editId ? '' : `<div class="thumbs"></div>
          <label class="add-photo press" aria-label="사진 추가">📷<input type="file" accept="image/*" multiple hidden></label>
          <p class="tiny faint" style="margin-top:8px">사진은 ${MAX_PHOTOS}장까지. 고를 때 비율과 위치를 맞출 수 있고, 올린 사진을 누르면 다시 맞출 수 있어요. 올릴 때 위치 정보는 자동으로 지워지고, 우리 도장 회원만 볼 수 있어요.<br>사진이 있으면 위쪽 '사진 인증'에도 보여요.</p>`}
        </form>`;
      const form = el.querySelector('form');
      const ta = form.elements.text;
      el.querySelector('[data-act=back]').onclick = () => router.back();
      const d = draft.bind(form, key, dirty => router.markDirty(dirty || files.length > 0));
      if (!d.restored && params.text) { ta.value = params.text; if (editId) router.markDirty(false); }
      if (d.restored) toast('쓰던 글을 불러왔어요');
      let finished = false;                 // 올린 뒤에는 임시 저장을 다시 쓰지 않는다
      let work = Promise.resolve();         // 사진 고르기·다시 맞추기가 끝나야 올린다
      const track = fn => (work = work.then(fn).catch(() => {}));
      const saveFiles = () => { if (!editId && !finished) return draft.putFiles(key, files.map(({ file, crop, blob }) => ({ file, crop, blob }))); };
      const paintThumbs = () => {
        const box = el.querySelector('.thumbs');
        if (!box) return;
        box.innerHTML = files.map((f, i) => `<div class="thumb press" data-edit="${i}" role="button" aria-label="사진 ${i + 1} 다시 맞추기"><img src="${f.url}" alt="">${f.file ? '<span class="crop-hint">맞추기</span>' : ''}<button type="button" data-rm="${i}" aria-label="빼기">✕</button></div>`).join('');
        el.querySelector('.add-photo').classList.toggle('hidden', files.length >= MAX_PHOTOS);
        router.markDirty(files.length > 0 || !!ta.value.trim());
      };
      if (!editId) {
        draft.getFiles(key).then(items => {
          if (!items.length || files.length) return;
          for (const it of items.slice(0, MAX_PHOTOS)) if (it.blob) files.push({ ...it, url: URL.createObjectURL(it.blob) });
          paintThumbs();
          if (!d.restored) toast('고르던 사진을 불러왔어요');
        });
      }
      const input = el.querySelector('input[type=file]');
      input?.addEventListener('change', () => track(async () => {
        const picked = [...input.files].slice(0, MAX_PHOTOS - files.length);
        input.value = '';
        if (!picked.length) return;
        if (!localStorage.getItem(CONSENT_KEY)) {
          const ok = await confirm({ title: '사진 올리기 전에', body: '다른 사람 얼굴이 나오면 그 사람에게 동의를 받았나요? 사진은 우리 도장 회원에게만 보여요.', ok: '네, 확인했어요', cancel: '다시 볼게요' });
          if (!ok) return;
          localStorage.setItem(CONSENT_KEY, '1');
        }
        for (let [i, f] of picked.entries()) {
          try { f = await readable(f, () => toast('고효율 사진을 바꾸는 중이에요…', 2500)); } catch (er) { toast(er.message); continue; }
          const crop = await cropImage(f, { step: picked.length > 1 ? `${i + 1}/${picked.length}` : '' });
          if (!crop) continue;
          try { const blob = await prepare(f, crop.rect); files.push({ file: f, crop, blob, url: URL.createObjectURL(blob) }); } catch { toast('이 사진은 올릴 수 없어요'); }
        }
        paintThumbs();
        await saveFiles();
        el.querySelectorAll('.thumb').forEach(t => t.animate([{ transform: 'scale(.8)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 260, easing: 'cubic-bezier(.22,1,.36,1)' }));
      }));
      on(el, '[data-rm]', 'click', (e, b) => { e.stopPropagation(); const [f] = files.splice(Number(b.dataset.rm), 1); URL.revokeObjectURL(f.url); paintThumbs(); saveFiles(); });
      on(el, '[data-edit]', 'click', (e, b) => {
        if (e.target.closest('[data-rm]')) return;
        const f = files[Number(b.dataset.edit)];
        if (!f?.file) return;
        track(async () => {
          const crop = await cropImage(f.file, { prev: f.crop });
          if (!crop) return;
          try {
            const blob = await prepare(f.file, crop.rect);
            URL.revokeObjectURL(f.url);
            Object.assign(f, { crop, blob, url: URL.createObjectURL(blob) });
            paintThumbs(); await saveFiles();
          } catch { toast('이 사진은 올릴 수 없어요'); }
        });
      });
      el.querySelector('[data-act=post]').onclick = async e => {
        const btn = e.currentTarget;
        btn.disabled = true;
        await work;   // 사진 처리가 끝난 뒤의 상태로 올린다
        const text = ta.value.trim();
        if (!text && !files.length) { btn.disabled = false; return toast('글이나 사진을 넣어 주세요'); }
        try {
          btn.textContent = '올리는 중…';
          if (editId) await api.posts.update(editId, { text });
          else await api.posts.create({ text, photos: files.map(f => f.blob), challengeTag: params.tag || null });
          finished = true;
          draft.clear(key);
          router.markDirty(false);
          toast(editId ? '고쳤어요' : files.length ? '사진 인증 완료! 🐯' : '올렸어요');
          changed();
          router.back();
        } catch (er) { btn.disabled = false; btn.textContent = '올리기'; toast(er.message); }
      };
      setTimeout(() => ta.focus(), 350);
      return { cleanup: () => files.forEach(f => URL.revokeObjectURL(f.url)) };
    },
  });

  router.register('post', {
    tabbar: false,
    render(el, { id, focus }) {
      let post = null;
      const ckey = `comment-${id}`;
      const paint = async () => {
        try { post = await api.posts.get(id); } catch {
          el.innerHTML = `${header({ title: '', back: true })}${emptyState('글을 찾을 수 없어요')}`;
          el.querySelector('[data-act=back]').onclick = () => router.back();
          return;
        }
        const cs = await api.posts.comments(id);
        el.innerHTML = `${header({ title: '글', back: true })}${postHTML(post, { full: true })}
          <div class="comments">${cs.map(c => `<div class="comment">${profileLink(c.author, avatar(c.author.nickname, 30, c.author.avatarUrl))}<div class="grow"><p class="small">${profileLink(c.author, `<b>${esc(c.author.nickname)}</b>`)} <span class="tiny faint">${relTime(c.createdAt)}</span></p><p>${esc(c.text)}</p></div>
            ${c.memberId === state.me.id || isCoach() ? `<button class="icon-btn" data-rmc="${c.id}" aria-label="댓글 지우기" style="font-size:14px">✕</button>` : ''}</div>`).join('') || '<p class="small muted" style="padding:14px 0">첫 댓글로 응원해 주세요!</p>'}</div>
          <div class="comment-box"><input class="input" maxlength="300" placeholder="응원 한마디" data-c><button class="btn primary" data-send>보내기</button></div>`;
        el.querySelector('[data-act=back]').onclick = () => router.back();
        const inp = el.querySelector('[data-c]');
        inp.value = draft.get(ckey)?.c || '';   // 쓰던 댓글은 임시 저장
        router.markDirty(!!inp.value.trim());
        inp.addEventListener('input', () => {
          const t = inp.value;
          if (t.trim()) draft.set(ckey, { c: t }); else draft.clear(ckey);
          router.markDirty(!!t.trim());
        });
        if (focus) setTimeout(() => inp.focus(), 350);
        focus = false;
      };
      on(el, '[data-send]', 'click', async () => {
        const inp = el.querySelector('[data-c]');
        if (!inp.value.trim()) return;
        try { await api.posts.comment(id, inp.value); draft.clear(ckey); router.markDirty(false); await paint(); el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' }); } catch (er) { toast(er.message); }
      });
      on(el, '[data-rmc]', 'click', async (e, b) => {
        if (!(await confirm({ title: '댓글을 지울까요?', ok: '지우기', danger: true }))) return;
        try { await api.posts.removeComment(b.dataset.rmc); paint(); } catch (er) { toast(er.message); }
      });
      bindPostList(el, () => (post ? [post] : []), () => router.back());
      paint();
      return { refresh: paint };   // 글을 고치고 돌아오면 새 내용으로
    },
  });

  router.register('photos', {
    tabbar: false,
    render(el) {
      el.innerHTML = `${header({ title: '사진 인증 모아보기', back: true })}<div class="photo-grid"></div>`;
      el.querySelector('[data-act=back]').onclick = () => router.back();
      api.posts.photoFeed({ limit: 120 }).then(ps => {
        const g = el.querySelector('.photo-grid');
        g.innerHTML = ps.length ? ps.map(p => `<button data-id="${p.id}"><img src="${p.photos[0]}" data-pid="${p.id}" data-i="0" alt="${esc(p.author.nickname)}의 인증" loading="lazy"></button>`).join('') : emptyState('아직 사진 인증이 없어요');
        stagger(g.children, { step: 15, max: 30 });
      });
      on(el, '[data-id]', 'click', (e, b) => router.go('post', { id: b.dataset.id }));
    },
  });

  router.register('notifs', {
    tabbar: false,
    render(el) {
      el.innerHTML = `${header({ title: '알림', back: true, right: '<button class="link" data-act="nset">설정</button>' })}<div class="card flat list nlist" style="padding:4px 14px"></div>`;
      el.querySelector('[data-act=back]').onclick = () => router.back();
      api.notifs.list().then(ns => {
        const txt = { cheer: '님이 내 글을 응원했어요 👊', comment: '님이 댓글을 남겼어요 💬', invite: '님이 챌린지를 걸었어요 🥋', pcheer: '님이 나를 응원했어요 🔥', guest: '님이 내 프로필에 한 줄을 남겼어요 ✍️', partner: '님이 같이 하는 챌린지를 기록했어요 🔥' };
        el.querySelector('.nlist').innerHTML = ns.length ? ns.map(n => `<button class="list-item" data-kind="${n.kind}" data-ref="${n.refId}" style="width:100%;text-align:left;${n.read ? '' : 'font-weight:700'}">${avatar(n.from?.nickname || '?', 34)}
          <div class="grow"><p class="small">${esc(n.from?.nickname || '누군가')}${txt[n.kind] || ''}</p><p class="tiny faint">${relTime(n.createdAt)}</p></div>${n.read ? '' : '<span class="badge-dot" style="position:static"></span>'}</button>`).join('')
          : emptyState('새 알림이 없어요');
        stagger(el.querySelector('.nlist').children);
        api.notifs.markRead();
      });
      on(el, '[data-act=nset]', 'click', () => router.go('notif-settings'));
      on(el, '[data-kind]', 'click', async (e, b) => {
        if (b.dataset.kind === 'invite') router.tab('challenge');
        else if (b.dataset.kind === 'partner') {   // 그 챌린지의 내 화면으로(이미 끝났거나 나갔으면 챌린지 탭)
          const mine = (await api.challenges.myParticipations().catch(() => [])).find(x => x.ch.id === b.dataset.ref);
          if (mine) router.go('challenge-detail', { partId: mine.part.id }); else router.tab('challenge');
        }
        else if (b.dataset.kind === 'pcheer' || b.dataset.kind === 'guest') router.go('profile', { id: state.me.id });
        else router.go('post', { id: b.dataset.ref });
      });
    },
  });
}

