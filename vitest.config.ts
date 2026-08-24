import { resolve } from 'path'
import { defineConfig } from 'vitest/config'

// 단위 테스트 대상 = electron 미의존 순수 모듈만 (normalize·validate·format·wavWriter).
// better-sqlite3 는 Electron ABI 로 rebuild 되어 있어 Node(vitest)에서 로드 불가 → DB 테스트는 제외(부팅 스모크로 커버).
export default defineConfig({
  resolve: { alias: { '@shared': resolve(__dirname, 'src/shared') } },
  test: {
    include: ['src/**/*.test.ts'],
    environment: 'node'
  }
})
