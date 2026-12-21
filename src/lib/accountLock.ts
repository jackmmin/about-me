import { supabase } from './supabase.ts'

// 로그인 비밀번호를 이만큼 틀리면 계정이 잠긴다 (서버 기준: supabase/migrations/014_login_lock.sql)
export const MAX_LOGIN_FAILURES = 5
export const LOCKED_MESSAGE = '계정이 잠겼습니다. 관리자에게 문의하세요.'

interface AuthErrorLike {
  code?: string
  message?: string
}

// 잠긴 계정(banned)으로 로그인하면 Auth 서버가 user_banned 오류를 돌려준다
export function isBannedError(error: AuthErrorLike | null | undefined) {
  if (!error) return false
  return error.code === 'user_banned' || /banned/i.test(error.message ?? '')
}

export function isInvalidCredentialsError(error: AuthErrorLike | null | undefined) {
  if (!error) return false
  return error.code === 'invalid_credentials' || error.message === 'Invalid login credentials'
}

// 비밀번호 실패 1회 기록. 이번 실패로(또는 이미) 잠겼으면 true
export async function recordLoginFailure(email: string) {
  const { data, error } = await supabase.rpc('record_login_failure', { p_email: email })
  if (error) throw error
  return data === true
}

// 로그인 성공 시 실패 횟수 초기화 (실패해도 로그인은 계속 진행)
export async function resetLoginFailures() {
  const { error } = await supabase.rpc('reset_login_failures')
  if (error) console.warn('로그인 실패 횟수 초기화 실패', error.message)
}

export async function fetchAccountLocked() {
  const { data, error } = await supabase.rpc('account_locked')
  if (error) throw error
  return data === true
}

// 계정이 잠긴 것을 앱 전체(AuthProvider)에 알린다
export const ACCOUNT_LOCKED_EVENT = 'account-locked'

export function notifyAccountLocked() {
  window.dispatchEvent(new Event(ACCOUNT_LOCKED_EVENT))
}
