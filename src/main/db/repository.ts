import { getDb } from './database'
import type {
  Meeting,
  MeetingStatus,
  TranscriptSegment,
  AnalysisState,
  GeneratedDoc,
  DocKind,
  SttProviderId
} from '@shared/types'
import { emptyAnalysis } from '@shared/types'

// 명시적 SQL (Principles §3). SELECT 에서 snake_case → camelCase alias.

const MEETING_COLS =
  'id, title, started_at AS startedAt, ended_at AS endedAt, status, audio_path AS audioPath, stt_provider AS sttProvider, lang'

export const repo = {
  // ---- meetings ----
  createMeeting(m: {
    id: string
    title: string
    startedAt: number
    status: MeetingStatus
    sttProvider: SttProviderId
    lang: string
  }): void {
    getDb()
      .prepare(
        `INSERT INTO meetings (id, title, started_at, ended_at, status, audio_path, stt_provider, lang)
         VALUES (@id, @title, @startedAt, NULL, @status, NULL, @sttProvider, @lang)`
      )
      .run(m)
  },

  setMeetingStatus(id: string, status: MeetingStatus): void {
    getDb().prepare('UPDATE meetings SET status = ? WHERE id = ?').run(status, id)
  },

  renameMeeting(id: string, title: string): void {
    getDb().prepare('UPDATE meetings SET title = ? WHERE id = ?').run(title, id)
  },

  /** 비정상 종료로 남은 recording/paused 고아 레코드를 done 으로 마감 (부팅 시 1회, Audit R-8) */
  repairOrphanMeetings(): number {
    const res = getDb()
      .prepare(
        `UPDATE meetings SET status = 'done', ended_at = COALESCE(ended_at, started_at)
         WHERE status IN ('recording', 'paused')`
      )
      .run()
    return res.changes
  },

  endMeeting(id: string, endedAt: number, audioPath: string | null): void {
    getDb()
      .prepare("UPDATE meetings SET ended_at = ?, status = 'done', audio_path = ? WHERE id = ?")
      .run(endedAt, audioPath, id)
  },

  listMeetings(): Meeting[] {
    return getDb().prepare(`SELECT ${MEETING_COLS} FROM meetings ORDER BY started_at DESC`).all() as Meeting[]
  },

  getMeeting(id: string): Meeting | undefined {
    return getDb().prepare(`SELECT ${MEETING_COLS} FROM meetings WHERE id = ?`).get(id) as Meeting | undefined
  },

  deleteMeeting(id: string): void {
    // FK ON DELETE CASCADE 로 세그먼트/분석/문서 함께 삭제
    getDb().prepare('DELETE FROM meetings WHERE id = ?').run(id)
  },

  // ---- transcript_segments ----
  insertSegment(seg: TranscriptSegment): void {
    getDb()
      .prepare(
        `INSERT INTO transcript_segments (id, meeting_id, seq, start_ms, end_ms, speaker, text)
         VALUES (@id, @meetingId, @seq, @startMs, @endMs, @speaker, @text)`
      )
      .run(seg)
  },

  /** 후보정(D-010) 완료 시 저장된 자막 텍스트 교체 — 비차단 후보정 경로(Audit D-7) */
  updateSegmentText(id: string, text: string): void {
    getDb().prepare('UPDATE transcript_segments SET text = ? WHERE id = ?').run(text, id)
  },

  getSegments(meetingId: string): TranscriptSegment[] {
    return getDb()
      .prepare(
        `SELECT id, meeting_id AS meetingId, seq, start_ms AS startMs, end_ms AS endMs, speaker, text
         FROM transcript_segments WHERE meeting_id = ? ORDER BY seq ASC`
      )
      .all(meetingId) as TranscriptSegment[]
  },

  // ---- analyses (전체 상태 스냅샷을 kind='state' 로 저장) ----
  saveAnalysisState(meetingId: string, state: AnalysisState): void {
    getDb()
      .prepare(
        `INSERT INTO analyses (id, meeting_id, created_at, kind, payload_json)
         VALUES (?, ?, ?, 'state', ?)`
      )
      .run(cryptoId(), meetingId, Date.now(), JSON.stringify(state))
  },

  getLatestAnalysis(meetingId: string): AnalysisState | null {
    const row = getDb()
      .prepare(
        `SELECT payload_json AS payload FROM analyses
         WHERE meeting_id = ? AND kind = 'state' ORDER BY created_at DESC LIMIT 1`
      )
      .get(meetingId) as { payload: string } | undefined
    if (!row) return null
    // 스키마 진화 방어: 구버전 스냅샷에 없는 필드(directives 등)는 기본값으로 채운다
    return { ...emptyAnalysis(), ...(JSON.parse(row.payload) as Partial<AnalysisState>) }
  },

  // ---- documents ----
  insertDocument(doc: GeneratedDoc): void {
    getDb()
      .prepare(
        `INSERT INTO documents (id, meeting_id, kind, title, content_md, model, created_at, exported_path)
         VALUES (@id, @meetingId, @kind, @title, @contentMd, @model, @createdAt, @exportedPath)`
      )
      .run(doc)
  },

  getDocument(id: string): GeneratedDoc | undefined {
    return getDb()
      .prepare(
        `SELECT id, meeting_id AS meetingId, kind, title, content_md AS contentMd, model,
                created_at AS createdAt, exported_path AS exportedPath
         FROM documents WHERE id = ?`
      )
      .get(id) as GeneratedDoc | undefined
  },

  getDocuments(meetingId: string): GeneratedDoc[] {
    return getDb()
      .prepare(
        `SELECT id, meeting_id AS meetingId, kind, title, content_md AS contentMd, model,
                created_at AS createdAt, exported_path AS exportedPath
         FROM documents WHERE meeting_id = ? ORDER BY created_at ASC`
      )
      .all(meetingId) as GeneratedDoc[]
  },

  setDocExported(id: string, path: string): void {
    getDb().prepare('UPDATE documents SET exported_path = ? WHERE id = ?').run(path, id)
  },

  deleteDocument(id: string): void {
    getDb().prepare('DELETE FROM documents WHERE id = ?').run(id)
  }
}

function cryptoId(): string {
  return globalThis.crypto.randomUUID()
}

export type DocKindAlias = DocKind
