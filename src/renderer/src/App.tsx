import { useEffect } from 'react'
import { EVT } from '@shared/channels'
import type {
  TranscriptFinalEvent,
  TranscriptPartialEvent,
  SegmentUpdatedEvent,
  AnalysisUpdateEvent,
  MeetingStatusEvent,
  DocProgressEvent,
  ErrorEvent
} from '@shared/types'
import { useStore } from './store/useStore'
import { HomeView } from './views/HomeView'
import { MeetingView } from './views/MeetingView'
import { SettingsView } from './views/SettingsView'

export function App(): JSX.Element {
  const route = useStore((s) => s.route)
  const errorMsg = useStore((s) => s.errorMsg)
  const notice = useStore((s) => s.notice)
  const set = useStore((s) => s.set)
  const addSegment = useStore((s) => s.addSegment)
  const replaceSegment = useStore((s) => s.replaceSegment)

  // main → renderer 이벤트를 스토어로 브리지 (앱 전역에서 1회 구독)
  useEffect(() => {
    const offs = [
      window.mnai.on(EVT.transcriptFinal, (p) => {
        addSegment((p as TranscriptFinalEvent).seg)
        set({ partial: '' })
      }),
      window.mnai.on(EVT.transcriptPartial, (p) => set({ partial: (p as TranscriptPartialEvent).text })),
      window.mnai.on(EVT.segmentUpdated, (p) => replaceSegment((p as SegmentUpdatedEvent).seg)),
      window.mnai.on(EVT.analysisUpdate, (p) => set({ analysis: (p as AnalysisUpdateEvent).state })),
      window.mnai.on(EVT.meetingStatus, (p) => {
        const e = p as MeetingStatusEvent
        // level<0 = 이 이벤트엔 레벨 정보 없음(whisper 는 renderer 가 실측을 직접 세팅, Audit R-1)
        set({ status: e.status, elapsedMs: e.elapsedMs, ...(e.level >= 0 ? { level: e.level } : {}) })
      }),
      window.mnai.on(EVT.docProgress, (p) => {
        const e = p as DocProgressEvent
        set({ docProgress: e.text ? { kind: e.kind, text: e.text } : null })
      }),
      window.mnai.on(EVT.error, (p) => {
        const e = p as ErrorEvent
        set({ errorMsg: `${e.scope}: ${e.message}` })
      })
    ]
    return () => offs.forEach((off) => off())
  }, [set, addSegment, replaceSegment])

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          🎙️ meetNoteAI <span className="tag">MVP</span>
        </div>
        <nav aria-label="주 메뉴">
          <button className={route === 'home' ? 'active' : ''} onClick={() => set({ route: 'home' })}>
            회의 목록
          </button>
          <button className={route === 'settings' ? 'active' : ''} onClick={() => set({ route: 'settings' })}>
            설정
          </button>
        </nav>
      </header>
      {/* 전역 배너 — 어느 화면에서 난 에러/안내든 항상 보인다(Audit R-3) */}
      {errorMsg && (
        <div className="banner-error" role="alert">
          <span>⚠ {errorMsg}</span>
          <button className="banner-close" aria-label="에러 메시지 닫기" onClick={() => set({ errorMsg: null })}>
            ✕
          </button>
        </div>
      )}
      {notice && (
        <div className="banner-notice" role="status">
          <span>{notice}</span>
          <button className="banner-close" aria-label="안내 메시지 닫기" onClick={() => set({ notice: null })}>
            ✕
          </button>
        </div>
      )}
      <main className="content">
        {route === 'home' && <HomeView />}
        {route === 'meeting' && <MeetingView />}
        {route === 'settings' && <SettingsView />}
      </main>
    </div>
  )
}
