import { Button } from '@mantine/core'
import { notifications } from '@mantine/notifications'
import { useEffect } from 'react'
import { desktop } from '@drgn/core/desktop'
import { parseRoomKey } from '@drgn/core/media/e2ee'
import { t } from '../i18n'
import { ROOM_CODE } from '../stores/route'
import { openUi } from '../stores/ui'

/** Answers what the desktop app reports on its own: opened drgn:// links and downloaded updates. */
export function useDesktopEvents() {
  useEffect(() => {
    const bridge = desktop()
    const offInvite = bridge?.onInvite?.(({ code, key }) => {
      if (ROOM_CODE.test(code)) openUi({ invite: { code, key: key && parseRoomKey(key) ? key : null } })
    })
    const offUpdate = bridge?.onUpdateReady?.((version, manual) => {
      const T = t().update
      notifications.show({
        id: 'update',
        color: 'teal',
        autoClose: false,
        title: T.ready(version),
        message: (
          <div className="flex flex-col items-start gap-2">
            {manual ? T.manualText : T.text}
            <Button size="compact-sm" onClick={() => bridge.installUpdate?.()}>
              {manual ? T.download : T.restart}
            </Button>
          </div>
        ),
      })
    })
    return () => {
      offInvite?.()
      offUpdate?.()
    }
  }, [])
}
