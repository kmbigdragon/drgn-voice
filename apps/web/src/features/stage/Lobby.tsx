import { Avatar, Button, Tooltip } from '@mantine/core'
import { IconArrowRight, IconLock, IconPlus, IconVolume } from '@tabler/icons-react'
import { DragonMark } from '../../components/Logo'
import type { Room } from '@drgn/core/proto/voice_pb'
import { useSession } from '@drgn/core/session'
import { openUi } from '../../stores/ui'
import { useVoice } from '../../stores/voice'
import { LiveBadge } from '../rooms/RoomList'
import { requestJoin } from '../rooms/actions'

function RoomCard({ room, disabled }: { room: Room; disabled: boolean }) {
  const live = room.members.some((m) => m.screen)
  const shown = room.members.slice(0, 5)
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={() => requestJoin(room.id)}
      className="group flex flex-col rounded-xl border border-line bg-raised p-4 text-left shadow-xs transition hover:-translate-y-px hover:border-teal-500/50 hover:shadow-md disabled:cursor-progress disabled:opacity-70"
    >
      <div className="flex items-center gap-3">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-teal-500/12 text-teal-700 dark:text-teal-400">
          {room.locked ? <IconLock size={20} stroke={1.75} /> : <IconVolume size={20} stroke={1.75} />}
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <span className="truncate font-semibold">{room.name}</span>
            {live && <LiveBadge />}
          </div>
          <div className="text-xs text-dim">
            {room.members.length} người{room.locked ? ' · có mật khẩu' : ''}
          </div>
        </div>
      </div>
      <div className="mt-4 flex items-center justify-between">
        {shown.length ? (
          <Avatar.Group spacing={8}>
            {shown.map((m) => (
              <Tooltip key={m.userId} label={m.username}>
                <Avatar name={m.username} color="initials" size={28} className="border-2 border-raised" />
              </Tooltip>
            ))}
            {room.members.length > shown.length && (
              <Avatar size={28} className="border-2 border-raised">
                +{room.members.length - shown.length}
              </Avatar>
            )}
          </Avatar.Group>
        ) : (
          <span className="text-xs text-dim">Đang trống</span>
        )}
        <span className="flex items-center gap-1 text-sm font-medium text-teal-700 opacity-0 transition group-hover:opacity-100 dark:text-teal-400">
          Vào phòng <IconArrowRight size={16} />
        </span>
      </div>
    </button>
  )
}

export function Lobby() {
  const rooms = useSession((s) => s.rooms)
  const account = useSession((s) => s.account)
  const joining = useVoice((s) => s.phase === 'joining')
  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto flex min-h-full max-w-5xl flex-col px-6 py-8 sm:px-10">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-sm text-dim">Xin chào, {account?.username}</p>
            <h1 className="mt-1 text-2xl font-semibold tracking-tight">Phòng thoại</h1>
          </div>
          <Button leftSection={<IconPlus size={16} stroke={2} />} onClick={() => openUi({ createRoom: true })}>
            Tạo phòng
          </Button>
        </div>

        {rooms.length === 0 ? (
          <div className="flex flex-1 flex-col items-center justify-center py-16 text-center">
            <DragonMark size={64} className="text-teal-700/30 dark:text-teal-400/30" />
            <h2 className="mt-5 text-lg font-semibold">Chưa có phòng nào đang mở</h2>
            <p className="mt-1 max-w-sm text-sm text-dim">
              Tạo một phòng, đặt mật khẩu nếu muốn, rồi rủ bạn bè vào nói chuyện và chia sẻ màn hình.
            </p>
            <Button mt="lg" variant="light" leftSection={<IconPlus size={16} />} onClick={() => openUi({ createRoom: true })}>
              Tạo phòng đầu tiên
            </Button>
          </div>
        ) : (
          <div className="mt-6 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {rooms.map((room) => (
              <RoomCard key={room.id} room={room} disabled={joining} />
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
