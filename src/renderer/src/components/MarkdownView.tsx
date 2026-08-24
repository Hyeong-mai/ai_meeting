import { useMemo } from 'react'
import { marked } from 'marked'

/**
 * 생성물 Markdown 렌더러 (Audit — `<pre>` 원문 노출 대체).
 * XSS 방어: 파싱 전에 '<' 를 이스케이프해 LLM 출력의 원시 HTML 태그 주입을 차단한다
 * (마크다운 문법에는 '<' 리터럴이 필요 없고, '>' 는 인용구라 보존). CSP(script-src 'self')가 2차 방어.
 */
export function MarkdownView({ md }: { md: string }): JSX.Element {
  const html = useMemo(() => {
    const safe = md.replace(/</g, '&lt;')
    return marked.parse(safe, { async: false, breaks: true }) as string
  }, [md])
  return <div className="md md-rendered" dangerouslySetInnerHTML={{ __html: html }} />
}
