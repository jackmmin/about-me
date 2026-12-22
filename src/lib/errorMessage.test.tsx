// @vitest-environment jsdom
// Supabase DB 오류(Error가 아닌 일반 객체)가 화면에 [object Object] 대신 메시지로 나오는지 검증한다.
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createFakeSupabase } from '../test/fakeSupabase.ts'

const db = createFakeSupabase()
vi.mock('./supabase.ts', () => ({ supabase: db.supabase, supabaseConfigError: null }))

const { HealthPage } = await import('../pages/HealthPage.tsx')
const { errorMessage } = await import('./errorMessage.ts')
const { restoreBackup } = await import('./backup/import.ts')

const open = (tab = 'meals') =>
  render(
    <MemoryRouter initialEntries={[`/health?date=2026-12-01&meal=breakfast&tab=${tab}`]}>
      <HealthPage />
    </MemoryRouter>,
  )

beforeEach(() => db.reset())
afterEach(cleanup)

describe('Supabase 오류 표시', () => {
  it('불러오기 실패 (useLoad)', async () => {
    db.errors.meal_logs = '권한 없음'
    open()
    expect(await screen.findByText('오류: 권한 없음')).toBeTruthy()
  })

  it('끼니 저장 실패 (MealCard)', async () => {
    open()
    const chip = await screen.findByRole('button', { name: '트러블' })
    db.errors.meal_logs = '저장 권한 없음'
    fireEvent.click(chip)
    expect(await screen.findByText('저장 실패: 저장 권한 없음')).toBeTruthy()
  })

  it('기록 복원 실패 (백업)', async () => {
    db.errors.entries = '복원 권한 없음'
    const entry = { id: 'e1', type: 'diary', title: '제목', record_date: '2026-12-01', tags: [], images: [] }
    const backup = { previews: [{ category: 'diary', existing: 0, conflicts: 0 }], entries: { diary: [entry] }, moods: {}, meals: [], exercises: [], symptoms: null }
    const [result] = await restoreBackup('me', backup as never, ['diary'], () => {})
    expect(result.failed).toEqual(['2026-12-01 "제목": 복원 권한 없음'])
  })
})

describe('errorMessage', () => {
  it('오류 종류별 문구', () => {
    expect(errorMessage(new Error('실패'))).toBe('실패')
    expect(errorMessage({ message: '권한 없음', code: '42501' })).toBe('권한 없음')
    expect(errorMessage('문자열')).toBe('문자열')
    for (const e of [null, undefined, {}, { message: '' }, { message: {} }]) expect(errorMessage(e)).toBe('알 수 없는 오류가 발생했습니다.')
  })
})
