import { Stack, Text } from '@mantine/core'
import { desktop } from '@drgn/core/desktop'
import { useT } from '../../i18n'
import { useSettings } from '../../stores/settings'
import { KeyCapture } from './KeyCapture'
import { Section } from './Section'

export function ShortcutsTab() {
  const muteKey = useSettings((s) => s.muteKey)
  const deafenKey = useSettings((s) => s.deafenKey)
  const pttKey = useSettings((s) => s.pttKey)
  const ptt = useSettings((s) => s.inputMode === 'ptt')
  const update = useSettings((s) => s.update)
  const T = useT().settings
  return (
    <Section title={T.shortcuts.title}>
      <Stack gap="md">
        <KeyCapture label={T.shortcuts.mute} value={muteKey} onChange={(key) => update({ muteKey: key })} combination />
        <KeyCapture label={T.shortcuts.deafen} value={deafenKey} onChange={(key) => update({ deafenKey: key })} combination />
        {ptt && <KeyCapture label={T.pttKey} value={pttKey} onChange={(key) => update({ pttKey: key })} />}
      </Stack>
      <Text size="xs" c="dimmed">
        {desktop()?.setShortcut ? T.shortcuts.global : T.shortcuts.focused}
      </Text>
    </Section>
  )
}
