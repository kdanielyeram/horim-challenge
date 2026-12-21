// 작성 중 자동 임시저장. 폼 안의 [name] 입력값을 localStorage 에 둔다.
const K = key => `horim:draft:${key}`;
const OPEN = 'horim:draft-open';
const RESUME_MS = 12 * 3600e3;
const resumers = {};

export const draft = {
  get(key) { try { return JSON.parse(localStorage.getItem(K(key))); } catch { return null; } },
  set(key, data) { localStorage.setItem(K(key), JSON.stringify(data)); },
  has(key) { return !!localStorage.getItem(K(key)); },
  clear(key) { localStorage.removeItem(K(key)); draft.putFiles(key, []); },
  // 사진처럼 큰 것은 IndexedDB 에. items: [{ file, crop, blob }] (지원 안 되는 브라우저에서는 조용히 건너뜀)
  async putFiles(key, items) {
    try { await idb('readwrite', st => (items.length ? st.put(items, key) : st.delete(key))); } catch { /* 저장 못 함 */ }
  },
  async getFiles(key) {
    try { return (await idb('readonly', st => st.get(key))) || []; } catch { return []; }
  },
  // 팝업이 열린 채 앱이 꺼지면(홈 버튼 뒤 폰이 앱을 정리 · 실수로 닫음) 다음에 켤 때 그 팝업을 다시 연다.
  // 사람이 직접 닫은 팝업, 아무것도 안 쓴 팝업, 12시간 지난 팝업은 다시 열지 않는다.
  onResume(type, fn) { resumers[type] = fn; },
  // opened 는 표를 돌려준다. closed(표)는 자기 표일 때만 지운다(닫히는 팝업이 방금 다시 연 팝업의 표시를 지우지 않게).
  opened(spec) {
    const tok = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    try { localStorage.setItem(OPEN, JSON.stringify({ ...spec, at: Date.now(), tok })); } catch { /* 괜찮다 */ }
    return tok;
  },
  closed(tok) {
    try { if (JSON.parse(localStorage.getItem(OPEN))?.tok !== tok) return; } catch { /* 깨졌으면 지운다 */ }
    localStorage.removeItem(OPEN);
  },
  resume() {
    let spec = null;
    try { spec = JSON.parse(localStorage.getItem(OPEN)); } catch { /* 깨졌으면 무시 */ }
    localStorage.removeItem(OPEN);
    if (!spec || !resumers[spec.type] || !draft.has(spec.key) || Date.now() - spec.at > RESUME_MS) return false;
    resumers[spec.type](spec);
    return true;
  },
  // 폼을 묶는다. onDirty(bool) 은 내용이 생겼는지 알려준다.
  bind(form, key, onDirty) {
    const read = () => {
      const o = {};
      form.querySelectorAll('[name]').forEach(i => {
        if (i.type === 'checkbox') o[i.name] = i.checked;
        else if (i.type === 'radio') { if (i.checked) o[i.name] = i.value; }
        else if (i.type !== 'file') o[i.name] = i.value;
      });
      return o;
    };
    const saved = draft.get(key);
    if (saved) {
      form.querySelectorAll('[name]').forEach(i => {
        if (!(i.name in saved)) return;
        if (i.type === 'checkbox') i.checked = !!saved[i.name];
        else if (i.type === 'radio') i.checked = saved[i.name] === i.value;
        else if (i.type !== 'file') i.value = saved[i.name];
      });
    }
    const isDirty = o => Object.values(o).some(v => v !== '' && v !== false && v != null);
    const save = () => {
      const o = read();
      if (isDirty(o)) draft.set(key, o); else draft.clear(key);
      onDirty?.(isDirty(o));
    };
    form.addEventListener('input', save);
    form.addEventListener('change', save);
    if (saved) onDirty?.(isDirty(read()));
    return { restored: !!saved, save, read };
  },
};

function idb(mode, fn) {
  return new Promise((ok, no) => {
    const open = indexedDB.open('horim-drafts', 1);
    open.onupgradeneeded = () => open.result.createObjectStore('files');
    open.onerror = () => no(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const tx = db.transaction('files', mode);
      const req = fn(tx.objectStore('files'));
      tx.oncomplete = () => { db.close(); ok(req?.result); };
      tx.onerror = tx.onabort = () => { db.close(); no(tx.error); };
    };
  });
}
