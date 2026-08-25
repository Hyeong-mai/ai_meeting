import { join, normalize, sep } from 'path'
import { pathToFileURL } from 'url'
import { app, BrowserWindow, protocol, net, shell, session, desktopCapturer } from 'electron'
import { initDb, closeDb } from './db/database'
import { repo } from './db/repository'
import { MeetingOrchestrator } from './services/MeetingOrchestrator'
import { registerIpc } from './ipc/handlers'
import { log } from './log'

// 프로덕션 렌더러는 file:// 대신 커스텀 표준 스킴으로 서빙한다(리뷰 확정 결함 수정).
// 이유: file:// 오리진엔 Cache Storage 가 없어 transformers.js 가 Whisper 모델(~145MB)을
// 매 실행마다 HF CDN 에서 재다운로드한다. standard+secure 스킴이면 캐시가 동작한다.
// stream: 녹음 재생(app://local/audio/<id>) 미디어 응답용.
protocol.registerSchemesAsPrivileged([
  { scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } }
])

let mainWindow: BrowserWindow | null = null
let orch: MeetingOrchestrator | null = null

// 프로덕션 CSP (dev 는 Vite HMR 인라인 프리앰블 때문에 미적용).
// connect-src: HF CDN(모델 다운로드)만 허용 — 자막 PII 를 임의 오리진으로 fetch 하는 경로를 차단.
// script-src 'wasm-unsafe-eval'+blob:: onnxruntime WASM 컴파일 + AudioWorklet(Blob URL) 허용.
// media-src 'self': 녹음(WAV) 재생 — app://local/audio/<meetingId>.
const PROD_CSP = [
  "default-src 'self'",
  "script-src 'self' 'wasm-unsafe-eval' blob:",
  "worker-src 'self' blob:",
  "connect-src 'self' https://huggingface.co https://*.huggingface.co https://*.hf.co data: blob:",
  "img-src 'self' data:",
  "media-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "object-src 'none'",
  "frame-src 'none'"
].join('; ')

function registerAppProtocol(): void {
  const rendererRoot = normalize(join(__dirname, '../renderer'))
  protocol.handle('app', async (req) => {
    const { pathname } = new URL(req.url)
    const rel = pathname === '/' || pathname === '' ? 'index.html' : pathname.replace(/^\//, '')

    // 녹음 재생 라우트: app://local/audio/<meetingId> → 해당 회의의 WAV 를 스트림으로 응답.
    // DB 에 기록된 audio_path 이면서 recordings 디렉터리 안일 때만 서빙(임의 파일 노출 차단).
    if (rel.startsWith('audio/')) {
      const meetingId = decodeURIComponent(rel.slice('audio/'.length))
      const meeting = repo.getMeeting(meetingId)
      if (!meeting?.audioPath) return new Response('not found', { status: 404 })
      const recordingsDir = normalize(join(app.getPath('userData'), 'recordings'))
      const audioPath = normalize(meeting.audioPath)
      if (!audioPath.startsWith(recordingsDir + sep)) return new Response('forbidden', { status: 403 })
      return net.fetch(pathToFileURL(audioPath).toString())
    }

    const filePath = normalize(join(rendererRoot, rel))
    // 경로 탈출 차단 — 접두사에 구분자까지 포함해 형제 디렉터리(renderer-xxx) 우회 방지(Audit F-7)
    if (!filePath.startsWith(rendererRoot + sep)) {
      return new Response('forbidden', { status: 403 })
    }
    const res = await net.fetch(pathToFileURL(filePath).toString())
    if (filePath.endsWith('.html')) {
      const headers = new Headers(res.headers)
      headers.set('Content-Security-Policy', PROD_CSP)
      return new Response(res.body, { status: res.status, headers })
    }
    return res
  })
}

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 900,
    minHeight: 600,
    show: false,
    title: 'meetNoteAI',
    autoHideMenuBar: true,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      // sandbox 는 Electron 기본값(true) 유지 — 렌더러가 원격 모델/WASM 을 실행하므로 필수(리뷰 확정).
      contextIsolation: true,
      nodeIntegration: false
    }
  })

  mainWindow.on('ready-to-show', () => mainWindow?.show())

  const rendererUrl = process.env['ELECTRON_RENDERER_URL']
  if (rendererUrl) {
    mainWindow.loadURL(rendererUrl)
  } else {
    mainWindow.loadURL('app://local/index.html')
  }
}

/** main → renderer 이벤트 브리지 */
function emit(channel: string, payload: unknown): void {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send(channel, payload)
  }
}

app.whenReady().then(() => {
  registerAppProtocol()

  // 권한 자동 승인: 마이크·시스템오디오는 회의 캡처의 핵심 기능이라 프롬프트 없이 허용한다.
  // 그 외(지오로케이션·알림 등)는 거부 — local-first, 불필요 권한 차단(D-005).
  // 'media'=Chromium getUserMedia(마이크/카메라) · 'display-capture'=getDisplayMedia(시스템 오디오 loopback).
  const ALLOWED_PERMISSIONS = new Set(['media', 'audioCapture', 'videoCapture', 'display-capture'])
  session.defaultSession.setPermissionRequestHandler((_wc, permission, callback) => {
    callback(ALLOWED_PERMISSIONS.has(permission))
  })
  session.defaultSession.setPermissionCheckHandler((_wc, permission) => ALLOWED_PERMISSIONS.has(permission))

  // 시스템 오디오 loopback (PRD MVP #1 — 온라인 회의 상대방 목소리, Windows WASAPI).
  // renderer 의 getDisplayMedia({audio:true,video:true}) 를 피커 없이 승인하고 audio='loopback' 을 붙인다.
  // renderer 는 video 트랙을 즉시 stop 하고 오디오만 사용한다(화면은 캡처·저장하지 않음).
  session.defaultSession.setDisplayMediaRequestHandler((_request, callback) => {
    desktopCapturer
      .getSources({ types: ['screen'] })
      .then((sources) => {
        if (sources.length) callback({ video: sources[0], audio: 'loopback' })
        else callback({}) // 소스 없음 → 거부(렌더러에서 에러로 처리, §5)
      })
      .catch(() => callback({}))
  })

  // 네비게이션/새 창 가드(리뷰 확정): 렌더러가 앱 오리진 밖으로 이동하거나 창을 여는 것을 차단.
  app.on('web-contents-created', (_e, contents) => {
    contents.setWindowOpenHandler(({ url }) => {
      if (url.startsWith('https://')) void shell.openExternal(url)
      return { action: 'deny' }
    })
    contents.on('will-navigate', (e, url) => {
      const dev = process.env['ELECTRON_RENDERER_URL']
      const allowed = (dev && url.startsWith(dev)) || url.startsWith('app://local/')
      if (!allowed) e.preventDefault()
    })
  })

  initDb()
  // 비정상 종료(강제 종료·크래시)로 남은 recording/paused 고아 레코드를 마감(Audit R-8)
  const repaired = repo.repairOrphanMeetings()
  if (repaired > 0) log.info('db', `비정상 종료 회의 ${repaired}건을 done 으로 정리`)
  orch = new MeetingOrchestrator(emit)
  registerIpc(orch)
  createWindow()

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

// 종료 정리(Audit R-8): 진행 중 회의를 정상 종료(WAV 헤더 확정·status 마감)한 뒤 DB 를 닫는다.
let quitCleanupDone = false
app.on('before-quit', (e) => {
  if (quitCleanupDone) return
  quitCleanupDone = true
  if (orch?.activeMeetingId) {
    e.preventDefault()
    orch
      .stop()
      .catch(() => {})
      .finally(() => {
        closeDb()
        app.quit()
      })
  } else {
    closeDb()
  }
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
