// Tells the server now and then that someone is there. Rooms take out people
// who have been away for long, and only this side can tell being away from
// listening quietly.

import { Button } from '@mantine/core'
import { notifications } from '@mantine/notifications'
import { useEffect } from 'react'
import { gateway } from '@drgn/core/api/gateway'
import { desktop } from '@drgn/core/desktop'
import { t } from '../i18n'
import { play } from '../media/sounds'
import { isWatching, selfId, useVoice } from '../stores/voice'

const REPORT_INTERVAL = 30_000
const CHECK_INTERVAL = 15_000
const WARNING = 'inactive'

export function useActivity() {
  const inRoom = useVoice((s) => s.roomId !== null)
  useEffect(() => {
    if (!inRoom) return
    let reported = 0
    let warned = false

    const report = () => {
      const now = Date.now()
      if (!warned && now - reported < REPORT_INTERVAL) return
      reported = now
      gateway.notify({ case: 'active', value: {} })
      if (warned) {
        warned = false
        notifications.hide(WARNING)
      }
    }
    const moved = (e: PointerEvent) => {
      // Something moving under a resting pointer is not a sign of life.
      if (e.movementX || e.movementY) report()
    }
    const options = { capture: true, passive: true } as const
    window.addEventListener('pointermove', moved, options)
    window.addEventListener('pointerdown', report, options)
    window.addEventListener('keydown', report, options)
    window.addEventListener('wheel', report, options)

    // The page does not see what happens in other apps; the desktop app does.
    const check = async () => {
      if (document.visibilityState === 'visible' && isWatching()) return report()
      const idle = await desktop()?.idleSeconds?.()
      if (idle !== undefined && idle * 1000 < CHECK_INTERVAL) report()
    }
    const timer = setInterval(() => void check().catch(() => {}), CHECK_INTERVAL)

    // The server notices these by itself, but the warning has to go.
    const offVoice = useVoice.subscribe((now, before) => {
      if (!warned) return
      if (now.speaking[selfId()] || now.muted !== before.muted || now.deafened !== before.deafened) report()
    })
    const offWarning = gateway.on('inactivityWarning', ({ secondsLeft }) => {
      warned = true
      play('attention')
      const T = t().voice
      notifications.show({
        id: WARNING,
        color: 'yellow',
        autoClose: secondsLeft * 1000,
        title: T.inactiveTitle,
        message: (
          <div className="flex flex-col items-start gap-2">
            {T.inactiveText(secondsLeft)}
            <Button size="compact-sm" onClick={report}>
              {T.stillHere}
            </Button>
          </div>
        ),
      })
    })

    return () => {
      window.removeEventListener('pointermove', moved, options)
      window.removeEventListener('pointerdown', report, options)
      window.removeEventListener('keydown', report, options)
      window.removeEventListener('wheel', report, options)
      clearInterval(timer)
      offVoice()
      offWarning()
      notifications.hide(WARNING)
    }
  }, [inRoom])
}
