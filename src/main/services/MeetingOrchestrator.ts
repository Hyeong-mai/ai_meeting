import { randomUUID } from 'crypto'
import { promises as fs } from 'fs'
import { join } from 'path'
import { app } from 'electron'
import type {
  StartMeetingOpts,
  GenerateDocOpts,
  Meeting,
  AnalysisState,
  GeneratedDoc,
  MeetingDetail,
  LlmProviderId,
  TranscriptSegment
} from '@shared/types'
import { emptyAnalysis } from '@shared/types'
import { EVT } from '@shared/channels'
import { CONFIG } from '../config'
import { repo } from '../db/repository'
import { createStt, type SttProvider } from '../stt'
import { createLlm, DEFAULT_CLAUDE_MODELS, type LlmProvider, type LlmOptions } from '../llm'
import { capAnalysis } from '../llm/normalize'
import { WavWriter } from '../audio/wavWriter'

type Emit = (channel: string, payload: unknown) => void

/** 분석 주기 허용 범위 — 설정값이 이상해도 이 밖으로 못 나간다 */
const ANALYSIS_INTERVAL_MIN = 5_000
const ANALYSIS_INTERVAL_MAX = 600_000

/**
 * 회의 한 건의 실시간 파이프라인 조율 (wiki/Backend.md).
 * STT final → 저장 + transcript 이벤트. 주기적으로 증분 분석(D-006) → analysis 이벤트.
 * 어떤 어댑터가 실패해도 녹음/자막 흐름은 유지(Principles §5).
 */
export class MeetingOrchestrator {
  private emit: Emit
  private llm: LlmProvider
  /** 문서에 기록할 모델 라벨 — provider 가 claude 면 genModel, 아니면 'mock' (Audit R-4) */
  private llmLabel: string = 'mock'
  private stt: SttProvider | null = null
  private current: Meeting | null = null
  private analysis: AnalysisState = emptyAnalysis()
  private unanalyzed: string[] = []
  private segSeq = 0
  private analysisTimer: NodeJS.Timeout | null = null
  private statusTimer: NodeJS.Timeout | null = null
  private postCorrect = false
  private wav: WavWriter | null = null
  /** 실사용 분석 주기(D-006 기본 30s). 설정 analysisIntervalMs 로 변경(다음 회의부터 적용). */
  private analysisIntervalMs = 30_000
  private analyzing = false
  // mock=main 프로세스가 STT 구동 · 그 외(whisper 등)=renderer 로컬 STT 가 transcript.push 로 밀어넣음(D-009)

  constructor(emit: Emit) {
    this.emit = emit
    this.llm = createLlm(CONFIG.defaultLlmProvider)
  }

  /** 설정에서 LLM provider/모델이 바뀌면 호출 (mock↔claude, D-003) */
  configureLlm(provider: LlmProviderId, opts?: LlmOptions): void {
    this.llm = createLlm(provider, opts)
    this.llmLabel = provider === 'claude' ? (opts?.models?.genModel ?? DEFAULT_CLAUDE_MODELS.genModel) : 'mock'
  }

  /** STT 자막 LLM 후보정 on/off (D-010) */
  setPostCorrect(on: boolean): void {
    this.postCorrect = on
  }

  /** 설정 analysisIntervalMs 반영 (Audit R-5). 진행 중 회의에는 다음 start/resume 부터 적용. */
  setAnalysisInterval(ms: number): void {
    if (!Number.isFinite(ms)) return
    this.analysisIntervalMs = Math.min(ANALYSIS_INTERVAL_MAX, Math.max(ANALYSIS_INTERVAL_MIN, Math.round(ms)))
  }

  /** 진행 중 회의 id (없으면 null) — 삭제 가드·종료 정리에 사용(Audit R-8/R-9) */
  get activeMeetingId(): string | null {
    return this.current?.id ?? null
  }

  /** mock 데모는 짧은 주기로 갱신이 빨리 보이게, 실사용(whisper)은 설정 주기(D-006) */
  private intervalFor(): number {
    return this.current?.sttProvider === 'mock'
      ? Math.min(this.analysisIntervalMs, CONFIG.analysisIntervalMs)
      : this.analysisIntervalMs
  }

  async start(opts: StartMeetingOpts): Promise<{ meetingId: string }> {
    if (this.current) await this.stop() // 한 번에 한 회의

    const id = randomUUID()
    const now = Date.now()
    const meeting: Meeting = {
      id,
      title: opts.title?.trim() || defaultTitle(now),
      startedAt: now,
      endedAt: null,
      status: 'recording',
      audioPath: null,
      sttProvider: opts.sttProvider,
      lang: CONFIG.lang
    }
    repo.createMeeting({
      id,
      title: meeting.title,
      startedAt: now,
      status: 'recording',
      sttProvider: opts.sttProvider,
      lang: CONFIG.lang
    })
    this.current = meeting
    this.analysis = emptyAnalysis()
    this.unanalyzed = []
    this.segSeq = 0

    // mock 만 main 에서 STT 구동. whisper 등은 renderer 로컬 STT(D-009)가 transcript.push 로 밀어넣음.
    if (opts.sttProvider === 'mock') {
      this.stt = createStt(opts.sttProvider)
      this.wireStt(id)
      await this.stt.start(meeting)
    }

    // 회의 오디오 녹음 (PRD MVP #6, D-005 로컬 보관). renderer 가 audio.push 로 16k PCM 을 보낸다.
    // 실패해도 회의는 계속(§5) — 녹음 없이 자막·분석은 동작.
    try {
      const wav = new WavWriter(join(app.getPath('userData'), 'recordings', `${id}.wav`))
      // 스트림 write 오류(디스크 풀 등)는 크래시가 아니라 이벤트로(Audit R-7)
      wav.onError = (e) =>
        this.emit(EVT.error, { scope: 'audio', code: 'REC_WRITE_FAIL', message: `녹음 기록 실패(자막은 계속): ${e.message}` })
      await wav.open()
      this.wav = wav
    } catch (e) {
      this.wav = null
      this.emit(EVT.error, { scope: 'audio', code: 'REC_OPEN_FAIL', message: String(e) })
    }

    this.analysisTimer = setInterval(() => void this.runAnalysis(), this.intervalFor())
    this.statusTimer = setInterval(() => this.tickStatus(), 1000)

    return { meetingId: id }
  }

  pushAudio(pcm: Int16Array): void {
    this.stt?.pushAudio(pcm)
    if (this.current?.status === 'recording') this.wav?.append(pcm)
  }

  async pause(): Promise<void> {
    if (!this.current || this.current.status !== 'recording') return
    this.clearTimers()
    await this.stt?.stop()
    this.stt = null
    this.current.status = 'paused'
    repo.setMeetingStatus(this.current.id, 'paused')
    this.emitStatus(Date.now() - this.current.startedAt)
  }

  async resume(): Promise<void> {
    if (!this.current || this.current.status !== 'paused') return
    this.current.status = 'recording'
    repo.setMeetingStatus(this.current.id, 'recording')
    if (this.current.sttProvider === 'mock') {
      this.stt = createStt(this.current.sttProvider)
      this.wireStt(this.current.id)
      await this.stt.start(this.current)
    }
    // external(whisper): renderer 가 자체 엔진을 재개한다.
    this.analysisTimer = setInterval(() => void this.runAnalysis(), this.intervalFor())
    this.statusTimer = setInterval(() => this.tickStatus(), 1000)
    this.emitStatus(Date.now() - this.current.startedAt)
  }

  async stop(): Promise<{ meetingId: string } | null> {
    if (!this.current) return null
    const id = this.current.id
    this.clearTimers()
    await this.stt?.stop()
    this.stt = null
    // 아직 처리 중인 외부 세그먼트(ingest)와 후보정이 끝난 뒤 마지막 분석을 돌린다(Audit C-13)
    await this.ingestChain.catch(() => {})
    await this.runAnalysis() // 남은 자막 마지막 반영
    // 녹음 마감 — 데이터가 실제로 쓰였을 때만 경로 저장(마이크 미사용/실패 시 null)
    let audioPath: string | null = null
    if (this.wav) {
      try {
        const hasData = this.wav.bytesWritten > 0 && !this.wav.hasFailed
        const path = await this.wav.close()
        if (hasData) audioPath = path
        else await fs.unlink(path).catch(() => {}) // 오디오 미유입(mock 등)·기록 실패 — 빈 껍데기 정리
      } catch (e) {
        this.emit(EVT.error, { scope: 'audio', code: 'REC_CLOSE_FAIL', message: String(e) })
      }
      this.wav = null
    }
    repo.endMeeting(id, Date.now(), audioPath)
    this.current.status = 'done'
    this.emit(EVT.meetingStatus, { meetingId: id, status: 'done', elapsedMs: 0, level: -1 })
    this.current = null
    return { meetingId: id }
  }

  async generate(opts: GenerateDocOpts): Promise<GeneratedDoc> {
    const meeting = repo.getMeeting(opts.meetingId)
    if (!meeting) throw new Error(`회의 없음: ${opts.meetingId}`)
    const segments = repo.getSegments(opts.meetingId)
    const analysis =
      this.current?.id === opts.meetingId ? this.analysis : repo.getLatestAnalysis(opts.meetingId) ?? emptyAnalysis()

    // 스트리밍 미리보기(Audit D-6): 부분 본문을 300ms 스로틀로 renderer 에 중계
    let lastEmit = 0
    const onDelta = (textSoFar: string): void => {
      const now = Date.now()
      if (now - lastEmit < 300) return
      lastEmit = now
      this.emit(EVT.docProgress, { meetingId: opts.meetingId, kind: opts.kind, text: textSoFar })
    }

    const contentMd = await this.llm.generateDocument(opts.kind, segments, analysis, onDelta)
    const doc: GeneratedDoc = {
      id: randomUUID(),
      meetingId: opts.meetingId,
      kind: opts.kind,
      title: `${opts.kind} — ${meeting.title}`,
      contentMd,
      // 실제 사용한 provider/모델을 기록 — renderer 가 넘긴 값이 아니라 main 이 아는 사실(Audit R-4)
      model: opts.model ?? this.llmLabel,
      createdAt: Date.now(),
      exportedPath: null
    }
    repo.insertDocument(doc)
    // 미리보기 종료 신호(빈 텍스트) — UI 가 라이브 뷰를 닫고 확정 문서로 전환
    this.emit(EVT.docProgress, { meetingId: opts.meetingId, kind: opts.kind, text: '' })
    return doc
  }

  getDetail(meetingId: string): MeetingDetail | null {
    const meeting = repo.getMeeting(meetingId)
    if (!meeting) return null
    return {
      meeting,
      segments: repo.getSegments(meetingId),
      analysis: repo.getLatestAnalysis(meetingId) ?? emptyAnalysis(),
      documents: repo.getDocuments(meetingId)
    }
  }

  // ---- 내부 ----
  private wireStt(meetingId: string): void {
    if (!this.stt) return
    this.stt.onPartial((p) => this.emit(EVT.transcriptPartial, { meetingId, text: p.text, at: p.at }))
    this.stt.onFinal((f) => this.storeSegment(meetingId, f.startMs, f.endMs, f.speaker, f.text))
  }

  /** ingest 직렬화 체인 — 세그먼트 도착 순서/seq 보장 */
  private ingestChain: Promise<unknown> = Promise.resolve()
  /** 후보정 직렬화 체인 — Claude 호출이 병렬로 쏟아지지 않게 */
  private correctionChain: Promise<unknown> = Promise.resolve()

  /** renderer 로컬 STT(D-009)가 확정한 자막 1건 수신 → 즉시 저장(비차단) + (옵션)백그라운드 후보정. 도착 순서 보장. */
  ingestExternalSegment(input: {
    meetingId: string
    text: string
    startMs: number
    endMs: number
  }): Promise<{ seq: number }> {
    const run = this.ingestChain.then(() => this.doIngest(input))
    this.ingestChain = run.catch(() => {}) // 한 건 실패가 체인을 끊지 않게
    return run
  }

  private async doIngest(input: {
    meetingId: string
    text: string
    startMs: number
    endMs: number
  }): Promise<{ seq: number }> {
    if (!this.current || this.current.id !== input.meetingId) {
      throw new Error('진행 중인 회의와 일치하지 않는 세그먼트')
    }
    const text = input.text.trim()
    if (!text) return { seq: this.segSeq }
    // 원문을 먼저 저장·표시하고(자막 지연 0), 후보정은 백그라운드로 — 완료 시 텍스트 교체(Audit D-7)
    const seg = this.storeSegment(input.meetingId, input.startMs, input.endMs, null, text)
    if (this.postCorrect && this.llm.correctSegment) this.queueCorrection(seg)
    return { seq: seg.seq }
  }

  /** 후보정(D-010, 옵션) — 확실한 오인식만 교정. 실패는 원문 유지(§5). 직렬 실행으로 API 폭주 방지. */
  private queueCorrection(seg: TranscriptSegment): void {
    const keywords = this.analysis.keywords
    this.correctionChain = this.correctionChain
      .then(async () => {
        const corrected = (await this.llm.correctSegment!(seg.text, keywords)).trim()
        if (!corrected || corrected === seg.text) return
        const updated = { ...seg, text: corrected }
        repo.updateSegmentText(seg.id, corrected)
        this.emit(EVT.segmentUpdated, { meetingId: seg.meetingId, seg: updated })
      })
      .catch(() => {
        /* 원문 유지 */
      })
  }

  /** 확정 세그먼트 저장 공통 경로(mock·external 공용). seq 는 orchestrator 가 채번. */
  private storeSegment(
    meetingId: string,
    startMs: number,
    endMs: number,
    speaker: string | null,
    text: string
  ): TranscriptSegment {
    const seq = ++this.segSeq
    const seg: TranscriptSegment = { id: randomUUID(), meetingId, seq, startMs, endMs, speaker, text }
    try {
      repo.insertSegment(seg)
    } catch (e) {
      this.emit(EVT.error, { scope: 'db', code: 'SEGMENT_SAVE', message: String(e) })
    }
    this.unanalyzed.push(text)
    this.emit(EVT.transcriptFinal, { meetingId, seg })
    return seg
  }

  private async runAnalysis(): Promise<void> {
    // 재진입 가드(Audit C-6): 이전 분석이 주기보다 오래 걸리면 겹쳐 돌며 상태를 덮는 레이스 방지
    if (!this.current || this.analyzing || this.unanalyzed.length === 0) return
    this.analyzing = true
    const batch = this.unanalyzed
    this.unanalyzed = []
    const delta = batch.join('\n')
    const meetingId = this.current.id
    try {
      this.analysis = capAnalysis(await this.llm.analyzeIncremental(delta, this.analysis))
      repo.saveAnalysisState(meetingId, this.analysis)
      this.emit(EVT.analysisUpdate, { meetingId, state: this.analysis })
    } catch (e) {
      // 실패해도 마지막 양호 상태 유지 + 델타는 되돌려 다음 주기에 재시도(Audit C-5). 녹음/자막은 계속(§5).
      this.unanalyzed = batch.concat(this.unanalyzed)
      this.emit(EVT.error, { scope: 'llm', code: 'ANALYZE_FAIL', message: String(e) })
    } finally {
      this.analyzing = false
    }
  }

  private tickStatus(): void {
    if (!this.current) return
    const elapsedMs = Date.now() - this.current.startedAt
    // 레벨미터: whisper 모드는 renderer 가 실측 RMS 를 직접 그린다 → -1(정보 없음).
    // mock 모드만 데모용 의사 레벨을 흘린다(Audit R-1 — 가짜 값을 실측처럼 보이지 않게 분리).
    const level = this.current.sttProvider === 'mock' ? Math.random() * 0.6 + 0.2 : -1
    this.emitStatus(elapsedMs, level)
  }

  private emitStatus(elapsedMs: number, level = -1): void {
    if (!this.current) return
    this.emit(EVT.meetingStatus, {
      meetingId: this.current.id,
      status: this.current.status,
      elapsedMs,
      level
    })
  }

  private clearTimers(): void {
    if (this.analysisTimer) clearInterval(this.analysisTimer)
    if (this.statusTimer) clearInterval(this.statusTimer)
    this.analysisTimer = null
    this.statusTimer = null
  }
}

function defaultTitle(ts: number): string {
  const d = new Date(ts)
  const p = (n: number) => String(n).padStart(2, '0')
  return `회의 ${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`
}
