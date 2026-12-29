import { Button } from '@mantine/core'
import { notifications } from '@mantine/notifications'
import { useEffect } from 'react'
import { gateway } from '@drgn/core/api/gateway'
import { t } from '../i18n'
import { useUi } from '../stores/ui'
import { useVoice } from '../stores/voice'

/** Leaves time to get back into the room the connection was lost in, or to find it closed. */
const SETTLE = 3000

/** Whether the server has another page by now than the one that is running. */
async function isOutdated(): Promise<boolean> {
  const script = document.querySelector('script[type="module"][src]')?.getAttribute('src')
  const response = await fetch('/app', { cache: 'no-store' })
  if (!script || !response.ok) return false
  const page = await response.text()
  // Something else may have answered, such as an error page on the way.
  return page.includes('type="module"') && !page.includes(script)
}

function isBusy(): boolean {
  const { roomId, phase, away } = useVoice.getState()
  const { settings, createRoom, joining, invite } = useUi.getState()
  return !!roomId || phase !== 'idle' || !!away || settings || createRoom || !!joining || !!invite
}

/**
 * Brings in a new version of the web app. The desktop app can keep one page
 * open for weeks, so it would never see one. Updating the server restarts it,
 * which makes a new connection the time to look.
 */
export function useNewVersion() {
  useEffect(() => {
    let connected = gateway.status === 'online'
    let timer = 0
    const look = async () => {
      if (!(await isOutdated())) return
      if (!isBusy()) return location.reload()
      const T = t().update
      notifications.show({
        id: 'page-update',
        color: 'teal',
        autoClose: false,
        title: T.pageTitle,
        message: (
          <div className="flex flex-col items-start gap-2">
            {T.pageText}
            <Button size="compact-sm" onClick={() => location.reload()}>
              {T.reload}
            </Button>
          </div>
        ),
      })
    }
    const off = gateway.onStatus((status) => {
      if (status !== 'online') return
      clearTimeout(timer)
      // The first connection comes right after the page itself.
      if (connected) timer = window.setTimeout(() => void look().catch(() => {}), SETTLE)
      connected = true
    })
    return () => {
      off()
      clearTimeout(timer)
    }
  }, [])
}
