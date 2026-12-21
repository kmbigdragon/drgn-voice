import { notifications } from '@mantine/notifications'
import { useSession } from '@drgn/core/session'
import { t } from '../../i18n'
import { describeError } from '../../i18n/errors'
import { openUi } from '../../stores/ui'
import { joinRoom, useVoice } from '../../stores/voice'

/** Joins a room, asking for its password first when it has one. */
export function requestJoin(roomId: string) {
  if (useVoice.getState().roomId === roomId) return
  const room = useSession.getState().rooms.find((r) => r.id === roomId)
  if (!room) return
  if (room.locked) {
    openUi({ passwordFor: roomId })
    return
  }
  joinRoom(roomId).then(
    () => openUi({ navOpen: false }),
    (error) => notifications.show({ color: 'red', title: t().joinRoom.failed, message: describeError(error) }),
  )
}
