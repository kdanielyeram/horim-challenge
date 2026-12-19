// 작성 중 자동 임시저장. 폼 안의 [name] 입력값을 localStorage 에 둔다.
const K = key => `horim:draft:${key}`;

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
