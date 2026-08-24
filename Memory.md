---
title: Memory
type: memory
project: meetNoteAI
updated: 2026-08-24
tags: [project/meetnoteai]
---

# meetNoteAI · Memory

> 이 프로젝트의 **durable 규약과 결정**. LLM은 모든 Build 전에 이 파일을 먼저 읽는다.
> 여기 적힌 것은 워크스페이스 기본 코딩 규칙보다 우선한다. 근거는 [[Decisions]].

## 한 줄
클로바 노트류 **회의 녹음 데스크탑 앱** + 실시간 키워드/토픽/액션 분석 → **AI 기획안 생성**. 핵심 루프 **녹음 → 실시간 분석 → 기획안 생성 → 볼트로 내보내기**. 구조 → [[Architecture]].

## 스택 (계획)
- 앱: **Electron · React · TypeScript · Vite**(electron-vite). 3프로세스 main/preload/renderer.
- 저장: **better-sqlite3**(명시적 SQL, 원칙3) + 오디오 파일(WAV/opus). 스키마 → [[Database]].
- STT: **로컬 = Transformers.js Whisper(ONNX, WASM/WebGPU) in renderer**(D-009, whisper.cpp는 툴체인 부재로 폐기). renderer 가 마이크+VAD+전사 → `transcript.push`로 텍스트만 main 에(오디오 안 나감). main-side `SttProvider`(mock/미래 CLOVA)는 별개. 정합성=프롬프트 바이어싱+LLM 후보정(D-010).
- LLM: **`LlmProvider` 어댑터** — P3 `ClaudeAdapter`(`@anthropic-ai/sdk`) 구현. 실시간 분석=`claude-haiku-4-5`(strict tool use JSON), 생성=`claude-opus-5`(stream), 자막 후보정 옵션(D-010). 모델·provider·후보정은 Settings 로 교체(D-003·D-012). Mock 이 기본/폴백.
- 시크릿: **Electron `safeStorage`**(OS 암호화, `userData/secrets.json`) — keytar 대체(D-011, 네이티브 불필요). 키는 renderer 미노출.
- 오디오: renderer `getUserMedia`(mic) + `desktopCapturer`(시스템 loopback, Windows) → AudioWorklet 16k PCM + Silero VAD.
- 비밀: **OS 키체인(keytar)**. 모델/주기/경로는 **설정**(원칙4).

## 채택한 패턴
- **어댑터+팩토리, mock-first**(원칙1) — STT·LLM은 인터페이스 뒤. Mock 어댑터로 전체 파이프라인 먼저 배선한 뒤 real로 교체.
- **프로세스 경계 = 보안 경계**(원칙8) — 비밀·네이티브·DB·네트워크는 **main만**. renderer는 preload 화이트리스트 IPC로만. `nodeIntegration=false`·`contextIsolation=true`. 계약 → [[API]].
- **증분 분석**(D-006) — 전체 자막 재전송 금지. 델타+running state만 Haiku에, 주기는 설정.
- **graceful degradation**(원칙5) — STT/LLM 실패해도 **녹음·자막은 계속**. LLM은 재시도+백오프+마지막 양호 상태 유지.
- **증분 마이그레이션**(원칙2) — SQLite 통째 재작성 금지, `schema_migrations`로 순차 적용.
- **명시적 SQL**(원칙3) — repository에서 준비된 statement.

## 하지 않기로 한 것 (중요)
- **오디오/자막을 함부로 클라우드로 보내지 않는다**(D-005) — 기본 로컬. CLOVA(오디오)·Claude(자막 텍스트) 전송은 **명시 고지 후에만**. 기밀용 완전 오프라인(로컬 LLM)은 Future.
- **API 키를 코드/깃/로그에 두지 않는다**(원칙8·D-005) — 키체인/env. 로그에 자막 원문·PII 금지.
- **화자 구분은 MVP에 안 넣는다**(D-007) — provider 의존 Future(CLOVA 내장 / whisper는 pyannote).
- **renderer에서 DB·키·네트워크 직접 접근 금지** — 항상 IPC 경유.
- **상용 배포 기능(자동업데이트·인증·결제·다국어)은 지금 안 만든다**(D-004) — 개인/내부용 MVP 우선.
- **whisper를 진짜 스트리밍처럼 다루지 않는다**(D-002) — VAD 세그먼트 + 롤링 부분전사.

## 주의사항 / 함정
- **시스템 오디오 캡처는 OS 의존** — Windows loopback은 무드라이버, macOS는 권한+가상오디오(Future). MVP=Windows(D-001).
- **whisper 실시간 성능은 하드웨어 의존** — GPU 유무로 모델 크기/주기 타협(설정).
- **Anthropic 모델 ID·요금·컨텍스트 한계는 메모리로 답하지 말 것** — 착수 시 반드시 `claude-api` 스킬로 확인(D-003).
- **native 애드온(better-sqlite3·keytar·whisper)** — Electron ABI에 맞춰 rebuild 필요(electron-rebuild).
- **`audio.push` 고빈도** — 역압/드롭 정책 필요.

## 현재 상태 (2026-08-25, 전면 고도화 T0~T4 완료)
- **P1~P3 + D-013~D-015 + [[Audit-2026-08-25]] 기반 고도화 T0~T4 완료.** ADR 18종(D-016 STT 계약·D-017 암호화 보류·D-018 패키징/테스트).
- 파이프라인: 녹음(WAV, 1초 배칭) + 로컬 Whisper STT(**Web Worker 추론**, mic+loopback 믹스, 프리롤·적응 VAD·라이브 부분자막·실측 레벨미터) → 실시간 분석(주기 설정 반영·재진입 가드·델타 재큐잉·**상한 capAnalysis**·프롬프트 캐싱) → 문서 생성(**스트리밍 미리보기**·model 라벨 정확) → **Markdown 렌더**·볼트 내보내기(main 설정 경로만). 후보정은 비차단(즉시 표시→백그라운드 교체). 녹음 재생(app://audio)·회의 제목/검색/이름변경·일시정지/재개·접근성 1차.
- 경계 강화: 전 IPC 입력 검증(validate.ts)·에러 코드 보존·settings/secrets 화이트리스트·audio 상한·경로 탈출 가드(구분자)·종료 정리(before-quit)+고아 복구·WavWriter error 구독·설정 원자 저장.
- 검증: **typecheck 0 · vitest 25/25 · build 클린 · 부팅 스모크 OK(dev out + 패키징 exe 둘 다)**. 패키징 = `npm run dist` → `dist/win-unpacked/meetNoteAI.exe`(301MB, better-sqlite3 asarUnpack).
- **미검증(수동, 실기기)**: 실 마이크 자막/부분자막/레벨미터·WAV 재생·loopback 실캡처·Claude 실호출(rotate 키)·내보내기·Whisper small 성능.
- 런타임: Node 24.19.0 · Electron 31. 신규 devDeps: marked·vitest·electron-builder(@huggingface/transformers 는 devDeps 로 이동 — vite 번들). ⚠️ 빌드도구 없음 → 설치 우회 [[README]].
- ⚠️ 채팅에 노출된 Anthropic 키 폐기(rotate) 필요. 새 키는 Settings 에만. **커밋 보류(사용자 지시 "커밋 나중에").**
- D-001~D-004 기본값(확인 대기). 서비스명·GPU 미확정.
- 백로그(의도적 보류): 자막 가상화 · Silero VAD · LLM AbortSignal · NSIS 인스톨러+아이콘 · 저장 암호화(D-017) · 테마.
