import type { AnalysisState, DocKind, TranscriptSegment } from '@shared/types'

/**
 * LLM provider 계약 (wiki/Decisions.md D-003). 어댑터로 교체(Principles §1).
 * - MockLlmAdapter (P1): 휴리스틱 분석 + 템플릿 문서
 * - ClaudeAdapter (P3~P4): Haiku=실시간 분석, Sonnet/Opus=문서 생성
 */
export interface LlmProvider {
  /** 실시간 증분 분석 (D-006). delta = 이번 주기에 새로 확정된 자막(줄바꿈 구분). 이전 state 에 병합해 반환. */
  analyzeIncremental(delta: string, state: AnalysisState): Promise<AnalysisState>
  /**
   * 종료/on-demand 문서 생성. Markdown 반환.
   * onDelta: 스트리밍 부분 텍스트(누적본) 콜백 — UI 실시간 미리보기용(Audit D-6). 미지원 provider 는 무시.
   */
  generateDocument(
    kind: DocKind,
    segments: TranscriptSegment[],
    analysis: AnalysisState,
    onDelta?: (textSoFar: string) => void
  ): Promise<string>
  /** STT 오인식 후보정 (D-010, 옵션). 미구현이면 orchestrator 가 원문 유지. */
  correctSegment?(raw: string, keywords: string[]): Promise<string>
}
