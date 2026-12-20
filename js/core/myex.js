// 내가 추가한 운동. 목록에 없는 운동을 이름과 세는 방식으로 저장해 두고 챌린지·기록에서 다시 쓴다.
// 이 기기에 저장된다. cat 은 챌린지 분류(tkd·body·gym·wod) 또는 기록 종류(rec:fitness 등).
import { CATALOG } from './catalog.js';

const KEY = 'horim:my-ex';
const EXTRA = { reps: 'sec', sec: 'reps', kg: 'reps', km: 'sec' };
export const MY_UNITS = { reps: '횟수', sec: '시간', kg: '무게', km: '거리' };
export const unitsFor = unit => [unit, EXTRA[unit]];

export function createMyExercises(storage) {
  const read = () => { try { const v = JSON.parse(storage.getItem(KEY) || '[]'); return Array.isArray(v) ? v : []; } catch { return []; } };
  const write = all => storage.setItem(KEY, JSON.stringify(all));
  const builtIn = cat => (CATALOG.find(c => c.id === cat)?.groups || []).flatMap(g => g.items);
  return {
    list: cat => read().filter(x => x.cat === cat).map(x => ({ name: x.name, unit: x.unit, units: unitsFor(x.unit) })),
    add(cat, name, unit) {
      name = String(name || '').trim().replace(/\s+/g, ' ');
      if (!name) throw new Error('운동 이름을 적어 주세요');
      if (name.length > 20) throw new Error('이름은 20자까지 적을 수 있어요');
      if (!MY_UNITS[unit]) throw new Error('세는 방식을 골라 주세요');
      const all = read();
      if (builtIn(cat).includes(name) || all.some(x => x.cat === cat && x.name === name)) throw new Error('이미 목록에 있는 운동이에요');
      all.push({ cat, name, unit });
      write(all);
      return { name, unit, units: unitsFor(unit) };
    },
    remove(cat, name) { write(read().filter(x => !(x.cat === cat && x.name === name))); },
  };
}
