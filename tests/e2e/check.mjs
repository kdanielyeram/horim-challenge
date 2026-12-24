// 자동 화면 검사: 화면 없는 크롬을 폰 크기(375×812, 터치)로 켜서 데모 앱의 모든 탭·화면·팝업을
// 밝은 화면·어두운 화면 두 번 둘러보고(tour.js + audit.js) 문제를 모아 보여 준다.
// 실행: npm run check   (문제가 있으면 실패로 끝난다 → 올리기 전에 막는다)
import { createServer } from 'node:http';
import { readFile, mkdtemp, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join, extname, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const CHROME = process.env.CHROME || ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/chromium'].find(existsSync);
if (!CHROME) { console.error('크롬을 찾지 못했어요 (CHROME=경로 로 알려 주세요)'); process.exit(2); }

// 밝은·어두운 화면 × 사범·수련생 = 서로 상관없는 네 검사를 저마다 새 크롬으로 동시에 돌린다(각자 가입부터).
if (!process.env.CHECK_PART) {
  const parts = ['light:coach', 'light:kid', 'dark:coach', 'dark:kid'];
  const out = await Promise.all(parts.map(p => new Promise(ok => {
    let text = '';
    const c = spawn(process.execPath, [fileURLToPath(import.meta.url)], { env: { ...process.env, CHECK_PART: p } });
    c.stdout.on('data', d => { text += d; }); c.stderr.on('data', d => { text += d; });
    c.on('close', code => ok({ p, code, text }));
  })));
  const bad = out.filter(x => x.code !== 0);
  bad.forEach(x => console.log(`[${x.p}] ${x.text}`));
  if (!bad.length) console.log('화면 검사: 밝은 화면·어두운 화면 모두 문제 없음 ✓');
  process.exit(bad.length ? 1 : 0);
}
const [SCHEME, ROLE] = process.env.CHECK_PART.split(':');

// 1) 앱 파일을 그대로 내보내되, 서버 주소만 비워서 이 기기 데모 모드로 (실제 회원 데이터는 건드리지 않음)
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.svg': 'image/svg+xml', '.jpg': 'image/jpeg' };
const server = createServer(async (req, res) => {
  const path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)).replace(/^(\.\.[/\\])+/, '');
  const file = join(ROOT, path.endsWith('/') ? `${path}index.html` : path);
  if (!file.startsWith(ROOT)) { res.writeHead(403).end(); return; }
  try {
    let body = await readFile(file);
    if (path === '/js/config.js') body = Buffer.from(body.toString().replace(/^export const SUPABASE_URL = .*$/m, "export const SUPABASE_URL = '';"));
    res.writeHead(200, { 'content-type': TYPES[extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' }).end(body);
  } catch { res.writeHead(404).end(); }
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}/`;

// 2) 화면 없는 크롬
const profile = await mkdtemp(join(tmpdir(), 'horim-check-'));
const chrome = spawn(CHROME, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check', '--disable-gpu', 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
const wsUrl = await new Promise((resolve, reject) => {
  let buf = '';
  const t = setTimeout(() => reject(new Error('크롬이 켜지지 않았어요')), 20000);
  chrome.stderr.on('data', d => { buf += d; const m = buf.match(/DevTools listening on (ws:\/\/\S+)/); if (m) { clearTimeout(t); resolve(m[1]); } });
});

// 3) 크롬 원격 조종(CDP) — 아주 작은 클라이언트
const ws = new WebSocket(wsUrl);
await new Promise(r => ws.addEventListener('open', r, { once: true }));
let seq = 0;
const waiting = new Map();
const events = [];
ws.addEventListener('message', ({ data }) => {
  const m = JSON.parse(data);
  if (m.id && waiting.has(m.id)) { const { resolve, reject } = waiting.get(m.id); waiting.delete(m.id); m.error ? reject(new Error(m.error.message)) : resolve(m.result); }
  else if (m.method === 'Runtime.bindingCalled' && m.params.name === '__cdp') onBridge(m.sessionId, JSON.parse(m.params.payload)).catch(e => console.error(e));
  else if (m.method) events.push(m);
});
async function onBridge(s, msg) {
  if (msg.type === 'tap') {
    for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) await send('Input.dispatchMouseEvent', { type, x: msg.x, y: msg.y, button: 'left', clickCount: 1 }, s);
  } else if (msg.type === 'back') {
    for (const type of ['rawKeyDown', 'keyUp']) await send('Input.dispatchKeyEvent', { type, key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 }, s);
  }
  await send('Runtime.evaluate', { expression: `window.__cdpDone[${msg.id}]?.()` }, s);
}
const send = (method, params = {}, sessionId) => new Promise((resolve, reject) => { const id = ++seq; waiting.set(id, { resolve, reject }); ws.send(JSON.stringify({ id, method, params, sessionId })); });

const problems = [];
const done = async code => { try { ws.close(); } catch { /* */ } chrome.kill(); server.close(); await rm(profile, { recursive: true, force: true }).catch(() => {}); process.exit(code); };
const timer = setTimeout(() => { console.error('검사가 너무 오래 걸려서 멈췄어요'); done(2); }, 480000);   // 화면이 늘어 8분까지

try {
  for (const scheme of [SCHEME]) {
    const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
    const { sessionId: s } = await send('Target.attachToTarget', { targetId, flatten: true });
    await send('Runtime.enable', {}, s);
    await send('Page.enable', {}, s);
    await send('Emulation.setDeviceMetricsOverride', { width: 375, height: 812, deviceScaleFactor: 2, mobile: true }, s);
    await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 }, s);
    await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: scheme }] }, s);
    // 페이지 → 검사기 다리: 실제 탭(마우스 누르고 떼기)과 뒤로 가기(Esc = 안드로이드 뒤로 가기와 같은 '닫기 요청')
    await send('Runtime.addBinding', { name: '__cdp' }, s);
    const from = events.length;
    await send('Page.navigate', { url: base }, s);
    await new Promise(r => setTimeout(r, 3500));   // 시작 화면(1.5초)이 지나고 첫 화면이 뜰 때까지
    const evalIn = async expr => {
      const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true, userGesture: true }, s);
      if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
      return r.result.value;
    };
    const inject = async () => { for (const f of ['audit.js', 'signup.js', 'tour.js']) await evalIn(await readFile(join(ROOT, 'tests/e2e', f), 'utf8')); };
    await inject();
    const found = await evalIn('window.__signup()');            // 가입부터 실제로 해 본다
    await send('Page.reload', {}, s);                           // 예시 데이터를 넣었으니 다시 불러온다
    await new Promise(r => setTimeout(r, 2500));
    await inject();
    if (ROLE === 'coach') found.push(...(await evalIn('window.__tour()')).map(x => `사범: ${x}`));
    else {
    // 수련생으로도 둘러본다 (예시 데이터의 '민준', PIN 은 사범과 같게 넣어 둠)
    await evalIn(`(async () => { const { api } = await import('/js/data/api.js'); await api.auth.logout(); await api.auth.login({ nickname: '민준', pin: '1357' }); })()`);
    await send('Page.reload', {}, s);
    await new Promise(r => setTimeout(r, 2500));
    await inject();
    found.push(...(await evalIn('window.__tour({ coach: false })')).map(x => `수련생: ${x}`));
    }
    const name = scheme === 'dark' ? '어두운 화면' : '밝은 화면';
    for (const p of found) problems.push(`(${name}) ${p}`);
    // 페이지 밖에서 잡힌 오류(모듈을 못 불러옴 등)
    for (const e of events.slice(from)) {
      if (e.sessionId !== s) continue;
      if (e.method === 'Runtime.exceptionThrown') problems.push(`(${name}) JS 오류: ${e.params.exceptionDetails.exception?.description?.split('\n')[0] || e.params.exceptionDetails.text}`);
      if (e.method === 'Runtime.consoleAPICalled' && e.params.type === 'error') {
        const msg = e.params.args.map(a => a.value ?? a.description ?? '').join(' ');
        if (!/vibrate/i.test(msg)) problems.push(`(${name}) 콘솔 오류: ${msg.slice(0, 160)}`);
      }
    }
    await send('Target.closeTarget', { targetId });
  }
} catch (e) {
  problems.push(`검사 도중 멈춤: ${e.message}`);
}
clearTimeout(timer);
const unique = [...new Set(problems)];
if (unique.length) {
  console.log(`\n화면 검사: 문제 ${unique.length}개\n`);
  unique.forEach(p => console.log(`  ✗ ${p}`));
  await done(1);
} else {
  console.log('화면 검사: 밝은 화면·어두운 화면 모두 문제 없음 ✓');
  await done(0);
}
