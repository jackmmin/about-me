import { describe, expect, it } from 'vitest'
import { isBannedError, isInvalidCredentialsError } from './accountLock.ts'
import { passwordUpdateErrorMessage, validatePasswordChange } from './password.ts'

describe('validatePasswordChange', () => {
  it('정상 입력은 null', () => {
    expect(validatePasswordChange('old-pass', 'new-pass-1', 'new-pass-1')).toBeNull()
  })
  it('현재 비밀번호가 비면 안내', () => {
    expect(validatePasswordChange('', 'new-pass-1', 'new-pass-1')).toBe('현재 비밀번호를 입력하세요.')
  })
  it('8자 미만은 거절', () => {
    expect(validatePasswordChange('old-pass', 'short', 'short')).toContain('8자 이상')
  })
  it('72바이트 초과는 거절 (한글 3바이트 × 25자)', () => {
    const long = '가'.repeat(25)
    expect(validatePasswordChange('old-pass', long, long)).toBe('새 비밀번호가 너무 깁니다.')
  })
  it('현재와 같으면 거절', () => {
    expect(validatePasswordChange('same-pass', 'same-pass', 'same-pass')).toContain('다른 비밀번호')
  })
  it('확인이 다르면 거절', () => {
    expect(validatePasswordChange('old-pass', 'new-pass-1', 'new-pass-2')).toBe('새 비밀번호가 서로 일치하지 않습니다.')
  })
})

describe('passwordUpdateErrorMessage', () => {
  it('알려진 코드는 한국어 안내', () => {
    expect(passwordUpdateErrorMessage({ code: 'same_password' })).toContain('다른 비밀번호')
    expect(passwordUpdateErrorMessage({ code: 'weak_password' })).toContain('약합니다')
  })
  it('모르는 오류는 원문 포함', () => {
    expect(passwordUpdateErrorMessage({ message: 'boom' })).toContain('boom')
  })
})

describe('로그인 오류 구분', () => {
  it('banned 오류', () => {
    expect(isBannedError({ code: 'user_banned' })).toBe(true)
    expect(isBannedError({ message: 'User is banned' })).toBe(true)
    expect(isBannedError({ code: 'invalid_credentials' })).toBe(false)
    expect(isBannedError(null)).toBe(false)
  })
  it('비밀번호 오류', () => {
    expect(isInvalidCredentialsError({ code: 'invalid_credentials' })).toBe(true)
    expect(isInvalidCredentialsError({ message: 'Invalid login credentials' })).toBe(true)
    expect(isInvalidCredentialsError({ code: 'user_banned' })).toBe(false)
  })
})
