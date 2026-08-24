import type { SttProviderId } from '@shared/types'
import type { SttProvider } from './SttProvider'
import { MockSttAdapter } from './MockSttAdapter'

/**
 * main-side STT 팩토리 (Principles §1 어댑터+팩토리, D-016).
 * - 'mock': main 에서 구동하는 대본 어댑터(데모·폴백).
 * - 'whisper': main-side 구현이 **없다** — renderer 로컬 엔진(sttEngine, D-009)이 transcript.push 로
 *   밀어넣는 external 모드다. orchestrator 는 mock 일 때만 이 팩토리를 호출한다.
 * - 'clova': Future(클라우드, main-side). 구현 시 여기에 추가.
 */
export function createStt(provider: SttProviderId): SttProvider {
  if (provider !== 'mock') {
    // 도달하면 배선 버그 — 조용한 mock 폴백은 "실 STT 가 도는 척" 하는 오동작을 감추므로 명시적으로 실패한다.
    throw new Error(`[stt] main-side 미지원 provider: ${provider} (whisper 는 renderer 엔진, D-016)`)
  }
  return new MockSttAdapter()
}

export type { SttProvider } from './SttProvider'
