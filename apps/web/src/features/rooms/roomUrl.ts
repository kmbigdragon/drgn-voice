import { useEffect } from 'react'
import { showRoomInAddress } from '../../stores/route'
import { useUi } from '../../stores/ui'
import { useCurrentRoom } from '../../stores/voice'

/**
 * Keeps the address bar on /app/<code> while in a room (or while an invite
 * link waits to be answered) and on /app otherwise, so the address is always
 * a link others can use to join.
 */
export function useRoomUrl() {
  const code = useCurrentRoom()?.code
  const invite = useUi((s) => s.invite)
  const shown = code || invite || null
  useEffect(() => showRoomInAddress(shown), [shown])
}
