// Runs in the page's renderer, isolated from it, and exposes a narrow API:
// `drgnDesktop` on the server's page, `drgnOffline` on the local offline page.

import { contextBridge, ipcRenderer } from 'electron'
import type { CaptureSource, DesktopBridge, DesktopShortcut, SourcePick, SourcePicker } from '@drgn/core/desktop'

const version = process.argv.find((a) => a.startsWith('--drgn-version='))?.slice('--drgn-version='.length) ?? ''
const platform = process.platform as DesktopBridge['platform']

if (location.protocol === 'file:') {
  contextBridge.exposeInMainWorld('drgnOffline', { retry: () => ipcRenderer.send('offline:retry') })
} else {
  const listeners = new Set<(shortcut: DesktopShortcut) => void>()
  let picker: SourcePicker | null = null

  ipcRenderer.on('shortcut', (_event, shortcut: DesktopShortcut) => {
    for (const listener of listeners) listener(shortcut)
  })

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
    setPushToTalk: (key) => ipcRenderer.invoke('ptt:set', key),
    onShortcut(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    onPickSource(next) {
      picker = next
      return () => {
        if (picker === next) picker = null
      }
    },
  }
  contextBridge.exposeInMainWorld('drgnDesktop', bridge)
}
