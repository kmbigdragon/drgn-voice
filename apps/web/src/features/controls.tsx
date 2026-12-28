// Buttons shared by the sidebar panels and the stage's control bar.

import { ActionIcon, Tooltip, type ActionIconProps } from '@mantine/core'
import {
  IconArrowsExchange,
  IconHeadphones,
  IconHeadphonesOff,
  IconMicrophone,
  IconMicrophoneOff,
  IconPhoneOff,
  IconScreenShare,
  IconScreenShareOff,
  IconSettings,
  IconVideo,
  IconVideoOff,
} from '@tabler/icons-react'
import { useT } from '../i18n'
import { openUi } from '../stores/ui'
import {
  changeScreenSource,
  leaveRoom,
  startCamera,
  stopCamera,
  stopScreenShare,
  toggleDeafen,
  toggleMute,
  useServerMuted,
  useVoice,
} from '../stores/voice'

type Size = { size?: ActionIconProps['size']; icon?: number }

export function MuteButton({ size = 'lg', icon = 20 }: Size) {
  const muted = useVoice((s) => s.muted || s.deafened || s.micUnavailable)
  const unavailable = useVoice((s) => s.micUnavailable)
  const silenced = useServerMuted()
  const T = useT().controls
  return (
    <Tooltip label={unavailable ? T.noMic : silenced ? T.mutedByOwner : muted ? T.unmute : T.mute}>
      <ActionIcon
        size={size}
        variant={muted || silenced ? 'light' : 'subtle'}
        color={muted ? 'red' : silenced ? 'yellow' : 'gray'}
        onClick={toggleMute}
        disabled={unavailable}
        aria-label={muted ? T.unmute : T.mute}
      >
        {muted || silenced ? <IconMicrophoneOff size={icon} stroke={1.75} /> : <IconMicrophone size={icon} stroke={1.75} />}
      </ActionIcon>
    </Tooltip>
  )
}

export function DeafenButton({ size = 'lg', icon = 20 }: Size) {
  const deafened = useVoice((s) => s.deafened)
  const T = useT().controls
  return (
    <Tooltip label={deafened ? T.undeafen : T.deafen}>
      <ActionIcon
        size={size}
        variant={deafened ? 'light' : 'subtle'}
        color={deafened ? 'red' : 'gray'}
        onClick={toggleDeafen}
        aria-label={deafened ? T.undeafen : T.deafen}
      >
        {deafened ? <IconHeadphonesOff size={icon} stroke={1.75} /> : <IconHeadphones size={icon} stroke={1.75} />}
      </ActionIcon>
    </Tooltip>
  )
}

export function CameraButton({ size = 'lg', icon = 20 }: Size) {
  const on = useVoice((s) => !!s.camera)
  const blocked = useVoice((s) => s.tunneled !== null) && !on
  const T = useT().controls
  return (
    <Tooltip label={blocked ? T.voiceOnly : on ? T.cameraOff : T.cameraOn}>
      <ActionIcon
        size={size}
        variant={on ? 'light' : 'subtle'}
        color={on ? 'teal' : 'gray'}
        onClick={() => void (on ? stopCamera() : startCamera())}
        disabled={blocked}
        aria-label={on ? T.cameraOff : T.cameraOn}
      >
        {on ? <IconVideo size={icon} stroke={1.75} /> : <IconVideoOff size={icon} stroke={1.75} />}
      </ActionIcon>
    </Tooltip>
  )
}

export function ScreenButton({ size = 'lg', icon = 20 }: Size) {
  const on = useVoice((s) => !!s.screen)
  const blocked = useVoice((s) => s.tunneled !== null) && !on
  const T = useT().controls
  return (
    <Tooltip label={blocked ? T.voiceOnly : on ? T.stopShare : T.shareScreen}>
      <ActionIcon
        size={size}
        variant={on ? 'light' : 'subtle'}
        color={on ? 'teal' : 'gray'}
        onClick={() => (on ? void stopScreenShare() : openUi({ screenShare: true }))}
        disabled={blocked}
        aria-label={on ? T.stopShare : T.shareScreen}
      >
        {on ? <IconScreenShareOff size={icon} stroke={1.75} /> : <IconScreenShare size={icon} stroke={1.75} />}
      </ActionIcon>
    </Tooltip>
  )
}

/** Switches the shared screen or window without stopping; shown only while sharing. */
export function ChangeSourceButton({ size = 'lg', icon = 20, variant = 'subtle' }: Size & { variant?: ActionIconProps['variant'] }) {
  const on = useVoice((s) => !!s.screen)
  const T = useT().controls
  if (!on) return null
  return (
    <Tooltip label={T.changeSource}>
      <ActionIcon size={size} variant={variant} color="gray" onClick={() => void changeScreenSource()} aria-label={T.changeSource}>
        <IconArrowsExchange size={icon} stroke={1.75} />
      </ActionIcon>
    </Tooltip>
  )
}

export function SettingsButton({ size = 'lg', icon = 20 }: Size) {
  const T = useT().controls
  return (
    <Tooltip label={T.settings}>
      <ActionIcon size={size} variant="subtle" color="gray" onClick={() => openUi({ settings: true })} aria-label={T.settings}>
        <IconSettings size={icon} stroke={1.75} />
      </ActionIcon>
    </Tooltip>
  )
}

export function LeaveButton({ size = 'lg', icon = 20, filled }: Size & { filled?: boolean }) {
  const T = useT().controls
  return (
    <Tooltip label={T.leave}>
      <ActionIcon size={size} variant={filled ? 'filled' : 'subtle'} color="red" onClick={() => void leaveRoom()} aria-label={T.leave}>
        <IconPhoneOff size={icon} stroke={1.75} />
      </ActionIcon>
    </Tooltip>
  )
}
