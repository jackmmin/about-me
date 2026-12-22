// 증상 목록 백업·복원: 실제 ZIP을 만들고 다시 읽어 검증한다.
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createFakeSupabase } from '../../test/fakeSupabase.ts'

const db = createFakeSupabase()
vi.mock('../supabase.ts', () => ({ supabase: db.supabase, supabaseConfigError: null }))

const { createBackup } = await import('./export.ts')
const { readBackup, restoreBackup } = await import('./import.ts')
const { ZipReader } = await import('./zip.ts')

const MEAL = { id: 'm1', log_date: '2026-12-01', meal: 'lunch', foods: ['우유'], symptoms: ['두통'], severity: 1, note: '', created_at: '1', updated_at: '1' }

async function backup() {
  const chunks: Uint8Array[] = []
  const sink = { write: async (c: Uint8Array) => void chunks.push(c), close: async () => {}, abort: async () => {} }
  await createBackup(sink, ['health'], () => {})
  return new Blob(chunks as Uint8Array<ArrayBuffer>[])
}
const restore = async (file: Blob) => {
  const loaded = await readBackup(file)
  return { preview: loaded.previews[0], result: (await restoreBackup('me', loaded, ['health'], () => {}))[0] }
}

beforeEach(() => {
  db.reset()
  db.tables.meal_logs = [structuredClone(MEAL)]
  db.tables.exercise_logs = []
})

describe('증상 목록 백업·복원', () => {
  it('빈 계정에 끼니와 증상 목록을 함께 복원한다', async () => {
    db.tables.symptom_settings = [{ user_id: 'me', items: ['pain', '두통'] }]
    const file = await backup()
    db.reset()
    const { preview, result } = await restore(file)
    expect(preview).toMatchObject({ total: 2, added: 2, existing: 0 })
    expect(result).toMatchObject({ added: 2, failed: [] })
    expect(db.tables.symptom_settings[0].items).toEqual(['pain', '두통'])
    expect(db.tables.meal_logs[0].symptoms).toEqual(['두통'])
  })

  it('이미 편집한 목록은 덮어쓰지 않는다', async () => {
    db.tables.symptom_settings = [{ user_id: 'me', items: ['pain', '두통'] }]
    const file = await backup()
    db.tables.symptom_settings = [{ user_id: 'me', items: ['gas'] }]
    const { preview } = await restore(file)
    expect(preview).toMatchObject({ added: 0, existing: 2 })
    expect(db.tables.symptom_settings).toEqual([{ user_id: 'me', items: ['gas'] }])
  })

  it('증상 목록이 없는 백업(예전 형식)도 읽는다', async () => {
    const file = await backup()
    expect((await ZipReader.open(file)).has('health/symptoms.json')).toBe(false)
    db.reset()
    const { preview } = await restore(file)
    expect(preview).toMatchObject({ total: 1, added: 1 })
    expect(db.tables.symptom_settings ?? []).toEqual([])
  })
})
