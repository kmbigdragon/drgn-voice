import { Button, Group, Kbd, Text } from '@mantine/core'
import { useEffect, useState } from 'react'
import { useT } from '../../i18n'
import { isModifierKey, mouseCode, shortcutLabel, shortcutOf } from '../../stores/settings'

type Props = {
  label: string
  value: string
  onChange: (key: string) => void
  /** Takes modifiers together with a key, as in Ctrl+Shift+M, and can be left without a key. */
  combination?: boolean
}

/** Shows a key and lets the user press another one. Escape keeps the old one. */
export function KeyCapture({ label, value, onChange, combination }: Props) {
  const [capturing, setCapturing] = useState(false)
  const M = useT()
  const T = M.settings

  useEffect(() => {
    if (!capturing) return
    document.body.dataset.capturingKey = '1'
    const finish = (key: string | null) => {
      if (key) onChange(key)
      setCapturing(false)
    }
    const onKey = (e: KeyboardEvent) => {
      e.preventDefault()
      e.stopPropagation()
      if (e.code === 'Escape') return finish(null)
      if (!combination) return finish(e.code)
      if (!isModifierKey(e.code)) finish(shortcutOf(e))
    }
    const onMouse = (e: MouseEvent) => {
      const code = mouseCode(e.button)
      if (!code) return
      e.preventDefault()
      e.stopPropagation()
      finish(code)
    }
    window.addEventListener('keydown', onKey, { capture: true })
    window.addEventListener('mousedown', onMouse, { capture: true })
    return () => {
      delete document.body.dataset.capturingKey
      window.removeEventListener('keydown', onKey, { capture: true })
      window.removeEventListener('mousedown', onMouse, { capture: true })
    }
  }, [capturing, combination, onChange])

  return (
    <Group gap="sm" justify={combination ? 'space-between' : undefined}>
      <Text size="sm">{label}</Text>
      <Group gap="xs">
        {value || capturing ? (
          <Kbd>{capturing ? '…' : shortcutLabel(value, M)}</Kbd>
        ) : (
          <Text size="sm" c="dimmed">
            {T.shortcuts.none}
          </Text>
        )}
        <Button size="xs" variant="default" onClick={() => setCapturing(true)}>
          {capturing ? T.pressKey : T.changeKey}
        </Button>
        {combination && value && !capturing && (
          <Button size="xs" variant="subtle" color="gray" onClick={() => onChange('')}>
            {T.shortcuts.clear}
          </Button>
        )}
      </Group>
    </Group>
  )
}
