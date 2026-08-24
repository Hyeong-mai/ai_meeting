---
title: Dashboard
type: dashboard
project: meetNoteAI
updated: 2026-08-24
tags: [project/meetnoteai]
---

# meetNoteAI · Dashboard

> 프로젝트를 열면 가장 먼저 보는 화면. LLM이 작업 후 최신화한다.

## 프로젝트 상태
- 단계: **전면 고도화 완료(2026-08-25)** — MVP 8/8 + [[Audit-2026-08-25]] 로드맵 **T0~T4 전부 구현**(결함 10건 수정 · 보안 경계 강화 · Worker STT · 스트리밍 생성 · 접근성 1차 · 패키징 · 테스트 25건).
- 한 줄: 회의 **녹음(WAV)** + 실시간 키워드/액션/**지시사항(분야별)** 분석(+라이브 부분자막) → AI 기획안 **스트리밍 생성** → Markdown 렌더·볼트 내보내기 (Electron).
- 스택: Electron 31·React 18·TS·Vite / better-sqlite3 / STT=Whisper **in Web Worker**(D-009·D-016, mic+loopback) / LLM=Claude(Haiku 분석·Opus5 생성, **프롬프트 캐싱**)+Mock / safeStorage / `app://`+CSP / vitest / electron-builder. Node 24.19.0.
- ✅ 검증: typecheck 0 · **vitest 25/25** · build 클린 · 부팅 스모크 OK(dev+**패키징 exe**). `npm run dist` → `dist/win-unpacked/meetNoteAI.exe`. 설치 우회 → [[README]].
- ⚠️ 채팅에 붙여넣은 API 키 폐기 필요 → 새 키는 Settings 에만. **커밋 보류 중(사용자 지시)**.

## 오늘의 작업 (2026-08-24)
- [x] 볼트 컨벤션 조사(ADW·wooriBan 템플릿)
- [x] 아키텍처 초안 + ADR 8종([[Decisions]])
- [x] 위키 7종 + Memory/index/log 작성
- [x] **P1 스캐폴딩 코드** — electron-vite 골격, IPC, SQLite, Mock STT/LLM 파이프라인, React UI, Exporter (약 30파일)
- [x] **Node 설치**(winget, Node 24.19.0) + 의존성 설치(빌드도구 없어 `--ignore-scripts`+electron-rebuild 우회)
- [x] **P1 실행 검증** — typecheck·build·부팅 스모크 통과
- [ ] 런타임 클릭 플로우 수동 확인(`npm run dev`) — 다음 세션
- [ ] 서비스명 확정 (사용자)

## TODO 보드
> 상태: Backlog → Ready → In Progress → Review → Done

| 상태 | 항목 |
|------|------|
| Backlog | 자막 리스트 가상화 · Silero VAD · LLM 요청 AbortSignal · NSIS 인스톨러+아이콘 · 저장 암호화(D-017 재검토 조건부) · 다크/라이트 테마 · confirm() 커스텀 다이얼로그 · 화자구분(D-007) |
| Ready | (수동 검증 통과 후) 커밋 여부 결정 → NSIS 인스톨러 |
| In Progress | (없음) |
| Review | **수동 검증**: ① 마이크→자막(+부분자막·레벨미터)→녹음 WAV **재생 버튼** ② 마이크+시스템(온라인 회의) loopback ③ Claude 분석/생성 **스트리밍**/자동생성(rotate 한 키) ④ 볼트 내보내기 ⑤ 일시정지/재개 ⑥ Whisper small 전환 ⑦ 패키징 exe 전체 플로우 |
| Done | 위키·**ADR 18종** · P1~P3 · D-013~D-015 · **[[Audit-2026-08-25]] T0~T4 전체**(결함 10건 수정·IPC 검증·Worker STT·부분자막·실레벨·캐싱·스트리밍 생성·후보정 비차단·녹음 재생·제목/검색·접근성·STT 계약 정리·vitest 25·패키징 exe) — typecheck/test/build/부팅(2종) 통과 |

## 열린 이슈 / 결정 대기
- ⏳ **D-001~D-004 기본값 확인** — Electron / Pluggable STT(로컬 기본) / Claude / 개인용. 변경 시 [[Decisions]]·[[Architecture]] 갱신.
- ❓ **서비스명 미정** — 후보: 회의비서 / 기획노트 / 미팅캐스트.
- ❓ **내보내기 폴더 컨벤션**(D-008) — `sources/` vs 별도 `meetings/`, 파일명 규칙.
- ❓ **whisper 기본 모델 크기** — 하드웨어(GPU 유무) 확인 필요. GPU 있으면 large-v3, 없으면 small/base.
- ❓ **완전 오프라인 모드**(로컬 LLM) 우선순위 — 기밀 회의 수요 크면 P4로 당김.

## 다음 단계 (제안)
1. 사용자가 D-001~D-004 확정 + 서비스명/하드웨어(GPU) 알려줌.
2. P1 스캐폴딩 착수(Mock 파이프라인까지 = "버튼 누르면 가짜 자막·가짜 기획안이 흐르는" 데모).
3. P2~P4로 real 어댑터 순차 교체.
