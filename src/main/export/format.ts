// 내보내기 포맷 헬퍼 (순수 모듈 — electron 미의존, 단위 테스트 대상)

/** Windows 금지 문자 제거 — 파일명 구성요소용 */
export function sanitizeFilename(s: string): string {
  return s.replace(/[\\/:*?"<>|]/g, '_')
}

/**
 * YAML frontmatter 값 이스케이프 (Audit C-11).
 * 제목은 LLM/사용자 입력에서 오므로 개행·따옴표·선행 특수문자까지 방어한다.
 */
export function escapeYaml(s: string): string {
  const flat = s.replace(/[\r\n]+/g, ' ').trim()
  if (/^[A-Za-z0-9가-힣]/.test(flat) && !/[:#"'{}[\],&*?|>%@`]/.test(flat)) return flat
  return `"${flat.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`
}

export function buildFrontmatter(fields: Record<string, string>): string {
  const lines = ['---']
  for (const [k, v] of Object.entries(fields)) lines.push(`${k}: ${escapeYaml(v)}`)
  lines.push('tags: [meeting, meetnoteai]', '---', '')
  return lines.join('\n')
}
