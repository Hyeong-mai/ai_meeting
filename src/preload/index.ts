import { contextBridge, ipcRenderer } from 'electron'
import { CMD, EVENT_CHANNELS } from '@shared/channels'
import type { MnaiApi } from '@shared/api'
import type { StartMeetingOpts, GenerateDocOpts, PushSegmentInput } from '@shared/types'

// contextIsolation=true + 화이트리스트만 노출 (Principles §8, wiki/API.md)
const api: MnaiApi = {
  meeting: {
    start: (opts: StartMeetingOpts) => ipcRenderer.invoke(CMD.meetingStart, opts),
    pause: () => ipcRenderer.invoke(CMD.meetingPause),
    resume: () => ipcRenderer.invoke(CMD.meetingResume),
    stop: () => ipcRenderer.invoke(CMD.meetingStop),
    list: () => ipcRenderer.invoke(CMD.meetingList),
    get: (meetingId: string) => ipcRenderer.invoke(CMD.meetingGet, { meetingId }),
    delete: (meetingId: string) => ipcRenderer.invoke(CMD.meetingDelete, { meetingId }),
    rename: (meetingId: string, title: string) => ipcRenderer.invoke(CMD.meetingRename, { meetingId, title })
  },
  audio: {
    push: (pcm: Int16Array) => ipcRenderer.send(CMD.audioPush, pcm)
  },
  transcript: {
    push: (input: PushSegmentInput) => ipcRenderer.invoke(CMD.transcriptPush, input)
  },
  doc: {
    generate: (opts: GenerateDocOpts) => ipcRenderer.invoke(CMD.docGenerate, opts),
    delete: (docId: string) => ipcRenderer.invoke(CMD.docDelete, { docId }),
    export: (docId: string) => ipcRenderer.invoke(CMD.docExport, { docId })
  },
  settings: {
    get: (key?: string) => ipcRenderer.invoke(CMD.settingsGet, key),
    set: (key: string, value: unknown) => ipcRenderer.invoke(CMD.settingsSet, { key, value })
  },
  secrets: {
    set: (provider: string, key: string) => ipcRenderer.invoke(CMD.secretsSet, { provider, key }),
    has: (provider: string) => ipcRenderer.invoke(CMD.secretsHas, { provider }),
    delete: (provider: string) => ipcRenderer.invoke(CMD.secretsDelete, { provider })
  },
  on: (channel: string, cb: (payload: unknown) => void) => {
    if (!EVENT_CHANNELS.includes(channel as never)) {
      console.warn(`[preload] 허용되지 않은 이벤트 채널: ${channel}`)
      return () => {}
    }
    const listener = (_e: unknown, payload: unknown): void => cb(payload)
    ipcRenderer.on(channel, listener)
    return () => ipcRenderer.removeListener(channel, listener)
  }
}

contextBridge.exposeInMainWorld('mnai', api)
