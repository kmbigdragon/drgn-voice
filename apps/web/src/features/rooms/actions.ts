import { notifications } from '@mantine/notifications'
import { describeError } from '@drgn/core/api/gateway'
import { useSession } from '@drgn/core/session'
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
    (error) => notifications.show({ color: 'red', title: 'Không vào được phòng', message: describeError(error) }),
  )
}
