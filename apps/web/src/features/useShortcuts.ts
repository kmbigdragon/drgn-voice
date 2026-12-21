import { useEffect } from 'react'
import { desktop } from '@drgn/core/desktop'
import { mouseCode, useSettings } from '../stores/settings'
import { setPushToTalk, toggleDeafen, toggleMute, useVoice } from '../stores/voice'

function isTyping(target: EventTarget | null) {
  const el = target as HTMLElement | null
  return !!el && (el.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName))
}

/**
 * Push-to-talk and mute shortcuts. In a browser the page only sees keys while
 * it has focus; the desktop app watches the push-to-talk key everywhere.
 */
export function useShortcuts() {
  const inRoom = useVoice((s) => s.roomId !== null)
  const mode = useSettings((s) => s.inputMode)
  const pttKey = useSettings((s) => s.pttKey)

  useEffect(() => {
    if (!inRoom) return
    const ptt = mode === 'ptt'
    const bridge = desktop()
    let global = false
    let disposed = false
    let held = false

    const press = () => {
      if (held || document.body.dataset.capturingKey) return
      held = true
      setPushToTalk(true)
    }
    const release = () => {
      if (held) setPushToTalk(false)
      held = false
    }

    const down = (e: KeyboardEvent) => {
      if (e.ctrlKey && e.shiftKey && e.code === 'KeyM') {
        e.preventDefault()
        toggleMute()
        return
      }
      if (e.ctrlKey && e.shiftKey && e.code === 'KeyD') {
        e.preventDefault()
        toggleDeafen()
        return
      }
      if (!ptt || e.code !== pttKey || isTyping(e.target)) return
      e.preventDefault()
      if (!global) press()
    }
    const up = (e: KeyboardEvent) => {
      if (e.code === pttKey && !global) release()
    }
    const mouseDown = (e: MouseEvent) => {
      if (!ptt || global || mouseCode(e.button) !== pttKey) return
      e.preventDefault()
      press()
    }
    const mouseUp = (e: MouseEvent) => {
      if (mouseCode(e.button) !== pttKey) return
      // Stops the back/forward buttons from navigating.
      e.preventDefault()
      if (!global) release()
    }
    const blur = () => {
      if (!global) release()
    }

    window.addEventListener('keydown', down)
    window.addEventListener('keyup', up)
    window.addEventListener('mousedown', mouseDown)
    window.addEventListener('mouseup', mouseUp)
    window.addEventListener('blur', blur)

    let unsubscribe: (() => void) | undefined
    if (bridge && ptt) {
      unsubscribe = bridge.onShortcut((shortcut) => {
        if (!global) return
        if (shortcut === 'ptt-up') return release()
        // Typing the key into a field of this window is not talking.
        if (document.hasFocus() && isTyping(document.activeElement)) return
        press()
      })
      bridge.setPushToTalk(pttKey).then(
        (ok) => {
          if (!disposed) global = ok
        },
        () => {},
      )
    }

    return () => {
      disposed = true
      release()
      unsubscribe?.()
      if (bridge && ptt) void bridge.setPushToTalk(null).catch(() => {})
      window.removeEventListener('keydown', down)
      window.removeEventListener('keyup', up)
      window.removeEventListener('mousedown', mouseDown)
      window.removeEventListener('mouseup', mouseUp)
      window.removeEventListener('blur', blur)
    }
  }, [inRoom, mode, pttKey])
}
