import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'

// 테스트 전용 설정 (PWA 플러그인 없이). DB 테스트는 node, 화면 테스트는 파일 첫 줄 주석으로 jsdom을 쓴다.
export default defineConfig({
  plugins: [react()],
  test: {
    include: ['src/**/*.test.{ts,tsx}', 'supabase/tests/**/*.test.ts'],
    environment: 'node',
    testTimeout: 30000,
  },
})
