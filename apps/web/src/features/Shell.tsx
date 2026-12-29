import { AppShell, Burger } from '@mantine/core'
import { useMediaQuery } from '@mantine/hooks'
import { ColorSchemeToggle } from '../components/ColorSchemeToggle'
import { LanguageToggle } from '../components/LanguageToggle'
import { Logo } from '../components/Logo'
import { useSession } from '@drgn/core/session'
import { useT } from '../i18n'
import { openUi, useUi } from '../stores/ui'
import { useVoice } from '../stores/voice'
import { AudioOutputs } from './stage/AudioOutputs'
import { DesktopSourcePicker } from './stage/DesktopSourcePicker'
import { Lobby } from './stage/Lobby'
import { PopOuts } from './stage/PopOuts'
import { Stage } from './stage/Stage'
import { ScreenShareModal } from './stage/ScreenShareModal'
import { CreateRoomModal, InviteModal, JoinModal } from './rooms/RoomModals'
import { useRoomUrl } from './rooms/roomUrl'
import { SettingsModal } from './settings/SettingsModal'
import { Sidebar } from './Sidebar'
import { useActivity } from './useActivity'
import { useDesktopEvents } from './useDesktopEvents'
import { useNewVersion } from './useNewVersion'
import { useShortcuts } from './useShortcuts'

export function Shell() {
  const navOpen = useUi((s) => s.navOpen)
  const status = useSession((s) => s.status)
  const inRoom = useVoice((s) => s.roomId !== null)
  const mobile = useMediaQuery('(max-width: 47.99em)') ?? false
  const T = useT()
  useShortcuts()
  useDesktopEvents()
  useNewVersion()
  useActivity()
  useRoomUrl()

  return (
    <AppShell
      header={{ height: 52, collapsed: !mobile }}
      navbar={{ width: 304, breakpoint: 'sm', collapsed: { mobile: !navOpen } }}
      padding={0}
      withBorder={false}
    >
      <AppShell.Header className="flex items-center justify-between border-b border-line bg-panel px-3">
        <div className="flex items-center gap-2">
          <Burger opened={navOpen} onClick={() => openUi({ navOpen: !navOpen })} size="sm" aria-label={T.shell.roomList} />
          <Logo size={24} />
        </div>
        <div className="flex items-center">
          <LanguageToggle />
          <ColorSchemeToggle />
        </div>
      </AppShell.Header>
      <AppShell.Navbar className="border-r border-line bg-panel">
        <Sidebar />
      </AppShell.Navbar>
      <AppShell.Main className="h-dvh bg-app">
        {status !== 'online' && (
          <div className="absolute top-3 left-1/2 z-20 -translate-x-1/2 rounded-full border border-amber-500/30 bg-amber-50 px-3 py-1 text-xs font-medium text-amber-800 shadow-sm dark:bg-amber-950/80 dark:text-amber-200">
            {T.shell.reconnecting}
          </div>
        )}
        {inRoom ? <Stage /> : <Lobby />}
      </AppShell.Main>

      <AudioOutputs />
      <PopOuts />
      <CreateRoomModal />
      <JoinModal />
      <InviteModal />
      <ScreenShareModal />
      <DesktopSourcePicker />
      <SettingsModal />
    </AppShell>
  )
}
