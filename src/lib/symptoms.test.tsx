// @vitest-environment jsdom
// 식후 증상 항목 추가·삭제: 목록 규칙과 건강 화면(편집 → 저장 → 끼니 기록)을 메모리 DB로 검증한다.
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createFakeSupabase } from '../test/fakeSupabase.ts'

const db = createFakeSupabase()
vi.mock('./supabase.ts', () => ({ supabase: db.supabase, supabaseConfigError: null }))

const { DEFAULT_SYMPTOMS, SYMPTOM_COUNT_MAX, symptomLabel, withSymptom } = await import('./symptoms.ts')
const { analyzeFoods, searchHealth } = await import('./health.ts')
const { HealthPage } = await import('../pages/HealthPage.tsx')
const DEFAULT_KEYS = DEFAULT_SYMPTOMS.map((s) => s.key)
const DATE = '2026-12-01'

const meal = (over: object) => ({ id: 'm1', log_date: DATE, meal: 'breakfast', foods: ['우유'], symptoms: [], severity: null, note: '', created_at: '1', ...over })

beforeEach(() => {
  db.reset()
  vi.spyOn(window, 'confirm').mockReturnValue(true)
})
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('증상 목록 규칙', () => {
  it('트러블이 기본 항목에 있다', () => {
    expect(symptomLabel('trouble')).toBe('트러블')
  })
  it('직접 추가한 증상은 이름이 곧 키다 (공백 정리)', () => {
    expect(withSymptom(['pain'], '  심한   두통 ')).toEqual(['pain', '심한 두통'])
    expect(symptomLabel('두통')).toBe('두통')
    expect(symptomLabel('constructor')).toBe('constructor')
  })
  it('지운 기본 증상 이름을 다시 넣으면 원래 키로 되살린다', () => {
    expect(withSymptom([], '설사')).toEqual(['diarrhea'])
  })
  it('빈 이름·중복·길이·개수 초과를 막는다', () => {
    expect(() => withSymptom([], '  ')).toThrow('입력')
    expect(() => withSymptom(['pain'], '복통')).toThrow('이미')
    expect(() => withSymptom(['PMS'], 'pms')).toThrow('이미')
    expect(() => withSymptom([], '가'.repeat(21))).toThrow('20자')
    expect(() => withSymptom(Array.from({ length: SYMPTOM_COUNT_MAX }, (_, i) => `s${i}`), '두통')).toThrow('50개')
  })
})

describe('지난 기록', () => {
  it('목록에 없는 증상도 분석·검색에 이름으로 나온다', async () => {
    db.tables.symptom_settings = [{ user_id: 'me', items: ['pain'] }]
    db.tables.meal_logs = [meal({ symptoms: ['두통', 'gas'], severity: 2 })]
    db.tables.exercise_logs = []
    const { foods } = analyzeFoods(db.tables.meal_logs as never)
    expect(foods[0].symptoms.map((s) => symptomLabel(s.key))).toEqual(['두통', '가스'])
    expect((await searchHealth('우유'))[0].text).toContain('증상: 두통, 가스')
  })
})

describe('건강 화면', () => {
  const open = async (mealKey = 'breakfast') => {
    render(
      <MemoryRouter initialEntries={[`/health?date=${DATE}&meal=${mealKey}`]}>
        <HealthPage />
      </MemoryRouter>,
    )
    await waitFor(() => expect(screen.getAllByRole('button', { name: '증상 항목 편집' })).toHaveLength(1))
  }
  const panel = () => within(screen.getAllByRole('tabpanel').at(-1)!)
  const settings = () => db.tables.symptom_settings?.[0]?.items

  it('편집한 적이 없으면 기본 목록을 보여주고 트러블을 저장한다', async () => {
    await open()
    for (const s of DEFAULT_SYMPTOMS) expect(panel().getByRole('button', { name: s.label })).toBeTruthy()
    fireEvent.click(panel().getByRole('button', { name: '트러블' }))
    await waitFor(() => expect(db.tables.meal_logs[0]?.symptoms).toEqual(['trouble']))
    expect(settings()).toBeUndefined()
  })

  it('항목을 추가하면 모든 끼니에 나오고 기록에 저장된다', async () => {
    await open()
    fireEvent.click(panel().getByRole('button', { name: '증상 항목 편집' }))
    const input = panel().getByLabelText('추가할 증상 이름')
    fireEvent.change(input, { target: { value: '두통' } })
    fireEvent.keyDown(input, { key: 'Enter', isComposing: true })
    expect(settings()).toBeUndefined() // 한글 조합 중 Enter는 무시
    fireEvent.keyDown(input, { key: 'Enter' })
    await waitFor(() => expect(settings()).toEqual([...DEFAULT_KEYS, '두통']))
    await waitFor(() => expect((input as HTMLInputElement).value).toBe(''))
    fireEvent.click(panel().getByRole('button', { name: '증상 항목 편집 완료' }))
    fireEvent.click(panel().getByRole('button', { name: '두통' }))
    await waitFor(() => expect(db.tables.meal_logs[0]?.symptoms).toEqual(['두통']))

    fireEvent.click(screen.getByRole('tab', { name: '점심' }))
    expect(panel().getByRole('button', { name: '두통' }).getAttribute('aria-pressed')).toBe('false')
  })

  it('중복 이름은 오류를 보여주고 저장하지 않는다', async () => {
    await open()
    fireEvent.click(panel().getByRole('button', { name: '증상 항목 편집' }))
    fireEvent.change(panel().getByLabelText('추가할 증상 이름'), { target: { value: '복통' } })
    fireEvent.click(panel().getByRole('button', { name: '추가' }))
    expect((await panel().findByRole('alert')).textContent).toContain('이미 있는')
    expect(settings()).toBeUndefined()
  })

  it('삭제해도 기록은 남고, 체크된 끼니에서는 보이며 해제할 수 있다', async () => {
    db.tables.meal_logs = [meal({ symptoms: ['pain'] })]
    await open()
    fireEvent.click(panel().getByRole('button', { name: '증상 항목 편집' }))
    fireEvent.click(panel().getByRole('button', { name: '복통 항목 삭제' }))
    await waitFor(() => expect(settings()).toEqual(DEFAULT_KEYS.filter((k) => k !== 'pain')))
    expect(db.tables.meal_logs[0].symptoms).toEqual(['pain'])

    await waitFor(() => expect(panel().queryByRole('button', { name: '복통 항목 삭제' })).toBeNull())
    fireEvent.click(panel().getByRole('button', { name: '증상 항목 편집 완료' }))
    fireEvent.click(panel().getByRole('button', { name: /복통/, pressed: true }))
    await waitFor(() => expect(db.tables.meal_logs[0].symptoms).toEqual([]))
    expect(panel().queryByRole('button', { name: /복통/ })).toBeNull()
  })

  it('확인창에서 취소하면 삭제하지 않는다', async () => {
    vi.mocked(window.confirm).mockReturnValue(false)
    await open()
    fireEvent.click(panel().getByRole('button', { name: '증상 항목 편집' }))
    fireEvent.click(panel().getByRole('button', { name: '가스 항목 삭제' }))
    expect(panel().getByRole('button', { name: '가스 항목 삭제' })).toBeTruthy()
    expect(settings()).toBeUndefined()
  })

  it('다른 기기에서 바꾼 목록을 덮어쓰지 않는다', async () => {
    await open()
    db.tables.symptom_settings = [{ user_id: 'me', items: ['pain', '두통'] }]
    fireEvent.click(panel().getByRole('button', { name: '증상 항목 편집' }))
    fireEvent.change(panel().getByLabelText('추가할 증상 이름'), { target: { value: '발진' } })
    fireEvent.click(panel().getByRole('button', { name: '추가' }))
    await waitFor(() => expect(settings()).toEqual(['pain', '두통', '발진']))
  })

  it('목록을 불러오지 못하면 기본 목록으로 기록은 되고 편집은 막는다', async () => {
    db.errors.symptom_settings = '연결 실패'
    render(
      <MemoryRouter initialEntries={[`/health?date=${DATE}&meal=breakfast`]}>
        <HealthPage />
      </MemoryRouter>,
    )
    expect((await screen.findByRole('alert')).textContent).toContain('연결 실패')
    expect(screen.queryByRole('button', { name: '증상 항목 편집' })).toBeNull()
    expect(screen.getByRole('button', { name: '복통' })).toBeTruthy()
  })
})
