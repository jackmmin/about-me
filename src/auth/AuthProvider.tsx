import type { Session } from '@supabase/supabase-js'
import { useEffect, useState, type ReactNode } from 'react'
import { ACCOUNT_LOCKED_EVENT, fetchAccountLocked } from '../lib/accountLock.ts'
import { supabase } from '../lib/supabase.ts'
import { AuthContext, signOut, type AuthState, type AuthStatus } from './useAuth.ts'

async function resolveStatus(session: Session | null): Promise<AuthStatus> {
  if (!session) return 'signedOut'
  const { data, error } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel()
  if (error || !data) return 'signedOut'
  if (data.currentLevel === 'aal2') return 'ready'
  return data.nextLevel === 'aal2' ? 'needsVerify' : 'needsEnroll'
}

// 확인에 실패(네트워크 등)하면 잠기지 않은 것으로 본다. 데이터는 어차피 서버 RLS가 막는다.
const checkLocked = () => fetchAccountLocked().catch(() => false)

export function AuthProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AuthState>({ status: 'loading', session: null })

  useEffect(() => {
    let active = true
    let locked = false

    // 잠기면 로그아웃하고, 새로고침 전까지 다른 상태로 바뀌지 않게 한다
    const lock = () => {
      if (locked) return
      locked = true
      if (active) setState({ status: 'locked', session: null })
      void signOut()
    }

    const update = async (session: Session | null) => {
      if (locked) return
      const status = await resolveStatus(session)
      // 다른 기기에서 잠긴 계정이 이미 로그인돼 있던 경우
      if (session && status !== 'signedOut' && (await checkLocked())) return lock()
      if (active && !locked) setState({ status, session })
    }

    // onAuthStateChange 콜백 안에서 다른 supabase 호출을 바로 await하면 교착될 수 있어 다음 틱으로 미룬다.
    const { data } = supabase.auth.onAuthStateChange((_event, session) => {
      setTimeout(() => void update(session), 0)
    })

    // 앱으로 다시 돌아올 때마다 잠겼는지 확인
    const onVisible = async () => {
      if (document.visibilityState !== 'visible' || locked) return
      const { data } = await supabase.auth.getSession()
      if (data.session && (await checkLocked())) lock()
    }

    window.addEventListener(ACCOUNT_LOCKED_EVENT, lock)
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      active = false
      data.subscription.unsubscribe()
      window.removeEventListener(ACCOUNT_LOCKED_EVENT, lock)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [])

  return <AuthContext.Provider value={state}>{children}</AuthContext.Provider>
}
