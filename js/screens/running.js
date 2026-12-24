// 프로필 러닝 거리 카드(주간 · 월간 · 연간 막대) + 러닝 목표 창(주간 · 월간, 각각 켜고 끄기). 목표는 본인에게만 보인다.
import { api } from '../data/api.js';
import { sheet, toast, busy, shake } from '../ui/motion.js';
import { esc, on } from '../ui/dom.js';
import { fmtAmount } from '../core/catalog.js';
import { todayKST } from '../core/dates.js';
import { runView, movePeriod, goalProgress, cleanGoals, RUN_VIEWS } from '../core/running.js';
import { segControl, changed } from './shared.js';

const VIEW_KEY = 'horim:run-view';
const km = n => fmtAmount('km', n);

export function openRunGoals(goals = {}) {
  const g = { weekOn: false, monthOn: false, ...goals };
  const body = document.createElement('div');
  const row = (k, label, hint) => `<div class="rg-row"><div class="row between"><div><b>${label}</b><p class="tiny muted">${hint}</p></div>
      <button class="switch" role="switch" aria-checked="${!!g[`${k}On`]}" aria-label="${label} 켜기" data-sw="${k}"><i></i></button></div>
    <div class="rg-in ${g[`${k}On`] ? '' : 'hidden'}" data-in="${k}"><input class="input" name="${k}" type="number" inputmode="decimal" min="1" step="0.1" placeholder="0" value="${esc(g[k] ?? '')}" aria-label="${label} km"><span>km</span></div></div>`;
  body.innerHTML = `<p class="small muted" style="margin-bottom:6px">나에게만 보여요. 언제든 끄고 켤 수 있어요.</p>
    ${row('week', '주간 목표', '매주 월요일에 새로 시작해요')}${row('month', '월간 목표', '매달 1일에 새로 시작해요')}
    <button class="btn primary block" data-act="save" style="margin-top:14px">저장</button>`;
  const s = sheet({ title: '🎯 러닝 목표', content: body });
  on(body, '[data-sw]', 'click', (e, b) => {
    const k = b.dataset.sw, v = b.getAttribute('aria-checked') !== 'true';
    b.setAttribute('aria-checked', String(v)); g[`${k}On`] = v;
    const box = body.querySelector(`[data-in=${k}]`); box.classList.toggle('hidden', !v);
    if (v) box.querySelector('input').focus();
  });
  on(body, '[data-act=save]', 'click', async (e, btn) => {
    try {
      const next = cleanGoals({ weekOn: g.weekOn, monthOn: g.monthOn, week: body.querySelector('[name=week]').value, month: body.querySelector('[name=month]').value });
      busy(btn);
      await api.profiles.setRunGoals(next);
      s.close(); toast(next.weekOn || next.monthOn ? '러닝 목표를 저장했어요 🎯' : '러닝 목표를 껐어요'); changed();
    } catch (er) { busy(btn, false); shake(btn); toast(er.message); }
  });
  return s;
}

// 카드 하나를 box 안에 그린다. ui 는 다시 그려도 남는 보기 상태({ kind, from })
export function mountRunCard(box, run, { self, ui }) {
  if (!run) { box.remove(); return; }
  if (!run.days) {   // 서버 업데이트 전: 숫자 세 개만
    box.innerHTML = `<p class="small" style="padding-top:12px"><b>🏃 러닝 거리</b></p><div class="ms-stats">${[['이번 주', 'week'], ['이번 달', 'month'], ['전체', 'total']].map(([l, k]) => `<div><span>${l}</span><b>${km(run[k])}</b></div>`).join('')}</div>`;
    return;
  }
  ui.kind ||= RUN_VIEWS.some(([k]) => k === localStorage.getItem(VIEW_KEY)) ? localStorage.getItem(VIEW_KEY) : 'week';
  const today = todayKST();
  const goals = self ? goalProgress(run.days, run.goals, today) : [];
  box.innerHTML = `<div class="row between rn-head"><b>🏃 러닝 거리</b><span class="small muted">전체 ${km(run.total)}</span></div>
    <div class="seg" data-seg="run"><span class="seg-pill"></span>${RUN_VIEWS.map(([k, l]) => `<button data-v="${k}" class="${k === ui.kind ? 'on' : ''}">${l}</button>`).join('')}</div>
    <div class="rn-view"></div>
    ${self ? `<div class="rn-goals">${goals.map(p => `<div class="rn-goal"><div class="row between small"><span class="muted">🎯 ${p.label}</span><b>${km(p.done)} / ${km(p.goal)}</b></div>
        <div class="progress" role="progressbar" aria-label="${p.label}" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.floor(p.ratio * 100)}"><i style="width:${p.ratio * 100}%"></i></div>
        <p class="tiny muted">${p.reached ? '목표를 채웠어요! 🎉' : `${km(p.left)} 남았어요`}</p></div>`).join('')}
      <button class="btn ghost block rn-set" data-run="goal">${goals.length ? '목표 고치기' : '🎯 러닝 목표 정하기'}</button></div>` : ''}`;
  const view = box.querySelector('.rn-view');
  const paint = () => {
    const v = runView(run.days, ui.kind, ui.from, today);
    const max = Math.max(...v.bars.map(b => b.value), 0);
    const info = b => (b ? `${b.name} · ${b.value ? km(b.value) : '기록 없음'}` : v.runDays ? `달린 날 ${v.runDays}일` : '아직 달린 기록이 없어요');
    view.innerHTML = `<div class="rn-nav"><button class="icon-btn" data-run="prev" aria-label="이전 기간" ${v.hasPrev ? '' : 'disabled'}>‹</button><b>${v.title}</b><button class="icon-btn" data-run="next" aria-label="다음 기간" ${v.hasNext ? '' : 'disabled'}>›</button></div>
      <p class="rn-total">${km(v.total)}</p><p class="small muted rn-info" aria-live="polite">${info()}</p>
      <div class="rn-plot rn-${v.kind}" role="img" aria-label="${v.title} 러닝 ${km(v.total)}. ${v.bars.filter(b => b.value).map(b => `${b.name} ${km(b.value)}`).join(', ')}">${v.bars.map((b, i) => `<div class="rn-col ${b.now ? 'now' : ''} ${b.future ? 'future' : ''}" data-i="${i}">
        <div class="rn-track"><i style="height:${max && b.value ? Math.max(3, (b.value / max) * 100) : 0}%"></i></div><span>${b.label}</span></div>`).join('')}</div>`;
    const plot = view.querySelector('.rn-plot');
    const pick = e => {
      const c = e.target.closest('.rn-col'); if (!c) return;
      const was = c.classList.contains('sel');
      if (was && e.type === 'pointerover') return;
      plot.querySelectorAll('.sel').forEach(x => x.classList.remove('sel'));
      if (was) { view.querySelector('.rn-info').textContent = info(); return; }
      c.classList.add('sel'); view.querySelector('.rn-info').textContent = info(v.bars[c.dataset.i]);
    };
    plot.addEventListener('click', e => { if (matchMedia('(hover: none)').matches || !e.target.closest('.sel')) pick(e); });
    if (matchMedia('(hover: hover)').matches) plot.addEventListener('pointerover', pick);
    view.querySelector('[data-run=prev]').onclick = () => { ui.from = movePeriod(v.kind, v.from, -1); paint(); };
    view.querySelector('[data-run=next]').onclick = () => { ui.from = movePeriod(v.kind, v.from, 1); paint(); };
  };
  segControl(box.querySelector('[data-seg=run]'), k => { ui.kind = k; ui.from = null; localStorage.setItem(VIEW_KEY, k); paint(); });
  box.querySelector('[data-run=goal]')?.addEventListener('click', () => openRunGoals(run.goals));
  paint();
}
