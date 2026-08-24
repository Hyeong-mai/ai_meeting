import { pipeline, env, type AutomaticSpeechRecognitionPipeline } from '@huggingface/transformers'

// Whisper 추론 전용 Web Worker (Audit P1 — 렌더러 메인스레드 블로킹 해소).
// 메인스레드(sttEngine)는 캡처·VAD 만 하고, 무거운 ONNX 추론은 여기서 돈다.
// 오디오는 여전히 renderer 프로세스를 벗어나지 않는다(D-005 — worker 는 같은 프로세스).

env.allowLocalModels = false // HF CDN 에서 모델 fetch (Cache Storage 에 캐시, app:// 오리진)

type InMsg =
  | { type: 'load'; model: string }
  | { type: 'transcribe'; id: number; pcm: Float32Array; glossary?: string }

type OutMsg =
  | { type: 'progress'; progress: number }
  | { type: 'ready'; device: 'webgpu' | 'wasm' }
  | { type: 'load-error'; message: string }
  | { type: 'result'; id: number; text: string }
  | { type: 'error'; id: number; message: string }

// tsconfig 가 DOM lib 기준이라(worker lib 혼용 충돌 회피) worker 전역을 좁게 캐스팅해 쓴다
const workerSelf = self as unknown as {
  postMessage(m: OutMsg): void
  onmessage: ((e: MessageEvent<InMsg>) => void) | null
}
const post = (m: OutMsg): void => workerSelf.postMessage(m)

let asr: AutomaticSpeechRecognitionPipeline | null = null
/** initial_prompt(프롬프트 바이어싱, D-010 #1)가 이 버전 파이프라인에서 거부되면 이후 생략 */
let promptSupported = true

// 모델은 여러 파일로 나눠 받으므로 파일별 loaded/total 을 합산해 전체 진행률을 낸다
const fileProgress = new Map<string, { loaded: number; total: number }>()

async function load(model: string): Promise<void> {
  fileProgress.clear()
  const opts = {
    progress_callback: (p: { status?: string; file?: string; loaded?: number; total?: number }): void => {
      if (p?.status === 'progress' && p.file && typeof p.loaded === 'number' && typeof p.total === 'number') {
        fileProgress.set(p.file, { loaded: p.loaded, total: p.total })
        let loaded = 0
        let total = 0
        for (const f of fileProgress.values()) {
          loaded += f.loaded
          total += f.total
        }
        if (total > 0) post({ type: 'progress', progress: Math.min(1, loaded / total) })
      }
    }
  }
  const hasGpu = typeof (navigator as { gpu?: unknown }).gpu !== 'undefined'
  try {
    if (!hasGpu) throw new Error('no webgpu')
    asr = (await pipeline('automatic-speech-recognition', model, {
      ...opts,
      device: 'webgpu'
    })) as AutomaticSpeechRecognitionPipeline
    post({ type: 'ready', device: 'webgpu' })
  } catch {
    // WebGPU 불가/실패 시 WASM 폴백 (§5 graceful degradation)
    asr = (await pipeline('automatic-speech-recognition', model, {
      ...opts,
      device: 'wasm'
    })) as AutomaticSpeechRecognitionPipeline
    post({ type: 'ready', device: 'wasm' })
  }
}

async function transcribe(id: number, pcm: Float32Array, glossary?: string): Promise<void> {
  if (!asr) {
    post({ type: 'error', id, message: '모델이 로드되지 않았습니다' })
    return
  }
  const base = { language: 'korean', task: 'transcribe', chunk_length_s: 30 } as Record<string, unknown>
  let out: unknown
  // 프롬프트 바이어싱(D-010 #1, 실험): 회의에서 확립된 용어집을 디코딩에 되먹인다.
  // transformers.js 의 지원이 버전에 따라 제한적이라, 거부되면 이후부터 생략하고 계속(§5).
  if (glossary && promptSupported) {
    try {
      out = await asr(pcm, { ...base, initial_prompt: glossary } as never)
    } catch {
      promptSupported = false
      out = null
    }
  }
  try {
    if (out == null) out = await asr(pcm, base as never)
    const o = out as { text?: string } | Array<{ text?: string }>
    const text = (Array.isArray(o) ? o[0]?.text : o.text)?.trim() ?? ''
    post({ type: 'result', id, text })
  } catch (e) {
    post({ type: 'error', id, message: String(e) })
  }
}

workerSelf.onmessage = (e: MessageEvent<InMsg>): void => {
  const msg = e.data
  if (msg.type === 'load') {
    void load(msg.model).catch((err) => post({ type: 'load-error', message: String(err) }))
  } else if (msg.type === 'transcribe') {
    void transcribe(msg.id, msg.pcm, msg.glossary)
  }
}
