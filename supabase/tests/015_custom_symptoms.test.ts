// 실제 마이그레이션(002 → 005 → 011 → 014 → 015)을 PGlite에서 순서대로 실행해 제약·권한을 검증한다.
import { PGlite } from '@electric-sql/pglite'
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'

const sql = (name: string) => readFileSync(fileURLToPath(new URL(`../migrations/${name}.sql`, import.meta.url)), 'utf8')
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
create function public.set_updated_at() returns trigger language plpgsql as $$ begin new.updated_at = now(); return new; end $$;
grant usage on schema auth, public to anon, authenticated;
create table storage.objects (id serial primary key);
alter table storage.objects enable row level security;
insert into auth.users values ('${ALICE}', 'alice@example.com', '', null), ('${BOB}', 'bob@example.com', '', null);
`

let db: PGlite
async function as<T>(user: string | null, aal: 'aal1' | 'aal2', query: string, params: unknown[] = []) {
  await db.query(`select set_config('request.jwt.claim.sub', $1, false), set_config('request.jwt.claims', $2, false)`, [user ?? '', JSON.stringify({ aal })])
  await db.exec(`set role ${user ? 'authenticated' : 'anon'}`)
  try {
    return (await db.query<T>(query, params)).rows
  } finally {
    await db.exec('reset role')
  }
}
const UPSERT = 'insert into public.symptom_settings (items) values ($1) on conflict (user_id) do update set items = excluded.items'
const saveMeal = (symptoms: (string | null)[]) => as(ALICE, 'aal2', `insert into public.meal_logs (meal, symptoms) values ('snack', $1)`, [symptoms])

beforeAll(async () => {
  db = await PGlite.create({ extensions: { pgcrypto } })
  await db.exec(STUB)
  for (const name of ['002_meal_logs', '005_multi_snack', '011_more_symptoms', '014_login_lock']) await db.exec(sql(name))
  await saveMeal(['pain', 'cold_sweat']) // 015 이전에 저장된 기록
  await expect(saveMeal(['trouble'])).rejects.toThrow('meal_logs_symptoms_check') // 015 전에는 막힌다
  await db.exec(sql('015_custom_symptoms'))
})
beforeEach(() => db.exec('delete from public.symptom_settings; delete from public.login_attempts'))

describe('015_custom_symptoms', () => {
  it('다시 실행해도 오류가 없고 기존 기록이 남아 있다', async () => {
    await db.exec(sql('015_custom_symptoms'))
    expect(await as(ALICE, 'aal2', `select 1 from public.meal_logs where 'cold_sweat' = any(symptoms)`)).toHaveLength(1)
  })

  it('트러블과 직접 추가한 증상을 저장할 수 있다', async () => {
    await saveMeal(['trouble', '두통'])
    await saveMeal([])
  })

  it('개수·길이 초과와 null은 막는다', async () => {
    await saveMeal(Array.from({ length: 50 }, () => '가'.repeat(20)))
    await expect(saveMeal(Array.from({ length: 51 }, () => 'a'))).rejects.toThrow('meal_logs_symptoms_check')
    await expect(saveMeal(['가'.repeat(1001)])).rejects.toThrow('meal_logs_symptoms_check')
    await expect(saveMeal([null])).rejects.toThrow('meal_logs_symptoms_check')
    await expect(as(ALICE, 'aal2', UPSERT, [Array.from({ length: 51 }, () => 'a')])).rejects.toThrow('check')
  })

  it('계정마다 한 행이고 서로 볼 수 없다', async () => {
    await as(ALICE, 'aal2', UPSERT, [['pain']])
    await as(ALICE, 'aal2', UPSERT, [['두통']])
    await as(BOB, 'aal2', UPSERT, [[]])
    const read = (user: string) => as<{ items: string[] }>(user, 'aal2', 'select items from public.symptom_settings')
    expect(await read(ALICE)).toEqual([{ items: ['두통'] }])
    expect(await read(BOB)).toEqual([{ items: [] }])
    await expect(as(BOB, 'aal2', `insert into public.symptom_settings (user_id, items) values ('${ALICE}', '{}')`)).rejects.toThrow()
  })

  it('OTP 인증 전·비로그인·잠긴 계정은 접근할 수 없다', async () => {
    await as(ALICE, 'aal2', UPSERT, [['pain']])
    expect(await as(ALICE, 'aal1', 'select 1 from public.symptom_settings')).toHaveLength(0)
    await expect(as(null, 'aal1', 'select 1 from public.symptom_settings')).rejects.toThrow('permission denied')
    await db.exec(`insert into public.login_attempts (email, failed_count, locked_at) values ('alice@example.com', 5, now())`)
    expect(await as(ALICE, 'aal2', 'select 1 from public.symptom_settings')).toHaveLength(0)
    await expect(as(ALICE, 'aal2', UPSERT, [['gas']])).rejects.toThrow('row-level security')
  })
})
