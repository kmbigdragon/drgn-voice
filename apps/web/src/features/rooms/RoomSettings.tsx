// What the owner can change about their room while it is open.

import { ActionIcon, Popover, Switch, Tooltip } from '@mantine/core'
import { IconSettings2 } from '@tabler/icons-react'
import type { Room } from '@drgn/core/proto/voice_pb'
import { useT } from '../../i18n'
import { updateRoom } from '../../stores/voice'

export function RoomSettings({ room }: { room: Room }) {
  const T = useT()
  return (
    <Popover position="bottom-start" withArrow>
      <Tooltip label={T.rooms.settings} position="right">
        <Popover.Target>
          <ActionIcon variant="subtle" color="gray" aria-label={T.rooms.settings}>
            <IconSettings2 size={17} stroke={1.75} />
          </ActionIcon>
        </Popover.Target>
      </Tooltip>
      <Popover.Dropdown>
        <div className="flex w-72 flex-col gap-4">
          <Switch
            label={T.rooms.hidden}
            description={T.rooms.hiddenHint}
            checked={room.hidden}
            onChange={(e) => void updateRoom({ hidden: e.currentTarget.checked })}
          />
          <Switch
            label={T.rooms.removeInactive}
            description={T.rooms.removeInactiveHint}
            checked={!room.keepInactive}
            onChange={(e) => void updateRoom({ keepInactive: !e.currentTarget.checked })}
          />
        </div>
      </Popover.Dropdown>
    </Popover>
  )
}
