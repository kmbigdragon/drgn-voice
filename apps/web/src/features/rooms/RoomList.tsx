import { Popover, Tooltip, UnstyledButton } from '@mantine/core'
import {
  IconCrown,
  IconEyeOff,
  IconHeadphonesOff,
  IconLock,
  IconMicrophoneOff,
  IconShieldLock,
  IconVideo,
  IconVolume,
} from '@tabler/icons-react'
import { PingText } from '../../components/PingText'
import { UserAvatar } from '../../components/UserAvatar'
import { useT } from '../../i18n'
import type { Member, Room } from '@drgn/core/proto/voice_pb'
import { useSession } from '@drgn/core/session'
import { useSelfId, useVoice } from '../../stores/voice'
import { isFull, requestJoin } from './actions'
import { MemberControls } from './MemberControls'
import { RoomAge } from './RoomAge'

export function LiveBadge() {
  const T = useT()
  return (
    <span className="rounded bg-red-600 px-1 py-px text-[10px] leading-tight font-bold tracking-wide text-white uppercase">
      {T.rooms.live}
    </span>
  )
}

export function MemberStatus({ member, className = 'text-dim' }: { member: Member; className?: string }) {
  const T = useT()
  return (
    <span className={`flex shrink-0 items-center gap-1 ${className}`}>
      {member.screen && <LiveBadge />}
      {member.camera && <IconVideo size={14} stroke={1.75} />}
      {member.serverMuted ? (
        <Tooltip label={T.rooms.mutedByOwner}>
          <IconMicrophoneOff size={14} stroke={2.25} className="text-amber-500" aria-label={T.rooms.mutedByOwner} />
        </Tooltip>
      ) : (
        member.muted &&
        !member.deafened && (
          <Tooltip label={T.rooms.micOff}>
            <IconMicrophoneOff size={14} stroke={1.75} className="text-red-500" />
          </Tooltip>
        )
      )}
      {member.deafened && (
        <Tooltip label={T.rooms.soundOff}>
          <IconHeadphonesOff size={14} stroke={1.75} className="text-red-500" />
        </Tooltip>
      )}
    </span>
  )
}

export function OwnerBadge({ className = '' }: { className?: string }) {
  const T = useT()
  return (
    <Tooltip label={T.rooms.owner}>
      <IconCrown size={14} stroke={1.75} className={`shrink-0 text-amber-500 ${className}`} aria-label={T.rooms.owner} />
    </Tooltip>
  )
}

export function HiddenMark() {
  const T = useT()
  return (
    <Tooltip label={T.rooms.hiddenHint}>
      <IconEyeOff size={14} stroke={1.75} className="shrink-0 text-dim" aria-label={T.rooms.hidden} />
    </Tooltip>
  )
}

function MemberRow({ member, inMyRoom, owner }: { member: Member; inMyRoom: boolean; owner: boolean }) {
  const speaking = useVoice((s) => inMyRoom && !!s.speaking[member.userId])
  const ping = useVoice((s) => (inMyRoom ? s.pings[member.userId] : undefined))
  const isSelf = member.userId === useSelfId()
  const interactive = inMyRoom && !isSelf

  const row = (
    <UnstyledButton
      className={`flex w-full items-center gap-2 rounded-md px-2 py-1 text-left ${
        interactive ? 'hover:bg-hover' : 'cursor-default'
      }`}
    >
      <UserAvatar
        name={member.username}
        url={member.avatarUrl}
        size={22}
        className={`shrink-0 ring-2 ring-offset-1 ring-offset-panel transition-shadow duration-75 ${
          speaking ? 'ring-teal-500' : 'ring-transparent'
        }`}
      />
      <span className="flex min-w-0 flex-1 items-center gap-1">
        <span className={`truncate text-[13px] ${speaking ? 'font-medium text-fg' : 'text-dim'}`}>{member.username}</span>
        {owner && <OwnerBadge />}
      </span>
      <MemberStatus member={member} />
      {inMyRoom && <PingText ms={ping} route={member.voiceOnly ? 'tunnel' : undefined} className="text-[11px]" />}
    </UnstyledButton>
  )

  if (!interactive) return row
  return (
    <Popover position="right" withArrow>
      <Popover.Target>{row}</Popover.Target>
      <Popover.Dropdown>
        <MemberControls member={member} />
      </Popover.Dropdown>
    </Popover>
  )
}

function RoomItem({ room }: { room: Room }) {
  const myRoom = useVoice((s) => s.roomId)
  const joining = useVoice((s) => s.phase === 'joining')
  const active = myRoom === room.id
  const T = useT()
  const full = !active && isFull(room)
  const Icon = room.keyCheck.length ? IconShieldLock : room.locked ? IconLock : IconVolume
  return (
    <div>
      <UnstyledButton
        className={`group flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left transition-colors disabled:cursor-progress ${
          active ? 'bg-teal-500/12 text-teal-800 dark:text-teal-300' : 'text-fg hover:bg-hover'
        }`}
        disabled={joining}
        onClick={() => void requestJoin(room.id)}
        title={active ? undefined : full ? T.rooms.full : T.rooms.join}
      >
        <Icon size={18} stroke={1.75} className={`shrink-0 ${active ? '' : 'text-dim group-hover:text-fg'}`} />
        <span className="flex min-w-0 flex-1 items-center gap-1.5">
          <span className="truncate text-sm font-medium">{room.name}</span>
          {room.hidden && <HiddenMark />}
        </span>
        <RoomAge room={room} icon={0} className="text-xs text-teal-700 dark:text-teal-400" />
        {room.members.length > 0 && (
          <span className="rounded-full bg-hover px-1.5 text-[11px] font-medium text-dim tabular-nums">
            {room.members.length}
            {full && ` · ${T.rooms.full}`}
          </span>
        )}
      </UnstyledButton>
      {room.members.length > 0 && (
        <div className="flex flex-col pt-0.5 pb-1.5 pl-5">
          {room.members.map((m) => (
            <MemberRow key={m.userId} member={m} inMyRoom={active} owner={m.userId === room.ownerId} />
          ))}
        </div>
      )}
    </div>
  )
}

export function RoomList() {
  const rooms = useSession((s) => s.rooms)
  const T = useT()
  if (!rooms.length) {
    return <p className="px-2 py-4 text-sm text-dim">{T.rooms.empty}</p>
  }
  return (
    <div className="flex flex-col gap-0.5 pb-2">
      {rooms.map((room) => (
        <RoomItem key={room.id} room={room} />
      ))}
    </div>
  )
}
