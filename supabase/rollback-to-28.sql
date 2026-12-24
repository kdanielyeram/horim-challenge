-- 문제가 생겼을 때만: 스키마 29(여러 도장) → 28(도장 하나)로 되돌리기.
-- 순서: ① 이 파일 전체 실행 ② 예전 schema.sql(28, tests/fixtures/schema-v28.sql) 전체 실행. 회원·기록은 지워지지 않아요.
-- 두 번째 지점에 이미 회원이 있으면 자료가 섞이므로 멈춰요.
do $back$
declare t text; f record;
begin
  if exists (select 1 from members m join dojangs d on d.id = m.dojang_id where d.slug <> 'horim-default') then
    raise exception '다른 지점에 회원이 있어서 되돌릴 수 없어요';
  end if;
  update settings set join_code = (select join_code from dojangs where slug = 'horim-default') where id = 1;
  foreach t in array array['challenges', 'participations', 'entries', 'posts', 'cheers', 'comments', 'reports', 'notices', 'feedback', 'profile_cheers', 'guestbook'] loop
    execute format('drop trigger if exists stamp_dojang on %I', t);
  end loop;
  drop trigger if exists remember_gone on members;
  -- 규칙(정책)과 새 모양 함수를 걷어 내야 예전 파일이 제 모양으로 다시 만든다
  for f in select policyname, schemaname, tablename from pg_policies where schemaname = 'public' or (schemaname = 'storage' and policyname like 'horim\_photos\_%') loop
    execute format('drop policy %I on %I.%I', f.policyname, f.schemaname, f.tablename);
  end loop;
  foreach t in array array['members', 'challenges', 'participations', 'entries', 'posts', 'cheers', 'comments', 'reports', 'notices', 'feedback', 'profile_cheers', 'guestbook'] loop
    execute format('alter table %I drop column if exists dojang_id', t);
  end loop;
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public' and p.proname in ('register', 'login', 'check_nickname', 'check_code', 'dojang_info', 'current_dojang_id', 'photo_readable', 'photo_removable',
             '_stamp_dojang', '_remember_gone', '_member_home', '_own_photo', '_dojang', '_login_key', '_invite_hash', '_code_target', '_photo_dojang', '_coach_invite', '_open_dojang') loop
    execute format('drop function %s', f.sig);
  end loop;
  drop table coach_invites, gone_members, dojangs;
  delete from auth_fails;
end $back$;
