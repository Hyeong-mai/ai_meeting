---
title: Architecture
type: architecture
project: meetNoteAI
updated: 2026-08-24
sources: 0
tags: [architecture, project/meetnoteai]
---

# Architecture — meetNoteAI

> 시스템이 어떻게 설계됐는가. Build의 Impact Analysis는 이 페이지를 근거로 삼는다.
> 한 시스템이 **Electron 3프로세스(main · preload · renderer)** 로 나뉜다. 외부 의존(STT·LLM)은 **provider 어댑터** 뒤에 숨긴다([[Decisions]] D-002·D-003, 원칙1).

## System Overview

로컬 우선(local-first) 데스크탑 앱이다. **오디오 캡처는 renderer**(웹 오디오 API), **비밀·네이티브·저장은 main**(SQLite·STT·LLM·API 키)에 둔다. renderer는 DB/키에 직접 접근하지 않고 preload가 노출한 IPC로만 main과 통신한다. STT/LLM은 각각 `SttProvider`/`LlmProvider` 인터페이스 뒤에 두어 로컬(whisper.cpp)·클라우드(CLOVA·Claude)·Mock을 **설정으로 교체**한다.

```mermaid
flowchart LR
  subgraph R["🖥 Renderer (React + Vite)"]
    UI["화면: 시작버튼·자막·키워드/액션 패널·기획안 뷰"]
    CAP["오디오 캡처: getUserMedia(mic) + desktopCapturer(system)"]
    AW["AudioWorklet: 16kHz mono PCM + Silero VAD"]
    UI --> CAP --> AW
  end
  subgraph P["🔒 Preload (contextBridge)"]
    API["window.mnai.* (안전 IPC)"]
  end
  subgraph M["⚙️ Main (Node)"]
    IPCH["IPC 핸들러"]
    STT["SttProvider 어댑터"]
    LLM["LlmProvider 어댑터"]
    DB["better-sqlite3 (명시적 SQL)"]
    FS["오디오 파일 저장 (WAV/opus)"]
    EXP["Markdown Exporter → 볼트"]
    IPCH --> STT & LLM & DB & FS & EXP
  end
  AW -- "PCM 청크 (IPC)" --> API --> IPCH
  UI -- "명령/구독 (IPC)" --> API
  STT -. "whisper.cpp (로컬)" .-> WH[("GGUF 모델")]
  STT -. "옵션" .-> CLOVA["CLOVA Speech API"]
  LLM -- "Haiku=실시간 / Sonnet·Opus=생성" --> ANTH["Anthropic API"]
```

## Modules

### 프로세스 A — Renderer (`src/renderer`)
- **화면(React)**: 홈(회의 목록) · 회의 진행(좌: 실시간 자막 스트림, 우: 키워드/토픽/액션/결정 패널, 상단: 시작·일시정지·종료·기획안생성) · 생성물 뷰어/편집 · 설정. 상세 → [[Frontend]].
- **오디오 캡처**: `navigator.mediaDevices.getUserMedia`(마이크). 시스템 오디오 loopback(`desktopCapturer`)은 P5.
- **로컬 STT (P2, D-009)**: `audio/sttEngine.ts` — AudioWorklet(인라인 Blob)로 프레임 수집 → **에너지(RMS) VAD 무음 분절** → 16kHz 리샘플 → **Transformers.js Whisper(ONNX, WASM/WebGPU)** 전사 → 확정 텍스트를 `transcript.push`(IPC)로 main 에. **오디오는 renderer 를 안 떠난다(D-005).** Silero VAD·부분자막·Web Worker 이전은 Future.
  > ℹ️ P2 갱신(D-009): 원설계의 "오디오 PCM 을 main SttProvider 로 push" → "renderer 에서 전사해 텍스트만 push" 로 변경(툴체인 부재로 whisper.cpp 불가 + 프라이버시·오디오 IPC 부하 회피).
- **상태**: Zustand(경량). 자막·분석은 main 이벤트를 구독해 갱신.

### 프로세스 B — Preload (`src/preload`)
- `contextBridge`로 **화이트리스트 IPC만** 노출(`window.mnai`): `meeting.start/stop/pause`, `audio.push`, `transcript.subscribe`, `analysis.subscribe`, `doc.generate`, `doc.export`, `settings.get/set`, `secrets.set`(키체인). `nodeIntegration=false`, `contextIsolation=true`(원칙8 보안).

### 프로세스 C — Main (`src/main`)
- **IPC 핸들러**: renderer 명령을 받아 파이프라인 조율. 자막/분석 결과는 이벤트로 renderer에 push.
- **`SttProvider` 어댑터**(→ [[Backend]]): `start(session)` · `pushAudio(pcm)` · `onPartial(cb)` · `onFinal(cb)` · `stop()`. 구현: `MockSttAdapter`(P1) → `WhisperCppAdapter`(기본, 로컬) → `ClovaSpeechAdapter`(옵션). whisper는 진짜 스트리밍이 아니라 **VAD 세그먼트 단위 전사 + 롤링 버퍼 부분전사**로 실시간 느낌을 낸다.
- **`LlmProvider` 어댑터**(→ [[Backend]]): `analyzeIncremental(delta, runningState)`(Haiku, 구조화 JSON) · `generateDocument(kind, transcript, analysis)`(Sonnet/Opus). 구현: `MockLlmAdapter` → `ClaudeAdapter`(Anthropic SDK). 429/네트워크는 **재시도+백오프, 마지막 양호 상태 유지**(원칙5).
- **저장**: `better-sqlite3` 명시적 SQL(원칙3) + 증분 마이그레이션(원칙2). 오디오는 파일로, 경로만 DB에. 스키마 → [[Database]].
- **Exporter**: 생성물(Markdown)을 볼트/지정 폴더로 내보내기.
- **비밀**: Anthropic·CLOVA 키는 **OS 키체인**(keytar) 또는 env. 코드/깃/로그 금지(원칙8, D-005).

## Directory Structure (계획)
```
meetNoteAI/
├── package.json               # electron-vite 기반
├── electron.vite.config.ts
├── src/
│   ├── main/                  # 프로세스 C
│   │   ├── index.ts           # app/BrowserWindow 부트
│   │   ├── ipc/               # 채널별 핸들러
│   │   ├── stt/               # SttProvider + Mock/WhisperCpp/Clova 어댑터
│   │   ├── llm/               # LlmProvider + Mock/Claude 어댑터
│   │   ├── db/                # sqlite 연결·마이그레이션·repository(명시적 SQL)
│   │   ├── audio/             # WAV writer
│   │   ├── export/            # markdown exporter
│   │   └── secrets/           # keytar 래퍼
│   ├── preload/index.ts       # contextBridge 화이트리스트
│   └── renderer/              # 프로세스 A (React)
│       ├── views/ components/ store/ audio(worklet)
│       └── prompts/           # 분석·생성 프롬프트 템플릿(설정으로 유연, 원칙4)
└── (wiki/·sources/ 등 ADW 문서 — 위)
```

## Dependencies (계획)
- **런타임**: electron · react · react-dom · zustand · @anthropic-ai/sdk(main) · better-sqlite3(main) · keytar(main, 키체인) · @ricky0123/vad-web(renderer VAD) · whisper.cpp node 바인딩(예: `smart-whisper`/`nodejs-whisper`, main).
- **빌드**: electron-vite · vite · typescript · electron-builder(패키징, Future).
- **방향**: renderer → (IPC) → main → (어댑터) → {whisper.cpp 로컬 · Anthropic · CLOVA}. renderer는 네트워크/DB/키에 직접 닿지 않는다. 순환 의존 없음.

## External Services
- **Anthropic API** — 실시간 분석(Haiku) · 문서 생성(Sonnet/Opus). 자막 텍스트가 전송됨(고지 필요, D-005). 모델 ID·요금은 착수 시 `claude-api` 스킬로 확인.
- **CLOVA Speech** (옵션·Future) — 고정밀 한국어 STT + 화자구분. 오디오가 네이버 서버로 전송.
- **로컬(기본)**: whisper.cpp + GGUF 모델은 **on-device**, 네트워크 불필요 → 오디오는 PC를 떠나지 않음.

## Data Flow / Sequence

핵심: 회의 시작 → 실시간 자막/분석 → 종료 → 기획안 생성.

```mermaid
sequenceDiagram
  participant U as 사용자
  participant R as Renderer
  participant M as Main
  participant S as SttProvider
  participant L as LlmProvider(Claude)
  U->>R: [회의 시작]
  R->>M: meeting.start
  loop 회의 진행
    R->>R: 오디오 캡처 → 16k PCM + VAD
    R->>M: audio.push(pcm)
    M->>S: pushAudio
    S-->>M: partial/final 자막
    M-->>R: transcript 이벤트(자막 스트림)
    M->>L: analyzeIncremental(델타) [30s/N세그먼트마다]
    L-->>M: {keywords,topics,actions,decisions,summary}
    M-->>R: analysis 이벤트(패널 갱신)
  end
  U->>R: [기획안 생성] / [종료]
  R->>M: doc.generate(기획안)
  M->>L: generateDocument(전체 자막+분석)
  L-->>M: 기획안 Markdown
  M->>M: SQLite 저장
  M-->>R: 문서 표시
  U->>R: [내보내기] → M: 볼트로 .md export
```
- 실시간 분석은 **전체 자막이 아니라 증분 델타 + 압축 running state**만 보낸다(비용/지연, D-006).
- 어떤 단계가 실패해도(STT/LLM) **녹음과 자막은 계속** 돌아야 한다 — graceful degradation(원칙5).

## Deployment / Packaging
| 대상 | MVP | Future |
|---|---|---|
| 개발 | `electron-vite dev`(HMR) | — |
| 배포 | (개인용) 로컬 실행 | electron-builder → Win NSIS 설치본, 자동 업데이트, 코드 서명 |
| STT 모델 | whisper GGUF 사용자 로컬 다운로드/동봉 | 모델 선택 UI, GPU(CUDA) 가속 |
| 플랫폼 | **Windows 11 우선**(시스템 오디오 loopback 무드라이버) | macOS(가상오디오 필요)·Linux |

> **시스템 오디오 캡처는 OS 의존**이다 — Windows는 `desktopCapturer` + WASAPI loopback으로 별도 드라이버 없이 되지만, macOS는 화면수록 권한 + 가상오디오 장치(BlackHole 등)가 필요하다. MVP는 Windows 기준(D-001).
> **whisper 실시간 성능은 하드웨어 의존** — GPU면 대형 모델도 실시간, CPU면 모델 크기(base/small)로 타협하거나 세그먼트 지연 감수. 모델·주기는 설정으로 뺀다(원칙4).

## Related
- [[PRD]]
- [[Frontend]]
- [[Backend]]
- [[Database]]
- [[API]]
- [[Decisions]]
