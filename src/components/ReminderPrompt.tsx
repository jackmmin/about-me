import { useEffect, useState } from 'react'
import { Link } from 'react-router'
import {
  dismissReminderPromptForever,
  enableReminder,
  loadReminderSettings,
  PERMISSION_DENIED_MESSAGE,
  REMINDER_BODY,
  shouldShowReminderPrompt,
  snoozeReminderPrompt,
  syncReminder,
} from '../lib/reminder.ts'
import { errorMessage } from '../lib/errorMessage.ts'
import { primaryClass, secondaryClass } from './styles.ts'

// 로그인 후(Layout 안) 알림을 받지 않는 Android 앱 사용자에게 한 번 권유한다.
export function ReminderPrompt() {
  const [visible, setVisible] = useState(shouldShowReminderPrompt)
  const [pending, setPending] = useState(false)
  const [message, setMessage] = useState<string | null>(null)

  // 켜져 있던 알림 예약을 다시 맞춘다 (권한이 꺼졌으면 다시 권유 대상이 된다)
  useEffect(() => {
    syncReminder()
      .catch((e) => console.warn('알림 예약 확인 실패', e))
      .finally(() => setVisible(shouldShowReminderPrompt()))
  }, [])

  if (!visible && !message) return null

  async function accept() {
    setPending(true)
    try {
      const result = await enableReminder()
      setMessage(result === 'enabled' ? `매일 ${loadReminderSettings().time}에 알려드릴게요.` : PERMISSION_DENIED_MESSAGE)
    } catch (e) {
      setMessage(`알림을 켜지 못했습니다: ${errorMessage(e)}`)
    } finally {
      snoozeReminderPrompt()
      setPending(false)
      setVisible(false)
    }
  }

  function later() {
    snoozeReminderPrompt()
    setVisible(false)
  }

  function never() {
    dismissReminderPromptForever()
    setVisible(false)
  }

  return (
    <div className="fixed inset-x-0 bottom-[calc(4.5rem+env(safe-area-inset-bottom))] z-40 flex justify-center px-4 md:bottom-6">
      <div role="dialog" aria-label="알림 받기" className="w-full max-w-sm rounded-xl border border-neutral-200 bg-white p-4 shadow-lg dark:border-neutral-800 dark:bg-neutral-900">
        {visible ? (
          <>
            <p className="font-semibold">🔔 매일 점심에 알림을 받을까요?</p>
            <p className="mt-1 text-sm text-neutral-500">
              “{REMINDER_BODY}” 알림을 매일 {loadReminderSettings().time}에 보내 드려요. 시각은 <Link to="/account" className="underline" onClick={later}>계정</Link> 화면에서 바꿀 수 있어요.
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              <button className={primaryClass} disabled={pending} onClick={() => void accept()}>
                알림 받기
              </button>
              <button className={secondaryClass} disabled={pending} onClick={later}>
                나중에
              </button>
              <button className="px-2 text-sm text-neutral-500 underline-offset-4 hover:underline" disabled={pending} onClick={never}>
                앞으로 보지 않기
              </button>
            </div>
          </>
        ) : (
          <div className="flex items-start gap-3">
            <p role="status" className="flex-1 text-sm">
              {message}
            </p>
            <button className="text-neutral-500" aria-label="닫기" onClick={() => setMessage(null)}>
              ✕
            </button>
          </div>
        )}
      </div>
    </div>
  )
}
