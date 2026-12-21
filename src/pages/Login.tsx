import { useState, type FormEvent } from 'react'
import { AuthCard, ErrorText, inputClass, primaryButtonClass } from '../components/AuthCard.tsx'
import { isBannedError, isInvalidCredentialsError, notifyAccountLocked, recordLoginFailure, resetLoginFailures } from '../lib/accountLock.ts'
import { supabase } from '../lib/supabase.ts'

export function Login() {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    setPending(true)
    setError(null)
    const { error } = await supabase.auth.signInWithPassword({ email, password })
    // 성공하면 실패 횟수를 초기화하고, AuthProvider가 상태를 바꿔 OTP 화면으로 넘어간다.
    if (!error) return void resetLoginFailures()

    // 이미 잠긴 계정 → 잠금 화면
    if (isBannedError(error)) return notifyAccountLocked()

    if (isInvalidCredentialsError(error)) {
      // 실패 기록에 실패해도(네트워크 등) 로그인 오류 안내는 그대로 보여준다
      const locked = await recordLoginFailure(email).catch(() => false)
      if (locked) return notifyAccountLocked()
      setError('이메일 또는 비밀번호가 올바르지 않습니다.')
    } else {
      setError(error.message)
    }
    setPending(false)
  }

  return (
    <AuthCard title="로그인">
      <form className="flex flex-col gap-3" onSubmit={handleSubmit}>
        <input
          className={inputClass}
          type="email"
          autoComplete="username"
          placeholder="이메일"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
        />
        <input
          className={inputClass}
          type="password"
          autoComplete="current-password"
          placeholder="비밀번호"
          required
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
        <ErrorText message={error} />
        <button className={primaryButtonClass} disabled={pending}>
          {pending ? '확인 중…' : '로그인'}
        </button>
      </form>
    </AuthCard>
  )
}
