import { createWriteStream, promises as fs, type WriteStream } from 'fs'
import { dirname } from 'path'

/**
 * 16kHz mono 16-bit PCM WAV 파일 기록기 (PRD MVP #6 — 회의 오디오 로컬 보관, D-005).
 * 헤더를 자리표시로 먼저 쓰고 append 하다가 close 시 RIFF/data 크기를 채운다.
 */
const SAMPLE_RATE = 16000
const HEADER_SIZE = 44

export class WavWriter {
  private stream: WriteStream | null = null
  private dataBytes = 0
  private failed = false
  private readonly path: string
  /** 스트림 write 오류(디스크 풀·권한 등) 통지 — 미구독 시 unhandled 'error' 로 main 이 크래시하므로 항상 내부 구독한다(Audit R-7) */
  onError: ((e: Error) => void) | null = null

  constructor(path: string) {
    this.path = path
  }

  async open(): Promise<void> {
    await fs.mkdir(dirname(this.path), { recursive: true })
    const stream = createWriteStream(this.path)
    stream.on('error', (e: Error) => {
      // 녹음만 중단하고 회의(자막·분석)는 계속(§5). 이후 append 는 no-op.
      this.failed = true
      this.stream = null
      this.onError?.(e)
    })
    this.stream = stream
    this.stream.write(this.header(0)) // 자리표시 헤더 — close 에서 갱신
  }

  append(pcm: Int16Array): void {
    if (!this.stream || this.failed) return
    const buf = Buffer.from(pcm.buffer, pcm.byteOffset, pcm.byteLength)
    this.stream.write(Buffer.from(buf)) // 복사(전송 버퍼 재사용 대비)
    this.dataBytes += buf.length
  }

  get hasFailed(): boolean {
    return this.failed
  }

  /** 스트림을 닫고 헤더의 크기 필드를 실측값으로 갱신. @returns 최종 파일 경로 */
  async close(): Promise<string> {
    const stream = this.stream
    this.stream = null
    if (stream && !this.failed) {
      await new Promise<void>((resolve, reject) => stream.end((e?: Error | null) => (e ? reject(e) : resolve())))
      const fh = await fs.open(this.path, 'r+')
      try {
        await fh.write(this.header(this.dataBytes), 0, HEADER_SIZE, 0)
      } finally {
        await fh.close()
      }
    }
    return this.path
  }

  get bytesWritten(): number {
    return this.dataBytes
  }

  private header(dataBytes: number): Buffer {
    const b = Buffer.alloc(HEADER_SIZE)
    const byteRate = SAMPLE_RATE * 2 // mono 16-bit
    b.write('RIFF', 0)
    b.writeUInt32LE(36 + dataBytes, 4)
    b.write('WAVE', 8)
    b.write('fmt ', 12)
    b.writeUInt32LE(16, 16) // PCM chunk size
    b.writeUInt16LE(1, 20) // PCM format
    b.writeUInt16LE(1, 22) // mono
    b.writeUInt32LE(SAMPLE_RATE, 24)
    b.writeUInt32LE(byteRate, 28)
    b.writeUInt16LE(2, 32) // block align
    b.writeUInt16LE(16, 34) // bits/sample
    b.write('data', 36)
    b.writeUInt32LE(dataBytes, 40)
    return b
  }
}
