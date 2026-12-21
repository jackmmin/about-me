import { Capacitor } from '@capacitor/core'
import { LocalNotifications } from '@capacitor/local-notifications'

// 매일 정해진 시각에 "일상을 기록해보세요" 알림 (Android 앱 전용, 기기에 예약 · 서버 없음)
// 설정은 기기별로 localStorage에 저장한다.

export const REMINDER_ID = 1001
export const REMINDER_TITLE = '생활기록'
export const REMINDER_BODY = '일상을 기록해보세요'
export const DEFAULT_REMINDER_TIME = '12:00'
export const PERMISSION_DENIED_MESSAGE = '알림 권한이 꺼져 있습니다. 휴대폰 설정 > 애플리케이션 > 생활기록 > 알림에서 허용해 주세요.'

const KEY = {
  enabled: 'reminder.enabled',
  time: 'reminder.time',
  promptDismissed: 'reminder.promptDismissed', // 로그인 후 권유를 "앞으로 보지 않기"
}

// 이번 실행 동안만 권유 숨기기 ("나중에")
let promptSnoozed = false

export interface ReminderSettings {
  enabled: boolean
  time: string // 'HH:MM'
}

// 새 APK(플러그인 포함)를 설치한 Android 앱에서만 true. 웹·예전 APK에서는 알림 기능을 숨긴다.
export function reminderSupported() {
  return Capacitor.isNativePlatform() && Capacitor.isPluginAvailable('LocalNotifications')
}

export function parseTime(value: string | null | undefined): { hour: number; minute: number } | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(value ?? '')
  if (!m) return null
  const hour = Number(m[1])
  const minute = Number(m[2])
  if (hour > 23 || minute > 59) return null
  return { hour, minute }
}

export function loadReminderSettings(): ReminderSettings {
  const time = localStorage.getItem(KEY.time)
  return {
    enabled: localStorage.getItem(KEY.enabled) === 'true',
    time: parseTime(time) ? (time as string) : DEFAULT_REMINDER_TIME,
  }
}

function saveReminderSettings(settings: ReminderSettings) {
  localStorage.setItem(KEY.enabled, String(settings.enabled))
  localStorage.setItem(KEY.time, settings.time)
}

export function shouldShowReminderPrompt() {
  if (!reminderSupported() || promptSnoozed) return false
  if (localStorage.getItem(KEY.promptDismissed) === 'true') return false
  return !loadReminderSettings().enabled
}

export function snoozeReminderPrompt() {
  promptSnoozed = true
}

export function dismissReminderPromptForever() {
  localStorage.setItem(KEY.promptDismissed, 'true')
}

// 테스트용: 모듈 상태 초기화
export function resetReminderStateForTest() {
  promptSnoozed = false
}

export type EnableResult = 'enabled' | 'denied'

async function ensurePermission() {
  let { display } = await LocalNotifications.checkPermissions()
  if (display !== 'granted') ({ display } = await LocalNotifications.requestPermissions())
  return display === 'granted'
}

async function schedule(time: string) {
  const parsed = parseTime(time)
  if (!parsed) throw new Error(`잘못된 시각: ${time}`)
  await LocalNotifications.cancel({ notifications: [{ id: REMINDER_ID }] })
  await LocalNotifications.schedule({
    notifications: [
      {
        id: REMINDER_ID,
        title: REMINDER_TITLE,
        body: REMINDER_BODY,
        smallIcon: 'ic_stat_notify',
        // on: 매일 이 시각에 반복. allowWhileIdle: 절전 모드에서도 울리도록
        schedule: { on: { hour: parsed.hour, minute: parsed.minute }, allowWhileIdle: true },
      },
    ],
  })
}

// 알림 켜기(또는 시각 변경). 권한이 거부되면 켜지 않고 'denied'
export async function enableReminder(time: string = loadReminderSettings().time): Promise<EnableResult> {
  if (!(await ensurePermission())) return 'denied'
  await schedule(time)
  saveReminderSettings({ enabled: true, time })
  return 'enabled'
}

export async function disableReminder() {
  const { time } = loadReminderSettings()
  saveReminderSettings({ enabled: false, time })
  if (reminderSupported()) await LocalNotifications.cancel({ notifications: [{ id: REMINDER_ID }] })
}

// 꺼진 상태에서 시각만 바꿀 때
export function setReminderTime(time: string) {
  if (!parseTime(time)) return
  saveReminderSettings({ ...loadReminderSettings(), time })
}

// 앱 시작 시: 켜져 있으면 예약을 다시 맞춘다(예약이 빠졌거나 권한이 사라진 경우 대비).
// 권한이 사라졌으면 꺼진 것으로 표시해 다시 권유할 수 있게 한다.
export async function syncReminder() {
  if (!reminderSupported()) return
  const settings = loadReminderSettings()
  if (!settings.enabled) return
  const { display } = await LocalNotifications.checkPermissions()
  if (display !== 'granted') {
    saveReminderSettings({ ...settings, enabled: false })
    return
  }
  await schedule(settings.time)
}
