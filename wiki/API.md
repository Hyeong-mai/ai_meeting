---
title: API
type: api
project: meetNoteAI
updated: 2026-08-24
tags: [api, project/meetnoteai]
---

# API — meetNoteAI

> 서버 REST가 아니라 **Electron IPC 계약**이다(local-first). preload가 `contextBridge`로 화이트리스트만 노출(`window.mnai`). `nodeIntegration=false`·`contextIsolation=true`(원칙8).
> 명령(renderer→main, invoke) / 이벤트(main→renderer, subscribe) 두 방향.

## 명령 (renderer → main, `invoke`)

| 채널 | 인자 | 반환 | 설명 |
|---|---|---|---|
| `meeting.start` | `{title?, source: 'mic'\|'mic+system', sttProvider}` | `{meetingId}` | 세션 생성·녹음/STT/분석 시작. title 은 홈에서 입력(비우면 날짜·시간) |
| `meeting.pause` | — | ok | 일시정지(진행 중 회의). renderer 는 엔진 suspend 병행 |
| `meeting.resume` | — | ok | 재개 |
| `meeting.stop` | — | `{meetingId}` | 종료·리소스 정리·(옵션)자동 생성 |
| `meeting.rename` | `{meetingId, title}` | `{meetingId, title}` | 회의 제목 변경(홈 인라인 편집) |
| `audio.push` | `Int16Array`(16k mono PCM) | — | **녹음(D-015)**: renderer 가 VAD 무관 연속 PCM 을 **~1초 배칭**으로 보내면 main `WavWriter` 가 `recordings/<meetingId>.wav` 기록(+mock main-STT 공급). main 에서 타입 정규화·2MB 상한(Audit F-8) |
| `transcript.push` | `{meetingId, text, startMs, endMs}` | `{seq}` | **renderer 로컬 STT(D-009)가 확정한 자막 1건을 main에 적재** → 즉시 저장(`transcript.final` echo), 후보정은 백그라운드(D-010 → `transcript.updated`) |
| `doc.generate` | `{meetingId, kind:'기획안'\|'회의록'\|'액션아이템'}` | `GeneratedDoc` | 생성물 생성. 진행 중 `doc.progress` 스트리밍. model 라벨은 main 이 기록(Audit R-4) |
| `doc.delete` | `{docId}` | `{docId}` | 생성물 삭제 |
| `doc.export` | `{docId}` | `{path}` | Markdown 내보내기(볼트, D-008). **폴더는 main 설정(exportFolder)만 사용** — renderer 경로 지정 불가(Audit F-2) |
| `meeting.list` | `{}` | `Meeting[]` | 회의 목록 |
| `meeting.get` | `{meetingId}` | `{meeting, segments, analysis, documents}` | 상세 |
| `meeting.delete` | `{meetingId}` | ok | 삭제(오디오+row). 진행 중 회의면 먼저 정상 종료(Audit R-9) |
| `settings.get` / `settings.set` | key/value | — | 앱 설정. **set 은 허용 키·타입 화이트리스트 검증**(validate.ts, Audit F-4) |
| `secrets.set` | `{provider, key}` | `{encrypted}` | API 키 → safeStorage(값 반환 안 함, D-005). provider 는 `anthropic` 만 |
| `secrets.has` | `{provider}` | `{present:boolean}` | 키 존재 여부만 |
| `secrets.delete` | `{provider}` | `{deleted}` | 저장된 키 삭제 |

## 이벤트 (main → renderer, `subscribe`)

| 이벤트 | 페이로드 | 설명 |
|---|---|---|
| `transcript.partial` | `{meetingId, text, at}` | 진행 중(비확정) 자막 — mock 경로. whisper 는 renderer 엔진이 store 에 직접(라이브 부분전사) |
| `transcript.final` | `{meetingId, seg}` | 확정 세그먼트(저장됨) |
| `transcript.updated` | `{meetingId, seg}` | **후보정(D-010) 완료** — 저장된 세그먼트 텍스트 교체(비차단) |
| `analysis.update` | `{meetingId, state}` | 실시간 분석 갱신(D-006, 상한 capAnalysis 적용) |
| `meeting.status` | `{meetingId, status, elapsedMs, level}` | 상태. level: mock=데모값, whisper=-1(renderer 가 실측 RMS 직접, Audit R-1) |
| `doc.progress` | `{meetingId, kind, text}` | **문서 생성 스트리밍**(누적 부분 본문, 300ms 스로틀). text='' = 완료 신호 |
| `error` | `{scope, code, message}` | 어댑터 실패 등(자막/녹음은 계속, 원칙5) |

## 미디어 라우트 (app:// 프로토콜)
- `app://local/audio/<meetingId>` — 해당 회의 녹음(WAV) 스트림. main 이 **DB 의 audio_path + recordings 디렉터리 내부**일 때만 서빙(임의 파일 노출 차단). CSP `media-src 'self'`.

## 규약
- 명령은 `{ok, data?, error?}` envelope. **에러 코드 보존**: `NO_API_KEY`·`INVALID_API_KEY`·`RATE_LIMIT`·`BAD_INPUT` 등이 renderer 까지 전달(Audit C-2).
- 모든 invoke 입력은 main 경계에서 검증(`src/main/ipc/validate.ts`, Audit C-1).
- `audio.push`는 fire-and-forget — renderer 1초 배칭, main 크기 상한.
- **renderer는 DB/키/네트워크에 직접 닿지 않는다** — 전부 이 채널 경유(원칙8).
- 계약 변경 시 이 페이지를 **먼저** 갱신(코드↔위키 정합, CLAUDE 상시규칙4).

## Related
- [[Backend]]
- [[Frontend]]
- [[Architecture]]
