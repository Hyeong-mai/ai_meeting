import { describe, it, expect } from 'vitest'
import { emptyAnalysis } from '@shared/types'
import { normalizeAnalysis, capAnalysis, ANALYSIS_CAPS } from './normalize'

describe('normalizeAnalysis', () => {
  it('정상 tool_use 입력을 AnalysisState 로 변환한다', () => {
    const prev = emptyAnalysis()
    const out = normalizeAnalysis(
      {
        keywords: ['STT', '기획'],
        topics: ['음성인식'],
        actionItems: [{ text: '조사', owner: '김대리', due: null }],
        directives: [{ text: '배포 준비', domain: '개발', owner: null, due: null }],
        decisions: ['Electron 채택'],
        questions: [],
        runningSummary: '요약'
      },
      prev
    )
    expect(out.keywords).toEqual(['STT', '기획'])
    expect(out.actionItems[0].owner).toBe('김대리')
    expect(out.directives[0].domain).toBe('개발')
  })

  it('알 수 없는 domain 은 기타 로 강등한다', () => {
    const out = normalizeAnalysis(
      { directives: [{ text: 'x', domain: '해킹', owner: null, due: null }] },
      emptyAnalysis()
    )
    expect(out.directives[0].domain).toBe('기타')
  })

  it('필드 결손 시 이전 상태를 유지한다', () => {
    const prev = { ...emptyAnalysis(), decisions: ['기존 결정'], runningSummary: '기존 요약' }
    const out = normalizeAnalysis({ keywords: ['a'] }, prev)
    expect(out.decisions).toEqual([])
    expect(out.actionItems).toEqual(prev.actionItems)
    expect(out.runningSummary).toBe('기존 요약')
  })

  it('text 없는 항목은 걸러낸다', () => {
    const out = normalizeAnalysis({ actionItems: [{ text: '', owner: null, due: null }, { text: 'ok', owner: null, due: null }] }, emptyAnalysis())
    expect(out.actionItems).toHaveLength(1)
  })
})

describe('capAnalysis (Audit D-3 — state 무한 성장 방지)', () => {
  it('상한 초과 시 최신(tail)을 유지한다', () => {
    const st = { ...emptyAnalysis(), decisions: Array.from({ length: 100 }, (_, i) => `d${i}`) }
    const out = capAnalysis(st)
    expect(out.decisions).toHaveLength(ANALYSIS_CAPS.decisions)
    expect(out.decisions[out.decisions.length - 1]).toBe('d99')
    expect(out.decisions[0]).toBe(`d${100 - ANALYSIS_CAPS.decisions}`)
  })

  it('긴 텍스트를 자른다', () => {
    const st = { ...emptyAnalysis(), runningSummary: 'x'.repeat(5000), topics: ['y'.repeat(5000)] }
    const out = capAnalysis(st)
    expect(out.runningSummary.length).toBeLessThanOrEqual(ANALYSIS_CAPS.summaryChars)
    expect(out.topics[0].length).toBeLessThanOrEqual(ANALYSIS_CAPS.itemChars)
  })

  it('상한 이하는 그대로 통과한다', () => {
    const st = { ...emptyAnalysis(), keywords: ['a', 'b'] }
    expect(capAnalysis(st).keywords).toEqual(['a', 'b'])
  })
})
