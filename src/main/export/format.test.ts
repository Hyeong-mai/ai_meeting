import { describe, it, expect } from 'vitest'
import { sanitizeFilename, escapeYaml, buildFrontmatter } from './format'

describe('sanitizeFilename', () => {
  it('Windows 금지 문자를 치환한다', () => {
    expect(sanitizeFilename('a/b\\c:d*e?f"g<h>i|j')).toBe('a_b_c_d_e_f_g_h_i_j')
  })
})

describe('escapeYaml (Audit C-11)', () => {
  it('평범한 한국어 제목은 그대로 둔다', () => {
    expect(escapeYaml('회의록 2026-08-25')).toBe('회의록 2026-08-25')
  })
  it('콜론이 있으면 인용한다', () => {
    expect(escapeYaml('기획안: MVP')).toBe('"기획안: MVP"')
  })
  it('개행을 공백으로 접고 따옴표를 이스케이프한다', () => {
    const out = escapeYaml('제목\n"둘째 줄"')
    expect(out).not.toContain('\n')
    expect(out).toBe('"제목 \\"둘째 줄\\""')
  })
  it('선행 특수문자(하이픈 등)는 인용한다', () => {
    expect(escapeYaml('- 리스트처럼 보이는 제목')).toBe('"- 리스트처럼 보이는 제목"')
  })
})

describe('buildFrontmatter', () => {
  it('YAML frontmatter 블록을 만든다', () => {
    const fm = buildFrontmatter({ title: '기획안: X', type: '기획안' })
    expect(fm.startsWith('---\n')).toBe(true)
    expect(fm).toContain('title: "기획안: X"')
    expect(fm).toContain('tags: [meeting, meetnoteai]')
    expect(fm.trimEnd().endsWith('---')).toBe(true)
  })
})
