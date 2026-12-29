// drgn voice desktop shell. It opens the web app from the drgn voice server, so
// cookies, the WebSocket and WebRTC all run exactly as in a browser, and adds
// what a browser tab cannot do: shortcuts while another app has focus, a
// screen/window picker with smoother capture, drgn:// links, updates, and a
// tray icon that keeps the call going.

import {
  app,
  BrowserWindow,
  desktopCapturer,
  ipcMain,
  Menu,
  nativeImage,
  nativeTheme,
  powerMonitor,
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
import { GPU_MODES, type GpuMode, type Invite, type ShortcutAction } from '@drgn/core/desktop'
import { ScreenCapture } from './capture'
import { loadConfig, saveConfig, type Bounds } from './config'
import { applyGpuMode, gpuState } from './gpu'
import { inviteIn, parseLink, SCHEME } from './links'
import { GlobalShortcuts, SHORTCUT_ACTIONS } from './shortcuts'
import { text } from './strings'
import { Updates } from './updates'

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

const shortcuts = new GlobalShortcuts((shortcut) => win?.webContents.send('shortcut', shortcut))
// The engine reads this once, before the app is ready.
const gpuMode: GpuMode = GPU_MODES.includes(config.gpu!) ? config.gpu! : 'auto'
applyGpuMode(gpuMode)

const capture = new ScreenCapture()
const updates = new Updates(() => {
  updateTray()
  announceUpdate()
})

/** A link waiting for the page to be ready for it. */
let invite: Invite | null = inviteIn(process.argv)
/** The page listens for links. It does once the user is signed in. */
let takesInvites = false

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
  leavePage()
  void win.loadFile(OFFLINE_PAGE, { query: { server: new URL(server).host, detail } })
}

function showServer() {
  // /app skips the home page, which is for visitors of the website.
  void win?.loadURL(`${server}/app`)
}

/** Ends everything the page had going; it is about to be replaced, or gone. */
function leavePage() {
  shortcuts.clear()
  capture.stop()
  takesInvites = false
  for (const resolve of pendingPicks.values()) resolve(null)
  pendingPicks.clear()
}

// ---- Links and updates ----------------------------------------------------

function openInvite(next: Invite | null) {
  if (next) invite = next
  if (app.isReady()) showWindow()
  deliverInvite()
}

function deliverInvite() {
  if (!invite || !takesInvites || !win) return
  win.webContents.send('invite', invite)
  invite = null
}

function announceUpdate() {
  if (updates.ready) win?.webContents.send('update-ready', updates.ready.version, updates.ready.manual)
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
      additionalArguments: [`--drgn-version=${app.getVersion()}`, ...(capture.available && gpuMode !== 'cpu' ? ['--drgn-capture'] : [])],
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
    // The page puts a stream into an empty window of its own and fills it itself.
    if (url === '' || url === 'about:blank') {
      return {
        action: 'allow',
        overrideBrowserWindowOptions: { icon: ICON, autoHideMenuBar: true, backgroundColor: '#000000', minWidth: 320, minHeight: 180 },
      }
    }
    openExternal(url)
    return { action: 'deny' }
  })
  contents.on('did-start-navigation', ({ isMainFrame, isSameDocument }) => {
    if (isMainFrame && !isSameDocument) leavePage()
  })
  contents.on('did-fail-load', (_event, code, description, url, isMainFrame) => {
    // -3 is an aborted load, e.g. a newer navigation replaced it.
    if (!isMainFrame || code === -3 || !isServer(url)) return
    showOffline(description)
  })
  contents.on('render-process-gone', leavePage)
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
  tray.on('click', showWindow)
  updateTray()
}

function updateTray() {
  const t = text()
  const { ready } = updates
  tray?.setContextMenu(
    Menu.buildFromTemplate([
      { label: t.open, click: showWindow },
      ...(ready ? [{ label: (ready.manual ? t.download : t.update)(ready.version), click: installUpdate }] : []),
      { type: 'separator' },
      { label: t.quit, click: () => app.quit() },
    ]),
  )
}

function installUpdate() {
  // macOS closes the windows before it says that the app is quitting.
  if (!updates.ready?.manual) quitting = true
  updates.install()
}

function restart() {
  // Quitting would install a waiting update anyway, and that comes with a start of its own.
  if (updates.ready && !updates.ready.manual) return installUpdate()
  // A link that opened the app has been followed already.
  app.relaunch({ args: process.argv.slice(1).filter((arg) => !inviteIn([arg])) })
  app.quit()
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
        capture.picked(source)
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
  ipcMain.handle('shortcut:set', (event, action: unknown, key: unknown) => {
    if (!fromServer(event) || !SHORTCUT_ACTIONS.includes(action as ShortcutAction)) return false
    return shortcuts.set(action as ShortcutAction, typeof key === 'string' && key.length <= 48 ? key : null)
  })

  ipcMain.on('invite:listen', (event) => {
    if (!fromServer(event)) return
    takesInvites = true
    deliverInvite()
  })

  ipcMain.handle('idle:seconds', (event) => (fromServer(event) ? powerMonitor.getSystemIdleTime() : 0))

  ipcMain.on('update:listen', (event) => {
    if (fromServer(event)) announceUpdate()
  })
  ipcMain.on('update:install', (event) => {
    if (fromServer(event)) installUpdate()
  })

  ipcMain.handle('gpu:state', (event) => (fromServer(event) ? gpuState(gpuMode, config.gpu ?? 'auto') : null))
  ipcMain.handle('gpu:choose', (event, mode: unknown) => {
    if (!fromServer(event)) return null
    if (GPU_MODES.includes(mode as GpuMode)) {
      config.gpu = mode as GpuMode
      saveConfig(config)
    }
    return gpuState(gpuMode, config.gpu ?? 'auto')
  })
  ipcMain.on('gpu:restart', (event) => {
    if (fromServer(event)) restart()
  })

  ipcMain.handle('capture:start', (event, options: unknown) => {
    if (!fromServer(event)) return null
    const { width, height, fps } = (options ?? {}) as Record<string, unknown>
    if (![width, height, fps].every((n) => typeof n === 'number' && Number.isInteger(n) && n > 0)) return null
    const page = event.sender
    return capture.start({ width, height, fps } as { width: number; height: number; fps: number }, page, () => {
      if (!page.isDestroyed()) page.send('capture:end')
    })
  })
  ipcMain.on('capture:stop', (event) => {
    if (fromServer(event)) capture.stop()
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
  // The installed package registers the links on macOS and Linux.
  if (process.platform === 'win32' && app.isPackaged) app.setAsDefaultProtocolClient(SCHEME)
  app.on('second-instance', (_event, argv) => openInvite(inviteIn(argv)))
  app.on('open-url', (event, url) => {
    event.preventDefault()
    openInvite(parseLink(url))
  })
  app.on('before-quit', () => {
    quitting = true
  })
  app.on('will-quit', () => {
    shortcuts.clear()
    capture.stop()
  })
  app.on('activate', showWindow)
  app.on('window-all-closed', () => {
    // Stays in the tray; quitting is explicit.
  })
  app.on('web-contents-created', (_event, contents) => {
    contents.on('will-attach-webview', (event) => event.preventDefault())
    // Of the windows opened by the page. The main one replaces these below.
    contents.setWindowOpenHandler(() => ({ action: 'deny' }))
    contents.on('will-navigate', (event) => {
      if (contents !== win?.webContents) event.preventDefault()
    })
  })

  void app.whenReady().then(() => {
    // The macOS menu carries Cmd+Q, copy and paste; elsewhere it is not needed.
    if (process.platform !== 'darwin') Menu.setApplicationMenu(null)
    configureSession()
    registerIpc()
    createWindow()
    createTray()
    updates.start()
  })
}
