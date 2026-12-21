export const MIN_PASSWORD_LENGTH = 8
// bcrypt는 72바이트까지만 비교하므로 그보다 긴 비밀번호는 막는다
export const MAX_PASSWORD_BYTES = 72

// 비밀번호 변경 입력 검사. 문제가 있으면 안내 문구, 없으면 null
export function validatePasswordChange(current: string, next: string, confirm: string): string | null {
  if (!current) return '현재 비밀번호를 입력하세요.'
  if (next.length < MIN_PASSWORD_LENGTH) return `새 비밀번호는 ${MIN_PASSWORD_LENGTH}자 이상이어야 합니다.`
  if (new TextEncoder().encode(next).length > MAX_PASSWORD_BYTES) return '새 비밀번호가 너무 깁니다.'
  if (next === current) return '현재 비밀번호와 다른 비밀번호를 입력하세요.'
  if (next !== confirm) return '새 비밀번호가 서로 일치하지 않습니다.'
  return null
}

// Supabase updateUser 오류를 사용자용 문구로
export function passwordUpdateErrorMessage(error: { code?: string; message?: string }) {
  switch (error.code) {
    case 'same_password':
      return '현재 비밀번호와 다른 비밀번호를 입력하세요.'
    case 'weak_password':
      return '비밀번호가 너무 약합니다. 더 길고 복잡하게 정해 주세요.'
    case 'reauthentication_needed':
    case 'reauthentication_not_valid':
      return '보안 확인이 필요합니다. 로그아웃 후 다시 로그인해서 시도하세요.'
    case 'insufficient_aal':
      return 'OTP 인증이 필요합니다. 다시 로그인하세요.'
    default:
      return `비밀번호를 바꾸지 못했습니다: ${error.message ?? '알 수 없는 오류'}`
  }
}
