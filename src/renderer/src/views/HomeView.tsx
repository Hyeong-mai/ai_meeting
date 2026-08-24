import { useEffect, useCallback, useMemo, useState } from 'react'
import { useStore } from '../store/useStore'

export function HomeView(): JSX.Element {
  const meetings = useStore((s) => s.meetings)
  const sttProvider = useStore((s) => s.sttProvider)
  const audioSource = useStore((s) => s.audioSource)
  const set = useStore((s) => s.set)
  const resetSession = useStore((s) => s.resetSession)

  const [title, setTitle] = useState('')
  const [query, setQuery] = useState('')
  const [renamingId, setRenamingId] = useState<string | null>(null)
  const [renameValue, setRenameValue] = useState('')
  const [playingId, setPlayingId] = useState<string | null>(null)

  const load = useCallback(async () => {
    const res = await window.mnai.meeting.list()
    if (res.ok) set({ meetings: res.data })
    else set({ errorMsg: res.error.message })
  }, [set])

  useEffect(() => {
    void load()
  }, [load])

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return meetings
    return meetings.filter((m) => m.title.toLowerCase().includes(q))
  }, [meetings, query])

  const startMeeting = async (): Promise<void> => {
    resetSession()
    const res = await window.mnai.meeting.start({ title: title.trim() || undefined, source: audioSource, sttProvider })
    if (res.ok) {
      setTitle('')
      set({ activeMeetingId: res.data.meetingId, status: 'recording', route: 'meeting' })
    } else set({ errorMsg: res.error.message })
  }

  const openMeeting = async (id: string): Promise<void> => {
    resetSession()
    const res = await window.mnai.meeting.get(id)
    if (res.ok && res.data) {
      set({
        activeMeetingId: id,
        activeMeeting: res.data.meeting,
        segments: res.data.segments,
        analysis: res.data.analysis,
        documents: res.data.documents,
        status: res.data.meeting.status,
        route: 'meeting'
      })
    } else if (!res.ok) {
      set({ errorMsg: res.error.message })
    }
  }

  const removeMeeting = async (id: string, e: React.MouseEvent): Promise<void> => {
    e.stopPropagation()
    if (!confirm('이 회의를 삭제할까요? (녹음·자막·문서 함께 삭제)')) return
    const res = await window.mnai.meeting.delete(id)
    if (!res.ok) set({ errorMsg: res.error.message })
    if (playingId === id) setPlayingId(null)
    void load()
  }

  const beginRename = (id: string, current: string, e: React.MouseEvent): void => {
    e.stopPropagation()
    setRenamingId(id)
    setRenameValue(current)
  }

  const commitRename = async (id: string): Promise<void> => {
    const t = renameValue.trim()
    setRenamingId(null)
    if (!t) return
    const res = await window.mnai.meeting.rename(id, t)
    if (!res.ok) set({ errorMsg: res.error.message })
    void load()
  }

  return (
    <div className="home">
      <div className="stt-toggle" role="group" aria-label="오디오 소스">
        <span>오디오:</span>
        <button
          className={audioSource === 'mic' ? 'seg-btn active' : 'seg-btn'}
          aria-pressed={audioSource === 'mic'}
          onClick={() => set({ audioSource: 'mic' })}
        >
          🎙️ 마이크만
        </button>
        <button
          className={audioSource === 'mic+system' ? 'seg-btn active' : 'seg-btn'}
          aria-pressed={audioSource === 'mic+system'}
          onClick={() => set({ audioSource: 'mic+system' })}
        >
          🔊 마이크+시스템(온라인 회의)
        </button>
      </div>
      <div className="stt-toggle" role="group" aria-label="STT 엔진">
        <span>STT 엔진:</span>
        <button
          className={sttProvider === 'whisper' ? 'seg-btn active' : 'seg-btn'}
          aria-pressed={sttProvider === 'whisper'}
          onClick={() => set({ sttProvider: 'whisper' })}
        >
          🎙️ 실제(Whisper·마이크)
        </button>
        <button
          className={sttProvider === 'mock' ? 'seg-btn active' : 'seg-btn'}
          aria-pressed={sttProvider === 'mock'}
          onClick={() => set({ sttProvider: 'mock' })}
        >
          🧪 mock(대본)
        </button>
      </div>

      <div className="new-meeting">
        <label htmlFor="meeting-title" className="visually-hidden">
          회의 제목
        </label>
        <input
          id="meeting-title"
          type="text"
          placeholder="회의 제목 (비우면 날짜·시간으로 자동)"
          value={title}
          maxLength={200}
          onChange={(e) => setTitle(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') void startMeeting()
          }}
        />
        <button className="start-btn" onClick={startMeeting}>
          ● 새 회의 시작
        </button>
      </div>
      {sttProvider === 'whisper' && (
        <p className="hint">
          실제 모드: 마이크 권한이 필요하고, 첫 실행 시 Whisper 모델(~수십MB)을 내려받습니다. 한국어로 말하면 자막이
          잡힙니다.
        </p>
      )}

      <div className="list-head">
        <h2 className="section-title">지난 회의 {meetings.length > 0 ? `(${meetings.length})` : ''}</h2>
        {meetings.length > 3 && (
          <>
            <label htmlFor="meeting-search" className="visually-hidden">
              회의 검색
            </label>
            <input
              id="meeting-search"
              className="search"
              type="search"
              placeholder="제목 검색…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </>
        )}
      </div>
      {meetings.length === 0 ? (
        <p className="empty">아직 회의가 없어요. 제목을 입력하고 “새 회의 시작”을 눌러 보세요.</p>
      ) : filtered.length === 0 ? (
        <p className="empty">‘{query}’ 와 일치하는 회의가 없습니다.</p>
      ) : (
        <ul className="meeting-list">
          {filtered.map((m) => (
            <li key={m.id} className="meeting-item">
              {renamingId === m.id ? (
                <div className="rename-row">
                  <input
                    autoFocus
                    value={renameValue}
                    maxLength={200}
                    aria-label="새 회의 제목"
                    onChange={(e) => setRenameValue(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') void commitRename(m.id)
                      if (e.key === 'Escape') setRenamingId(null)
                    }}
                  />
                  <button className="primary" onClick={() => commitRename(m.id)}>
                    저장
                  </button>
                  <button className="ghost" onClick={() => setRenamingId(null)}>
                    취소
                  </button>
                </div>
              ) : (
                <button className="meeting-open" onClick={() => openMeeting(m.id)}>
                  <span className="meeting-title">{m.title}</span>
                </button>
              )}
              <div className="meeting-meta">
                <span className={`badge status-${m.status}`}>{m.status}</span>
                {m.audioPath && (
                  <button
                    className="link-action"
                    aria-pressed={playingId === m.id}
                    onClick={(e) => {
                      e.stopPropagation()
                      setPlayingId(playingId === m.id ? null : m.id)
                    }}
                  >
                    {playingId === m.id ? '⏹ 재생 닫기' : '▶ 녹음 재생'}
                  </button>
                )}
                <span>{new Date(m.startedAt).toLocaleString('ko-KR')}</span>
                <button className="link-action" onClick={(e) => beginRename(m.id, m.title, e)}>
                  ✏️ 이름
                </button>
                <button className="link-danger" onClick={(e) => removeMeeting(m.id, e)}>
                  삭제
                </button>
              </div>
              {playingId === m.id && (
                <div className="audio-player">
                  <audio controls autoPlay preload="none" src={`app://local/audio/${encodeURIComponent(m.id)}`} />
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
