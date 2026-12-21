// 014_login_lock.sql을 PGlite(WASM Postgres)에서 실제로 실행해 잠금 동작을 검증한다.
// Supabase의 auth/storage 스키마는 테스트에 필요한 만큼만 흉내 낸다.
import { PGlite } from '@electric-sql/pglite'
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { beforeEach, describe, expect, it } from 'vitest'

const migration = readFileSync(fileURLToPath(new URL('../migrations/014_login_lock.sql', import.meta.url)), 'utf8')

const ALICE = '11111111-1111-1111-1111-111111111111'
const BOB = '22222222-2222-2222-2222-222222222222'

const STUB = `
create role anon; create role authenticated; create role service_role;
create schema auth; create schema extensions; create schema storage;
create extension pgcrypto with schema extensions;

create table auth.users (id uuid primary key, email text, encrypted_password text, banned_until timestamptz);
create table auth.sessions (id uuid primary key default gen_random_uuid(), user_id uuid);
create table auth.refresh_tokens (id bigserial primary key, user_id varchar, session_id uuid);
create function auth.uid() returns uuid language sql stable
  as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
create function auth.jwt() returns jsonb language sql stable
  as $$ select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $$;
grant usage on schema auth, extensions, storage, public to anon, authenticated;

create table storage.objects (id serial primary key, bucket_id text, name text);
alter table storage.objects enable row level security;
create policy "images owner with mfa" on storage.objects for all to authenticated
  using ((select auth.jwt() ->> 'aal') = 'aal2') with check ((select auth.jwt() ->> 'aal') = 'aal2');
grant all on storage.objects to authenticated;
grant usage on all sequences in schema storage to authenticated;

create table public.entries (id serial primary key, user_id uuid, body text);
alter table public.entries enable row level security;
create policy "owner with mfa" on public.entries for all to authenticated
  using ((select auth.uid()) = user_id and (select auth.jwt() ->> 'aal') = 'aal2')
  with check ((select auth.uid()) = user_id and (select auth.jwt() ->> 'aal') = 'aal2');
grant all on public.entries to authenticated;
grant usage on all sequences in schema public to authenticated;

insert into auth.users values
  ('${ALICE}', 'Alice@Example.com', extensions.crypt('alice-pw', extensions.gen_salt('bf')), null),
  ('${BOB}', 'bob@example.com', extensions.crypt('bob-pw', extensions.gen_salt('bf')), null);
insert into auth.sessions (user_id) values ('${ALICE}'), ('${BOB}');
insert into auth.refresh_tokens (user_id) values ('${ALICE}'), ('${BOB}');
insert into public.entries (user_id, body) values ('${ALICE}', 'a1'), ('${BOB}', 'b1');
insert into storage.objects (bucket_id, name) values ('images', '${ALICE}/x.webp');
`

let db: PGlite

// 지정한 역할·사용자로 쿼리를 실행하고 관리자(postgres)로 돌아온다
async function as<T>(role: 'anon' | 'authenticated', user: string | null, aal: 'aal1' | 'aal2', sql: string, params: unknown[] = []) {
  await db.query(`select set_config('request.jwt.claim.sub', $1, false), set_config('request.jwt.claims', $2, false)`, [
    user ?? '',
    JSON.stringify(user ? { sub: user, aal, role } : { role }),
  ])
  await db.exec(`set role ${role}`)
  try {
    return (await db.query<T>(sql, params)).rows
  } finally {
    await db.exec('reset role')
  }
}

const fail = (email: string) =>
  as<{ locked: boolean }>('anon', null, 'aal1', 'select public.record_login_failure($1) as locked', [email]).then((r) => r[0].locked)

const attempts = async (email: string) =>
  (await db.query<{ failed_count: number; locked_at: string | null }>('select failed_count, locked_at from public.login_attempts where email = $1', [email]))
    .rows[0]

beforeEach(async () => {
  db = await PGlite.create({ extensions: { pgcrypto } })
  await db.exec(STUB)
  await db.exec(migration)
})

describe('014_login_lock', () => {
  it('여러 번 실행해도 오류가 없다', async () => {
    await db.exec(migration)
  })

  it('4회까지는 잠기지 않고 5회째에 잠긴다 (이메일 대소문자 무시)', async () => {
    for (let i = 0; i < 4; i++) expect(await fail('alice@example.com')).toBe(false)
    expect((await attempts('alice@example.com')).failed_count).toBe(4)
    expect(await fail(' ALICE@example.com ')).toBe(true)

    const row = await attempts('alice@example.com')
    expect(row.failed_count).toBe(5)
    expect(row.locked_at).not.toBeNull()
    const user = (await db.query<{ banned: boolean }>(`select banned_until > now() + interval '50 years' as banned from auth.users where id = $1`, [ALICE])).rows[0]
    expect(user.banned).toBe(true)
    // 잠긴 사용자의 세션만 지워지고 다른 사용자는 그대로
    expect((await db.query('select 1 from auth.sessions where user_id = $1', [ALICE])).rows).toHaveLength(0)
    expect((await db.query('select 1 from auth.refresh_tokens where user_id = $1', [ALICE])).rows).toHaveLength(0)
    expect((await db.query('select 1 from auth.sessions where user_id = $1', [BOB])).rows).toHaveLength(1)
  })

  it('잠긴 뒤에는 계속 true를 돌려주고 횟수는 더 오르지 않는다', async () => {
    for (let i = 0; i < 5; i++) await fail('alice@example.com')
    expect(await fail('alice@example.com')).toBe(true)
    expect((await attempts('alice@example.com')).failed_count).toBe(5)
  })

  it('없는 이메일은 기록하지 않는다', async () => {
    for (let i = 0; i < 6; i++) expect(await fail('nobody@example.com')).toBe(false)
    expect((await db.query('select 1 from public.login_attempts')).rows).toHaveLength(0)
  })

  it('로그인 성공 시 본인 실패 횟수만 초기화된다', async () => {
    for (let i = 0; i < 3; i++) await fail('alice@example.com')
    await fail('bob@example.com')
    await as('authenticated', ALICE, 'aal1', 'select public.reset_login_failures()')
    expect(await attempts('alice@example.com')).toBeUndefined()
    expect((await attempts('bob@example.com')).failed_count).toBe(1)
    // 초기화 후 다시 5회를 틀려야 잠긴다
    for (let i = 0; i < 4; i++) expect(await fail('alice@example.com')).toBe(false)
  })

  it('잠긴 계정은 초기화 함수로 풀리지 않는다', async () => {
    for (let i = 0; i < 5; i++) await fail('alice@example.com')
    await as('authenticated', ALICE, 'aal2', 'select public.reset_login_failures()')
    expect((await attempts('alice@example.com')).locked_at).not.toBeNull()
  })

  it('잠긴 계정은 이미 로그인한 세션이라도 데이터·사진에 접근할 수 없다', async () => {
    const read = () => as<{ body: string }>('authenticated', ALICE, 'aal2', 'select body from public.entries')
    const photos = () => as('authenticated', ALICE, 'aal2', 'select name from storage.objects')
    expect(await read()).toEqual([{ body: 'a1' }])
    expect(await photos()).toHaveLength(1)
    expect((await as<{ locked: boolean }>('authenticated', ALICE, 'aal2', 'select public.account_locked() as locked'))[0].locked).toBe(false)

    for (let i = 0; i < 5; i++) await fail('alice@example.com')

    expect((await as<{ locked: boolean }>('authenticated', ALICE, 'aal2', 'select public.account_locked() as locked'))[0].locked).toBe(true)
    expect(await read()).toEqual([])
    expect(await photos()).toEqual([])
    await expect(as('authenticated', ALICE, 'aal2', `insert into public.entries (user_id, body) values ('${ALICE}', 'x')`)).rejects.toThrow(/row-level security/)
    // 다른 사용자는 영향 없음
    expect(await as('authenticated', BOB, 'aal2', 'select body from public.entries')).toEqual([{ body: 'b1' }])
  })

  it('앱(anon·authenticated)은 실패 기록 테이블을 직접 읽거나 지울 수 없다', async () => {
    await fail('alice@example.com')
    await expect(as('anon', null, 'aal1', 'select * from public.login_attempts')).rejects.toThrow(/permission denied/)
    await expect(as('authenticated', ALICE, 'aal2', 'delete from public.login_attempts')).rejects.toThrow(/permission denied/)
  })

  it('잠금 해제는 관리자 쿼리로만 가능하다', async () => {
    for (let i = 0; i < 5; i++) await fail('alice@example.com')
    await expect(as('authenticated', ALICE, 'aal2', `select public.unlock_account('alice@example.com')`)).rejects.toThrow(/permission denied/)
    await expect(as('anon', null, 'aal1', `select public.unlock_account('alice@example.com')`)).rejects.toThrow(/permission denied/)

    const msg = (await db.query<{ m: string }>(`select public.unlock_account('ALICE@example.com') as m`)).rows[0].m
    expect(msg).toContain('잠금 해제 완료')
    expect(await attempts('alice@example.com')).toBeUndefined()
    expect((await db.query<{ b: string | null }>('select banned_until as b from auth.users where id = $1', [ALICE])).rows[0].b).toBeNull()
    expect(await as('authenticated', ALICE, 'aal2', 'select body from public.entries')).toEqual([{ body: 'a1' }])
    // 해제 후 횟수는 처음부터 다시 센다
    expect(await fail('alice@example.com')).toBe(false)
    expect((await attempts('alice@example.com')).failed_count).toBe(1)
  })

  it('대시보드에서 Unban만 해서는 풀리지 않는다', async () => {
    for (let i = 0; i < 5; i++) await fail('alice@example.com')
    await db.exec(`update auth.users set banned_until = null where id = '${ALICE}'`)
    expect((await as<{ locked: boolean }>('authenticated', ALICE, 'aal2', 'select public.account_locked() as locked'))[0].locked).toBe(true)
    expect(await fail('alice@example.com')).toBe(true)
  })

  it('현재 비밀번호 확인은 aal2 세션에서만 맞을 때 true', async () => {
    const verify = (pw: string, aal: 'aal1' | 'aal2' = 'aal2') =>
      as<{ ok: boolean }>('authenticated', ALICE, aal, 'select public.verify_my_password($1) as ok', [pw]).then((r) => r[0].ok)
    expect(await verify('alice-pw')).toBe(true)
    expect(await verify('wrong')).toBe(false)
    expect(await verify('bob-pw')).toBe(false)
    expect(await verify('alice-pw', 'aal1')).toBe(false)
    await expect(as('anon', null, 'aal1', `select public.verify_my_password('alice-pw')`)).rejects.toThrow(/permission denied/)
  })
})
