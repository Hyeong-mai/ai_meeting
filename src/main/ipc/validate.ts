import type { DocKind, GenerateDocOpts, PushSegmentInput, StartMeetingOpts } from '@shared/types'

// IPC 입력 검증 (순수 모듈 — electron 미의존, 단위 테스트 대상).
// Audit C-1: renderer 가 침해되어도 main 이 임의 입력을 신뢰하지 않게 경계에서 걸러낸다.

export class ValidationError extends Error {
  code = 'BAD_INPUT'
  constructor(message: string) {
    super(message)
    this.name = 'ValidationError'
  }
}

const AUDIO_SOURCES = ['mic', 'mic+system'] as const
const STT_PROVIDERS = ['mock', 'whisper', 'clova'] as const
const DOC_KINDS: DocKind[] = ['기획안', '회의록', '액션아이템']
/** secrets 에 허용되는 provider 키 (Audit F-10) */
export const SECRET_PROVIDERS = ['anthropic'] as const

export function reqString(v: unknown, name: string, max = 500): string {
  if (typeof v !== 'string' || !v.trim()) throw new ValidationError(`${name}: 문자열이 필요합니다`)
  if (v.length > max) throw new ValidationError(`${name}: 최대 ${max}자`)
  return v
}

function reqFiniteMs(v: unknown, name: string): number {
  if (typeof v !== 'number' || !Number.isFinite(v) || v < 0) throw new ValidationError(`${name}: 0 이상 숫자가 필요합니다`)
  return v
}

export function vMeetingStart(raw: unknown): StartMeetingOpts {
  const o = (raw ?? {}) as Record<string, unknown>
  if (!AUDIO_SOURCES.includes(o.source as never)) throw new ValidationError('source: mic | mic+system')
  if (!STT_PROVIDERS.includes(o.sttProvider as never)) throw new ValidationError('sttProvider: mock | whisper | clova')
  const title = typeof o.title === 'string' ? o.title.slice(0, 200) : undefined
  return { title, source: o.source as StartMeetingOpts['source'], sttProvider: o.sttProvider as StartMeetingOpts['sttProvider'] }
}

export function vMeetingId(raw: unknown): string {
  const o = (raw ?? {}) as Record<string, unknown>
  return reqString(o.meetingId, 'meetingId', 64)
}

export function vRename(raw: unknown): { meetingId: string; title: string } {
  const o = (raw ?? {}) as Record<string, unknown>
  return { meetingId: reqString(o.meetingId, 'meetingId', 64), title: reqString(o.title, 'title', 200).trim() }
}

export function vPushSegment(raw: unknown): PushSegmentInput {
  const o = (raw ?? {}) as Record<string, unknown>
  return {
    meetingId: reqString(o.meetingId, 'meetingId', 64),
    text: reqString(o.text, 'text', 10_000),
    startMs: reqFiniteMs(o.startMs, 'startMs'),
    endMs: reqFiniteMs(o.endMs, 'endMs')
  }
}

export function vDocGenerate(raw: unknown): GenerateDocOpts {
  const o = (raw ?? {}) as Record<string, unknown>
  if (!DOC_KINDS.includes(o.kind as DocKind)) throw new ValidationError(`kind: ${DOC_KINDS.join(' | ')}`)
  return { meetingId: reqString(o.meetingId, 'meetingId', 64), kind: o.kind as DocKind }
}

export function vDocId(raw: unknown): string {
  const o = (raw ?? {}) as Record<string, unknown>
  return reqString(o.docId, 'docId', 64)
}

export function vSecretProvider(raw: unknown): string {
  const o = (raw ?? {}) as Record<string, unknown>
  const p = reqString(o.provider, 'provider', 40)
  if (!SECRET_PROVIDERS.includes(p as never)) throw new ValidationError(`provider: ${SECRET_PROVIDERS.join(' | ')}`)
  return p
}

/** settings.set 값 검증 — 허용 키·타입만 통과(Audit F-4). 반환 = 정규화된 값. */
export function vSettingValue(key: string, value: unknown): unknown {
  switch (key) {
    case 'sttProvider':
      if (!STT_PROVIDERS.includes(value as never)) throw new ValidationError('sttProvider 값이 유효하지 않습니다')
      return value
    case 'llmProvider':
      if (value !== 'mock' && value !== 'claude') throw new ValidationError('llmProvider: mock | claude')
      return value
    case 'analysisIntervalMs': {
      const n = Number(value)
      if (!Number.isFinite(n)) throw new ValidationError('analysisIntervalMs: 숫자')
      return Math.min(600_000, Math.max(5_000, Math.round(n)))
    }
    case 'analysisModel':
    case 'genModel':
    case 'whisperModel':
      return reqString(value, key, 100)
    case 'exportFolder':
      if (typeof value !== 'string' || value.length > 1_000) throw new ValidationError('exportFolder: 문자열(≤1000자)')
      return value
    case 'sttPostCorrect':
    case 'autoDocsOnStop':
      return Boolean(value)
    default:
      throw new ValidationError(`허용되지 않은 설정 키: ${key}`)
  }
}
