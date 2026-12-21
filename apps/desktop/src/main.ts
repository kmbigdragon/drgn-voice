// drgn voice desktop shell. It opens the web app from the drgn voice server, so
// cookies, the WebSocket and WebRTC all run exactly as in a browser, and adds
// what a browser tab cannot do: push-to-talk while another app has focus, a
// screen/window picker, and a tray icon that keeps the call going.

import {
  app,
  BrowserWindow,
  desktopCapturer,
  ipcMain,
  Menu,
  nativeImage,
  nativeTheme,
  screen,
  session,
  shell,
  Tray,
  type DesktopCapturerSource,
  type IpcMainEvent,
  type IpcMainInvokeEvent,
  type MenuItemConstructorOptions,
} from 'electron'
import path from 'node:path'
import { loadConfig, saveConfig, type Bounds } from './config'
import { GlobalPushToTalk } from './ptt'
import { text } from './strings'

type PickedSource = { id: string; audio: boolean } | null

const APP_ID = 'app.drgn.voice'
const OFFLINE_PAGE = path.join(__dirname, 'offline.html')
const ICON = path.join(__dirname, 'icon.png')
const TRAY_ICON = path.join(__dirname, process.platform === 'darwin' ? 'trayTemplate.png' : 'icon.png')

/** Permissions a voice and video chat needs. Everything else is refused. */
const ALLOWED_PERMISSIONS = new Set([
  'media',
  'display-capture',
  'notifications',
  'clipboard-sanitized-write',
  'fullscreen',
  'speaker-selection',
  'screen-wake-lock',
])

/** Origin of the server, fixed at build time from DRGN_SERVER (see .env). */
declare const __DRGN_SERVER__: string

const config = loadConfig()
// DRGN_URL points an unpackaged build somewhere else, e.g. the Vite dev server.
const server = (!app.isPackaged && originOf(process.env.DRGN_URL)) || __DRGN_SERVER__
let win: BrowserWindow | null = null
let tray: Tray | null = null
let quitting = false
let pickSeq = 0
const pendingPicks = new Map<number, (pick: PickedSource) => void>()

const ptt = new GlobalPushToTalk((down) => win?.webContents.send('shortcut', down ? 'ptt-down' : 'ptt-up'))

// ---- Origin checks --------------------------------------------------------

function originOf(url: string | undefined | null): string | null {
  try {
    return url ? new URL(url).origin : null
  } catch {
    return null
  }
}

function isServer(url: string | undefined | null): boolean {
  return originOf(url) === server
}

function isOffline(url: string | undefined | null): boolean {
  return !!url && url.startsWith('file:') && decodeURIComponent(new URL(url).pathname).endsWith('/offline.html')
}

/** IPC from the server's page in our window, and nowhere else. */
function fromServer(event: IpcMainEvent | IpcMainInvokeEvent): boolean {
  return event.sender === win?.webContents && isServer(event.senderFrame?.url)
}

function fromOffline(event: IpcMainEvent | IpcMainInvokeEvent): boolean {
  return event.sender === win?.webContents && isOffline(event.senderFrame?.url)
}

function openExternal(url: string) {
  if (/^https?:\/\//i.test(url)) void shell.openExternal(url)
}

// ---- Pages ----------------------------------------------------------------

/** Shown when the server cannot be reached; it retries on its own. */
function showOffline(detail: string) {
  if (!win) return
  ptt.set(null)
  resolvePicks()
  void win.loadFile(OFFLINE_PAGE, { query: { server: new URL(server).host, detail } })
}

function showServer() {
  // /app skips the home page, which is for visitors of the website.
  void win?.loadURL(`${server}/app`)
}

/** Ends any open picker; the page that asked is gone. */
function resolvePicks() {
  for (const resolve of pendingPicks.values()) resolve(null)
  pendingPicks.clear()
}

// ---- Window ---------------------------------------------------------------

function restoredBounds(): Partial<Bounds> {
  const saved = config.bounds
  if (!saved) return { width: 1280, height: 800 }
  const visible =
    saved.x === undefined ||
    saved.y === undefined ||
    screen.getAllDisplays().some(({ workArea: a }) => {
      const x = saved.x ?? 0
      const y = saved.y ?? 0
      return x + 80 > a.x && x < a.x + a.width - 80 && y >= a.y - 8 && y < a.y + a.height - 80
    })
  return visible ? saved : { width: saved.width, height: saved.height }
}

function rememberBounds() {
  if (!win) return
  const { x, y, width, height } = win.getNormalBounds()
  config.bounds = { x, y, width, height, maximized: win.isMaximized() }
  saveConfig(config)
}

function createWindow() {
  const bounds = restoredBounds()
  win = new BrowserWindow({
    ...bounds,
    minWidth: 900,
    minHeight: 600,
    show: false,
    title: 'drgn voice',
    icon: ICON,
    autoHideMenuBar: true,
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#141518' : '#f3f5f7',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      webviewTag: false,
      spellcheck: false,
      // A call must keep sending and playing media while minimised or hidden.
      backgroundThrottling: false,
      autoplayPolicy: 'no-user-gesture-required',
      additionalArguments: [`--drgn-version=${app.getVersion()}`],
    },
  })
  if (config.bounds?.maximized) win.maximize()
  win.once('ready-to-show', () => win?.show())

  win.on('close', (event) => {
    rememberBounds()
    if (quitting) return
    // Closing keeps the app, and the call, running in the tray.
    event.preventDefault()
    win?.hide()
  })
  win.on('closed', () => {
    win = null
  })

  const contents = win.webContents
  contents.on('will-navigate', (event, url) => {
    if (isServer(url) || isOffline(url)) return
    event.preventDefault()
    openExternal(url)
  })
  contents.setWindowOpenHandler(({ url }) => {
    openExternal(url)
    return { action: 'deny' }
  })
  contents.on('did-start-navigation', ({ isMainFrame, isSameDocument }) => {
    if (isMainFrame && !isSameDocument) {
      ptt.set(null)
      resolvePicks()
    }
  })
  contents.on('did-fail-load', (_event, code, description, url, isMainFrame) => {
    // -3 is an aborted load, e.g. a newer navigation replaced it.
    if (!isMainFrame || code === -3 || !isServer(url)) return
    showOffline(description)
  })
  contents.on('render-process-gone', () => {
    ptt.set(null)
    resolvePicks()
  })
  contents.on('context-menu', (_event, params) => {
    const t = text()
    const items: MenuItemConstructorOptions[] = []
    if (params.isEditable) {
      items.push(
        { role: 'cut', label: t.cut },
        { role: 'copy', label: t.copy },
        { role: 'paste', label: t.paste },
        { type: 'separator' },
        { role: 'selectAll', label: t.selectAll },
      )
    } else if (params.selectionText.trim()) {
      items.push({ role: 'copy', label: t.copy })
    }
    if (params.linkURL && /^https?:/i.test(params.linkURL)) {
      items.push({ label: t.openLink, click: () => openExternal(params.linkURL) })
    }
    if (items.length) Menu.buildFromTemplate(items).popup({ window: win ?? undefined })
  })
  contents.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown') return
    const devtools = input.key === 'F12' || ((input.control || input.meta) && input.shift && input.key.toLowerCase() === 'i')
    if (devtools && !app.isPackaged) {
      contents.toggleDevTools()
      event.preventDefault()
    }
    if ((input.control || input.meta) && input.key.toLowerCase() === 'r') {
      contents.reload()
      event.preventDefault()
    }
  })

  showServer()
}

function showWindow() {
  if (!win) createWindow()
  if (!win) return
  if (win.isMinimized()) win.restore()
  win.show()
  win.focus()
}

function createTray() {
  const image = nativeImage.createFromPath(TRAY_ICON)
  if (process.platform === 'darwin') image.setTemplateImage(true)
  tray = new Tray(process.platform === 'darwin' ? image : image.resize({ width: 16, height: 16, quality: 'best' }))
  tray.setToolTip('drgn voice')
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: text().open, click: showWindow },
      { type: 'separator' },
      { label: text().quit, click: () => app.quit() },
    ]),
  )
  tray.on('click', showWindow)
}

// ---- Session: permissions and screen capture ------------------------------

function configureSession() {
  const ses = session.defaultSession
  ses.setPermissionRequestHandler((_contents, permission, callback, details) => {
    callback(ALLOWED_PERMISSIONS.has(permission) && isServer(details.requestingUrl))
  })
  ses.setPermissionCheckHandler((_contents, permission, origin) => ALLOWED_PERMISSIONS.has(permission) && isServer(origin))

  // getDisplayMedia: Electron has no built-in picker, so the page shows its
  // own (macOS 15+ uses the system picker instead and skips this handler).
  ses.setDisplayMediaRequestHandler(
    (request, callback) => {
      void (async () => {
        if (!win || !isServer(request.securityOrigin) || !request.videoRequested) return callback(null)
        let sources: DesktopCapturerSource[]
        try {
          sources = await desktopCapturer.getSources({
            types: ['screen', 'window'],
            thumbnailSize: { width: 320, height: 180 },
            fetchWindowIcons: true,
          })
        } catch (error) {
          console.error('listing capture sources failed', error)
          return callback(null)
        }
        const own = win.getMediaSourceId()
        sources = sources.filter((s) => s.id !== own)
        // Only Windows can capture system audio alongside a screen.
        const audio = request.audioRequested && process.platform === 'win32'
        const pick = await askForSource(sources, audio)
        const source = pick && sources.find((s) => s.id === pick.id)
        if (!source) return callback(null)
        callback({ video: source, ...(audio && pick.audio ? { audio: 'loopback' as const } : {}) })
      })()
    },
    { useSystemPicker: true },
  )
}

function askForSource(sources: DesktopCapturerSource[], audio: boolean): Promise<PickedSource> {
  if (!win) return Promise.resolve(null)
  const id = ++pickSeq
  const list = sources.map((s) => ({
    id: s.id,
    name: s.name,
    kind: s.id.startsWith('screen:') ? 'screen' : 'window',
    thumbnail: s.thumbnail.isEmpty() ? '' : `data:image/jpeg;base64,${s.thumbnail.toJPEG(75).toString('base64')}`,
    icon: s.appIcon && !s.appIcon.isEmpty() ? s.appIcon.resize({ width: 32 }).toDataURL() : undefined,
  }))
  showWindow()
  return new Promise((resolve) => {
    pendingPicks.set(id, resolve)
    win?.webContents.send('pick-source', id, list, audio)
  })
}

// ---- IPC ------------------------------------------------------------------

function registerIpc() {
  ipcMain.handle('ptt:set', (event, key: unknown) => {
    if (!fromServer(event)) return false
    return ptt.set(typeof key === 'string' && key.length <= 32 ? key : null)
  })

  ipcMain.on('source-picked', (event, id: unknown, pick: unknown) => {
    if (!fromServer(event) || typeof id !== 'number') return
    const resolve = pendingPicks.get(id)
    if (!resolve) return
    pendingPicks.delete(id)
    const p = pick as { id?: unknown; audio?: unknown } | null
    resolve(p && typeof p.id === 'string' ? { id: p.id, audio: p.audio === true } : null)
  })

  ipcMain.on('offline:retry', (event) => {
    if (fromOffline(event)) showServer()
  })
}

// ---- App lifecycle --------------------------------------------------------

if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  if (process.platform === 'win32') app.setAppUserModelId(APP_ID)
  app.on('second-instance', showWindow)
  app.on('before-quit', () => {
    quitting = true
  })
  app.on('will-quit', () => ptt.dispose())
  app.on('activate', showWindow)
  app.on('window-all-closed', () => {
    // Stays in the tray; quitting is explicit.
  })
  app.on('web-contents-created', (_event, contents) => {
    contents.on('will-attach-webview', (event) => event.preventDefault())
  })

  void app.whenReady().then(() => {
    // The macOS menu carries Cmd+Q, copy and paste; elsewhere it is not needed.
    if (process.platform !== 'darwin') Menu.setApplicationMenu(null)
    configureSession()
    registerIpc()
    createWindow()
    createTray()
  })
}
