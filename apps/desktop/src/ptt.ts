// Global push-to-talk: a low-level keyboard/mouse hook (libuiohook) that sees
// keys pressed in any app, as Discord does. It only observes; the key still
// reaches the focused app.

import type { UiohookKeyboardEvent, UiohookMouseEvent } from 'uiohook-napi'

type Hook = typeof import('uiohook-napi')
type Target = { kind: 'key'; code: number } | { kind: 'mouse'; button: number }

const MODIFIERS: Record<string, string> = {
  ControlLeft: 'Ctrl',
  ControlRight: 'CtrlRight',
  AltLeft: 'Alt',
  AltRight: 'AltRight',
  ShiftLeft: 'Shift',
  ShiftRight: 'ShiftRight',
  MetaLeft: 'Meta',
  MetaRight: 'MetaRight',
}

/** Maps a KeyboardEvent.code, or Mouse3/Mouse4/Mouse5, to what the hook reports. */
function toTarget(hook: Hook, code: string): Target | null {
  const mouse = /^Mouse([345])$/.exec(code)
  if (mouse) return { kind: 'mouse', button: Number(mouse[1]) }
  let name = MODIFIERS[code] ?? code
  if (/^Key[A-Z]$/.test(code)) name = code.slice(3)
  else if (/^Digit\d$/.test(code)) name = code.slice(5)
  const keys = hook.UiohookKey as Record<string, number>
  const value = keys[name]
  return typeof value === 'number' ? { kind: 'key', code: value } : null
}

export class GlobalPushToTalk {
  private hook: Hook | null | undefined
  private target: Target | null = null
  private running = false
  private held = false

  constructor(private readonly emit: (down: boolean) => void) {}

  /** Watches `code`, or nothing when null. Returns false if it cannot be watched. */
  set(code: string | null): boolean {
    this.release()
    const hook = code ? this.load() : null
    this.target = hook && code ? toTarget(hook, code) : null
    if (!this.target) {
      this.stop()
      return code === null
    }
    if (!this.running && hook) {
      try {
        hook.uIOhook.start()
        this.running = true
      } catch (error) {
        console.error('push-to-talk hook failed to start', error)
        this.target = null
        return false
      }
    }
    return true
  }

  dispose() {
    this.release()
    this.target = null
    this.stop()
  }

  private load(): Hook | null {
    if (this.hook !== undefined) return this.hook
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const hook: Hook = require('uiohook-napi')
      hook.uIOhook.on('keydown', (e: UiohookKeyboardEvent) => this.onKey(e.keycode, true))
      hook.uIOhook.on('keyup', (e: UiohookKeyboardEvent) => this.onKey(e.keycode, false))
      hook.uIOhook.on('mousedown', (e: UiohookMouseEvent) => this.onMouse(Number(e.button), true))
      hook.uIOhook.on('mouseup', (e: UiohookMouseEvent) => this.onMouse(Number(e.button), false))
      this.hook = hook
    } catch (error) {
      console.error('push-to-talk hook is unavailable', error)
      this.hook = null
    }
    return this.hook
  }

  private onKey(code: number, down: boolean) {
    if (this.target?.kind === 'key' && this.target.code === code) this.change(down)
  }

  private onMouse(button: number, down: boolean) {
    if (this.target?.kind === 'mouse' && this.target.button === button) this.change(down)
  }

  /** Key auto-repeat sends keydown over and over; only edges matter. */
  private change(down: boolean) {
    if (down === this.held) return
    this.held = down
    this.emit(down)
  }

  private release() {
    if (this.held) this.change(false)
  }

  private stop() {
    if (!this.running || !this.hook) return
    try {
      this.hook.uIOhook.stop()
    } catch (error) {
      console.error('push-to-talk hook failed to stop', error)
    }
    this.running = false
  }
}
