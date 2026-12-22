// 잡은 오류를 화면에 보여줄 문구로 바꾼다.
// Supabase DB 오류는 Error가 아니라 message를 가진 일반 객체라서 instanceof로는 걸러지지 않는다.
export function errorMessage(e: unknown): string {
  if (typeof e === 'string' && e) return e
  const message = (e as { message?: unknown } | null | undefined)?.message
  return typeof message === 'string' && message ? message : '알 수 없는 오류가 발생했습니다.'
}
