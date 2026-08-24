import type { Meeting } from '@shared/types'

/** 확정 세그먼트 (start/end 는 회의 시작 기준 ms) */
export interface SttFinal {
  seq: number
  startMs: number
  endMs: number
  speaker: string | null
  text: string
}

export interface SttPartial {
  text: string
  at: number
}

/**
 * STT provider 계약 (wiki/Decisions.md D-002). 구현체를 어댑터로 갈아끼운다(Principles §1).
 * - MockSttAdapter (P1): 스크립트를 타이머로 흘려보냄
 * - WhisperCppAdapter (P2, 기본): VAD 세그먼트 + 롤링 부분전사
 * - ClovaSpeechAdapter (Future): 고정밀 한국어 + 화자구분
 */
export interface SttProvider {
  start(session: Meeting): Promise<void>
  /** 16kHz mono PCM 청크. mock 은 무시한다. */
  pushAudio(pcm: Int16Array): void
  onPartial(cb: (p: SttPartial) => void): void
  onFinal(cb: (f: SttFinal) => void): void
  stop(): Promise<void>
}
