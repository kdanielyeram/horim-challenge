import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = p => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

test('the public push key decodes to an uncompressed P-256 point (65 bytes, starts with 4)', async () => {
  globalThis.atob ??= s => Buffer.from(s, 'base64').toString('binary');
  const key = read('js/config.js').match(/VAPID_PUBLIC_KEY = '([^']+)'/)[1];
  const src = read('js/ui/push.js').match(/export const b64ToBytes = [\s\S]*?\n};/)[0].replace('export ', '');
  const b64ToBytes = new Function(`${src}; return b64ToBytes;`)();
  const bytes = b64ToBytes(key);
  assert.equal(bytes.length, 65);
  assert.equal(bytes[0], 4);
});

test('no private push key is ever in the app or the repo files we publish', () => {
  for (const f of ['js/config.js', 'js/ui/push.js', 'supabase/functions/push/index.ts', 'supabase/schema.sql', 'sw.js']) {
    assert.doesNotMatch(read(f), /VAPID_PRIVATE_KEY\s*=\s*'/, f);
  }
});

test('the service worker shows pushes and opens the notification list when tapped', () => {
  const sw = read('sw.js');
  assert.match(sw, /addEventListener\('push'/);
  assert.match(sw, /addEventListener\('notificationclick'/);
  assert.match(sw, /open=notifs/);
  assert.match(read('js/app.js'), /get\('open'\) === 'notifs'/);
});

test('the push function only sends a not-yet-sent, recent notification, and drops dead phones', () => {
  const fn = read('supabase/functions/push/index.ts');
  assert.match(fn, /\.is\('pushed_at', null\)/);
  assert.match(fn, /\.gt\('created_at', since\)/);
  assert.match(fn, /404 \|\| code === 410/);
  for (const k of ['cheer', 'comment', 'invite', 'pcheer', 'guest', 'partner']) assert.match(fn, new RegExp(`${k}: '`));
});
