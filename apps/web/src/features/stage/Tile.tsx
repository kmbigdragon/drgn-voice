import { ActionIcon, Button, Popover, Tooltip } from '@mantine/core'
import { IconArrowsMaximize, IconArrowsMinimize, IconEyeOff, IconMaximize, IconScreenShare, IconVolume } from '@tabler/icons-react'
import { useRef, type MouseEvent } from 'react'
import { PingText } from '../../components/PingText'
import { UserAvatar } from '../../components/UserAvatar'
import { useT } from '../../i18n'
import { Source, type Member } from '@drgn/core/proto/voice_pb'
import { useSettings } from '../../stores/settings'
import { changeScreenSource, setFocus, stopScreenShare, useSelfId, useVoice } from '../../stores/voice'
import { MemberStatus, VolumeControl } from '../rooms/RoomList'
import { formatStats, useVideoStats } from './useVideoStats'
import { tileKey, useViewReport, type TileKind } from './views'
import { VideoView } from './VideoView'

type Props = {
  member: Member
  kind: TileKind
  focused: boolean
  size: { width: number; height: number }
}

const chip = 'rounded-lg bg-black/55 text-white backdrop-blur-sm'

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

  const active = kind === Source.CAMERA ? member.camera : member.screen
  const remoteTrack = !isSelf && active ? receiver?.track : undefined
  const track = localCamera ?? localScreen ?? remoteTrack
  useViewReport(ref, member.userId, kind, focused, !isSelf && active)

  const screenSender = useVoice((s) => s.screenSender)
  const stats = useVideoStats(isSelf ? (isScreen ? (screenSender ?? undefined) : undefined) : receiver, isScreen && active)
  const key = tileKey(member.userId, kind)
  const small = size.height < 150

  const toggleFullscreen = (e: MouseEvent) => {
    e.stopPropagation()
    if (document.fullscreenElement) void document.exitFullscreen()
    else void ref.current?.requestFullscreen()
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
        <VideoView track={track} mirror={!!localCamera} fit={isScreen ? 'contain' : 'cover'} />
      ) : isSelf && isScreen ? (
        <div className="flex h-full flex-col items-center justify-center gap-2 p-4 text-center">
          <span className="flex size-12 items-center justify-center rounded-xl bg-white/10">
            <IconScreenShare size={26} stroke={1.5} />
          </span>
          {!small && (
            <>
              <p className="font-semibold">{T.stage.sharingTitle}</p>
              <p className="max-w-xs text-xs text-white/60">{T.stage.previewOff}</p>
            </>
          )}
          <div className={`flex flex-wrap justify-center gap-2 ${small ? '' : 'mt-1'}`}>
            {!small && (
              <Button
                size="compact-sm"
                variant="white"
                color="dark"
                onClick={(e: MouseEvent) => {
                  e.stopPropagation()
                  setPreview(true)
                }}
              >
                {T.stage.preview}
              </Button>
            )}
            <Button
              size="compact-sm"
              variant="white"
              color="dark"
              onClick={(e: MouseEvent) => {
                e.stopPropagation()
                void changeScreenSource()
              }}
            >
              {T.stage.changeSource}
            </Button>
            <Button
              size="compact-sm"
              variant="light"
              color="red"
              onClick={(e: MouseEvent) => {
                e.stopPropagation()
                void stopScreenShare()
              }}
            >
              {T.stage.stopSharing}
            </Button>
          </div>
        </div>
      ) : (
        <div className="flex h-full items-center justify-center">
          <UserAvatar
            name={member.username}
            url={member.avatarUrl}
            size={Math.max(40, Math.min(96, size.height / 3))}
            className={`ring-4 ring-offset-4 ring-offset-tile transition-shadow duration-100 ${
              speaking ? 'ring-teal-500' : 'ring-transparent'
            }`}
          />
        </div>
      )}

      {stats && !small && (
        <span data-stats className={`absolute top-2 left-2 px-2 py-0.5 text-[11px] font-medium tabular-nums ${chip}`}>
          {formatStats(stats, T)}
        </span>
      )}

      <div className={`absolute bottom-2 left-2 flex max-w-[calc(100%-16px)] items-center gap-1.5 px-2 py-1 ${chip}`}>
        {isScreen && <IconScreenShare size={14} className="shrink-0" />}
        <span className="truncate text-[13px] font-medium">
          {member.username}
          {isSelf ? ` (${T.common.you})` : ''}
        </span>
        {!isScreen && <MemberStatus member={member} className="text-white/80" />}
        {!isScreen && !small && <PingText ms={ping} className="text-white/80!" />}
      </div>

      <div
        className="absolute top-2 right-2 flex gap-1 opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100"
        onClick={(e) => e.stopPropagation()}
      >
        {!isSelf && (
          <Popover position="top-end" withArrow>
            <Popover.Target>
              <ActionIcon variant="default" size="md" aria-label={T.rooms.volume}>
                <IconVolume size={16} />
              </ActionIcon>
            </Popover.Target>
            <Popover.Dropdown>
              <VolumeControl userId={member.userId} />
            </Popover.Dropdown>
          </Popover>
        )}
        <Tooltip label={focused ? T.stage.shrink : T.stage.enlarge}>
          <ActionIcon
            variant="default"
            size="md"
            onClick={() => setFocus(focused ? null : key)}
            aria-label={focused ? T.stage.shrink : T.stage.enlarge}
          >
            {focused ? <IconArrowsMinimize size={16} /> : <IconArrowsMaximize size={16} />}
          </ActionIcon>
        </Tooltip>
        {localScreen && (
          <Tooltip label={T.stage.hidePreview}>
            <ActionIcon variant="default" size="md" onClick={() => setPreview(false)} aria-label={T.stage.hidePreview}>
              <IconEyeOff size={16} />
            </ActionIcon>
          </Tooltip>
        )}
        {track && (
          <Tooltip label={T.stage.fullscreen}>
            <ActionIcon variant="default" size="md" onClick={toggleFullscreen} aria-label={T.stage.fullscreen}>
              <IconMaximize size={16} />
            </ActionIcon>
          </Tooltip>
        )}
      </div>
    </div>
  )
}
