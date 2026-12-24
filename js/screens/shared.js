// 여러 화면이 함께 쓰는 데이터 가공 · 시트(기록하기, 초대 수락).
import { api } from '../data/api.js';
import { router } from '../ui/router.js';
import { sheet, stamp, toast, spring, shake, busy, drawCheck } from '../ui/motion.js';
import { esc, on, avatar } from '../ui/dom.js';
import { todayKST, addDays, backfillChoices, canRecordOn, labelOf, recordDate } from '../core/dates.js';
import { describe, goalText, dailyAmount, fmtAmount, categoryOf, WORKOUT_KINDS, workoutKind, intensityColor, INTENSITY_MAX, INTENSITY_MID, itemsFor, MAX_ITEMS, recordUnits, partUnits, normParts, partsTotal, workParts, sameExercise } from '../core/catalog.js';
import { prepare, readable, MAX_PHOTOS } from '../ui/image.js';
import { cropImage } from '../ui/cropper.js';
import { createMyExercises } from '../core/myex.js';
import { draft } from '../ui/draft.js';
import { packLast, unpackLast, linkPreview, LAST_REC_KEY } from '../core/quick.js';

// 기록하기의 '내가 추가한 운동': 여기서 추가한 것 + 챌린지에서 추가한 같은 종류의 운동
const MY_FROM_CHALLENGE = { fitness: ['body', 'gym'], etc: ['wod'], run: ['wod'], kick: ['tkd'], poomsae: ['tkd'], kyorugi: ['tkd'] };
const myRec = createMyExercises(localStorage);
const myListFor = kind => [...myRec.list(`rec:${kind}`), ...(MY_FROM_CHALLENGE[kind] || []).flatMap(c => myRec.list(c))];
const myItemsFor = kind => [...new Set(myListFor(kind).map(x => x.name))];
const myUnitsFor = kind => Object.fromEntries(myListFor(kind).map(x => [x.name, x.unit]));
const UNIT_WORD = { reps: '횟수', sec: '시간', km: '거리', kg: '무게' };
import { completedDates, progressOf, isDayComplete } from '../core/scoring.js';
import { state } from '../state.js';

export const bus = new EventTarget();
export const changed = () => bus.dispatchEvent(new Event('changed'));

// 기간은 사람마다 "시작한 날부터 days일" (늦게 수락해도 내 기간은 온전히, 남의 기한은 그대로).
export function lastDay(part, ch) {
  if (!part.startDate) return null;
  return addDays(part.startDate, ch.days - 1);
}

export function isActiveOn(part, ch, date) {
  if (part.status !== 'active' || !part.startDate) return false;
  return date >= part.startDate && date <= lastDay(part, ch);
}

// 진행률: 누적형은 함께 하는 사람들 기록을 합친 값(teamEntries), 매일형은 내 기록
export const teamProgress = x => progressOf(x.ch, x.ch.mode === 'total' && x.teamEntries ? x.teamEntries : x.entries);

export function isFinished(x, today = todayKST()) {
  const { part, ch, entries } = x;
  if (part.status !== 'active') return false;
  if (ch.mode === 'total' && teamProgress(x).ratio >= 1) return true;
  if (ch.mode === 'daily' && completedDates(ch, entries).length >= ch.days) return true;
  return today > lastDay(part, ch);
}

export function dayAmount(entries, date) {
  return entries.filter(e => e.date === date).reduce((s, e) => s + Number(e.amount), 0);
}

export function doneOn(x, date) {
  const { ch, entries } = x;
  if (ch.mode === 'daily') return isDayComplete(ch, dayAmount(entries, date));
  return teamProgress(x).ratio >= 1 || dayAmount(entries, date) > 0;
}

export function catIcon(ch) { return categoryOf(ch.category)?.icon || '🔥'; }

export function progressHTML(x) {
  const { ch, entries } = x;
  const p = teamProgress(x);
  const team = ch.mode === 'total' && x.teamEntries && x.teamEntries.length !== entries.length;
  const mine = team ? entries.reduce((t, e) => t + Number(e.amount || 0), 0) : 0;
  const label = ch.mode === 'daily' ? `${p.done} / ${p.goal}일` : `${team ? '함께 ' : ''}${fmtAmount(ch.unit, p.done)} / ${fmtAmount(ch.unit, p.goal)}`;
  return `<div class="row between small"><span class="muted">${label}</span><b>${Math.round(p.ratio * 100)}%</b></div>
    <div class="progress ${ch.mode === 'total' ? 'red' : ''}"><i style="width:${p.ratio * 100}%"></i></div>
    ${team ? `<p class="tiny faint" style="margin-top:4px">내가 채운 양 ${fmtAmount(ch.unit, mine)}</p>` : ''}`;
}

// ── 기록하기 팝업: 운동 기록(종류·시간/거리·강도·사진·메모) 또는 챌린지 완료. 저장하면 커뮤니티에 저절로 올라간다.
const LAST_KIND = 'horim:last-kind';
const SET_MODE = 'horim:set-mode';   // 횟수만(one) / 세트 × 횟수(sets) — 마지막에 고른 방식을 기억한다
const modeWord = (m, unit) => (m === 'one' ? (unit === 'sec' ? '시간만' : '횟수만') : (unit === 'sec' ? '세트 × 시간' : '세트 × 횟수'));
const modeChips = (cur, unit, attrs = '') => `<div class="rp-mode" role="radiogroup" aria-label="적는 방식">${['one', 'sets'].map(m => `<button class="${m === cur ? 'on' : ''}" role="radio" aria-checked="${m === cur}" data-sm="${m}" ${attrs}>${modeWord(m, unit)}</button>`).join('')}</div>`;
const levelWord = n => (n <= 2 ? '가볍게' : n <= 4 ? '적당히' : n <= 6 ? '조금 힘들게' : n <= 8 ? '힘들게' : '한계까지');
// 고치던 내용(저장 전에 창을 닫았을 때): 같은 기록을 다시 열면 이어서 고친다(앱을 켜 둔 동안)
const editDrafts = new Map();
// 저장된 종목 한 줄 → 입력칸 값
const partValue = x => {
  const a = Number(x.amount) || 0, sets = Number(x.sets) || 1;
  const v = { unit: x.unit, sm: sets > 1 ? 'sets' : 'one', sets: sets > 1 ? String(sets) : '' };
  if (x.unit === 'sec') { v.mins = String(Math.floor(a / 60) || ''); v.secs = a % 60 ? String(a % 60) : ''; }
  else if (x.unit === 'km') v.km = String(a);
  else { v.reps = String(a); if (x.unit === 'kg') v.weight = String(x.weight ?? ''); }
  return v;
};
// editPost: 고칠 운동 기록(커뮤니티 글) · editEntry: 고칠 챌린지 기록 { id }
export async function openRecord({ partId = null, date = null, editPost = null, editEntry = null } = {}) {
  const all = await api.challenges.myParticipations();
  const choices = backfillChoices();
  const editing = !!(editPost || editEntry);
  const editKey = editPost ? `p:${editPost.id}` : editEntry ? `e:${editEntry.id}` : '';
  const ex = editEntry ? all.find(a => a.entries.some(e => e.id === editEntry.id)) : null;   // 고칠 챌린지 기록이 속한 챌린지
  const ee = ex?.entries.find(e => e.id === editEntry.id);
  if (editEntry && !ee) { toast('이 챌린지 기록을 찾을 수 없어요'); return null; }
  let curDate = date && canRecordOn(date) ? date : choices[0].key;
  let curPart = partId;
  let kind = partId ? 'challenge' : (localStorage.getItem(LAST_KIND) || 'poomsae');
  if (kind !== 'challenge' && !workoutKind(kind)) kind = 'poomsae';
  let amount = '';   // 러닝 km · 챌린지 숫자
  let mins = '';
  let secs = '';
  let level = INTENSITY_MID;
  let picked = [];   // 세부 종목(챌린지 종목 목록과 같음), 여러 개
  let unit = null;   // 세부 종목 없이 적을 때의 세는 방식. null = 그 종류의 기본
  let pv = {};   // 종목별로 적은 값 { 이름: { unit, sm, reps, sets, weight, mins, secs, km } }
  let setMode = localStorage.getItem(SET_MODE) === 'sets' ? 'sets' : 'one';
  let cmode = setMode, cper = '', csets = '';   // 챌린지 기록: 횟수만 / 세트 × 횟수
  let memo = '';
  const photos = [];   // { file, crop, blob, url } · 고칠 때 원래 사진은 { url, path, existing: true }
  let keepItems = [];   // 예전 방식 기록(종목만 고르고 숫자는 하나)의 종목 이름: 고쳐도 그대로 둔다
  if (editPost) {
    const w = editPost.workout || {};
    if (workoutKind(w.kind)) kind = w.kind;
    curDate = editPost.workDate || curDate;
    level = Number(w.intensity) || INTENSITY_MID;
    memo = editPost.text || '';
    if (w.parts?.length) { picked = w.parts.map(x => x.name); pv = Object.fromEntries(w.parts.map(x => [x.name, partValue(x)])); }
    else {
      keepItems = (w.items || []).slice();
      unit = w.unit || null;
      if (w.unit === 'sec') { mins = String(Math.floor(w.amount / 60) || ''); secs = w.amount % 60 ? String(w.amount % 60).padStart(2, '0') : ''; }
      else amount = String(w.amount ?? '');
    }
    (editPost.photoPaths || []).forEach((path, i) => photos.push({ path, url: editPost.photos[i], existing: true }));
  }
  if (editEntry) {
    kind = 'challenge'; curPart = ex.part.id; curDate = ee.date;
    amount = ex.ch.mode === 'daily' ? '' : String(ee.amount); if (amount && ex.ch.unit === 'sec') { mins = String(Math.floor(ee.amount / 60) || ''); secs = ee.amount % 60 ? String(ee.amount % 60).padStart(2, '0') : ''; } memo = ee.memo || ''; cmode = 'one';
  }
  // ⚡ 최근 기록 그대로 불러오기(새 기록일 때만): 종류·종목·값·강도만. 메모·사진·날짜는 그대로(오늘)
  const lastRec = editing ? null : unpackLast(localStorage.getItem(LAST_REC_KEY), { isKind: k => !!workoutKind(k) });
  let usedLast = false;
  // 그날 내 다른 일반 기록(매일 챌린지는 그날 기록을 합쳐 본다) — 열리고 나서 받아 온다
  let myPosts = [];
  const priorFor = d => myPosts.filter(p => p.workDate === d && p.id !== editPost?.id).map(p => workParts(p.workout)).filter(x => x.length);
  const ed = editing ? editDrafts.get(editKey) : null;   // 저장 안 하고 닫았던 고치기
  if (ed) ({ kind, curDate, amount, mins, secs, level, picked, unit, pv, cmode, cper, csets, memo } = ed);

  // 쓰던 기록 이어 쓰기: 팝업을 실수로 내리거나 앱이 꺼져도 적던 값·사진을 이 폰에 보관한다(3일까지)
  const RKEY = 'record';
  const saved = draft.get(RKEY);
  let restored = !editing && !!saved && (!partId || saved.curPart === partId) && (!date || saved.curDate === date) && Date.now() - (saved.at || 0) < 3 * 864e5;
  if (restored) {
    if (saved.kind === 'challenge' || workoutKind(saved.kind)) kind = saved.kind;
    if (saved.curPart) curPart = saved.curPart;
    if (choices.some(c => c.key === saved.curDate)) curDate = saved.curDate;
    amount = saved.amount || ''; mins = saved.mins || ''; secs = saved.secs || '';
    level = Number(saved.level) || INTENSITY_MID; picked = Array.isArray(saved.picked) ? saved.picked : []; memo = saved.memo || '';
    unit = saved.unit || null;
    pv = saved.pv && typeof saved.pv === 'object' ? saved.pv : {};
    if (saved.cmode === 'one' || saved.cmode === 'sets') cmode = saved.cmode;
    cper = saved.cper || ''; csets = saved.csets || '';
  }
  const unitsNow = () => recordUnits(kind);
  const curUnit = () => { const us = unitsNow(); return us.includes(unit) ? unit : us[0]; };
  let finished = false, touched = false;
  const hasContent = () => !!(String(amount).trim() || String(cper).trim() || String(mins).trim() || String(secs).trim() || memo.trim() || picked.length || photos.length);
  const persist = () => {
    if (finished) return;
    if (editing) { editDrafts.set(editKey, { kind, curDate, amount, mins, secs, level, picked, unit, pv, cmode, cper, csets, memo }); return; }
    if (hasContent()) draft.set(RKEY, { kind, curPart, curDate, amount, mins, secs, level, picked, unit, pv, cmode, cper, csets, memo, at: Date.now() });
    else if (touched) draft.clear(RKEY);   // 다 지웠으면 보관도 지운다(손대기 전엔 남의 보관을 건드리지 않는다)
  };
  const savePhotos = () => { if (!finished && !editing) draft.putFiles(RKEY, photos.map(({ file, crop, blob }) => ({ file, crop, blob }))); };

  // 세부 종목을 고르면: 고른 순서대로 종목마다 한 줄씩, 그 종목에 맞는 칸(횟수×세트 · 시간×세트 · 무게·횟수×세트 · 거리)
  const partRow = (name, i, myU) => {
    const us = partUnits(name, myU[name]);
    const v = pv[name] ||= {};
    if (!us.includes(v.unit)) v.unit = us[0];
    const inp = (f, ph, mode = 'numeric') => `<input class="rp-i${mode === 'decimal' ? ' w' : ''}" data-pn="${esc(name)}" data-pf="${f}" type="number" inputmode="${mode}" min="0" placeholder="${ph}" value="${esc(v[f] ?? '')}" aria-label="${esc(name)} ${ph}">`;
    const sm = v.unit === 'km' ? null : (v.sm ||= setMode);   // 횟수만 / 세트 × 횟수
    const sets = sm === 'sets' ? `<span class="rp-x">×</span>${inp('sets', '1')}<span>세트</span>` : '';
    const fields = v.unit === 'reps' ? `${inp('reps', '0')}<span>회</span>${sets}`
      : v.unit === 'kg' ? `${inp('weight', '0', 'decimal')}<span>kg</span>${inp('reps', '0')}<span>회</span>${sets}`
      : v.unit === 'sec' ? `${inp('mins', '0')}<span>분</span>${inp('secs', '00')}<span>초</span>${sets}`
      : `${inp('km', '0', 'decimal')}<span>km</span>`;
    return `<div class="rec-part" data-row="${esc(name)}"><div class="rp-head"><span class="rp-n">${i + 1}</span><b>${esc(name)}</b>
      ${us.length > 1 ? `<div class="rp-units">${us.map(u => `<button class="chip ${u === v.unit ? 'on' : ''}" data-pu="${u}" data-pn="${esc(name)}">${UNIT_WORD[u]}</button>`).join('')}</div>` : ''}</div>
      ${sm ? modeChips(sm, v.unit, `data-pn="${esc(name)}"`) : ''}
      <div class="rp-in">${fields}</div></div>`;
  };
  // 고른 종목으로 진행 중인 챌린지가 있으면, 저장하면 얼마나 반영되는지 적는 대로 보여 준다
  const linkLine = r => {
    const t = `<b>${esc(r.title)}</b>`, u = r.unit === 'kg' ? 'reps' : r.unit;
    if (r.state === 'before') return `${t} ${esc(labelOf(r.start))}부터 시작이라 ${esc(labelOf(curDate))} 기록은 더해지지 않아요`;
    return { add: `${t} +${fmtAmount(r.unit, r.amount)} 반영`, complete: `${t} 오늘 목표 달성!`, short: `${t} 하루 목표까지 ${fmtAmount(u, r.left)} 남아요`,
      already: `${t} 이 날은 이미 완료했어요`, mismatch: `${t} 세는 방식이나 무게가 달라 더해지지 않아요`, empty: `${t} 숫자를 적으면 얼마나 더해지는지 보여요` }[r.state];
  };
  // 지금 적는 것을 챌린지에 셀 종목 줄로. 러닝은 세부 종목을 안 골라도 러닝으로 친다.
  const linkParts = () => {
    if (picked.length) return workParts({ kind, parts: partsOf() });
    if (kind !== 'run') return [];
    const u = curUnit();
    return [{ name: '러닝', unit: u, amount: u === 'sec' ? (Number(mins) || 0) * 60 + (Number(secs) || 0) : amount, sets: 1, run: true }];
  };
  const linkedHtml = () => {
    const lp = linkParts();
    const ls = all.filter(x => x.part.status === 'active' && x.part.startDate && curDate <= lastDay(x.part, x.ch) && lp.some(p => sameExercise(x.ch.exercise, p)));
    if (!ls.length) return '<div class="rec-linked-box"></div>';
    const rows = linkPreview(ls.map(x => ({ ch: x.ch, entries: x.entries, start: x.part.startDate })), lp, { date: curDate, prior: priorFor(curDate), skipPostId: editPost?.id });
    return `<div class="rec-linked-box"><div class="rec-linked" aria-live="polite">${rows.every(r => ['before', 'mismatch'].includes(r.state)) ? 'ℹ️ 이 기록은 챌린지에 더해지지 않아요' : '🔥 저장하면 챌린지에도 반영돼요'}${rows.map(r => `<p class="rl rl-${r.state}">${linkLine(r)}</p>`).join('')}</div></div>`;
  };
  const refreshLinked = () => { const b = body.querySelector('.rec-linked-box'); if (b) b.outerHTML = linkedHtml(); };
  const partsOf = () => picked.map(name => {
    const v = pv[name] || {};
    const amount = v.unit === 'sec' ? (Number(v.mins) || 0) * 60 + (Number(v.secs) || 0) : v.unit === 'km' ? v.km : v.reps;
    return { name, unit: v.unit, amount, sets: v.sm === 'sets' ? v.sets : 1, weight: v.weight };
  });
  // 세는 방식에 맞는 입력칸. 방식이 둘 이상이면 위에 고르는 칩을 둔다.
  const clockHtml = () => `<div class="rec-amount"><input name="mins" type="number" inputmode="numeric" min="0" max="600" placeholder="0" value="${esc(mins)}" aria-label="분"><span>분</span>
               <input name="secs" type="number" inputmode="numeric" min="0" max="59" placeholder="00" value="${esc(secs)}" aria-label="초" class="sec"><span>초</span></div>
             <div class="quick">${[1, 5, 10, 30].map(n => `<button data-addmin="${n}">+${n}분</button>`).join('')}<button data-addsec="30">+30초</button></div>`;
  const amountHtml = () => {
    if (picked.length) { const myU = myUnitsFor(kind); return `<p class="tiny faint rp-guide">고른 순서대로 종목마다 적어 주세요</p>${picked.map((n, i) => partRow(n, i, myU)).join('')}${linkedHtml()}`; }
    const us = unitsNow(), u = curUnit();
    const pick = us.length > 1 ? `<div class="chips rec-units" role="radiogroup" aria-label="세는 방식">${us.map(x => `<button class="chip ${x === u ? 'on' : ''}" role="radio" aria-checked="${x === u}" data-unit="${x}">${UNIT_WORD[x]}</button>`).join('')}</div>` : '';
    return pick + (u === 'reps'
          ? `<div class="rec-amount"><input name="amount" type="number" inputmode="numeric" min="0" step="1" placeholder="0" value="${esc(amount)}" aria-label="횟수"><span>회</span></div>
             <div class="quick">${[10, 50, 100, 300].map(n => `<button data-add="${n}">+${n}회</button>`).join('')}</div>`
          : u === 'km'
          ? `<div class="rec-amount"><input name="amount" type="number" inputmode="decimal" min="0" step="0.1" placeholder="0" value="${esc(amount)}" aria-label="거리"><span>km</span></div>
             <div class="quick">${[1, 3, 5, 10].map(n => `<button data-add="${n}">+${n}km</button>`).join('')}</div>`
          : clockHtml()) + linkedHtml();
  };
  // 챌린지(누적형) 숫자 칸: 횟수만 적거나, 세트 × 횟수로 적으면 곱해서 넣는다(거리는 그대로)
  const chWord = u => (u === 'sec' ? '초' : u === 'km' ? 'km' : '회');
  const chTotal = () => (Number(cper) || 0) * (Number(csets) || 0);
  const chAmountHtml = ch => {
    const w = chWord(ch.unit);
    const cm = ch.unit === 'km' ? 'one' : cmode;
    const chips = ch.unit === 'km' ? '' : `<div style="margin-top:10px">${modeChips(cm, ch.unit, 'data-cm="1"')}</div>`;
    if (cm === 'sets') return `${chips}<div class="rp-in ch-sets"><input class="rp-i" name="cper" type="number" inputmode="numeric" min="0" placeholder="0" value="${esc(cper)}" aria-label="한 세트 ${w}"><span>${w}</span><span class="rp-x">×</span><input class="rp-i" name="csets" type="number" inputmode="numeric" min="0" placeholder="0" value="${esc(csets)}" aria-label="세트"><span>세트</span><b class="ch-total">${chTotal() ? `= ${fmtAmount(ch.unit === 'sec' ? 'sec' : 'reps', chTotal())}` : ''}</b></div>`;
    if (ch.unit === 'sec') return `${chips}<div style="margin-top:10px">${clockHtml()}</div>`;   // 시간은 분·초로(초로만 받으니 30분을 30이라 적으면 30초만 더해졌다)
    return `${chips}<label class="field" style="margin:10px 0 0"><span>몇 ${w} 했어요?</span>
      <input class="input" name="amount" type="number" inputmode="decimal" min="0" placeholder="0" value="${esc(amount)}"></label>
      <div class="quick">${(ch.unit === 'km' ? [1, 3, 5] : [10, 30, 50, 100]).map(n => `<button data-add="${n}">+${n}</button>`).join('')}</div>`;
  };
  const paintAmount = () => { const box = body.querySelector('.rec-amt-box'); if (box) box.innerHTML = amountHtml(); };
  const body = document.createElement('div');
  body.className = 'rec';
  const paint = () => {
    const avail = editEntry ? [ex] : all.filter(x => isActiveOn(x.part, x.ch, curDate));
    if (kind === 'challenge' && !avail.length && !partId) kind = 'poomsae';
    if (!avail.some(x => x.part.id === curPart)) curPart = avail[0]?.part.id || null;
    const x = avail.find(a => a.part.id === curPart);
    const done = !editEntry && x && x.ch.mode === 'daily' && doneOn(x, curDate);
    const tiles = [...(avail.length && !editPost ? [{ key: 'challenge', icon: '🔥', label: '챌린지' }] : []), ...WORKOUT_KINDS];
    const lastWord = lastRec ? `${workoutKind(lastRec.kind)?.label || ''}${lastRec.picked.length ? ` · ${lastRec.picked.join(', ')}` : ''}` : '';
    body.innerHTML = `${restored ? '<div class="draft-bar"><span>📝 쓰던 기록을 불러왔어요</span><button class="link small" data-act="draft-new">새로 쓰기</button></div>' : ''}
      ${lastRec && !restored ? (usedLast ? '<p class="rec-last-done">⚡ 최근 기록을 불러왔어요 · 숫자만 고쳐서 저장하세요</p>'
        : `<button class="rec-last press" data-act="use-last"><span>⚡ 최근 기록 그대로 불러오기</span><small>${esc(lastWord)}</small></button>`) : ''}
      ${editEntry ? `<p class="small muted rec-editing">✏️ ${esc(labelOf(curDate))} 챌린지 기록을 고쳐요</p>` : `
      <div class="chips scroll rec-dates" data-nodrag>${choices.map(c => `<button class="chip ${c.key === curDate ? 'on' : ''}" data-date="${c.key}">${c.label}</button>`).join('')}</div>
      <div class="rec-kinds">${tiles.map(t => `<button class="rec-kind press ${t.key === kind ? 'on' : ''}" data-kind="${t.key}"><span class="em">${t.icon}</span>${t.label}</button>`).join('')}</div>`}
      ${kind === 'challenge' ? `
        ${editEntry ? '' : `<div class="chips" style="margin-bottom:10px">${avail.map(a => `<button class="chip ${a.part.id === curPart ? 'on' : ''}" data-part="${a.part.id}">${catIcon(a.ch)} ${esc(a.ch.title || a.ch.exercise)}</button>`).join('')}</div>`}
        ${x ? `<div class="card flat" style="margin-bottom:12px"><p class="small muted">${esc(describe(x.ch))}</p>
          ${x.ch.mode === 'daily'
            ? `<p style="margin-top:6px;font-weight:800">${editEntry ? '이 날 하루 목표 완료 ✓ · 메모만 고칠 수 있어요' : done ? '이 날은 이미 완료했어요 ✓' : `오늘 목표: ${esc(goalText(x.ch))}`}</p>`
            : chAmountHtml(x.ch)}
          </div>` : ''}`
      : `
        <div class="rec-items" data-nodrag><p class="tiny faint">세부 종목 · ${MAX_ITEMS}개까지 (선택) · 고르면 종목마다 따로 적어요</p>${[...itemsFor(kind), { label: '내가 추가한 운동', items: myItemsFor(kind), mine: true }].map(g => `<p class="grp">${esc(g.label)}</p>
          <div class="chips">${g.items.map(it => { const c = `<button class="chip ${picked.includes(it) ? 'on' : ''}" data-item="${esc(it)}">${esc(it)}</button>`; return g.mine ? `<span class="my-chip">${c}<button class="my-del" data-delrec="${esc(it)}" aria-label="${esc(it)} 지우기">✕</button></span>` : c; }).join('')}${g.mine ? '<button class="chip add-chip" data-act="rec-add">＋ 추가</button>' : ''}</div>`).join('')}
          <div class="rec-new hidden row" style="gap:8px;margin-top:8px"><input class="input grow" name="recNew" maxlength="20" placeholder="목록에 없는 운동 이름"><button class="btn primary" data-act="rec-new-save" style="flex:none;padding:0 16px">추가</button></div></div>
        <div class="rec-amt-box">${amountHtml()}</div>
        <div class="rec-level" role="radiogroup" aria-label="강도">
          <div class="rec-level-head"><span>강도</span><b style="color:${intensityColor(level).replace(/[\d.]+\)$/, '1)')}">${level}</b><span class="faint">/ ${INTENSITY_MAX} · ${levelWord(level)}</span></div>
          <div class="rec-level-bar">${Array.from({ length: INTENSITY_MAX }, (_, i) => i + 1).map(n => `<button role="radio" aria-checked="${n === level}" aria-label="강도 ${n}" data-level="${n}" class="${n <= level ? 'fill' : ''} ${n === level ? 'on' : ''}" style="--lv:${intensityColor(n)}">${n}</button>`).join('')}</div>
          <div class="rec-level-ends"><span>쉬움</span><span>한계</span></div></div>
        <div class="rec-photos">${photos.map((p, i) => p.existing
          ? `<div class="thumb"><img src="${p.url}" alt="사진 ${i + 1}"><button type="button" data-rm="${i}" aria-label="사진 빼기">✕</button></div>`
          : `<div class="thumb press" data-recedit="${i}" role="button" aria-label="사진 ${i + 1} 다시 맞추기"><img src="${p.url}" alt=""><span class="crop-hint">맞추기</span><button type="button" data-rm="${i}" aria-label="사진 빼기">✕</button></div>`).join('')}
          ${photos.length < MAX_PHOTOS ? '<label class="add-photo press" aria-label="사진 추가">📷<input type="file" accept="image/*" multiple hidden></label>' : ''}</div>`}
      <input class="input" name="memo" maxlength="${kind === 'challenge' ? 80 : 200}" placeholder="한 줄 메모 (선택) · 예: 고려 5번, 발목 조심" value="${esc(memo)}" style="margin:12px 0">
      <button class="btn primary block" data-act="save" ${(kind === 'challenge' && (!x || done)) ? 'disabled' : ''}>${editing ? '고친 내용 저장' : '저장'}</button>
      <p class="tiny faint" style="text-align:center;margin-top:8px">${editing ? '응원·댓글은 그대로 두고 커뮤니티 글도 같이 바뀌어요' : `저장하면 커뮤니티에 자동으로 올라가요${curDate !== choices[0].key ? ' · 지난 날짜는 "나중에 기록" 표시가 붙어요' : ''}`}</p>`;
  };
  const keep = () => {   // 다시 그리기 전에 적던 값 보관
    const a = body.querySelector('[name=amount]'); if (a) amount = a.value;
    const mi = body.querySelector('[name=mins]'); if (mi) mins = mi.value;
    const se = body.querySelector('[name=secs]'); if (se) secs = se.value;
    const m = body.querySelector('[name=memo]'); if (m) memo = m.value;
    const cp = body.querySelector('[name=cper]'); if (cp) cper = cp.value;
    const cs = body.querySelector('[name=csets]'); if (cs) csets = cs.value;
  };
  paint();
  const s = sheet({ title: editing ? '기록 고치기' : '기록하기', content: body, tall: false, onClose: () => {
    if (editing) { if (!finished && touched) toast('아직 저장하지 않았어요. 다시 열면 고치던 내용이 남아 있어요'); return; }
    draft.closed(openTok);
    if (!finished && hasContent()) toast('쓰던 기록은 저장해 뒀어요. 다시 열면 이어서 쓸 수 있어요');
  } });
  const openTok = editing ? null : draft.opened({ type: 'record', key: RKEY });
  if (state.me?.id) api.posts.byMember(state.me.id, { limit: 60 }).then(list => { myPosts = list; refreshLinked(); }).catch(() => {});
  if (restored) draft.getFiles(RKEY).then(items => {
    if (photos.length) return;
    for (const it of items.slice(0, MAX_PHOTOS)) if (it.blob) photos.push({ ...it, url: URL.createObjectURL(it.blob) });
    if (photos.length) { keep(); paint(); }
  });
  on(body, '[data-act=draft-new]', 'click', () => {
    photos.splice(0).forEach(p => URL.revokeObjectURL(p.url));
    amount = mins = secs = memo = ''; picked = []; level = INTENSITY_MID; restored = false;
    draft.clear(RKEY);
    paint();
  });
  on(body, '[data-act=use-last]', 'click', () => {
    keep();
    ({ kind, unit, picked } = lastRec);
    picked = picked.slice();
    pv = JSON.parse(JSON.stringify(lastRec.pv));
    amount = lastRec.amount; mins = lastRec.mins; secs = lastRec.secs;
    if (lastRec.level) level = lastRec.level;
    curDate = choices[0].key;   // 날짜는 오늘로
    usedLast = true;
    paint();
    body.querySelector('.rp-i, [name=amount], [name=mins]')?.focus();
  });
  on(body, '[data-date]', 'click', (e, b) => { keep(); curDate = b.dataset.date; paint(); });
  on(body, '[data-kind]', 'click', (e, b) => { keep(); if (b.dataset.kind !== kind) { amount = ''; picked = []; unit = null; pv = {}; } kind = b.dataset.kind; paint(); });
  on(body, '[data-act=rec-add]', 'click', () => { const r = body.querySelector('.rec-new'); r.classList.remove('hidden'); r.querySelector('input').focus(); });
  on(body, '[data-act=rec-new-save]', 'click', (e, b) => {
    const inp = body.querySelector('[name=recNew]');
    const name = inp.value.trim().replace(/\s+/g, ' ');
    try {
      if (itemsFor(kind).some(g => g.items.includes(name)) || myItemsFor(kind).includes(name)) throw new Error('이미 목록에 있는 운동이에요');
      myRec.add(`rec:${kind}`, name, curUnit());   // 지금 고른 세는 방식으로 기억한다
    } catch (err) { shake(b); toast(err.message); return; }
    if (picked.length < MAX_ITEMS) picked.push(name);   // 추가하자마자 골라 둔다
    keep(); paint(); toast(`'${name}' 추가했어요`);
  });
  on(body, '[data-delrec]', 'click', (e, b) => {
    const name = b.dataset.delrec;
    [`rec:${kind}`, ...(MY_FROM_CHALLENGE[kind] || [])].forEach(c => myRec.remove(c, name));
    picked = picked.filter(x => x !== name);
    keep(); paint(); toast(`'${name}' 목록에서 뺐어요`);
  });
  on(body, '[data-item]', 'click', (e, b) => {
    const it = b.dataset.item;
    if (picked.includes(it)) picked = picked.filter(x => x !== it);
    else if (picked.length >= MAX_ITEMS) { shake(b); toast(`세부 종목은 ${MAX_ITEMS}개까지 고를 수 있어요`); return; }
    else picked.push(it);
    b.classList.toggle('on', picked.includes(it));   // 다시 그리지 않고 그 자리에서만 바꾼다(스크롤 유지)
    keep(); paintAmount();   // 고른 순서대로 종목별 입력줄을 다시 그린다
  });
  // 분·초: +버튼은 더하고, 60초를 넘으면 분으로 올린다
  const setClock = total => {
    total = Math.max(0, Math.min(36000, Math.round(total)));
    const mi = body.querySelector('[name=mins]'), se = body.querySelector('[name=secs]');
    mi.value = Math.floor(total / 60) || ''; se.value = total % 60 ? String(total % 60).padStart(2, '0') : '';
    spring(mi.parentElement, {}, { transform: t => `scale(${1.04 - 0.04 * t})` });
  };
  const clockNow = () => (Number(body.querySelector('[name=mins]')?.value) || 0) * 60 + (Number(body.querySelector('[name=secs]')?.value) || 0);
  on(body, '[data-addmin]', 'click', (e, b) => { setClock(clockNow() + Number(b.dataset.addmin) * 60); if (kind === 'run') { keep(); refreshLinked(); } });
  on(body, '[data-addsec]', 'click', (e, b) => { setClock(clockNow() + Number(b.dataset.addsec)); if (kind === 'run') { keep(); refreshLinked(); } });
  body.addEventListener('change', e => { if (e.target.name === 'secs' && Number(e.target.value) > 59) setClock(clockNow()); });
  on(body, '[data-pu]', 'click', (e, b) => { const v = pv[b.dataset.pn] ||= {}; if (v.unit !== b.dataset.pu) { v.unit = b.dataset.pu; paintAmount(); } });
  body.addEventListener('input', e => {
    const t = e.target;
    if (t.dataset?.pf) { (pv[t.dataset.pn] ||= {})[t.dataset.pf] = t.value; refreshLinked(); }
    if (['amount', 'mins', 'secs'].includes(t.name) && kind === 'run') { keep(); refreshLinked(); }
    if (t.name === 'cper' || t.name === 'csets') {   // 세트 × 횟수 = 합계를 바로 보여 준다
      keep();
      const x = all.find(a => a.part.id === curPart), b = body.querySelector('.ch-total');
      if (b && x) b.textContent = chTotal() ? `= ${fmtAmount(x.ch.unit === 'sec' ? 'sec' : 'reps', chTotal())}` : '';
    }
  });
  on(body, '[data-sm]', 'click', (e, b) => {   // 횟수만 ↔ 세트 × 횟수 (고른 방식은 다음에도 기억)
    keep();
    setMode = b.dataset.sm;
    localStorage.setItem(SET_MODE, setMode);
    if (b.dataset.cm) { cmode = setMode; paint(); return; }
    const v = pv[b.dataset.pn] ||= {};
    v.sm = setMode;
    paintAmount();
  });
  body.addEventListener('change', e => {   // 60초가 넘으면 분으로 올린다
    const t = e.target;
    if (t.dataset?.pf !== 'secs' || !(Number(t.value) > 59)) return;
    const v = pv[t.dataset.pn], total = (Number(v.mins) || 0) * 60 + Number(t.value);
    v.mins = String(Math.floor(total / 60)); v.secs = String(total % 60 || ''); paintAmount();
  });
  on(body, '[data-unit]', 'click', (e, b) => { keep(); const before = curUnit(); unit = b.dataset.unit; if (before !== 'sec' && unit !== 'sec' && before !== unit) amount = ''; paintAmount(); });
  on(body, '[data-part]', 'click', (e, b) => { keep(); curPart = b.dataset.part; amount = mins = secs = cper = csets = ''; paint(); });
  on(body, '[data-level]', 'click', (e, b) => { keep(); level = Number(b.dataset.level); paint(); });
  on(body, '[data-add]', 'click', (e, b) => { const i = body.querySelector('[name=amount]'); i.value = Math.round(((Number(i.value) || 0) + Number(b.dataset.add)) * 10) / 10; if (kind === 'run') { keep(); refreshLinked(); } spring(i, {}, { transform: t => `scale(${1.04 - 0.04 * t})` }); });
  on(body, '[data-rm]', 'click', (e, b) => { e.stopPropagation(); keep(); const [p] = photos.splice(Number(b.dataset.rm), 1); if (!p.existing) URL.revokeObjectURL(p.url); paint(); savePhotos(); });
  // 사진: 고르면 하나씩 '사진 맞추기'(자르기) 화면을 거친다. 올린 뒤에도 눌러서 다시 맞출 수 있다.
  on(body, '[data-recedit]', 'click', async (e, b) => {
    if (e.target.closest('[data-rm]')) return;
    const p = photos[Number(b.dataset.recedit)];
    if (!p || p.existing) return;
    keep();
    const crop = await cropImage(p.file, { prev: p.crop });
    if (!crop) return;
    try {
      const blob = await prepare(p.file, crop.rect);
      URL.revokeObjectURL(p.url);
      Object.assign(p, { crop, blob, url: URL.createObjectURL(blob) });
      paint(); savePhotos();
    } catch { toast('이 사진은 쓸 수 없어요'); }
  });
  body.addEventListener('change', async e => {
    if (e.target.type !== 'file') return;
    keep();
    const files = [...e.target.files].slice(0, MAX_PHOTOS - photos.length);
    e.target.value = '';
    for (let [i, f] of files.entries()) {
      try { f = await readable(f, () => toast('고효율 사진을 바꾸는 중이에요…', 2500)); } catch (er) { toast(er.message); continue; }
      const crop = await cropImage(f, { step: files.length > 1 ? `${i + 1}/${files.length}` : '' });
      if (!crop) continue;   // ✕ = 이 사진은 빼기
      try { const blob = await prepare(f, crop.rect); photos.push({ file: f, crop, blob, url: URL.createObjectURL(blob) }); } catch { toast('사진을 열지 못했어요'); }
    }
    paint(); savePhotos();
  });
  // 새 기록은 log, 고치기는 update(원래 사진 중 남긴 것 + 새로 고른 사진)
  const saveWorkout = args => (editPost
    ? api.workouts.update(editPost.id, { ...args, keepPhotos: photos.filter(p => p.existing).map(p => p.path), photos: photos.filter(p => !p.existing).map(p => p.blob) })
    : api.workouts.log({ ...args, photos: photos.map(p => p.blob) }));
  on(body, '[data-act=save]', 'click', async (e, btn) => {
    keep();
    try {
      busy(btn);
      const day = recordDate({ picked: curDate, openedOn: choices[0].key });
      if (kind === 'challenge') {
        const x = editEntry ? ex : all.find(a => a.part.id === curPart);
        const bySets = x.ch.mode !== 'daily' && x.ch.unit !== 'km' && cmode === 'sets';
        if (bySets && !(chTotal() > 0)) { busy(btn, false); shake(body.querySelector('.ch-sets') || btn); toast(`한 세트에 몇 ${chWord(x.ch.unit)}, 몇 세트 했는지 적어 주세요`); return; }
        const n = x.ch.mode === 'daily' ? dailyAmount(x.ch) : bySets ? chTotal() : x.ch.unit === 'sec' ? clockNow() : Number(amount);
        if (editEntry) {
          await api.entries.update(editEntry.id, { amount: n, memo });
          finished = true; editDrafts.delete(editKey); drawCheck(btn, '고쳤어요'); changed();
          setTimeout(() => { s.close(); toast('기록을 고쳤어요'); }, 750);
          return;
        }
        await api.entries.add({ partId: curPart, date: day, amount: n, memo });
      } else {
        if (picked.length) {   // 종목별 기록
          let parts;
          try { parts = normParts(partsOf()); } catch (er) {
            busy(btn, false);
            const row = [...body.querySelectorAll('[data-row]')].find(r => er.message.startsWith(`${r.dataset.row}:`));
            shake(row || btn); row?.scrollIntoView({ block: 'center', behavior: 'smooth' }); toast(er.message); return;
          }
          const t = partsTotal(parts);
          const post = await saveWorkout({ kind, unit: t.unit, amount: t.amount, parts, items: picked, intensity: level, memo, date: day });
          if (!editing) localStorage.setItem(LAST_REC_KEY, JSON.stringify(packLast({ kind, unit: null, picked, pv, level })));
          localStorage.setItem(LAST_KIND, kind);
          finished = true; editDrafts.delete(editKey); if (!editing) draft.clear(RKEY); drawCheck(btn, editing ? '고쳤어요' : '기록했어요'); changed();
          const cnt = post?.workout?.counted || [];
          const msg = cnt.length ? `챌린지에도 ${editing ? '다시 셌어요' : '더했어요'} · ${cnt.map(c => `${c.title} ${c.daily ? '오늘 완료' : `+${fmtAmount(c.unit, Number(c.amount))}`}`).join(', ')}` : editing ? '기록을 고쳤어요' : '커뮤니티에 올라갔어요';
          setTimeout(() => { s.close(); toast(msg, cnt.length ? 3500 : undefined); }, 750);
          return;
        }
        const u = curUnit();
        const value = u === 'sec' ? clockNow() : Number(amount);
        if (!(value > 0)) { busy(btn, false); shake(body.querySelector('.rec-amount')); toast({ km: '몇 km 했는지 적어 주세요', reps: '몇 회 했는지 적어 주세요' }[u] || '몇 분 몇 초 했는지 적어 주세요'); return; }
        await saveWorkout({ kind, unit: u, items: picked.length ? picked : keepItems, amount: value, intensity: level, memo, date: day });
        if (!editing) localStorage.setItem(LAST_REC_KEY, JSON.stringify(packLast({ kind, unit: u, picked: [], pv: {}, level, amount, mins, secs })));
        localStorage.setItem(LAST_KIND, kind);
      }
      finished = true;
      editDrafts.delete(editKey);
      if (!editing) draft.clear(RKEY);
      drawCheck(btn, editing ? '고쳤어요' : '기록했어요');
      changed();
      setTimeout(() => { s.close(); toast(editing ? '기록을 고쳤어요' : '커뮤니티에 올라갔어요'); }, 750);
    } catch (err) {
      busy(btn, false);
      shake(btn);
      toast(err.message);
    }
  });
  // 무엇을 누르든 적든, 처리가 끝난 뒤 지금 상태를 보관한다
  const after = () => { touched = true; setTimeout(() => { keep(); persist(); }, 0); };
  body.addEventListener('click', after);
  body.addEventListener('input', after);
  body.addEventListener('change', after);
  return s;
}
draft.onResume('record', () => openRecord());

// ── 받은 챌린지 수락 시트
export function openInvite(x, onDone) {
  const body = document.createElement('div');
  let start = 'today';
  body.innerHTML = `
    <div class="row" style="gap:10px;margin-bottom:12px">${avatar(x.inviter?.nickname || '?', 40)}
      <div><b>${esc(x.inviter?.nickname || '알 수 없음')}</b><span class="muted">님이 챌린지를 걸었어요</span></div></div>
    <div class="card flat preview-card" style="margin-bottom:16px"><p class="small muted">${catIcon(x.ch)} ${esc(categoryOf(x.ch.category)?.label || '')}</p>
      <h3 style="font-size:18px;margin-top:4px">${esc(describe(x.ch))}</h3>
      <p class="small muted" style="margin-top:4px">수락한 날부터 ${x.ch.days}일 동안</p></div>
    <div class="field"><span>언제부터 할까요?</span>
      <div class="seg" data-seg="start"><span class="seg-pill"></span><button class="on" data-v="today">오늘부터</button><button data-v="tomorrow">내일부터</button></div>
      <p class="tiny faint start-hint">지금 바로 시작해요.</p></div>
    <div class="dialog-actions" style="margin-top:8px"><button class="btn ghost" data-act="no">거절</button><button class="btn primary" data-act="yes">수락하기</button></div>`;
  const s = sheet({ title: '받은 챌린지', content: body });
  segControl(body.querySelector('[data-seg=start]'), v => {
    start = v;
    body.querySelector('.start-hint').textContent = v === 'today' ? '지금 바로 시작해요.' : '내일 0시(한국 시간)부터 기록할 수 있어요.';
  });
  on(body, '[data-act]', 'click', async (e, b) => {
    const yes = b.dataset.act === 'yes';
    try {
      await api.challenges.respond(x.part.id, yes, start);
      if (yes) { stamp(b); toast(start === 'today' ? '수락했어요! 오늘부터 시작 🐯' : '수락했어요! 내일부터 시작해요'); } else toast('거절했어요');
      changed();
      setTimeout(() => { s.close(); onDone?.(); }, yes ? 600 : 100);
    } catch (err) { toast(err.message); }
  });
}

// 세그먼트 컨트롤: 움직이는 알약 배경.
export function segControl(seg, onPick) {
  const pill = seg.querySelector('.seg-pill');
  const btns = [...seg.querySelectorAll('button')];
  const place = () => {
    const on = btns.find(b => b.classList.contains('on')) || btns[0];
    if (!pill || !on.offsetWidth) return;
    pill.style.width = `${on.offsetWidth}px`;
    pill.style.transform = `translateX(${on.offsetLeft - 4}px)`;
  };
  btns.forEach(b => b.addEventListener('click', () => {
    btns.forEach(x => x.classList.toggle('on', x === b));
    place();
    onPick(b.dataset.v);
  }));
  requestAnimationFrame(place);
  new ResizeObserver(place).observe(seg);
  return { set(v) { btns.forEach(x => x.classList.toggle('on', x.dataset.v === v)); place(); } };
}

export function memberName(members, id) { return members.find(m => m.id === id)?.nickname || '알 수 없음'; }
export const me = () => state.me;
