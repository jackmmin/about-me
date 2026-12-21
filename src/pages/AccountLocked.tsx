import { useCallback, useState } from 'react'
import { AuthCard } from '../components/AuthCard.tsx'
import { Toast } from '../components/Toast.tsx'
import { LOCKED_MESSAGE, MAX_LOGIN_FAILURES } from '../lib/accountLock.ts'

// 계정이 잠기면 이 화면만 보인다. 입력·이동할 수 있는 것이 없다 (해제는 관리자만 가능).
export function AccountLocked() {
  const [toast, setToast] = useState<string | null>(LOCKED_MESSAGE)
  const closeToast = useCallback(() => setToast(null), [])

  return (
    <>
      <Toast message={toast} onClose={closeToast} />
      <AuthCard title="계정 잠김">
        <div className="rounded-lg border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-800 dark:border-red-900 dark:bg-red-950/60 dark:text-red-200">
          <p className="font-semibold">{LOCKED_MESSAGE}</p>
          <p className="mt-1">로그인 비밀번호를 {MAX_LOGIN_FAILURES}회 잘못 입력해 계정을 잠갔습니다. 관리자가 잠금을 풀기 전까지는 로그인할 수 없습니다.</p>
        </div>
      </AuthCard>
    </>
  )
}
