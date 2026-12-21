import { Popover, Slider, Tooltip, UnstyledButton } from '@mantine/core'
import { IconHeadphonesOff, IconLock, IconMicrophoneOff, IconVideo, IconVolume } from '@tabler/icons-react'
import { PingText } from '../../components/PingText'
import { UserAvatar } from '../../components/UserAvatar'
import { useT } from '../../i18n'
import type { Member, Room } from '@drgn/core/proto/voice_pb'
import { useSession } from '@drgn/core/session'
import { useSettings } from '../../stores/settings'
import { useSelfId, useVoice } from '../../stores/voice'
import { requestJoin } from './actions'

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
      {member.muted && !member.deafened && (
        <Tooltip label={T.rooms.micOff}>
          <IconMicrophoneOff size={14} stroke={1.75} className="text-red-500" />
        </Tooltip>
      )}
      {member.deafened && (
        <Tooltip label={T.rooms.soundOff}>
          <IconHeadphonesOff size={14} stroke={1.75} className="text-red-500" />
        </Tooltip>
      )}
    </span>
  )
}

export function VolumeControl({ userId }: { userId: string }) {
  const volume = useSettings((s) => s.volumes[userId] ?? 1)
  const setVolume = useSettings((s) => s.setVolume)
  const T = useT()
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between text-xs">
        <span className="font-semibold tracking-wider text-dim uppercase">{T.rooms.volume}</span>
        <span className="font-medium tabular-nums">{Math.round(volume * 100)}%</span>
      </div>
      <Slider
        value={Math.round(volume * 100)}
        onChange={(v) => setVolume(userId, v / 100)}
        label={null}
        min={0}
        max={100}
        w={200}
        size="sm"
      />
    </div>
  )
}

function MemberRow({ member, inMyRoom }: { member: Member; inMyRoom: boolean }) {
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
      <span className={`min-w-0 flex-1 truncate text-[13px] ${speaking ? 'font-medium text-fg' : 'text-dim'}`}>
        {member.username}
      </span>
      <MemberStatus member={member} />
      {inMyRoom && <PingText ms={ping} className="text-[11px]" />}
    </UnstyledButton>
  )

  if (!interactive) return row
  return (
    <Popover position="right" withArrow>
      <Popover.Target>{row}</Popover.Target>
      <Popover.Dropdown>
        <div className="mb-3 flex items-center gap-2">
          <UserAvatar name={member.username} url={member.avatarUrl} size={28} />
          <span className="font-semibold">{member.username}</span>
        </div>
        <VolumeControl userId={member.userId} />
      </Popover.Dropdown>
    </Popover>
  )
}

function RoomItem({ room }: { room: Room }) {
  const myRoom = useVoice((s) => s.roomId)
  const joining = useVoice((s) => s.phase === 'joining')
  const active = myRoom === room.id
  const T = useT()
  const Icon = room.locked ? IconLock : IconVolume
  return (
    <div>
      <UnstyledButton
        className={`group flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left transition-colors disabled:cursor-progress ${
          active ? 'bg-teal-500/12 text-teal-800 dark:text-teal-300' : 'text-fg hover:bg-hover'
        }`}
        disabled={joining}
        onClick={() => requestJoin(room.id)}
        title={active ? undefined : T.rooms.join}
      >
        <Icon size={18} stroke={1.75} className={`shrink-0 ${active ? '' : 'text-dim group-hover:text-fg'}`} />
        <span className="min-w-0 flex-1 truncate text-sm font-medium">{room.name}</span>
        {room.members.length > 0 && (
          <span className="rounded-full bg-hover px-1.5 text-[11px] font-medium text-dim tabular-nums">{room.members.length}</span>
        )}
      </UnstyledButton>
      {room.members.length > 0 && (
        <div className="flex flex-col pt-0.5 pb-1.5 pl-5">
          {room.members.map((m) => (
            <MemberRow key={m.userId} member={m} inMyRoom={active} />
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
