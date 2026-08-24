import { describe, it, expect } from 'vitest'
import { vMeetingStart, vPushSegment, vSettingValue, vSecretProvider, ValidationError } from './validate'

describe('vMeetingStart (Audit C-1)', () => {
  it('정상 입력을 통과시킨다', () => {
    expect(vMeetingStart({ source: 'mic', sttProvider: 'whisper' })).toEqual({
      title: undefined,
      source: 'mic',
      sttProvider: 'whisper'
    })
  })
  it('임의 source 를 거부한다', () => {
    expect(() => vMeetingStart({ source: 'spy-cam', sttProvider: 'mock' })).toThrow(ValidationError)
  })
  it('과대 title 을 200자로 자른다', () => {
    const out = vMeetingStart({ source: 'mic', sttProvider: 'mock', title: 'x'.repeat(999) })
    expect(out.title).toHaveLength(200)
  })
})

describe('vPushSegment', () => {
  it('음수/비정상 타임스탬프를 거부한다', () => {
    expect(() => vPushSegment({ meetingId: 'm', text: 't', startMs: -1, endMs: 2 })).toThrow(ValidationError)
    expect(() => vPushSegment({ meetingId: 'm', text: 't', startMs: NaN, endMs: 2 })).toThrow(ValidationError)
  })
  it('과대 text 를 거부한다', () => {
    expect(() => vPushSegment({ meetingId: 'm', text: 'x'.repeat(20_000), startMs: 0, endMs: 1 })).toThrow(ValidationError)
  })
})

describe('vSettingValue (Audit F-4 — 허용 키·타입만)', () => {
  it('허용되지 않은 키를 거부한다', () => {
    expect(() => vSettingValue('__proto__', 1)).toThrow(ValidationError)
    expect(() => vSettingValue('arbitraryKey', 'v')).toThrow(ValidationError)
  })
  it('analysisIntervalMs 를 5s~10min 으로 클램프한다', () => {
    expect(vSettingValue('analysisIntervalMs', 100)).toBe(5_000)
    expect(vSettingValue('analysisIntervalMs', 99_999_999)).toBe(600_000)
    expect(vSettingValue('analysisIntervalMs', 30_000)).toBe(30_000)
  })
  it('boolean 설정은 강제 캐스팅한다', () => {
    expect(vSettingValue('sttPostCorrect', 'truthy')).toBe(true)
    expect(vSettingValue('autoDocsOnStop', 0)).toBe(false)
  })
  it('llmProvider 는 mock|claude 만', () => {
    expect(() => vSettingValue('llmProvider', 'gpt')).toThrow(ValidationError)
  })
})

describe('vSecretProvider (Audit F-10)', () => {
  it('anthropic 만 허용한다', () => {
    expect(vSecretProvider({ provider: 'anthropic' })).toBe('anthropic')
    expect(() => vSecretProvider({ provider: 'evil' })).toThrow(ValidationError)
  })
})
