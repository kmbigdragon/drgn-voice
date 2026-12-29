import { ActionIcon, Button, Popover, Tooltip } from '@mantine/core'
import {
  IconAdjustmentsHorizontal,
  IconArrowsMaximize,
  IconArrowsMinimize,
  IconExternalLink,
  IconEyeOff,
  IconMaximize,
  IconPictureInPicture,
  IconPlayerPlay,
  IconScreenShare,
} from '@tabler/icons-react'
import { useRef, type MouseEvent, type ReactNode } from 'react'
import { PingText } from '../../components/PingText'
import { UserAvatar } from '../../components/UserAvatar'
import { useT } from '../../i18n'
import { Source, type Member } from '@drgn/core/proto/voice_pb'
import { useSettings } from '../../stores/settings'
import { changeScreenSource, setFocus, stopScreenShare, useCurrentRoom, useSelfId, useVoice, useWatching, watch } from '../../stores/voice'
import { MemberControls } from '../rooms/MemberControls'
import { MemberStatus, OwnerBadge } from '../rooms/RoomList'
import { StreamLoading } from './Loading'
import { closePopOut, popOut, usePopOuts } from './popout'
import { formatStats, useVideoStats } from './useVideoStats'
import { tileKey, useViewReport, type TileKind } from './views'
import { VideoView } from './VideoView'
import { Viewers } from './Viewers'

type Props = {
  member: Member
  kind: TileKind
  focused: boolean
  size: { width: number; height: number }
}

const chip = 'rounded-lg bg-black/55 text-white backdrop-blur-sm'

/** Runs a button inside the tile without the tile's own click, which enlarges it. */
const only = (action: () => void) => (e: MouseEvent) => {
  e.stopPropagation()
  action()
}

function TileAction({ label, onClick, children }: { label: string; onClick: (e: MouseEvent) => void; children: ReactNode }) {
  return (
    <Tooltip label={label}>
      <ActionIcon variant="default" size="md" onClick={onClick} aria-label={label}>
        {children}
      </ActionIcon>
    </Tooltip>
  )
}

/** Stands in for a video that is not playing in this tile. */
function Placeholder({ small, text, hint, children }: { small: boolean; text: string; hint?: string; children?: ReactNode }) {
  return (
    <div className="flex h-full flex-col items-center justify-center gap-2 p-4 text-center">
      {!small && (
        <>
          <span className="flex size-12 items-center justify-center rounded-xl bg-white/10">
            <IconScreenShare size={26} stroke={1.5} />
          </span>
          <p className="font-semibold">{text}</p>
          {hint && <p className="max-w-xs text-xs text-white/60">{hint}</p>}
        </>
      )}
      <div className={`flex flex-wrap justify-center gap-2 ${small ? '' : 'mt-1'}`}>{children}</div>
    </div>
  )
}

export function Tile({ member, kind, focused, size }: Props) {
  const ref = useRef<HTMLDivElement>(null)
  const isSelf = member.userId === useSelfId()
  const T = useT()
  const speaking = useVoice((s) => kind === Source.CAMERA && !!s.speaking[member.userId])
  const ping = useVoice((s) => s.pings[member.userId])
  const receiver = useVoice((s) => s.remote[member.userId]?.[kind === Source.CAMERA ? 'camera' : 'screen'])
  const isScreen = kind === Source.SCREEN
  const localCamera = useVoice((s) => (isSelf && kind === Source.CAMERA ? s.camera?.getVideoTracks()[0] : undefined))
  const preview = useSettings((s) => s.screenPreview)
  const setPreview = (on: boolean) => useSettings.getState().update({ screenPreview: on })
  const localScreen = useVoice((s) => (isSelf && isScreen && preview ? s.screen?.getVideoTracks()[0] : undefined))

  const key = tileKey(member.userId, kind)
  const room = useCurrentRoom()
  const owner = room?.ownerId === member.userId
  const watching = useWatching(member.userId)
  const active = kind === Source.CAMERA ? member.camera : member.screen && watching
  const poppedOut = usePopOuts((s) => key in s.windows)
  const voiceOnly = useVoice((s) => s.tunneled !== null)
  const cutOff = voiceOnly || (!isSelf && member.voiceOnly)
  const receiving = !isSelf && active && !poppedOut && !cutOff
  const remoteTrack = receiving ? receiver?.track : undefined
  const track = localCamera ?? localScreen ?? remoteTrack
  useViewReport(ref, member.userId, kind, receiving)

  const screenSender = useVoice((s) => s.screenSender)
  const stats = useVideoStats(
    isSelf ? (isScreen ? (screenSender ?? undefined) : undefined) : receiver,
    isScreen && (isSelf ? member.screen : receiving),
  )
  const small = size.height < 150
  const avatar = (
    <div className="flex h-full items-center justify-center bg-tile">
      <UserAvatar
        name={member.username}
        url={member.avatarUrl}
        size={Math.max(40, Math.min(96, size.height / 3))}
        className={`ring-4 ring-offset-4 ring-offset-tile transition-shadow duration-100 ${
          speaking ? 'ring-teal-500' : 'ring-transparent'
        }`}
      />
    </div>
  )
  const waiting = isScreen ? <StreamLoading name={member.username} small={small} /> : avatar

  const toggleFullscreen = (e: MouseEvent) => {
    e.stopPropagation()
    if (document.fullscreenElement) void document.exitFullscreen()
    else void ref.current?.requestFullscreen()
  }

  const togglePictureInPicture = () => {
    if (document.pictureInPictureElement) void document.exitPictureInPicture()
    else void ref.current?.querySelector('video')?.requestPictureInPicture().catch(() => {})
  }

  return (
    <div
      ref={ref}
      className={`group relative shrink-0 cursor-pointer overflow-hidden rounded-xl ring-2 ring-inset transition-shadow duration-100 fullscreen:rounded-none ${
        isScreen ? 'bg-black text-white' : 'bg-tile'
      } ${speaking ? 'ring-teal-500' : 'ring-transparent'}`}
      style={{ width: size.width, height: size.height }}
      onClick={() => setFocus(focused ? null : key)}
    >
      {track ? (
        <VideoView track={track} mirror={!!localCamera} fit={isScreen ? 'contain' : 'cover'} waiting={remoteTrack && waiting} />
      ) : isSelf && isScreen ? (
        <Placeholder small={small} text={T.stage.sharingTitle} hint={T.stage.previewOff}>
          {!small && (
            <Button size="compact-sm" variant="white" color="dark" onClick={only(() => setPreview(true))}>
              {T.stage.preview}
            </Button>
          )}
          <Button size="compact-sm" variant="white" color="dark" onClick={only(() => void changeScreenSource())}>
            {T.stage.changeSource}
          </Button>
          <Button size="compact-sm" variant="light" color="red" onClick={only(() => void stopScreenShare())}>
            {T.stage.stopSharing}
          </Button>
        </Placeholder>
      ) : poppedOut ? (
        <Placeholder small={small} text={T.stage.poppedOut}>
          <Button size="compact-sm" variant="white" color="dark" onClick={only(() => closePopOut(key))}>
            {T.stage.popIn}
          </Button>
        </Placeholder>
      ) : isScreen && cutOff ? (
        <Placeholder
          small={small}
          text={T.stage.streaming(member.username)}
          hint={voiceOnly ? T.controls.voiceOnly : T.stage.senderVoiceOnly(member.username)}
        />
      ) : isScreen && !watching ? (
        <Placeholder small={small} text={T.stage.streaming(member.username)}>
          <Button
            size={small ? 'compact-sm' : 'sm'}
            leftSection={<IconPlayerPlay size={16} />}
            onClick={only(() => watch(member.userId, true))}
          >
            {T.stage.watch}
          </Button>
        </Placeholder>
      ) : (
        waiting
      )}

      {stats && stats.width > 0 && !small && (
        <span data-stats className={`absolute top-2 left-2 px-2 py-0.5 text-[11px] font-medium tabular-nums ${chip}`}>
          {formatStats(stats, T)}
        </span>
      )}

      <div
        className={`absolute bottom-2 left-2 flex items-center gap-1.5 px-2 py-1 ${isScreen ? 'max-w-[calc(100%-96px)]' : 'max-w-[calc(100%-16px)]'} ${chip}`}
      >
        {isScreen && <IconScreenShare size={14} className="shrink-0" />}
        <span className="truncate text-[13px] font-medium">
          {member.username}
          {isSelf ? ` (${T.common.you})` : ''}
        </span>
        {!isScreen && owner && <OwnerBadge />}
        {!isScreen && <MemberStatus member={member} className="text-white/80" />}
        {!isScreen && !small && <PingText ms={ping} route={member.voiceOnly ? 'tunnel' : undefined} className="text-white/80!" />}
      </div>

      {isScreen && room && <Viewers room={room} of={member} small={small} portal={size.height < 360} className={chip} />}

      <div
        className="absolute top-2 right-2 flex gap-1 opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100"
        onClick={(e) => e.stopPropagation()}
      >
        {!isSelf && (
          <Popover position="top-end" withArrow>
            <Popover.Target>
              <ActionIcon variant="default" size="md" aria-label={T.stage.manage}>
                <IconAdjustmentsHorizontal size={16} />
              </ActionIcon>
            </Popover.Target>
            <Popover.Dropdown>
              <MemberControls member={member} />
            </Popover.Dropdown>
          </Popover>
        )}
        <TileAction label={focused ? T.stage.shrink : T.stage.enlarge} onClick={() => setFocus(focused ? null : key)}>
          {focused ? <IconArrowsMinimize size={16} /> : <IconArrowsMaximize size={16} />}
        </TileAction>
        {localScreen && (
          <TileAction label={T.stage.hidePreview} onClick={() => setPreview(false)}>
            <IconEyeOff size={16} />
          </TileAction>
        )}
        {remoteTrack && isScreen && (
          <TileAction label={T.stage.stopWatching} onClick={() => watch(member.userId, false)}>
            <IconEyeOff size={16} />
          </TileAction>
        )}
        {remoteTrack && !small && document.pictureInPictureEnabled && (
          <TileAction label={T.stage.pictureInPicture} onClick={togglePictureInPicture}>
            <IconPictureInPicture size={16} />
          </TileAction>
        )}
        {remoteTrack && (
          <TileAction label={T.stage.popOut} onClick={() => popOut(key, `${member.username} · drgn voice`)}>
            <IconExternalLink size={16} />
          </TileAction>
        )}
        {track && (
          <TileAction label={T.stage.fullscreen} onClick={toggleFullscreen}>
            <IconMaximize size={16} />
          </TileAction>
        )}
      </div>
    </div>
  )
}
