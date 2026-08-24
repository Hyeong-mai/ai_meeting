import { join } from 'path'
import { app } from 'electron'
import Database from 'better-sqlite3'
import { runMigrations } from './migrations'
import { log } from '../log'

let db: Database.Database | null = null

export function initDb(): Database.Database {
  if (db) return db
  const file = join(app.getPath('userData'), 'meetnoteai.db')
  db = new Database(file)
  db.pragma('journal_mode = WAL')
  db.pragma('foreign_keys = ON')
  runMigrations(db)
  log.info('db', `ready at ${file}`)
  return db
}

export function getDb(): Database.Database {
  if (!db) throw new Error('DB not initialized — call initDb() first')
  return db
}

/** 앱 종료 시 WAL 체크포인트 포함 정상 종료 (Audit R-8) */
export function closeDb(): void {
  try {
    db?.close()
  } catch {
    /* 이미 닫힘 */
  }
  db = null
}
