import { describe, it, expect } from 'vitest'
import { promises as fs } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { WavWriter } from './wavWriter'

describe('WavWriter', () => {
  it('16k mono 16bit RIFF 헤더와 데이터 크기를 정확히 기록한다', async () => {
    const path = join(tmpdir(), `mnai-test-${Date.now()}.wav`)
    const w = new WavWriter(path)
    await w.open()
    const pcm = new Int16Array(1600) // 0.1초
    pcm.fill(1234)
    w.append(pcm)
    w.append(pcm)
    expect(w.bytesWritten).toBe(1600 * 2 * 2)
    const finalPath = await w.close()
    expect(finalPath).toBe(path)

    const buf = await fs.readFile(path)
    expect(buf.toString('ascii', 0, 4)).toBe('RIFF')
    expect(buf.toString('ascii', 8, 12)).toBe('WAVE')
    expect(buf.readUInt32LE(24)).toBe(16000) // sample rate
    expect(buf.readUInt16LE(22)).toBe(1) // mono
    expect(buf.readUInt16LE(34)).toBe(16) // bits
    expect(buf.readUInt32LE(40)).toBe(6400) // data bytes
    expect(buf.readUInt32LE(4)).toBe(36 + 6400) // RIFF size
    expect(buf.length).toBe(44 + 6400)
    await fs.unlink(path)
  })

  it('open 전 append 는 no-op 이다', () => {
    const w = new WavWriter(join(tmpdir(), 'never.wav'))
    w.append(new Int16Array(100))
    expect(w.bytesWritten).toBe(0)
  })
})
