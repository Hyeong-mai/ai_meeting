import type { SttProviderId, LlmProviderId } from '@shared/types'

/**
 * 런타임 설정 기본값. 바뀔 수 있는 임계값은 코드가 아니라 설정으로 뺀다(Principles §4).
 * P1은 mock 이라 주기를 짧게 둬 데모에서 갱신이 빨리 보이게 한다.
 * 실사용 기본(D-006): 분석 30초 주기.
 */
export const CONFIG = {
  defaultSttProvider: 'mock' as SttProviderId,
  defaultLlmProvider: 'mock' as LlmProviderId,
  /** 실시간 분석 주기 (D-006). mock=6s, 실사용 기본=30s */
  analysisIntervalMs: 6000,
  /** mock STT 가 한 줄을 확정하는 간격 */
  mockSttLineMs: 3500,
  lang: 'ko'
}
