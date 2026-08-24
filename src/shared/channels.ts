// IPC 채널 이름 상수 (wiki/API.md). preload 화이트리스트와 main 핸들러가 공유.

export const CMD = {
  meetingStart: 'meeting.start',
  meetingPause: 'meeting.pause',
  meetingResume: 'meeting.resume',
  meetingStop: 'meeting.stop',
  meetingList: 'meeting.list',
  meetingGet: 'meeting.get',
  meetingDelete: 'meeting.delete',
  meetingRename: 'meeting.rename',
  audioPush: 'audio.push',
  transcriptPush: 'transcript.push',
  docGenerate: 'doc.generate',
  docDelete: 'doc.delete',
  docExport: 'doc.export',
  settingsGet: 'settings.get',
  settingsSet: 'settings.set',
  secretsSet: 'secrets.set',
  secretsHas: 'secrets.has',
  secretsDelete: 'secrets.delete'
} as const

export const EVT = {
  transcriptPartial: 'transcript.partial',
  transcriptFinal: 'transcript.final',
  /** 후보정(D-010)이 저장된 세그먼트 텍스트를 비차단으로 교정했을 때 */
  segmentUpdated: 'transcript.updated',
  analysisUpdate: 'analysis.update',
  meetingStatus: 'meeting.status',
  /** 문서 생성 스트리밍 진행(부분 텍스트) — 생성 완료 전 UI 미리보기용 */
  docProgress: 'doc.progress',
  error: 'error'
} as const

export type EventChannel = (typeof EVT)[keyof typeof EVT]
export const EVENT_CHANNELS = Object.values(EVT) as EventChannel[]
