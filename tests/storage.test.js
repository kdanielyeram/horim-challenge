// 사진 저장소 규칙(크기·종류·경로·개수 제한)을 Supabase storage 를 흉내 낸 표로 시험한다.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';

const SCHEMA = readFileSync(process.env.SCHEMA_FILE || new URL('../supabase/schema.sql', import.meta.url), 'utf8');
const UID = '00000000-0000-0000-0000-0000000000a1';
let db, mid;

async function as(uid, sql, params = []) {
  await db.exec('reset role');
  await db.query(`select set_config('test.uid', $1, false)`, [uid]);
  await db.exec('set role authenticated');
  try { return (await db.query(sql, params)).rows; } finally { await db.exec('reset role'); }
}
const upload = name => as(UID, `insert into storage.objects (bucket_id, name) values ('photos', $1)`, [name]);
const uuid = i => `${String(i).padStart(8, '0')}-0000-4000-8000-000000000000`;

before(async () => {
  db = new PGlite({ extensions: { pgcrypto } });
  await db.exec(`
    create role anon nologin; create role authenticated nologin;
    create schema auth;
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
    create schema storage;
    create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
    create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text);
    create function storage.foldername(name text) returns text[] language sql immutable as $$ select (string_to_array(name, '/'))[1:array_length(string_to_array(name, '/'), 1) - 1] $$;
    alter table storage.objects enable row level security;
    grant usage on schema auth, public, storage to anon, authenticated;
    grant execute on function auth.uid() to anon, authenticated;
    grant execute on function storage.foldername(text) to authenticated;
    grant select, insert, delete on storage.objects to authenticated;`);
  await db.exec(SCHEMA);
  await db.exec(SCHEMA);
  await db.exec(`update settings set join_code = '0000'`);
  await db.query(`select set_config('test.uid', $1, false)`, [UID]);
  mid = (await db.query(`select register('0000', '사진왕', '1234', '고1', '', '흰띠') as r`)).rows[0].r.id;
});

test('photos bucket is private, JPEG only, 3MB per file', async () => {
  const [b] = (await db.query(`select public, file_size_limit, allowed_mime_types from storage.buckets where id = 'photos'`)).rows;
  assert.equal(b.public, false);
  assert.equal(Number(b.file_size_limit), 3 * 1024 * 1024);
  assert.deepEqual(b.allowed_mime_types, ['image/jpeg']);
});

test('upload only to own folder with an app-made file name', async () => {
  await upload(`${mid}/${uuid(1)}.jpg`);
  await assert.rejects(upload(`${mid}/evil.html`), /row-level security/);
  await assert.rejects(upload(`${mid}/${uuid(2)}.svg`), /row-level security/);
  await assert.rejects(upload(`${UID}/${uuid(3)}.jpg`), /row-level security/);
  await assert.rejects(upload(`${mid}/sub/${uuid(4)}.jpg`), /row-level security/);
});

test('one member cannot fill the storage: 500 photos at most', async () => {
  await db.query(`insert into storage.objects (bucket_id, name) select 'photos', $1 || '/' || gen_random_uuid() || '.jpg' from generate_series(1, 498)`, [mid]);
  await upload(`${mid}/${uuid(5)}.jpg`);
  await assert.rejects(upload(`${mid}/${uuid(6)}.jpg`), /row-level security/);
});
