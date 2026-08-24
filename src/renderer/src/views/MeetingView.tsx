import { useEffect, useMemo, useRef, useState } from 'react'
import type { DocKind, GeneratedDoc } from '@shared/types'
import { useStore } from '../store/useStore'
import { SttEngine, DEFAULT_WHISPER_MODEL } from '../audio/sttEngine'
import { MarkdownView } from '../components/MarkdownView'

const DOC_KINDS: DocKind[] = ['기획안', '회의록', '액션아이템']

function fmt(ms: number): string {
  const s = Math.floor(ms / 1000)
  const mm = String(Math.floor(s / 60)).padStart(2, '0')
  const ss = String(s % 60).padStart(2, '0')
  return `${mm}:${ss}`
}

/** 녹음 인디케이터 — 1초 status·~100ms 레벨 갱신을 이 컴포넌트 안에 격리(Audit P5) */
function RecIndicator(): JSX.Element {
  const status = useStore((s) => s.status)
  const elapsedMs = useStore((s) => s.elapsedMs)
  const level = useStore((s) => s.level)
  const active = status === 'recording' || status === 'paused'
  return (
    <div className={`rec ${active && status === 'recording' ? 'on' : ''}`}>
      <span className="dot" /> {status} · {fmt(elapsedMs)}
      <span className="level" role="meter" aria-label="입력 레벨" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(level * 100)}>
        <span className="level-fill" style={{ width: `${Math.round(level * 100)}%` }} />
      </span>
    </div>
  )
}

/** 실시간 자막 패널 — segments/partial 만 구독 */
function TranscriptPanel(): JSX.Element {
  const segments = useStore((s) => s.segments)
  const partial = useStore((s) => s.partial)
  const streamRef = useRef<HTMLDivElement>(null)
  const reducedMotion = useMemo(() => window.matchMedia('(prefers-reduced-motion: reduce)').matches, [])

  useEffect(() => {
    streamRef.current?.scrollTo({
      top: streamRef.current.scrollHeight,
      behavior: reducedMotion ? 'auto' : 'smooth'
    })
  }, [segments.length, partial, reducedMotion])

  return (
    <section className="panel transcript">
      <h3>실시간 자막</h3>
      {/* aria-live: 스크린리더가 새 자막을 읽을 수 있게(접근성 1차) */}
      <div className="stream" ref={streamRef} role="log" aria-live="polite" aria-label="실시간 자막">
        {segments.length === 0 && !partial && <p className="empty">자막을 기다리는 중…</p>}
        {segments.map((s) => (
          <p key={s.id} className="seg">
            <span className="ts">{fmt(s.startMs)}</span> {s.text}
          </p>
        ))}
        {partial && <p className="seg partial">{partial}…</p>}
      </div>
    </section>
  )
}

/** 실시간 분석 패널 — analysis 만 구독 */
function AnalysisPanel(): JSX.Element {
  const analysis = useStore((s) => s.analysis)
  return (
    <section className="panel analysis">
      <h3>실시간 분석</h3>

      <div className="a-block">
        <h4>키워드</h4>
        <div className="chips">
          {analysis.keywords.length ? (
            analysis.keywords.map((k) => (
              <span key={k} className="chip">
                {k}
              </span>
            ))
          ) : (
            <span className="empty">아직 추출된 키워드가 없습니다</span>
          )}
        </div>
      </div>

      <div className="a-block">
        <h4>주제</h4>
        <div className="chips">
          {analysis.topics.length ? (
            analysis.topics.map((t) => (
              <span key={t} className="chip topic">
                {t}
              </span>
            ))
          ) : (
            <span className="empty">—</span>
          )}
        </div>
      </div>

      <div className="a-block">
        <h4>지시사항 (분야별)</h4>
        {analysis.directives.length ? (
          <ul className="a-list">
            {analysis.directives.map((d) => (
              <li key={`${d.domain}:${d.text}`}>
                <span className={`domain-tag domain-${d.domain}`}>{d.domain}</span> {d.text}
                {d.owner && <em> — {d.owner}</em>}
                {d.due && <span className="due"> ⏰ {d.due}</span>}
              </li>
            ))}
          </ul>
        ) : (
          <span className="empty">—</span>
        )}
      </div>

      <div className="a-block">
        <h4>액션 아이템</h4>
        {analysis.actionItems.length ? (
          <ul className="a-list">
            {analysis.actionItems.map((a) => (
              <li key={a.text}>
                ☐ {a.text}
                {a.owner && <em> — {a.owner}</em>}
              </li>
            ))}
          </ul>
        ) : (
          <span className="empty">—</span>
        )}
      </div>

      <div className="a-block">
        <h4>결정 사항</h4>
        {analysis.decisions.length ? (
          <ul className="a-list">
            {analysis.decisions.map((d) => (
              <li key={d}>• {d}</li>
            ))}
          </ul>
        ) : (
          <span className="empty">—</span>
        )}
      </div>

      {analysis.questions.length > 0 && (
        <div className="a-block">
          <h4>질문/이슈</h4>
          <ul className="a-list">
            {analysis.questions.map((q) => (
              <li key={q}>? {q}</li>
            ))}
          </ul>
        </div>
      )}
    </section>
  )
}

/** 생성물 패널 — documents/docProgress 만 구독. 생성 중이면 스트리밍 미리보기(Audit D-6). */
function DocsPanel(): JSX.Element | null {
  const documents = useStore((s) => s.documents)
  const docProgress = useStore((s) => s.docProgress)
  const set = useStore((s) => s.set)
  const [activeDocId, setActiveDocId] = useState<string | null>(null)

  // 새 문서가 생기면 자동 선택
  useEffect(() => {
    if (documents.length) setActiveDocId(documents[documents.length - 1].id)
  }, [documents.length]) // eslint-disable-line react-hooks/exhaustive-deps

  if (documents.length === 0 && !docProgress) return null
  const activeDoc: GeneratedDoc | null = documents.find((d) => d.id === activeDocId) ?? null

  const exportDoc = async (doc: GeneratedDoc): Promise<void> => {
    const res = await window.mnai.doc.export(doc.id)
    if (res.ok) set({ notice: `내보냈습니다: ${res.data.path}` })
    else set({ errorMsg: res.error.message })
  }

  const deleteDoc = async (doc: GeneratedDoc): Promise<void> => {
    if (!confirm(`'${doc.kind}' 문서를 삭제할까요?`)) return
    const res = await window.mnai.doc.delete(doc.id)
    if (res.ok) {
      useStore.setState((st) => ({ documents: st.documents.filter((d) => d.id !== doc.id) }))
      setActiveDocId(null)
    } else {
      set({ errorMsg: res.error.message })
    }
  }

  return (
    <section className="panel docs">
      <h3>생성물</h3>
      {docProgress && (
        <div className="doc-live" aria-live="off">
          <div className="doc-live-head">
            <span className="spinner" aria-hidden="true" /> {docProgress.kind} 생성 중… (실시간 미리보기)
          </div>
          <MarkdownView md={docProgress.text} />
        </div>
      )}
      {documents.length > 0 && (
        <>
          <div className="doc-tabs" role="tablist" aria-label="생성 문서">
            {documents.map((d) => (
              <button
                key={d.id}
                role="tab"
                aria-selected={activeDoc?.id === d.id}
                className={activeDoc?.id === d.id ? 'active' : ''}
                onClick={() => setActiveDocId(d.id)}
              >
                {d.kind}
              </button>
            ))}
          </div>
          {activeDoc && (
            <div className="doc-view">
              <div className="doc-actions">
                <span className="model">model: {activeDoc.model}</span>
                <button className="ghost" onClick={() => navigator.clipboard.writeText(activeDoc.contentMd)}>
                  복사
                </button>
                <button className="ghost" onClick={() => deleteDoc(activeDoc)}>
                  삭제
                </button>
                <button className="primary" onClick={() => exportDoc(activeDoc)}>
                  볼트로 내보내기
                </button>
              </div>
              <MarkdownView md={activeDoc.contentMd} />
            </div>
          )}
        </>
      )}
    </section>
  )
}

export function MeetingView(): JSX.Element {
  const activeMeetingId = useStore((s) => s.activeMeetingId)
  const activeMeeting = useStore((s) => s.activeMeeting)
  const status = useStore((s) => s.status)
  const sttProvider = useStore((s) => s.sttProvider)
  const sttStatus = useStore((s) => s.sttStatus)
  const segmentsEmpty = useStore((s) => s.segments.length === 0)
  const set = useStore((s) => s.set)

  const [busy, setBusy] = useState<DocKind | null>(null)
  const [stopping, setStopping] = useState(false)
  const engineRef = useRef<SttEngine | null>(null)

  // 분석 키워드 → Whisper 용어집 되먹임 (D-010 #1 프롬프트 바이어싱, 실험)
  const keywords = useStore((s) => s.analysis.keywords)
  useEffect(() => {
    engineRef.current?.setGlossary(keywords)
  }, [keywords])

  // whisper(로컬) 회의면 renderer STT 엔진 구동. 마운트 시 캡처된 상태로 판단(진입 직후엔 recording).
  useEffect(() => {
    const st = useStore.getState()
    if (st.status === 'recording' && st.sttProvider === 'whisper' && st.activeMeetingId) {
      const mid = st.activeMeetingId
      let cancelled = false
      void (async () => {
        // 모델은 설정에서 (D-009 — base↔small 승격은 설정으로)
        const modelRes = await window.mnai.settings.get('whisperModel')
        const model = modelRes.ok && typeof modelRes.data === 'string' && modelRes.data ? modelRes.data : DEFAULT_WHISPER_MODEL
        if (cancelled) return
        const engine = new SttEngine(
          async (seg) => {
            // main 에 밀어넣으면 main 이 저장 후 transcript.final 로 되돌려줘 UI 가 갱신됨.
            // await: 전사 큐가 push 완료까지 대기 → 종료 시 마지막 발화 유실 방지(리뷰 확정).
            await window.mnai.transcript.push({ meetingId: mid, ...seg })
          },
          (status2) => useStore.getState().set({ sttStatus: status2 }),
          { model }
        )
        // 녹음 탭: 연속 16k PCM(~1s 배칭)을 main 으로 → WAV 저장 (PRD MVP #6, Audit D-2)
        engine.onAudioChunk = (pcm) => window.mnai.audio.push(pcm)
        // 실측 레벨미터(Audit R-1) · 라이브 부분자막(Audit R-2)
        engine.onLevel = (level) => useStore.getState().set({ level })
        engine.onPartial = (text) => useStore.getState().set({ partial: text })
        engineRef.current = engine
        engine.start(st.audioSource).catch((e) =>
          useStore.getState().set({ errorMsg: `STT: ${String(e)}`, sttStatus: { phase: 'error', message: String(e) } })
        )
      })()
      return () => {
        cancelled = true
        void engineRef.current?.stop()
        engineRef.current = null
      }
    }
    return () => {
      void engineRef.current?.stop()
      engineRef.current = null
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const active = status === 'recording' || status === 'paused'

  const pauseResume = async (): Promise<void> => {
    if (status === 'recording') {
      await engineRef.current?.pause()
      await window.mnai.meeting.pause()
    } else if (status === 'paused') {
      await window.mnai.meeting.resume()
      await engineRef.current?.resume()
    }
  }

  const stop = async (): Promise<void> => {
    setStopping(true)
    // STT 큐가 마지막 발화를 전사·push 완료할 때까지 대기한 뒤에 회의를 닫는다(유실 방지).
    try {
      await engineRef.current?.stop()
    } finally {
      engineRef.current = null
    }
    await window.mnai.meeting.stop()
    setStopping(false)
    set({ status: 'done', sttStatus: null, level: 0, partial: '' })
    // 설정에 따라 종료 시 3종 문서 자동 생성 (Settings > autoDocsOnStop)
    const auto = await window.mnai.settings.get('autoDocsOnStop')
    const hasSegments = useStore.getState().segments.length > 0
    if (auto.ok && auto.data === true && activeMeetingId && hasSegments) {
      for (const kind of DOC_KINDS) {
        setBusy(kind)
        const res = await window.mnai.doc.generate({ meetingId: activeMeetingId, kind })
        if (res.ok) {
          const doc = res.data
          useStore.setState((st) => ({ documents: [...st.documents, doc] }))
        } else {
          set({ errorMsg: res.error.message })
          break // 키 없음 등 — 반복 실패 방지
        }
      }
      setBusy(null)
    }
  }

  const sttLabel = ((): string | null => {
    if (sttProvider !== 'whisper' || !sttStatus) return null
    switch (sttStatus.phase) {
      case 'loading-model':
        return `모델 로딩 ${sttStatus.progress != null ? Math.round(sttStatus.progress * 100) + '%' : '…'}`
      case 'listening':
        return '🎧 듣는 중'
      case 'speaking':
        return '🗣️ 발화 감지'
      case 'transcribing':
        return '✍️ 전사 중…'
      case 'paused':
        return '⏸ 일시정지'
      case 'error':
        return `STT 오류: ${sttStatus.message ?? ''}`
      default:
        return null
    }
  })()

  const generate = async (kind: DocKind): Promise<void> => {
    if (!activeMeetingId) return
    setBusy(kind)
    const res = await window.mnai.doc.generate({ meetingId: activeMeetingId, kind })
    setBusy(null)
    if (res.ok) {
      const doc = res.data
      useStore.setState((st) => ({ documents: [...st.documents, doc] }))
    } else {
      set({ errorMsg: res.error.message })
    }
  }

  return (
    <div className="meeting">
      {/* 상단 컨트롤 */}
      <div className="controls">
        <button className="ghost" onClick={() => set({ route: 'home' })}>
          ← 목록
        </button>
        <RecIndicator />
        {sttLabel && (
          <div className="stt-badge" role="status">
            {sttLabel}
          </div>
        )}
        <div className="spacer" />
        {active && (
          <button onClick={pauseResume} disabled={stopping} aria-pressed={status === 'paused'}>
            {status === 'paused' ? '▶ 재개' : '⏸ 일시정지'}
          </button>
        )}
        {active && (
          <button className="danger" onClick={stop} disabled={stopping}>
            {stopping ? '종료 중…(마지막 자막 처리)' : '■ 종료'}
          </button>
        )}
        {DOC_KINDS.map((k) => (
          <button key={k} className="primary" disabled={busy !== null || segmentsEmpty} onClick={() => generate(k)}>
            {busy === k ? '생성 중…' : `${k} 생성`}
          </button>
        ))}
      </div>

      {/* 지난 회의 녹음 재생 (app://local/audio/<id> — main 이 recordings 내부만 서빙) */}
      {!active && activeMeeting?.audioPath && activeMeetingId && (
        <div className="audio-player">
          🎙 녹음:
          <audio controls preload="none" src={`app://local/audio/${encodeURIComponent(activeMeetingId)}`} />
        </div>
      )}

      <div className="grid">
        <TranscriptPanel />
        <AnalysisPanel />
      </div>

      <DocsPanel />
    </div>
  )
}
