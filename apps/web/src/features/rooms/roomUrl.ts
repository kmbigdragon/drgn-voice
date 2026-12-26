import { useEffect } from 'react'
import { showRoomInAddress } from '../../stores/route'
import { useUi } from '../../stores/ui'
import { useRoomInvite } from '../../stores/voice'

/**
 * Keeps the address bar on /app/<code> while in a room (or while an invite
 * link waits to be answered) and on /app otherwise, so the address is always
 * a link others can use to join.
 */
export function useRoomUrl() {
  const room = useRoomInvite()
  const invite = useUi((s) => s.invite)
  const shown = room ?? invite
  useEffect(() => showRoomInAddress(shown), [shown])
}
