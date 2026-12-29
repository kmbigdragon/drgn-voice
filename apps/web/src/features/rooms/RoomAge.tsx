import { Tooltip } from '@mantine/core'
import { IconClock } from '@tabler/icons-react'
import { useEffect, useState } from 'react'
import { countUp } from '@drgn/core/clock'
import type { Room } from '@drgn/core/proto/voice_pb'
import { useSession } from '@drgn/core/session'
import { useT } from '../../i18n'

/** How long a room has been open, counting up. `icon` is the size of the clock before it, 0 for none. */
export function RoomAge({ room, icon = 14, className = '' }: { room: Room; icon?: number; className?: string }) {
  const T = useT()
  const ahead = useSession((s) => s.serverAheadMs)
  const [age, setAge] = useState('')
  const since = Number(room.createdAtMs) - ahead
  useEffect(() => countUp(since, setAge), [since])
  return (
    <Tooltip label={T.rooms.age}>
      <span role="timer" aria-label={T.rooms.age} className={`flex shrink-0 items-center gap-1 tabular-nums ${className}`}>
        {icon > 0 && <IconClock size={icon} stroke={1.75} />}
        {age}
      </span>
    </Tooltip>
  )
}
