---
title: Frontend
type: frontend
project: meetNoteAI
updated: 2026-08-24
tags: [frontend, project/meetnoteai]
---

# Frontend — meetNoteAI

> Electron **renderer**(React+Vite). 화면·오디오 캡처·상태. main과는 preload IPC(`window.mnai`)로만 통신. 계약 → [[API]].

## 화면 (Views)

### 1. 홈 / 회의 목록
- 지난 회의 리스트(제목·날짜·길이·생성물 유무). 클릭 → 상세(자막·분석·생성물 열람).
- 큰 **[+ 새 회의 시작]** 버튼 → 회의 진행 화면.

### 2. 회의 진행 (핵심 화면)
- **상단 바**: 녹음 상태·경과시간·레벨미터 · [일시정지] [종료] [기획안 생성].
- **좌측(넓게)**: **실시간 자막 스트림** — 확정 자막 + 진행 중(회색/흐림) 부분 자막. 자동 스크롤, 타임스탬프.
- **우측 패널(탭/섹션)**: 실시간 갱신 —
  - **키워드/토픽**: 칩 클라우드(빈도·최근성 가중).
  - **액션아이템**: 체크리스트(담당·기한 추정 표시).
  - **결정사항**: 리스트.
  - **질문/이슈**: 리스트.
  - (선택) **실시간 요약**: 접히는 running summary.
- 시작 시 **오디오 소스 선택**: 마이크만 / 마이크+시스템오디오(온라인 회의).

### 3. 생성물 뷰어/편집
- 탭: **기획안 · 회의록 요약 · 액션아이템**. Markdown 렌더 + 편집.
- [재생성](모델 선택: Sonnet/Opus) · [내보내기](볼트로 .md, D-008) · [복사].

### 4. 설정
- STT provider(로컬 whisper / CLOVA)·모델·언어(ko) · 분석 주기(D-006) · **API 키 입력**(→ `secrets.set`, 키체인 저장, 화면엔 값 미표시, D-005) · 내보내기 폴더 · 프라이버시 고지.

## 오디오 캡처 + 로컬 STT (renderer, P2 · D-009 · D-015)
- 모듈: `audio/sttEngine.ts` (`SttEngine` 클래스).
- **마이크**: `getUserMedia({audio: mono, echo/noise/agc})`.
- **시스템 오디오(D-015, 옵션)**: `getDisplayMedia({video,audio})` — main 의 `setDisplayMediaRequestHandler` 가 피커 없이 `audio:'loopback'` 승인(Windows WASAPI). video 트랙 즉시 stop, 시스템 오디오를 마이크와 **한 그래프로 믹스**. 실패 시 마이크만(§5). 홈 토글 `audioSource`.
- **녹음 탭(D-015)**: `onAudioChunk` — VAD 무관 연속 16k Int16 PCM 을 `audio.push` 로 main 에(WAV 저장). 홈 목록에 🎙 배지.
- **캡처→분절**: AudioWorklet(인라인 Blob URL)이 채널0 프레임을 모아 메인스레드로 post → **에너지(RMS) VAD**로 발화/무음 판정(무음 700ms 또는 최대 14s에서 세그먼트 확정, 400ms 미만 발화 버림).
- **전사**: 세그먼트를 16kHz 리샘플 → **Transformers.js `automatic-speech-recognition`(`Xenova/whisper-base`, ko)**. WebGPU 가용 시 가속, 아니면 WASM. 첫 실행 시 모델 다운로드.
- **결과**: 확정 텍스트를 `window.mnai.transcript.push()` 로 main 에. main 이 저장 후 `transcript.final` 로 echo → 스토어 갱신(중복 append 없음).
- **상태 UI**: `sttStatus`(loading-model %/listening/speaking/transcribing/error)를 상단 배지로 표시.
- 시스템 오디오(`desktopCapturer` loopback)·Silero VAD·부분자막·Web Worker 이전은 Future.
- STT 엔진 선택(실제 whisper / mock)은 홈의 토글(`sttProvider`).

## 상태 (Zustand)
- `meeting`(id·상태·경과) · `transcript`(세그먼트 배열, main `transcript` 이벤트 구독) · `analysis`(키워드/액션/결정, `analysis` 이벤트 구독) · `documents` · `settings`.
- 이벤트 구독은 preload가 노출한 `subscribe` API로. 낙관적 UI는 최소(데이터 정합이 main SSOT).

## 디자인
- 경량·정보밀도 높은 실무 도구 톤. 다크/라이트. 접근성(자막 가독성·대비). 아이콘 벡터.
- 프롬프트 템플릿은 `renderer/prompts/`에 파일로(설정으로 유연, 원칙4) — 사용자가 기획안 형식을 바꿀 수 있게.

## Related
- [[API]] (IPC 계약)
- [[Architecture]]
- [[Backend]]

## 2026-08-25 고도화 반영 ([[Audit-2026-08-25]] T0~T4)
- **STT 엔진(sttEngine)**: Whisper 추론을 **Web Worker 로 이전**(UI 프레임 드랍 해소) · 실측 RMS 레벨미터(`onLevel`, 100ms 스로틀) · **라이브 부분자막**(발화 3초 이상 지속 시 중간 전사 → `onPartial`) · 프리롤 3청크(첫 음절 유실 방지) · 적응형 노이즈 플로어 VAD · 녹음 PCM 1초 배칭 · pause/resume(AudioContext suspend) · 모델 설정화(base↔small, Settings) · 분석 키워드 용어집 되먹임(D-010 #1 실험 — 파이프라인이 거부하면 자동 생략).
- **상태관리**: MeetingView 전체 구독 제거 → 패널별 컴포넌트(RecIndicator·TranscriptPanel·AnalysisPanel·DocsPanel) + 필드 셀렉터. level/elapsed 틱이 자막·분석 리렌더를 유발하지 않음. `replaceSegment`(후보정 교체)·`activeMeeting`·`notice`·`docProgress` 추가.
- **화면**:
  - App: **전역 에러/안내 배너**(role=alert/status — 홈·설정 에러 사일런트 실패 해소), `doc.progress`·`transcript.updated` 구독, 브랜드 태그 MVP.
  - Home: 회의 **제목 입력**(시작 전)·**인라인 이름변경**·**제목 검색**(4건 이상일 때)·**녹음 재생**(`app://local/audio/<id>` 인라인 플레이어). 회의 항목을 button 화(키보드 접근).
  - Meeting: **일시정지/재개 버튼**(D-016) · 생성 **스트리밍 미리보기**(doc.progress) · **Markdown 렌더**(`MarkdownView` — marked, `<` 이스케이프로 원시 HTML 주입 차단) · 문서 삭제 · done 회의 녹음 플레이어.
  - Settings: 분석 주기(10/30/60s)·Whisper 모델 선택·API 키 삭제 버튼·label↔input 연결(htmlFor)·저장 실패 표면화.
- **접근성 1차**: 자막 영역 `role=log aria-live=polite` · 토글 `aria-pressed` · `:focus-visible` 전역 스타일 · `prefers-reduced-motion` 대응(펄스·스크롤·스피너) · visually-hidden 라벨.
- ⚠️ 남은 것(백로그): 자막 리스트 가상화(수천 세그먼트) · 다크/라이트 테마 · confirm() 대체 커스텀 다이얼로그.
