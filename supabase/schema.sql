-- 호림 챌린지 · Supabase 스키마
-- Supabase 대시보드 › SQL Editor 에 이 파일 전체를 붙여 넣고 Run 하세요. 여러 번 실행해도 괜찮아요.
-- 쓰기는 전부 아래 RPC 함수(security definer)로만 하고, 읽기는 RLS 로 "승인된 회원"에게만 열어요.

create extension if not exists pgcrypto;

-- ───────────────────────── 테이블
create table if not exists settings (
  id int primary key default 1 check (id = 1),
  join_code text not null default '0000'
);
insert into settings (id) values (1) on conflict do nothing;

create table if not exists members (
  id uuid primary key default gen_random_uuid(),
  nickname text not null check (char_length(nickname) between 2 and 10),
  grade text not null check (grade in ('중3', '고1', '고2', '고3', '성인', '사범')),
  cls text not null check (cls in ('입시반', '일반', '성인')),
  rank text not null default '' check (char_length(rank) <= 12),
  role text not null default 'member' check (role in ('member', 'coach')),
  status text not null default 'pending' check (status in ('pending', 'approved')),
  pin_hash text not null,
  failed int not null default 0,
  locked_until timestamptz,
  created_at timestamptz not null default now()
);
create unique index if not exists members_nickname_uq on members (lower(nickname));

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
  text text not null check (char_length(text) between 1 and 300),
  created_at timestamptz not null default now()
);

create table if not exists notifications (
  id uuid primary key default gen_random_uuid(),
  member_id uuid not null references members on delete cascade,
  kind text not null check (kind in ('cheer', 'comment', 'invite')),
  ref_id uuid,
  from_id uuid references members on delete cascade,
  read boolean not null default false,
  created_at timestamptz not null default now()
);

-- ───────────────────────── 도우미
create or replace function kst_today() returns date language sql stable as
$$ select (now() at time zone 'Asia/Seoul')::date $$;

create or replace function current_member_id() returns uuid language sql stable security definer set search_path = public as
$$ select member_id from devices where auth_uid = auth.uid() $$;

create or replace function is_approved() returns boolean language sql stable security definer set search_path = public as
$$ select exists (select 1 from members where id = current_member_id() and status = 'approved') $$;

create or replace function is_coach() returns boolean language sql stable security definer set search_path = public as
$$ select exists (select 1 from members where id = current_member_id() and status = 'approved' and role = 'coach') $$;

create or replace function member_json(m members) returns jsonb language sql immutable as
$$ select jsonb_build_object('id', m.id, 'nickname', m.nickname, 'grade', m.grade, 'cls', m.cls, 'rank', m.rank,
     'role', m.role, 'status', m.status, 'createdAt', m.created_at) $$;

create or replace function _me() returns members language plpgsql stable security definer set search_path = public as $$
declare m members;
begin
  select * into m from members where id = current_member_id();
  if m.id is null then raise exception '다시 로그인해 주세요'; end if;
  return m;
end $$;

create or replace function _approved() returns members language plpgsql stable security definer set search_path = public as $$
declare m members := _me();
begin
  if m.status <> 'approved' then raise exception '사범님 승인 후 이용할 수 있어요'; end if;
  return m;
end $$;

create or replace function _coach() returns members language plpgsql stable security definer set search_path = public as $$
declare m members := _approved();
begin
  if m.role <> 'coach' then raise exception '사범님만 할 수 있어요'; end if;
  return m;
end $$;

create or replace function _check_pin(pin text) returns void language plpgsql immutable as $$
begin
  if pin is null or pin !~ '^[0-9]{4}$' then raise exception 'PIN은 숫자 4자리예요'; end if;
end $$;

create or replace function _notify(target uuid, k text, ref uuid, src uuid) returns void language sql security definer set search_path = public as
$$ insert into notifications (member_id, kind, ref_id, from_id) select target, k, ref, src where target is distinct from src $$;

-- ───────────────────────── 가입 · 로그인
create or replace function check_join_code(code text) returns boolean language sql stable security definer set search_path = public as
$$ select coalesce(trim(code) = (select join_code from settings where id = 1), false) $$;

create or replace function register(join_code text, nickname text, pin text, grade text, cls text, rank text default '')
returns jsonb language plpgsql security definer set search_path = public as $$
#variable_conflict use_variable
declare m members; first boolean; n text := trim(nickname);
begin
  if auth.uid() is null then raise exception '세션이 없어요. 앱을 다시 열어 주세요'; end if;
  if trim(coalesce(join_code, '')) is distinct from (select s.join_code from settings s where s.id = 1) then raise exception '가입 코드가 맞지 않아요'; end if;
  if grade not in ('중3', '고1', '고2', '고3', '성인', '사범') then raise exception '현재는 중학교 3학년부터 참여할 수 있어요'; end if;
  if cls not in ('입시반', '일반', '성인') then raise exception '반을 골라 주세요'; end if;
  perform _check_pin(pin);
  if char_length(n) not between 2 and 10 then raise exception '닉네임은 2~10자로 정해 주세요'; end if;
  if exists (select 1 from members x where lower(x.nickname) = lower(n)) then raise exception '이미 쓰고 있는 닉네임이에요'; end if;
  perform pg_advisory_xact_lock(4242);
  first := not exists (select 1 from members);
  insert into members (nickname, grade, cls, rank, role, status, pin_hash)
  values (n, grade, cls, left(coalesce(rank, ''), 12), case when first then 'coach' else 'member' end,
          case when first then 'approved' else 'pending' end, crypt(pin, gen_salt('bf', 8)))
  returning * into m;
  insert into devices (auth_uid, member_id) values (auth.uid(), m.id)
  on conflict (auth_uid) do update set member_id = excluded.member_id, created_at = now();
  return member_json(m);
end $$;

create or replace function login(nickname text, pin text) returns jsonb language plpgsql security definer set search_path = public as $$
#variable_conflict use_variable
declare m members;
begin
  if auth.uid() is null then raise exception '세션이 없어요. 앱을 다시 열어 주세요'; end if;
  select * into m from members x where lower(x.nickname) = lower(trim(nickname));
  if m.id is null then raise exception '닉네임 또는 PIN이 맞지 않아요'; end if;
  if m.locked_until is not null and m.locked_until > now() then
    raise exception 'PIN을 5번 틀려서 10분 동안 잠겼어요. 잠시 뒤에 다시 해 주세요';
  end if;
  if m.pin_hash is distinct from crypt(coalesce(pin, ''), m.pin_hash) then
    if m.failed + 1 >= 5 then
      update members set failed = 0, locked_until = now() + interval '10 minutes' where id = m.id;
      -- 실패 횟수를 남기려고 예외 대신 결과로 돌려준다
      return jsonb_build_object('error', 'PIN을 5번 틀려서 10분 동안 잠겼어요. 잠시 뒤에 다시 해 주세요');
    end if;
    update members set failed = failed + 1 where id = m.id;
    return jsonb_build_object('error', format('닉네임 또는 PIN이 맞지 않아요 (%s/5)', m.failed + 1));
  end if;
  update members set failed = 0, locked_until = null where id = m.id;
  insert into devices (auth_uid, member_id) values (auth.uid(), m.id)
  on conflict (auth_uid) do update set member_id = excluded.member_id, created_at = now();
  return member_json(m);
end $$;

create or replace function logout() returns void language sql security definer set search_path = public as
$$ delete from devices where auth_uid = auth.uid() $$;

create or replace function me() returns jsonb language sql stable security definer set search_path = public as
$$ select member_json(m) from members m where m.id = current_member_id() $$;

create or replace function update_profile(p_nickname text default null, p_grade text default null, p_cls text default null, p_rank text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare m members := _me(); n text;
begin
  if p_nickname is not null then
    n := trim(p_nickname);
    if char_length(n) not between 2 and 10 then raise exception '닉네임은 2~10자로 정해 주세요'; end if;
    if exists (select 1 from members x where lower(x.nickname) = lower(n) and x.id <> m.id) then raise exception '이미 쓰고 있는 닉네임이에요'; end if;
  end if;
  if p_grade is not null and p_grade not in ('중3', '고1', '고2', '고3', '성인', '사범') then raise exception '학년을 골라 주세요'; end if;
  if p_grade = '사범' and m.role <> 'coach' then raise exception '사범 학년은 사범님만 고를 수 있어요'; end if;
  if p_cls is not null and p_cls not in ('입시반', '일반', '성인') then raise exception '반을 골라 주세요'; end if;
  update members set nickname = coalesce(n, nickname), grade = coalesce(p_grade, grade), cls = coalesce(p_cls, cls),
    rank = coalesce(left(p_rank, 12), rank) where id = m.id returning * into m;
  return member_json(m);
end $$;

create or replace function change_pin(old_pin text, new_pin text) returns void language plpgsql security definer set search_path = public as $$
declare m members := _me();
begin
  if m.pin_hash is distinct from crypt(coalesce(old_pin, ''), m.pin_hash) then raise exception '지금 PIN이 맞지 않아요'; end if;
  perform _check_pin(new_pin);
  update members set pin_hash = crypt(new_pin, gen_salt('bf', 8)) where id = m.id;
end $$;

-- 탈퇴: 지울 사진 경로를 돌려주고(앱이 저장소에서 지움) 회원을 지우면 나머지는 연쇄 삭제.
create or replace function withdraw() returns text[] language plpgsql security definer set search_path = public as $$
declare m members := _me(); paths text[];
begin
  select coalesce(array_agg(p), '{}') into paths from posts, unnest(photos) p where member_id = m.id;
  delete from members where id = m.id;
  return paths;
end $$;

-- ───────────────────────── 챌린지
create or replace function _daily_amount(c challenges) returns numeric language sql immutable as $$
  select case when c.unit = 'done' then 1
              when c.unit in ('reps', 'kg') then coalesce(c.per_set, 0) * coalesce(c.sets, 1)
              else coalesce(c.target, 0) end $$;

create or replace function create_challenge(ch jsonb, invite_ids uuid[] default '{}', start_option text default 'today', join_self boolean default true)
returns jsonb language plpgsql security definer set search_path = public as $$
declare m members := _approved(); c challenges; s date; pid uuid; mid uuid;
begin
  s := kst_today() + case when start_option = 'tomorrow' then 1 else 0 end;
  insert into challenges (created_by, title, category, exercise, side, unit, mode, per_set, sets, weight, target, days, end_date)
  values (m.id, coalesce(ch->>'title', ''), coalesce(ch->>'category', ''), ch->>'exercise', nullif(ch->>'side', ''),
          ch->>'unit', ch->>'mode', (ch->>'perSet')::numeric, (ch->>'sets')::numeric, (ch->>'weight')::numeric,
          (ch->>'target')::numeric, (ch->>'days')::int,
          case when ch->>'mode' = 'total' then coalesce((ch->>'endDate')::date, s + (ch->>'days')::int - 1) end)
  returning * into c;
  if c.mode = 'total' and (c.target is null or c.target <= 0) then raise exception '목표 숫자를 적어 주세요'; end if;
  if c.mode = 'daily' and _daily_amount(c) <= 0 then raise exception '목표를 적어 주세요'; end if;
  if join_self then
    insert into participations (challenge_id, member_id, status, start_date) values (c.id, m.id, 'active', s);
  end if;
  foreach mid in array coalesce(invite_ids, '{}') loop
    if mid <> m.id and exists (select 1 from members where id = mid and status = 'approved') then
      insert into participations (challenge_id, member_id, status, invited_by) values (c.id, mid, 'invited', m.id)
      on conflict do nothing returning id into pid;
      if pid is not null then perform _notify(mid, 'invite', pid, m.id); end if;
    end if;
  end loop;
  return to_jsonb(c);
end $$;

create or replace function challenge_class(ch jsonb, target_cls text, start_option text default 'today') returns jsonb
language plpgsql security definer set search_path = public as $$
declare m members := _coach(); ids uuid[];
begin
  select coalesce(array_agg(id), '{}') into ids from members
  where status = 'approved' and id <> m.id and (target_cls = '전체' or cls = target_cls);
  return create_challenge(ch, ids, start_option, false);
end $$;

create or replace function respond_invite(part_id uuid, accept boolean, start_option text default 'today') returns void
language plpgsql security definer set search_path = public as $$
declare m members := _approved(); p participations; c challenges; s date;
begin
  select * into p from participations where id = part_id and member_id = m.id;
  if p.id is null or p.status <> 'invited' then raise exception '이미 처리한 챌린지예요'; end if;
  s := kst_today() + case when start_option = 'tomorrow' then 1 else 0 end;
  update participations set status = case when accept then 'active' else 'declined' end,
    start_date = case when accept then s end where id = p.id;
  select * into c from challenges where id = p.challenge_id;
  if accept and c.mode = 'total' and c.end_date < s then update challenges set end_date = s + c.days - 1 where id = c.id; end if;
end $$;

create or replace function leave_challenge(part_id uuid) returns void language plpgsql security definer set search_path = public as $$
declare m members := _me();
begin
  delete from participations where id = part_id and member_id = m.id;
  if not found then raise exception '챌린지를 찾을 수 없어요'; end if;
end $$;

create or replace function add_entry(part_id uuid, d date, amount numeric, memo text default '') returns jsonb
language plpgsql security definer set search_path = public as $$
declare m members := _approved(); p participations; c challenges; e entries; today date := kst_today(); done numeric;
begin
  select * into p from participations where id = part_id and member_id = m.id for update;
  if p.id is null or p.status <> 'active' then raise exception '진행 중인 챌린지가 아니에요'; end if;
  if d > today or d < today - 6 then raise exception '최근 7일까지만 기록할 수 있어요'; end if;
  if d < p.start_date then raise exception '아직 시작 전인 챌린지예요'; end if;
  select * into c from challenges where id = p.challenge_id;
  if c.mode = 'daily' then
    select coalesce(sum(x.amount), 0) into done from entries x where x.participation_id = p.id and x.date = d;
    if done >= _daily_amount(c) then raise exception '이미 완료한 날이에요'; end if;
  end if;
  if amount is null or amount <= 0 then raise exception '숫자를 적어 주세요'; end if;
  insert into entries (participation_id, member_id, date, amount, memo, late)
  values (p.id, m.id, d, amount, left(coalesce(memo, ''), 80), d < today) returning * into e;
  return to_jsonb(e);
end $$;

create or replace function remove_entry(entry_id uuid) returns void language plpgsql security definer set search_path = public as $$
declare m members := _me(); e entries;
begin
  select * into e from entries where id = entry_id;
  if e.id is null or e.member_id <> m.id then raise exception '본인 기록만 지울 수 있어요'; end if;
  if (e.created_at at time zone 'Asia/Seoul')::date <> kst_today() then raise exception '기록한 당일에만 취소할 수 있어요'; end if;
  delete from entries where id = e.id;
end $$;

-- ───────────────────────── 커뮤니티
create or replace function create_post(p_text text, p_photos text[] default '{}', p_tag jsonb default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare m members := _approved(); p posts; ph text;
begin
  if coalesce(trim(p_text), '') = '' and cardinality(coalesce(p_photos, '{}')) = 0 then raise exception '글이나 사진을 넣어 주세요'; end if;
  if cardinality(coalesce(p_photos, '{}')) > 4 then raise exception '사진은 4장까지 올릴 수 있어요'; end if;
  foreach ph in array coalesce(p_photos, '{}') loop
    if split_part(ph, '/', 1) <> m.id::text then raise exception '사진 경로가 올바르지 않아요'; end if;
  end loop;
  insert into posts (member_id, text, photos, challenge_tag) values (m.id, left(trim(coalesce(p_text, '')), 1000), coalesce(p_photos, '{}'),
    case when jsonb_typeof(p_tag) = 'object' then jsonb_build_object('title', left(coalesce(p_tag->>'title', ''), 60),
      'day', case when p_tag->>'day' ~ '^[0-9]{1,3}$' then (p_tag->>'day')::int end) end)
  returning * into p;
  return to_jsonb(p);
end $$;

create or replace function update_post(post_id uuid, p_text text) returns void language plpgsql security definer set search_path = public as $$
declare m members := _approved();
begin
  update posts set text = left(trim(p_text), 1000) where id = post_id and member_id = m.id;
  if not found then raise exception '본인 글만 고칠 수 있어요'; end if;
end $$;

create or replace function remove_post(post_id uuid) returns text[] language plpgsql security definer set search_path = public as $$
declare m members := _approved(); p posts;
begin
  select * into p from posts where id = post_id;
  if p.id is null then raise exception '글을 찾을 수 없어요'; end if;
  if p.member_id <> m.id and m.role <> 'coach' then raise exception '본인 글만 지울 수 있어요'; end if;
  delete from posts where id = p.id;
  return p.photos;
end $$;

create or replace function cheer(post_id uuid, turn_on boolean) returns void language plpgsql security definer set search_path = public as $$
declare m members := _approved(); author uuid;
begin
  select member_id into author from posts where id = post_id and not hidden;
  if author is null then raise exception '글을 찾을 수 없어요'; end if;
  if turn_on then
    insert into cheers (post_id, member_id) values (post_id, m.id) on conflict do nothing;
    if found then perform _notify(author, 'cheer', post_id, m.id); end if;
  else
    delete from cheers c where c.post_id = cheer.post_id and c.member_id = m.id;
  end if;
end $$;

create or replace function add_comment(post_id uuid, p_text text) returns jsonb language plpgsql security definer set search_path = public as $$
declare m members := _approved(); author uuid; c comments;
begin
  select member_id into author from posts where id = post_id and not hidden;
  if author is null then raise exception '글을 찾을 수 없어요'; end if;
  if coalesce(trim(p_text), '') = '' then raise exception '댓글을 적어 주세요'; end if;
  insert into comments (post_id, member_id, text) values (post_id, m.id, left(trim(p_text), 300)) returning * into c;
  perform _notify(author, 'comment', post_id, m.id);
  return to_jsonb(c);
end $$;

create or replace function remove_comment(comment_id uuid) returns void language plpgsql security definer set search_path = public as $$
declare m members := _approved();
begin
  delete from comments where id = comment_id and (member_id = m.id or m.role = 'coach');
  if not found then raise exception '본인 댓글만 지울 수 있어요'; end if;
end $$;

create or replace function report_post(post_id uuid, reason text default '') returns void language plpgsql security definer set search_path = public as $$
declare m members := _approved();
begin
  insert into reports (post_id, member_id, reason) values (post_id, m.id, left(coalesce(reason, ''), 200)) on conflict do nothing;
end $$;

create or replace function mark_notifs_read() returns void language sql security definer set search_path = public as
$$ update notifications set read = true where member_id = current_member_id() $$;

-- ───────────────────────── 사범 관리
create or replace function create_notice(p_text text) returns jsonb language plpgsql security definer set search_path = public as $$
declare m members := _coach(); n notices;
begin
  if coalesce(trim(p_text), '') = '' then raise exception '공지 내용을 적어 주세요'; end if;
  insert into notices (member_id, text) values (m.id, left(trim(p_text), 300)) returning * into n;
  return to_jsonb(n);
end $$;

create or replace function remove_notice(notice_id uuid) returns void language plpgsql security definer set search_path = public as $$
begin perform _coach(); delete from notices where id = notice_id; end $$;

create or replace function admin_approve(member_id uuid, ok boolean) returns void language plpgsql security definer set search_path = public as $$
begin
  perform _coach();
  if ok then
    update members set status = 'approved' where id = admin_approve.member_id;
  else
    delete from members where id = admin_approve.member_id and status = 'pending';
  end if;
end $$;

create or replace function admin_reset_pin(member_id uuid, new_pin text) returns void language plpgsql security definer set search_path = public as $$
begin
  perform _coach();
  perform _check_pin(new_pin);
  update members set pin_hash = crypt(new_pin, gen_salt('bf', 8)), failed = 0, locked_until = null where id = admin_reset_pin.member_id;
  if not found then raise exception '회원을 찾을 수 없어요'; end if;
end $$;

create or replace function admin_remove_member(member_id uuid) returns text[] language plpgsql security definer set search_path = public as $$
declare m members := _coach(); paths text[];
begin
  if member_id = m.id then raise exception '본인은 설정에서 탈퇴해 주세요'; end if;
  if exists (select 1 from members x where x.id = admin_remove_member.member_id and x.role = 'coach') then raise exception '사범님은 내보낼 수 없어요. 먼저 사범 권한을 빼 주세요'; end if;
  select coalesce(array_agg(p), '{}') into paths from posts, unnest(photos) p where posts.member_id = admin_remove_member.member_id;
  delete from members where id = admin_remove_member.member_id;
  return paths;
end $$;

create or replace function admin_set_role(member_id uuid, make_coach boolean) returns void language plpgsql security definer set search_path = public as $$
declare m members := _coach();
begin
  if member_id = m.id and not make_coach then raise exception '본인의 사범 권한은 뺄 수 없어요'; end if;
  update members set role = case when make_coach then 'coach' else 'member' end
  where id = admin_set_role.member_id and status = 'approved';
  if not found then raise exception '승인된 회원만 바꿀 수 있어요'; end if;
end $$;

create or replace function admin_get_join_code() returns text language plpgsql stable security definer set search_path = public as $$
begin perform _coach(); return (select join_code from settings where id = 1); end $$;

create or replace function admin_set_join_code(code text) returns void language plpgsql security definer set search_path = public as $$
begin
  perform _coach();
  if char_length(trim(code)) not between 4 and 12 then raise exception '가입 코드는 4~12자로 정해 주세요'; end if;
  update settings set join_code = trim(code) where id = 1;
end $$;

create or replace function admin_hide_post(post_id uuid) returns void language plpgsql security definer set search_path = public as $$
begin perform _coach(); update posts set hidden = true where id = post_id; end $$;

create or replace function admin_today_status() returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  perform _coach();
  return coalesce((select jsonb_agg(jsonb_build_object(
      'member', member_json(m),
      'done', exists (select 1 from entries e join participations p on p.id = e.participation_id
                      where p.member_id = m.id and p.status = 'active' and e.date = kst_today()),
      'active', (select count(*) from participations p where p.member_id = m.id and p.status = 'active'))
    order by m.created_at) from members m where m.status = 'approved'), '[]'::jsonb);
end $$;

create or replace function admin_reports() returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  perform _coach();
  return coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'postId', r.post_id, 'reason', r.reason,
      'post', jsonb_build_object('id', p.id, 'text', p.text)))
    from reports r join posts p on p.id = r.post_id where not p.hidden), '[]'::jsonb);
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

-- 직접 쓰기는 막고 읽기만 허용. pin_hash 같은 열은 아예 못 읽게 열 단위로 권한을 준다.
revoke all on all tables in schema public from anon, authenticated;
grant select (id, nickname, grade, cls, rank, role, status, created_at) on members to authenticated;
grant select on challenges, participations, entries, posts, cheers, comments, notices, notifications to authenticated;

drop policy if exists r_members on members;
create policy r_members on members for select to authenticated using (is_approved() or id = current_member_id());
drop policy if exists r_challenges on challenges;
create policy r_challenges on challenges for select to authenticated using (is_approved());
drop policy if exists r_parts on participations;
create policy r_parts on participations for select to authenticated using (is_approved());
drop policy if exists r_entries on entries;
create policy r_entries on entries for select to authenticated using (is_approved());
drop policy if exists r_posts on posts;
create policy r_posts on posts for select to authenticated using (is_approved() and not hidden);
drop policy if exists r_cheers on cheers;
create policy r_cheers on cheers for select to authenticated using (is_approved());
drop policy if exists r_comments on comments;
create policy r_comments on comments for select to authenticated using (is_approved());
drop policy if exists r_notices on notices;
create policy r_notices on notices for select to authenticated using (is_approved());
drop policy if exists r_notifs on notifications;
create policy r_notifs on notifications for select to authenticated using (member_id = current_member_id());

revoke all on all functions in schema public from public, anon;
grant execute on all functions in schema public to authenticated;
grant execute on function check_join_code(text) to anon;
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

-- ───────────────────────── 사진 저장소 (Supabase 에서만 실행됨)
do $storage$
begin
  if to_regclass('storage.objects') is null then return; end if;
  insert into storage.buckets (id, name, public) values ('photos', 'photos', false) on conflict (id) do update set public = false;
  execute 'drop policy if exists horim_photos_read on storage.objects';
  execute $p$create policy horim_photos_read on storage.objects for select to authenticated
    using (bucket_id = 'photos' and public.is_approved())$p$;
  execute 'drop policy if exists horim_photos_insert on storage.objects';
  execute $p$create policy horim_photos_insert on storage.objects for insert to authenticated
    with check (bucket_id = 'photos' and public.is_approved() and (storage.foldername(name))[1] = public.current_member_id()::text)$p$;
  execute 'drop policy if exists horim_photos_delete on storage.objects';
  execute $p$create policy horim_photos_delete on storage.objects for delete to authenticated
    using (bucket_id = 'photos' and ((storage.foldername(name))[1] = public.current_member_id()::text or public.is_coach()))$p$;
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
