import { useEffect, useState } from 'react'
import { useStore } from '../store/useStore'

interface SettingsShape {
  llmProvider?: 'mock' | 'claude'
  analysisModel?: string
  genModel?: string
  analysisIntervalMs?: number
  whisperModel?: string
  sttPostCorrect?: boolean
  autoDocsOnStop?: boolean
  exportFolder?: string
}

const GEN_MODELS = ['claude-opus-5', 'claude-sonnet-5']
const ANALYSIS_MODELS = ['claude-haiku-4-5', 'claude-sonnet-5']
const WHISPER_MODELS = [
  { id: 'Xenova/whisper-base', label: 'base (기본 — 빠름)' },
  { id: 'Xenova/whisper-small', label: 'small (정확도↑ · 느림/대용량)' }
]
const INTERVALS = [
  { ms: 10_000, label: '10초' },
  { ms: 30_000, label: '30초 (기본)' },
  { ms: 60_000, label: '60초' }
]

export function SettingsView(): JSX.Element {
  const set = useStore((s) => s.set)
  const [s, setS] = useState<SettingsShape>({})
  const [keyPresent, setKeyPresent] = useState(false)
  const [keyInput, setKeyInput] = useState('')
  const [saved, setSaved] = useState<string | null>(null)

  useEffect(() => {
    void (async () => {
      const res = await window.mnai.settings.get()
      if (res.ok) setS((res.data as SettingsShape) ?? {})
      else set({ errorMsg: res.error.message })
      const has = await window.mnai.secrets.has('anthropic')
      if (has.ok) setKeyPresent(has.data.present)
    })()
  }, [set])

  const flash = (msg: string): void => {
    setSaved(msg)
    setTimeout(() => setSaved(null), 1800)
  }

  const update = async (key: keyof SettingsShape, value: unknown): Promise<void> => {
    setS((prev) => ({ ...prev, [key]: value }))
    const res = await window.mnai.settings.set(key, value)
    if (res.ok) flash('설정 저장됨')
    else set({ errorMsg: res.error.message }) // 낙관적 반영 실패를 침묵하지 않는다(Audit)
  }

  const saveKey = async (): Promise<void> => {
    const k = keyInput.trim()
    if (!k) return
    const res = await window.mnai.secrets.set('anthropic', k)
    if (res.ok) {
      setKeyPresent(true)
      setKeyInput('')
      // encrypted=false → OS 암호화 불가 환경: 세션 메모리 폴백임을 정직하게 알린다(리뷰 확정)
      flash(res.data.encrypted ? 'API 키 저장됨 (OS 암호화)' : '⚠ API 키 저장됨 — 암호화 불가 환경: 이번 세션에만 유지(재시작 시 소멸)')
    } else {
      set({ errorMsg: res.error.message })
    }
  }

  const deleteKey = async (): Promise<void> => {
    if (!confirm('저장된 Anthropic API 키를 삭제할까요?')) return
    const res = await window.mnai.secrets.delete('anthropic')
    if (res.ok) {
      setKeyPresent(false)
      flash('API 키 삭제됨')
    } else {
      set({ errorMsg: res.error.message })
    }
  }

  const llmProvider = s.llmProvider ?? 'mock'

  return (
    <div className="settings">
      <h2>설정</h2>
      {saved && (
        <div className="saved-toast" role="status">
          {saved}
        </div>
      )}

      <section className="set-card">
        <h3>AI (LLM)</h3>
        <div className="row">
          <label id="lbl-llm">엔진</label>
          <div className="seg-group" role="group" aria-labelledby="lbl-llm">
            <button
              className={llmProvider === 'mock' ? 'seg-btn active' : 'seg-btn'}
              aria-pressed={llmProvider === 'mock'}
              onClick={() => update('llmProvider', 'mock')}
            >
              🧪 mock(무료·오프라인)
            </button>
            <button
              className={llmProvider === 'claude' ? 'seg-btn active' : 'seg-btn'}
              aria-pressed={llmProvider === 'claude'}
              onClick={() => update('llmProvider', 'claude')}
            >
              🤖 Claude
            </button>
          </div>
        </div>

        <div className="row">
          <label htmlFor="set-key">Anthropic API 키</label>
          <div className="key-box">
            <input
              id="set-key"
              type="password"
              placeholder={keyPresent ? '저장됨 (다시 입력하면 교체)' : 'sk-ant-... 붙여넣기'}
              value={keyInput}
              onChange={(e) => setKeyInput(e.target.value)}
            />
            <button className="primary" onClick={saveKey} disabled={!keyInput.trim()}>
              저장
            </button>
            {keyPresent && (
              <button className="ghost" onClick={deleteKey}>
                삭제
              </button>
            )}
            <span className={keyPresent ? 'ok' : 'muted'}>{keyPresent ? '● 설정됨' : '○ 없음'}</span>
          </div>
        </div>
        <p className="hint">
          키는 OS 암호화(safeStorage)로 로컬에만 저장되고 화면·로그에 남지 않습니다. Claude 엔진을 쓰려면 키가 필요합니다.
          <br />
          ⚠️ 채팅에 붙여넣은 키는 노출된 것으로 간주하고 <b>폐기(rotate) 후 새 키</b>를 여기에 넣으세요.
        </p>

        {llmProvider === 'claude' && (
          <>
            <div className="row">
              <label htmlFor="set-analysis-model">실시간 분석 모델</label>
              <select
                id="set-analysis-model"
                value={s.analysisModel ?? 'claude-haiku-4-5'}
                onChange={(e) => update('analysisModel', e.target.value)}
              >
                {ANALYSIS_MODELS.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
            </div>
            <div className="row">
              <label htmlFor="set-gen-model">문서 생성 모델</label>
              <select id="set-gen-model" value={s.genModel ?? 'claude-opus-5'} onChange={(e) => update('genModel', e.target.value)}>
                {GEN_MODELS.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
            </div>
            <div className="row">
              <label>자막 후보정 (D-010)</label>
              <label className="check">
                <input type="checkbox" checked={!!s.sttPostCorrect} onChange={(e) => update('sttPostCorrect', e.target.checked)} />
                Claude로 STT 오인식 교정 (백그라운드 — 자막은 즉시 표시 후 교체)
              </label>
            </div>
          </>
        )}
        <div className="row">
          <label htmlFor="set-interval">분석 주기</label>
          <select
            id="set-interval"
            value={String(s.analysisIntervalMs ?? 30_000)}
            onChange={(e) => update('analysisIntervalMs', Number(e.target.value))}
          >
            {INTERVALS.map((it) => (
              <option key={it.ms} value={String(it.ms)}>
                {it.label}
              </option>
            ))}
          </select>
        </div>
        <p className="hint">실시간 분석 호출 간격(D-006). 짧을수록 갱신이 빠르지만 Claude 비용·지연이 늘어납니다. 다음 회의부터 적용.</p>
        <div className="row">
          <label>종료 시 자동 생성</label>
          <label className="check">
            <input type="checkbox" checked={!!s.autoDocsOnStop} onChange={(e) => update('autoDocsOnStop', e.target.checked)} />
            회의 종료하면 기획안·회의록·액션아이템을 자동으로 생성
          </label>
        </div>
      </section>

      <section className="set-card">
        <h3>음성 인식 (로컬 Whisper)</h3>
        <div className="row">
          <label htmlFor="set-whisper">모델</label>
          <select id="set-whisper" value={s.whisperModel ?? 'Xenova/whisper-base'} onChange={(e) => update('whisperModel', e.target.value)}>
            {WHISPER_MODELS.map((m) => (
              <option key={m.id} value={m.id}>
                {m.label}
              </option>
            ))}
          </select>
        </div>
        <p className="hint">
          한국어 정확도가 아쉬우면 small 로 올려보세요(첫 사용 시 추가 다운로드). 다음 회의부터 적용됩니다(D-009·D-010).
        </p>
      </section>

      <section className="set-card">
        <h3>내보내기</h3>
        <div className="row">
          <label htmlFor="set-export">폴더</label>
          <input
            id="set-export"
            type="text"
            placeholder="비우면 문서\meetNoteAI-exports"
            value={s.exportFolder ?? ''}
            onChange={(e) => setS((p) => ({ ...p, exportFolder: e.target.value }))}
            onBlur={(e) => update('exportFolder', e.target.value)}
          />
        </div>
        <p className="hint">
          생성한 기획안/회의록을 Markdown으로 내보낼 기본 폴더(절대 경로). 옵시디언 볼트 경로를 넣으면 바로 쌓입니다(D-008).
        </p>
      </section>
    </div>
  )
}
