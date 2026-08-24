import Anthropic from '@anthropic-ai/sdk'
import type { AnalysisState, DocKind, TranscriptSegment } from '@shared/types'
import { WORK_DOMAINS } from '@shared/types'
import type { LlmProvider } from './LlmProvider'
import { normalizeAnalysis } from './normalize'
import { ANALYSIS_SYSTEM, CORRECTION_SYSTEM, docSystemPrompt, docUserPrompt } from './prompts'
import { getSecret } from '../secrets/secrets'

// 실 Claude 연동 (wiki/Decisions.md D-003·D-010). API 키는 keychain(safeStorage)에서 읽는다(D-005).
// 실시간 분석=Haiku(고빈도·저지연), 생성=Opus/Sonnet(품질). 모델은 설정으로 교체.

export interface ClaudeModels {
  analysisModel: string // 기본 claude-haiku-4-5
  genModel: string // 기본 claude-opus-5
}

export class LlmError extends Error {
  code: string
  constructor(code: string, message: string) {
    super(message)
    this.code = code
    this.name = 'LlmError'
  }
}

// 실시간 분석 구조화 출력 — strict tool use(문서화된 방식, 모델·SDK 버전 무관, zod 불필요).
const ANALYSIS_TOOL: Anthropic.Tool = {
  name: 'record_analysis',
  description: '회의 자막에서 추출한 실시간 분석 결과를 기록한다. 이전 상태에 새 자막을 병합한 최신 전체 상태를 넣는다.',
  strict: true,
  input_schema: {
    type: 'object',
    additionalProperties: false,
    properties: {
      keywords: { type: 'array', items: { type: 'string' }, description: '중복 없는 핵심 키워드(한국어), 최대 15개' },
      topics: { type: 'array', items: { type: 'string' }, description: '상위 주제' },
      actionItems: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          properties: {
            text: { type: 'string' },
            owner: { type: ['string', 'null'] },
            due: { type: ['string', 'null'] }
          },
          required: ['text', 'owner', 'due']
        }
      },
      directives: {
        type: 'array',
        description: '지시형 발화(명령·요청·업무 지시)만. 질문·정보공유·결정은 제외하고 각각 questions/decisions 로.',
        items: {
          type: 'object',
          additionalProperties: false,
          properties: {
            text: { type: 'string', description: '지시 내용(간결히 정리, 원 발화 의미 보존)' },
            domain: { type: 'string', enum: [...WORK_DOMAINS], description: '이 지시가 속하는 업무 분야' },
            owner: { type: ['string', 'null'], description: '지시받은 사람(언급 시)' },
            due: { type: ['string', 'null'], description: '기한(언급 시)' }
          },
          required: ['text', 'domain', 'owner', 'due']
        }
      },
      decisions: { type: 'array', items: { type: 'string' } },
      questions: { type: 'array', items: { type: 'string' }, description: '질문형 발화 중 아직 답이 안 나온 것' },
      runningSummary: { type: 'string', description: '2~3문장 한국어 요약' }
    },
    required: ['keywords', 'topics', 'actionItems', 'directives', 'decisions', 'questions', 'runningSummary']
  }
}

export class ClaudeAdapter implements LlmProvider {
  private models: ClaudeModels
  private client: Anthropic | null = null
  private clientKey: string | null = null

  constructor(models: ClaudeModels) {
    this.models = models
  }

  private async getClient(): Promise<Anthropic> {
    const key = await getSecret('anthropic')
    if (!key) throw new LlmError('NO_API_KEY', 'Anthropic API 키가 없습니다. 설정에서 키를 입력하세요.')
    if (!this.client || this.clientKey !== key) {
      this.client = new Anthropic({ apiKey: key, maxRetries: 3 })
      this.clientKey = key
    }
    return this.client
  }

  async analyzeIncremental(delta: string, state: AnalysisState): Promise<AnalysisState> {
    const client = await this.getClient()
    try {
      const res = await client.messages.create({
        model: this.models.analysisModel,
        max_tokens: 4096,
        // 프롬프트 캐싱(Audit D-4): 시스템 프롬프트에 cache_control → tools+system 프리픽스가 캐시되어
        // 30초 주기 반복 호출의 입력 토큰 과금을 절감한다(TTL 내 재사용).
        system: [{ type: 'text', text: ANALYSIS_SYSTEM, cache_control: { type: 'ephemeral' } }],
        messages: [{ role: 'user', content: `# 이전 분석 상태(JSON)\n${JSON.stringify(state)}\n\n# 새 자막(delta)\n${delta}` }],
        tools: [ANALYSIS_TOOL],
        tool_choice: { type: 'tool', name: 'record_analysis' }
      })
      const block = res.content.find((b): b is Anthropic.ToolUseBlock => b.type === 'tool_use')
      // 잘림 가드(리뷰 확정): max_tokens 로 tool_use 가 불완전하면 부분 상태로 누적을 덮지 말고 이전 상태 유지(§5)
      if (!block || res.stop_reason === 'max_tokens') return state
      return normalizeAnalysis(block.input, state)
    } catch (e) {
      throw mapError(e)
    }
  }

  async generateDocument(
    kind: DocKind,
    segments: TranscriptSegment[],
    analysis: AnalysisState,
    onDelta?: (textSoFar: string) => void
  ): Promise<string> {
    const client = await this.getClient()
    const transcript = segments.map((s) => s.text).join('\n')
    try {
      const stream = client.messages.stream({
        model: this.models.genModel,
        max_tokens: 16000,
        system: [{ type: 'text', text: docSystemPrompt(kind), cache_control: { type: 'ephemeral' } }],
        messages: [{ role: 'user', content: docUserPrompt(kind, transcript, analysis) }]
      })
      // 스트리밍 중계(Audit D-6): 토큰을 renderer 미리보기로 흘린다. 콜백 예외가 스트림을 깨지 않게 격리.
      if (onDelta) {
        let acc = ''
        stream.on('text', (delta) => {
          acc += delta
          try {
            onDelta(acc)
          } catch {
            /* UI 콜백 실패는 생성에 영향 없음 */
          }
        })
      }
      const msg = await stream.finalMessage()
      const text = msg.content
        .filter((b): b is Anthropic.TextBlock => b.type === 'text')
        .map((b) => b.text)
        .join('\n')
        .trim()
      return text || '(생성 결과가 비어 있습니다)'
    } catch (e) {
      throw mapError(e)
    }
  }

  /** STT 오인식 후보정 (D-010, 옵션). 확실한 오류만 교정, 의미 보존. */
  async correctSegment(raw: string, keywords: string[]): Promise<string> {
    const client = await this.getClient()
    try {
      const res = await client.messages.create({
        model: this.models.analysisModel,
        max_tokens: 512,
        system: CORRECTION_SYSTEM,
        messages: [{ role: 'user', content: `용어집: ${keywords.join(', ')}\n원문: ${raw}` }]
      })
      const text = res.content
        .filter((b): b is Anthropic.TextBlock => b.type === 'text')
        .map((b) => b.text)
        .join('')
        .trim()
      return text || raw
    } catch {
      return raw // 후보정 실패는 원문 유지(§5)
    }
  }
}

// 문서 프롬프트는 ./prompts.ts 로 이동 (godofprompt 기법 조합판, Principles §4)

function mapError(e: unknown): LlmError {
  if (e instanceof LlmError) return e
  if (e instanceof Anthropic.AuthenticationError) return new LlmError('INVALID_API_KEY', 'Anthropic API 키가 유효하지 않습니다. 설정에서 다시 입력하세요.')
  if (e instanceof Anthropic.RateLimitError) return new LlmError('RATE_LIMIT', 'Anthropic API 요청 한도 초과. 잠시 후 다시 시도하세요.')
  if (e instanceof Anthropic.APIError) return new LlmError('API_ERROR', `Anthropic API 오류(${e.status ?? '?'}): ${e.message}`)
  return new LlmError('UNKNOWN', e instanceof Error ? e.message : String(e))
}

// normalizeAnalysis / capAnalysis 는 순수 모듈 ./normalize 로 이동(단위 테스트 대상, Audit T4)
