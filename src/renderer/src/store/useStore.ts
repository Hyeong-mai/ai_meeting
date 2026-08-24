import { create } from 'zustand'
import type {
  Meeting,
  TranscriptSegment,
  AnalysisState,
  GeneratedDoc,
  MeetingStatus,
  SttProviderId,
  AudioSource,
  DocKind
} from '@shared/types'
import { emptyAnalysis } from '@shared/types'
import type { SttStatus } from '../audio/sttEngine'

export type Route = 'home' | 'meeting' | 'settings'

interface AppState {
  route: Route
  meetings: Meeting[]
  activeMeetingId: string | null
  /** 열람/진행 중 회의의 메타(제목·audioPath 등) — 녹음 재생 UI 용 */
  activeMeeting: Meeting | null
  sttProvider: SttProviderId
  audioSource: AudioSource
  sttStatus: SttStatus | null
  status: MeetingStatus | 'idle'
  elapsedMs: number
  level: number
  segments: TranscriptSegment[]
  partial: string
  analysis: AnalysisState
  documents: GeneratedDoc[]
  /** 생성 스트리밍 미리보기(진행 중일 때만) — EVT.docProgress */
  docProgress: { kind: DocKind; text: string } | null
  errorMsg: string | null
  /** 성공/안내 토스트(에러 아님) — alert 대체 */
  notice: string | null

  set: (p: Partial<AppState>) => void
  resetSession: () => void
  addSegment: (s: TranscriptSegment) => void
  /** 후보정(D-010) 완료 — 같은 id 세그먼트 텍스트 교체 */
  replaceSegment: (s: TranscriptSegment) => void
}

export const useStore = create<AppState>((set) => ({
  route: 'home',
  meetings: [],
  activeMeetingId: null,
  activeMeeting: null,
  sttProvider: 'whisper',
  audioSource: 'mic',
  sttStatus: null,
  status: 'idle',
  elapsedMs: 0,
  level: 0,
  segments: [],
  partial: '',
  analysis: emptyAnalysis(),
  documents: [],
  docProgress: null,
  errorMsg: null,
  notice: null,

  set: (p) => set(p),
  // meetings/sttProvider/audioSource 는 세션 간 유지(홈 화면 상태)
  resetSession: () =>
    set({
      activeMeetingId: null,
      activeMeeting: null,
      sttStatus: null,
      status: 'idle',
      elapsedMs: 0,
      level: 0,
      segments: [],
      partial: '',
      analysis: emptyAnalysis(),
      documents: [],
      docProgress: null,
      errorMsg: null,
      notice: null
    }),
  addSegment: (s) => set((st) => ({ segments: [...st.segments, s] })),
  replaceSegment: (s) =>
    set((st) => ({ segments: st.segments.map((x) => (x.id === s.id ? s : x)) }))
}))
