import { notifications } from '@mantine/notifications'
import { useSession } from '@drgn/core/session'
import type { Room } from '@drgn/core/proto/voice_pb'
import { t } from '../../i18n'
import { describeError } from '../../i18n/errors'
import { openUi } from '../../stores/ui'
import { findRoomKey, joinRoom, useVoice } from '../../stores/voice'

export const isFull = (room: Room) => room.maxMembers > 0 && room.members.length >= room.maxMembers

/** Joins a room, first asking for its password or invite link when it needs one. */
export async function requestJoin(roomId: string, offeredKey: string | null = null) {
  if (useVoice.getState().roomId === roomId) return
  const room = useSession.getState().rooms.find((r) => r.id === roomId)
  if (!room) return
  const key = room.keyCheck.length ? await findRoomKey(room, offeredKey) : null
  if (room.locked || (room.keyCheck.length && !key)) {
    openUi(key ? { invite: { code: room.code, key } } : { joining: roomId })
    return
  }
  try {
    await joinRoom(roomId, '', key)
    openUi({ navOpen: false })
  } catch (error) {
    notifications.show({ color: 'red', title: t().joinRoom.failed, message: describeError(error) })
  }
}
