-- =============================================================
-- 014: 로그인 비밀번호 5회 실패 시 계정 잠금 + 비밀번호 변경 지원
--
-- - 앱 로그인 화면에서 비밀번호가 틀릴 때마다 record_login_failure(email)로 횟수를 올린다.
--   5회가 되면 계정을 잠근다: auth.users.banned_until을 먼 미래로 설정(로그인·토큰 갱신 차단)하고
--   기존 세션을 모두 지운다.
-- - 로그인에 성공하면 reset_login_failures()로 횟수를 0으로 되돌린다. 잠긴 계정은 풀지 않는다.
-- - 잠긴 계정은 모든 테이블·사진 Storage에 접근할 수 없다 (restrictive 정책 "account not locked").
--   이미 로그인돼 있던 기기도 즉시 데이터가 막힌다.
-- - 잠금 해제는 관리자만, SQL Editor에서: select public.unlock_account('이메일');
--   (앱·anon·authenticated는 이 함수를 호출할 수 없다. 대시보드의 Unban만으로는 풀리지 않는다.)
-- - 한계: 무료 플랜에는 로그인 실패를 서버에서 가로채는 Auth Hook이 없어서, 앱을 거친 로그인 실패만 센다.
--
-- 주의: 앞으로 새 테이블을 만들면 이 파일 맨 아래의 restrictive 정책 블록을 다시 실행한다.
--
-- Supabase 대시보드 > SQL Editor에 붙여넣고 실행한다. 여러 번 실행해도 안전하다.
-- =============================================================

-- 이메일별 로그인 실패 기록. 앱에서는 직접 읽거나 쓸 수 없고 아래 함수로만 바뀐다.
create table if not exists public.login_attempts (
  email        text primary key,          -- 소문자로 저장
  failed_count integer not null default 0,
  locked_at    timestamptz,               -- null이 아니면 잠김 (unlock_account로만 지움)
  updated_at   timestamptz not null default now()
);

alter table public.login_attempts enable row level security;
revoke all on public.login_attempts from public, anon, authenticated;

-- -------------------------------------------------------------
-- 현재 로그인한 사용자가 잠겼는지 (RLS 정책·앱·Worker가 사용)
-- -------------------------------------------------------------
create or replace function public.account_locked()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from auth.users u
    where u.id = (select auth.uid())
      and (
        u.banned_until > now()
        or exists (
          select 1 from public.login_attempts a
          where a.email = lower(u.email) and a.locked_at is not null
        )
      )
  );
$$;

revoke all on function public.account_locked() from public, anon;
grant execute on function public.account_locked() to authenticated;

-- -------------------------------------------------------------
-- 로그인 비밀번호 실패 1회 기록. 반환값: 계정이 잠겼으면 true
-- 없는 이메일은 기록하지 않고 false (아무 이메일로 테이블을 채우지 못하게)
-- -------------------------------------------------------------
create or replace function public.record_login_failure(p_email text)
returns boolean
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_email text := lower(trim(coalesce(p_email, '')));
  v_user  uuid;
  v_count integer;
begin
  select u.id into v_user from auth.users u where lower(u.email) = v_email;
  if v_user is null then
    return false;
  end if;

  -- 이미 잠긴 계정은 횟수를 더 올리지 않는다
  if exists (select 1 from public.login_attempts a where a.email = v_email and a.locked_at is not null)
     or exists (select 1 from auth.users u where u.id = v_user and u.banned_until > now()) then
    return true;
  end if;

  insert into public.login_attempts as a (email, failed_count, updated_at)
  values (v_email, 1, now())
  on conflict (email) do update
    set failed_count = a.failed_count + 1,
        updated_at = now()
  returning a.failed_count into v_count;

  if v_count < 5 then
    return false;
  end if;

  update public.login_attempts set locked_at = now(), updated_at = now() where email = v_email;
  -- 'infinity'는 Auth 서버가 읽지 못할 수 있어 100년 뒤로 설정한다
  update auth.users set banned_until = now() + interval '100 years' where id = v_user;
  delete from auth.refresh_tokens where user_id = v_user::text;
  delete from auth.sessions where user_id = v_user;
  return true;
end;
$$;

revoke all on function public.record_login_failure(text) from public;
grant execute on function public.record_login_failure(text) to anon, authenticated;

-- -------------------------------------------------------------
-- 로그인 성공 시 본인 실패 횟수 초기화 (잠긴 기록은 지우지 않는다)
-- -------------------------------------------------------------
create or replace function public.reset_login_failures()
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  delete from public.login_attempts a
  using auth.users u
  where u.id = (select auth.uid())
    and a.email = lower(u.email)
    and a.locked_at is null;
end;
$$;

revoke all on function public.reset_login_failures() from public, anon;
grant execute on function public.reset_login_failures() to authenticated;

-- -------------------------------------------------------------
-- 비밀번호 변경 화면: 현재 비밀번호 확인 (OTP까지 마친 aal2 세션, 잠기지 않은 계정만)
-- -------------------------------------------------------------
create or replace function public.verify_my_password(p_password text)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_hash text;
begin
  if (select auth.jwt() ->> 'aal') is distinct from 'aal2' or public.account_locked() then
    return false;
  end if;
  select u.encrypted_password into v_hash from auth.users u where u.id = (select auth.uid());
  if v_hash is null or v_hash = '' or p_password is null then
    return false;
  end if;
  return extensions.crypt(p_password, v_hash) = v_hash;
end;
$$;

revoke all on function public.verify_my_password(text) from public, anon;
grant execute on function public.verify_my_password(text) to authenticated;

-- -------------------------------------------------------------
-- 관리자 전용 잠금 해제. SQL Editor(postgres)에서만 실행 가능.
--   select public.unlock_account('someone@example.com');
-- -------------------------------------------------------------
create or replace function public.unlock_account(p_email text)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_email text := lower(trim(coalesce(p_email, '')));
  v_found integer;
begin
  update auth.users set banned_until = null where lower(email) = v_email;
  get diagnostics v_found = row_count;
  delete from public.login_attempts where email = v_email;
  if v_found = 0 then
    return '해당 이메일의 사용자가 없습니다: ' || v_email;
  end if;
  return '잠금 해제 완료: ' || v_email;
end;
$$;

revoke all on function public.unlock_account(text) from public, anon, authenticated, service_role;

-- -------------------------------------------------------------
-- 잠긴 계정은 모든 데이터 접근 차단 (기존 "owner with mfa" 정책에 AND로 더해지는 restrictive 정책)
-- -------------------------------------------------------------
do $$
declare
  t text;
begin
  for t in
    select tablename from pg_tables
    where schemaname = 'public' and rowsecurity and tablename <> 'login_attempts'
  loop
    execute format('drop policy if exists "account not locked" on public.%I', t);
    execute format(
      'create policy "account not locked" on public.%I
         as restrictive for all to authenticated
         using (not (select public.account_locked()))
         with check (not (select public.account_locked()))',
      t
    );
  end loop;
end;
$$;

drop policy if exists "account not locked" on storage.objects;
create policy "account not locked" on storage.objects
  as restrictive for all to authenticated
  using (not (select public.account_locked()))
  with check (not (select public.account_locked()));
