import type { ActionItem, AnalysisState, Directive, WorkDomain } from '@shared/types'
import { WORK_DOMAINS } from '@shared/types'

// 분석 상태 정규화·상한 (순수 모듈 — electron 미의존, 단위 테스트 대상).
// Audit D-3: running state 가 무한 성장하면 매 주기 프롬프트 토큰이 O(n²) 로 커진다(D-006 열린 과제).
// 상한을 넘으면 "오래된 항목을 버리고 최신을 유지"한다(회의 후반 내용이 더 최신 맥락).

export const ANALYSIS_CAPS = {
  keywords: 15,
  topics: 10,
  decisions: 30,
  questions: 20,
  actionItems: 40,
  directives: 60,
  itemChars: 300,
  summaryChars: 1200
} as const

const clip = (s: string, n: number): string => (s.length > n ? s.slice(0, n - 1) + '…' : s)
const tail = <T>(arr: T[], n: number): T[] => (arr.length > n ? arr.slice(arr.length - n) : arr)

/** provider 무관 공통 상한 — orchestrator 가 analyzeIncremental 결과에 항상 적용한다. */
export function capAnalysis(state: AnalysisState): AnalysisState {
  const C = ANALYSIS_CAPS
  return {
    keywords: state.keywords.slice(0, C.keywords).map((s) => clip(s, C.itemChars)),
    topics: tail(state.topics, C.topics).map((s) => clip(s, C.itemChars)),
    decisions: tail(state.decisions, C.decisions).map((s) => clip(s, C.itemChars)),
    questions: tail(state.questions, C.questions).map((s) => clip(s, C.itemChars)),
    actionItems: tail(state.actionItems, C.actionItems).map((a) => ({ ...a, text: clip(a.text, C.itemChars) })),
    directives: tail(state.directives, C.directives).map((d) => ({ ...d, text: clip(d.text, C.itemChars) })),
    runningSummary: clip(state.runningSummary, C.summaryChars)
  }
}

/** Claude strict tool use 결과(unknown)를 AnalysisState 로 방어적으로 정규화. 필드 결손 시 이전 상태 유지. */
export function normalizeAnalysis(input: unknown, prev: AnalysisState): AnalysisState {
  const o = (input ?? {}) as Record<string, unknown>
  const strArr = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [])
  const actions: ActionItem[] = Array.isArray(o.actionItems)
    ? (o.actionItems as unknown[])
        .filter((x): x is Record<string, unknown> => !!x && typeof x === 'object')
        .map((x) => ({
          text: typeof x.text === 'string' ? x.text : '',
          owner: typeof x.owner === 'string' ? x.owner : null,
          due: typeof x.due === 'string' ? x.due : null
        }))
        .filter((a) => a.text)
    : prev.actionItems
  const directives: Directive[] = Array.isArray(o.directives)
    ? (o.directives as unknown[])
        .filter((x): x is Record<string, unknown> => !!x && typeof x === 'object')
        .map((x) => ({
          text: typeof x.text === 'string' ? x.text : '',
          domain: (WORK_DOMAINS as readonly string[]).includes(x.domain as string) ? (x.domain as WorkDomain) : '기타',
          owner: typeof x.owner === 'string' ? x.owner : null,
          due: typeof x.due === 'string' ? x.due : null
        }))
        .filter((d) => d.text)
    : prev.directives
  return {
    keywords: strArr(o.keywords).slice(0, ANALYSIS_CAPS.keywords),
    topics: strArr(o.topics),
    actionItems: actions,
    directives,
    decisions: strArr(o.decisions),
    questions: strArr(o.questions),
    runningSummary: typeof o.runningSummary === 'string' ? o.runningSummary : prev.runningSummary
  }
}
