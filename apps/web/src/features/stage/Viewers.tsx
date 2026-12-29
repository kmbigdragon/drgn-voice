import { HoverCard, UnstyledButton } from '@mantine/core'
import { IconEye } from '@tabler/icons-react'
import type { Member, Room } from '@drgn/core/proto/voice_pb'
import { UserAvatar } from '../../components/UserAvatar'
import { useT } from '../../i18n'
import { useSelfId } from '../../stores/voice'

/** How many faces are shown without opening the list. */
const FACES = 3

type Props = {
  room: Room
  /** Whose screen share it is. */
  of: Member
  small: boolean
  /** Shows the list outside the tile, for tiles without the room. Full screen only shows what is inside. */
  portal: boolean
  className: string
}

/** Who is watching a screen share: a few faces, and everyone's name when pointed at. */
export function Viewers({ room, of, small, portal, className }: Props) {
  const T = useT()
  const self = useSelfId()
  // Someone without a media connection may want to watch, but gets no picture.
  const viewers = room.members.filter((m) => m.watching.includes(of.userId) && !m.voiceOnly)
  if (!viewers.length && of.userId !== self) return null
  return (
    <HoverCard position="top-end" withinPortal={portal} openDelay={80} shadow="md">
      <HoverCard.Target>
        <UnstyledButton
          onClick={(e) => e.stopPropagation()}
          className={`absolute right-2 bottom-2 flex items-center gap-1.5 px-2 py-1 text-[13px] font-medium tabular-nums ${className}`}
          aria-label={`${T.stage.viewers}: ${viewers.length}`}
        >
          <IconEye size={15} stroke={1.75} />
          {viewers.length}
          {!small && viewers.length > 0 && (
            <span className="flex -space-x-1.5">
              {viewers.slice(0, FACES).map((m) => (
                <UserAvatar key={m.userId} name={m.username} url={m.avatarUrl} size={18} />
              ))}
            </span>
          )}
        </UnstyledButton>
      </HoverCard.Target>
      <HoverCard.Dropdown className="cursor-default p-2.5!" onClick={(e) => e.stopPropagation()}>
        {viewers.length ? (
          <>
            <p className="px-1 pb-1.5 text-xs font-medium text-dim">{T.stage.viewers}</p>
            <ul aria-label={T.stage.viewers} className="flex max-h-56 max-w-60 flex-col gap-1 overflow-y-auto">
              {viewers.map((m) => (
                <li key={m.userId} className="flex items-center gap-2 px-1 py-0.5 text-[13px] text-fg">
                  <UserAvatar name={m.username} url={m.avatarUrl} size={22} />
                  <span className="truncate">
                    {m.username}
                    {m.userId === self ? ` (${T.common.you})` : ''}
                  </span>
                </li>
              ))}
            </ul>
          </>
        ) : (
          <p className="px-1 text-xs text-dim">{T.stage.noViewers}</p>
        )}
      </HoverCard.Dropdown>
    </HoverCard>
  )
}
