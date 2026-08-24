---
title: Decisions
type: decision
project: meetNoteAI
updated: 2026-08-24
tags: [adr, decisions, project/meetnoteai]
---

# Decisions — meetNoteAI

> ADR(Architecture Decision Record) 로그. 되돌리기 어렵거나 근거가 필요한 결정을 기록한다.
> Ingest/Build 중 결정이 내려지면 여기에 항목을 추가한다.
> ⚠️ D-001~D-004는 2026-08-24 사용자가 결정 질문에 미응답하여 **되돌리기 쉬운 기본값**으로 채택한 것이다. 사용자 확정 시 갱신한다.

## D-001 · 데스크탑 프레임워크 = Electron + React + TS + Vite
- 날짜: 2026-08-24 · 상태: accepted (기본값, 확인 대기)
- 맥락: 데스크탑 앱. 후보 = Electron vs Tauri. 요구사항이 **오디오 캡처(마이크+시스템 오디오)·실시간 자막 UI·로컬 STT/LLM 통합**이라 웹 오디오 API와 네이티브 애드온 접근이 중요.
- 결정: **Electron + React + TypeScript + Vite(electron-vite)**.
- 근거:
  1. **시스템 오디오 loopback** — Electron `desktopCapturer`가 Windows에서 별도 드라이버 없이 시스템 오디오를 잡는다(온라인 회의 상대 목소리 캡처). Tauri는 이 부분이 더 번거롭다.
  2. **생태계·친숙도** — 사용자의 기존 스택이 RN/Expo(JS/TS)라 React 그대로 이어진다(원칙6 "일에 맞는 도구", 러닝커브 최소).
  3. **네이티브 애드온** — better-sqlite3·keytar·whisper.cpp 바인딩이 Node 애드온으로 바로 붙는다.
- 트레이드오프: 번들 용량이 크다(Tauri 대비). 개인용 MVP엔 무시 가능.
- 재검토 조건: 배포 제품화 + 용량/보안이 핵심 지표가 되면 Tauri 재평가.
- 영향: [[Architecture]], [[Memory]]

## D-002 · STT = provider 어댑터, MVP 기본 = whisper.cpp 로컬
- 날짜: 2026-08-24 · 상태: accepted (기본값, 확인 대기)
- 맥락: 실시간 한국어 STT가 앱의 심장. 후보 = 로컬 Whisper / CLOVA Speech(클라우드) / 둘 다. 정확도·비용·프라이버시가 상충.
- 결정: **`SttProvider` 인터페이스로 추상화**(원칙1 어댑터+팩토리, mock-first)하고 MVP 기본 구현은 **whisper.cpp(로컬, GGUF)**. CLOVA는 옵션 어댑터로 Future.
- 근거:
  1. **프라이버시** — 로컬이면 오디오가 PC를 떠나지 않는다(기밀 회의 수요, D-005).
  2. **비용 0** — 사용량 과금 없음.
  3. **패키징 단순** — whisper.cpp 네이티브 애드온은 Python 의존이 없다(faster-whisper 파이썬 사이드카 대비 배포 쉬움).
  4. **교체 가능** — 정확도/화자구분이 필요하면 `ClovaSpeechAdapter`로 설정만 바꿔 전환.
- 트레이드오프: whisper는 **진짜 스트리밍이 아님** → VAD 세그먼트 단위 전사 + 롤링 부분전사로 우회. 실시간 성능이 하드웨어(특히 GPU) 의존. 화자구분 없음(D-007).
- 재검토 조건: 한국어 정확도/화자구분이 MVP 필수로 승격되면 CLOVA를 기본으로.
- 영향: [[Architecture]], [[Backend]], [[Memory]]

## D-003 · LLM = Claude, provider 어댑터 · Haiku(실시간) / Sonnet·Opus(생성)
- 날짜: 2026-08-24 · 상태: accepted (기본값, 확인 대기)
- 맥락: (a) 실시간 키워드/토픽/액션 분석과 (b) 종료 시 기획안/회의록 생성 — 성격이 다르다. (a)는 자주·빠르게·싸게, (b)는 가끔·깊게.
- 결정: **`LlmProvider` 인터페이스**로 추상화하고 Claude로 구현. **실시간 분석 = Haiku**(빠르고 저렴, 구조화 JSON 출력), **문서 생성 = Sonnet 기본·Opus 심층**. Anthropic SDK.
- 근거: 실시간은 초당 비용·지연이 중요 → 소형 모델. 생성은 품질이 중요 → 대형 모델. 어댑터라 **완전 오프라인이 필요하면 로컬 LLM(Ollama 등)으로 교체**만 하면 된다(Future, 원칙1).
- 미정: 정확한 모델 ID·요금·컨텍스트 한계는 **착수 시 `claude-api` 스킬로 확인**(메모리로 답하지 말 것). 프롬프트 템플릿은 파일로 빼서 재배포 없이 수정(원칙4).
- 영향: [[Architecture]], [[Backend]], [[API]]

## D-004 · 목적 = 개인/내부용 도구 우선 (배포 제품화는 후순위)
- 날짜: 2026-08-24 · 상태: accepted (기본값, 확인 대기)
- 맥락: 후보 = 개인/내부용 vs 상용 배포. 스코프·패키징이 크게 갈린다.
- 결정: **개인/내부용 MVP 우선**. 자동 업데이트·라이선스·인증·결제·다국어는 **범위에서 제외**하고 핵심 루프(녹음→분석→기획안→내보내기)에 집중.
- 근거: "회의 종료 5분 내 쓸 만한 기획안" 가설을 가장 빨리 검증. 유용성 확인 후 제품화 판단.
- 재검토 조건: 내부 검증 통과 + 배포 수요 확인 시 별도 ADR로 제품화 범위 정의.
- 영향: [[PRD]], [[Architecture]] (§Deployment)

## D-005 · 프라이버시 = local-first, 클라우드 전송은 명시적·고지 · 비밀은 키체인
- 날짜: 2026-08-24 · 상태: accepted
- 맥락: 회의 오디오·자막은 **민감정보(PII)**. 원칙8(시크릿·PII 안전)이 이 앱에선 특히 무겁다.
- 결정:
  1. **기본 로컬 저장** — 오디오/자막/분석/문서는 로컬 SQLite+파일. 외부 자동 동기화 없음.
  2. **오디오는 로컬 STT면 PC를 안 떠난다**. CLOVA(클라우드 STT) 선택 시 오디오가, Claude 분석/생성 시 **자막 텍스트가** 전송된다 — 이 사실을 **설정/최초 사용 시 고지**하고, 기밀 회의용 **완전 오프라인 모드**(로컬 LLM)를 Future로 둔다.
  3. **API 키(Anthropic·CLOVA)는 OS 키체인(keytar) 또는 env** — 코드/깃/로그 금지. 레포에 닿으면 로테이션.
  4. **로그에 PII/자막 원문·시크릿 금지**.
- 근거: [[../Principles#8. 보안]]. 신뢰가 이 앱의 채택 조건.
- 영향: [[Architecture]], [[Backend]], [[Memory]], [[PRD]]

## D-006 · 실시간 분석 = 증분 델타 + running state (전체 자막 재전송 금지)
- 날짜: 2026-08-24 · 상태: accepted
- 맥락: 회의가 길어질수록 자막이 커진다. 매 주기마다 전체 자막을 LLM에 보내면 **비용·지연·컨텍스트**가 폭발.
- 결정: 분석은 **새로 확정된 자막 델타 + 압축된 running state(키워드/토픽/액션/요약 누적본)**만 Haiku에 보낸다. 주기는 **기본 30초 또는 N개 확정 세그먼트마다**(설정으로 조정, 원칙4), 디바운스.
- 근거: 비용/지연 선형 억제. 원칙4(설정으로 유연), 원칙5(실패해도 마지막 상태 유지).
- 열린 과제: 아주 긴 회의의 running state 압축 전략(주기적 요약 접기), 중복 키워드 병합 규칙.
- 영향: [[Backend]], [[Architecture]]

## D-007 · 화자 구분(diarization) = MVP 제외, provider 의존으로 Future
- 날짜: 2026-08-24 · 상태: accepted
- 맥락: "누가 말했는지"는 회의록 품질에 큰 가치. 그러나 whisper 경로에선 별도 모델(pyannote 등)이 필요해 복잡도·의존이 급증.
- 결정: **MVP는 단일 화자(구분 없음)**. 화자구분은 Future이며 **provider 의존** — CLOVA Speech는 내장 제공, whisper 경로는 pyannote 사이드카가 필요.
- 근거: 핵심 가설(녹음→분석→기획안)엔 화자구분이 필수 아님. 나중에 CLOVA 어댑터로 붙이면 자연히 따라온다.
- 영향: [[PRD]] (§Future), [[Backend]]

## D-008 · 생성물 볼트 내보내기 = Markdown export
- 날짜: 2026-08-24 · 상태: accepted
- 맥락: 사용자는 이 Obsidian ADW 볼트로 프로젝트를 운영한다. 생성된 기획안/회의록이 볼트로 흘러들면 워크플로가 닫힌다.
- 결정: 생성물을 **Markdown 파일로 export**(기본 대상 = 이 볼트의 지정 폴더, 설정 가능). frontmatter 포함(회의 제목·날짜·태그)으로 볼트 검색/dataview와 정합.
- 근거: 사용자 기존 워크플로와의 결합. 락인 없는 개방 포맷.
- 열린 과제: 내보내기 폴더 컨벤션(예: `sources/` vs 별도 `meetings/`), 파일명 규칙(→ `isens-file-naming` 스킬 참고 여지).
- 영향: [[Backend]], [[Frontend]], [[PRD]]

## D-009 · 로컬 STT 구현 = Transformers.js(Whisper ONNX) in renderer (whisper.cpp 대체)
- 날짜: 2026-08-24 · 상태: accepted · **D-002 의 "구현=whisper.cpp in main" 세부를 대체**(계약 `SttProvider` 는 유지)
- 맥락: P2 착수. D-002 는 로컬 STT 기본을 whisper.cpp 로 잡았으나, **개발 머신에 C++/Python 빌드 툴체인이 없다**([[dev-machine-build-env]] 상황과 동일 — better-sqlite3 컴파일도 막혔음). whisper.cpp 계열 네이티브 애드온은 소스 컴파일이 필요해 설치 자체가 막힌다.
- 결정: 로컬 STT를 **Transformers.js(`@huggingface/transformers` v4, Whisper ONNX)** 로 구현하고, **renderer(Chromium)** 에서 돌린다. onnxruntime-web(WASM, 가능하면 WebGPU)라 **네이티브 컴파일 0**.
  - **위치 이동**: 오디오 캡처(getUserMedia)+VAD+전사를 renderer 에서 수행 → 확정 자막 텍스트만 IPC `transcript.push` 로 main 에 보냄. main 은 저장+분석(기존 흐름). **오디오·STT가 renderer 에 갇혀 PC를 안 떠난다**(D-005 프라이버시 강화).
  - **GPU 미상 대응**: WebGPU 가용 시 가속, 아니면 WASM 폴백 — 사용자 GPU 질문 미응답 상태에서도 자동 동작.
  - 모델 기본 `Xenova/whisper-base`(다국어, 설정 가능), 첫 실행 시 HF CDN 에서 다운로드·캐시. 언어 ko.
  - **VAD**: P2 는 경량 **에너지(RMS) 기반 무음 분절**(추가 네이티브/ONNX 의존 회피). Silero VAD(정확도↑)는 Future.
- 근거: 이 머신에서 **컴파일 없이 실제로 도는** 유일하게 확실한 로컬 STT 경로. 계약(`SttProvider`)을 안 바꿔서 CLOVA(클라우드, main-side)·whisper.cpp(툴체인 생기면) 는 여전히 어댑터로 추가 가능(원칙1).
- 트레이드오프: WASM 은 네이티브/GPU보다 느림(base 모델 세그먼트당 수백ms~수초, renderer 메인스레드 blocking) → Future 에 Web Worker 이전(P5). whisper 는 스트리밍이 아니라 **VAD 세그먼트 단위 확정 자막**(부분자막 P2 생략).
- 영향: [[Architecture]], [[Backend]], [[Frontend]], [[API]], [[Decisions]] D-002·D-005
- 관련: [[Memory]], [[dev-machine-build-env]]

## D-010 · STT 정합성 향상 = 키워드/맥락 활용 (프롬프트 바이어싱 + LLM 후보정)
- 날짜: 2026-08-24 · 상태: accepted(방향) · 사용자 제안("키워드 추출해 맥락 유추로 정합성 올릴 수 있나?") — **맞다. 채택.**
- 맥락: base Whisper 는 한국어 도메인 용어·고유명사·영어 약어(예: "STT", 제품명)에서 약하다. 회의에서 반복되는 어휘를 STT에 되먹이면 인식율이 오른다.
- 결정: 두 층위로 적용한다(효과·비용 다름).
  1. **Whisper 프롬프트 바이어싱**(디코딩 시점): 실시간 추출 키워드/용어집을 Whisper 프롬프트(initial_prompt/prefix)로 넣어 그 어휘 쪽으로 디코딩을 유도. **회의가 진행되며 확립된 어휘를 다음 세그먼트 인식에 되먹이는 루프**. 상한(~224토큰)·과바이어싱 시 환각 위험 → 짧은 용어집으로. ⚠️ transformers.js 파이프라인의 프롬프트 지원은 openai-whisper(파이썬)보다 제한적·까다로움 → 중간 난이도·중간 효과.
  2. **LLM 후보정**(맥락 시점, **우리 구조에 최적**): Whisper 원문 + 누적 키워드 + 직전 자막을 Claude 에 주고 **명백한 오인식만 교정**(동음이의·붙음/끊김·용어 표준화). 맥락 이해는 LLM 강점이라 정합성 이득이 크고, P3(Claude) 레이어에 자연스럽게 얹힌다. 비용/지연↑, "맞은 걸 고치는" 위험 → "확실한 오류만, 의미 보존" 프롬프트로 제어. 최종 자막/배치 단위로.
- **우선순위·근거**: 정합성 기여 큰 순서 = (a) **모델 크기**(base→small→medium, 한국어 최대 레버) → (b) **깨끗한 VAD 분절**(Silero) → (c) **LLM 후보정(#2)** → (d) **프롬프트 바이어싱(#1)**. 사용자 아이디어(#1·#2)는 유효하나, 베이스라인((a)(b))을 먼저 잡고 그 위에 얹는 게 순서다.
- 계획: **#2 를 P3(Claude 분석)에 통합**(cleanup 단계 추가) · **#1 은 실험 항목** · 모델 small 승격은 성능 측정 후 기본값 재검토.
- 영향: [[Backend]], [[PRD]] (§Future/정합성), [[Decisions]] D-002·D-003·D-009
- 📌 P3 반영(2026-08-24): #2(자막 후보정) 를 `ClaudeAdapter.correctSegment` + orchestrator `postCorrect` 플래그(설정 토글, **기본 off**)로 구현. #1(프롬프트 바이어싱)은 미구현(백로그).

## D-011 · 시크릿 저장 = Electron safeStorage (keytar 대체)
- 날짜: 2026-08-24 · 상태: accepted · **D-005 의 "키체인(keytar)" 세부를 대체**
- 맥락: P3 에서 Anthropic API 키 저장 필요. keytar 는 **네이티브 모듈**이라 이 머신(빌드도구 없음, [[dev-machine-build-env]])에서 설치·로드가 불안정. better-sqlite3 처럼 벽에 부딪힐 위험.
- 결정: **Electron 내장 `safeStorage`** 사용 — OS 암호화(Windows DPAPI / macOS Keychain / Linux libsecret)로 키를 암호화해 `userData/secrets.json` 에 ciphertext(base64)로 저장. **네이티브 모듈 0.** 복호화는 main 내부에서만, renderer 로 값 미노출(`secrets.set`/`secrets.has` 만 IPC 노출). 암호화 불가 환경은 세션 메모리 폴백(§5).
- 근거: 컴파일 의존 제거 + Electron 표준. keytar optionalDependency 제거.
- 영향: [[Backend]], [[Decisions]] D-005 · `src/main/secrets/secrets.ts`

## D-012 · LLM 모델 기본값 = Haiku(분석) / Opus 5(생성), 설정 가능
- 날짜: 2026-08-24 · 상태: accepted · D-003 구체화
- 맥락: claude-api 스킬 기본은 "명시 없으면 claude-opus-5". 그러나 실시간 분석은 30초 주기 고빈도라 Opus 는 지연·비용이 과하다.
- 결정: **실시간 분석 = `claude-haiku-4-5`**(저지연·저빈도비용, 단순·빈번 작업에 적합), **문서 생성 = `claude-opus-5`**(품질). 둘 다 **Settings 에서 변경 가능**(analysisModel/genModel). 사용자에게 이 기본값을 명시.
- 근거: 고빈도 백그라운드 분류에는 소형 모델이 엔지니어링상 옳음(스킬도 "단순·빈번 작업엔 저효율 모델" 권장). 생성 품질 경로는 스킬 기본(Opus 5) 준수.
- 영향: [[Backend]], `src/main/llm/index.ts`(DEFAULT_CLAUDE_MODELS), [[Decisions]] D-003

## D-013 · 안정화 — 적대적 리뷰 확정 결함 8건 수정 (샌드박스·app:// 프로토콜·CSP·경쟁조건)
- 날짜: 2026-08-24 · 상태: accepted · 멀티에이전트 적대적 리뷰(4관점→검증, 확정7·기각3) 결과 반영
- 수정 내역:
  1. **sandbox 복원**(HIGH): `sandbox:false` 제거 → Electron 기본(true). 원격 모델/WASM 을 실행하는 렌더러가 회의 PII 전량을 보유하므로 필수.
  2. **STT 엔진 시작-중-정리 누수**(HIGH): `SttEngine.stopped` 플래그 — start() 진행 중 stop() 시 모델 로딩 후/마이크 획득 직후 중단·회수. 유령 마이크 캡처 방지.
  3. **file:// 모델 재다운로드**(HIGH): 프로덕션 렌더러를 `app://`(standard·secure 커스텀 프로토콜)로 서빙 — file:// 엔 Cache Storage 가 없어 Whisper(~145MB)를 매 실행 재다운로드하던 문제 해소. 경로 탈출 가드 포함.
  4. **CSP·네비 가드**(MED): app:// HTML 응답에 CSP 주입(connect-src = self+HF CDN 만 — 자막 PII 임의 유출 차단, script-src 'wasm-unsafe-eval' blob:) + `setWindowOpenHandler` deny + `will-navigate` 앱 오리진 제한. dev 는 HMR 위해 미적용.
  5. **분석 잘림 상태 소실**(MED): `stop_reason==='max_tokens'` 면 부분 tool_use 로 누적 상태를 덮지 않고 이전 상태 유지 + max_tokens 2048→4096.
  6. **종료 시 마지막 발화 유실**(MED): 전사 큐 배출·push 완료까지 `await`(엔진 stop→queue→MeetingView stop 순서 보장), 종료 버튼 "종료 중…" 상태.
  7. **암호화 폴백 UI 오인**(LOW): `setSecret` 이 encrypted 여부 반환 → 폴백이면 "세션에만 유지" 경고 토스트.
  8. **postCorrect seq 역전**(검증누락분, 코드로 확인): `ingestChain` 프라미스 직렬화로 후보정 await 중 세그먼트 순서 보장.
- 기각(반증됨): onnx WASM CDN 의존(실제로는 로컬 번들) · permission handler 부재(Electron 기본 allow) · normalizeAnalysis 비대칭 폴백(strict 스키마가 차단).
- 영향: [[Architecture]], [[Backend]], [[Frontend]], `src/main/index.ts`·`sttEngine.ts`·`ClaudeAdapter.ts`·`MeetingOrchestrator.ts`·`secrets.ts`

## D-014 · 발화 유형 분류 — 지시형/질문형 구분 + 지시형→업무 분야 리스트업
- 날짜: 2026-08-24 · 상태: accepted · 사용자 요구: "대화의 지시문/질문형을 구분하고, 지시형이면 어느 분야 업무인지 파악해 리스트업"
- 결정: `AnalysisState` 에 **`directives: Directive[]`** 추가 — `{text, domain, owner, due}`. 분야는 **표준 9종**: `개발·디자인·기획·마케팅·영업·인사·재무·운영·기타`(`WORK_DOMAINS`).
  - **분류 규칙**: 지시형(명령·요청·"~해주세요")→directives(+분야) / 질문형(미해결)→questions / 결정("~하기로")→decisions / 회의체 합의 할 일→actionItems. directives 와 actionItems 중복 금지(시킨 것 vs 합의한 것).
  - **구현**: ClaudeAdapter strict 스키마에 directives(enum domain) 추가 + 시스템 프롬프트에 분류 규칙 명시. Mock 은 지시 마커+분야 렉시콘 휴리스틱(키 없이 데모 가능). UI 는 분석 패널 "지시사항(분야별)" 섹션(분야 색상 태그·담당·기한). 문서 생성(기획안/회의록/액션아이템)은 **분야별로 묶어** 리스트업.
  - **호환**: 구 스냅샷(directives 없음)은 `getLatestAnalysis` 에서 `emptyAnalysis()` 병합으로 방어.
- 영향: [[Backend]], [[Frontend]], [[PRD]] (Requirements #3 확장), `src/shared/types.ts`

## D-016 · STT 계약 정리 — main 팩토리는 mock 전용, whisper 는 renderer 엔진으로 확정
- 날짜: 2026-08-25 · 상태: accepted · [[Audit-2026-08-25]] A-2 (STT 이원화 데드 코드)
- 맥락: D-009 이후 실 Whisper 는 renderer `SttEngine` 인데, main `createStt` 팩토리에 whisper/clova 분기가 mock 폴백으로 남아 "실 STT 가 도는 척" 하는 오동작 위험이 있었다(도달 불가 데드 코드).
- 결정: **main-side `SttProvider` = main 에서 구동하는 provider 전용**(mock 현재, clova Future). `createStt('whisper')` 는 **명시적으로 throw** — orchestrator 는 mock 일 때만 팩토리를 호출한다. renderer `SttEngine`(Web Worker 추론)이 로컬 whisper 의 정본 구현.
- 함께: 일시정지/재개 UI 배선(엔진 `pause/resume` = AudioContext suspend/resume). ⚠️ 알려진 한계: pause 구간은 WAV 에 기록되지 않아 오디오 타임라인과 자막 startMs 가 pause 길이만큼 어긋난다(무음 패딩 없음 — 단순성 우선).
- 영향: [[Backend]], [[Frontend]], `src/main/stt/index.ts`·`src/renderer/src/audio/sttEngine.ts`

## D-017 · 저장 시 암호화(자막 DB·녹음 WAV) — 제품화 단계로 보류
- 날짜: 2026-08-25 · 상태: deferred · [[Audit-2026-08-25]] F-3
- 맥락: D-005 "기밀 회의" 목표 대비 SQLite·WAV 가 평문이다.
- 결정: **MVP 에서는 구현하지 않는다.** 근거: ① SQLCipher 등은 네이티브 컴파일 필요 — 이 개발 머신 툴체인 부재([[dev-machine-build-env]])로 빌드 불가 ② 스트리밍 WAV 의 safeStorage 암호화는 재생·탐색과 충돌 ③ 현 위협모델(개인 PC, 단일 사용자, D-004 개인용)에서 OS 계정 보호가 1차 방어.
- 재검토 조건: 배포 제품화(D-004 재검토) 또는 다중 사용자 머신 사용 시. 그때 SQLCipher(툴체인 확보 후) 또는 OS 볼륨 암호화(BitLocker) 안내 중 택일.
- 영향: [[PRD]] (§Future), [[Architecture]]

## D-018 · 패키징 = electron-builder(win dir 타깃) + 단위 테스트 = vitest(순수 모듈만)
- 날짜: 2026-08-25 · 상태: accepted · Audit T4
- 결정:
  1. **electron-builder** `--win --dir`(무설치 unpacked 폴더) 를 1차 배포 형태로. NSIS 인스톨러·아이콘은 후속(코드서명 없음 전제). `npmRebuild:false`(better-sqlite3 는 이미 electron-rebuild 완료), `asarUnpack: **/*.node`.
  2. **vitest** 단위 테스트 — 대상은 **electron 미의존 순수 모듈만**(normalize·validate·format·wavWriter). better-sqlite3 는 Electron ABI 빌드라 Node(vitest)에서 로드 불가 → DB 는 부팅 스모크로 커버. 이를 위해 순수 로직을 모듈로 분리(normalize.ts·validate.ts·format.ts).
- 영향: [[Backend]], `package.json`(build·scripts), `vitest.config.ts`

## D-015 · 녹음 저장(WAV) + 시스템 오디오 loopback + 설정 영속화 + 자동 문서 생성
- 날짜: 2026-08-25 · 상태: accepted · PRD MVP #1(오디오 소스)·#6(로컬 보관)·#8(설정) 잔여분 구현
- 결정 4건:
  1. **회의 오디오 녹음** — renderer STT 엔진의 `onAudioChunk` 탭이 **VAD 무관 연속 16k mono PCM**(무음 포함)을 `audio.push` 로 main 에 보내고, main `WavWriter` 가 `userData/recordings/<meetingId>.wav` 로 기록. 종료 시 RIFF 헤더 확정 후 `meetings.audio_path` 저장(데이터 0 이면 파일 삭제·null). 회의 삭제 시 녹음 파일도 함께 삭제. 녹음 실패해도 자막·분석은 계속(§5).
  2. **시스템 오디오(온라인 회의)** — main `session.setDisplayMediaRequestHandler` 가 `getDisplayMedia` 를 피커 없이 승인 + **`audio:'loopback'`**(Windows WASAPI, D-001). renderer 는 video 트랙 즉시 stop, 시스템 오디오를 마이크와 **한 그래프로 믹스**해 STT·녹음 공용. 홈에 소스 토글(마이크만/마이크+시스템). 실패 시 마이크만으로 계속(§5).
  3. **설정 영속화** — `userData/settings.json` (set 마다 저장, 부팅 시 로드+새 기본키 병합). electron-store 대신 직접 fs(의존 최소). API 키는 계속 safeStorage 별도(D-011).
  4. **종료 시 자동 문서 생성** — 설정 `autoDocsOnStop`(기본 off): 회의 종료 후 기획안·회의록·액션아이템 3종을 순차 자동 생성(실패 시 중단해 반복 과금 방지).
- 영향: [[Architecture]], [[Backend]], [[Frontend]], [[API]], [[Database]](audio_path 활용), [[PRD]]
