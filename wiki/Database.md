---
title: Database
type: database
project: meetNoteAI
updated: 2026-08-24
tags: [database, project/meetnoteai]
---

# Database — meetNoteAI

> 로컬 **SQLite**(better-sqlite3, main 프로세스). 명시적 SQL(원칙3) + 증분 마이그레이션(원칙2). 서버 DB 없음.
> 오디오 원본은 파일시스템(WAV/opus), DB엔 **경로만** 저장.

## 스키마 (계획 v1)

### `meetings`
| 컬럼 | 타입 | 설명 |
|---|---|---|
| id | TEXT PK | uuid |
| title | TEXT | 회의 제목(기본=날짜, 편집 가능) |
| started_at | INTEGER | epoch ms |
| ended_at | INTEGER? | null=진행중 |
| status | TEXT | recording / paused / done / error |
| audio_path | TEXT? | 로컬 파일 경로 |
| stt_provider | TEXT | whisper / clova / mock |
| lang | TEXT | 기본 'ko' |

### `transcript_segments`
| 컬럼 | 타입 | 설명 |
|---|---|---|
| id | TEXT PK | |
| meeting_id | TEXT FK | → meetings.id |
| seq | INTEGER | 순서 |
| start_ms | INTEGER | 회의 시작 기준 |
| end_ms | INTEGER | |
| speaker | TEXT? | 화자(Future, D-007). MVP=null |
| text | TEXT | 확정 자막 |
- 인덱스: `(meeting_id, seq)`. 부분(비확정) 자막은 저장 안 함(UI 전용).

### `analyses`  (증분 스냅샷, D-006)
| 컬럼 | 타입 | 설명 |
|---|---|---|
| id | TEXT PK | |
| meeting_id | TEXT FK | |
| created_at | INTEGER | |
| kind | TEXT | keyword / topic / action / decision / question / summary |
| payload_json | TEXT | 구조화 결과(JSON 직렬화) |
- 최신 상태 = kind별 최신 row 병합. 이력 보존(추적/디버그용).

### `documents`  (생성물)
| 컬럼 | 타입 | 설명 |
|---|---|---|
| id | TEXT PK | |
| meeting_id | TEXT FK | |
| kind | TEXT | 기획안 / 회의록 / 액션아이템 / (Future) PRD |
| title | TEXT | |
| content_md | TEXT | Markdown 본문 |
| model | TEXT | 생성 모델(sonnet/opus/mock) |
| created_at | INTEGER | |
| exported_path | TEXT? | 볼트로 내보낸 경로(D-008), null=미내보냄 |

### `schema_migrations`
| 컬럼 | 타입 |
|---|---|
| version | INTEGER PK |
| applied_at | INTEGER |
- 부팅 시 현재 버전과 대조해 미적용 마이그레이션만 순차 적용(원칙2, 통째 재작성 금지).

### 설정/비밀
- 앱 설정(경로·주기·provider)은 `electron-store`(JSON) 또는 `settings` 테이블. **API 키는 DB에 저장하지 않는다** — OS 키체인(keytar), D-005·원칙8.

## 데이터 정책
- **로컬 전용**(D-005). 삭제는 사용자 명시 액션에서만(회의 삭제 → 오디오 파일+row 함께). 파괴적 연산은 확인 후(원칙2, CLAUDE 안전제약).
- PII(자막·오디오)는 로그에 남기지 않음.

## Related
- [[Backend]]
- [[Architecture]]
- [[Decisions]]
