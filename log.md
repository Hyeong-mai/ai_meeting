---
title: log
type: log
project: meetNoteAI
updated: 2026-08-24
tags: [project/meetnoteai]
---

# meetNoteAI — Log

> 시간순 작업 기록. `## [YYYY-MM-DD] <op> | <요약>` 형식. LLM이 모든 Ingest/Build 후 추가.

## [2026-08-25] T0~T4 | 전면 고도화 구현 (Audit 로드맵 전체) — ADR D-016~D-018
- **T0 결함**: WavWriter error 구독(크래시 방지) · 문서 model 라벨 main 기록 · before-quit 정리+부팅 고아 복구 · 진행 중 회의 삭제 시 선종료 · 에러 배너 App 전역 승격 · 내보내기 경로 main 설정 전용.
- **T1 품질**: 레벨미터 실측 RMS 배선(mock 만 데모값) · whisper 라이브 부분자막(발화 3s+ 중간 전사) · analysisIntervalMs 실반영(기본 30s, UI 선택) · 전 IPC 입력 검증(validate.ts)+에러 코드 보존 · MeetingView 패널 분리(셀렉터, 리렌더 격리).
- **T2 성능·비용**: Whisper 추론 **Web Worker 이전**(sttWorker.ts — 렌더러 번들 339KB 로 감소) · capAnalysis 상한(state O(n²) 차단) · 프롬프트 캐싱(cache_control) · 문서 생성 스트리밍 중계(doc.progress→UI 미리보기) · 후보정 비차단(즉시 표시→transcript.updated 교체) · 녹음 PCM 1초 배칭 · 분석 재진입 가드+델타 재큐잉 · 설정 원자 저장.
- **T3 기능·접근성**: 녹음 재생(app://local/audio/<id>, recordings 내부만) · Markdown 렌더(marked, `<` 이스케이프) · 회의 제목 입력/인라인 이름변경/검색 · 문서 삭제 · API 키 삭제 · 접근성 1차(aria-live 자막·aria-pressed·:focus-visible·reduced-motion·항목 button 화) · STT 프리롤+적응 VAD · Whisper 모델 설정(base/small) · 프롬프트 바이어싱 플러밍(실험, 미지원 시 자동 생략).
- **T4 구조·배포**: STT 계약 정리(D-016 — main 팩토리 mock 전용·pause/resume UI) · 저장 암호화 보류 ADR(D-017) · **패키징**(D-018, electron-builder --dir → dist/win-unpacked/meetNoteAI.exe 301MB, asarUnpack better-sqlite3) · **vitest 25건**(normalize·validate·format·wavWriter) · 구조화 로거.
- 검증: typecheck 0 · **vitest 25/25** · build 클린 · 부팅 스모크 OK(dev out + 패키징 exe — 패키징 스모크의 GPU 캐시 에러는 동일 프로필 동시 실행 잠금 경합, 앱 결함 아님). 수동 검증 7항목은 Dashboard Review 갱신. **커밋 보류 유지.**

## [2026-08-25] audit | 전면 분석(L1) — 진행사항 + 고도화 가능 구간 → [[wiki/Audit-2026-08-25]]
- main/renderer 전 파일 병렬 분석(에이전트 2) + 문서 대조. 코드 변경 없음.
- 결과: MVP 8/8 코드 완성 재확인. **실결함 10건**(가짜 레벨미터·whisper 부분자막 미배선·홈/설정 에러 미표시·model 오기록·analysisIntervalMs 미반영·WAV error 미구독·종료/삭제 정리 공백 등) + 보안(디스플레이 캡처 무조건 승인·내보내기 경로 무검증·평문 저장) + 성능(메인스레드 Whisper·state 무한성장 O(n²)·캐싱 미적용·스트리밍 미중계) + 접근성 0 확인.
- T0~T4 우선순위 로드맵 제안. 착수는 승인 후.

## [2026-08-25] D-015 | 녹음 저장(WAV) + 시스템 오디오 loopback + 설정 영속화 + 자동 생성
- 원 요청의 핵심 잔여분 구현([[wiki/Decisions#D-015]]):
  1. **녹음**: `WavWriter`(16k mono WAV, RIFF 헤더 확정) — renderer 연속 PCM 탭(`onAudioChunk`)→`audio.push`→`userData/recordings/<id>.wav`. audio_path 저장·빈 파일 정리·회의 삭제 시 파일 삭제. 홈 목록 🎙 배지.
  2. **시스템 오디오**: `setDisplayMediaRequestHandler`+`audio:'loopback'`(무피커) — Zoom/Teams 상대방 목소리를 마이크와 믹스해 STT·녹음. 홈 소스 토글. 실패 시 마이크만(§5).
  3. **설정 영속화**: `userData/settings.json`(set 시 저장, 부팅 로드) — 재시작해도 엔진/모델/폴더 유지.
  4. **자동 생성**: `autoDocsOnStop` 설정 — 종료 시 기획안·회의록·액션 3종 순차 생성(실패 시 중단).
- 검증: typecheck 0 · build 클린 · 부팅 OK·렌더러 에러 0. **미검증(수동)**: 실 마이크 녹음 WAV 재생·loopback 실캡처(온라인 회의)·자동 생성(키 필요).

## [2026-08-24] prompts | godofprompt.ai 라이브러리 조사 → 프롬프트 전면 업그레이드 + 모듈 분리
- 사용자 요청: godofprompt.ai/prompt-library 에서 쓸 만한 프롬프트를 찾아 조합. WebFetch 로 business-plans·brainstorming·productivity 카테고리 조사.
- **흡수한 기법**(원문 복제 없이 구조만): 전문가 역할 부여(구체 페르소나) · Task→Context→Output 3단 구조 · 사전 지정 출력 형식(섹션/표 명세) · 증거 기반 제약(추측 "(제안)/(추정)" 표기) · **아이젠하워(긴급/중요) 우선순위** · **SMART 액션** · 기획안 프레임(경영요약·가치제안/차별화·MVP 우선순위·분야별 실행계획·리스크/타당성) · "이번 주 Top 3" 임팩트 추출.
- 구현: `src/main/llm/prompts.ts` **신설**(Principles §4 — 프롬프트를 코드에서 분리해 한 곳에서 조정): ANALYSIS_SYSTEM(분류 루브릭 강화)·docSystemPrompt(3종 문서별 상세 출력 형식)·docUserPrompt·CORRECTION_SYSTEM. ClaudeAdapter 는 이 모듈 소비로 축소.
- 검증: typecheck 0 · build 클린 · 부팅 OK · 렌더러 에러 0. (프롬프트 품질은 실 API 수동 검증 항목)

## [2026-08-24] stabilize+D-014 | 리뷰 확정 결함 8건 수정 + 발화 유형 분류(지시형→분야 리스트업)
- **적대적 리뷰 워크플로 결과**(에이전트 15·94만 토큰): 확정 7 · 기각 3(반증) · 검증실패 1(코드로 직접 확인해 수정 포함) → **8건 전부 수정**([[wiki/Decisions#D-013]]): sandbox 복원 · STT 시작-중-정리 마이크 누수 · **app:// 프로토콜**(file:// 모델 145MB 재다운로드 해소) · CSP/네비 가드(자막 PII 유출 차단) · 분석 잘림 가드 · **종료 시 마지막 발화 유실 해소**(큐 배출 await) · 암호화 폴백 정직 표시 · postCorrect seq 직렬화.
- **신규 기능(D-014, 사용자 요구)**: 발화 유형 분류 — 지시형/질문형/결정 구분, 지시형은 **업무 분야 9종**(개발·디자인·기획·마케팅·영업·인사·재무·운영·기타)으로 분류해 리스트업. Claude 스키마+Mock 휴리스틱+UI 분야 태그 패널+문서 생성(분야별 묶음) 전 경로 반영. 구 DB 스냅샷 호환 방어.
- 검증: typecheck 0 · build 클린 · 부팅 OK · **--enable-logging 렌더러 콘솔 에러 0**(app://+CSP 로드 확인).

## [2026-08-24] P3 | Claude 연동 (분석·생성·후보정) + Settings + safeStorage 시크릿
- ⚠️ 보안: 사용자가 Anthropic API 키를 **평문으로 채팅에 붙여넣음** → 저장/사용 거부, **폐기(rotate) 권고**. 키는 앱 Settings(safeStorage)로만 입력하도록 안내.
- `claude-api` 스킬 로드(모델/SDK 확인). `@anthropic-ai/sdk` 0.120.0 설치. `ClaudeAdapter` 구현:
  - 실시간 분석 = `claude-haiku-4-5` + **strict tool use**(record_analysis, JSON Schema, zod 불필요). 생성 = `claude-opus-5` + `messages.stream`/`finalMessage`. 후보정 = Haiku(D-010, 옵션). 모델 기본값 D-012.
  - 견고성: SDK maxRetries·`mapError`(Auth/RateLimit/API)·키 없음 처리·클라이언트 캐싱.
- 시크릿: keytar(네이티브) → **Electron `safeStorage`**(D-011, 네이티브 불필요, userData/secrets.json ciphertext). keytar 의존성 제거.
- orchestrator: `configureLlm`(provider/모델)·`setPostCorrect`; 외부 세그먼트 후보정 경로. handlers: 설정(llmProvider·모델·후보정) + 적용. renderer: **SettingsView**(API키 password 입력→secrets.set, provider/모델 select, 후보정 체크, 내보내기 폴더) + 라우트/네비.
- 검증: typecheck 0 · build 클린(main 32.5KB) · 부팅 OK. **적대적 리뷰 워크플로(wmy6n24sf) 실행** — 보안/Claude/배선/통합 4관점 → 검증. **미검증(수동)**: 실 API 호출(유효 키 필요).

## [2026-08-24] P2 | 실제 로컬 STT (Transformers.js Whisper) + 정합성 전략
- ⚠️ whisper.cpp(네이티브 컴파일)는 이 머신 툴체인 부재로 불가 → **Transformers.js(Whisper ONNX, WASM/WebGPU)를 renderer 에서** 구동으로 결정([[wiki/Decisions#D-009]]). Transformers.js v4.2.0 클린 설치(컴파일 0).
- 구현: renderer `audio/sttEngine.ts`(마이크→에너지 VAD 분절→16k 리샘플→Whisper 전사) → 확정 텍스트 `transcript.push`(신규 IPC) → main `MeetingOrchestrator.ingestExternalSegment` 저장+분석. 오디오는 renderer 를 안 떠남(D-005 강화). 홈에 STT 토글(실제/mock), 진행화면에 STT 상태 배지.
- main: 세그먼트 seq 채번 통합(`storeSegment`), sttProvider!=='mock' 이면 main STT 미구동(external 모드). StrictMode 제거(dev 이중 마이크/모델 방지).
- **사용자 제안 반영**: "키워드/맥락으로 STT 정합성↑?" → 맞다. **Whisper 프롬프트 바이어싱 + LLM 후보정** 전략 채택([[wiki/Decisions#D-010]]). LLM 후보정은 P3 통합 예정.
- 검증: typecheck 0 · build 성공(renderer 에 onnxruntime WASM 23MB 번들) · 부팅 스모크 OK. **미검증(수동)**: 실제 마이크 발화→자막(모델 다운로드 필요) — `npm run dev` 후 확인.

## [2026-08-24] P1-verify | Node 설치 + 실행 검증 통과
- 개발 머신에 Node.js 없어 winget `OpenJS.NodeJS.LTS` 설치 → **Node 24.19.0**(UAC 승인).
- ⚠️ 평범한 `npm install` 실패: better-sqlite3 Node24 prebuilt 없음 → 소스 컴파일 폴백인데 **Python·VS 빌드도구 미설치**. 우회: `npm install --ignore-scripts` → `node node_modules/electron/install.js` → `npm run rebuild`(Electron ABI용 prebuilt, 컴파일러 불필요). 순서는 [[README]]에 기록.
- 검증: **typecheck 에러 0** · **build 3타깃 클린 번들**(main 24KB·preload 2KB·renderer 236KB) · **부팅 스모크**(`[db] ready` 로그, better-sqlite3 네이티브 로드·마이그레이션 OK, STDERR 0, DB 파일 생성).
- 미검증(수동): 런타임 클릭 플로우(새 회의→자막→분석→기획안→내보내기). 다음 세션에서 `npm run dev` 로 확인 권장.

## [2026-08-24] P1 | Electron 스캐폴딩 + Mock 파이프라인 코드 작성 (미검증 — Node 미설치)
- electron-vite 골격(main/preload/renderer 3프로세스) + IPC 계약([[wiki/API]]) + SQLite 마이그레이션([[wiki/Database]]) 구현.
- **어댑터 mock-first**(원칙1): `SttProvider`+`MockSttAdapter`(스크립트 자막), `LlmProvider`+`MockLlmAdapter`(휴리스틱 키워드/액션/결정 + 기획안·회의록·액션 생성), 팩토리로 whisper/claude 자리 예약.
- `MeetingOrchestrator`가 STT final→저장→transcript 이벤트, 주기 증분 분석(D-006)→analysis 이벤트, 문서 생성, 종료를 조율. 실패해도 자막 유지(§5).
- renderer(React+Zustand): 회의 목록 / 진행(실시간 자막·키워드·액션·결정 패널) / 생성물 뷰·내보내기. 이벤트는 preload 화이트리스트 IPC 구독.
- Markdown Exporter(D-008, frontmatter 포함) · keytar 시크릿(lazy·폴백, D-005) · `.gitignore`(*.db·*.wav 커밋 금지).
- 총 28개 소스 파일. **⚠️ 검증 보류**: 이 PC에 Node.js 미설치 → `npm install`/타입체크/실행 불가. Node 설치 후 `npm i → npm run rebuild → npm run dev` 로 검증 예정.

## [2026-08-24] init | 프로젝트 스캐폴딩 · 위키 초안 작성
- 사용자 요청 인제스트: 클로바 노트류 회의 녹음 + 실시간 키워드 분석 + AI 기획안 생성 데스크탑 앱 → [[sources/2026-08-24_최초요청]].
- 설계 결정 4종(STT/목적/프레임워크/생성물) 질문 → 사용자 미응답 → **되돌리기 쉬운 기본값** 채택(Electron·Pluggable STT 로컬기본·Claude·개인용). 근거 → [[Decisions]] D-001~D-004.
- 위키 초안 생성: [[PRD]]·[[Architecture]]·[[Backend]]·[[Frontend]]·[[Database]]·[[API]]·[[Decisions]](D-001~D-008)·[[Memory]].
- 아키텍처 골자: Electron 3프로세스, STT/LLM **어댑터+mock-first**(원칙1), 증분 실시간 분석(D-006), local-first 프라이버시(D-005), graceful degradation(원칙5).
- 상태: **기획 단계, 코드 0.** 다음 = 설계 승인 → P1 스캐폴딩(골격+IPC+SQLite+Mock 파이프라인).
