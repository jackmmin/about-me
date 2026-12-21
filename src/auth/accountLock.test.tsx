// @vitest-environment jsdom
// 로그인 5회 잠금 · 잠금 화면 · 비밀번호 변경 화면을 supabase를 가짜로 바꿔 검증한다.
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

type AuthCallback = (event: string, session: unknown) => void

const mock = vi.hoisted(() => ({
  signInWithPassword: vi.fn(),
  signOut: vi.fn(async () => ({ error: null })),
  updateUser: vi.fn(),
  getSession: vi.fn(async () => ({ data: { session: null } })),
  getAal: vi.fn(async () => ({ data: { currentLevel: 'aal2', nextLevel: 'aal2' }, error: null })),
  rpc: vi.fn(),
  authCallback: null as AuthCallback | null,
}))

vi.mock('../lib/supabase.ts', () => ({
  supabaseConfigError: null,
  supabase: {
    rpc: mock.rpc,
    auth: {
      signInWithPassword: mock.signInWithPassword,
      signOut: mock.signOut,
      updateUser: mock.updateUser,
      getSession: mock.getSession,
      mfa: { getAuthenticatorAssuranceLevel: mock.getAal },
      onAuthStateChange: (cb: AuthCallback) => {
        mock.authCallback = cb
        return { data: { subscription: { unsubscribe: () => {} } } }
      },
    },
  },
}))

const { ACCOUNT_LOCKED_EVENT, LOCKED_MESSAGE } = await import('../lib/accountLock.ts')
const { Login } = await import('../pages/Login.tsx')
const { AccountLocked } = await import('../pages/AccountLocked.tsx')
const { AccountPage } = await import('../pages/AccountPage.tsx')
const { AuthProvider } = await import('./AuthProvider.tsx')
const { useAuth } = await import('./useAuth.ts')

const invalid = { error: { code: 'invalid_credentials', message: 'Invalid login credentials' } }
const session = { user: { id: 'u1', email: 'me@example.com' } }

function fillLogin(email: string, password: string) {
  fireEvent.change(screen.getByPlaceholderText('이메일'), { target: { value: email } })
  fireEvent.change(screen.getByPlaceholderText('비밀번호'), { target: { value: password } })
  fireEvent.click(screen.getByRole('button', { name: '로그인' }))
}

let lockEvents = 0
const onLock = () => lockEvents++

beforeEach(() => {
  vi.clearAllMocks()
  mock.rpc.mockResolvedValue({ data: false, error: null })
  lockEvents = 0
  window.addEventListener(ACCOUNT_LOCKED_EVENT, onLock)
})
afterEach(() => {
  cleanup()
  window.removeEventListener(ACCOUNT_LOCKED_EVENT, onLock)
})

describe('로그인 화면', () => {
  it('비밀번호가 틀리면 실패를 기록하고 오류만 보여준다', async () => {
    mock.signInWithPassword.mockResolvedValue(invalid)
    render(<Login />)
    fillLogin('me@example.com', 'wrong')
    expect(await screen.findByText('이메일 또는 비밀번호가 올바르지 않습니다.')).toBeTruthy()
    expect(mock.rpc).toHaveBeenCalledWith('record_login_failure', { p_email: 'me@example.com' })
    expect(lockEvents).toBe(0)
  })

  it('서버 기준 5번째 실패에서 계정 잠금을 알린다', async () => {
    let count = 0
    mock.signInWithPassword.mockResolvedValue(invalid)
    mock.rpc.mockImplementation(async (fn: string) => (fn === 'record_login_failure' ? { data: ++count >= 5, error: null } : { data: null, error: null }))
    render(<Login />)
    for (let i = 1; i <= 4; i++) {
      fillLogin('me@example.com', `wrong${i}`)
      await waitFor(() => expect(count).toBe(i))
      await waitFor(() => expect(screen.getByRole('button', { name: '로그인' }).hasAttribute('disabled')).toBe(false))
      expect(lockEvents).toBe(0)
    }
    fillLogin('me@example.com', 'wrong5')
    await waitFor(() => expect(lockEvents).toBe(1))
  })

  it('이미 잠긴 계정(banned)이면 실패를 더 기록하지 않고 잠금을 알린다', async () => {
    mock.signInWithPassword.mockResolvedValue({ error: { code: 'user_banned', message: 'User is banned' } })
    render(<Login />)
    fillLogin('me@example.com', 'whatever')
    await waitFor(() => expect(lockEvents).toBe(1))
    expect(mock.rpc).not.toHaveBeenCalledWith('record_login_failure', expect.anything())
  })

  it('로그인에 성공하면 실패 횟수를 초기화한다', async () => {
    mock.signInWithPassword.mockResolvedValue({ error: null })
    render(<Login />)
    fillLogin('me@example.com', 'right')
    await waitFor(() => expect(mock.rpc).toHaveBeenCalledWith('reset_login_failures'))
    expect(lockEvents).toBe(0)
  })

  it('실패 기록 호출이 실패해도 오류 안내는 보인다', async () => {
    mock.signInWithPassword.mockResolvedValue(invalid)
    mock.rpc.mockResolvedValue({ data: null, error: { message: 'network' } })
    render(<Login />)
    fillLogin('me@example.com', 'wrong')
    expect(await screen.findByText('이메일 또는 비밀번호가 올바르지 않습니다.')).toBeTruthy()
  })
})

describe('잠금 화면', () => {
  it('토스트로 관리자 문의를 안내하고 입력할 것이 없다', () => {
    render(<AccountLocked />)
    expect(screen.getByRole('alert').textContent).toContain(LOCKED_MESSAGE)
    expect(screen.queryAllByRole('textbox')).toHaveLength(0)
    expect(document.querySelectorAll('input')).toHaveLength(0)
    // 토스트 닫기 외에 누를 수 있는 버튼이 없다
    expect(screen.getAllByRole('button').map((b) => b.getAttribute('aria-label'))).toEqual(['알림 닫기'])
  })
})

describe('AuthProvider 잠금 처리', () => {
  function Status() {
    return <p data-testid="status">{useAuth().status}</p>
  }
  const status = () => screen.getByTestId('status').textContent
  const emit = (event: string, s: unknown) => act(async () => {
    mock.authCallback?.(event, s)
    await new Promise((r) => setTimeout(r, 0))
  })

  it('잠기지 않은 계정은 ready', async () => {
    render(<AuthProvider><Status /></AuthProvider>)
    await emit('SIGNED_IN', session)
    await waitFor(() => expect(status()).toBe('ready'))
    expect(mock.rpc).toHaveBeenCalledWith('account_locked')
  })

  it('이미 로그인된 세션이라도 잠긴 계정이면 로그아웃하고 locked', async () => {
    mock.rpc.mockResolvedValue({ data: true, error: null })
    render(<AuthProvider><Status /></AuthProvider>)
    await emit('INITIAL_SESSION', session)
    await waitFor(() => expect(status()).toBe('locked'))
    expect(mock.signOut).toHaveBeenCalled()
  })

  it('잠금 이벤트 후에는 로그아웃 이벤트가 와도 locked 유지', async () => {
    render(<AuthProvider><Status /></AuthProvider>)
    await emit('INITIAL_SESSION', null)
    await waitFor(() => expect(status()).toBe('signedOut'))
    act(() => void window.dispatchEvent(new Event(ACCOUNT_LOCKED_EVENT)))
    await waitFor(() => expect(status()).toBe('locked'))
    await emit('SIGNED_OUT', null)
    await emit('SIGNED_IN', session)
    expect(status()).toBe('locked')
  })

  it('앱으로 돌아왔을 때 잠겼으면 locked', async () => {
    render(<AuthProvider><Status /></AuthProvider>)
    await emit('INITIAL_SESSION', session)
    await waitFor(() => expect(status()).toBe('ready'))
    mock.getSession.mockResolvedValue({ data: { session } } as never)
    mock.rpc.mockResolvedValue({ data: true, error: null })
    await act(async () => void document.dispatchEvent(new Event('visibilitychange')))
    await waitFor(() => expect(status()).toBe('locked'))
  })
})

describe('비밀번호 변경 화면', () => {
  function fill(current: string, next: string, confirm: string) {
    const inputs = document.querySelectorAll<HTMLInputElement>('input[type="password"]')
    fireEvent.change(inputs[0], { target: { value: current } })
    fireEvent.change(inputs[1], { target: { value: next } })
    fireEvent.change(inputs[2], { target: { value: confirm } })
    fireEvent.click(screen.getByRole('button', { name: '비밀번호 변경' }))
  }

  it('새 비밀번호 확인이 다르면 서버를 부르지 않는다', async () => {
    render(<AccountPage />)
    fill('old-pass', 'new-pass-1', 'new-pass-2')
    expect((await screen.findByRole('alert')).textContent).toBe('새 비밀번호가 서로 일치하지 않습니다.')
    expect(mock.rpc).not.toHaveBeenCalled()
  })

  it('현재 비밀번호가 틀리면 바꾸지 않는다', async () => {
    mock.rpc.mockResolvedValue({ data: false, error: null })
    render(<AccountPage />)
    fill('wrong-pass', 'new-pass-1', 'new-pass-1')
    expect((await screen.findByRole('alert')).textContent).toBe('현재 비밀번호가 올바르지 않습니다.')
    expect(mock.rpc).toHaveBeenCalledWith('verify_my_password', { p_password: 'wrong-pass' })
    expect(mock.updateUser).not.toHaveBeenCalled()
    // 변경 화면의 오입력은 로그인 실패 횟수에 포함하지 않는다
    expect(mock.rpc).not.toHaveBeenCalledWith('record_login_failure', expect.anything())
  })

  it('현재 비밀번호가 맞으면 새 비밀번호로 바꾸고 입력을 비운다', async () => {
    mock.rpc.mockResolvedValue({ data: true, error: null })
    mock.updateUser.mockResolvedValue({ data: {}, error: null })
    render(<AccountPage />)
    fill('old-pass', 'new-pass-1', 'new-pass-1')
    expect((await screen.findByRole('status')).textContent).toContain('비밀번호를 바꿨습니다')
    expect(mock.updateUser).toHaveBeenCalledWith({ password: 'new-pass-1', current_password: 'old-pass' })
    const inputs = document.querySelectorAll<HTMLInputElement>('input[type="password"]')
    expect([...inputs].map((i) => i.value)).toEqual(['', '', ''])
  })

  it('Supabase 오류는 한국어로 안내', async () => {
    mock.rpc.mockResolvedValue({ data: true, error: null })
    mock.updateUser.mockResolvedValue({ data: {}, error: { code: 'weak_password', message: 'weak' } })
    render(<AccountPage />)
    fill('old-pass', 'new-pass-1', 'new-pass-1')
    expect((await screen.findByRole('alert')).textContent).toContain('너무 약합니다')
  })
})
