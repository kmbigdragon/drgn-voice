// Finds new versions among the project's GitHub releases, downloads them in the
// background and installs them on request, or on Windows when the app quits.

import { app, shell } from 'electron'
import { autoUpdater } from 'electron-updater'

/** Set at build time when the app is signed. macOS only replaces signed apps. */
declare const __DRGN_SIGNED__: boolean

const DOWNLOAD_PAGE = 'https://github.com/kmbigdragon/drgn-voice/releases/latest'
const CHECK_EVERY = 4 * 60 * 60 * 1000

export type Update = {
  version: string
  /** The app cannot replace itself here: install() opens the download page. */
  manual: boolean
}

export class Updates {
  ready: Update | null = null
  private readonly manual = process.platform === 'darwin' && !__DRGN_SIGNED__

  constructor(private readonly onReady: () => void) {}

  start() {
    // Only an installed app has a place to put a new version.
    if (!app.isPackaged) return
    autoUpdater.logger = null
    autoUpdater.autoDownload = !this.manual
    // Installing asks for the administrator password on Linux, which must not
    // come up out of nowhere on quitting.
    autoUpdater.autoInstallOnAppQuit = process.platform === 'win32'
    // Otherwise every check carries an id that is unique to this computer.
    autoUpdater.requestHeaders = { 'x-user-staging-id': '00000000-0000-0000-0000-000000000000' }
    autoUpdater.on('update-available', ({ version }) => {
      if (this.manual) this.announce(version)
    })
    autoUpdater.on('update-downloaded', ({ version }) => this.announce(version))
    autoUpdater.on('error', (error) => console.error('update failed:', error.message))

    // Failures (offline, no release yet) are reported by the event above.
    const check = () => void autoUpdater.checkForUpdates().catch(() => {})
    check()
    setInterval(check, CHECK_EVERY)
  }

  install() {
    if (!this.ready) return
    if (this.manual) void shell.openExternal(DOWNLOAD_PAGE)
    else autoUpdater.quitAndInstall(true, true)
  }

  private announce(version: string) {
    if (this.ready?.version === version) return
    this.ready = { version, manual: this.manual }
    this.onReady()
  }
}
