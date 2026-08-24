---
title: README
type: readme
project: meetNoteAI
updated: 2026-08-24
tags: [project/meetnoteai]
---

# meetNoteAI

> 회의 녹음 → **실시간 키워드/토픽/액션 분석** → **AI 기획안 자동 생성** 데스크탑 앱. 클로바 노트에서 한 걸음 더: 회의가 끝나는 순간 기획안 초안이 손에 있다.

## 지금 상태
**P1~P3 코드 완료 + typecheck/build/부팅 검증 통과(2026-08-24).** Electron+React+Vite 골격, 로컬 Whisper STT(Transformers.js, D-009), Claude 연동(실시간 분석 Haiku·기획안 생성 Opus5·자막 후보정, D-003/D-010/D-012), Settings(API키 safeStorage·모델·후보정), Markdown 내보내기(D-008). **미검증(수동)**: 마이크→자막·Claude 실 API 호출(유효 키 필요). 설계 근거 → [[wiki/Architecture]]·[[wiki/Decisions]].

## Claude 사용 (P3)
- **Settings → Anthropic API 키** 입력 → OS 암호화(safeStorage)로 로컬 저장(D-011). 엔진을 `Claude` 로 전환.
- ⚠️ **API 키를 채팅/코드/파일에 붙여넣지 말 것.** 노출된 키는 [console.anthropic.com](https://console.anthropic.com) 에서 폐기(rotate) 후 새 키를 Settings 에만 입력.
- 실시간 분석 `claude-haiku-4-5`, 생성 `claude-opus-5`(Settings 에서 변경, D-012). mock 엔진은 키 없이 동작.

## 문서 지도
- 무엇을/왜 → [[wiki/PRD]]
- 어떻게(설계) → [[wiki/Architecture]] · [[wiki/Backend]] · [[wiki/Frontend]] · [[wiki/Database]] · [[wiki/API]]
- 결정 근거 → [[wiki/Decisions]]
- 규약(스택/금지) → [[Memory]] · 현황 → [[Dashboard]]

## 스택 (계획)
Electron · React · TypeScript · Vite / better-sqlite3 / STT·LLM provider 어댑터(whisper.cpp 로컬 · Claude).

## 실행 방법 (P1) — 이 개발 머신 기준 (2026-08-24 검증됨)
**환경**: Node.js **24.19.0**(winget `OpenJS.NodeJS.LTS`) · Electron 31 · 이 PC엔 **Python·VS C++ 빌드도구 없음**.

> ⚠️ 그래서 **평범한 `npm install` 은 실패한다** — better-sqlite3 가 Node 24용 prebuilt 가 없어 소스 컴파일로 폴백하는데 빌드도구가 없기 때문. 아래 **우회 순서**를 쓴다(빌드도구 설치 불필요, Electron용 prebuilt 를 받음):

```bash
npm install --ignore-scripts        # 네이티브 빌드 스킵하고 패키지만
node node_modules/electron/install.js   # Electron 바이너리 다운로드
npm run rebuild                     # better-sqlite3 를 Electron ABI 용 prebuilt 로 (컴파일러 불필요)
npm run dev                         # Electron 개발 모드(HMR)
```
- 검증 실적(2026-08-24): `typecheck` 에러 0 · `build` 3타깃 클린 · 부팅 시 `[db] ready` + 크래시 0.
- 대안(빌드도구를 깔 거라면): `winget install Microsoft.VisualStudio.2022.BuildTools`(C++ 워크로드) + Python 후엔 평범한 `npm install` 도 됨.
- `keytar`(선택)가 없으면 시크릿은 세션 메모리로 폴백(P1 은 mock LLM 이라 키 불필요).
- 프로덕션 빌드: `npm run build` · 빌드본 미리보기: `npm run start`.

### P1 에서 보이는 것
`새 회의 시작` → mock STT 가 회의 자막을 흘려보냄 → 6초마다 키워드/액션/결정 패널 갱신 → `기획안 생성` → mock 기획안(Markdown) → `볼트로 내보내기`(문서 폴더의 `meetNoteAI-exports/*.md`). STT/LLM 을 real 로 바꾸는 건 P2~P4.

## 원칙
공통 개발 원칙 → `../Principles.md`. 이 프로젝트 규약(우선) → [[Memory]].
