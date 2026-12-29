import { ActionIcon, CopyButton, Tooltip } from '@mantine/core'
import { IconCheck, IconLink, IconLock, IconShieldLock, IconUsers, IconVolume } from '@tabler/icons-react'
import { useEffect } from 'react'
import { useT } from '../../i18n'
import { roomLink } from '../../stores/route'
import { Source, type Member } from '@drgn/core/proto/voice_pb'
import { setFocus, useCurrentRoom, useRoomInvite, useSelfId, useVoice, useWatching } from '../../stores/voice'
import { CameraButton, ChangeSourceButton, DeafenButton, LeaveButton, MuteButton, ScreenButton, SettingsButton } from '../controls'
import { RoomAge } from '../rooms/RoomAge'
import { HiddenMark } from '../rooms/RoomList'
import { RoomSettings } from '../rooms/RoomSettings'
import { fitTiles, useTileArea } from './layout'
import { Tile } from './Tile'
import { tileKey, type TileKind } from './views'

type TileSpec = { member: Member; kind: TileKind; key: string }

function tilesOf(members: Member[]): TileSpec[] {
  const tiles: TileSpec[] = []
  for (const member of members) {
    if (member.screen) tiles.push({ member, kind: Source.SCREEN, key: tileKey(member.userId, Source.SCREEN) })
  }
  for (const member of members) tiles.push({ member, kind: Source.CAMERA, key: tileKey(member.userId, Source.CAMERA) })
  return tiles
}

export function Stage() {
  const room = useCurrentRoom()
  const invite = useRoomInvite()
  const self = useSelfId()
  const focus = useVoice((s) => s.focus)
  const { ref, width, height } = useTileArea()
  const tiles = tilesOf(room?.members ?? [])
  const focused = tiles.find((t) => t.key === focus)
  const T = useT()

  // Someone starting to share their screen is what everyone wants to see.
  const screens = tiles.filter((t) => t.kind === Source.SCREEN)
  const only = screens.length === 1 ? screens[0] : null
  const watched = useWatching(only?.member.userId ?? '')
  const firstScreen = only && (watched || only.member.userId === self) ? only.key : null
  useEffect(() => {
    if (firstScreen && !useVoice.getState().focus) setFocus(firstScreen)
  }, [firstScreen])

  if (!room) return null
  const others = tiles.filter((t) => t !== focused)
  const stripHeight = others.length ? Math.min(140, Math.max(90, height * 0.18)) : 0
  const stripSize = { width: Math.round((stripHeight * 16) / 9), height: stripHeight }
  const mainSize = focused ? fitTiles(width, height - stripHeight - (others.length ? 8 : 0), 1) : fitTiles(width, height, tiles.length)

  return (
    <div className="flex h-full flex-col">
      <header className="flex h-14 shrink-0 items-center gap-2.5 border-b border-line px-5">
        <span className="text-dim">{room.locked ? <IconLock size={18} stroke={1.75} /> : <IconVolume size={18} stroke={1.75} />}</span>
        <h1 className="truncate text-[15px] font-semibold">{room.name}</h1>
        {room.hidden && <HiddenMark />}
        {room.ownerId === self && <RoomSettings room={room} />}
        {room.locked && (
          <Tooltip label={T.stage.hasPassword}>
            <span className="rounded-md bg-hover px-1.5 py-0.5 text-[11px] font-medium text-dim">{T.stage.password}</span>
          </Tooltip>
        )}
        {room.keyCheck.length > 0 && (
          <Tooltip label={T.stage.encryptedHint} multiline w={260}>
            <span className="flex items-center gap-1 rounded-md bg-teal-500/12 px-1.5 py-0.5 text-[11px] font-medium text-teal-800 dark:text-teal-300">
              <IconShieldLock size={13} stroke={1.75} />
              {T.rooms.encrypted}
            </span>
          </Tooltip>
        )}
        {room.code && invite && (
          <div className="ml-auto flex items-center gap-0.5">
            <CopyButton value={room.code}>
              {({ copied, copy }) => (
                <Tooltip label={copied ? T.common.copied : T.stage.copyCode}>
                  <button
                    type="button"
                    onClick={copy}
                    className="rounded-md bg-hover px-2 py-0.5 font-mono text-[13px] font-medium tracking-wide text-fg transition-colors hover:bg-teal-500/12"
                    aria-label={`${T.rooms.code}: ${room.code}`}
                  >
                    {room.code}
                  </button>
                </Tooltip>
              )}
            </CopyButton>
            <CopyButton value={roomLink(invite)}>
              {({ copied, copy }) => (
                <Tooltip label={copied ? T.stage.linkCopied : T.stage.copyLink}>
                  <ActionIcon variant="subtle" color={copied ? 'teal' : 'gray'} onClick={copy} aria-label={T.stage.copyLink}>
                    {copied ? <IconCheck size={16} /> : <IconLink size={16} stroke={1.75} />}
                  </ActionIcon>
                </Tooltip>
              )}
            </CopyButton>
          </div>
        )}
        <RoomAge room={room} icon={16} className={`${room.code ? 'ml-3' : 'ml-auto'} text-sm text-dim`} />
        <span className="ml-1.5 flex items-center gap-1.5 text-sm text-dim">
          <IconUsers size={16} stroke={1.75} />
          {room.members.length}
          {room.maxMembers > 0 && <span className="-ml-1 opacity-60">/{room.maxMembers}</span>}
        </span>
      </header>

      <div ref={ref} className="relative min-h-0 flex-1">
        {focused ? (
          <div className="absolute inset-0 flex flex-col gap-2 p-3">
            <div className="flex min-h-0 flex-1 items-center justify-center">
              <Tile member={focused.member} kind={focused.kind} focused size={mainSize} />
            </div>
            {others.length > 0 && (
              <div className="flex shrink-0 justify-center gap-2 overflow-x-auto">
                {others.map((t) => (
                  <Tile key={t.key} member={t.member} kind={t.kind} focused={false} size={stripSize} />
                ))}
              </div>
            )}
          </div>
        ) : (
          <div className="absolute inset-0 flex flex-wrap content-center justify-center gap-2 p-3">
            {width > 0 &&
              tiles.map((t) => <Tile key={t.key} member={t.member} kind={t.kind} focused={false} size={mainSize} />)}
          </div>
        )}
      </div>

      <div className="flex shrink-0 justify-center px-3 pt-1 pb-4">
        <div className="flex items-center gap-1.5 rounded-2xl border border-line bg-raised p-1.5 shadow-lg shadow-black/5 dark:shadow-black/30">
          <MuteButton size="xl" icon={22} />
          <DeafenButton size="xl" icon={22} />
          <span className="mx-1 h-6 w-px bg-line" />
          <CameraButton size="xl" icon={22} />
          <ScreenButton size="xl" icon={22} />
          <ChangeSourceButton size="xl" icon={22} />
          <SettingsButton size="xl" icon={22} />
          <span className="mx-1 h-6 w-px bg-line" />
          <LeaveButton size="xl" icon={22} filled />
        </div>
      </div>
    </div>
  )
}
