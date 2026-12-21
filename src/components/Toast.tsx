import { useEffect } from 'react'

// 화면 위쪽에 잠깐 떠 있다 사라지는 알림. duration을 0으로 주면 닫기 전까지 유지한다.
export function Toast({ message, onClose, duration = 5000 }: { message: string | null; onClose: () => void; duration?: number }) {
  useEffect(() => {
    if (!message || duration <= 0) return
    const id = setTimeout(onClose, duration)
    return () => clearTimeout(id)
  }, [message, duration, onClose])

  if (!message) return null
  return (
    <div className="pointer-events-none fixed inset-x-0 top-[calc(1rem+env(safe-area-inset-top))] z-50 flex justify-center px-4">
      <div
        role="alert"
        className="pointer-events-auto flex items-center gap-3 rounded-xl bg-red-600 px-4 py-3 text-sm font-semibold text-white shadow-lg"
      >
        <span>{message}</span>
        <button type="button" className="text-white/80 hover:text-white" aria-label="알림 닫기" onClick={onClose}>
          ✕
        </button>
      </div>
    </div>
  )
}
