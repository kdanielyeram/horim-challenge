-- 호림 챌린지 · Supabase 스키마
-- Supabase 대시보드 › SQL Editor 에 이 파일 전체를 붙여 넣고 Run 하세요. 여러 번 실행해도 괜찮아요.
-- 쓰기는 전부 아래 RPC 함수(security definer)로만 하고, 읽기는 RLS 로 "승인된 회원"에게만 열어요.

create extension if not exists pgcrypto;

-- ───────────────────────── 테이블
create table if not exists settings (
  id int primary key default 1 check (id = 1),
  -- 처음 가입 코드는 무작위 6자리. 지금은 도장(dojangs)마다 가입 코드가 있고, 이 표는 1호점으로 옮길 때와 되돌릴 때만 쓴다.
  join_code text not null default upper(substr(encode(gen_random_bytes(4), 'hex'), 1, 6))
);
insert into settings (id) values (1) on conflict do nothing;

create table if not exists members (
  id uuid primary key default gen_random_uuid(),
  nickname text not null check (char_length(nickname) between 2 and 10),
  grade text not null check (grade in ('중3', '고1', '고2', '고3', '성인', '사범')),
  cls text not null check (cls in ('중등부', '고등부', '성인부')),   -- '부'(학년에서 정해짐). 예전 이름이라 cls
  rank text not null default '' check (char_length(rank) <= 12),
  role text not null default 'member' check (role in ('member', 'coach')),
  status text not null default 'pending' check (status in ('pending', 'approved')),
  pin_hash text not null,
  failed int not null default 0,
  locked_until timestamptz,
  created_at timestamptz not null default now()
);
-- 프로필 사진(사진 저장소 경로: <회원 id>/<uuid>.jpg). 없으면 이름 첫 글자.
alter table members add column if not exists avatar text;
-- 예전 '반'(입시반·일반·성인) → 학년에서 정해지는 '부'로 바꾼다. 여러 번 실행해도 괜찮다.
alter table members drop constraint if exists members_cls_check;
update members set cls = case when grade = '중3' then '중등부' when grade in ('고1', '고2', '고3') then '고등부' else '성인부' end where cls is distinct from (case when grade = '중3' then '중등부' when grade in ('고1', '고2', '고3') then '고등부' else '성인부' end);
alter table members add constraint members_cls_check check (cls in ('중등부', '고등부', '성인부'));

create table if not exists devices (
  auth_uid uuid primary key,
  member_id uuid not null references members on delete cascade,
  created_at timestamptz not null default now()
);

create table if not exists challenges (
  id uuid primary key default gen_random_uuid(),
  created_by uuid references members on delete set null,
  title text not null default '',
  category text not null default '',
  exercise text not null check (char_length(exercise) between 1 and 30),
  side text check (side in ('L', 'R', 'both')),
  unit text not null check (unit in ('reps', 'sec', 'km', 'kg', 'done')),
  mode text not null check (mode in ('daily', 'total')),
  per_set numeric, sets numeric, weight numeric, target numeric,
  days int not null check (days between 1 and 100),
  end_date date,
  created_at timestamptz not null default now()
);

create table if not exists participations (
  id uuid primary key default gen_random_uuid(),
  challenge_id uuid not null references challenges on delete cascade,
  member_id uuid not null references members on delete cascade,
  status text not null check (status in ('invited', 'active', 'declined')),
  start_date date,
  invited_by uuid references members on delete set null,
  created_at timestamptz not null default now(),
  unique (challenge_id, member_id)
);

create table if not exists entries (
  id uuid primary key default gen_random_uuid(),
  participation_id uuid not null references participations on delete cascade,
  member_id uuid not null references members on delete cascade,
  date date not null,
  amount numeric not null check (amount > 0),
  memo text not null default '' check (char_length(memo) <= 80),
  late boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists entries_date_idx on entries (date);

create table if not exists posts (
  id uuid primary key default gen_random_uuid(),
  member_id uuid not null references members on delete cascade,
  text text not null default '' check (char_length(text) <= 1000),
  photos text[] not null default '{}' check (cardinality(photos) <= 4),
  challenge_tag jsonb,
  hidden boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists posts_created_idx on posts (created_at desc);

create table if not exists cheers (
  post_id uuid not null references posts on delete cascade,
  member_id uuid not null references members on delete cascade,
  created_at timestamptz not null default now(),
  primary key (post_id, member_id)
);

create table if not exists comments (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references posts on delete cascade,
  member_id uuid not null references members on delete cascade,
  text text not null check (char_length(text) between 1 and 300),
  created_at timestamptz not null default now()
);

create table if not exists reports (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references posts on delete cascade,
  member_id uuid not null references members on delete cascade,
  reason text not null default '',
  created_at timestamptz not null default now(),
  unique (post_id, member_id)
);

create table if not exists notices (
  id uuid primary key default gen_random_uuid(),
  member_id uuid references members on delete set null,
  text text not null check (char_length(text) between 1 and 1000),
  created_at timestamptz not null default now()
);
-- 공지 게시판: 제목 · 종류 · 맨 위 고정 (여러 번 실행해도 괜찮다)
alter table notices add column if not exists title text not null default '';
alter table notices add column if not exists category text not null default '공지';
alter table notices add column if not exists pinned boolean not null default false;
alter table notices drop constraint if exists notices_text_check;
alter table notices add constraint notices_text_check check (char_length(text) between 1 and 1000);
-- 운동 기록: 커뮤니티 글 = 기록(운동 기록 또는 챌린지 완료). 챌린지 기록을 취소하면 그 글도 함께 지워진다.
alter table posts add column if not exists workout jsonb;
alter table posts add column if not exists work_date date;
alter table posts add column if not exists entry_id uuid references entries on delete cascade;
-- 일반 운동 기록에서 챌린지에 넣은 몫: 그 기록을 지우면 같이 빠진다
alter table entries add column if not exists post_id uuid references posts on delete cascade;
create index if not exists entries_post_idx on entries (post_id) where post_id is not null;
create index if not exists posts_work_date_idx on posts (work_date);
-- 피드백: 회원이 보내고 사범님만 읽는다. 탈퇴하면 함께 지워진다.
create table if not exists feedback (
  id uuid primary key default gen_random_uuid(),
  member_id uuid not null references members on delete cascade,
  text text not null check (char_length(text) between 1 and 1000),
  created_at timestamptz not null default now()
);
alter table notices drop constraint if exists notices_category_check;
alter table notices add constraint notices_category_check check (category in ('공지', '훈련', '이벤트', '정보'));
alter table notices drop constraint if exists notices_title_check;
alter table notices add constraint notices_title_check check (char_length(title) <= 40);

create table if not exists notifications (
  id uuid primary key default gen_random_uuid(),
  member_id uuid not null references members on delete cascade,
  kind text not null check (kind in ('cheer', 'comment', 'invite')),
  ref_id uuid,
  from_id uuid references members on delete cascade,
  read boolean not null default false,
  created_at timestamptz not null default now()
);

-- 다른 사람 프로필: 응원하기(한 사람에게 하루 한 번) · 한 줄 남기기(짧은 글 + 사진 한 장)
alter table notifications drop constraint if exists notifications_kind_check;
alter table notifications add constraint notifications_kind_check check (kind in ('cheer', 'comment', 'invite', 'pcheer', 'guest', 'partner'));
create table if not exists profile_cheers (
  member_id uuid not null references members on delete cascade,   -- 응원받은 사람
  from_id uuid not null references members on delete cascade,
  day date not null,
  created_at timestamptz not null default now(),
  primary key (member_id, from_id, day)
);
create table if not exists guestbook (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references members on delete cascade,    -- 프로필 주인
  member_id uuid not null references members on delete cascade,   -- 남긴 사람
  text text not null check (char_length(text) between 1 and 100),
  photo text,
  created_at timestamptz not null default now()
);
create index if not exists guestbook_owner_idx on guestbook (owner_id, created_at desc);

-- 로그인·가입 코드 실패 기록(잠금·과다 시도 막기). 하루 지난 기록은 지운다.
-- 알림 설정과 폰 알림(푸시). 종류별로 끌 수 있고(끈 종류는 알림 자체를 만들지 않는다), 폰마다 푸시 주소를 둔다.
alter table notifications add column if not exists pushed_at timestamptz;   -- 폰으로 보낸 때(두 번 보내지 않게)
create table if not exists notif_prefs (
  member_id uuid primary key references members on delete cascade,
  off text[] not null default '{}'   -- 끈 알림 종류: cheer(응원) · talk(댓글·한 줄) · invite(받은 챌린지) · partner(함께 하는 친구 기록)
);
create table if not exists push_subs (
  endpoint text primary key check (endpoint like 'https://%' and char_length(endpoint) <= 1000),
  member_id uuid not null references members on delete cascade,
  p256dh text not null check (char_length(p256dh) <= 200),
  auth text not null check (char_length(auth) <= 100),
  created_at timestamptz not null default now()
);
create index if not exists push_subs_member_idx on push_subs (member_id);

-- 지운 글·방명록·프로필의 사진 경로. 앱이 Storage 에서 지우면 비우고, 못 지웠으면 다음에 앱을 열 때 다시 지운다.
create table if not exists photo_delete_queue (
  path text primary key,
  created_at timestamptz not null default now()
);
alter table photo_delete_queue enable row level security;

create table if not exists auth_fails (
  id bigserial primary key,
  auth_uid uuid,
  kind text not null check (kind in ('login', 'join')),
  key text not null default '',
  at timestamptz not null default now()
);
create index if not exists auth_fails_idx on auth_fails (kind, key, at);

-- ───────────────────────── 도장(지점)
-- 모든 자료에 도장 번호(dojang_id)를 달고, 읽기(RLS)와 쓰기(RPC) 모두 내 도장 것만 되게 한다.
-- 지점 열기 · 사범 초대는 이 SQL Editor 에서만 한다(앱에서는 부를 수 없다):
--   select * from _open_dojang('horim-sinlim', '호림태권도 신림점');   → 가입 코드와 사범 초대 코드(한 번만 쓸 수 있음, 14일)
--   select _coach_invite('horim-sinlim');                              → 초대 코드 다시 만들기(예전 것은 못 쓰게 된다)
--   update dojangs set active = false where slug = 'horim-sinlim';     → 지점 잠시 멈추기
create table if not exists dojangs (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9][a-z0-9-]{1,29}$'),
  name text not null check (char_length(name) between 1 and 30),
  join_code text not null default upper(substr(encode(gen_random_bytes(4), 'hex'), 1, 6)) check (char_length(join_code) between 4 and 12),
  brand_color text not null default '#111827' check (brand_color ~ '^#[0-9A-Fa-f]{6}$'),
  logo_url text check (logo_url is null or logo_url like 'https://%'),
  active boolean not null default true,
  created_at timestamptz not null default now()
);
alter table dojangs enable row level security;
-- 지금까지의 도장 하나 → 1호점
insert into dojangs (slug, name, join_code) select 'horim-default', '호림태권도', s.join_code from settings s where s.id = 1 on conflict (slug) do nothing;

-- 사범 초대: 코드 원문은 저장하지 않고 해시만 둔다
create table if not exists coach_invites (
  token_hash text primary key,
  dojang_id uuid not null references dojangs,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '14 days',
  used_at timestamptz,
  used_by uuid references members on delete set null
);
alter table coach_invites enable row level security;

-- 나간 회원의 번호와 도장만(이름 등은 없음): 남은 사진 파일을 같은 도장 사범님만 지울 수 있게
create table if not exists gone_members (id uuid primary key, dojang_id uuid not null references dojangs, at timestamptz not null default now());
alter table gone_members enable row level security;

-- 예전 자료는 모두 1호점으로. 회원이 있는 자료는 그 회원의 도장으로 채운다(여러 번 실행해도 이미 있는 값은 그대로).
do $dj$
declare t text; one uuid := (select id from dojangs where slug = 'horim-default');
begin
  alter table members add column if not exists dojang_id uuid references dojangs;
  update members set dojang_id = one where dojang_id is null;
  alter table members alter column dojang_id set not null;
  foreach t in array array['challenges', 'participations', 'entries', 'posts', 'cheers', 'comments', 'reports', 'notices', 'feedback', 'profile_cheers', 'guestbook'] loop
    execute format('alter table %I add column if not exists dojang_id uuid references dojangs', t);
    execute format('update %I x set dojang_id = coalesce((select m.dojang_id from members m where m.id = x.%I), $1) where x.dojang_id is null',
      t, case t when 'challenges' then 'created_by' else 'member_id' end) using one;
    execute format('alter table %I alter column dojang_id set not null', t);
    execute format('create index if not exists %I on %I (dojang_id)', t || '_dojang_idx', t);
  end loop;
  -- 이미 나간 회원의 대기 사진도 1호점 사범님이 지울 수 있게
  insert into gone_members (id, dojang_id)
  select distinct split_part(q.path, '/', 1)::uuid, one from photo_delete_queue q
  where split_part(q.path, '/', 1) ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    and not exists (select 1 from members m where m.id::text = split_part(q.path, '/', 1))
  on conflict do nothing;
end $dj$;
-- 닉네임은 도장 안에서만 겹치지 않으면 된다
drop index if exists members_nickname_uq;
create unique index if not exists members_dojang_nickname_uq on members (dojang_id, lower(nickname));

-- 마지막 안전망: 새 줄의 도장 번호를 회원에서 채우고, 서로 다른 도장이 섞인 줄은 DB 가 거절한다(함수에 실수가 있어도).
create or replace function _stamp_dojang() returns trigger language plpgsql security definer set search_path = public, extensions as $$
declare d uuid; other uuid;
begin
  if tg_table_name = 'challenges' then
    select dojang_id into d from members where id = new.created_by;
    if d is null then d := new.dojang_id; end if;
    other := d;
  else
    select dojang_id into d from members where id = new.member_id;
    if tg_table_name = 'participations' then select dojang_id into other from challenges where id = new.challenge_id;
    elsif tg_table_name = 'entries' then select dojang_id into other from participations where id = new.participation_id;
    elsif tg_table_name in ('cheers', 'comments', 'reports') then select dojang_id into other from posts where id = new.post_id;
    elsif tg_table_name = 'guestbook' then select dojang_id into other from members where id = new.owner_id;
    elsif tg_table_name = 'profile_cheers' then select dojang_id into other from members where id = new.from_id;
    else other := d; end if;
  end if;
  if d is distinct from other then raise exception '다른 도장의 자료예요'; end if;
  new.dojang_id := d;
  return new;
end $$;
create or replace function _remember_gone() returns trigger language plpgsql security definer set search_path = public, extensions as $$
begin insert into gone_members (id, dojang_id) values (old.id, old.dojang_id) on conflict do nothing; return old; end $$;
do $tr$
declare t text;
begin
  foreach t in array array['challenges', 'participations', 'entries', 'posts', 'cheers', 'comments', 'reports', 'notices', 'feedback', 'profile_cheers', 'guestbook'] loop
    execute format('drop trigger if exists stamp_dojang on %I', t);
    execute format('create trigger stamp_dojang before insert on %I for each row execute function _stamp_dojang()', t);
  end loop;
  drop trigger if exists remember_gone on members;
  create trigger remember_gone after delete on members for each row execute function _remember_gone();
end $tr$;

-- ───────────────────────── 도우미
create or replace function kst_today() returns date language sql stable as
$$ select (now() at time zone 'Asia/Seoul')::date $$;

create or replace function current_member_id() returns uuid language sql stable security definer set search_path = public, extensions as
$$ select member_id from devices where auth_uid = auth.uid() $$;

-- 내 도장(멈춘 도장이면 null → 아무것도 보이지 않는다)
create or replace function current_dojang_id() returns uuid language sql stable security definer set search_path = public, extensions as
$$ select m.dojang_id from members m join dojangs d on d.id = m.dojang_id and d.active where m.id = current_member_id() $$;

create or replace function is_approved() returns boolean language sql stable security definer set search_path = public, extensions as
$$ select current_dojang_id() is not null and exists (select 1 from members where id = current_member_id() and status = 'approved') $$;

create or replace function is_coach() returns boolean language sql stable security definer set search_path = public, extensions as
$$ select current_dojang_id() is not null and exists (select 1 from members where id = current_member_id() and status = 'approved' and role = 'coach') $$;

create or replace function member_json(m members) returns jsonb language sql immutable as
$$ select jsonb_build_object('id', m.id, 'nickname', m.nickname, 'grade', m.grade, 'cls', m.cls, 'rank', m.rank,
     'role', m.role, 'status', m.status, 'createdAt', m.created_at, 'avatar', m.avatar) $$;

-- 로그인·내 정보 응답: 회원 + 도장 주소·이름
create or replace function _member_home(m members) returns jsonb language sql stable security definer set search_path = public, extensions as
$$ select member_json(m) || jsonb_build_object('dojang', d.slug, 'dojangName', d.name) from dojangs d where d.id = m.dojang_id $$;

create or replace function _me() returns members language plpgsql stable security definer set search_path = public, extensions as $$
declare m members;
begin
  select * into m from members where id = current_member_id();
  if m.id is null then raise exception '다시 로그인해 주세요'; end if;
  return m;
end $$;

create or replace function _approved() returns members language plpgsql stable security definer set search_path = public, extensions as $$
declare m members := _me();
begin
  if m.status <> 'approved' then raise exception '사범님 승인 후 이용할 수 있어요'; end if;
  if current_dojang_id() is null then raise exception '지금은 이 도장에서 앱을 쓸 수 없어요. 사범님께 여쭤봐 주세요'; end if;
  return m;
end $$;

create or replace function _coach() returns members language plpgsql stable security definer set search_path = public, extensions as $$
declare m members := _approved();
begin
  if m.role <> 'coach' then raise exception '사범님만 할 수 있어요'; end if;
  return m;
end $$;

create or replace function _check_pin(pin text) returns void language plpgsql immutable as $$
begin
  if pin is null or pin !~ '^[0-9]{4}$' then raise exception 'PIN은 숫자 4자리예요'; end if;
end $$;

create or replace function _own_photo(p_path text, p_member uuid) returns boolean language sql immutable as
$$ select coalesce(p_path ~ ('^' || p_member::text || '/[0-9A-Za-z-]{1,40}\.jpg$'), false) $$;

create or replace function _notif_group(k text) returns text language sql immutable as
$$ select case k when 'pcheer' then 'cheer' when 'comment' then 'talk' when 'guest' then 'talk' else k end $$;
create or replace function _notify(target uuid, k text, ref uuid, src uuid) returns void language sql security definer set search_path = public, extensions as
$$ insert into notifications (member_id, kind, ref_id, from_id) select target, k, ref, src
   where target is distinct from src
     and not exists (select 1 from notif_prefs p where p.member_id = target and _notif_group(k) = any (p.off)) $$;

-- 실패를 남긴다
create or replace function _fail(p_kind text, p_key text) returns void language sql security definer set search_path = public, extensions as $$
  delete from auth_fails where at < now() - interval '1 day';
  insert into auth_fails (auth_uid, kind, key) values (auth.uid(), p_kind, p_key);
$$;

-- 잠겼으면 안내 문구, 아니면 null. p_key 는 로그인이면 '도장:닉네임', 가입이면 도장 번호.
-- 로그인: 같은 기기·같은 닉네임 10분에 5번, 모든 기기 합쳐 같은 닉네임 1시간에 20번 · 하루 60번(4자리 PIN 을 천천히 맞혀 보지 못하게), 한 기기 1시간에 30번.
-- 가입 코드: 한 기기 1시간에 10번, 한 도장 1시간에 300번.
-- 닉네임이 있든 없든 똑같이 센다(어떤 닉네임이 가입돼 있는지 알아낼 수 없게).
create or replace function _throttled(p_kind text, p_key text) returns text language plpgsql stable security definer set search_path = public, extensions as $$
begin
  if p_kind = 'login' then
    if (select count(*) from auth_fails f where f.kind = 'login' and f.key = p_key and f.at > now() - interval '1 day') >= 60 then
      return 'PIN을 너무 많이 틀려서 오늘은 잠겼어요. 사범님께 PIN 초기화를 부탁해 주세요';
    end if;
    if (select count(*) from auth_fails f where f.kind = 'login' and f.key = p_key and f.auth_uid = auth.uid() and f.at > now() - interval '10 minutes') >= 5
       or (select count(*) from auth_fails f where f.kind = 'login' and f.key = p_key and f.at > now() - interval '1 hour') >= 20 then
      return 'PIN을 여러 번 틀려서 잠겼어요. 10분쯤 뒤에 다시 해 주세요';
    end if;
    if (select count(*) from auth_fails f where f.kind = 'login' and f.auth_uid = auth.uid() and f.at > now() - interval '1 hour') >= 30 then
      return '로그인을 너무 많이 시도했어요. 1시간 뒤에 다시 해 주세요';
    end if;
  elsif p_kind = 'join' then
    if (select count(*) from auth_fails f where f.kind = 'join' and f.auth_uid = auth.uid() and f.at > now() - interval '1 hour') >= 10
       or (select count(*) from auth_fails f where f.kind = 'join' and f.key = p_key and f.key <> '' and f.at > now() - interval '1 hour') >= 300 then
      return '가입 코드를 너무 많이 틀렸어요. 1시간 뒤에 다시 해 주세요';
    end if;
  end if;
  return null;
end $$;

-- ───────────────────────── 가입 · 로그인
-- 주소(?d=)로 도장 찾기. 안 주면 1호점(예전 앱도 그대로 되게). 멈춘 도장은 없는 것으로 본다.
create or replace function _dojang(p_slug text) returns dojangs language sql stable security definer set search_path = public, extensions as
$$ select * from dojangs where slug = coalesce(nullif(lower(trim(p_slug)), ''), 'horim-default') and active $$;

create or replace function _login_key(d uuid, nick text) returns text language sql immutable as
$$ select coalesce(d::text, '') || ':' || lower(trim(coalesce(nick, ''))) $$;

-- 사범 초대 코드의 해시(빈칸·줄표·대소문자는 무시). 초대 코드 모양이 아니면 null
create or replace function _invite_hash(code text) returns text language sql immutable set search_path = public, extensions as
$$ select case when c ~ '^HC[0-9A-F]{20}$' then encode(digest(c, 'sha256'), 'hex') end from (select upper(regexp_replace(coalesce(code, ''), '[^0-9A-Za-z]', '', 'g')) as c) x $$;

-- 입력한 코드가 어느 도장의 무엇인지: 사범 초대 코드면 그 초대의 도장, 아니면 지금 도장의 가입 코드. 틀리면 null
create or replace function _code_target(code text, p_dojang text) returns jsonb language plpgsql stable security definer set search_path = public, extensions as $$
declare d dojangs; h text := _invite_hash(code);
begin
  if h is not null then
    select x.* into d from coach_invites i join dojangs x on x.id = i.dojang_id and x.active
      where i.token_hash = h and i.used_at is null and i.expires_at > now();
    return case when d.id is not null then jsonb_build_object('id', d.id, 'slug', d.slug, 'name', d.name, 'coach', true) end;
  end if;
  d := _dojang(p_dojang);
  return case when d.id is not null and trim(code) = d.join_code then jsonb_build_object('id', d.id, 'slug', d.slug, 'name', d.name, 'coach', false) end;
end $$;

-- 도장 이름·색(가입 전에도 보이는 공개 정보). 주소를 안 주면 내 도장, 로그인 전이면 1호점. 없는 도장이면 null
create or replace function dojang_info(p_slug text default null) returns jsonb language plpgsql stable security definer set search_path = public, extensions as $$
declare d dojangs;
begin
  if nullif(trim(p_slug), '') is null then select * into d from dojangs where id = current_dojang_id(); end if;
  if d.id is null then d := _dojang(p_slug); end if;
  return case when d.id is not null then jsonb_build_object('slug', d.slug, 'name', d.name, 'color', d.brand_color, 'logo', d.logo_url) end;
end $$;

create or replace function check_code(code text, p_dojang text default null) returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare msg text; t jsonb; k text := coalesce((_dojang(p_dojang)).id::text, '');
begin
  if auth.uid() is null then raise exception '세션이 없어요. 앱을 다시 열어 주세요'; end if;
  msg := _throttled('join', k);
  if msg is not null then return jsonb_build_object('error', msg); end if;
  t := _code_target(code, p_dojang);
  if t is null then
    perform _fail('join', k);
    return jsonb_build_object('error', '가입 코드가 맞지 않아요. 도장에 다시 확인해 주세요');
  end if;
  return jsonb_build_object('ok', true, 'coach', t->'coach', 'dojang', t->'slug', 'name', t->'name');
end $$;

-- 예전 앱이 부르는 모양(1호점)
create or replace function check_join_code(code text) returns boolean language plpgsql security definer set search_path = public, extensions as $$
declare r jsonb := check_code(code, null);
begin
  if r->>'error' like '%너무 많이%' then raise exception '%', r->>'error'; end if;
  return coalesce((r->>'ok')::boolean, false);
end $$;

-- 학년 → 부, 학년에 맞는 띠인지 (앱의 catalog.js 와 같은 목록)
create or replace function _division(g text) returns text language sql immutable as
$$ select case when g = '중3' then '중등부' when g in ('고1', '고2', '고3') then '고등부' else '성인부' end $$;
create or replace function _belt_ok(g text, r text) returns boolean language sql immutable as $$
  select coalesce(r = any (
    case when _division(g) = '성인부' then array['흰띠', '노란띠', '초록띠', '파란띠', '빨간띠']
         else array['흰띠', '높은 흰띠', '노란띠', '높은 노란띠', '초록띠', '높은 초록띠', '파란띠', '높은 파란띠', '빨간띠', '높은 빨간띠', '1품', '2품', '3품', '4품'] end
    || array['1단', '2단', '3단', '4단', '5단', '6단', '7단', '8단', '9단']), false) $$;

-- 가입 중 PIN 을 정하기 전에 닉네임(=로그인 아이디)이 비었는지 알려 준다. 가입 코드를 아는 사람만 물어볼 수 있다.
drop function if exists check_nickname(text, text);
create or replace function check_nickname(join_code text, nickname text, p_dojang text default null) returns jsonb language plpgsql security definer set search_path = public, extensions as $$
#variable_conflict use_variable
declare n text := trim(coalesce(nickname, '')); msg text; t jsonb; k text := coalesce((_dojang(p_dojang)).id::text, '');
begin
  if auth.uid() is null then raise exception '세션이 없어요. 앱을 다시 열어 주세요'; end if;
  msg := _throttled('join', k);
  if msg is not null then return jsonb_build_object('error', msg); end if;
  t := _code_target(join_code, p_dojang);
  if t is null then
    perform _fail('join', k);
    return jsonb_build_object('error', '가입 코드가 맞지 않아요. 처음부터 다시 해 주세요');
  end if;
  if char_length(n) not between 2 and 10 then return jsonb_build_object('error', '닉네임은 2~10자로 정해 주세요'); end if;
  if exists (select 1 from members x where x.dojang_id = (t->>'id')::uuid and lower(x.nickname) = lower(n)) then
    return jsonb_build_object('error', format('이미 ''%s'' 닉네임을 쓰는 회원이 있어요. %s07, %s_입시처럼 숫자나 글자를 붙여 주세요', n, n, n));
  end if;
  return jsonb_build_object('ok', true);
end $$;

drop function if exists register(text, text, text, text, text, text);
create or replace function register(join_code text, nickname text, pin text, grade text, cls text, rank text default '', p_dojang text default null)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
#variable_conflict use_variable
declare m members; n text := trim(nickname); msg text; t jsonb; k text := coalesce((_dojang(p_dojang)).id::text, ''); dj uuid; is_first boolean;
begin
  if auth.uid() is null then raise exception '세션이 없어요. 앱을 다시 열어 주세요'; end if;
  msg := _throttled('join', k);
  if msg is not null then return jsonb_build_object('error', msg); end if;
  t := _code_target(join_code, p_dojang);
  if t is null then
    perform _fail('join', k);   -- 실패 횟수를 남기려고 예외 대신 결과로 돌려준다
    return jsonb_build_object('error', '가입 코드가 맞지 않아요');
  end if;
  dj := (t->>'id')::uuid; is_first := (t->>'coach')::boolean;   -- 사범 초대 코드로 온 사람만 바로 사범님이 된다(맨 처음 가입했다고 되지 않는다)
  if grade is null or grade not in ('중3', '고1', '고2', '고3', '성인', '사범') then raise exception '현재는 중학교 3학년부터 참여할 수 있어요'; end if;
  if grade = '사범' and not is_first then raise exception '사범님도 먼저 성인으로 가입해 주세요. 다른 사범님이 "사범 지정"을 해 드려요'; end if;
  if not _belt_ok(grade, trim(coalesce(rank, ''))) then raise exception '띠를 골라 주세요 (흰띠부터 단까지)'; end if;
  perform _check_pin(pin);
  if char_length(n) not between 2 and 10 then raise exception '닉네임은 2~10자로 정해 주세요'; end if;
  if exists (select 1 from members x where x.dojang_id = dj and lower(x.nickname) = lower(n)) then raise exception '이미 쓰고 있는 닉네임이에요'; end if;
  perform pg_advisory_xact_lock(4242);
  if not is_first and (select count(*) from members x where x.dojang_id = dj and x.status = 'pending') >= 200 then
    raise exception '승인을 기다리는 사람이 너무 많아요. 사범님께 말해 주세요';
  end if;
  insert into members (dojang_id, nickname, grade, cls, rank, role, status, pin_hash)
  values (dj, n, grade, _division(grade), trim(rank), case when is_first then 'coach' else 'member' end,
          case when is_first then 'approved' else 'pending' end, crypt(pin, gen_salt('bf', 8)))
  returning * into m;
  if is_first then
    update coach_invites i set used_at = now(), used_by = m.id where i.token_hash = _invite_hash(join_code) and i.used_at is null;
    if not found then raise exception '이미 사용한 초대 코드예요'; end if;   -- 두 폰이 동시에 써도 한 명만
  end if;
  insert into devices (auth_uid, member_id) values (auth.uid(), m.id)
  on conflict (auth_uid) do update set member_id = excluded.member_id, created_at = now();
  return _member_home(m);
end $$;

drop function if exists login(text, text);
create or replace function login(nickname text, pin text, p_dojang text default null) returns jsonb language plpgsql security definer set search_path = public, extensions as $$
#variable_conflict use_variable
declare m members; dj uuid := (_dojang(p_dojang)).id; k text := _login_key((_dojang(p_dojang)).id, nickname); msg text; ok boolean;
begin
  if auth.uid() is null then raise exception '세션이 없어요. 앱을 다시 열어 주세요'; end if;
  msg := _throttled('login', k);
  if msg is not null then return jsonb_build_object('error', msg); end if;
  select * into m from members x where x.dojang_id = dj and lower(x.nickname) = lower(trim(coalesce(nickname, '')));
  if m.id is null then
    perform crypt(coalesce(pin, ''), gen_salt('bf', 8));   -- 없는 닉네임도 같은 시간이 걸리게
    ok := false;
  else
    ok := m.pin_hash is not distinct from crypt(coalesce(pin, ''), m.pin_hash);
  end if;
  if not ok then
    -- 실패 횟수를 남기려고 예외 대신 결과로 돌려준다. 닉네임이 없을 때와 PIN이 틀릴 때 문구가 같다.
    perform _fail('login', k);
    return jsonb_build_object('error', coalesce(_throttled('login', k), '닉네임 또는 PIN이 맞지 않아요'));
  end if;
  delete from auth_fails f where f.kind = 'login' and f.key = k and f.auth_uid = auth.uid();
  insert into devices (auth_uid, member_id) values (auth.uid(), m.id)
  on conflict (auth_uid) do update set member_id = excluded.member_id, created_at = now();
  return _member_home(m);
end $$;

create or replace function logout() returns void language sql security definer set search_path = public, extensions as
$$ delete from devices where auth_uid = auth.uid() $$;

create or replace function me() returns jsonb language sql stable security definer set search_path = public, extensions as
$$ select _member_home(m) from members m where m.id = current_member_id() $$;

create or replace function update_profile(p_nickname text default null, p_grade text default null, p_cls text default null, p_rank text default null)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare m members := _me(); n text; g text; r text;
begin
  if p_nickname is not null then
    n := trim(p_nickname);
    if char_length(n) not between 2 and 10 then raise exception '닉네임은 2~10자로 정해 주세요'; end if;
    if exists (select 1 from members x where x.dojang_id = m.dojang_id and lower(x.nickname) = lower(n) and x.id <> m.id) then raise exception '이미 쓰고 있는 닉네임이에요'; end if;
  end if;
  if p_grade is not null and p_grade not in ('중3', '고1', '고2', '고3', '성인', '사범') then raise exception '학년을 골라 주세요'; end if;
  if p_grade = '사범' and m.role <> 'coach' and m.grade <> '사범' then raise exception '사범 학년은 사범님만 고를 수 있어요'; end if;
  g := coalesce(p_grade, m.grade);
  r := coalesce(trim(p_rank), m.rank);
  -- 띠를 바꾸거나 학년을 바꾸면 그 학년에 맞는 띠여야 한다 (예전 회원의 빈 띠는 학년만 바꿀 때 그대로 둔다)
  if (p_rank is not null or (p_grade is not null and r <> '')) and not _belt_ok(g, r) then raise exception '띠를 다시 골라 주세요'; end if;
  update members set nickname = coalesce(n, nickname), grade = g, cls = _division(g), rank = r
  where id = m.id returning * into m;
  return _member_home(m);
end $$;

-- 프로필 사진 바꾸기/빼기. 예전 경로를 돌려줘서 앱이 예전 사진 파일을 지운다.
create or replace function _queue_photos(paths text[]) returns void language sql security definer set search_path = public, extensions as $$
  insert into photo_delete_queue (path) select x from unnest(coalesce(paths, '{}')) x where coalesce(x, '') <> '' on conflict do nothing;
$$;

-- 사진 폴더(회원 번호)가 어느 도장 것인지. gone: 이미 나간 회원까지 볼지
create or replace function _photo_dojang(p_path text, gone boolean) returns uuid language plpgsql stable security definer set search_path = public, extensions as $$
declare f text := split_part(coalesce(p_path, ''), '/', 1); d uuid;
begin
  if f !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then return null; end if;
  select dojang_id into d from members where id = f::uuid;
  if d is null and gone then select dojang_id into d from gone_members where id = f::uuid; end if;
  return d;
end $$;
-- 사진 저장소 규칙이 쓰는 두 가지: 볼 수 있나(우리 도장 회원 사진 · 나간 회원 것은 사범만), 지울 수 있나(내 것 · 우리 도장 사범)
create or replace function photo_readable(p_path text) returns boolean language sql stable security definer set search_path = public, extensions as
$$ select is_approved() and coalesce(_photo_dojang(p_path, is_coach()) = current_dojang_id(), false) $$;
create or replace function photo_removable(p_path text) returns boolean language sql stable security definer set search_path = public, extensions as
$$ select coalesce(split_part(p_path, '/', 1) = current_member_id()::text, false) or (is_coach() and coalesce(_photo_dojang(p_path, true) = current_dojang_id(), false)) $$;

-- 내가 지워도 되는 대기 사진(내 폴더 것, 사범은 우리 도장 전부). 지우고 나면 photo_queue_done 으로 비운다.
create or replace function photo_queue_take() returns text[] language plpgsql stable security definer set search_path = public, extensions as $$
begin
  perform _approved();
  return coalesce((select array_agg(path order by created_at) from (
    select path, created_at from photo_delete_queue
    where photo_removable(path) order by created_at limit 100) q), '{}');
end $$;

create or replace function photo_queue_done(p_paths text[]) returns void language plpgsql security definer set search_path = public, extensions as $$
begin
  perform _approved();
  delete from photo_delete_queue where path = any(coalesce(p_paths, '{}'))
    and (photo_removable(path));
end $$;

create or replace function set_avatar(p_path text) returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare m members := _approved(); old text := m.avatar;
begin
  if p_path is not null and p_path !~ ('^' || m.id::text || '/[0-9a-f-]{36}\.jpg$') then raise exception '사진 경로가 올바르지 않아요'; end if;
  update members set avatar = p_path where id = m.id returning * into m;
  if old is distinct from p_path then perform _queue_photos(array[old]); end if;
  return jsonb_build_object('member', _member_home(m), 'old', old);
end $$;

-- PIN 바꾸기: 로그인처럼 틀린 횟수를 세서 잠근다(잠금 해제된 폰을 잠깐 쥔 사람이 지금 PIN을 맞혀 보지 못하게).
-- 실패를 남기려고 예외 대신 {error} 로 돌려준다(예외면 남긴 실패도 되돌려진다). 잠금 없는 예전 change_pin 은 없앤다.
drop function if exists change_pin(text, text);
create or replace function update_pin(old_pin text, new_pin text) returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare m members := _me(); k text := _login_key(m.dojang_id, m.nickname); msg text;
begin
  msg := _throttled('login', k);
  if msg is not null then return jsonb_build_object('error', msg); end if;
  if m.pin_hash is distinct from crypt(coalesce(old_pin, ''), m.pin_hash) then
    perform _fail('login', k);
    return jsonb_build_object('error', coalesce(_throttled('login', k), '지금 PIN이 맞지 않아요'));
  end if;
  perform _check_pin(new_pin);
  update members set pin_hash = crypt(new_pin, gen_salt('bf', 8)) where id = m.id;
  delete from devices where member_id = m.id and auth_uid is distinct from auth.uid();   -- 다른 폰은 로그아웃
  delete from auth_fails f where f.kind = 'login' and f.key = k and f.auth_uid = auth.uid();
  return jsonb_build_object('ok', true);
end $$;

-- 탈퇴: 지울 사진 경로를 돌려주고(앱이 저장소에서 지움) 회원을 지우면 나머지는 연쇄 삭제.
create or replace function withdraw() returns text[] language plpgsql security definer set search_path = public, extensions as $$
declare m members := _me(); paths text[];
begin
  if m.role = 'coach' and not exists (select 1 from members x where x.dojang_id = m.dojang_id and x.role = 'coach' and x.status = 'approved' and x.id <> m.id) then
    raise exception '마지막 사범님은 탈퇴할 수 없어요. 다른 분을 먼저 사범으로 지정해 주세요';
  end if;
  select coalesce(array_agg(p), '{}') into paths from posts, unnest(photos) p where member_id = m.id;
  perform _queue_photos(paths || array[m.avatar] || array(select photo from guestbook where member_id = m.id));
  delete from members where id = m.id;
  return paths;
end $$;

-- ───────────────────────── 챌린지
create or replace function _daily_amount(c challenges) returns numeric language sql immutable as $$
  select case when c.unit = 'done' then 1
              when c.unit in ('reps', 'kg') then coalesce(c.per_set, 0) * coalesce(c.sets, 1)
              else coalesce(c.target, 0) end $$;

-- 숫자 칸: 비었거나 숫자가 아니면 null(원시 DB 오류 대신 아래에서 한국어로 안내)
create or replace function _num(t text) returns numeric language plpgsql immutable as $$
begin return nullif(trim(t), '')::numeric; exception when others then return null; end $$;

create or replace function create_challenge(ch jsonb, invite_ids uuid[] default '{}', start_option text default 'today', join_self boolean default true)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare m members := _approved(); c challenges; s date; pid uuid; mid uuid;
begin
  if coalesce(ch->>'days', '') !~ '^[0-9]{1,3}$' or (ch->>'days')::int not between 1 and 100 then
    raise exception '기간은 1~100일로 정해 주세요';
  end if;
  s := kst_today() + case when start_option = 'tomorrow' then 1 else 0 end;
  insert into challenges (created_by, title, category, exercise, side, unit, mode, per_set, sets, weight, target, days, end_date)
  values (m.id, coalesce(ch->>'title', ''), coalesce(ch->>'category', ''), ch->>'exercise', nullif(ch->>'side', ''),
          ch->>'unit', ch->>'mode', _num(ch->>'perSet'), _num(ch->>'sets'), _num(ch->>'weight'),
          _num(ch->>'target'), (ch->>'days')::int,
          case when ch->>'mode' = 'total' then s + (ch->>'days')::int - 1 end)
  returning * into c;
  if c.mode = 'total' and (c.target is null or c.target <= 0) then raise exception '목표 숫자를 적어 주세요'; end if;
  if c.mode = 'daily' and _daily_amount(c) <= 0 then raise exception '목표를 적어 주세요'; end if;
  if join_self then
    insert into participations (challenge_id, member_id, status, start_date) values (c.id, m.id, 'active', s);
  end if;
  foreach mid in array coalesce(invite_ids, '{}') loop
    if mid <> m.id and exists (select 1 from members where id = mid and status = 'approved' and dojang_id = m.dojang_id) then
      insert into participations (challenge_id, member_id, status, invited_by) values (c.id, mid, 'invited', m.id)
      on conflict do nothing returning id into pid;
      if pid is not null then perform _notify(mid, 'invite', pid, m.id); end if;
    end if;
  end loop;
  return to_jsonb(c);
end $$;

create or replace function challenge_class(ch jsonb, target_cls text, start_option text default 'today') returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare m members := _coach(); ids uuid[];
begin
  select coalesce(array_agg(id), '{}') into ids from members
  where dojang_id = m.dojang_id and status = 'approved' and id <> m.id and (target_cls = '전체' or cls = target_cls);
  return create_challenge(ch, ids, start_option, false);
end $$;

create or replace function respond_invite(part_id uuid, accept boolean, start_option text default 'today') returns void
language plpgsql security definer set search_path = public, extensions as $$
declare m members := _approved(); p participations; s date;
begin
  select * into p from participations where id = part_id and member_id = m.id;
  if p.id is null or p.status <> 'invited' then raise exception '이미 처리한 챌린지예요'; end if;
  s := kst_today() + case when start_option = 'tomorrow' then 1 else 0 end;
  -- 기간은 사람마다 "시작한 날부터 days일". 늦게 수락해도 다른 사람의 기한은 그대로.
  update participations set status = case when accept then 'active' else 'declined' end,
    start_date = case when accept then s end where id = p.id;
end $$;

create or replace function leave_challenge(part_id uuid) returns void language plpgsql security definer set search_path = public, extensions as $$
declare m members := _me();
begin
  delete from participations where id = part_id and member_id = m.id;
  if not found then raise exception '챌린지를 찾을 수 없어요'; end if;
end $$;

-- 함께 하는 친구들에게 알림(10명 이하 챌린지만 · 친구마다 하루 한 번). 반 전체 챌린지는 조용히.
create or replace function _tell_partners(cid uuid, mid uuid) returns void language plpgsql security definer set search_path = public, extensions as $$
begin
  if (select count(*) from participations q where q.challenge_id = cid and q.status <> 'declined') <= 10 then
    perform _notify(q.member_id, 'partner', cid, mid) from participations q
    where q.challenge_id = cid and q.status = 'active' and q.member_id <> mid
      and not exists (select 1 from notifications n where n.member_id = q.member_id and n.kind = 'partner' and n.ref_id = cid
                        and n.from_id = mid and (n.created_at at time zone 'Asia/Seoul')::date = kst_today());
  end if;
end $$;

-- 일반 운동 기록이 챌린지에 주는 몫 (js/core/catalog.js challengeShare 와 같은 규칙)
-- 같은 종목 이름 + 맞는 세는 방식만. 횟수 챌린지는 무게 운동 횟수도 치고, 무게 챌린지는 정한 무게 이상만 친다.
-- 러닝 계열은 이름이 달라도 한 덩어리로 친다 (js/core/catalog.js RUN_FAMILY 와 같음)
create or replace function _is_run(nm text) returns boolean language sql immutable as
$$ select coalesce(trim(nm) in ('러닝', '트레드밀', '인터벌 달리기', '걷기'), false) $$;
-- 챌린지에 셀 종목 줄. '러닝' 종류로 올린 기록은 세부 종목이 없거나 내가 추가한 이름이어도 러닝으로 친다(run 표시). 셀 것이 없으면 null
create or replace function _work_parts(w jsonb) returns jsonb language sql immutable set search_path = public, extensions as $$
  select case
    when jsonb_typeof(w->'parts') = 'array' and jsonb_array_length(w->'parts') > 0 then
      case when w->>'kind' = 'run' then (select jsonb_agg(x || '{"run": true}' order by o) from jsonb_array_elements(w->'parts') with ordinality t(x, o)) else w->'parts' end
    when w->>'kind' = 'run' and (w->>'amount')::numeric > 0 then
      jsonb_build_array(jsonb_build_object('name', '러닝', 'unit', w->>'unit', 'amount', (w->>'amount')::numeric, 'sets', 1, 'run', true))
  end
$$;
create or replace function _same_exercise(ex text, x jsonb) returns boolean language sql immutable set search_path = public, extensions as
$$ select coalesce(trim(x->>'name') = trim(ex), false) or (_is_run(ex) and (coalesce((x->>'run')::boolean, false) or _is_run(x->>'name'))) $$;

create or replace function _share(c challenges, parts jsonb) returns numeric language sql immutable set search_path = public, extensions as $$
  select case
    when jsonb_typeof(parts) is distinct from 'array'
      or not exists (select 1 from jsonb_array_elements(parts) x where _same_exercise(c.exercise, x)) then 0
    when c.unit = 'done' then 1
    else (select case when c.unit = 'km' then round(coalesce(sum(v), 0), 1) else round(coalesce(sum(v), 0)) end from (
      select (x->>'amount')::numeric * case when x->>'unit' = 'km' then 1 else coalesce((x->>'sets')::numeric, 1) end as v
      from jsonb_array_elements(parts) x
      where _same_exercise(c.exercise, x)
        and case c.unit when 'reps' then x->>'unit' in ('reps', 'kg')
                        when 'kg' then x->>'unit' = 'kg' and (x->>'weight')::numeric >= coalesce(c.weight, 0)
                        else x->>'unit' = c.unit end) t)
  end
$$;

create or replace function add_entry(part_id uuid, d date, amount numeric, memo text default '') returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare m members := _approved(); p participations; c challenges; e entries; today date := kst_today(); done numeric;
  amt numeric := amount; cap numeric;
begin
  select * into p from participations where id = part_id and member_id = m.id for update;
  if p.id is null or p.status <> 'active' then raise exception '진행 중인 챌린지가 아니에요'; end if;
  if d is null or d > today or d < today - 6 then raise exception '최근 7일까지만 기록할 수 있어요'; end if;
  if d < p.start_date then raise exception '아직 시작 전인 챌린지예요'; end if;
  select * into c from challenges where id = p.challenge_id;
  if d > p.start_date + c.days - 1 then raise exception '챌린지 기간이 끝난 날이에요'; end if;
  if c.mode = 'daily' then
    select coalesce(sum(x.amount), 0) into done from entries x where x.participation_id = p.id and x.date = d;
    if done >= _daily_amount(c) then raise exception '이미 완료한 날이에요'; end if;
    amt := _daily_amount(c);   -- 매일형은 "했다"만 받으니 하루 목표만큼 기록
  else
    if amt is null or amt <= 0 then raise exception '숫자를 적어 주세요'; end if;
    cap := case c.unit when 'reps' then 10000 when 'sec' then 86400 when 'km' then 300 when 'kg' then 100000 else 1 end;
    if amt > cap then raise exception '한 번에 기록할 수 있는 숫자를 넘었어요 (최대 %)', cap; end if;
  end if;
  insert into entries (participation_id, member_id, date, amount, memo, late)
  values (p.id, m.id, d, amt, left(coalesce(memo, ''), 80), d < today) returning * into e;
  perform _tell_partners(c.id, m.id);
  -- 커뮤니티에 저절로 올라간다
  insert into posts (member_id, text, workout, work_date, entry_id)
  values (m.id, e.memo, jsonb_build_object('kind', 'challenge', 'label', left(coalesce(nullif(c.title, ''), c.exercise), 60),
    'amount', amt, 'unit', c.unit, 'daily', c.mode = 'daily'), d, e.id);
  return to_jsonb(e);
end $$;

create or replace function remove_entry(entry_id uuid) returns void language plpgsql security definer set search_path = public, extensions as $$
declare m members := _me(); e entries;
begin
  select * into e from entries where id = entry_id;
  if e.id is null or e.member_id <> m.id then raise exception '본인 기록만 지울 수 있어요'; end if;
  if (e.created_at at time zone 'Asia/Seoul')::date <> kst_today() then raise exception '기록한 당일에만 취소할 수 있어요'; end if;
  delete from entries where id = e.id;
end $$;

-- 챌린지 기록 고치기(최근 7일 안의 내 기록): 숫자·메모. 커뮤니티 글도 같이 맞춘다. 매일형은 메모만.
create or replace function update_entry(p_entry_id uuid, p_amount numeric, p_memo text default '') returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare m members := _approved(); e entries; q participations; c challenges; amt numeric; cap numeric;
begin
  select * into e from entries where id = p_entry_id for update;
  if e.id is null or e.member_id <> m.id then raise exception '본인 기록만 고칠 수 있어요'; end if;
  if e.post_id is not null then raise exception '운동 기록에서 함께 더해진 몫이에요. 그 운동 기록을 고쳐 주세요'; end if;
  if e.date < kst_today() - 6 then raise exception '최근 7일 안의 기록만 고칠 수 있어요'; end if;
  select * into q from participations where id = e.participation_id;
  select * into c from challenges where id = q.challenge_id;
  if c.mode = 'daily' then
    amt := e.amount;
  else
    amt := p_amount;
    if amt is null or amt <= 0 then raise exception '숫자를 적어 주세요'; end if;
    cap := case c.unit when 'reps' then 10000 when 'sec' then 86400 when 'km' then 300 when 'kg' then 100000 else 1 end;
    if amt > cap then raise exception '한 번에 기록할 수 있는 숫자를 넘었어요 (최대 %)', cap; end if;
  end if;
  update entries set amount = amt, memo = left(trim(coalesce(p_memo, '')), 80) where id = e.id returning * into e;
  update posts set text = e.memo, workout = workout || jsonb_build_object('amount', amt) where entry_id = e.id;
  return to_jsonb(e);
end $$;

-- ───────────────────────── 커뮤니티
drop function if exists log_workout(text, numeric, int, text, text[], date);   -- 예전 모양(세부 종목 없음)
drop function if exists log_workout(text, numeric, int, text, text[], date, text[]);   -- 예전 모양(세는 방식 고정)
drop function if exists log_workout(text, numeric, int, text, text[], date, text[], text);   -- 예전 모양(종목별 기록 없음)
-- 운동 기록 내용 검사 → posts.workout (log_workout · update_workout 이 같이 쓴다)
create or replace function _workout_json(p_kind text, p_amount numeric, p_intensity int, p_items text[], p_unit text, p_parts jsonb) returns jsonb
language plpgsql immutable set search_path = public, extensions as $$
declare u text; cap numeric; amt numeric; w jsonb; its text[];
  pj jsonb; pts jsonb := '[]'; pn text; pu text; pa numeric; ps int; pw numeric; base text;
begin
  -- 시간은 초(분·초로 입력), 러닝은 km(소수 한 자리), 발차기는 횟수
  u := case when p_kind in ('poomsae', 'kyorugi', 'fitness', 'etc') then 'sec' when p_kind = 'kick' then 'reps' when p_kind = 'run' then 'km' end;
  if u is null then raise exception '운동 종류를 골라 주세요'; end if;
  -- 세부 종목에 맞춘 세는 방식(윗몸일으키기 → 횟수, 플랭크 → 시간). 그 종류에 없는 방식이면 기본으로.
  if p_unit is not null and p_unit = any (case p_kind when 'poomsae' then array['reps','sec'] when 'kyorugi' then array['sec','reps']
      when 'kick' then array['reps','sec'] when 'fitness' then array['reps','sec','km'] when 'run' then array['km','sec']
      else array['sec','reps','km'] end) then u := p_unit; end if;
  amt := case u when 'km' then round(p_amount, 1) else round(p_amount) end;
  -- 종목별 기록(최대 5개, 고른 순서대로): 횟수×세트 · 시간×세트 · 무게·횟수×세트 · 거리. 대표 숫자는 첫 종목 방식끼리 더한 값.
  if p_parts is not null and jsonb_typeof(p_parts) = 'array' and jsonb_array_length(p_parts) > 0 then
    if jsonb_array_length(p_parts) > 5 then raise exception '세부 종목은 5개까지 고를 수 있어요'; end if;
    for pj in select value from jsonb_array_elements(p_parts) loop
      pn := left(trim(coalesce(pj->>'name', '')), 30);
      if pn = '' then raise exception '종목 이름이 비어 있어요'; end if;
      pu := pj->>'unit';
      if pu is null or pu not in ('reps', 'sec', 'kg', 'km') then raise exception '%: 세는 방식을 골라 주세요', pn; end if;
      begin pa := (pj->>'amount')::numeric; exception when others then pa := null; end;
      pa := case pu when 'km' then round(pa, 1) else round(pa) end;
      if pa is null or pa <= 0 then raise exception '%: 숫자를 적어 주세요', pn; end if;
      if pa > (case pu when 'sec' then 36000 when 'km' then 300 else 10000 end) then raise exception '%: 숫자가 너무 커요', pn; end if;
      ps := null; pw := null;
      if pu <> 'km' then
        begin ps := coalesce(nullif(pj->>'sets', '')::numeric, 1); exception when others then ps := null; end;
        if ps is null or ps < 1 or ps > 100 then raise exception '%: 세트는 1~100으로 적어 주세요', pn; end if;
      end if;
      if pu = 'kg' then
        begin pw := round((pj->>'weight')::numeric, 1); exception when others then pw := null; end;
        if pw is null or pw <= 0 or pw > 1000 then raise exception '%: 무게(kg)를 적어 주세요', pn; end if;
      end if;
      pts := pts || jsonb_strip_nulls(jsonb_build_object('name', pn, 'unit', pu, 'amount', pa, 'sets', ps, 'weight', pw));
    end loop;
    base := case when pts->0->>'unit' = 'kg' then 'reps' else pts->0->>'unit' end;
    u := base;
    select coalesce(sum((x->>'amount')::numeric * coalesce((x->>'sets')::int, 1)), 0) into amt
      from jsonb_array_elements(pts) x where case when x->>'unit' = 'kg' then 'reps' else x->>'unit' end = base;
    amt := case u when 'km' then round(amt, 1) else round(amt) end;
    select array_agg(x->>'name' order by o) into its from jsonb_array_elements(pts) with ordinality t(x, o);
  end if;
  if amt is null or amt <= 0 then raise exception '숫자를 적어 주세요'; end if;
  cap := case u when 'sec' then 36000 when 'reps' then 10000 else 300 end;
  if jsonb_array_length(pts) = 0 and amt > cap then raise exception '한 번에 기록할 수 있는 숫자를 넘었어요 (최대 %)', cap; end if;   -- 종목별 기록은 종목마다 따로 확인했다
  w := jsonb_build_object('kind', p_kind, 'amount', amt, 'unit', u, 'intensity', case when p_intensity between 1 and 10 then p_intensity else 5 end);
  if jsonb_array_length(pts) > 0 then
    w := w || jsonb_build_object('parts', pts);
  else
    -- 세부 종목만(숫자 없이): 공백 정리 · 중복 제거 · 30자 · 최대 8개
    select coalesce(array_agg(x order by o), '{}') into its from (
      select x, min(o) as o from (select left(trim(v), 30) as x, o from unnest(coalesce(p_items, '{}')) with ordinality as t(v, o)) a
      where x <> '' group by x) b;
    its := its[1:8];
  end if;
  if cardinality(its) > 0 then w := w || jsonb_build_object('items', to_jsonb(its)); end if;
  return w;
end $$;

-- 일반 기록 한 개를 그날 진행 중인 내 챌린지에 넣는다(같은 종목 · 맞는 세는 방식). 피드 글은 따로 만들지 않는다.
-- 누적형은 그 몫만큼, 매일형은 그날 그 기록까지의 일반 기록을 합쳐 하루 목표를 채웠을 때 완료로. 넣은 목록을 돌려준다.
create or replace function _count_post(p posts, tell boolean) returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare pts jsonb := _work_parts(p.workout); d date := p.work_date; q participations; c challenges; sh numeric; ea numeric; dn numeric; cnt jsonb := '[]';
begin
  if jsonb_typeof(pts) is distinct from 'array' or jsonb_array_length(pts) = 0 or d is null then return cnt; end if;
  for q in select * from participations x where x.member_id = p.member_id and x.status = 'active' and x.start_date <= d order by x.created_at loop
    select * into c from challenges where id = q.challenge_id;
    continue when c.id is null or d > q.start_date + c.days - 1 or _share(c, pts) <= 0;
    if c.mode = 'daily' then
      select coalesce(sum(x.amount), 0) into dn from entries x where x.participation_id = q.id and x.date = d;
      continue when dn >= _daily_amount(c);
      select coalesce(sum(_share(c, _work_parts(x.workout))), 0) into sh from posts x
        where x.member_id = p.member_id and x.work_date = d and x.created_at <= p.created_at;
      continue when sh < _daily_amount(c);
      ea := _daily_amount(c);
    else
      ea := least(_share(c, pts), case c.unit when 'reps' then 10000 when 'sec' then 86400 when 'km' then 300 when 'kg' then 100000 else 1 end);
    end if;
    insert into entries (participation_id, member_id, date, amount, memo, late, post_id, created_at)   -- 다시 세도 기록한 때는 원래 기록 그대로
    values (q.id, p.member_id, d, ea, left(p.text, 80), d < (p.created_at at time zone 'Asia/Seoul')::date, p.id, p.created_at);
    if tell then perform _tell_partners(c.id, p.member_id); end if;
    cnt := cnt || jsonb_build_object('title', left(coalesce(nullif(c.title, ''), c.exercise), 60), 'amount', ea, 'unit', c.unit, 'daily', c.mode = 'daily');
  end loop;
  return cnt;
end $$;

-- 그날 내 일반 기록들이 챌린지에 넣은 몫을 처음부터 다시 센다(기록을 고치거나 지운 뒤). 두 번 더해지지 않는다.
create or replace function _recount_day(mid uuid, d date) returns void language plpgsql security definer set search_path = public, extensions as $$
declare p posts; cnt jsonb;
begin
  if mid is null or d is null then return; end if;
  delete from entries e using posts x where e.post_id = x.id and x.member_id = mid and x.work_date = d;
  for p in select * from posts x where x.member_id = mid and x.work_date = d and _work_parts(x.workout) is not null order by x.created_at, x.id loop
    cnt := _count_post(p, false);
    update posts set workout = (workout - 'counted') || case when jsonb_array_length(cnt) > 0 then jsonb_build_object('counted', cnt) else '{}' end
      where id = p.id;
  end loop;
end $$;

drop function if exists log_workout(text, numeric, int, text, text[], date);   -- 예전 모양(세부 종목 없음)
drop function if exists log_workout(text, numeric, int, text, text[], date, text[]);   -- 예전 모양(세는 방식 고정)
drop function if exists log_workout(text, numeric, int, text, text[], date, text[], text);   -- 예전 모양(종목별 기록 없음)
create or replace function log_workout(p_kind text, p_amount numeric, p_intensity int default 5, p_memo text default '',
  p_photos text[] default '{}', p_date date default null, p_items text[] default '{}', p_unit text default null,
  p_parts jsonb default null) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare m members := _approved(); p posts; ph text; d date := coalesce(p_date, kst_today()); w jsonb; cnt jsonb;
begin
  w := _workout_json(p_kind, p_amount, p_intensity, p_items, p_unit, p_parts);
  if d > kst_today() or d < kst_today() - 6 then raise exception '최근 7일까지만 기록할 수 있어요'; end if;
  if cardinality(coalesce(p_photos, '{}')) > 4 then raise exception '사진은 4장까지 올릴 수 있어요'; end if;
  foreach ph in array coalesce(p_photos, '{}') loop
    if not _own_photo(ph, m.id) then raise exception '사진 경로가 올바르지 않아요'; end if;
  end loop;
  insert into posts (member_id, text, photos, workout, work_date)
  values (m.id, left(trim(coalesce(p_memo, '')), 200), coalesce(p_photos, '{}'), w, d)
  returning * into p;
  cnt := _count_post(p, true);
  if jsonb_array_length(cnt) > 0 then
    update posts set workout = workout || jsonb_build_object('counted', cnt) where id = p.id returning * into p;
  end if;
  return to_jsonb(p);
end $$;

-- 일반 운동 기록 고치기: 같은 글(응원·댓글 그대로)에서 숫자·종목·날짜·사진·메모를 바꾸고 챌린지 몫을 다시 센다.
-- 최근 7일 안의 내 기록만. p_photos 가 null 이면 사진은 그대로, 배열이면 바꾸고 빠진 사진 경로를 removed_photos 로 알려 준다.
create or replace function update_workout(p_post_id uuid, p_kind text, p_amount numeric, p_intensity int default 5, p_memo text default '',
  p_photos text[] default null, p_date date default null, p_items text[] default '{}', p_unit text default null,
  p_parts jsonb default null) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare m members := _approved(); o posts; p posts; d date; od date; w jsonb; ph text; gone text[] := '{}';
begin
  select * into o from posts where id = p_post_id for update;
  if o.id is null or o.hidden then raise exception '글을 찾을 수 없어요'; end if;
  if o.member_id <> m.id then raise exception '본인 기록만 고칠 수 있어요'; end if;
  if o.workout is null then raise exception '운동 기록이 아니에요'; end if;
  if o.workout->>'kind' = 'challenge' then raise exception '챌린지 기록은 챌린지 기록 고치기로 바꿔 주세요'; end if;
  od := coalesce(o.work_date, (o.created_at at time zone 'Asia/Seoul')::date);
  if od < kst_today() - 6 then raise exception '최근 7일 안의 기록만 고칠 수 있어요'; end if;
  d := coalesce(p_date, od);
  w := _workout_json(p_kind, p_amount, p_intensity, p_items, p_unit, p_parts);
  if d > kst_today() or d < kst_today() - 6 then raise exception '최근 7일까지만 기록할 수 있어요'; end if;
  if p_photos is not null then
    if cardinality(p_photos) > 4 then raise exception '사진은 4장까지 올릴 수 있어요'; end if;
    foreach ph in array p_photos loop
      if not _own_photo(ph, m.id) then raise exception '사진 경로가 올바르지 않아요'; end if;
    end loop;
    select coalesce(array_agg(x), '{}') into gone from unnest(o.photos) x where not (x = any (p_photos));
  end if;
  update posts set text = left(trim(coalesce(p_memo, '')), 200), photos = coalesce(p_photos, photos), workout = w, work_date = d where id = o.id;
  perform _recount_day(m.id, od);
  if d <> od then perform _recount_day(m.id, d); end if;
  select * into p from posts where id = o.id;
  perform _queue_photos(gone);
  return to_jsonb(p) || jsonb_build_object('removed_photos', to_jsonb(gone));
end $$;

create or replace function create_post(p_text text, p_photos text[] default '{}', p_tag jsonb default null) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare m members := _approved(); p posts; ph text;
begin
  if coalesce(trim(p_text), '') = '' and cardinality(coalesce(p_photos, '{}')) = 0 then raise exception '글이나 사진을 넣어 주세요'; end if;
  if cardinality(coalesce(p_photos, '{}')) > 4 then raise exception '사진은 4장까지 올릴 수 있어요'; end if;
  foreach ph in array coalesce(p_photos, '{}') loop
    if not _own_photo(ph, m.id) then raise exception '사진 경로가 올바르지 않아요'; end if;
  end loop;
  insert into posts (member_id, text, photos, challenge_tag) values (m.id, left(trim(coalesce(p_text, '')), 1000), coalesce(p_photos, '{}'),
    case when jsonb_typeof(p_tag) = 'object' then jsonb_build_object('title', left(coalesce(p_tag->>'title', ''), 60),
      'day', case when p_tag->>'day' ~ '^[0-9]{1,3}$' then (p_tag->>'day')::int end) end)
  returning * into p;
  return to_jsonb(p);
end $$;

create or replace function update_post(post_id uuid, p_text text) returns void language plpgsql security definer set search_path = public, extensions as $$
declare m members := _approved();
begin
  update posts set text = left(trim(p_text), 1000) where id = post_id and member_id = m.id;
  if not found then raise exception '본인 글만 고칠 수 있어요'; end if;
end $$;

create or replace function remove_post(post_id uuid) returns text[] language plpgsql security definer set search_path = public, extensions as $$
declare m members := _approved(); p posts;
begin
  select * into p from posts where id = post_id and dojang_id = m.dojang_id;
  if p.id is null then raise exception '글을 찾을 수 없어요'; end if;
  if p.member_id <> m.id and m.role <> 'coach' then raise exception '본인 글만 지울 수 있어요'; end if;
  delete from posts where id = p.id;
  if _work_parts(p.workout) is not null then perform _recount_day(p.member_id, p.work_date); end if;   -- 그날 합쳐 채운 매일 목표도 다시 센다
  perform _queue_photos(p.photos);
  return p.photos;
end $$;

create or replace function cheer(post_id uuid, turn_on boolean) returns void language plpgsql security definer set search_path = public, extensions as $$
declare m members := _approved(); author uuid;
begin
  select member_id into author from posts where id = post_id and dojang_id = m.dojang_id and not hidden;
  if author is null then raise exception '글을 찾을 수 없어요'; end if;
  if turn_on then
    insert into cheers (post_id, member_id) values (cheer.post_id, m.id) on conflict do nothing;
    -- 껐다 켜도 알림은 한 번만
    if found and not exists (select 1 from notifications n where n.member_id = author and n.kind = 'cheer'
                             and n.ref_id = cheer.post_id and n.from_id = m.id) then
      perform _notify(author, 'cheer', cheer.post_id, m.id);
    end if;
  else
    delete from cheers c where c.post_id = cheer.post_id and c.member_id = m.id;
  end if;
end $$;

create or replace function add_comment(post_id uuid, p_text text) returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare m members := _approved(); author uuid; c comments;
begin
  select member_id into author from posts where id = post_id and dojang_id = m.dojang_id and not hidden;
  if author is null then raise exception '글을 찾을 수 없어요'; end if;
  if coalesce(trim(p_text), '') = '' then raise exception '댓글을 적어 주세요'; end if;
  insert into comments (post_id, member_id, text) values (post_id, m.id, left(trim(p_text), 300)) returning * into c;
  perform _notify(author, 'comment', post_id, m.id);
  return to_jsonb(c);
end $$;

create or replace function remove_comment(comment_id uuid) returns void language plpgsql security definer set search_path = public, extensions as $$
declare m members := _approved();
begin
  delete from comments where id = comment_id and dojang_id = m.dojang_id and (member_id = m.id or m.role = 'coach');
  if not found then raise exception '본인 댓글만 지울 수 있어요'; end if;
end $$;

create or replace function report_post(post_id uuid, reason text default '') returns void language plpgsql security definer set search_path = public, extensions as $$
declare m members := _approved();
begin
  if not exists (select 1 from posts p where p.id = report_post.post_id and p.dojang_id = m.dojang_id and not p.hidden) then raise exception '글을 찾을 수 없어요'; end if;
  insert into reports (post_id, member_id, reason) values (post_id, m.id, left(coalesce(reason, ''), 200)) on conflict do nothing;
end $$;

create or replace function mark_notifs_read() returns void language sql security definer set search_path = public, extensions as
$$ update notifications set read = true where member_id = current_member_id() $$;

-- 순위·연속 기록용: lo 전날까지 이어진 "연속 활동일 수"(회원별). 앱은 lo 부터의 기록만 받아 와서 여기서 이어 센다.
-- 활동한 날 = 매일형은 그날 목표를 채운 날, 누적형은 기록한 날 (js/core/scoring.js 와 같은 규칙).
create or replace function streak_seeds(lo date) returns jsonb language plpgsql stable security definer set search_path = public, extensions as $$
declare dj uuid := (_approved()).dojang_id;
begin
  return coalesce((
    with raw as (
      select p.id as pid, p.member_id, c.mode, c.unit, _daily_amount(c) as goal, e.date, e.amount
      from entries e join participations p on p.id = e.participation_id join challenges c on c.id = p.challenge_id
      join members mm on mm.id = p.member_id and mm.status = 'approved' and mm.dojang_id = dj
      where p.status = 'active' and e.date < lo),
    sums as (select pid, member_id, mode, unit, goal, date, sum(amount) as s from raw group by pid, member_id, mode, unit, goal, date),
    act as (select distinct member_id, date from sums
            where mode = 'total' or (unit = 'done' and s > 0) or (unit <> 'done' and s >= goal)),
    isl as (select member_id, date, date - (row_number() over (partition by member_id order by date))::int as g from act),
    runs as (select member_id, max(date) as last, count(*)::int as n from isl group by member_id, g)
    select jsonb_object_agg(member_id, n) from runs where last = lo - 1), '{}'::jsonb);
end $$;

-- 순위: 앱의 js/core/scoring.js leaderboard() 와 똑같은 점수(매일 완료 10 · 누적 10%마다 2 + 달성 20 · 남이 건 챌린지 완주 10
-- · 연속 3일째부터 하루 2 + 7일마다 10)를 서버에서 세서, 회원 전체 기록 대신 순위 결과만 내려 준다.
create or replace function leaderboard_between(p_from date, p_to date, p_cls text default null) returns jsonb
language plpgsql stable security definer set search_path = public, extensions as $$
declare dj uuid := (_approved()).dojang_id;
begin
  return coalesce((
    with pr as (
      select p.id as pid, p.member_id, (p.invited_by is not null and p.invited_by <> p.member_id) as invited,
             c.mode, c.unit, c.target, c.days, _daily_amount(c) as goal
      from participations p join challenges c on c.id = p.challenge_id
      join members mm on mm.id = p.member_id and mm.status = 'approved' and mm.dojang_id = dj
      where p.status = 'active'),
    sums as (
      select pr.*, e.date, sum(e.amount) as s
      from pr join entries e on e.participation_id = pr.pid
      where e.date <= p_to
      group by pr.pid, pr.member_id, pr.invited, pr.mode, pr.unit, pr.target, pr.days, pr.goal, e.date),
    day_ok as (select *, (unit = 'done' and s > 0) or (unit <> 'done' and s >= goal) as ok from sums),
    tot as (
      select pid, member_id, invited, target, date,
             sum(s) over (partition by pid order by date) as acc
      from sums where mode = 'total'),
    tot2 as (select *, least(10, floor(acc * 10 / target + 1e-9))::int as steps from tot),
    dcomp as (select pid, member_id, invited, days, date, row_number() over (partition by pid order by date) as k
              from day_ok where mode = 'daily' and ok),
    act as (select distinct member_id, date from day_ok where mode = 'total' or ok),
    isl as (select member_id, date, date - (row_number() over (partition by member_id order by date))::int as g from act),
    stk as (select member_id, date, row_number() over (partition by member_id, g order by date) as n from isl),
    ev as (
      select member_id, date, 10 as pts from dcomp
      union all
      select member_id, date, (steps - coalesce(lag(steps) over w, 0)) * 2
             + case when acc >= target and coalesce(lag(acc) over w, 0) < target then 20 else 0 end
      from tot2 window w as (partition by pid order by date)
      union all
      select member_id, date, 10 from dcomp where invited and k = days
      union all
      select member_id, min(date), 10 from tot2 where invited and acc >= target group by pid, member_id
      union all
      select member_id, date, case when n >= 3 then 2 else 0 end + case when n % 7 = 0 then 10 else 0 end from stk),
    pool as (select m.id, m.created_at from members m where m.dojang_id = dj and m.status = 'approved' and (nullif(p_cls, '') is null or m.cls = p_cls)),
    pts as (
      select pool.id, pool.created_at,
             coalesce((select sum(ev.pts) from ev where ev.member_id = pool.id and ev.date between p_from and p_to), 0)::int as points
      from pool),
    ranked as (select *, rank() over (order by points desc) as rk from pts)
    select jsonb_agg(jsonb_build_object('memberId', id, 'points', points, 'rank', rk) order by points desc, created_at, id) from ranked
  ), '[]'::jsonb);
end $$;

create or replace function monthly_leaderboard(p_month date, p_cls text default null) returns jsonb
language sql stable security definer set search_path = public, extensions as $$
  select leaderboard_between(date_trunc('month', p_month)::date, (date_trunc('month', p_month) + interval '1 month - 1 day')::date, p_cls);
$$;

-- ───────────────────────── 사범 관리
drop function if exists create_notice(text);
create or replace function create_notice(p_text text, p_title text default '', p_category text default '공지', p_pinned boolean default false)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare m members := _coach(); n notices;
begin
  if coalesce(trim(p_text), '') = '' then raise exception '공지 내용을 적어 주세요'; end if;
  if coalesce(p_category, '') not in ('공지', '훈련', '이벤트', '정보') then raise exception '공지 종류를 골라 주세요'; end if;
  insert into notices (member_id, text, title, category, pinned)
  values (m.id, left(trim(p_text), 1000), left(trim(coalesce(p_title, '')), 40), p_category, coalesce(p_pinned, false)) returning * into n;
  return to_jsonb(n);
end $$;

create or replace function pin_notice(notice_id uuid, p_pinned boolean) returns void language plpgsql security definer set search_path = public, extensions as $$
declare dj uuid := (_coach()).dojang_id;
begin update notices set pinned = coalesce(p_pinned, false) where id = notice_id and dojang_id = dj; end $$;

create or replace function send_feedback(p_text text) returns void language plpgsql security definer set search_path = public, extensions as $$
declare m members := _approved();
begin
  if coalesce(trim(p_text), '') = '' then raise exception '내용을 적어 주세요'; end if;
  insert into feedback (member_id, text) values (m.id, left(trim(p_text), 1000));
end $$;

create or replace function remove_feedback(feedback_id uuid) returns void language plpgsql security definer set search_path = public, extensions as $$
declare dj uuid := (_coach()).dojang_id;
begin delete from feedback where id = feedback_id and dojang_id = dj; end $$;

create or replace function remove_notice(notice_id uuid) returns void language plpgsql security definer set search_path = public, extensions as $$
declare dj uuid := (_coach()).dojang_id;
begin delete from notices where id = notice_id and dojang_id = dj; end $$;

create or replace function admin_approve(member_id uuid, ok boolean) returns void language plpgsql security definer set search_path = public, extensions as $$
declare dj uuid := (_coach()).dojang_id;
begin
  if ok then
    update members set status = 'approved' where id = admin_approve.member_id and dojang_id = dj;
  else
    delete from members where id = admin_approve.member_id and dojang_id = dj and status = 'pending';
  end if;
end $$;

create or replace function admin_reset_pin(member_id uuid, new_pin text) returns void language plpgsql security definer set search_path = public, extensions as $$
declare dj uuid := (_coach()).dojang_id;
begin
  perform _check_pin(new_pin);
  update members set pin_hash = crypt(new_pin, gen_salt('bf', 8)), failed = 0, locked_until = null where id = admin_reset_pin.member_id and dojang_id = dj;
  if not found then raise exception '회원을 찾을 수 없어요'; end if;
  delete from auth_fails f where f.kind = 'login' and f.key = (select _login_key(x.dojang_id, x.nickname) from members x where x.id = admin_reset_pin.member_id);
  delete from devices d where d.member_id = admin_reset_pin.member_id;   -- 잃어버린 폰 등 모든 기기 로그아웃
end $$;

create or replace function admin_remove_member(member_id uuid) returns text[] language plpgsql security definer set search_path = public, extensions as $$
declare m members := _coach(); paths text[];
begin
  if member_id = m.id then raise exception '본인은 설정에서 탈퇴해 주세요'; end if;
  if not exists (select 1 from members x where x.id = admin_remove_member.member_id and x.dojang_id = m.dojang_id) then raise exception '회원을 찾을 수 없어요'; end if;
  if exists (select 1 from members x where x.id = admin_remove_member.member_id and x.role = 'coach') then raise exception '사범님은 내보낼 수 없어요. 먼저 사범 권한을 빼 주세요'; end if;
  select coalesce(array_agg(p), '{}') into paths from posts, unnest(photos) p where posts.member_id = admin_remove_member.member_id;
  perform _queue_photos(paths || array(select avatar from members x where x.id = admin_remove_member.member_id)
    || array(select photo from guestbook g where g.member_id = admin_remove_member.member_id));
  delete from members where id = admin_remove_member.member_id;
  return paths;
end $$;

create or replace function admin_set_role(member_id uuid, make_coach boolean) returns void language plpgsql security definer set search_path = public, extensions as $$
declare m members := _coach();
begin
  if member_id = m.id and not make_coach then raise exception '본인의 사범 권한은 뺄 수 없어요'; end if;
  update members set role = case when make_coach then 'coach' else 'member' end,
    grade = case when not make_coach and grade = '사범' then '성인' else grade end
  where id = admin_set_role.member_id and dojang_id = m.dojang_id and status = 'approved';
  if not found then raise exception '승인된 회원만 바꿀 수 있어요'; end if;
end $$;

create or replace function admin_get_join_code() returns text language plpgsql stable security definer set search_path = public, extensions as $$
declare dj uuid := (_coach()).dojang_id;
begin return (select join_code from dojangs where id = dj); end $$;

create or replace function admin_set_join_code(code text) returns void language plpgsql security definer set search_path = public, extensions as $$
declare dj uuid := (_coach()).dojang_id;
begin
  if char_length(trim(coalesce(code, ''))) not between 4 and 12 then raise exception '가입 코드는 4~12자로 정해 주세요'; end if;
  update dojangs set join_code = trim(code) where id = dj;
end $$;

create or replace function admin_hide_post(post_id uuid) returns void language plpgsql security definer set search_path = public, extensions as $$
declare dj uuid := (_coach()).dojang_id;
begin update posts set hidden = true where id = post_id and dojang_id = dj; end $$;

create or replace function admin_today_status() returns jsonb language plpgsql stable security definer set search_path = public, extensions as $$
declare dj uuid := (_coach()).dojang_id;
begin
  return coalesce((select jsonb_agg(jsonb_build_object(
      'member', member_json(m),
      'done', exists (select 1 from entries e join participations p on p.id = e.participation_id
                      where p.member_id = m.id and p.status = 'active' and e.date = kst_today()),
      -- 오늘 진행 중인 챌린지만 센다(끝난 챌린지는 빼고)
      'active', (select count(*) from participations p join challenges c on c.id = p.challenge_id
                 where p.member_id = m.id and p.status = 'active'
                   and p.start_date <= kst_today() and p.start_date + c.days - 1 >= kst_today()))
    order by m.created_at) from members m where m.dojang_id = dj and m.status = 'approved'), '[]'::jsonb);
end $$;

create or replace function admin_reports() returns jsonb language plpgsql stable security definer set search_path = public, extensions as $$
declare dj uuid := (_coach()).dojang_id;
begin
  return coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'postId', r.post_id, 'reason', r.reason,
      'post', jsonb_build_object('id', p.id, 'text', p.text)))
    from reports r join posts p on p.id = r.post_id where p.dojang_id = dj and not p.hidden), '[]'::jsonb);
end $$;

-- ── 프로필: 러닝 거리(km). 러닝 계열은 이름이 달라도 모두 합친다. days 는 하루씩 합친 값(앱이 주간·월간·연간으로 나눠 본다).
-- 일반 기록은 글에서, 챌린지에 직접 적은 기록은 entries 에서 센다(일반 기록에서 함께 더해진 몫은 post_id 가 있으니 빼서 한 번만 센다).
alter table members add column if not exists run_goals jsonb;   -- 러닝 목표(본인만 본다: 읽기 권한을 주지 않는다)
create or replace function _run_goals(g jsonb) returns jsonb language sql immutable as
$$ select '{"weekOn": false, "week": null, "monthOn": false, "month": null}'::jsonb || coalesce(g, '{}') $$;
create or replace function run_distance(p_member uuid) returns jsonb language plpgsql stable security definer set search_path = public, extensions as $$
declare m members := _approved(); today date := kst_today(); r jsonb;
begin
  if not exists (select 1 from members where id = p_member and dojang_id = m.dojang_id and status = 'approved') then raise exception '회원을 찾을 수 없어요'; end if;
  with raw as (
    select coalesce(p.work_date, (p.created_at at time zone 'Asia/Seoul')::date) as d, (x->>'amount')::numeric as v
      from posts p cross join lateral jsonb_array_elements(coalesce(_work_parts(p.workout), '[]')) x
      where p.member_id = p_member and p.workout->>'kind' <> 'challenge' and x->>'unit' = 'km' and _same_exercise('러닝', x)
    union all
    select e.date, e.amount from entries e join participations q on q.id = e.participation_id join challenges c on c.id = q.challenge_id
      where e.member_id = p_member and e.post_id is null and c.unit = 'km' and _is_run(c.exercise)
  ), t as (select d, sum(v) as v from raw group by d)
  select jsonb_build_object('week', round(coalesce(sum(v) filter (where d >= date_trunc('week', today::timestamp)::date), 0), 1),
    'month', round(coalesce(sum(v) filter (where d >= date_trunc('month', today::timestamp)::date), 0), 1), 'total', round(coalesce(sum(v), 0), 1),
    'days', coalesce(jsonb_object_agg(d::text, round(v, 1)) filter (where d is not null), '{}')) into r from t;
  if p_member = m.id then r := r || jsonb_build_object('goals', _run_goals(m.run_goals)); end if;
  return r;
end $$;
-- 러닝 목표: 주간·월간을 따로 켜고 끈다. 꺼도 적어 둔 숫자는 남는다.
create or replace function set_run_goals(p_week_on boolean, p_week numeric, p_month_on boolean, p_month numeric) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare m members := _approved(); g jsonb;
begin
  if coalesce(p_week_on, false) and (p_week is null or p_week < 1 or p_week > 500) then raise exception '주간 목표는 1~500km로 적어 주세요'; end if;
  if coalesce(p_month_on, false) and (p_month is null or p_month < 1 or p_month > 2000) then raise exception '월간 목표는 1~2000km로 적어 주세요'; end if;
  g := jsonb_build_object('weekOn', coalesce(p_week_on, false), 'week', case when p_week between 1 and 500 then round(p_week, 1) end,
    'monthOn', coalesce(p_month_on, false), 'month', case when p_month between 1 and 2000 then round(p_month, 1) end);
  update members set run_goals = g where id = m.id;
  return _run_goals(g);
end $$;

-- ── 프로필: 응원하기 · 한 줄 남기기
create or replace function cheer_member(target uuid) returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare m members := _approved(); fresh boolean;
begin
  if not exists (select 1 from members where id = target and dojang_id = m.dojang_id and status = 'approved') then raise exception '회원을 찾을 수 없어요'; end if;
  if target = m.id then raise exception '나 자신은 응원할 수 없어요'; end if;
  insert into profile_cheers (member_id, from_id, day) values (target, m.id, kst_today()) on conflict do nothing;
  fresh := found;
  if fresh then perform _notify(target, 'pcheer', null, m.id); end if;
  return jsonb_build_object('total', (select count(*) from profile_cheers where member_id = target), 'already', not fresh);
end $$;

create or replace function write_guest(target uuid, p_text text, p_photo text default null) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare m members := _approved(); t text := trim(coalesce(p_text, '')); g guestbook;
begin
  if not exists (select 1 from members where id = target and dojang_id = m.dojang_id and status = 'approved') then raise exception '회원을 찾을 수 없어요'; end if;
  if target = m.id then raise exception '나 자신에게는 남길 수 없어요'; end if;
  if t = '' then raise exception '한 줄을 적어 주세요'; end if;
  if char_length(t) > 100 then raise exception '100자까지 남길 수 있어요'; end if;
  if p_photo is not null and p_photo !~ ('^' || m.id::text || '/[0-9a-f-]{36}\.jpg$') then raise exception '사진 경로가 올바르지 않아요'; end if;
  if (select count(*) from guestbook where owner_id = target and member_id = m.id
      and created_at >= (kst_today()::timestamp at time zone 'Asia/Seoul')) >= 5 then
    raise exception '오늘은 이 친구에게 충분히 남겼어요. 내일 또 남겨 주세요';
  end if;
  insert into guestbook (owner_id, member_id, text, photo) values (target, m.id, t, p_photo) returning * into g;
  perform _notify(target, 'guest', g.id, m.id);
  return to_jsonb(g);
end $$;

-- 남긴 사람 · 프로필 주인 · 사범님만 지운다. 사진 경로를 돌려줘서 앱이 파일도 지운다.
create or replace function remove_guest(guest_id uuid) returns text language plpgsql security definer set search_path = public, extensions as $$
declare m members := _approved(); g guestbook;
begin
  select * into g from guestbook where id = guest_id and dojang_id = m.dojang_id;
  if g.id is null then raise exception '글을 찾을 수 없어요'; end if;
  if g.member_id <> m.id and g.owner_id <> m.id and m.role <> 'coach' then raise exception '이 글은 지울 수 없어요'; end if;
  delete from guestbook where id = g.id;
  perform _queue_photos(array[g.photo]);
  return g.photo;
end $$;

-- 한 사람이 사진을 끝없이 올려 저장 공간을 채우지 못하게(글 4장 × 125개 분량)
create or replace function photo_quota_ok() returns boolean language plpgsql stable security definer set search_path = public, extensions as $$
begin
  if to_regclass('storage.objects') is null then return true; end if;
  return (select count(*) from storage.objects o where o.bucket_id = 'photos'
          and split_part(o.name, '/', 1) = current_member_id()::text) < 500;
end $$;

-- ───────────────────────── 권한 · RLS
alter table settings enable row level security;
alter table members enable row level security;
alter table devices enable row level security;
alter table challenges enable row level security;
alter table participations enable row level security;
alter table entries enable row level security;
alter table posts enable row level security;
alter table cheers enable row level security;
alter table comments enable row level security;
alter table reports enable row level security;
alter table notices enable row level security;
alter table notifications enable row level security;
alter table auth_fails enable row level security;
alter table feedback enable row level security;
alter table profile_cheers enable row level security;
alter table guestbook enable row level security;
alter table notif_prefs enable row level security;
alter table push_subs enable row level security;

-- 직접 쓰기는 막고 읽기만 허용. pin_hash 같은 열은 아예 못 읽게 열 단위로 권한을 준다.
revoke all on all tables in schema public from anon, authenticated;
grant select (id, nickname, grade, cls, rank, role, status, created_at, avatar) on members to authenticated;
grant select on challenges, participations, entries, posts, cheers, comments, notices, notifications, feedback, profile_cheers, guestbook to authenticated;
-- 폰 알림 함수(서버 전용 비밀 키 = service_role)가 읽고 표시할 수 있는 것만. 새 프로젝트는 자동 권한이 없어서 직접 준다.
do $grant_sr$ begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant select (id, member_id, kind, from_id, ref_id, created_at, pushed_at), update (pushed_at) on notifications to service_role;
    grant select (id, nickname) on members to service_role;
    grant select, delete on push_subs to service_role;
  end if;
end $grant_sr$;

drop policy if exists r_members on members;
create policy r_members on members for select to authenticated using ((dojang_id = (select current_dojang_id()) and (select is_approved()) and (status = 'approved' or (select is_coach()))) or id = (select current_member_id()));
drop policy if exists r_challenges on challenges;
create policy r_challenges on challenges for select to authenticated using (dojang_id = (select current_dojang_id()) and (select is_approved()));
drop policy if exists r_parts on participations;
create policy r_parts on participations for select to authenticated using (dojang_id = (select current_dojang_id()) and (select is_approved()));
drop policy if exists r_entries on entries;
create policy r_entries on entries for select to authenticated using (dojang_id = (select current_dojang_id()) and (select is_approved()));
drop policy if exists r_posts on posts;
create policy r_posts on posts for select to authenticated using (dojang_id = (select current_dojang_id()) and (select is_approved()) and not hidden);
drop policy if exists r_cheers on cheers;
create policy r_cheers on cheers for select to authenticated using (dojang_id = (select current_dojang_id()) and (select is_approved())
  and exists (select 1 from posts p where p.id = post_id));   -- 숨긴 글의 것은 안 보인다
drop policy if exists r_comments on comments;
create policy r_comments on comments for select to authenticated using (dojang_id = (select current_dojang_id()) and (select is_approved())
  and exists (select 1 from posts p where p.id = post_id));   -- 숨긴 글의 것은 안 보인다
drop policy if exists r_notices on notices;
create policy r_notices on notices for select to authenticated using (dojang_id = (select current_dojang_id()) and (select is_approved()));
drop policy if exists r_notifs on notifications;
create policy r_notifs on notifications for select to authenticated using (member_id = current_member_id());
drop policy if exists r_feedback on feedback;
create policy r_feedback on feedback for select to authenticated using (dojang_id = (select current_dojang_id()) and (select is_coach()));
drop policy if exists r_pcheers on profile_cheers;
create policy r_pcheers on profile_cheers for select to authenticated using (dojang_id = (select current_dojang_id()) and (select is_approved()));
drop policy if exists r_guest on guestbook;
create policy r_guest on guestbook for select to authenticated using (dojang_id = (select current_dojang_id()) and (select is_approved()));

-- ───────────────────────── 알림 설정 · 폰 알림
create or replace function get_notif_prefs() returns text[] language sql security definer set search_path = public, extensions as
$$ select coalesce((select off from notif_prefs where member_id = current_member_id()), '{}') $$;
create or replace function set_notif_pref(p_group text, p_on boolean) returns text[] language plpgsql security definer set search_path = public, extensions as $$
declare m members := _approved(); res text[];
begin
  if p_group not in ('cheer', 'talk', 'invite', 'partner') then raise exception '알림 종류가 올바르지 않아요'; end if;
  insert into notif_prefs (member_id, off) values (m.id, case when p_on then '{}' else array[p_group] end)
  on conflict (member_id) do update set off = case when p_on then array_remove(notif_prefs.off, p_group)
    else array(select distinct x from unnest(array_append(notif_prefs.off, p_group)) x) end
  returning off into res;
  return res;
end $$;
create or replace function save_push_sub(p_endpoint text, p_p256dh text, p_auth text) returns void language plpgsql security definer set search_path = public, extensions as $$
declare m members := _approved();
begin
  if p_endpoint is null or p_endpoint !~ '^https://([a-z0-9-]+\.)*(googleapis\.com|google\.com|push\.apple\.com|notify\.windows\.com|push\.services\.mozilla\.com)/' or char_length(p_endpoint) > 1000 then raise exception '알림 주소가 올바르지 않아요'; end if;
  insert into push_subs (endpoint, member_id, p256dh, auth) values (p_endpoint, m.id, left(p_p256dh, 200), left(p_auth, 100))
  on conflict (endpoint) do update set member_id = excluded.member_id, p256dh = excluded.p256dh, auth = excluded.auth, created_at = now();
  delete from push_subs where member_id = m.id and endpoint not in (select endpoint from push_subs where member_id = m.id order by created_at desc limit 10);
end $$;
create or replace function remove_push_sub(p_endpoint text) returns void language sql security definer set search_path = public, extensions as
$$ delete from push_subs where endpoint = p_endpoint and member_id = current_member_id() $$;

-- 알림이 생기면 폰 알림 보내는 서버 함수(Edge Function 'push')를 부른다. pg_net 이 없거나 실패해도 알림 저장은 그대로.
-- 함수는 알림 번호만 받고, 아직 안 보낸 최근 알림일 때만 보낸다(누가 주소를 알아도 가짜 알림을 만들 수 없다).
do $pgnet$ begin create extension if not exists pg_net; exception when others then null; end $pgnet$;
create or replace function _push_out() returns trigger language plpgsql security definer set search_path = public, extensions as $$
begin
  begin
    perform net.http_post(url := 'https://hfcgisjdnrmjkskgdesr.supabase.co/functions/v1/push',
                          body := jsonb_build_object('id', new.id), headers := '{"Content-Type": "application/json"}'::jsonb);
  exception when others then null;
  end;
  return new;
end $$;
drop trigger if exists notifications_push on notifications;
create trigger notifications_push after insert on notifications for each row execute function _push_out();

-- ───────────────────────── 지점 열기 · 사범 초대 (SQL Editor 에서만)
create or replace function _coach_invite(p_slug text) returns text language plpgsql security definer set search_path = public, extensions as $$
declare d dojangs := _dojang(p_slug); h text := upper(encode(gen_random_bytes(10), 'hex')); c text;
begin
  if d.id is null then raise exception '그 주소의 도장이 없어요: %', p_slug; end if;
  c := 'HC-' || substr(h, 1, 5) || '-' || substr(h, 6, 5) || '-' || substr(h, 11, 5) || '-' || substr(h, 16, 5);
  delete from coach_invites where dojang_id = d.id and used_at is null;   -- 안 쓴 예전 초대는 못 쓰게
  insert into coach_invites (token_hash, dojang_id) values (_invite_hash(c), d.id);
  return c;
end $$;
create or replace function _open_dojang(p_slug text, p_name text, p_join_code text default null) returns table (name text, slug text, join_code text, coach_code text)
language plpgsql security definer set search_path = public, extensions as $$
#variable_conflict use_column
declare d dojangs;
begin
  insert into dojangs (slug, name, join_code) values (lower(trim(p_slug)), trim(p_name), coalesce(p_join_code, upper(substr(encode(gen_random_bytes(4), 'hex'), 1, 6)))) returning * into d;
  return query select d.name, d.slug, d.join_code, _coach_invite(d.slug);
end $$;

-- 서버 설정 버전 (앱의 js/version.js SCHEMA_VERSION 과 같아야 한다). 낮으면 앱이 사범님께 이 파일을 다시 실행하라고 알려 준다.
create or replace function schema_version() returns int language sql immutable as $$ select 32 $$;

revoke all on all functions in schema public from public, anon;
grant execute on all functions in schema public to authenticated;
-- 내부 도우미(_로 시작)는 다른 함수 안에서만 쓴다
do $lock$
declare f record;
begin
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public' and p.proname like '\_%' loop
    execute format('revoke execute on function %s from authenticated, anon, public', f.sig);
  end loop;
end
$lock$;
-- 서버 권한으로 도는 함수는 정해진 곳의 표만 보게 못 박는다(임시 표로 바꿔치기 방지)
do $pin$
declare f record;
begin
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public' and p.prosecdef and pg_get_userbyid(p.proowner) = current_user loop
    execute format('alter function %s set search_path = public, extensions, pg_temp', f.sig);
  end loop;
end
$pin$;
revoke create on schema public from public;

-- ───────────────────────── 사진 저장소 (Supabase 에서만 실행됨)

do $storage$
begin
  if to_regclass('storage.objects') is null then return; end if;
  -- JPEG 만, 한 장 3MB 까지(앱은 1280px 로 줄여서 보통 300KB 안팎)
  insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('photos', 'photos', false, 3145728, '{image/jpeg}')
  on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;
  execute 'drop policy if exists horim_photos_read on storage.objects';
  execute $p$create policy horim_photos_read on storage.objects for select to authenticated
    using (bucket_id = 'photos' and public.photo_readable(name))$p$;
  execute 'drop policy if exists horim_photos_insert on storage.objects';
  execute $p$create policy horim_photos_insert on storage.objects for insert to authenticated
    with check (bucket_id = 'photos' and public.is_approved()
      and name ~ ('^' || public.current_member_id()::text || '/[0-9a-f-]{36}\.jpg$')
      and public.photo_quota_ok())$p$;
  execute 'drop policy if exists horim_photos_delete on storage.objects';
  execute $p$create policy horim_photos_delete on storage.objects for delete to authenticated
    using (bucket_id = 'photos' and (public.photo_removable(name)
      or exists (select 1 from public.guestbook g where g.photo = name and g.owner_id = public.current_member_id())))$p$;
end
$storage$;

-- 실시간 갱신(홈·피드)
do $rt$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    begin execute 'alter publication supabase_realtime add table entries'; exception when duplicate_object then null; end;
    begin execute 'alter publication supabase_realtime add table posts'; exception when duplicate_object then null; end;
  end if;
end
$rt$;

-- 맨 아래 결과 칸: 도장마다 가입 코드(회원용). 사범님이 아직 없는 도장은 사범 초대 코드도 보여요(한 번만 쓸 수 있고, 다시 실행하면 새로 바뀜).
select d.name as "도장", d.slug as "주소", d.join_code as "가입 코드",
  case when not exists (select 1 from members m where m.dojang_id = d.id and m.role = 'coach' and m.status = 'approved') then _coach_invite(d.slug) end as "사범 초대 코드"
from dojangs d where d.active order by d.created_at;
