// 공유 타입 — main · preload · renderer 가 함께 쓴다. (계약: wiki/API.md · wiki/Database.md)

export type MeetingStatus = 'recording' | 'paused' | 'done' | 'error'
export type SttProviderId = 'mock' | 'whisper' | 'clova'
export type LlmProviderId = 'mock' | 'claude'
export type AudioSource = 'mic' | 'mic+system'
export type DocKind = '기획안' | '회의록' | '액션아이템'

export interface Meeting {
  id: string
  title: string
  startedAt: number
  endedAt: number | null
  status: MeetingStatus
  audioPath: string | null
  sttProvider: SttProviderId
  lang: string
}

export interface TranscriptSegment {
  id: string
  meetingId: string
  seq: number
  startMs: number
  endMs: number
  speaker: string | null
  text: string
}

export interface ActionItem {
  text: string
  owner?: string | null
  due?: string | null
}

/** 업무 분야 (지시사항 분류용, D-014). LLM이 이 중 하나로 분류한다. */
export const WORK_DOMAINS = ['개발', '디자인', '기획', '마케팅', '영업', '인사', '재무', '운영', '기타'] as const
export type WorkDomain = (typeof WORK_DOMAINS)[number]

/** 지시형 발화 (D-014): 회의 중 "~해주세요/~하세요" 류 지시를 분야별로 리스트업 */
export interface Directive {
  text: string
  domain: WorkDomain
  owner: string | null
  due: string | null
}

/** 실시간 분석 누적 상태 (D-006). 매 분석 주기마다 병합되어 renderer로 통째 push 된다. */
export interface AnalysisState {
  keywords: string[]
  topics: string[]
  actionItems: ActionItem[]
  /** 지시형 발화 → 분야 분류 리스트 (D-014) */
  directives: Directive[]
  decisions: string[]
  questions: string[]
  runningSummary: string
}

export interface GeneratedDoc {
  id: string
  meetingId: string
  kind: DocKind
  title: string
  contentMd: string
  model: string
  createdAt: number
  exportedPath: string | null
}

export function emptyAnalysis(): AnalysisState {
  return { keywords: [], topics: [], actionItems: [], directives: [], decisions: [], questions: [], runningSummary: '' }
}

// ---- IPC 페이로드 계약 (wiki/API.md) ----
export interface StartMeetingOpts {
  title?: string
  source: AudioSource
  sttProvider: SttProviderId
}
export interface GenerateDocOpts {
  meetingId: string
  kind: DocKind
  model?: string
}
/** renderer 로컬 STT(D-009)가 확정한 자막을 main 으로 밀어넣는 입력 */
export interface PushSegmentInput {
  meetingId: string
  text: string
  startMs: number
  endMs: number
}
export interface MeetingDetail {
  meeting: Meeting
  segments: TranscriptSegment[]
  analysis: AnalysisState
  documents: GeneratedDoc[]
}

// main → renderer 이벤트 페이로드
export interface TranscriptPartialEvent { meetingId: string; text: string; at: number }
export interface TranscriptFinalEvent { meetingId: string; seg: TranscriptSegment }
/** 후보정(D-010) 완료 — 저장된 세그먼트 텍스트가 비차단으로 교체됨 */
export interface SegmentUpdatedEvent { meetingId: string; seg: TranscriptSegment }
export interface AnalysisUpdateEvent { meetingId: string; state: AnalysisState }
/** level: 0~1 실측(마이크 RMS, whisper 모드) 또는 mock 데모값. 음수 = 이 이벤트에 레벨 정보 없음(무시). */
export interface MeetingStatusEvent { meetingId: string; status: MeetingStatus; elapsedMs: number; level: number }
/** 문서 생성 스트리밍 진행 — text 는 지금까지 누적된 부분 본문 */
export interface DocProgressEvent { meetingId: string; kind: DocKind; text: string }
export interface ErrorEvent { scope: string; code: string; message: string }
