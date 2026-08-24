---
title: Backend
type: backend
project: meetNoteAI
updated: 2026-08-24
tags: [backend, project/meetnoteai]
---

# Backend — meetNoteAI

> "백엔드" = Electron **main 프로세스**의 서비스 계층(STT·LLM 어댑터·DB·오디오·내보내기). 서버는 없다(local-first, [[Decisions]] D-004·D-005).
> 외부 의존은 어댑터+팩토리 뒤에 숨기고 **mock-first**로 배선한다(원칙1). 상세 흐름 → [[Architecture]].

## 어댑터 계약 (인터페이스)

### `SttProvider` (→ [[Decisions]] D-002)
```
interface SttProvider {
  start(session): Promise<void>
  pushAudio(pcm: Int16Array): void        // 16kHz mono
  onPartial(cb: (seg) => void): void       // 진행 중(비확정) 자막
  onFinal(cb: (seg) => void): void         // 확정 자막(start_ms,end_ms,text,speaker?)
  stop(): Promise<void>
}
```
- **MockSttAdapter** (P1): 미리 준비한 스크립트를 타이머로 흘려보내 파이프라인 전체를 먼저 검증(원칙1).
- **로컬 Whisper (P2, 기본) — renderer 에서 구동(D-009 로 변경)**: whisper.cpp(네이티브 컴파일 필요)가 이 머신 툴체인 부재로 막혀, **Transformers.js(Whisper ONNX, WASM/WebGPU)를 renderer 에서** 돌린다. renderer 가 마이크 캡처+에너지 VAD 분절+전사 → 확정 텍스트만 `transcript.push`(IPC)로 main 에 보냄. main 의 `MeetingOrchestrator.ingestExternalSegment` 가 받아 저장+분석. **오디오는 renderer 를 안 떠난다(D-005).** → 즉 P2 에서 main-side `SttProvider` 는 mock 전용, 로컬 whisper 는 renderer `audio/sttEngine.ts`.
- **ClovaSpeechAdapter** (Future, 옵션): 고정밀 한국어 + 화자구분(D-007). 클라우드라 main-side `SttProvider` 로 구현. 오디오가 네이버로 전송(D-005 고지). API 키는 키체인.
- **정합성 향상(D-010, 계획)**: 실시간 키워드를 Whisper 프롬프트로 되먹이는 바이어싱 + **Claude 후보정**(원문+맥락으로 오인식 교정) → P3 에 통합. 베이스라인 레버는 모델 크기(base→small)·VAD 품질.

### `LlmProvider` (→ [[Decisions]] D-003)
```
interface LlmProvider {
  analyzeIncremental(delta, runningState): Promise<Analysis>   // Haiku, 구조화 JSON
  generateDocument(kind, transcript, analysis): Promise<string> // Sonnet/Opus, Markdown
}
```
- **MockLlmAdapter** (P1): 델타에서 명사 추출 흉내 + 고정 템플릿 문서 → UI/저장 흐름 검증.
- **ClaudeAdapter** (P3, `src/main/llm/ClaudeAdapter.ts`): `@anthropic-ai/sdk`. 기본 모델(D-012, 설정 가능) 실시간=`claude-haiku-4-5`, 생성=`claude-opus-5`.
  - **구조화 출력**: `analyzeIncremental` 은 **strict tool use**(`record_analysis`, `tool_choice` 강제, raw JSON Schema — zod 불필요)로 `AnalysisState` JSON 을 강제. 이전 상태+델타를 병합 요청, `normalizeAnalysis` 로 방어적 정규화(키워드 ≤15).
  - **생성**: `generateDocument` = `messages.stream` + `finalMessage()`(긴 출력 timeout 회피), text 블록만 추출. 문서 종류별 system 프롬프트(`docSystemPrompt`).
  - **후보정(D-010, 옵션)**: `correctSegment` — Haiku 로 오인식만 교정, 실패 시 원문 유지.
  - **프롬프트 모듈**: `src/main/llm/prompts.ts`(§4 설정으로 유연) — godofprompt.ai 기법 조합(전문가 역할·Task→Context→Output·출력형식 명세·증거기반·아이젠하워 우선순위·SMART). 분석 루브릭(D-014 분류 규칙)·문서 3종 형식·후보정 지침이 여기에.
  - **키**: `getSecret('anthropic')`(safeStorage, D-011) 를 호출 시점에 읽어 클라이언트 캐시(키 변경 시 재생성). 없으면 `LlmError('NO_API_KEY')`.
  - **견고성**(원칙5): SDK `maxRetries:3`(429/5xx/네트워크 자동 재시도) + `mapError` 로 `AuthenticationError`→INVALID_API_KEY 등 친화 메시지. 분석 실패 시 **마지막 양호 상태 유지**, 녹음·자막 계속.
  - 모델 ID·SDK 사용법은 `claude-api` 스킬로 확인함(메모리 아님).

## 서비스 / 파이프라인

### MeetingOrchestrator
- `meeting.start` → 세션 생성(DB) + WAV writer open + SttProvider.start + 분석 타이머 시작.
- 오디오 청크(IPC) → SttProvider.pushAudio + WAV append.
- STT final 세그먼트 → DB(`transcript_segments`) + renderer로 `transcript` 이벤트.
- **분석 타이머**(D-006): 30초/N세그먼트마다 확정 델타 + running state → LlmProvider.analyzeIncremental → DB(`analyses`) + renderer로 `analysis` 이벤트. 디바운스.
- `doc.generate(kind)` → 전체 자막+누적 분석 → generateDocument → DB(`documents`) + renderer.
- `meeting.stop` → SttProvider.stop + WAV close + (옵션) 자동 기획안·회의록 생성.

### DocumentService
- 생성물 종류: **기획안 · 회의록 요약 · 액션아이템**(MVP, [[PRD]]). 프롬프트 템플릿은 `renderer/prompts/*.md` 파일(설정으로 유연, 원칙4).
- 생성 후 [[Frontend]] 뷰어에서 편집 → `doc.export`로 Markdown 내보내기(D-008).

### StorageRepository (better-sqlite3, 명시적 SQL — 원칙3)
- 준비된 statement로 CRUD. 스키마·마이그레이션 → [[Database]]. 증분 마이그레이션(원칙2).

### SecretsService (Electron safeStorage — D-011)
- Anthropic·CLOVA 키를 **safeStorage 로 OS 암호화** 후 `userData/secrets.json` 에 ciphertext 저장(네이티브 모듈 불필요, keytar 대체). main 만 복호화, renderer 는 `secrets.set`/`secrets.has` 만(값 미반환). 원칙8·D-005.

### Exporter
- 생성물 → frontmatter 붙인 `.md`로 볼트/지정 폴더 기록(D-008).

## 테스트 (원칙9 — 아프면 테스트)
- **반드시**: DB 마이그레이션·repository, 분석 델타/running state 병합 로직, LlmProvider 견고성(재시도/폴백), Exporter frontmatter.
- **스킵 OK**: UI 글루, 단순 IPC 패스스루.
- **mock 어댑터에 대고 도메인 로직 유닛테스트**(원칙1·9). 경계엔 zod 스키마 검증.

## Related
- [[Architecture]]
- [[API]] (IPC 채널)
- [[Database]]
- [[Decisions]]

## 2026-08-25 고도화 반영 ([[Audit-2026-08-25]] T0~T4)
- **STT 계약 확정(D-016)**: main `createStt` 는 mock 전용 — whisper/clova 인자는 throw(데드 폴백 제거). 로컬 whisper 정본 = renderer `sttEngine`(추론은 **Web Worker** `sttWorker.ts` — 메인스레드 비블로킹).
- **orchestrator**:
  - 분석 재진입 가드 + 실패 델타 재큐잉(다음 주기 재시도) + `capAnalysis` 상한(state 무한 성장 차단, `llm/normalize.ts`).
  - 후보정(D-010) **비차단화** — 원문 즉시 저장·표시 후 백그라운드 교정 → `transcript.updated` 로 교체. 교정 호출은 직렬 체인.
  - 문서 model 라벨은 main 이 기록(provider=claude 면 genModel), 생성 스트리밍을 `doc.progress` 로 300ms 스로틀 중계.
  - `analysisIntervalMs` 설정 실반영(기본 30s, mock 회의는 6s 캡), 진행 중 회의 삭제 시 선(先)종료, `before-quit` 정리 + 부팅 시 고아 회의 복구.
- **WavWriter**: 스트림 error 구독(디스크 풀 → 이벤트로 강등, 크래시 방지). 실패 시 append no-op·경로 미저장.
- **IPC 경계**: 전 채널 입력 검증(`ipc/validate.ts`) · 에러 코드 보존(NO_API_KEY 등) · settings 키 화이트리스트 · audio.push 2MB 상한 · secrets provider 화이트리스트 · **내보내기 폴더는 main 설정만**(renderer 경로 지정 불가).
- **ClaudeAdapter**: 프롬프트 캐싱(`cache_control: ephemeral` — 분석·생성 시스템 프롬프트), 생성 `onDelta` 스트리밍 콜백.
- **app:// 프로토콜**: `audio/<meetingId>` 녹음 재생 라우트(DB audio_path + recordings 내부만), 경로 탈출 가드에 구분자 포함, CSP `media-src 'self'`.
- **설정 저장 원자화**(tmp+rename) · 구조화 로거 `log.ts`(PII 금지 규칙).
- **테스트(D-018)**: vitest 25건 — normalize·validate·format·wavWriter (electron 미의존 순수 모듈만).
- ⚠️ 의도적 보류: 저장 시 암호화(D-017) · LLM 요청 AbortSignal(회의 종료 후 in-flight 생성 취소 — 사용자 트리거 생성이라 실익 낮음, 백로그).
