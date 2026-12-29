import { Button, Group, Modal, SegmentedControl, Stack, Switch, Text } from '@mantine/core'
import { IconScreenShare } from '@tabler/icons-react'
import { useState } from 'react'
import type { ScreenContent, ScreenOptions } from '@drgn/core/media/layers'
import { useT } from '../../i18n'
import { useSettings } from '../../stores/settings'
import { openUi, useUi } from '../../stores/ui'
import { startScreenShare } from '../../stores/voice'

function Field({ label, description, children }: { label: string; description?: string; children: React.ReactNode }) {
  return (
    <Stack gap={4}>
      <Text size="sm" fw={500}>
        {label}
      </Text>
      {children}
      {description && (
        <Text size="xs" c="dimmed">
          {description}
        </Text>
      )}
    </Stack>
  )
}

export function ScreenShareModal() {
  const opened = useUi((s) => s.screenShare)
  const screen = useSettings((s) => s.screen)
  const update = useSettings((s) => s.update)
  const [starting, setStarting] = useState(false)
  const M = useT()
  const T = M.screenShare
  const patch = (p: Partial<typeof screen>) => update({ screen: { ...screen, ...p } })
  const close = () => openUi({ screenShare: false })

  const start = async () => {
    setStarting(true)
    // getDisplayMedia needs the click's user activation: call it right away.
    const done = startScreenShare(screen)
    close()
    await done
    setStarting(false)
  }

  return (
    <Modal opened={opened} onClose={close} title={T.title} centered>
      <Stack>
        <Field label={T.resolution} description={T.resolutionHint}>
          <SegmentedControl
            fullWidth
            value={String(screen.resolution)}
            onChange={(v) => patch({ resolution: Number(v) as ScreenOptions['resolution'] })}
            data={[
              { label: '720p (HD)', value: '720' },
              { label: '1080p (Full HD)', value: '1080' },
              { label: '1440p (2K)', value: '1440' },
            ]}
          />
        </Field>
        <Field label={T.frameRate} description={screen.fps > 60 ? T.fastHint : undefined}>
          <SegmentedControl
            fullWidth
            value={String(screen.fps)}
            onChange={(v) => patch({ fps: Number(v) as ScreenOptions['fps'] })}
            data={[
              { label: '30 FPS', value: '30' },
              { label: '60 FPS', value: '60' },
              { label: '120 FPS', value: '120' },
            ]}
          />
        </Field>
        <Field
          label={T.priority}
          description={screen.content === 'motion' ? T.motionHint : T.detailHint}
        >
          <SegmentedControl
            fullWidth
            value={screen.content}
            onChange={(v) => patch({ content: v as ScreenContent })}
            data={[
              { label: T.motion, value: 'motion' },
              { label: T.detail, value: 'detail' },
            ]}
          />
        </Field>
        <Switch
          label={T.audio}
          description={T.audioHint}
          checked={screen.audio}
          onChange={(e) => patch({ audio: e.currentTarget.checked })}
        />
        <Group justify="flex-end" mt="xs">
          <Button variant="default" onClick={close}>
            {M.common.cancel}
          </Button>
          <Button leftSection={<IconScreenShare size={16} />} loading={starting} onClick={() => void start()}>
            {T.choose}
          </Button>
        </Group>
      </Stack>
    </Modal>
  )
}
