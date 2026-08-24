import { promises as fs } from 'fs'
import { join } from 'path'
import { app } from 'electron'
import { repo } from '../db/repository'
import { buildFrontmatter, sanitizeFilename } from './format'

/**
 * 생성물(Markdown) 내보내기 (wiki/Decisions.md D-008).
 * 기본 대상 = 문서 폴더의 meetNoteAI-exports. 실제 Obsidian 볼트 경로는 설정(exportFolder)으로 지정.
 * folder 는 main 의 설정에서만 온다 — renderer 임의 경로 금지(Audit F-2, handlers 에서 강제).
 * frontmatter 를 붙여 볼트 검색/dataview 와 정합.
 */
export async function exportDocument(docId: string, folder?: string): Promise<string> {
  const doc = repo.getDocument(docId)
  if (!doc) throw new Error(`문서 없음: ${docId}`)

  const targetDir = folder?.trim() || join(app.getPath('documents'), 'meetNoteAI-exports')
  await fs.mkdir(targetDir, { recursive: true })

  const date = new Date(doc.createdAt).toISOString().slice(0, 10)
  const fname = `${date}_${sanitizeFilename(doc.kind)}_${doc.id.slice(0, 8)}.md`
  const fullPath = join(targetDir, fname)

  const frontmatter = buildFrontmatter({
    title: doc.title,
    type: doc.kind,
    date,
    meetingId: doc.meetingId,
    model: doc.model
  })

  await fs.writeFile(fullPath, frontmatter + doc.contentMd + '\n', 'utf-8')
  repo.setDocExported(docId, fullPath)
  return fullPath
}
