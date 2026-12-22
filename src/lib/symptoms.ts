import { useState } from 'react'
import { supabase } from './supabase.ts'
import { useLoad } from './useLoad.ts'

// 식후 증상 목록. 기본 증상은 영문 키로, 직접 추가한 증상은 이름 그대로 끼니 기록에 저장한다.
// 그래서 목록에서 지운 증상도 지난 기록에서는 이름이 그대로 보인다.
export const DEFAULT_SYMPTOMS: { key: string; label: string }[] = [
  { key: 'diarrhea', label: '설사' },
  { key: 'bloating', label: '복부팽만' },
  { key: 'pain', label: '복통' },
  { key: 'gas', label: '가스' },
  { key: 'constipation', label: '변비' },
  { key: 'nausea', label: '구역감' },
  { key: 'indigestion', label: '소화불량' },
  { key: 'vomiting', label: '구토' },
  { key: 'dizziness', label: '어지러움' },
  { key: 'cold_sweat', label: '식은땀' },
  { key: 'trouble', label: '트러블' },
]
const DEFAULT_KEYS = DEFAULT_SYMPTOMS.map((s) => s.key)
const LABELS = new Map(DEFAULT_SYMPTOMS.map((s) => [s.key, s.label]))

// DB 제약(015_custom_symptoms.sql): 50개, 전체 1000자
export const SYMPTOM_NAME_MAX = 20
export const SYMPTOM_COUNT_MAX = 50

export function symptomLabel(key: string) {
  return LABELS.get(key) ?? key
}

// 입력한 이름을 목록에 더한다. 기본 증상 이름이면 원래 키로 되살려 지난 기록과 이어지게 한다.
export function withSymptom(items: string[], rawName: string) {
  const name = rawName.normalize('NFC').trim().replace(/\s+/g, ' ')
  if (!name) throw new Error('증상 이름을 입력하세요.')
  if (name.length > SYMPTOM_NAME_MAX) throw new Error(`증상 이름은 ${SYMPTOM_NAME_MAX}자까지 쓸 수 있습니다.`)
  const same = (key: string) => symptomLabel(key).toLowerCase() === name.toLowerCase()
  if (items.some(same)) throw new Error(`'${name}'은(는) 이미 있는 항목입니다.`)
  if (items.length >= SYMPTOM_COUNT_MAX) throw new Error(`증상은 ${SYMPTOM_COUNT_MAX}개까지 둘 수 있습니다.`)
  return [...items, DEFAULT_KEYS.find(same) ?? name]
}

// 직접 바꾼 적이 없으면 null
export async function getSymptomSettings() {
  const { data, error } = await supabase.from('symptom_settings').select('items').maybeSingle()
  if (error) throw new Error(error.message) // Supabase 오류는 Error가 아니라서 화면에 메시지가 안 나온다
  return data ? (data.items as string[]) : null
}

// 다른 기기에서 바꾼 내용을 덮어쓰지 않도록 저장 직전에 최신 목록을 읽어 고친다.
async function updateSymptoms(edit: (items: string[]) => string[]) {
  const items = edit((await getSymptomSettings()) ?? DEFAULT_KEYS)
  const { error } = await supabase.from('symptom_settings').upsert({ items }, { onConflict: 'user_id' })
  if (error) throw new Error(error.message)
  return items
}

export interface SymptomList {
  items: string[]
  ready: boolean // 저장된 목록을 불러왔는지. 그 전에는 기본 목록을 보여주고 편집은 막는다.
  error: string | null
  add: (name: string) => Promise<void>
  remove: (key: string) => Promise<void>
}

export function useSymptomList(): SymptomList {
  const { data, error } = useLoad(async () => (await getSymptomSettings()) ?? DEFAULT_KEYS, [])
  const [edited, setEdited] = useState<string[] | null>(null)
  const items = edited ?? data
  return {
    items: items ?? DEFAULT_KEYS,
    ready: items !== null,
    error,
    add: async (name) => setEdited(await updateSymptoms((prev) => withSymptom(prev, name))),
    remove: async (key) => setEdited(await updateSymptoms((prev) => prev.filter((k) => k !== key))),
  }
}
