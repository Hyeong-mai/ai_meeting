import type { LlmProviderId } from '@shared/types'
import type { LlmProvider } from './LlmProvider'
import { MockLlmAdapter } from './MockLlmAdapter'
import { ClaudeAdapter, type ClaudeModels } from './ClaudeAdapter'

export interface LlmOptions {
  models?: ClaudeModels
}

export const DEFAULT_CLAUDE_MODELS: ClaudeModels = {
  analysisModel: 'claude-haiku-4-5', // 실시간 고빈도 → 저지연·저비용 (D-003)
  genModel: 'claude-opus-5' // 문서 생성 → 품질 (claude-api 스킬 기본)
}

/** LLM 팩토리 (Principles §1). P1=mock, P3=claude. */
export function createLlm(provider: LlmProviderId, opts: LlmOptions = {}): LlmProvider {
  switch (provider) {
    case 'claude':
      return new ClaudeAdapter(opts.models ?? DEFAULT_CLAUDE_MODELS)
    case 'mock':
    default:
      return new MockLlmAdapter()
  }
}

export type { LlmProvider } from './LlmProvider'
