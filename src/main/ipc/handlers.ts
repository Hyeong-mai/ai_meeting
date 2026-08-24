import { readFileSync, promises as fs } from 'fs'
import { isAbsolute, join } from 'path'
import { app, ipcMain } from 'electron'
import { CMD } from '@shared/channels'
import { CONFIG } from '../config'
import { repo } from '../db/repository'
import { MeetingOrchestrator } from '../services/MeetingOrchestrator'
import { DEFAULT_CLAUDE_MODELS } from '../llm'
import { exportDocument } from '../export/exporter'
import { setSecret, hasSecret, deleteSecret } from '../secrets/secrets'
import { log } from '../log'
import {
  vMeetingStart,
  vMeetingId,
  vRename,
  vPushSegment,
  vDocGenerate,
  vDocId,
  vSecretProvider,
  vSettingValue,
  reqString,
  ValidationError
} from './validate'

type Envelope<T> = { ok: true; data: T } | { ok: false; error: { code: string; message: string } }

/** audio.push 청크 상한 — 1s 배칭(32KB) 대비 넉넉히, 무제한 수신은 차단(Audit F-8) */
const AUDIO_CHUNK_MAX_BYTES = 2 * 1024 * 1024

// 설정 스토어 — userData/settings.json 으로 영속화(재시작 시 유지). API 키는 여기 없음 — safeStorage(D-005/D-011).
const DEFAULT_SETTINGS: Record<string, unknown> = {
  sttProvider: CONFIG.defaultSttProvider,
  analysisIntervalMs: 30_000, // 실사용 기본(D-006). mock 회의는 orchestrator 가 데모 주기로 캡.
  exportFolder: '',
  llmProvider: CONFIG.defaultLlmProvider, // 'mock' | 'claude'
  analysisModel: DEFAULT_CLAUDE_MODELS.analysisModel,
  genModel: DEFAULT_CLAUDE_MODELS.genModel,
  whisperModel: 'Xenova/whisper-base', // renderer 로컬 STT 모델 (D-009, base↔small)
  sttPostCorrect: false, // D-010 자막 후보정
  autoDocsOnStop: false // 회의 종료 시 회의록·기획안·액션 자동 생성
}

function settingsFile(): string {
  return join(app.getPath('userData'), 'settings.json')
}

function loadSettings(): Record<string, unknown> {
  try {
    const saved = JSON.parse(readFileSync(settingsFile(), 'utf-8')) as Record<string, unknown>
    return { ...DEFAULT_SETTINGS, ...saved } // 새 기본키는 채우고 저장값 우선
  } catch {
    return { ...DEFAULT_SETTINGS }
  }
}

const settings: Record<string, unknown> = loadSettings()

/** 원자적 저장(Audit C-12): temp 에 쓰고 rename — 쓰기 중 크래시로 settings.json 이 깨지지 않게 */
let persisting: Promise<void> = Promise.resolve()
function persistSettings(): void {
  persisting = persisting.then(async () => {
    const file = settingsFile()
    const tmp = `${file}.tmp`
    try {
      await fs.writeFile(tmp, JSON.stringify(settings, null, 2), 'utf-8')
      await fs.rename(tmp, file)
    } catch (e) {
      log.warn('settings', `저장 실패: ${String(e)}`)
    }
  })
}

function applyLlmSettings(orch: MeetingOrchestrator): void {
  orch.configureLlm(settings.llmProvider as 'mock' | 'claude', {
    models: { analysisModel: String(settings.analysisModel), genModel: String(settings.genModel) }
  })
  orch.setPostCorrect(Boolean(settings.sttPostCorrect))
  orch.setAnalysisInterval(Number(settings.analysisIntervalMs))
}

function handle<T>(channel: string, fn: (arg: unknown) => Promise<T> | T): void {
  ipcMain.handle(channel, async (_e, arg): Promise<Envelope<T>> => {
    try {
      return { ok: true, data: await fn(arg) }
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e)
      // 에러 코드 보존(Audit C-2): LlmError(NO_API_KEY 등)·ValidationError 코드를 renderer 까지 전달해 UI 가 분기
      const code = typeof (e as { code?: unknown })?.code === 'string' ? (e as { code: string }).code : 'HANDLER_ERROR'
      log.error('ipc', `${channel} 실패 (${code}): ${message}`)
      return { ok: false, error: { code, message } }
    }
  })
}

export function registerIpc(orch: MeetingOrchestrator): void {
  handle(CMD.meetingStart, (raw) => orch.start(vMeetingStart(raw)))
  handle(CMD.meetingPause, () => orch.pause())
  handle(CMD.meetingResume, () => orch.resume())
  handle(CMD.meetingStop, () => orch.stop())
  handle(CMD.meetingList, () => repo.listMeetings())
  handle(CMD.meetingGet, (raw) => orch.getDetail(vMeetingId(raw)))
  handle(CMD.meetingDelete, async (raw) => {
    const meetingId = vMeetingId(raw)
    // 진행 중 회의를 지우면 orchestrator 잔존 상태가 FK 위반을 연쇄시킨다 → 먼저 정상 종료(Audit R-9)
    if (orch.activeMeetingId === meetingId) await orch.stop()
    // 녹음 파일도 함께 정리(사용자 명시 삭제 액션 — [[Database]] 데이터 정책)
    const meeting = repo.getMeeting(meetingId)
    repo.deleteMeeting(meetingId)
    if (meeting?.audioPath) {
      await fs.unlink(meeting.audioPath).catch(() => {})
    }
    return { meetingId }
  })
  handle(CMD.meetingRename, (raw) => {
    const { meetingId, title } = vRename(raw)
    if (!repo.getMeeting(meetingId)) throw new ValidationError(`회의 없음: ${meetingId}`)
    repo.renameMeeting(meetingId, title)
    return { meetingId, title }
  })

  handle(CMD.transcriptPush, (raw) => orch.ingestExternalSegment(vPushSegment(raw)))

  handle(CMD.docGenerate, (raw) => orch.generate(vDocGenerate(raw)))
  handle(CMD.docDelete, (raw) => {
    const docId = vDocId(raw)
    repo.deleteDocument(docId)
    return { docId }
  })
  // 내보내기 폴더는 main 의 설정만 사용 — renderer 가 임의 경로를 지정하는 벡터 제거(Audit F-2)
  handle(CMD.docExport, (raw) => {
    const docId = vDocId(raw)
    const folder = String(settings.exportFolder ?? '').trim()
    if (folder && !isAbsolute(folder)) throw new ValidationError('내보내기 폴더는 절대 경로여야 합니다 (설정에서 수정)')
    return exportDocument(docId, folder || undefined).then((path) => ({ path }))
  })

  handle(CMD.settingsGet, (key?: unknown) => {
    if (key === undefined || key === null) return settings
    return settings[reqString(key, 'key', 60)]
  })
  handle(CMD.settingsSet, (raw) => {
    const o = (raw ?? {}) as Record<string, unknown>
    const key = reqString(o.key, 'key', 60)
    const value = vSettingValue(key, o.value) // 허용 키·타입만(Audit F-4)
    settings[key] = value
    persistSettings()
    if (['llmProvider', 'analysisModel', 'genModel', 'sttPostCorrect', 'analysisIntervalMs'].includes(key)) {
      applyLlmSettings(orch)
    }
    return { key, value }
  })

  handle(CMD.secretsSet, async (raw) => {
    const o = (raw ?? {}) as Record<string, unknown>
    const provider = vSecretProvider(raw)
    const key = reqString(o.key, 'key', 500)
    const encrypted = await setSecret(provider, key)
    return { ok: true, encrypted } // encrypted=false → 세션 메모리 폴백(UI 가 경고 표시)
  })
  handle(CMD.secretsHas, async (raw) => ({ present: await hasSecret(vSecretProvider(raw)) }))
  handle(CMD.secretsDelete, async (raw) => {
    await deleteSecret(vSecretProvider(raw))
    return { deleted: true }
  })

  // 오디오 청크 (fire-and-forget) — 녹음(WAV) + main-STT(mock) 공급. renderer 가 ~1s 배칭해 보낸다(Audit D-2).
  // IPC 직렬화에 따라 Int16Array 가 Uint8Array/Buffer 로 도착할 수 있어 정규화한다. 크기 상한(Audit F-8).
  ipcMain.on(CMD.audioPush, (_e, raw: unknown) => {
    if (ArrayBuffer.isView(raw) && raw.byteLength > AUDIO_CHUNK_MAX_BYTES) return
    const pcm = toInt16(raw)
    if (pcm) orch.pushAudio(pcm)
  })

  applyLlmSettings(orch) // 초기 동기화(저장된 설정 반영)
}

function toInt16(raw: unknown): Int16Array | null {
  if (raw instanceof Int16Array) return raw
  if (ArrayBuffer.isView(raw)) {
    const v = raw as ArrayBufferView
    const copy = new Uint8Array(v.byteLength)
    copy.set(new Uint8Array(v.buffer, v.byteOffset, v.byteLength))
    return new Int16Array(copy.buffer, 0, Math.floor(copy.byteLength / 2))
  }
  return null
}
