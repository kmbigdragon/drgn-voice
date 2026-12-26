import { useEffect } from 'react'
import { desktop, type ShortcutAction } from '@drgn/core/desktop'
import { mouseCode, shortcutOf, useSettings } from '../stores/settings'
import { setPushToTalk, toggleDeafen, toggleMute, useVoice } from '../stores/voice'

function isTyping(target: EventTarget | null) {
  const el = target as HTMLElement | null
  return !!el && (el.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName))
}

/** Keys that also type something, so they must not act while a text field has focus. */
const types = (key: string) => !/^(Ctrl|Alt|Meta)\+/.test(key) && !/^(Mouse|F\d)/.test(key)

/**
 * Push-to-talk and the mute and deafen shortcuts. In a browser the page only
 * sees keys while it has focus; the desktop app watches them everywhere.
 */
export function useShortcuts() {
  const inRoom = useVoice((s) => s.roomId !== null)
  const pttKey = useSettings((s) => (s.inputMode === 'ptt' ? s.pttKey : ''))
  const muteKey = useSettings((s) => s.muteKey)
  const deafenKey = useSettings((s) => s.deafenKey)

  useEffect(() => {
    if (!inRoom) return
    const keys: Record<ShortcutAction, string> = { ptt: pttKey, mute: muteKey, deafen: deafenKey }
    const toggles = { mute: toggleMute, deafen: toggleDeafen }
    const bridge = desktop()
    /** What the desktop app reports, so this page's own events must not. */
    const global = new Set<ShortcutAction>()
    let disposed = false
    let held = false

    const capturing = () => !!document.body.dataset.capturingKey
    const press = () => {
      if (held || capturing()) return
      held = true
      setPushToTalk(true)
    }
    const release = () => {
      if (held) setPushToTalk(false)
      held = false
    }

    /** Runs the toggle this key or button is set to. False when there is none. */
    const toggle = (pressed: string, target: EventTarget | null): boolean => {
      for (const action of ['mute', 'deafen'] as const) {
        const key = keys[action]
        if (!key || pressed !== key || (types(key) && isTyping(target))) continue
        if (!global.has(action)) toggles[action]()
        return true
      }
      return false
    }

    const down = (e: KeyboardEvent) => {
      if (capturing()) return
      if (!e.repeat && toggle(shortcutOf(e), e.target)) return e.preventDefault()
      if (!pttKey || e.code !== pttKey || isTyping(e.target)) return
      e.preventDefault()
      if (!global.has('ptt')) press()
    }
    const up = (e: KeyboardEvent) => {
      if (e.code === pttKey && !global.has('ptt')) release()
    }
    const mouseDown = (e: MouseEvent) => {
      const button = mouseCode(e.button)
      if (!button || capturing()) return
      if (toggle(button, null)) return e.preventDefault()
      if (button !== pttKey || global.has('ptt')) return
      e.preventDefault()
      press()
    }
    const mouseUp = (e: MouseEvent) => {
      const button = mouseCode(e.button)
      if (!button || !Object.values(keys).includes(button)) return
      // Stops the back/forward buttons from navigating.
      e.preventDefault()
      if (button === pttKey && !global.has('ptt')) release()
    }
    const blur = () => {
      if (!global.has('ptt')) release()
    }

    window.addEventListener('keydown', down)
    window.addEventListener('keyup', up)
    window.addEventListener('mousedown', mouseDown)
    window.addEventListener('mouseup', mouseUp)
    window.addEventListener('blur', blur)

    const unsubscribe = bridge?.onShortcut((shortcut) => {
      const action = shortcut === 'ptt-down' || shortcut === 'ptt-up' ? 'ptt' : shortcut
      if (!global.has(action)) return
      if (shortcut === 'ptt-up') return release()
      // Typing the key into a field of this window is not a shortcut.
      if (capturing() || (document.hasFocus() && types(keys[action]) && isTyping(document.activeElement))) return
      if (action === 'ptt') press()
      else toggles[action]()
    })
    const watch = async (action: ShortcutAction, key: string | null) => {
      if (bridge?.setShortcut) return bridge.setShortcut(action, key)
      // Apps up to 1.0.2 only know push-to-talk.
      return action === 'ptt' && bridge ? bridge.setPushToTalk(key) : false
    }
    const actions = (Object.keys(keys) as ShortcutAction[]).filter((action) => keys[action])
    for (const action of actions) {
      watch(action, keys[action]).then(
        (ok) => {
          if (ok && !disposed) global.add(action)
        },
        () => {},
      )
    }

    return () => {
      disposed = true
      release()
      unsubscribe?.()
      for (const action of actions) void watch(action, null).catch(() => {})
      window.removeEventListener('keydown', down)
      window.removeEventListener('keyup', up)
      window.removeEventListener('mousedown', mouseDown)
      window.removeEventListener('mouseup', mouseUp)
      window.removeEventListener('blur', blur)
    }
  }, [inRoom, pttKey, muteKey, deafenKey])
}
