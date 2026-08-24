---
title: index
type: index
project: meetNoteAI
updated: 2026-08-24
tags: [project/meetnoteai]
---

# meetNoteAI — Index

> 이 위키의 내용 카탈로그. LLM이 모든 Ingest/Build 후 갱신한다.
> Ask/Build 시 이 파일을 먼저 읽어 관련 페이지를 찾고 드릴다운한다.

## 📌 Core
- [[README]] — 프로젝트 개요·향후 실행 방법
- [[Dashboard]] — 프로젝트 현황 한눈에
- [[Memory]] — durable 규약(스택/패턴/금지)
- [[Decisions]] — ADR 결정 로그

## 📄 Wiki docs
- [[PRD]] — 무엇을/왜 만드는가
- [[Architecture]] — 3프로세스 설계, 어댑터, 데이터 흐름
- [[Database]] — SQLite 스키마, 마이그레이션
- [[API]] — IPC 계약(명령/이벤트)
- [[Frontend]] — 화면, 오디오 캡처, 상태
- [[Backend]] — main 서비스, STT/LLM 어댑터, 파이프라인

## 🗂 Sources (원본 요약)
- [[sources/2026-08-24_최초요청]] — 클로바 노트류 회의 녹음 + 실시간 키워드 분석 + AI 기획안 생성 데스크탑 앱 요청(원문).

## 🔍 Comparisons / Analyses
- [[wiki/Audit-2026-08-25]] — **전면 분석(진행사항+고도화 구간)**: 실결함 10건(R-1~R-10)·보안·성능·UX/접근성·구조 갭 + T0~T4 우선순위 로드맵. 고도화 착수 전 정본.
- **godofprompt.ai 프롬프트 라이브러리 조사(2026-08-24)**: business-plans·brainstorming·productivity 카테고리에서 기법 추출 — 전문가 역할 부여 / Task→Context→Output / 사전 지정 출력형식 / 증거 기반 제약 / 아이젠하워 우선순위 / SMART 액션 / 기획안 프레임(경영요약·가치제안·MVP·리스크). 원문 복제 없이 `src/main/llm/prompts.ts` 에 자체 문안으로 조합 → log 2026-08-24 prompts.

## ⚖️ 결정 요약 (상세 → [[Decisions]])
- D-016 STT 계약 = **main 팩토리 mock 전용, whisper=renderer Worker 엔진** · D-017 저장 암호화 **보류** · D-018 패키징(electron-builder dir)+테스트(vitest 순수 모듈)
- D-001 프레임워크 = **Electron+React+TS+Vite**(기본값, 확인 대기)
- D-002 STT = **provider 어댑터, 기본 whisper.cpp 로컬**(기본값)
- D-003 LLM = **Claude 어댑터, Haiku 실시간 / Sonnet·Opus 생성**(기본값)
- D-004 목적 = **개인/내부용 MVP 우선**(기본값)
- D-005 프라이버시 = **local-first, 클라우드 전송 고지, 키는 키체인**
- D-006 실시간 분석 = **증분 델타 + running state**
- D-007 화자 구분 = **MVP 제외, Future(provider 의존)**
- D-008 내보내기 = **Markdown export → 볼트**

## TODO 요약 (상세 → [[Dashboard]])
- **Done**: 위키·**ADR 12종** · **P1**(골격·Mock, 검증) · Node 설치 · **P2 실 STT**(Transformers.js Whisper renderer·VAD·transcript.push) · **P3 Claude 연동**(ClaudeAdapter 분석/생성/후보정·Settings·safeStorage, typecheck/build/부팅 통과).
- **In Progress**: 적대적 리뷰 워크플로 → 확정 결함 수정.
- **Review(수동)**: 마이크→자막 + Claude 분석/생성 (Settings 에 rotate 한 키 입력 후 `npm run dev`).
- **Backlog**: 프롬프트 바이어싱(D-010) · Silero VAD·부분자막·Web Worker · 모델 small · 설정 영속화 · P5 시스템오디오·CSP·패키징.
- **Open questions**: 서비스명 · 내보내기 폴더 컨벤션(D-008) · whisper 모델 기본 크기 · 완전 오프라인(로컬 LLM) 우선순위.

## 🗂 코드 맵 (2026-08-25 현행)
- 진입: `src/main/index.ts`(윈도우·DB·IPC·app:// 프로토콜·audio 라우트·종료 정리) · `src/preload/index.ts`(화이트리스트) · `src/renderer/src/main.tsx`
- 파이프라인: `src/main/services/MeetingOrchestrator.ts`(분석 가드·상한·비차단 후보정·스트리밍 중계)
- 어댑터: `src/main/stt/`(mock 전용 factory, D-016) · `src/main/llm/`(LlmProvider·Mock·**ClaudeAdapter**(캐싱·스트리밍)·**normalize.ts**(상한/정규화)·prompts)
- 경계/유틸: `src/main/ipc/handlers.ts` + **validate.ts**(입력 검증) · `src/main/export/exporter.ts` + **format.ts** · `src/main/secrets/secrets.ts`(safeStorage, D-011) · `src/main/log.ts`
- UI: `src/renderer/src/views/`(HomeView·MeetingView(패널 분리)·SettingsView) · `components/MarkdownView.tsx` · `store/useStore.ts`
- STT: `src/renderer/src/audio/sttEngine.ts`(캡처·VAD·프리롤·배칭) + **sttWorker.ts**(Whisper 추론 Worker, D-009·D-016)
- 공유: `src/shared/`(types·channels·api) · 테스트: `src/**/*.test.ts`(vitest 25) · 패키징: `package.json build`(D-018)
