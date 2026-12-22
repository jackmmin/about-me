import { useState } from 'react'
import { errorMessage } from '../../lib/errorMessage.ts'
import { SYMPTOM_NAME_MAX, symptomLabel, type SymptomList } from '../../lib/symptoms.ts'
import { fieldClass, secondaryClass } from '../styles.ts'

const chipClass = 'rounded-full border px-2.5 py-1 text-xs disabled:opacity-50'
const offClass = 'border-neutral-300 dark:border-neutral-700'
const onClass = 'border-neutral-900 bg-neutral-900 text-white dark:border-white dark:bg-white dark:text-neutral-900'

// 식후 증상 체크. '편집'을 누르면 항목을 추가·삭제한다 (모든 끼니에 공통으로 적용).
export function SymptomPicker({
  list,
  selected,
  onToggle,
}: {
  list: SymptomList
  selected: string[]
  onToggle: (key: string) => void
}) {
  const [editing, setEditing] = useState(false)
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // 목록에서 지운 증상도 이 끼니에 체크돼 있으면 보여준다 (확인·해제할 수 있게)
  const shown = [...list.items, ...selected.filter((key) => !list.items.includes(key))]

  async function run(action: () => Promise<void>) {
    if (busy) return
    setBusy(true)
    setError(null)
    try {
      await action()
    } catch (e) {
      setError(errorMessage(e))
    } finally {
      setBusy(false)
    }
  }

  const add = () =>
    run(async () => {
      await list.add(name)
      setName('')
    })

  function remove(key: string) {
    if (!confirm(`'${symptomLabel(key)}' 항목을 목록에서 삭제할까요?\n지난 기록은 그대로 남습니다.`)) return
    void run(() => list.remove(key))
  }

  return (
    <div>
      <div className="mb-1.5 flex items-center justify-between text-xs text-neutral-500">
        <p>식후 증상</p>
        {list.ready && (
          <button
            type="button"
            className="px-1 underline"
            aria-label={editing ? '증상 항목 편집 완료' : '증상 항목 편집'}
            onClick={() => {
              setEditing(!editing)
              setError(null)
            }}
          >
            {editing ? '완료' : '편집'}
          </button>
        )}
      </div>
      <div className="flex flex-wrap gap-1.5">
        {editing
          ? list.items.map((key) => (
              <button
                key={key}
                type="button"
                className={`${chipClass} ${offClass}`}
                aria-label={`${symptomLabel(key)} 항목 삭제`}
                disabled={busy}
                onClick={() => remove(key)}
              >
                {symptomLabel(key)} ✕
              </button>
            ))
          : shown.map((key) => {
              const on = selected.includes(key)
              return (
                <button
                  key={key}
                  type="button"
                  aria-pressed={on}
                  className={`${chipClass} ${on ? onClass : offClass}`}
                  onClick={() => onToggle(key)}
                >
                  {on && '✓ '}
                  {symptomLabel(key)}
                </button>
              )
            })}
      </div>
      {editing && (
        <div className="mt-2 flex gap-2">
          <input
            className={fieldClass}
            aria-label="추가할 증상 이름"
            placeholder="추가할 증상 (예: 두통)"
            autoComplete="off"
            maxLength={SYMPTOM_NAME_MAX}
            value={name}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key !== 'Enter' || e.nativeEvent.isComposing) return
              e.preventDefault()
              void add()
            }}
          />
          <button type="button" className={`${secondaryClass} shrink-0`} disabled={busy || !name.trim()} onClick={() => void add()}>
            추가
          </button>
        </div>
      )}
      {(error ?? list.error) && (
        <p role="alert" className="mt-1.5 text-xs text-red-600 dark:text-red-400">
          {error ?? `증상 목록을 불러오지 못했습니다: ${list.error}`}
        </p>
      )}
    </div>
  )
}
