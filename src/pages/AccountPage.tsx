import { useState, type FormEvent } from 'react'
import { useAuth } from '../auth/useAuth.ts'
import {
  disableReminder,
  enableReminder,
  loadReminderSettings,
  parseTime,
  PERMISSION_DENIED_MESSAGE,
  REMINDER_BODY,
  reminderSupported,
  setReminderTime,
} from '../lib/reminder.ts'
import { fieldClass, primaryClass } from '../components/styles.ts'
import { PageHeader } from '../components/ui.tsx'
import { errorMessage } from '../lib/errorMessage.ts'
import { MIN_PASSWORD_LENGTH, passwordUpdateErrorMessage, validatePasswordChange } from '../lib/password.ts'
import { supabase } from '../lib/supabase.ts'

export function AccountPage() {
  const { session } = useAuth()

  return (
    <section>
      <PageHeader title="계정" description={session?.user.email} />
      <div className="rounded-xl border border-neutral-200 p-4 dark:border-neutral-800">
        <h2 className="text-lg font-bold">비밀번호 변경</h2>
        <p className="mt-1 mb-4 text-sm text-neutral-500">
          현재 비밀번호를 확인한 뒤 새 비밀번호로 바꿉니다. 새 비밀번호는 {MIN_PASSWORD_LENGTH}자 이상.
        </p>
        <PasswordChangeForm email={session?.user.email ?? ''} />
      </div>
      <div className="mt-6 rounded-xl border border-neutral-200 p-4 dark:border-neutral-800">
        <h2 className="text-lg font-bold">기록 알림</h2>
        <p className="mt-1 mb-4 text-sm text-neutral-500">매일 정한 시각에 “{REMINDER_BODY}” 알림을 보냅니다. 이 기기에만 적용돼요.</p>
        <ReminderSettingsForm />
      </div>
    </section>
  )
}

function ReminderSettingsForm() {
  const [settings, setSettings] = useState(loadReminderSettings)
  const [pending, setPending] = useState(false)
  const [message, setMessage] = useState<string | null>(null)

  if (!reminderSupported()) {
    return <p className="text-sm text-neutral-500">Android 앱(최신 버전)에서 설정할 수 있어요.</p>
  }

  async function run(action: () => Promise<string | null>) {
    setPending(true)
    setMessage(null)
    try {
      setMessage(await action())
    } catch (e) {
      setMessage(`알림 설정에 실패했습니다: ${errorMessage(e)}`)
    } finally {
      setSettings(loadReminderSettings())
      setPending(false)
    }
  }

  const toggle = () =>
    run(async () => {
      if (settings.enabled) {
        await disableReminder()
        return '알림을 껐습니다.'
      }
      const result = await enableReminder(settings.time)
      return result === 'enabled' ? `매일 ${settings.time}에 알려드릴게요.` : PERMISSION_DENIED_MESSAGE
    })

  const changeTime = (time: string) => {
    if (!parseTime(time)) return
    if (!settings.enabled) {
      setReminderTime(time)
      setSettings(loadReminderSettings())
      return
    }
    void run(async () => {
      const result = await enableReminder(time)
      return result === 'enabled' ? `매일 ${time}에 알려드릴게요.` : PERMISSION_DENIED_MESSAGE
    })
  }

  return (
    <div className="flex max-w-sm flex-col gap-3">
      <label className="flex items-center justify-between gap-3 text-sm">
        <span>알림 받기</span>
        <button
          type="button"
          role="switch"
          aria-checked={settings.enabled}
          aria-label="알림 받기"
          disabled={pending}
          onClick={() => void toggle()}
          className={`relative h-6 w-11 rounded-full transition-colors disabled:opacity-50 ${settings.enabled ? 'bg-neutral-900 dark:bg-white' : 'bg-neutral-300 dark:bg-neutral-700'}`}
        >
          <span
            className={`absolute top-0.5 left-0.5 size-5 rounded-full bg-white shadow transition-transform dark:bg-neutral-900 ${settings.enabled ? 'translate-x-5' : ''}`}
          />
        </button>
      </label>
      <label className="flex items-center justify-between gap-3 text-sm">
        <span>알림 시각</span>
        <input
          type="time"
          aria-label="알림 시각"
          className={`${fieldClass} w-36`}
          value={settings.time}
          disabled={pending}
          onChange={(e) => changeTime(e.target.value)}
        />
      </label>
      {message && (
        <p role="status" className="text-sm text-neutral-600 dark:text-neutral-400">
          {message}
        </p>
      )}
    </div>
  )
}

function PasswordChangeForm({ email }: { email: string }) {
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [confirm, setConfirm] = useState('')
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState(false)

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    setDone(false)
    const invalid = validatePasswordChange(current, next, confirm)
    if (invalid) return setError(invalid)

    setPending(true)
    setError(null)
    try {
      const { data: ok, error: verifyError } = await supabase.rpc('verify_my_password', { p_password: current })
      if (verifyError) return setError(`현재 비밀번호를 확인하지 못했습니다: ${verifyError.message}`)
      if (ok !== true) return setError('현재 비밀번호가 올바르지 않습니다.')

      const { error: updateError } = await supabase.auth.updateUser({ password: next, current_password: current })
      if (updateError) return setError(passwordUpdateErrorMessage(updateError))

      setCurrent('')
      setNext('')
      setConfirm('')
      setDone(true)
    } finally {
      setPending(false)
    }
  }

  return (
    <form className="flex max-w-sm flex-col gap-3" onSubmit={handleSubmit}>
      {/* 비밀번호 관리자가 어느 계정의 비밀번호인지 알 수 있게 숨은 이메일 칸을 둔다 */}
      <input type="email" autoComplete="username" value={email} readOnly hidden />
      <PasswordField label="현재 비밀번호" autoComplete="current-password" value={current} onChange={setCurrent} />
      <PasswordField label="새 비밀번호" autoComplete="new-password" value={next} onChange={setNext} />
      <PasswordField label="새 비밀번호 확인" autoComplete="new-password" value={confirm} onChange={setConfirm} />
      {error && (
        <p role="alert" className="text-sm text-red-600 dark:text-red-400">
          {error}
        </p>
      )}
      {done && (
        <p role="status" className="text-sm text-green-700 dark:text-green-400">
          비밀번호를 바꿨습니다. 다음 로그인부터 새 비밀번호를 쓰세요.
        </p>
      )}
      <button className={`${primaryClass} self-start`} disabled={pending}>
        {pending ? '변경 중…' : '비밀번호 변경'}
      </button>
    </form>
  )
}

function PasswordField({
  label,
  autoComplete,
  value,
  onChange,
}: {
  label: string
  autoComplete: string
  value: string
  onChange: (value: string) => void
}) {
  return (
    <label className="flex flex-col gap-1 text-sm">
      <span className="text-neutral-600 dark:text-neutral-400">{label}</span>
      <input
        className={fieldClass}
        type="password"
        autoComplete={autoComplete}
        required
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
    </label>
  )
}
