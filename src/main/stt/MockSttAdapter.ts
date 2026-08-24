import type { Meeting } from '@shared/types'
import type { SttProvider, SttPartial, SttFinal } from './SttProvider'
import { CONFIG } from '../config'

/**
 * P1 mock STT — 오디오를 무시하고 스크립트를 타이머로 흘려보낸다.
 * 스크립트는 "meetNoteAI 기능 기획 회의"라, 이후 mock LLM 이 만드는 기획안이 자기참조적으로 그럴듯하다.
 * 각 줄마다 부분자막(partial) 2~3개 → 확정자막(final) 로 전개해 실시간 느낌을 낸다.
 */
const SCRIPT: string[] = [
  '자, 오늘은 회의 노트 앱 신규 기능 기획 회의를 시작하겠습니다.',
  '핵심 목표는 회의가 끝나는 순간 기획안 초안이 바로 나오게 하는 거예요.',
  '실시간으로 키워드랑 액션 아이템이 자동으로 정리되면 좋겠어요.',
  'STT는 일단 로컬 위스퍼로 가고, 정확도 이슈가 있으면 클로바로 교체하기로 하죠.',
  '개인정보가 민감하니까 녹음 파일은 기본적으로 로컬에만 저장합시다.',
  '김대리가 다음 주까지 프로토타입 화면을 정리해서 공유하기로 했습니다.',
  '박팀장님, 디자인 시안은 이번 주 금요일까지 올려주세요.',
  '이과장님은 경쟁 서비스 가격 조사를 진행해 주세요.',
  '회의록 요약이랑 기획안, 액션 아이템 세 가지를 먼저 만들기로 결정했어요.',
  '실시간 분석 주기는 30초 정도가 적당할까요?',
  '비용 때문에 전체 자막을 매번 보내지 말고 늘어난 부분만 보내죠.',
  '내보내기는 옵시디언 볼트로 마크다운이 떨어지게 합시다.',
  '다음 회의 전까지 각자 경쟁 서비스를 조사해 오기로 하죠.',
  '좋습니다, 오늘 논의한 내용 정리해서 기획안 초안 만들어 볼게요.'
]

export class MockSttAdapter implements SttProvider {
  private partialCb: (p: SttPartial) => void = () => {}
  private finalCb: (f: SttFinal) => void = () => {}
  private timers: NodeJS.Timeout[] = []
  private idx = 0
  private seq = 0
  private startTime = 0
  private running = false

  async start(_session: Meeting): Promise<void> {
    this.startTime = Date.now()
    this.running = true
    this.scheduleNext()
  }

  pushAudio(_pcm: Int16Array): void {
    // mock: 오디오 무시
  }

  onPartial(cb: (p: SttPartial) => void): void {
    this.partialCb = cb
  }

  onFinal(cb: (f: SttFinal) => void): void {
    this.finalCb = cb
  }

  async stop(): Promise<void> {
    this.running = false
    for (const t of this.timers) clearTimeout(t)
    this.timers = []
  }

  private scheduleNext(): void {
    if (!this.running) return
    const line = SCRIPT[this.idx % SCRIPT.length]
    const segStart = Date.now() - this.startTime

    // 부분자막: 어절을 누적하며 흘려보낸다
    const words = line.split(' ')
    const step = Math.max(1, Math.floor(words.length / 3))
    let acc = ''
    const partialPoints = [step, step * 2].filter((n) => n < words.length)
    partialPoints.forEach((n, i) => {
      const t = setTimeout(() => {
        if (!this.running) return
        acc = words.slice(0, n).join(' ')
        this.partialCb({ text: acc, at: Date.now() })
      }, (CONFIG.mockSttLineMs * (i + 1)) / (partialPoints.length + 1))
      this.timers.push(t)
    })

    // 확정자막
    const tFinal = setTimeout(() => {
      if (!this.running) return
      this.seq += 1
      const f: SttFinal = {
        seq: this.seq,
        startMs: segStart,
        endMs: Date.now() - this.startTime,
        speaker: null, // 화자구분 없음 (D-007)
        text: line
      }
      this.finalCb(f)
      this.idx += 1
      this.scheduleNext()
    }, CONFIG.mockSttLineMs)
    this.timers.push(tFinal)
  }
}
