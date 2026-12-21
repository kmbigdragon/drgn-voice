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
import { openUi } from '../stores/ui'
import {
  changeScreenSource,
  leaveRoom,
  startCamera,
  stopCamera,
  stopScreenShare,
  toggleDeafen,
  toggleMute,
  useVoice,
} from '../stores/voice'

type Size = { size?: ActionIconProps['size']; icon?: number }

export function MuteButton({ size = 'lg', icon = 20 }: Size) {
  const muted = useVoice((s) => s.muted || s.deafened || s.micUnavailable)
  const unavailable = useVoice((s) => s.micUnavailable)
  return (
    <Tooltip label={unavailable ? 'Không có micro' : muted ? 'Bật micro' : 'Tắt micro'}>
      <ActionIcon
        size={size}
        variant={muted ? 'light' : 'subtle'}
        color={muted ? 'red' : 'gray'}
        onClick={toggleMute}
        disabled={unavailable}
        aria-label={muted ? 'Bật micro' : 'Tắt micro'}
      >
        {muted ? <IconMicrophoneOff size={icon} stroke={1.75} /> : <IconMicrophone size={icon} stroke={1.75} />}
      </ActionIcon>
    </Tooltip>
  )
}

export function DeafenButton({ size = 'lg', icon = 20 }: Size) {
  const deafened = useVoice((s) => s.deafened)
  return (
    <Tooltip label={deafened ? 'Bật âm thanh' : 'Tắt âm thanh'}>
      <ActionIcon
        size={size}
        variant={deafened ? 'light' : 'subtle'}
        color={deafened ? 'red' : 'gray'}
        onClick={toggleDeafen}
        aria-label={deafened ? 'Bật âm thanh' : 'Tắt âm thanh'}
      >
        {deafened ? <IconHeadphonesOff size={icon} stroke={1.75} /> : <IconHeadphones size={icon} stroke={1.75} />}
      </ActionIcon>
    </Tooltip>
  )
}

export function CameraButton({ size = 'lg', icon = 20 }: Size) {
  const on = useVoice((s) => !!s.camera)
  return (
    <Tooltip label={on ? 'Tắt camera' : 'Bật camera'}>
      <ActionIcon
        size={size}
        variant={on ? 'light' : 'subtle'}
        color={on ? 'teal' : 'gray'}
        onClick={() => void (on ? stopCamera() : startCamera())}
        aria-label={on ? 'Tắt camera' : 'Bật camera'}
      >
        {on ? <IconVideo size={icon} stroke={1.75} /> : <IconVideoOff size={icon} stroke={1.75} />}
      </ActionIcon>
    </Tooltip>
  )
}

export function ScreenButton({ size = 'lg', icon = 20 }: Size) {
  const on = useVoice((s) => !!s.screen)
  return (
    <Tooltip label={on ? 'Dừng chia sẻ màn hình' : 'Chia sẻ màn hình'}>
      <ActionIcon
        size={size}
        variant={on ? 'light' : 'subtle'}
        color={on ? 'teal' : 'gray'}
        onClick={() => (on ? void stopScreenShare() : openUi({ screenShare: true }))}
        aria-label={on ? 'Dừng chia sẻ màn hình' : 'Chia sẻ màn hình'}
      >
        {on ? <IconScreenShareOff size={icon} stroke={1.75} /> : <IconScreenShare size={icon} stroke={1.75} />}
      </ActionIcon>
    </Tooltip>
  )
}

/** Switches the shared screen or window without stopping; shown only while sharing. */
export function ChangeSourceButton({ size = 'lg', icon = 20, variant = 'subtle' }: Size & { variant?: ActionIconProps['variant'] }) {
  const on = useVoice((s) => !!s.screen)
  if (!on) return null
  return (
    <Tooltip label="Đổi nguồn chia sẻ">
      <ActionIcon size={size} variant={variant} color="gray" onClick={() => void changeScreenSource()} aria-label="Đổi nguồn chia sẻ">
        <IconArrowsExchange size={icon} stroke={1.75} />
      </ActionIcon>
    </Tooltip>
  )
}

export function SettingsButton({ size = 'lg', icon = 20 }: Size) {
  return (
    <Tooltip label="Cài đặt">
      <ActionIcon size={size} variant="subtle" color="gray" onClick={() => openUi({ settings: true })} aria-label="Cài đặt">
        <IconSettings size={icon} stroke={1.75} />
      </ActionIcon>
    </Tooltip>
  )
}

export function LeaveButton({ size = 'lg', icon = 20, filled }: Size & { filled?: boolean }) {
  return (
    <Tooltip label="Rời phòng">
      <ActionIcon size={size} variant={filled ? 'filled' : 'subtle'} color="red" onClick={() => void leaveRoom()} aria-label="Rời phòng">
        <IconPhoneOff size={icon} stroke={1.75} />
      </ActionIcon>
    </Tooltip>
  )
}
