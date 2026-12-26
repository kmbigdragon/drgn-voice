// Shortcuts that work in every app: a low-level keyboard/mouse hook (libuiohook)
// that sees keys wherever they are pressed, as Discord does. It only observes;
// the key still reaches the focused app.

import type { UiohookKeyboardEvent, UiohookMouseEvent } from 'uiohook-napi'
import type { DesktopShortcut, ShortcutAction } from '@drgn/core/desktop'

type Hook = typeof import('uiohook-napi')
type Modifiers = Pick<UiohookKeyboardEvent, 'ctrlKey' | 'altKey' | 'shiftKey' | 'metaKey'>
type Target = {
  kind: 'key' | 'mouse'
  code: number
  modifiers: Modifiers
  /** Pressed now. A held key repeats; only its first press counts. */
  held: boolean
}

export const SHORTCUT_ACTIONS: readonly ShortcutAction[] = ['ptt', 'mute', 'deafen']

/** What the hook library calls the modifier keys when they are pressed on their own. */
const MODIFIER_KEYS: Record<string, string> = {
  ControlLeft: 'Ctrl',
  ControlRight: 'CtrlRight',
  AltLeft: 'Alt',
  AltRight: 'AltRight',
  ShiftLeft: 'Shift',
  ShiftRight: 'ShiftRight',
  MetaLeft: 'Meta',
  MetaRight: 'MetaRight',
}

/** Reads "KeyM", "Ctrl+Shift+KeyM" or "Mouse4": modifiers, then a KeyboardEvent.code or a mouse button. */
function toTarget(hook: Hook, shortcut: string): Target | null {
  const parts = shortcut.split('+')
  const code = parts.pop() ?? ''
  const modifiers = {
    ctrlKey: parts.includes('Ctrl'),
    altKey: parts.includes('Alt'),
    shiftKey: parts.includes('Shift'),
    metaKey: parts.includes('Meta'),
  }
  const mouse = /^Mouse([345])$/.exec(code)
  if (mouse) return { kind: 'mouse', code: Number(mouse[1]), modifiers, held: false }
  let name = MODIFIER_KEYS[code] ?? code
  if (/^Key[A-Z]$/.test(code)) name = code.slice(3)
  else if (/^Digit\d$/.test(code)) name = code.slice(5)
  const value = (hook.UiohookKey as Record<string, number>)[name]
  return typeof value === 'number' ? { kind: 'key', code: value, modifiers, held: false } : null
}

/** The hook only sees X11 windows, so under Wayland it would miss every other app. */
const isWayland = process.platform === 'linux' && (process.env.XDG_SESSION_TYPE === 'wayland' || !!process.env.WAYLAND_DISPLAY)

export class GlobalShortcuts {
  private hook: Hook | null | undefined
  private running = false
  private readonly targets = new Map<ShortcutAction, Target>()

  constructor(private readonly emit: (shortcut: DesktopShortcut) => void) {}

  /** Watches a key for an action, or none when null. False if it cannot be watched. */
  set(action: ShortcutAction, shortcut: string | null): boolean {
    this.remove(action)
    const hook = shortcut ? this.load() : null
    const target = hook && shortcut ? toTarget(hook, shortcut) : null
    if (target && this.start()) this.targets.set(action, target)
    if (!this.targets.size) this.stop()
    return shortcut === null || this.targets.has(action)
  }

  clear() {
    for (const action of SHORTCUT_ACTIONS) this.remove(action)
    this.stop()
  }

  private remove(action: ShortcutAction) {
    if (action === 'ptt' && this.targets.get(action)?.held) this.emit('ptt-up')
    this.targets.delete(action)
  }

  private load(): Hook | null {
    if (this.hook !== undefined) return this.hook
    this.hook = null
    if (isWayland) return null
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const hook: Hook = require('uiohook-napi')
      hook.uIOhook.on('keydown', (e: UiohookKeyboardEvent) => this.change('key', e.keycode, true, e))
      hook.uIOhook.on('keyup', (e: UiohookKeyboardEvent) => this.change('key', e.keycode, false, e))
      hook.uIOhook.on('mousedown', (e: UiohookMouseEvent) => this.change('mouse', Number(e.button), true, e))
      hook.uIOhook.on('mouseup', (e: UiohookMouseEvent) => this.change('mouse', Number(e.button), false, e))
      this.hook = hook
    } catch (error) {
      console.error('global shortcuts are unavailable', error)
    }
    return this.hook
  }

  private change(kind: Target['kind'], code: number, down: boolean, pressed: Modifiers) {
    for (const [action, target] of this.targets) {
      if (target.kind !== kind || target.code !== code || target.held === down) continue
      target.held = down
      // Talking must work while other keys are down, e.g. running in a game.
      if (action === 'ptt') this.emit(down ? 'ptt-down' : 'ptt-up')
      else if (down && (kind === 'mouse' || sameModifiers(target.modifiers, pressed))) this.emit(action)
    }
  }

  private start(): boolean {
    if (this.running || !this.hook) return this.running
    try {
      this.hook.uIOhook.start()
      this.running = true
    } catch (error) {
      console.error('global shortcuts failed to start', error)
    }
    return this.running
  }

  private stop() {
    if (!this.running || !this.hook) return
    try {
      this.hook.uIOhook.stop()
    } catch (error) {
      console.error('global shortcuts failed to stop', error)
    }
    this.running = false
  }
}

const sameModifiers = (a: Modifiers, b: Modifiers) =>
  a.ctrlKey === b.ctrlKey && a.altKey === b.altKey && a.shiftKey === b.shiftKey && a.metaKey === b.metaKey
