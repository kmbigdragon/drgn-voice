import { ActionIcon, Button, ScrollArea, Tooltip } from '@mantine/core'
import { IconPhoneOff, IconPlus, IconScreenShare, IconScreenShareOff, IconVideo, IconVideoOff } from '@tabler/icons-react'
import type { ReactNode } from 'react'
import { ColorSchemeToggle } from '../components/ColorSchemeToggle'
import { LanguageToggle } from '../components/LanguageToggle'
import { Logo } from '../components/Logo'
import { pingTone } from '../components/ping'
import { PingText } from '../components/PingText'
import { UserAvatar } from '../components/UserAvatar'
import { useT } from '../i18n'
import { useSession } from '@drgn/core/session'
import { keyLabel, useSettings } from '../stores/settings'
import { openUi } from '../stores/ui'
import {
  leaveRoom,
  startCamera,
  stopCamera,
  stopScreenShare,
  useCurrentRoom,
  useSelfId,
  useServerMuted,
  useVoice,
} from '../stores/voice'
import { ChangeSourceButton, DeafenButton, MuteButton, SettingsButton } from './controls'
import { RoomList } from './rooms/RoomList'

/** Three bars lit by connection quality, like a phone's signal meter. */
function SignalBars({ ms, connected }: { ms: number | undefined; connected: boolean }) {
  const tone = connected ? pingTone(ms) : 'pending'
  const lit = tone === 'good' ? 3 : tone === 'fair' ? 2 : tone === 'poor' ? 1 : 0
  const color = {
    good: 'bg-teal-600 dark:bg-teal-400',
    fair: 'bg-amber-500',
    poor: 'bg-red-500',
    pending: 'bg-amber-500',
  }[tone]
  return (
    <span
      className={`flex size-9 shrink-0 items-end justify-center gap-[3px] rounded-lg pb-2.5 ${
        tone === 'good' ? 'bg-teal-500/12' : 'bg-amber-500/12'
      }`}
    >
      {[8, 12, 16].map((h, i) => (
        <span
          key={h}
          className={`w-[3px] origin-bottom rounded-full ${i < lit ? color : 'bg-current opacity-20'} ${
            tone === 'pending' ? 'animate-[voice-bars_1s_ease-in-out_infinite]' : ''
          }`}
          style={{ height: h, animationDelay: `${i * 150}ms` }}
        />
      ))}
    </span>
  )
}

type PanelToggleProps = { active: boolean; icon: ReactNode; label: string; onClick: () => void; disabled: boolean }

function PanelToggle({ active, icon, label, onClick, disabled }: PanelToggleProps) {
  return (
    <Button
      variant={active ? 'light' : 'default'}
      color={active ? 'teal' : 'gray'}
      size="xs"
      h={34}
      fullWidth
      leftSection={icon}
      onClick={onClick}
      disabled={disabled}
      className="font-medium"
    >
      {label}
    </Button>
  )
}

function VoicePanel() {
  const phase = useVoice((s) => s.phase)
  const self = useSelfId()
  const ping = useVoice((s) => s.pings[self])
  const camera = useVoice((s) => !!s.camera)
  const screen = useVoice((s) => !!s.screen)
  const voiceOnly = useVoice((s) => s.tunneled !== null)
  const route = useVoice((s) => s.route)
  const room = useCurrentRoom()
  const T = useT()
  if (!room || phase === 'idle') return null
  const connected = phase === 'connected'
  const status = (
    <span className={connected && !voiceOnly ? 'text-teal-700 dark:text-teal-400' : 'text-amber-600 dark:text-amber-400'}>
      {voiceOnly ? T.sidebar.voiceOnly : T.sidebar.phase[phase]}
    </span>
  )
  return (
    <div className="mx-2 mb-2 rounded-xl border border-line bg-raised p-2.5 shadow-sm">
      <div className="flex items-center gap-2.5">
        <SignalBars ms={ping} connected={connected} />
        <div className="min-w-0 flex-1">
          <div className="text-[13px] leading-tight font-semibold">
            {voiceOnly ? <Tooltip label={T.controls.voiceOnly}>{status}</Tooltip> : status}
          </div>
          <div className="mt-0.5 flex min-w-0 items-center gap-1.5 text-xs text-dim">
            <span className="truncate">{room.name}</span>
            {connected && ping !== undefined && (
              <>
                <span className="opacity-50">·</span>
                <PingText ms={ping} route={voiceOnly ? 'tunnel' : route} />
              </>
            )}
          </div>
        </div>
        <Tooltip label={T.sidebar.leave}>
          <ActionIcon variant="light" color="red" size="lg" onClick={() => void leaveRoom()} aria-label={T.sidebar.leave}>
            <IconPhoneOff size={18} stroke={1.75} />
          </ActionIcon>
        </Tooltip>
      </div>
      <div className="mt-2.5 grid grid-cols-2 gap-2">
        <PanelToggle
          active={camera}
          icon={camera ? <IconVideo size={16} stroke={1.75} /> : <IconVideoOff size={16} stroke={1.75} />}
          label={T.sidebar.camera}
          onClick={() => void (camera ? stopCamera() : startCamera())}
          disabled={voiceOnly && !camera}
        />
        <div className="flex min-w-0 gap-1.5">
          <PanelToggle
            active={screen}
            icon={screen ? <IconScreenShareOff size={16} stroke={1.75} /> : <IconScreenShare size={16} stroke={1.75} />}
            label={screen ? T.sidebar.stop : T.sidebar.screen}
            onClick={() => (screen ? void stopScreenShare() : openUi({ screenShare: true }))}
            disabled={voiceOnly && !screen}
          />
          <ChangeSourceButton size={34} icon={16} variant="default" />
        </div>
      </div>
    </div>
  )
}

function UserPanel() {
  const account = useSession((s) => s.account)
  const status = useSession((s) => s.status)
  const self = useSelfId()
  const speaking = useVoice((s) => !!s.speaking[self])
  const inRoom = useVoice((s) => s.roomId !== null)
  const muted = useVoice((s) => s.muted || s.deafened)
  const silenced = useServerMuted()
  const ptt = useSettings((s) => s.inputMode === 'ptt')
  const pttKey = useSettings((s) => s.pttKey)
  const T = useT()

  let subtitle = status === 'online' ? T.sidebar.online : T.sidebar.connecting
  if (status === 'online' && inRoom) {
    if (muted) subtitle = T.sidebar.micOff
    else if (silenced) subtitle = T.rooms.mutedByOwner
    else if (speaking) subtitle = T.sidebar.speaking
    else if (ptt) subtitle = T.sidebar.holdToTalk(keyLabel(pttKey, T))
  }

  return (
    <div className="flex items-center gap-2 px-3 py-2.5">
      <div className="relative shrink-0">
        <UserAvatar
          name={account?.username}
          url={account?.avatarUrl}
          size={36}
          className={`ring-2 ring-offset-2 ring-offset-panel transition-shadow duration-100 ${
            speaking ? 'ring-teal-500' : 'ring-transparent'
          }`}
        />
        <span
          className={`absolute -right-0.5 -bottom-0.5 size-3 rounded-full border-2 border-panel ${
            status === 'online' ? 'bg-teal-500' : 'bg-amber-500'
          }`}
        />
      </div>
      <div className="min-w-0 flex-1">
        <div className="truncate text-sm leading-tight font-semibold">{account?.username}</div>
        <div className="truncate text-xs text-dim">{subtitle}</div>
      </div>
      <div className="flex shrink-0 items-center gap-0.5">
        <MuteButton size="lg" icon={19} />
        <DeafenButton size="lg" icon={19} />
        <SettingsButton size="lg" icon={19} />
      </div>
    </div>
  )
}

export function Sidebar() {
  const count = useSession((s) => s.rooms.length)
  const T = useT()
  return (
    <div className="flex h-full flex-col">
      <div className="hidden h-14 shrink-0 items-center justify-between px-4 sm:flex">
        <Logo />
        <div className="flex items-center">
          <LanguageToggle />
          <ColorSchemeToggle />
        </div>
      </div>
      <div className="flex items-center justify-between px-4 pt-2 pb-1.5">
        <span className="text-[11px] font-semibold tracking-wider text-dim uppercase">
          {T.sidebar.rooms}{count > 0 && <span className="ml-1.5 opacity-70">{count}</span>}
        </span>
        <Tooltip label={T.sidebar.createRoom}>
          <ActionIcon variant="subtle" color="gray" size="sm" onClick={() => openUi({ createRoom: true })} aria-label={T.sidebar.createRoom}>
            <IconPlus size={16} stroke={2} />
          </ActionIcon>
        </Tooltip>
      </div>
      <ScrollArea className="min-h-0 flex-1 px-2" type="auto">
        <RoomList />
      </ScrollArea>
      <div className="shrink-0 border-t border-line pt-2">
        <VoicePanel />
        <UserPanel />
      </div>
    </div>
  )
}
