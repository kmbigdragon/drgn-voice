// Contract between the web app and the desktop (Electron) shell. The shell's
// preload script exposes an object of this shape as `window.drgnDesktop`;
// in a browser it is absent and the web app keeps its browser behaviour.

/** Push-to-talk edges from the global keyboard/mouse hook. */
export type DesktopShortcut = 'ptt-down' | 'ptt-up'

export type CaptureSource = {
  id: string
  name: string
  kind: 'screen' | 'window'
  /** data: URL of a small preview image. */
  thumbnail: string
  /** data: URL of the window's app icon, when there is one. */
  icon?: string
}

/** The source to share, with or without system audio; null cancels. */
export type SourcePick = { id: string; audio: boolean } | null

/** Shows sources to choose from. `audio` says whether system audio can be added. */
export type SourcePicker = (sources: CaptureSource[], audio: boolean) => Promise<SourcePick>

export interface DesktopBridge {
  readonly platform: 'win32' | 'darwin' | 'linux'
  /** App version, e.g. "0.1.0". */
  readonly version: string
  /**
   * Watches a push-to-talk key (a KeyboardEvent.code, or Mouse3/Mouse4/Mouse5)
   * in every app, not only this window; null stops watching. Resolves false
   * when the key cannot be watched globally, so the page should listen itself.
   */
  setPushToTalk(key: string | null): Promise<boolean>
  /** Returns a function that removes the listener. */
  onShortcut(listener: (shortcut: DesktopShortcut) => void): () => void
  /** Registers the screen-share source picker. Returns a function that removes it. */
  onPickSource(picker: SourcePicker): () => void
}

export function desktop(): DesktopBridge | undefined {
  return (globalThis as { drgnDesktop?: DesktopBridge }).drgnDesktop
}
