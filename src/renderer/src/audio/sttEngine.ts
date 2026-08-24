import type { AudioSource } from '@shared/types'

// 로컬 STT 엔진 (D-009): 마이크(+옵션 시스템오디오 loopback 믹스) → 에너지(RMS) VAD 분절
// → Whisper(ONNX) 전사. 추론은 Web Worker(sttWorker)에서 돈다(Audit P1 — 메인스레드 비블로킹).
// 오디오는 renderer 를 벗어나지 않는다(전사 텍스트만 IPC).
// onAudioChunk: 녹음용 연속 16k PCM 탭(무음 포함) — ~1초 배칭으로 main 의 WavWriter 에 push(Audit D-2).

export type SttPhase = 'idle' | 'loading-model' | 'listening' | 'speaking' | 'transcribing' | 'paused' | 'error'
export interface SttStatus {
  phase: SttPhase
  progress?: number // 0~1 (모델 로딩)
  message?: string
}
export interface SttSegment {
  text: string
  startMs: number
  endMs: number
}

export const DEFAULT_WHISPER_MODEL = 'Xenova/whisper-base'
const TARGET_SR = 16000
// 에너지 VAD 기본 임계 — 적응형 노이즈 플로어가 환경에 맞춰 끌어올린다
const START_RMS = 0.015
const STOP_RMS = 0.008
const SILENCE_MS = 700
const MIN_SPEECH_MS = 400
const MAX_SEG_MS = 14000
/** 발화 시작 직전 프리롤(첫 음절 유실 방지) — 최근 N 청크(~130ms) 유지 */
const PRE_ROLL_CHUNKS = 3
/** 부분자막(라이브 미리보기) 최소 간격 — 발화가 이보다 길게 이어지면 중간 전사를 흘린다 */
const PARTIAL_EVERY_MS = 3000
/** 녹음 배칭 — 이만큼 모아 한 번에 IPC (16000 샘플 = 1초) */
const REC_BATCH_SAMPLES = 16000

// AudioWorklet 프로세서(인라인) — 채널0 을 ~2048 샘플씩 모아 메인스레드로 post.
const WORKLET_SRC = `
class PCMWorklet extends AudioWorkletProcessor {
  constructor() { super(); this._buf = []; this._n = 0; this._target = 2048 }
  process(inputs) {
    const ch = inputs[0] && inputs[0][0]
    if (ch && ch.length) {
      this._buf.push(ch.slice(0)); this._n += ch.length
      if (this._n >= this._target) {
        const out = new Float32Array(this._n); let o = 0
        for (const b of this._buf) { out.set(b, o); o += b.length }
        this.port.postMessage(out, [out.buffer])
        this._buf = []; this._n = 0
      }
    }
    return true
  }
}
registerProcessor('pcm-worklet', PCMWorklet)
`

export class SttEngine {
  private onSegment: (seg: SttSegment) => void | Promise<void>
  private onStatus: (s: SttStatus) => void
  /** 녹음용 연속 16k mono PCM 탭(옵션) — 무음 포함, ~1초 배칭 */
  onAudioChunk: ((pcm: Int16Array) => void) | null = null
  /** 실측 마이크 레벨(0~1, ~100ms 스로틀) — 레벨미터 실배선(Audit R-1) */
  onLevel: ((level: number) => void) | null = null
  /** 발화 중 라이브 부분자막(Audit R-2) — 확정 시 transcript.final 이 대체 */
  onPartial: ((text: string) => void) | null = null

  private readonly model: string
  private worker: Worker | null = null
  private nextReqId = 1
  private pending = new Map<number, { resolve: (text: string) => void; reject: (e: Error) => void }>()
  private pendingCount = 0

  private ctx: AudioContext | null = null
  private stream: MediaStream | null = null
  private systemStream: MediaStream | null = null
  private node: AudioWorkletNode | null = null
  private workletUrl: string | null = null
  private startTime = 0
  private running = false
  private paused = false
  /** start() 진행 중 stop() 이 요청됐음 — 자원 획득을 중단/회수한다(리뷰 확정: 마이크 누수 방지) */
  private stopped = false

  // 분절 상태
  private speaking = false
  private frames: Float32Array[] = []
  private preRoll: Float32Array[] = []
  private speechMs = 0
  private silenceMs = 0
  private segStartMs = 0
  private lastPartialAt = 0
  private queue: Promise<void> = Promise.resolve()

  // 적응형 노이즈 플로어 (비발화 구간 RMS 의 EMA)
  private noiseEma = 0.003
  private lastLevelAt = 0

  // 녹음 배칭 버퍼
  private recBuf: Int16Array[] = []
  private recSamples = 0

  // 프롬프트 바이어싱 용어집 (D-010 #1, 실험) — 분석 키워드를 되먹인다
  private glossary = ''

  constructor(
    onSegment: (seg: SttSegment) => void | Promise<void>,
    onStatus: (s: SttStatus) => void,
    opts?: { model?: string }
  ) {
    this.onSegment = onSegment
    this.onStatus = onStatus
    this.model = opts?.model || DEFAULT_WHISPER_MODEL
  }

  /** 실시간 분석 키워드를 Whisper 디코딩에 되먹인다 (짧게 유지 — 과바이어싱은 환각 위험) */
  setGlossary(terms: string[]): void {
    this.glossary = terms.slice(0, 12).join(', ').slice(0, 200)
  }

  async start(source: AudioSource = 'mic'): Promise<void> {
    this.onStatus({ phase: 'loading-model', progress: 0, message: `모델 로딩(${this.model})…` })
    await this.loadModel()
    if (this.stopped) return // start 진행 중 stop 됨 — 마이크 획득 전 중단

    const stream = await navigator.mediaDevices.getUserMedia({
      audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true }
    })
    if (this.stopped) {
      // stop() 이 이미 지나갔음 — 방금 얻은 마이크를 즉시 회수(누수 방지)
      stream.getTracks().forEach((t) => t.stop())
      return
    }
    this.stream = stream

    // 시스템 오디오(온라인 회의 상대방 목소리) — main 의 setDisplayMediaRequestHandler 가 loopback 승인.
    // 실패해도 마이크만으로 계속(§5). video 트랙은 즉시 stop(화면은 쓰지 않음).
    if (source === 'mic+system') {
      try {
        const sys = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true })
        sys.getVideoTracks().forEach((t) => t.stop())
        if (this.stopped) {
          sys.getTracks().forEach((t) => t.stop())
          stream.getTracks().forEach((t) => t.stop())
          this.stream = null
          return
        }
        if (sys.getAudioTracks().length) this.systemStream = sys
        else sys.getTracks().forEach((t) => t.stop())
      } catch (e) {
        // 아직 그래프 구성 전 — 상태를 listening 으로 오보하지 않고 메시지만 전달(Audit)
        this.onStatus({ phase: 'loading-model', message: `시스템 오디오 실패 — 마이크만 사용: ${String(e)}` })
      }
    }

    this.ctx = new AudioContext()
    const blob = new Blob([WORKLET_SRC], { type: 'application/javascript' })
    this.workletUrl = URL.createObjectURL(blob)
    await this.ctx.audioWorklet.addModule(this.workletUrl)

    this.node = new AudioWorkletNode(this.ctx, 'pcm-worklet')
    this.node.port.onmessage = (e: MessageEvent): void => this.onAudio(e.data as Float32Array)
    // 마이크(+시스템) 를 하나의 그래프로 믹스해 worklet 으로
    this.ctx.createMediaStreamSource(stream).connect(this.node)
    if (this.systemStream) this.ctx.createMediaStreamSource(this.systemStream).connect(this.node)
    // worklet 출력은 소비하지 않지만 그래프 유지를 위해 destination 에 연결(무음)
    const silent = this.ctx.createGain()
    silent.gain.value = 0
    this.node.connect(silent).connect(this.ctx.destination)

    this.startTime = Date.now()
    this.running = true
    this.paused = false
    this.resetSegment()
    this.onStatus({ phase: 'listening' })
  }

  /** 일시정지 — 캡처 그래프를 suspend(마이크 스트림은 유지). 진행 중 발화는 확정 처리. */
  async pause(): Promise<void> {
    if (!this.running || this.paused) return
    this.paused = true
    if (this.speaking) this.finalizeSegment()
    this.flushRecording()
    await this.ctx?.suspend().catch(() => {})
    this.onStatus({ phase: 'paused' })
  }

  async resume(): Promise<void> {
    if (!this.running || !this.paused) return
    this.paused = false
    await this.ctx?.resume().catch(() => {})
    this.onStatus({ phase: 'listening' })
  }

  async stop(): Promise<void> {
    this.stopped = true
    this.running = false
    if (this.speaking) this.finalizeSegment() // 남은 발화 flush(전사 큐에 적재)
    this.flushRecording()
    try {
      this.node?.disconnect()
      this.stream?.getTracks().forEach((t) => t.stop())
      this.systemStream?.getTracks().forEach((t) => t.stop())
      await this.ctx?.close()
    } catch {
      /* noop */
    }
    if (this.workletUrl) URL.revokeObjectURL(this.workletUrl)
    this.node = null
    this.stream = null
    this.systemStream = null
    this.ctx = null
    // 마지막 발화 유실 방지(리뷰 확정): 전사 큐가 완전히 배출되고 onSegment(push)까지 끝날 때까지 대기
    await this.queue.catch(() => {})
    this.worker?.terminate()
    this.worker = null
    this.pending.clear()
    this.onStatus({ phase: 'idle' })
  }

  // ---- Worker RPC ----
  private loadModel(): Promise<void> {
    return new Promise((resolve, reject) => {
      const worker = new Worker(new URL('./sttWorker.ts', import.meta.url), { type: 'module' })
      this.worker = worker
      worker.onmessage = (e: MessageEvent): void => {
        const msg = e.data as
          | { type: 'progress'; progress: number }
          | { type: 'ready'; device: string }
          | { type: 'load-error'; message: string }
          | { type: 'result'; id: number; text: string }
          | { type: 'error'; id: number; message: string }
        switch (msg.type) {
          case 'progress':
            this.onStatus({ phase: 'loading-model', progress: msg.progress })
            break
          case 'ready':
            resolve()
            break
          case 'load-error':
            reject(new Error(msg.message))
            break
          case 'result': {
            const p = this.pending.get(msg.id)
            this.pending.delete(msg.id)
            p?.resolve(msg.text)
            break
          }
          case 'error': {
            const p = this.pending.get(msg.id)
            this.pending.delete(msg.id)
            p?.reject(new Error(msg.message))
            break
          }
        }
      }
      worker.onerror = (e: ErrorEvent): void => reject(new Error(e.message))
      worker.postMessage({ type: 'load', model: this.model })
    })
  }

  /** worker 에 전사 요청 — pcm 버퍼는 transfer 로 넘긴다(복사 0) */
  private requestTranscribe(pcm16k: Float32Array): Promise<string> {
    const worker = this.worker
    if (!worker) return Promise.reject(new Error('worker 없음'))
    const id = this.nextReqId++
    this.pendingCount++
    return new Promise<string>((resolve, reject) => {
      this.pending.set(id, { resolve, reject })
      worker.postMessage({ type: 'transcribe', id, pcm: pcm16k, glossary: this.glossary || undefined }, [
        pcm16k.buffer
      ])
    }).finally(() => {
      this.pendingCount--
    })
  }

  // ---- 캡처 콜백 (메인스레드 — 가볍게 유지) ----
  private onAudio(chunk: Float32Array): void {
    if (!this.running || this.paused || !this.ctx) return
    // 녹음 탭: VAD 와 무관하게 전체 오디오(무음 포함)를 16k Int16 로 배칭(Audit D-2)
    if (this.onAudioChunk) {
      const pcm = floatTo16(resample(chunk, this.ctx.sampleRate, TARGET_SR))
      this.recBuf.push(pcm)
      this.recSamples += pcm.length
      if (this.recSamples >= REC_BATCH_SAMPLES) this.flushRecording()
    }
    const chunkMs = (chunk.length / this.ctx.sampleRate) * 1000
    let sum = 0
    for (let i = 0; i < chunk.length; i++) sum += chunk[i] * chunk[i]
    const rms = Math.sqrt(sum / chunk.length)

    // 실측 레벨미터 (Audit R-1) — 100ms 스로틀
    if (this.onLevel) {
      const now = Date.now()
      if (now - this.lastLevelAt >= 100) {
        this.lastLevelAt = now
        this.onLevel(Math.min(1, rms * 8))
      }
    }

    // 적응형 임계 — 비발화 RMS 의 EMA 로 환경 노이즈에 맞춘다
    const startThresh = Math.max(START_RMS, this.noiseEma * 3)
    const stopThresh = Math.max(STOP_RMS, this.noiseEma * 1.5)

    if (!this.speaking) {
      this.noiseEma = this.noiseEma * 0.95 + rms * 0.05
      if (rms > startThresh) {
        this.speaking = true
        // 프리롤 포함 — 임계 도달 직전 오디오를 붙여 첫 음절 유실 방지(Audit)
        this.segStartMs = Date.now() - this.startTime - PRE_ROLL_CHUNKS * chunkMs
        this.frames = [...this.preRoll, chunk]
        this.speechMs = chunkMs * (1 + this.preRoll.length)
        this.silenceMs = 0
        this.lastPartialAt = Date.now()
        this.onStatus({ phase: 'speaking' })
      } else {
        this.preRoll.push(chunk)
        if (this.preRoll.length > PRE_ROLL_CHUNKS) this.preRoll.shift()
      }
      return
    }

    // 발화 중
    this.frames.push(chunk)
    this.speechMs += chunkMs
    this.silenceMs = rms < stopThresh ? this.silenceMs + chunkMs : 0
    if (this.silenceMs >= SILENCE_MS || this.speechMs >= MAX_SEG_MS) {
      this.finalizeSegment()
      return
    }
    // 부분자막(Audit R-2): 발화가 길게 이어지면 중간 스냅샷을 전사해 라이브로 보여준다.
    // 전사 슬롯이 비어 있을 때만(확정 전사를 밀어내지 않게).
    if (this.onPartial && Date.now() - this.lastPartialAt >= PARTIAL_EVERY_MS && this.pendingCount === 0) {
      this.lastPartialAt = Date.now()
      const snapshot = resample(concat(this.frames), this.ctx.sampleRate, TARGET_SR)
      void this.requestTranscribe(snapshot)
        .then((text) => {
          if (this.running && this.speaking && text) this.onPartial?.(text)
        })
        .catch(() => {})
    }
  }

  private flushRecording(): void {
    if (!this.onAudioChunk || this.recSamples === 0) return
    const merged = new Int16Array(this.recSamples)
    let o = 0
    for (const b of this.recBuf) {
      merged.set(b, o)
      o += b.length
    }
    this.recBuf = []
    this.recSamples = 0
    this.onAudioChunk(merged)
  }

  private finalizeSegment(): void {
    const frames = this.frames
    const speechMs = this.speechMs
    const segStart = Math.max(0, this.segStartMs)
    const segEnd = Date.now() - this.startTime
    this.resetSegment()
    if (!this.ctx) return
    // 실제 발화가 너무 짧으면 버림
    if (speechMs - SILENCE_MS < MIN_SPEECH_MS) {
      if (this.running && !this.paused) this.onStatus({ phase: 'listening' })
      return
    }
    const merged = concat(frames)
    const pcm16k = resample(merged, this.ctx.sampleRate, TARGET_SR)
    // 전사는 직렬화(겹치지 않게). 오디오 콜백을 막지 않도록 큐로.
    this.queue = this.queue.then(() => this.transcribe(pcm16k, segStart, segEnd))
  }

  private async transcribe(pcm16k: Float32Array, startMs: number, endMs: number): Promise<void> {
    if (!this.worker) return
    this.onStatus({ phase: 'transcribing' })
    try {
      const text = await this.requestTranscribe(pcm16k)
      if (text) await this.onSegment({ text, startMs, endMs }) // push 완료까지 큐가 대기(종료 시 유실 방지)
    } catch (e) {
      this.onStatus({ phase: 'error', message: String(e) })
    } finally {
      if (this.running && !this.paused) this.onStatus({ phase: 'listening' })
    }
  }

  private resetSegment(): void {
    this.speaking = false
    this.frames = []
    this.preRoll = []
    this.speechMs = 0
    this.silenceMs = 0
  }
}

function concat(frames: Float32Array[]): Float32Array {
  let n = 0
  for (const f of frames) n += f.length
  const out = new Float32Array(n)
  let o = 0
  for (const f of frames) {
    out.set(f, o)
    o += f.length
  }
  return out
}

/** Float32 [-1,1] → Int16 PCM */
function floatTo16(input: Float32Array): Int16Array {
  const out = new Int16Array(input.length)
  for (let i = 0; i < input.length; i++) {
    const s = Math.max(-1, Math.min(1, input[i]))
    out[i] = s < 0 ? s * 0x8000 : s * 0x7fff
  }
  return out
}

/** 선형보간 리샘플 (srcRate → dstRate). 음성 STT 용으로 충분. */
function resample(input: Float32Array, srcRate: number, dstRate: number): Float32Array {
  if (srcRate === dstRate) return input
  const ratio = srcRate / dstRate
  const outLen = Math.floor(input.length / ratio)
  const out = new Float32Array(outLen)
  for (let i = 0; i < outLen; i++) {
    const pos = i * ratio
    const i0 = Math.floor(pos)
    const i1 = Math.min(i0 + 1, input.length - 1)
    const frac = pos - i0
    out[i] = input[i0] * (1 - frac) + input[i1] * frac
  }
  return out
}
