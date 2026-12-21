// @vitest-environment jsdom
// 매일 기록 알림: 로직 · 로그인 후 권유 카드 · 계정 화면 설정을 Capacitor 플러그인을 가짜로 바꿔 검증한다.
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const mock = vi.hoisted(() => ({
  native: true,
  pluginAvailable: true,
  permission: 'granted' as string,
  requestResult: 'granted' as string,
  schedule: vi.fn(async () => ({})),
  cancel: vi.fn(async () => {}),
  requestPermissions: vi.fn(),
}))

vi.mock('@capacitor/core', () => ({
  Capacitor: {
    isNativePlatform: () => mock.native,
    isPluginAvailable: () => mock.pluginAvailable,
  },
}))
vi.mock('@capacitor/local-notifications', () => ({
  LocalNotifications: {
    checkPermissions: async () => ({ display: mock.permission }),
    requestPermissions: mock.requestPermissions,
    schedule: mock.schedule,
    cancel: mock.cancel,
  },
}))
vi.mock('./supabase.ts', () => ({ supabase: {}, supabaseConfigError: null }))
vi.mock('../auth/useAuth.ts', () => ({ useAuth: () => ({ status: 'ready', session: { user: { email: 'me@example.com' } } }) }))

const reminder = await import('./reminder.ts')
const { ReminderPrompt } = await import('../components/ReminderPrompt.tsx')
const { AccountPage } = await import('../pages/AccountPage.tsx')

const scheduledTime = () => {
  const calls = mock.schedule.mock.calls as unknown as [{ notifications: { schedule: { on: { hour: number; minute: number } }; body: string }[] }][]
  const n = calls.at(-1)?.[0].notifications[0]
  return n && { ...n.schedule.on, body: n.body }
}

beforeEach(() => {
  vi.clearAllMocks()
  localStorage.clear()
  reminder.resetReminderStateForTest()
  mock.native = true
  mock.pluginAvailable = true
  mock.permission = 'prompt'
  mock.requestResult = 'granted'
  mock.requestPermissions.mockImplementation(async () => {
    mock.permission = mock.requestResult
    return { display: mock.requestResult }
  })
})
afterEach(cleanup)

describe('reminder 로직', () => {
  it('parseTime', () => {
    expect(reminder.parseTime('12:00')).toEqual({ hour: 12, minute: 0 })
    expect(reminder.parseTime('7:05')).toEqual({ hour: 7, minute: 5 })
    expect(reminder.parseTime('24:00')).toBeNull()
    expect(reminder.parseTime('12:60')).toBeNull()
    expect(reminder.parseTime('')).toBeNull()
    expect(reminder.parseTime(null)).toBeNull()
  })

  it('기본값은 꺼짐 · 12:00, 잘못 저장된 시각은 기본값', () => {
    expect(reminder.loadReminderSettings()).toEqual({ enabled: false, time: '12:00' })
    localStorage.setItem('reminder.time', 'abc')
    expect(reminder.loadReminderSettings().time).toBe('12:00')
  })

  it('웹·예전 APK에서는 권유하지 않는다', () => {
    mock.native = false
    expect(reminder.shouldShowReminderPrompt()).toBe(false)
    mock.native = true
    mock.pluginAvailable = false
    expect(reminder.shouldShowReminderPrompt()).toBe(false)
  })

  it('알림을 안 받는 앱 사용자에게만 권유, 나중에/앞으로 보지 않기', () => {
    expect(reminder.shouldShowReminderPrompt()).toBe(true)
    reminder.snoozeReminderPrompt()
    expect(reminder.shouldShowReminderPrompt()).toBe(false)
    reminder.resetReminderStateForTest() // 앱 재실행
    expect(reminder.shouldShowReminderPrompt()).toBe(true)
    reminder.dismissReminderPromptForever()
    reminder.resetReminderStateForTest()
    expect(reminder.shouldShowReminderPrompt()).toBe(false)
  })

  it('켜면 권한을 요청하고 매일 반복 예약, 이후 권유하지 않음', async () => {
    expect(await reminder.enableReminder()).toBe('enabled')
    expect(mock.requestPermissions).toHaveBeenCalled()
    expect(scheduledTime()).toEqual({ hour: 12, minute: 0, body: '일상을 기록해보세요' })
    expect(reminder.loadReminderSettings()).toEqual({ enabled: true, time: '12:00' })
    expect(reminder.shouldShowReminderPrompt()).toBe(false)
  })

  it('권한을 거부하면 켜지 않는다', async () => {
    mock.requestResult = 'denied'
    expect(await reminder.enableReminder()).toBe('denied')
    expect(mock.schedule).not.toHaveBeenCalled()
    expect(reminder.loadReminderSettings().enabled).toBe(false)
  })

  it('끄면 예약을 취소한다', async () => {
    await reminder.enableReminder()
    await reminder.disableReminder()
    expect(mock.cancel).toHaveBeenLastCalledWith({ notifications: [{ id: reminder.REMINDER_ID }] })
    expect(reminder.loadReminderSettings().enabled).toBe(false)
  })

  it('앱 시작 시 켜져 있으면 다시 예약, 권한이 사라졌으면 꺼짐으로 표시', async () => {
    await reminder.enableReminder('08:30')
    mock.schedule.mockClear()
    await reminder.syncReminder()
    expect(scheduledTime()).toMatchObject({ hour: 8, minute: 30 })

    mock.permission = 'denied'
    mock.schedule.mockClear()
    await reminder.syncReminder()
    expect(mock.schedule).not.toHaveBeenCalled()
    expect(reminder.loadReminderSettings()).toEqual({ enabled: false, time: '08:30' })
  })
})

describe('로그인 후 권유 카드', () => {
  const renderPrompt = () => render(<MemoryRouter><ReminderPrompt /></MemoryRouter>)

  it('알림 받기 → 예약하고 안내', async () => {
    renderPrompt()
    fireEvent.click(await screen.findByRole('button', { name: '알림 받기' }))
    expect((await screen.findByRole('status')).textContent).toContain('매일 12:00에 알려드릴게요')
    expect(scheduledTime()).toMatchObject({ hour: 12, minute: 0 })
  })

  it('권한 거부 → 설정 안내', async () => {
    mock.requestResult = 'denied'
    renderPrompt()
    fireEvent.click(await screen.findByRole('button', { name: '알림 받기' }))
    expect((await screen.findByRole('status')).textContent).toBe(reminder.PERMISSION_DENIED_MESSAGE)
  })

  it('나중에 → 숨김(다음 실행 때 다시)', async () => {
    renderPrompt()
    fireEvent.click(await screen.findByRole('button', { name: '나중에' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(localStorage.getItem('reminder.promptDismissed')).toBeNull()
  })

  it('앞으로 보지 않기 → 다시 그려도 안 보임', async () => {
    const { unmount } = renderPrompt()
    fireEvent.click(await screen.findByRole('button', { name: '앞으로 보지 않기' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    unmount()
    reminder.resetReminderStateForTest()
    renderPrompt()
    await act(async () => {})
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('이미 알림을 받는 사용자에게는 안 보임', async () => {
    mock.permission = 'granted'
    await reminder.enableReminder()
    renderPrompt()
    await act(async () => {})
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('웹에서는 안 보임', async () => {
    mock.native = false
    renderPrompt()
    await act(async () => {})
    expect(screen.queryByRole('dialog')).toBeNull()
  })
})

describe('계정 화면 알림 설정', () => {
  const toggle = () => screen.getByRole('switch', { name: '알림 받기' })

  it('앞으로 보지 않기를 눌렀어도 계정 화면에서 켤 수 있다', async () => {
    reminder.dismissReminderPromptForever()
    render(<AccountPage />)
    expect(toggle().getAttribute('aria-checked')).toBe('false')
    fireEvent.click(toggle())
    await waitFor(() => expect(toggle().getAttribute('aria-checked')).toBe('true'))
    expect(scheduledTime()).toMatchObject({ hour: 12, minute: 0 })
  })

  it('켜진 상태에서 시각을 바꾸면 새 시각으로 다시 예약', async () => {
    await reminder.enableReminder()
    render(<AccountPage />)
    fireEvent.change(screen.getByLabelText('알림 시각'), { target: { value: '13:30' } })
    await waitFor(() => expect(scheduledTime()).toMatchObject({ hour: 13, minute: 30 }))
    expect(reminder.loadReminderSettings()).toEqual({ enabled: true, time: '13:30' })
  })

  it('꺼진 상태에서 시각만 바꾸면 저장만 하고 예약하지 않는다', async () => {
    render(<AccountPage />)
    fireEvent.change(screen.getByLabelText('알림 시각'), { target: { value: '09:15' } })
    expect(mock.schedule).not.toHaveBeenCalled()
    expect(reminder.loadReminderSettings()).toEqual({ enabled: false, time: '09:15' })
  })

  it('끄면 예약 취소', async () => {
    await reminder.enableReminder()
    render(<AccountPage />)
    fireEvent.click(toggle())
    await waitFor(() => expect(toggle().getAttribute('aria-checked')).toBe('false'))
    expect(mock.cancel).toHaveBeenCalled()
    expect(screen.getByRole('status').textContent).toBe('알림을 껐습니다.')
  })

  it('웹에서는 Android 앱 안내만', () => {
    mock.native = false
    render(<AccountPage />)
    expect(screen.queryByRole('switch')).toBeNull()
    expect(screen.getByText('Android 앱(최신 버전)에서 설정할 수 있어요.')).toBeTruthy()
  })
})
