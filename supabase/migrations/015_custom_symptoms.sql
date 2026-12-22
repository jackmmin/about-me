-- =============================================================
-- 015: 식후 증상 항목을 사용자가 직접 추가·삭제
-- - symptom_settings: 계정마다 한 행, 화면에 보여줄 증상 목록(순서대로). 행이 없으면 앱의 기본 목록을 쓴다.
-- - meal_logs.symptoms: 정해진 값만 허용하던 제약을 개수·길이 제한으로 바꾼다.
--   기본 증상은 영문 키(src/lib/symptoms.ts), 직접 추가한 증상은 이름 그대로 저장한다.
--
-- 014_login_lock.sql을 먼저 실행한 상태여야 한다.
-- Supabase 대시보드 > SQL Editor에 붙여넣고 실행한다. 여러 번 실행해도 안전하다.
-- 앱을 배포(push)하기 전에 실행한다. 실행 후에는 011을 다시 실행하지 않는다.
-- =============================================================

alter table public.meal_logs drop constraint if exists meal_logs_symptoms_check;
alter table public.meal_logs
  add constraint meal_logs_symptoms_check
  check (
    cardinality(symptoms) <= 50
    and array_position(symptoms, null) is null
    and char_length(array_to_string(symptoms, '')) <= 1000
  );

create table if not exists public.symptom_settings (
  user_id    uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  items      text[] not null
             check (
               cardinality(items) <= 50
               and array_position(items, null) is null
               and char_length(array_to_string(items, '')) <= 1000
             ),
  updated_at timestamptz not null default now()
);

drop trigger if exists symptom_settings_updated_at on public.symptom_settings;
create trigger symptom_settings_updated_at
  before update on public.symptom_settings
  for each row execute function public.set_updated_at();

revoke all on public.symptom_settings from anon;
grant select, insert, update, delete on public.symptom_settings to authenticated;

-- 본인 + aal2(OTP 인증 완료) 세션만
alter table public.symptom_settings enable row level security;
drop policy if exists "owner with mfa" on public.symptom_settings;
create policy "owner with mfa" on public.symptom_settings
  for all to authenticated
  using ((select auth.uid()) = user_id and (select auth.jwt() ->> 'aal') = 'aal2')
  with check ((select auth.uid()) = user_id and (select auth.jwt() ->> 'aal') = 'aal2');

-- 잠긴 계정 차단 (014와 같은 정책)
drop policy if exists "account not locked" on public.symptom_settings;
create policy "account not locked" on public.symptom_settings
  as restrictive for all to authenticated
  using (not (select public.account_locked()))
  with check (not (select public.account_locked()));
