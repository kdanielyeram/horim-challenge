import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanSlug, slugFrom, joinLink, createDojang, DEFAULT_DOJANG } from '../js/core/dojang.js';
import { createSupa } from '../js/data/supa.js';

const mem = (o = {}) => ({ getItem: k => o[k] ?? null, setItem: (k, v) => { o[k] = String(v); } });
const client = rpcs => {
  const calls = [];
  return { calls, auth: { getSession: async () => ({ data: { session: { user: { id: 'u' } } } }), onAuthStateChange: () => ({ data: {} }) },
    rpc: async (fn, args) => { calls.push([fn, args]); if (!rpcs[fn]) return { data: null, error: { code: 'PGRST202', message: 'not found' } }; return { data: rpcs[fn](args), error: null }; },
    channel: () => ({ on() { return this; }, subscribe() { return this; } }), storage: { from: () => ({ createSignedUrls: async () => ({ data: [], error: null }) }) } };
};
const member = { id: 'm1', nickname: '민준', grade: '고1', cls: '고등부', rank: '흰띠', role: 'member', status: 'approved' };

test('dojang address: only safe slugs, from a link or by hand', () => {
  assert.equal(cleanSlug(' Horim-Sinlim '), 'horim-sinlim');
  for (const bad of ['', null, 'a', '-ab', '신림', '<img src=x>', 'a b', 'a'.repeat(31)]) assert.equal(cleanSlug(bad), null, String(bad));
  assert.equal(slugFrom('https://x.io/horim-challenge/?d=horim-sinlim#a'), 'horim-sinlim');
  assert.equal(slugFrom('https://x.io/horim-challenge/'), DEFAULT_DOJANG);
  assert.equal(slugFrom('horim-sinlim'), 'horim-sinlim');
  assert.equal(slugFrom('https://x.io/?d=<script>'), null);
  assert.equal(joinLink('https://x.io/app/?open=1#z', 'horim-sinlim'), 'https://x.io/app/?d=horim-sinlim');
  assert.equal(joinLink('https://x.io/app/', DEFAULT_DOJANG), 'https://x.io/app/');
});
test('the phone remembers its dojang, a broken storage falls back to the first one', () => {
  const s = mem(); createDojang(s).set('horim-sinlim');
  assert.equal(createDojang(s).get(), 'horim-sinlim');
  assert.equal(createDojang({ getItem() { throw new Error('x'); } }).get(), DEFAULT_DOJANG);
});
test('first dojang works on a server that has not been updated yet', async () => {
  const c = client({ check_join_code: a => a.code === '0000', login: () => member });
  const api = await createSupa({ client: c, dojang: createDojang(mem()) });
  assert.deepEqual(await api.auth.checkCode('0000'), { coach: false, name: '' });
  assert.equal(await api.auth.checkCode('1'), null);
  await api.auth.login({ nickname: '민준', pin: '1234' });
  assert.deepEqual(c.calls.find(x => x[0] === 'login')[1], { nickname: '민준', pin: '1234' });
});
test('a branch sends its address; the server answer decides which dojang this phone belongs to', async () => {
  const dj = createDojang(mem()); dj.set('horim-sinlim');
  const c = client({ check_code: () => ({ ok: true, coach: true, dojang: 'horim-test', name: '시험점' }), register: () => ({ ...member, dojang: 'horim-test', dojangName: '시험점' }), dojang_info: () => null });
  const api = await createSupa({ client: c, dojang: dj });
  assert.deepEqual(await api.auth.checkCode('HC-1'), { coach: true, name: '시험점' });
  const me = await api.auth.register({ joinCode: 'HC-1', nickname: '민준', pin: '1234', grade: '고1', cls: '', rank: '흰띠' });
  assert.equal(c.calls.find(x => x[0] === 'register')[1].p_dojang, 'horim-sinlim');
  assert.equal(me.dojangName, '시험점'); assert.equal(dj.get(), 'horim-test');
  assert.equal(await api.dojang.info('nope'), null);
});
test('too many wrong codes is told apart from a wrong code', async () => {
  const api = await createSupa({ client: client({ check_code: () => ({ error: '가입 코드를 너무 많이 틀렸어요. 1시간 뒤에 다시 해 주세요' }) }), dojang: createDojang(mem()) });
  await assert.rejects(api.auth.checkCode('1'), /너무 많이/);
});
