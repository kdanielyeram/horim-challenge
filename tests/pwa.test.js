import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, readdirSync, statSync } from 'node:fs';

const root = new URL('../', import.meta.url);
const sw = readFileSync(new URL('sw.js', root), 'utf8');
const shell = [...sw.matchAll(/'\.\/([^']+)'/g)].map(m => m[1]);

test('every file in the offline cache list exists', () => {
  for (const f of shell) assert.ok(existsSync(new URL(f, root)), `missing: ${f}`);
});

test('every app module is in the offline cache list', () => {
  const walk = dir => readdirSync(new URL(dir, root)).flatMap(n => statSync(new URL(`${dir}/${n}`, root)).isDirectory() ? walk(`${dir}/${n}`) : [`${dir}/${n}`]);
  const js = walk('js').filter(f => f.endsWith('.js') && !f.endsWith('demo-seed.js'));
  for (const f of js) assert.ok(shell.includes(f), `not cached: ${f}`);
});

test('manifest icons exist and include a maskable one', () => {
  const m = JSON.parse(readFileSync(new URL('manifest.webmanifest', root), 'utf8'));
  for (const i of m.icons) assert.ok(existsSync(new URL(i.src, root)), i.src);
  assert.ok(m.icons.some(i => i.purpose === 'maskable'));
});

test('fix: one consistent version per cache, and the page switches as soon as a new version is ready', () => {
  const app = readFileSync(new URL('js/app.js', root), 'utf8');
  assert.match(sw, /skipWaiting/);
  assert.match(sw, /clients\.claim/);
  assert.doesNotMatch(sw, /const net = fetch\(e\.request\)\.then\(r => \{ if \(r\.ok\) cache\.put/, 'no stale-while-revalidate mixing of versions');
  assert.match(app, /controllerchange/);
  assert.match(app, /reg\.update\(\)/);
});

test('fix: a new version downloads fresh files, never the browser\'s short-term copies', () => {
  // GitHub Pages 는 파일을 10분 동안 재사용하게 한다 → 그냥 addAll 하면 새 버전 칸에 옛 파일이 담긴다
  assert.match(sw, /cache:\s*'reload'/);
  assert.doesNotMatch(sw, /addAll\(SHELL\)/);
});

test('fix: only this app\'s old caches are cleared (other apps on the same site keep theirs)', () => {
  assert.match(sw, /startsWith\('horimch-'\)/);
});

test('fix: a file missing from the cache is fetched fresh, not from the browser\'s short-term copy', () => {
  assert.match(sw, /fetch\(e\.request,\s*\{\s*cache:\s*'no-cache'\s*\}\)/);
});

test('launch screen is in the page itself (no gap after the phone\'s icon screen) and short', () => {
  const html = readFileSync(new URL('index.html', root), 'utf8');
  const app = readFileSync(new URL('js/app.js', root), 'utf8');
  const m = JSON.parse(readFileSync(new URL('manifest.webmanifest', root), 'utf8'));
  assert.match(html, /id="splash"[\s\S]*splash-512\.png/);
  assert.match(html, /no-splash/, 'reload must not show the logo');
  assert.equal(m.background_color.toUpperCase(), '#FFFFFF', 'phone icon screen and launch screen share the same white');
  const ms = Number(app.match(/SPLASH_MS = (\d+)/)[1]);
  assert.ok(ms <= 1600, `launch screen too long: ${ms}ms`);
});

test('the app frame is pinned to the screen and the page itself never scrolls (tab bar stays on screen)', () => {
  const css = readFileSync(new URL('css/base.css', root), 'utf8');
  // 폰마다 100dvh 를 다르게 재서 틀이 화면보다 길어지면, 화면 끝에서 페이지 전체가 밀려 아래 탭이 화면 밖으로 숨었다
  assert.match(css, /#app \{[^}]*position: fixed;[^}]*inset: 0;/);
  assert.doesNotMatch(css, /#app \{[^}]*height: 100dvh/);
  assert.match(css, /html, body \{[^}]*overflow: hidden;/);
});

test('security: only this app\'s own scripts run, and it only talks to our server', async () => {
  const { createHash } = await import('node:crypto');
  const html = readFileSync(new URL('index.html', root), 'utf8');
  const csp = html.match(/Content-Security-Policy" content="([^"]+)"/)[1];
  const url = readFileSync(new URL('js/config.js', root), 'utf8').match(/SUPABASE_URL = '([^']*)'/)[1];
  for (const [, code] of html.matchAll(/<script>([\s\S]*?)<\/script>/g)) assert.ok(csp.includes(`'sha256-${createHash('sha256').update(code).digest('base64')}'`), '페이지 안 스크립트를 고쳤으면 CSP 의 sha256 도 바꿔야 한다');
  assert.doesNotMatch(csp.match(/script-src[^;]*/)[0], /unsafe|https:|\*/);
  assert.ok(csp.includes(url) && csp.includes(url.replace('https:', 'wss:')), '서버 주소가 CSP 에 있어야 한다');
});

test('fix: the logo turns light only on a dark screen (chosen in the app or following the phone)', () => {
  const css = readFileSync(new URL('css/components.css', root), 'utf8');
  assert.match(css, /:root\[data-theme="dark"\] :is\(\.onb-logo, \.dark-logo-invert\) \{ filter: invert/);
  assert.match(css, /@media \(prefers-color-scheme: dark\) \{ :root:not\(\[data-theme="light"\]\) :is\(\.onb-logo, \.dark-logo-invert\) \{ filter: invert/);
  assert.doesNotMatch(css, /, \.dark-logo-invert \{ filter/, '밝은 화면에서 검은 로고가 하얗게 사라졌었다');
});
