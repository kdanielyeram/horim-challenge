// 운동 메뉴와 챌린지 검증·설명.
export const GRADES = ['중3', '고1', '고2', '고3', '성인', '사범'];
// 반은 없다. 순위는 학년에서 정해지는 '부'로 나눈다 (데이터 이름은 예전처럼 cls).
export const DIVISIONS = ['중등부', '고등부', '성인부'];
export const CLASSES = DIVISIONS;
// 커뮤니티 글 고르기: 'all' · 부 이름(중등부/고등부/성인부, 사범님 제외) · 'coach'(지도진)
export const feedMatch = (filter, author) => filter === 'all'
  || (filter === 'coach' ? author.role === 'coach' : author.role !== 'coach' && author.cls === filter);
export const divisionOf = grade => (grade === '중3' ? '중등부' : ['고1', '고2', '고3'].includes(grade) ? '고등부' : '성인부');

// 띠: 유급자는 색마다 '높은' 단계가 있고(약 1년 6개월 뒤 1품), 성인부는 색 띠만 거쳐 단으로 간다.
const COLORS = ['흰띠', '노란띠', '초록띠', '파란띠', '빨간띠'];
const DAN = Array.from({ length: 9 }, (_, i) => `${i + 1}단`);
export const STUDENT_BELTS = [...COLORS.flatMap(c => [c, `높은 ${c}`]), '1품', '2품', '3품', '4품', ...DAN];
export const ADULT_BELTS = [...COLORS, ...DAN];
export const NOTICE_KINDS = ['공지', '훈련', '이벤트', '정보'];
export const beltsFor = grade => (divisionOf(grade) === '성인부' ? ADULT_BELTS : STUDENT_BELTS);

export const UNITS = {
  reps: { label: '횟수 × 세트' },
  sec: { label: '시간' },
  km: { label: '거리(km)' },
  kg: { label: '무게 × 횟수 × 세트' },
  done: { label: '완료만 체크' },
};

// 종목은 '세는 방식'이 같은 것끼리 묶는다. units 의 첫 번째가 그 종목의 기본 방식이다.
export const CATALOG = [
  {
    id: 'tkd', label: '태권도', icon: '🥋',
    groups: [
      { id: 'kicks', label: '기본발차기', sided: true, units: ['reps'],
        items: ['앞차기', '옆차기', '돌려차기', '내려차기', '뒤차기', '후려차기', '뒤후려차기', '턴차기', '나래차기'] },
      { id: 'spin', label: '회전 · 도약 발차기', units: ['reps'],
        items: ['회전발차기', '도약발차기', '540', '720', '역턴', '돌3방', '앞3방', '가위3방', '옆3방'] },
      { id: 'poomsae-geup', label: '품새 · 유급자', units: ['reps', 'done'],
        items: ['태극 1장', '태극 2장', '태극 3장', '태극 4장', '태극 5장', '태극 6장', '태극 7장', '태극 8장'] },
      { id: 'poomsae-dan', label: '품새 · 유단자', units: ['reps', 'done'],
        items: ['고려', '금강', '태백', '평원', '십진', '지태', '천권', '한수', '일여'] },
      { id: 'kyorugi', label: '겨루기 · 시간', units: ['sec', 'reps'],
        items: ['스텝', '미트 연속차기', '쉐도우 겨루기', '실전 겨루기'] },
      { id: 'flex', label: '유연성 · 시간', units: ['sec'],
        items: ['다리 찢기', '옆 찢기', '앉아 앞으로 숙이기', '나비 자세'] },
    ],
  },
  {
    id: 'body', label: '맨몸운동', icon: '💪',
    groups: [
      { id: 'upper', label: '상체 · 횟수', units: ['reps'],
        items: ['푸시업', '무릎 푸시업', '턱걸이', '친업', '딥스', '파이크 푸시업', '인버티드 로우'] },
      { id: 'lower', label: '하체 · 횟수', units: ['reps'],
        items: ['스쿼트', '점프스쿼트', '런지', '점프런지', '카프레이즈', '박스점프'] },
      { id: 'core', label: '복근 · 횟수', units: ['reps'],
        items: ['윗몸일으키기', '크런치', '레그레이즈', '러시안 트위스트', 'V업'] },
      { id: 'full', label: '전신 · 횟수나 시간', units: ['reps', 'sec'],
        items: ['버피', '마운틴클라이머', '점핑잭', '하이니'] },
      { id: 'hold', label: '버티기 · 시간', units: ['sec'],
        items: ['플랭크', '사이드 플랭크', '월싯', '할로우홀드', '매달리기', 'L-싯'] },
      { id: 'rope', label: '줄넘기 · 횟수나 시간', units: ['reps', 'sec'],
        items: ['줄넘기', '2단 뛰기', '엇갈아 뛰기'] },
    ],
  },
  {
    id: 'gym', label: '헬스', icon: '🏋️',
    groups: [
      { id: 'g-lower', label: '하체 · 무게', units: ['kg', 'reps'], items: ['바벨 스쿼트', '데드리프트', '레그프레스', '런지(중량)'] },
      { id: 'g-push', label: '밀기 · 무게', units: ['kg', 'reps'], items: ['벤치프레스', '오버헤드프레스', '중량 딥스'] },
      { id: 'g-pull', label: '당기기 · 무게', units: ['kg', 'reps'], items: ['바벨 로우', '랫풀다운', '중량 턱걸이'] },
      { id: 'machine', label: '유산소 기구 · 시간이나 거리', units: ['sec', 'km'], items: ['사이클', '로잉머신', '천국의 계단', '트레드밀'] },
    ],
  },
  {
    id: 'wod', label: '프사오 · 와드 · 러닝', icon: '🔥',
    groups: [
      { id: 'wod', label: '와드 · 수업', units: ['done', 'sec'], items: ['F45 수업', '오늘의 와드'] },
      { id: 'run', label: '러닝 · 거리나 시간', units: ['km', 'sec'], items: ['러닝', '인터벌 달리기', '걷기'] },
      { id: 'shuttle', label: '왕복달리기 · 횟수', units: ['reps'], items: ['왕복달리기', '계단 오르기'] },
    ],
  },
];

// 종목마다 실제로 세는 방식(첫 번째가 기본). 묶음 기본과 다른 종목만 적는다.
// 예: 마운틴클라이머·하이니는 보통 '30초', 버피·점핑잭은 '20회'로 센다.
export const ITEM_UNITS = {
  '스텝': ['sec'], '미트 연속차기': ['reps', 'sec'], '쉐도우 겨루기': ['sec'], '실전 겨루기': ['sec'],
  '버피': ['reps', 'sec'], '마운틴클라이머': ['sec', 'reps'], '점핑잭': ['reps', 'sec'], '하이니': ['sec', 'reps'],
  '줄넘기': ['reps', 'sec'], '2단 뛰기': ['reps', 'sec'], '엇갈아 뛰기': ['reps', 'sec'],
  '사이클': ['sec', 'km'], '로잉머신': ['sec', 'km'], '천국의 계단': ['sec'], '트레드밀': ['km', 'sec'],
  '러닝': ['km', 'sec'], '인터벌 달리기': ['sec', 'km'], '걷기': ['km', 'sec'],
  '왕복달리기': ['reps'], '계단 오르기': ['reps', 'sec'],
};
const groupOfItem = item => CATALOG.flatMap(c => c.groups).find(g => g.items.includes(item));
// 챌린지 만들기: 고른 종목의 세는 방식들
export const unitsOf = (item, group = groupOfItem(item)) => ITEM_UNITS[item] || group?.units || ['reps', 'sec'];

// 누적형 한 번 기록의 최대값 (supabase/schema.sql add_entry 와 같음)
export const MAX_ENTRY = { reps: 10000, sec: 86400, km: 300, kg: 100000, done: 1 };

export const SIDES = { L: '왼발', R: '오른발', both: '양발' };

export function dailyAmount(ch) {
  if (ch.unit === 'done') return 1;
  if (ch.unit === 'reps' || ch.unit === 'kg') return (Number(ch.perSet) || 0) * (Number(ch.sets) || 1);
  return Number(ch.target) || 0;
}

// 기간: 1~100일 정수 (서버 create_challenge 와 같음)
const okDays = d => (Number.isInteger(Number(d)) && Number(d) >= 1 && Number(d) <= 100 && String(d).trim() !== ''
  ? { ok: true } : { ok: false, field: 'days', msg: d ? '기간은 1~100일로 정해 주세요' : '며칠 동안 할지 골라 주세요' });
const pos = v => Number.isFinite(Number(v)) && Number(v) > 0;

export function validateChallenge(c) {
  if (!c.exercise || !String(c.exercise).trim()) return { ok: false, field: 'exercise', msg: '종목을 골라 주세요' };
  if (!UNITS[c.unit]) return { ok: false, field: 'unit', msg: '세는 방식을 골라 주세요' };
  if (c.mode !== 'daily' && c.mode !== 'total') return { ok: false, field: 'mode', msg: '기간 방식을 골라 주세요' };
  if (c.mode === 'total') {
    if (c.unit === 'done') return { ok: false, field: 'unit', msg: '누적형은 숫자로 세는 종목이어야 해요' };
    if (!pos(c.target)) return { ok: false, field: 'target', msg: '목표 숫자를 적어 주세요' };
    if (!c.endDate) return { ok: false, field: 'endDate', msg: '언제까지 할지 골라 주세요' };
    return okDays(c.days);
  }
  if (c.unit === 'reps' || c.unit === 'kg') {
    if (!pos(c.perSet)) return { ok: false, field: 'perSet', msg: '한 세트 횟수를 적어 주세요' };
    if (!pos(c.sets)) return { ok: false, field: 'sets', msg: '세트 수를 적어 주세요' };
    if (c.unit === 'kg' && !pos(c.weight)) return { ok: false, field: 'weight', msg: '무게를 적어 주세요' };
  } else if (c.unit !== 'done' && !pos(c.target)) {
    return { ok: false, field: 'target', msg: '목표를 적어 주세요' };
  }
  return okDays(c.days);
}

export function fmtSec(s) {
  s = Number(s);
  if (s % 60 === 0) return `${s / 60}분`;
  if (s > 60) return `${Math.floor(s / 60)}분 ${s % 60}초`;
  return `${s}초`;
}

export function fmtAmount(unit, n) {
  if (unit === 'sec') return fmtSec(n);
  if (unit === 'km') return `${Math.round(Number(n) * 10) / 10}km`;
  if (unit === 'done') return '완료';
  return `${n}회`;
}

export function goalText(c) {
  const name = c.side && SIDES[c.side] && c.side !== 'both' ? `${c.exercise} ${SIDES[c.side]}` : c.side === 'both' ? `${c.exercise} 양발` : c.exercise;
  if (c.mode === 'total') return `${name} ${fmtAmount(c.unit, c.target)}`;
  if (c.unit === 'reps') return `${name} ${c.perSet}회 × ${c.sets}세트`;
  if (c.unit === 'kg') return `${name} ${c.weight}kg ${c.perSet}회 × ${c.sets}세트`;
  return `${name} ${fmtAmount(c.unit, c.target)}`;
}

export function describe(c) {
  if (c.mode === 'total') return `${goalText(c)} · ${c.days}일 안에`;
  return `${goalText(c)} · 매일 · ${c.days}일`;
}

export function categoryOf(id) {
  return CATALOG.find(c => c.id === id);
}

// ── 운동 기록(기록하기 팝업). 기록은 커뮤니티에 저절로 올라간다.
export const WORKOUT_KINDS = [
  { key: 'poomsae', icon: '🥋', label: '품새', unit: 'sec' },
  { key: 'kyorugi', icon: '🥊', label: '겨루기', unit: 'sec' },
  { key: 'kick', icon: '🦵', label: '발차기', unit: 'reps' },
  { key: 'fitness', icon: '💪', label: '체력', unit: 'sec' },
  { key: 'run', icon: '🏃', label: '러닝', unit: 'km' },
  { key: 'etc', icon: '✨', label: '기타 운동', unit: 'sec' },
];
// 강도 1~10. 시간은 초로 저장(분·초로 입력), 러닝은 km, 발차기는 횟수.
export const INTENSITY_MAX = 10;
export const INTENSITY_MID = 5;
export const WORKOUT_MAX = { sec: 36000, km: 300, reps: 10000 };
// 쉬울수록 옅은, 힘들수록 진한 호림 빨강
export const intensityColor = n => `rgba(179, 32, 42, ${(0.12 + (Math.min(10, Math.max(1, n)) - 1) * (0.88 / 9)).toFixed(2)})`;
export const clock = sec => { const m = Math.floor(sec / 60), s = Math.round(sec % 60); return m && s ? `${m}분 ${s}초` : m ? `${m}분` : `${s}초`; };
export const workoutKind = key => WORKOUT_KINDS.find(k => k.key === key) || null;
// 기록하기에서 쓸 수 있는 세는 방식(횟수·시간·거리). 무게 운동은 횟수로, '완료만'은 시간으로 적는다.
export const REC_UNITS = { poomsae: ['reps', 'sec'], kyorugi: ['sec', 'reps'], kick: ['reps', 'sec'], fitness: ['reps', 'sec', 'km'], run: ['km', 'sec'], etc: ['sec', 'reps', 'km'] };
const toRec = u => (u === 'kg' ? 'reps' : u === 'done' ? 'sec' : u);
// 고른 세부 종목에 맞는 방식. 마지막에 고른 종목이 기준이고, 아무것도 안 골랐으면 종류의 기본.
export function recordUnits(kind, picked = [], myUnits = {}) {
  const allowed = REC_UNITS[kind] || ['sec'];
  const last = picked.at(-1);
  if (!last) return allowed;
  const own = (myUnits[last] ? [myUnits[last], ...unitsOf(last)] : unitsOf(last)).map(toRec);
  const out = [...new Set(own)].filter(u => allowed.includes(u));   // 그 종목에 맞는 방식만 보여 준다
  return out.length ? out : allowed;
}
const num = n => (Number.isInteger(n) ? String(n) : String(Math.round(n * 10) / 10));
// 피드 한 줄: "40분 30초 · 강도 7" / "5.5km · 강도 4" / 챌린지 "오늘 몫 완료"
// 기록하기의 세부 종목 = 챌린지 종목 목록과 같은 것
const KIND_GROUPS = { poomsae: ['poomsae-geup', 'poomsae-dan'], kick: ['kicks', 'spin'], kyorugi: ['kyorugi'], fitness: ['upper', 'lower', 'core', 'full', 'hold', 'rope', 'g-lower', 'g-push', 'g-pull'], etc: ['flex', 'wod', 'machine', 'shuttle'], run: ['run'] };
export const MAX_ITEMS = 5;
export function itemsFor(kind) {
  const ids = KIND_GROUPS[kind] || [];
  return CATALOG.flatMap(c => c.groups).filter(g => ids.includes(g.id)).map(g => ({ label: g.label, items: g.items }));
}
// ── 종목별 기록(세부 종목을 고르면 고른 순서대로 한 줄씩): { name, unit, amount, sets, weight }
// reps = 횟수 × 세트, sec = 시간(초) × 세트, kg = 무게 · 횟수 × 세트, km = 거리
export const PART_UNITS = ['reps', 'sec', 'kg', 'km'];
export const PART_MAX = { reps: 10000, sec: 36000, km: 300, kg: 1000, sets: 100 };
const isGym = item => ['g-lower', 'g-push', 'g-pull'].includes(groupOfItem(item)?.id);
export function partUnits(item, myUnit) {
  const own = myUnit ? [myUnit, ...(myUnit === 'kg' ? ['reps'] : [])] : isGym(item) ? ['kg', 'reps'] : unitsOf(item).map(u => (u === 'done' ? 'sec' : u));
  const out = [...new Set(own)].filter(u => PART_UNITS.includes(u));
  return out.length ? out : ['reps', 'sec'];
}
const r1 = n => Math.round(n * 10) / 10;
// 적은 값을 정리하고 틀리면 그 종목 이름을 넣어 알려 준다 (supabase/schema.sql log_workout 과 같은 규칙)
export function normParts(parts) {
  if (!Array.isArray(parts) || !parts.length) return [];
  if (parts.length > MAX_ITEMS) throw new Error(`세부 종목은 ${MAX_ITEMS}개까지 고를 수 있어요`);
  return parts.map(p => {
    const name = String(p?.name || '').trim().slice(0, 30);
    if (!name) throw new Error('종목 이름이 비어 있어요');
    const unit = PART_UNITS.includes(p.unit) ? p.unit : null;
    if (!unit) throw new Error(`${name}: 세는 방식을 골라 주세요`);
    const amount = unit === 'km' ? r1(Number(p.amount)) : Math.round(Number(p.amount));
    if (!(amount > 0)) throw new Error(`${name}: ${{ reps: '몇 회 했는지', kg: '몇 회 했는지', sec: '몇 분 몇 초 했는지', km: '몇 km 했는지' }[unit]} 적어 주세요`);
    if (amount > (unit === 'kg' ? PART_MAX.reps : PART_MAX[unit])) throw new Error(`${name}: 숫자가 너무 커요`);
    const out = { name, unit, amount };
    if (unit !== 'km') {
      const sets = p.sets === '' || p.sets == null ? 1 : Math.round(Number(p.sets));
      if (!(sets >= 1 && sets <= PART_MAX.sets)) throw new Error(`${name}: 세트는 1~${PART_MAX.sets}로 적어 주세요`);
      out.sets = sets;
    }
    if (unit === 'kg') {
      const weight = r1(Number(p.weight));
      if (!(weight > 0 && weight <= PART_MAX.kg)) throw new Error(`${name}: 무게(kg)를 적어 주세요`);
      out.weight = weight;
    }
    return out;
  });
}
// 종목별 기록을 하나로 합친 대표 숫자(첫 종목의 방식으로 같은 방식끼리 더한다). 무게 운동은 횟수로 센다.
export function partsTotal(parts) {
  const base = u => (u === 'kg' ? 'reps' : u);
  const unit = base(parts[0].unit);
  const amount = parts.filter(p => base(p.unit) === unit).reduce((t, p) => t + p.amount * (p.sets || 1), 0);
  return { unit, amount: unit === 'km' ? r1(amount) : amount };
}
// 러닝 계열은 이름이 달라도 한 덩어리로 친다: 러닝 챌린지에 트레드밀 기록도 들어간다 (supabase/schema.sql _is_run 과 같음)
export const RUN_FAMILY = ['러닝', '트레드밀', '인터벌 달리기', '걷기'];
// 챌린지에 셀 종목 줄. '러닝' 종류로 올린 기록은 세부 종목이 없거나 내가 추가한 이름이어도 러닝으로 친다(run 표시). (schema.sql _work_parts 와 같음)
export function workParts(w) {
  const run = w?.kind === 'run';
  if (Array.isArray(w?.parts) && w.parts.length) return run ? w.parts.map(p => ({ ...p, run: true })) : w.parts;
  return run && Number(w.amount) > 0 ? [{ name: '러닝', unit: w.unit, amount: Number(w.amount), sets: 1, run: true }] : [];
}
export const sameExercise = (exercise, p) => {
  const a = String(exercise || '').trim(), b = String(p?.name || '').trim();
  return a === b || (RUN_FAMILY.includes(a) && (p?.run === true || RUN_FAMILY.includes(b)));
};
// 일반 기록 → 진행 중인 챌린지 몫 (supabase/schema.sql _share 와 같은 규칙)
// 같은 종목(러닝 계열은 한 덩어리) + 맞는 세는 방식만 더한다. 횟수 챌린지는 무게 운동 횟수도 치고, 무게 챌린지는 정한 무게 이상만 친다.
export function challengeShare(ch, parts) {
  const same = (Array.isArray(parts) ? parts : []).filter(p => sameExercise(ch?.exercise, p));
  if (!same.length) return 0;
  if (ch.unit === 'done') return 1;
  const fits = p => (ch.unit === 'reps' ? p.unit === 'reps' || p.unit === 'kg'
    : ch.unit === 'kg' ? p.unit === 'kg' && Number(p.weight) >= (Number(ch.weight) || 0) : p.unit === ch.unit);
  const n = same.filter(fits).reduce((t, p) => t + Number(p.amount) * (p.unit === 'km' ? 1 : Number(p.sets) || 1), 0);
  return ch.unit === 'km' ? r1(n) : Math.round(n);
}
export function partText(p) {
  const x = p.sets > 1 ? ` × ${p.sets}세트` : '';
  if (p.unit === 'km') return `${num(p.amount)}km`;
  if (p.unit === 'sec') return `${clock(p.amount)}${x}`;
  if (p.unit === 'kg') return `${num(p.weight)}kg ${p.amount}회${x}`;
  return `${p.amount}회${x}`;
}
export function workoutSummary(w) {
  if (!w) return '';
  if (w.kind === 'challenge') {
    const u = { reps: '회', sec: '초', km: 'km', kg: 'kg' }[w.unit];
    return w.daily ? '오늘 몫 완료' : u ? `${num(w.amount)}${u}` : '완료';
  }
  if (w.parts?.length) return `${w.parts.map(p => `${p.name} ${partText(p)}`).join(' · ')} · 강도 ${w.intensity || INTENSITY_MID}`;
  return `${w.items?.length ? `${w.items.join(' · ')} · ` : ''}${w.unit === 'km' ? `${num(w.amount)}km` : w.unit === 'reps' ? `${num(w.amount)}회` : clock(w.amount)} · 강도 ${w.intensity || INTENSITY_MID}`;
}
