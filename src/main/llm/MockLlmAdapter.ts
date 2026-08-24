import type { AnalysisState, ActionItem, Directive, DocKind, TranscriptSegment, WorkDomain } from '@shared/types'
import type { LlmProvider } from './LlmProvider'

/**
 * P1 mock LLM — 실제 모델 없이 휴리스틱으로 분석/생성한다.
 * 목적은 "파이프라인 전체를 먼저 배선"(Principles §1). P3~P4 에서 ClaudeAdapter 로 교체.
 */

const KEYWORD_LEXICON = [
  '회의', '기획안', '키워드', '액션 아이템', '실시간', '분석', 'STT', '위스퍼', '클로바',
  '정확도', '개인정보', '로컬', '녹음', '회의록', '요약', '프로토타입', '비용', '자막',
  '내보내기', '옵시디언', '마크다운', '경쟁 서비스'
]

const DECISION_MARKERS = ['결정', '만들기로', '교체하기로', '저장합시다', '합시다', '보내죠', '가기로']
const ACTION_MARKERS = ['하기로 했', '공유하기로', '조사해 오기로', '정리해서', '준비']
const DIRECTIVE_MARKERS = ['해주세요', '해 주세요', '하세요', '부탁해요', '부탁드려요', '해줘', '진행해', '올려주세요', '보내주세요']
const OWNER_RE = /([가-힣]{2,4})(대리|과장|차장|부장|팀장|이사|님|씨)/

/** 분야 추정 렉시콘 (D-014 mock 휴리스틱) */
const DOMAIN_LEXICON: Array<[WorkDomain, string[]]> = [
  ['개발', ['개발', '코드', 'API', '서버', '배포', '버그', 'STT', '위스퍼', '데이터베이스', '앱']],
  ['디자인', ['디자인', '화면', 'UI', 'UX', '시안', '프로토타입', '아이콘']],
  ['마케팅', ['마케팅', '홍보', '광고', 'SNS', '캠페인', '콘텐츠']],
  ['영업', ['영업', '고객', '거래처', '계약', '견적']],
  ['인사', ['채용', '인사', '면접', '온보딩']],
  ['재무', ['예산', '비용', '정산', '결제', '재무', '회계']],
  ['기획', ['기획', '기획안', '요구사항', 'PRD', '로드맵', '경쟁 서비스', '조사']],
  ['운영', ['운영', '일정', '회의실', '공지']]
]

function guessDomain(line: string): WorkDomain {
  for (const [domain, words] of DOMAIN_LEXICON) {
    if (words.some((w) => line.includes(w))) return domain
  }
  return '기타'
}

export class MockLlmAdapter implements LlmProvider {
  async analyzeIncremental(delta: string, state: AnalysisState): Promise<AnalysisState> {
    const lines = delta.split('\n').map((l) => l.trim()).filter(Boolean)

    const keywords = [...state.keywords]
    for (const kw of KEYWORD_LEXICON) {
      if (delta.includes(kw) && !keywords.includes(kw)) keywords.push(kw)
    }

    const decisions = [...state.decisions]
    const questions = [...state.questions]
    const actionItems = [...state.actionItems]
    const directives = [...state.directives]

    for (const line of lines) {
      if (line.includes('?') && !questions.includes(line)) questions.push(line)

      // 발화 유형 분류(D-014): 지시형 → 분야 추정 리스트업
      if (DIRECTIVE_MARKERS.some((m) => line.includes(m))) {
        if (!directives.some((d) => d.text === line)) {
          const dir: Directive = {
            text: line,
            domain: guessDomain(line),
            owner: OWNER_RE.exec(line)?.[0] ?? null,
            due: line.includes('다음 주') ? '다음 주' : line.includes('까지') ? '(기한 언급됨)' : null
          }
          directives.push(dir)
        }
      } else if (ACTION_MARKERS.some((m) => line.includes(m))) {
        const owner = OWNER_RE.exec(line)?.[0] ?? null
        if (!actionItems.some((a) => a.text === line)) {
          const item: ActionItem = { text: line, owner, due: line.includes('다음 주') ? '다음 주' : null }
          actionItems.push(item)
        }
      } else if (DECISION_MARKERS.some((m) => line.includes(m))) {
        if (!decisions.includes(line)) decisions.push(line)
      }
    }

    const topics = deriveTopics(keywords)
    const runningSummary = topics.length
      ? `회의 노트 앱 신규 기능 기획 논의. 주요 주제: ${topics.join(', ')}. 결정 ${decisions.length}건 · 지시 ${directives.length}건 · 액션 ${actionItems.length}건 도출.`
      : state.runningSummary

    return { keywords, topics, actionItems, directives, decisions, questions, runningSummary }
  }

  async generateDocument(
    kind: DocKind,
    segments: TranscriptSegment[],
    analysis: AnalysisState,
    _onDelta?: (textSoFar: string) => void // mock 은 즉시 반환 — 스트리밍 없음
  ): Promise<string> {
    const date = new Date().toISOString().slice(0, 10)
    const bullets = (arr: string[]) => (arr.length ? arr.map((x) => `- ${x}`).join('\n') : '- (없음)')
    const actions = analysis.actionItems.length
      ? analysis.actionItems
          .map((a) => `- [ ] ${a.text}${a.owner ? ` — 담당: ${a.owner}` : ''}${a.due ? ` (기한: ${a.due})` : ''}`)
          .join('\n')
      : '- [ ] (없음)'
    // 분야별 지시사항 리스트업 (D-014)
    const byDomain = new Map<string, Directive[]>()
    for (const d of analysis.directives) {
      const arr = byDomain.get(d.domain) ?? []
      arr.push(d)
      byDomain.set(d.domain, arr)
    }
    const directivesMd = byDomain.size
      ? [...byDomain.entries()]
          .map(
            ([domain, list]) =>
              `### ${domain}\n` +
              list.map((d) => `- [ ] ${d.text}${d.owner ? ` — 담당: ${d.owner}` : ''}${d.due ? ` (기한: ${d.due})` : ''}`).join('\n')
          )
          .join('\n\n')
      : '(지시사항 없음)'
    const transcript = segments.map((s) => `> ${s.text}`).join('\n')

    if (kind === '회의록') {
      return [
        `# 회의록 — ${date}`,
        `> meetNoteAI 자동 생성 (mock)`,
        ``,
        `## 요약`,
        analysis.runningSummary || '(요약 없음)',
        ``,
        `## 핵심 키워드`,
        bullets(analysis.keywords),
        ``,
        `## 결정 사항`,
        bullets(analysis.decisions),
        ``,
        `## 분야별 지시사항`,
        directivesMd,
        ``,
        `## 액션 아이템`,
        actions,
        ``,
        `## 전체 발화`,
        transcript || '> (없음)'
      ].join('\n')
    }

    if (kind === '액션아이템') {
      return [
        `# 액션 아이템 — ${date}`,
        `> meetNoteAI 자동 생성 (mock)`,
        ``,
        `## 분야별 지시사항`,
        directivesMd,
        ``,
        `## 합의된 액션`,
        actions
      ].join('\n')
    }

    // 기획안 (기본)
    return [
      `# 기획안 — ${date}`,
      `> meetNoteAI 자동 생성 (mock). 회의 발화 기반 초안이므로 검토·보완 필요.`,
      ``,
      `## 1. 배경 / 목표`,
      analysis.runningSummary || '회의 논의를 바탕으로 한 신규 기능 기획.',
      ``,
      `## 2. 핵심 주제`,
      bullets(analysis.topics),
      ``,
      `## 3. 주요 키워드`,
      analysis.keywords.length ? analysis.keywords.map((k) => `\`${k}\``).join(' · ') : '(없음)',
      ``,
      `## 4. 결정 사항`,
      bullets(analysis.decisions),
      ``,
      `## 5. 분야별 실행 항목`,
      directivesMd,
      ``,
      `### 합의된 액션`,
      actions,
      ``,
      `## 6. 열린 질문`,
      bullets(analysis.questions),
      ``,
      `## 7. 다음 단계 (제안)`,
      `- 위 결정/액션을 담당자에게 배정하고 기한을 확정한다.`,
      `- 기획안 초안을 관련자와 리뷰 후 확정한다.`
    ].join('\n')
  }
}

function deriveTopics(keywords: string[]): string[] {
  const has = (arr: string[]) => arr.some((k) => keywords.includes(k))
  const topics: string[] = []
  if (has(['STT', '위스퍼', '클로바', '정확도'])) topics.push('STT/음성인식')
  if (has(['실시간', '분석', '키워드', '비용', '자막'])) topics.push('실시간 분석')
  if (has(['기획안', '회의록', '요약', '액션 아이템'])) topics.push('문서 자동 생성')
  if (has(['개인정보', '로컬', '녹음'])) topics.push('프라이버시/로컬 저장')
  if (has(['내보내기', '옵시디언', '마크다운'])) topics.push('볼트 연동')
  return topics
}
