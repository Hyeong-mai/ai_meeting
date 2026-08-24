// window.mnai 표면 타입 — preload 가 구현하고 renderer 가 소비한다. (계약: wiki/API.md)
import type {
  Meeting,
  MeetingDetail,
  StartMeetingOpts,
  GenerateDocOpts,
  GeneratedDoc,
  PushSegmentInput
} from './types'

export type Envelope<T> =
  | { ok: true; data: T }
  | { ok: false; error: { code: string; message: string } }

export interface MnaiApi {
  meeting: {
    start(opts: StartMeetingOpts): Promise<Envelope<{ meetingId: string }>>
    pause(): Promise<Envelope<void>>
    resume(): Promise<Envelope<void>>
    stop(): Promise<Envelope<{ meetingId: string } | null>>
    list(): Promise<Envelope<Meeting[]>>
    get(meetingId: string): Promise<Envelope<MeetingDetail | null>>
    delete(meetingId: string): Promise<Envelope<{ meetingId: string }>>
    rename(meetingId: string, title: string): Promise<Envelope<{ meetingId: string; title: string }>>
  }
  audio: { push(pcm: Int16Array): void }
  transcript: { push(input: PushSegmentInput): Promise<Envelope<{ seq: number }>> }
  doc: {
    generate(opts: GenerateDocOpts): Promise<Envelope<GeneratedDoc>>
    delete(docId: string): Promise<Envelope<{ docId: string }>>
    /** 내보내기 폴더는 main 의 설정(exportFolder)만 사용한다 — renderer 가 경로를 지정할 수 없음(보안, Audit F-2) */
    export(docId: string): Promise<Envelope<{ path: string }>>
  }
  settings: {
    get(key?: string): Promise<Envelope<unknown>>
    set(key: string, value: unknown): Promise<Envelope<unknown>>
  }
  secrets: {
    /** encrypted=false → OS 암호화 불가, 세션 메모리 폴백(재시작 시 소멸) */
    set(provider: string, key: string): Promise<Envelope<{ ok: boolean; encrypted: boolean }>>
    has(provider: string): Promise<Envelope<{ present: boolean }>>
    delete(provider: string): Promise<Envelope<{ deleted: boolean }>>
  }
  /** main → renderer 이벤트 구독. 해제 함수 반환. 허용 채널만(EVENT_CHANNELS). */
  on(channel: string, cb: (payload: unknown) => void): () => void
}
