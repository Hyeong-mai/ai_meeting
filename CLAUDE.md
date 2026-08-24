---
type: guide
project: meetNoteAI
tags: [project/meetnoteai]
---

# CLAUDE.md — meetNoteAI (ADW project)

> 이 리포는 AI Development Workspace 방식의 프로젝트다. **문서를 살아있는 위키로** 취급한다.
> Claude Code가 세션 시작 시 이 파일을 자동으로 읽는다. 위키는 이 리포 안, 코드 옆에 있다.

## 이 프로젝트
- 이름: meetNoteAI (서비스명 미정 — 후보: 회의비서 / 기획노트 / 미팅캐스트)
- 한 줄 정의: 네이버 클로바 노트류 회의 녹음 데스크탑 앱 + **실시간 키워드/토픽/액션/결정 분석 → 회의 내용 기반 AI 기획안 자동 생성**. 핵심 루프 **녹음 → 실시간 분석 → 기획안 생성 → 볼트로 내보내기**.
- 스택(계획): **Electron · React · TypeScript · Vite**(electron-vite) / 로컬 저장 **better-sqlite3**(명시적 SQL) / STT **provider 어댑터**(MVP=whisper.cpp 로컬, 옵션=CLOVA Speech) / LLM **provider 어댑터**(Claude — Haiku=실시간, Sonnet/Opus=생성) / 오디오 캡처 `getUserMedia`+Electron `desktopCapturer`(시스템 오디오 loopback). 상세 → [[Architecture]].
- 상태: **기획 단계(코드 0)**. 위키가 정본이며, 착수 전 [[PRD]]·[[Architecture]]·[[Decisions]] 승인 필요.

## 레이아웃 (이 리포 기준)
- `./wiki/` — PRD·Architecture·Database·API·Frontend·Backend·Decisions (현재 종합된 진실, **네가 유지**)
- `./sources/` — 회의록·스펙·요청·버그 리포트 (불변 원본, **읽기만**)
- `./Memory.md` — durable 규약(스택/패턴/금지). **모든 개발 전 먼저 읽는다.**
- `./index.md` — 내용 카탈로그. `./log.md` — 시간순 기록. `./Dashboard.md` — 현황.
- 그 외 이 리포의 파일 = 실제 코드(아직 없음).

## 세션 시작 시 읽는 순서
`이 파일` → `../Principles.md`(공통 개발 원칙·사고방식) → `Memory.md`(프로젝트별 규약, 충돌 시 우선) → `index.md` → (작업 관련 wiki 페이지)

> 개발 판단(설계·변경·데이터·스택)은 `../Principles.md`를 따른다. 우선순위: **프로젝트 Memory > 공통 Principles > 기본 코딩 규칙**.

## 제1원칙 — Document First (절대 규칙)
> **요청 받자마자 바로 코드를 생성하지 않는다.**
```
Read Memory → Read 관련 wiki → Impact Analysis → Design(승인) → Develop → Update wiki → Update index+log
```
Impact Analysis에서 영향받는 화면/IPC/STT·LLM 어댑터/DB/설정/패키징을 항상 나열한다.
문서와 다른 판단이 필요하면 조용히 덮어쓰지 말고 `> ⚠️ 모순 (날짜): ...` 로 표시하고 사용자에게 확인한다.

## 상시 규칙 (bookkeeping은 네 일이다)
1. 모든 인제스트/개발 후 `index.md`(카탈로그)와 `log.md`(`## [YYYY-MM-DD] <op> | <요약>`)를 갱신한다.
2. 한 작업이 위키 여러 페이지를 건드린다 — 교차참조(`[[페이지]]`)·요약을 함께 최신화, 빠뜨리지 않는다.
3. 모순은 덮어쓰지 말고 표시. 결정은 `wiki/Decisions.md` 에 ADR로 기록.
4. 코드를 바꾸면 그 변경을 위키에 되돌려 반영한다(새 IPC→[[API]], 화면→[[Frontend]], 스키마→[[Database]], 어댑터→[[Backend]]). 코드와 위키가 어긋난 채 끝내지 않는다.
5. 탐색 결과(비교표·분석·발견)는 채팅에 버리지 말고 위키 페이지로 저장.
6. Memory가 기본 코딩 규칙보다 우선.

## 안전 제약
- `./sources/` 원본은 **절대 수정하지 않는다.** 요약이 필요하면 새 파일로 추가.
- 요청하지 않은 파일을 함부로 만들지 않는다. 파괴적 변경(삭제·마이그레이션·권한)은 명시 승인 후에만.
- **회의 오디오·자막은 민감정보(PII)다.** 기본 로컬 저장, API 키는 코드/깃/로그 금지(OS 키체인/env). 클라우드 전송(CLOUD STT·Claude API)은 명시적·고지 후에만. → [[Decisions]] D-005.
