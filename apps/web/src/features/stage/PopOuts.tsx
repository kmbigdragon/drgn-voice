import { IconArrowBackUp, IconMaximize, IconScreenShare } from '@tabler/icons-react'
import { useEffect, useRef, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Source } from '@drgn/core/proto/voice_pb'
import { useT } from '../../i18n'
import { useCurrentRoom, useVoice, useWatching } from '../../stores/voice'
import { StreamLoading } from './Loading'
import { closePopOut, usePopOuts } from './popout'
import { useViewReport, type TileKind } from './views'
import { VideoView } from './VideoView'

function WindowButton({ label, onClick, children }: { label: string; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      onClick={onClick}
      className="flex size-9 items-center justify-center rounded-lg bg-black/55 text-white backdrop-blur-sm hover:bg-black/75"
    >
      {children}
    </button>
  )
}

function PopOut({ id, popup }: { id: string; popup: Window }) {
  const [userId, source] = id.split(':')
  const kind = Number(source) as TileKind
  const ref = useRef<HTMLDivElement>(null)
  const member = useCurrentRoom()?.members.find((m) => m.userId === userId)
  const track = useVoice((s) => s.remote[userId]?.[kind === Source.CAMERA ? 'camera' : 'screen'])?.track
  const watching = useWatching(userId)
  const active = kind === Source.CAMERA ? !!member?.camera : !!member?.screen && watching
  const T = useT()
  const waiting = <StreamLoading name={member?.username ?? ''} />
  useViewReport(ref, userId, kind, true, active)

  // The share ended, or this side left the room.
  useEffect(() => {
    if (!active) closePopOut(id)
  }, [active, id])

  const toggleFullscreen = () => {
    if (popup.document.fullscreenElement) void popup.document.exitFullscreen()
    else void ref.current?.requestFullscreen()
  }

  return createPortal(
    <div ref={ref} className="group relative h-dvh w-dvw bg-black" onDoubleClick={toggleFullscreen}>
      {track ? <VideoView track={track} fit="contain" waiting={waiting} /> : waiting}
      <div className="absolute bottom-3 left-3 flex items-center gap-1.5 rounded-lg bg-black/55 px-2 py-1 text-[13px] font-medium text-white opacity-0 backdrop-blur-sm transition-opacity group-hover:opacity-100">
        {kind === Source.SCREEN && <IconScreenShare size={14} />}
        {member?.username}
      </div>
      <div
        className="absolute top-3 right-3 flex gap-1.5 opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100"
        onDoubleClick={(e) => e.stopPropagation()}
      >
        <WindowButton label={T.stage.popIn} onClick={() => closePopOut(id)}>
          <IconArrowBackUp size={18} />
        </WindowButton>
        <WindowButton label={T.stage.fullscreen} onClick={toggleFullscreen}>
          <IconMaximize size={18} />
        </WindowButton>
      </div>
    </div>,
    popup.document.body,
  )
}

/** Renders the videos that were moved to windows of their own. */
export function PopOuts() {
  const windows = usePopOuts((s) => s.windows)
  return Object.entries(windows).map(([key, popup]) => <PopOut key={key} id={key} popup={popup} />)
}
