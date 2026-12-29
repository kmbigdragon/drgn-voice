// Contract between the web app and the desktop (Electron) shell. The shell's
// preload script exposes an object of this shape as `window.drgnDesktop`;
// in a browser it is absent and the web app keeps its browser behaviour.
//
// The page comes from the server and may be newer than the installed app, so
// everything added after the first release is optional here.

/** What the global keyboard/mouse hook reports. */
export type DesktopShortcut = 'ptt-down' | 'ptt-up' | 'mute' | 'deafen'

/** Actions a key can be given that works in every app. */
export type ShortcutAction = 'ptt' | 'mute' | 'deafen'

/** A room to join, from a drgn:// link. `key` is its encryption key, if any. */
export type Invite = { code: string; key: string | null }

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

/**
 * Screen capture outside the browser engine, which cannot keep a steady 60
 * frames a second on displays faster than that.
 */
export interface NativeCapture {
  /**
   * Captures the screen picked last in the source picker, scaled down to fit.
   * Null when it was a window, or this computer cannot do it.
   */
  start(options: { width: number; height: number; fps: number }): Promise<{ width: number; height: number } | null>
  stop(): void
  /** Frames arrive one by one and must be closed. Returns a function that removes the listener. */
  onFrame(listener: (frame: VideoFrame) => void): () => void
  /** The capture ended by itself, e.g. the display was unplugged. */
  onEnd(listener: () => void): () => void
}

/** What draws, encodes and decodes: the graphics card, the processor, or whichever the engine trusts more. */
export type GpuMode = 'auto' | 'gpu' | 'cpu'

export const GPU_MODES: readonly GpuMode[] = ['auto', 'gpu', 'cpu']

export type GpuState = {
  /** The mode the app runs with. */
  running: GpuMode
  /** The mode it starts with the next time. */
  chosen: GpuMode
  /** What the graphics card really does. A mode is a wish: not every card can do everything. */
  uses: { rendering: boolean; encoding: boolean; decoding: boolean }
}

export interface GpuControl {
  state(): Promise<GpuState>
  /** For the next start: the engine cannot change over while it runs. */
  choose(mode: GpuMode): Promise<GpuState>
  /** Closes the app and starts it again. */
  restart(): void
}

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
  /**
   * Like setPushToTalk, for any action. For mute and deafen the key may come
   * with modifiers, e.g. "Ctrl+Shift+KeyM".
   */
  setShortcut?(action: ShortcutAction, key: string | null): Promise<boolean>
  /** Calls the listener for drgn:// links, including the one that started the app. */
  onInvite?(listener: (invite: Invite) => void): () => void
  /**
   * There is a newer version. It is downloaded already, and installUpdate()
   * restarts the app with it; when `manual`, the app cannot replace itself and
   * installUpdate() opens the download page instead.
   */
  onUpdateReady?(listener: (version: string, manual: boolean) => void): () => void
  installUpdate?(): void
  /** Seconds since the keyboard or mouse was last used, in any app. */
  idleSeconds?(): Promise<number>
  readonly gpu?: GpuControl
  /** Windows only. */
  readonly capture?: NativeCapture
}

export function desktop(): DesktopBridge | undefined {
  return (globalThis as { drgnDesktop?: DesktopBridge }).drgnDesktop
}
