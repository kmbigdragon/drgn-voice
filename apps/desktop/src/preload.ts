// Runs in the page's renderer, isolated from it, and exposes a narrow API:
// `drgnDesktop` on the server's page, `drgnOffline` on the local offline page.

import { contextBridge, ipcRenderer, sharedTexture } from 'electron'
import type { CaptureSource, DesktopBridge, DesktopShortcut, Invite, NativeCapture, SourcePick, SourcePicker } from '@drgn/core/desktop'

const version = process.argv.find((a) => a.startsWith('--drgn-version='))?.slice('--drgn-version='.length) ?? ''
const hasCapture = process.argv.includes('--drgn-capture')
const platform = process.platform as DesktopBridge['platform']

/** Passes what the main process sends on one channel to the page's listeners. */
function events<Args extends unknown[]>(channel: string) {
  const listeners = new Set<(...args: Args) => void>()
  ipcRenderer.on(channel, (_event, ...args) => {
    for (const listener of listeners) listener(...(args as Args))
  })
  return (listener: (...args: Args) => void) => {
    listeners.add(listener)
    return () => {
      listeners.delete(listener)
    }
  }
}

function nativeCapture(): NativeCapture {
  const listeners = new Set<(frame: VideoFrame) => void>()
  sharedTexture.setSharedTextureReceiver(async ({ importedSharedTexture: texture }) => {
    try {
      for (const listener of listeners) listener(texture.getVideoFrame())
    } finally {
      texture.release()
    }
  })
  return {
    start: (options) => ipcRenderer.invoke('capture:start', options),
    stop: () => ipcRenderer.send('capture:stop'),
    onFrame(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    onEnd: events('capture:end'),
  }
}

if (location.protocol === 'file:') {
  contextBridge.exposeInMainWorld('drgnOffline', { retry: () => ipcRenderer.send('offline:retry') })
} else if (location.protocol !== 'about:') {
  const onInvite = events<[Invite]>('invite')
  const onUpdateReady = events<[string, boolean]>('update-ready')
  let picker: SourcePicker | null = null

  ipcRenderer.on('pick-source', async (_event, id: number, sources: CaptureSource[], audio: boolean) => {
    let pick: SourcePick = null
    try {
      // A page without a picker (an older web build) shares the first screen.
      const fallback = sources.find((s) => s.kind === 'screen')
      pick = picker ? await picker(sources, audio) : fallback ? { id: fallback.id, audio: false } : null
    } catch {
      pick = null
    }
    ipcRenderer.send('source-picked', id, pick ? { id: String(pick.id), audio: pick.audio === true } : null)
  })

  const bridge: DesktopBridge = {
    platform,
    version,
    setPushToTalk: (key) => ipcRenderer.invoke('shortcut:set', 'ptt', key),
    setShortcut: (action, key) => ipcRenderer.invoke('shortcut:set', action, key),
    onShortcut: events<[DesktopShortcut]>('shortcut'),
    onPickSource(next) {
      picker = next
      return () => {
        if (picker === next) picker = null
      }
    },
    // Both may have come before the page listens, so it asks for them.
    onInvite(listener) {
      const remove = onInvite(listener)
      ipcRenderer.send('invite:listen')
      return remove
    },
    onUpdateReady(listener) {
      const remove = onUpdateReady(listener)
      ipcRenderer.send('update:listen')
      return remove
    },
    installUpdate: () => ipcRenderer.send('update:install'),
    idleSeconds: () => ipcRenderer.invoke('idle:seconds'),
    gpu: {
      state: () => ipcRenderer.invoke('gpu:state'),
      choose: (mode) => ipcRenderer.invoke('gpu:choose', mode),
      restart: () => ipcRenderer.send('gpu:restart'),
    },
    ...(hasCapture && { capture: nativeCapture() }),
  }
  contextBridge.exposeInMainWorld('drgnDesktop', bridge)
}
