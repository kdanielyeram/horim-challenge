// 한국 시간(UTC+9, 서머타임 없음) 날짜 유틸. 날짜 키는 'YYYY-MM-DD'.
const KST_OFFSET = 9 * 3600e3;
const DAY = 86400e3;
const pad = n => String(n).padStart(2, '0');

const keyFromUTC = d => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
const utcFromKey = key => {
  const [y, m, d] = key.split('-').map(Number);
  return Date.UTC(y, m - 1, d);
};

export function todayKST(now = new Date()) {
  return keyFromUTC(new Date(now.getTime() + KST_OFFSET));
}

export function addDays(key, n) {
  return keyFromUTC(new Date(utcFromKey(key) + n * DAY));
}

export function daysBetween(a, b) {
  return Math.round((utcFromKey(b) - utcFromKey(a)) / DAY);
}

export function startDateFor(option, now = new Date()) {
  const t = todayKST(now);
  return option === 'tomorrow' ? addDays(t, 1) : t;
}

export const BACKFILL_DAYS = 7;

export function canRecordOn(key, now = new Date()) {
  const t = todayKST(now);
  const diff = daysBetween(key, t);
  return diff >= 0 && diff < BACKFILL_DAYS;
}

export function isLate(key, now = new Date()) {
  return key < todayKST(now);
}

const WEEK = ['일', '월', '화', '수', '목', '금', '토'];

export function weekdayOf(key) {
  return new Date(utcFromKey(key)).getUTCDay();
}

export function labelOf(key, now = new Date()) {
  const diff = daysBetween(key, todayKST(now));
  if (diff === 0) return '오늘';
  if (diff === 1) return '어제';
  if (diff === -1) return '내일';
  const [, m, d] = key.split('-').map(Number);
  return `${m}/${d}(${WEEK[weekdayOf(key)]})`;
}

export function backfillChoices(now = new Date()) {
  const t = todayKST(now);
  return Array.from({ length: BACKFILL_DAYS }, (_, i) => {
    const key = addDays(t, -i);
    return { key, label: labelOf(key, now) };
  });
}

export function weekRange(key) {
  const wd = weekdayOf(key);            // 0 = 일
  const from = addDays(key, -((wd + 6) % 7));
  return { from, to: addDays(from, 6) };
}

export function monthRange(key) {
  const [y, m] = key.split('-').map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return { from: `${y}-${pad(m)}-01`, to: `${y}-${pad(m)}-${pad(last)}` };
}

export function monthGrid(key) {
  // 일요일 시작 6주 달력. null 은 빈 칸.
  const { from, to } = monthRange(key);
  const lead = weekdayOf(from);
  const total = daysBetween(from, to) + 1;
  const cells = [];
  for (let i = 0; i < lead; i++) cells.push(null);
  for (let i = 0; i < total; i++) cells.push(addDays(from, i));
  while (cells.length % 7) cells.push(null);
  return cells;
}

export function timeKST(iso) {
  const d = new Date(new Date(iso).getTime() + KST_OFFSET);
  return `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
}

export function relTime(iso, now = new Date()) {
  const s = Math.max(0, (now - new Date(iso)) / 1000);
  if (s < 60) return '방금';
  if (s < 3600) return `${Math.floor(s / 60)}분 전`;
  if (s < 86400) return `${Math.floor(s / 3600)}시간 전`;
  const d = Math.floor(s / 86400);
  if (d < 7) return `${d}일 전`;
  return labelOf(todayKST(new Date(iso)), now);
}

// 기록 시트: '오늘'을 고른 채 자정을 넘기면 저장 순간의 오늘로, 지난 날짜를 직접 골랐으면 그 날짜로.
export function recordDate({ picked, openedOn, now = new Date() }) {
  return picked === openedOn ? todayKST(now) : picked;
}
