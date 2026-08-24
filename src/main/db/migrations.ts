import type BetterSqlite3 from 'better-sqlite3'

/**
 * 증분 마이그레이션 (Principles §2 — 통째 재작성 금지, 쌓아 올린다).
 * 스키마 정본: wiki/Database.md. 컬럼은 snake_case 저장, SELECT 에서 camelCase 로 alias 한다.
 */
interface Migration {
  version: number
  sql: string
}

const MIGRATIONS: Migration[] = [
  {
    version: 1,
    sql: `
      CREATE TABLE meetings (
        id            TEXT PRIMARY KEY,
        title         TEXT NOT NULL,
        started_at    INTEGER NOT NULL,
        ended_at      INTEGER,
        status        TEXT NOT NULL,
        audio_path    TEXT,
        stt_provider  TEXT NOT NULL,
        lang          TEXT NOT NULL DEFAULT 'ko'
      );

      CREATE TABLE transcript_segments (
        id          TEXT PRIMARY KEY,
        meeting_id  TEXT NOT NULL REFERENCES meetings(id) ON DELETE CASCADE,
        seq         INTEGER NOT NULL,
        start_ms    INTEGER NOT NULL,
        end_ms      INTEGER NOT NULL,
        speaker     TEXT,
        text        TEXT NOT NULL
      );
      CREATE INDEX idx_segments_meeting ON transcript_segments(meeting_id, seq);

      CREATE TABLE analyses (
        id            TEXT PRIMARY KEY,
        meeting_id    TEXT NOT NULL REFERENCES meetings(id) ON DELETE CASCADE,
        created_at    INTEGER NOT NULL,
        kind          TEXT NOT NULL,
        payload_json  TEXT NOT NULL
      );
      CREATE INDEX idx_analyses_meeting ON analyses(meeting_id, created_at);

      CREATE TABLE documents (
        id            TEXT PRIMARY KEY,
        meeting_id    TEXT NOT NULL REFERENCES meetings(id) ON DELETE CASCADE,
        kind          TEXT NOT NULL,
        title         TEXT NOT NULL,
        content_md    TEXT NOT NULL,
        model         TEXT NOT NULL,
        created_at    INTEGER NOT NULL,
        exported_path TEXT
      );
      CREATE INDEX idx_documents_meeting ON documents(meeting_id, created_at);
    `
  }
]

export function runMigrations(db: BetterSqlite3.Database): void {
  db.exec(
    `CREATE TABLE IF NOT EXISTS schema_migrations (version INTEGER PRIMARY KEY, applied_at INTEGER NOT NULL)`
  )
  const row = db.prepare('SELECT MAX(version) AS v FROM schema_migrations').get() as { v: number | null }
  const current = row.v ?? 0

  const apply = db.transaction((pending: Migration[]) => {
    for (const m of pending) {
      db.exec(m.sql)
      db.prepare('INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?)').run(m.version, Date.now())
    }
  })

  const pending = MIGRATIONS.filter((m) => m.version > current)
  if (pending.length) apply(pending)
}
