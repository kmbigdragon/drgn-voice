import { Button, Group, Modal, SegmentedControl, Stack, Switch, Text } from '@mantine/core'
import { IconScreenShare } from '@tabler/icons-react'
import { useState } from 'react'
import type { FrameRate, ScreenContent, ScreenResolution } from '@drgn/core/media/layers'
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
    <Modal opened={opened} onClose={close} title="Chia sẻ màn hình" centered>
      <Stack>
        <Field label="Độ phân giải">
          <SegmentedControl
            fullWidth
            value={String(screen.resolution)}
            onChange={(v) => patch({ resolution: Number(v) as ScreenResolution })}
            data={[
              { label: '1080p (Full HD)', value: '1080' },
              { label: '1440p (2K)', value: '1440' },
            ]}
          />
        </Field>
        <Field label="Tốc độ khung hình">
          <SegmentedControl
            fullWidth
            value={String(screen.fps)}
            onChange={(v) => patch({ fps: Number(v) as FrameRate })}
            data={[
              { label: '30 FPS', value: '30' },
              { label: '60 FPS', value: '60' },
            ]}
          />
        </Field>
        <Field
          label="Ưu tiên"
          description={
            screen.content === 'motion'
              ? 'Giữ đủ khung hình khi mạng yếu, phù hợp game và video.'
              : 'Giữ chữ sắc nét khi mạng yếu, phù hợp code và tài liệu.'
          }
        >
          <SegmentedControl
            fullWidth
            value={screen.content}
            onChange={(v) => patch({ content: v as ScreenContent })}
            data={[
              { label: 'Chuyển động mượt', value: 'motion' },
              { label: 'Chi tiết sắc nét', value: 'detail' },
            ]}
          />
        </Field>
        <Switch
          label="Chia sẻ âm thanh"
          description="Âm thanh của tab hoặc toàn bộ máy, tùy trình duyệt hỗ trợ"
          checked={screen.audio}
          onChange={(e) => patch({ audio: e.currentTarget.checked })}
        />
        <Group justify="flex-end" mt="xs">
          <Button variant="default" onClick={close}>
            Hủy
          </Button>
          <Button leftSection={<IconScreenShare size={16} />} loading={starting} onClick={() => void start()}>
            Chọn màn hình
          </Button>
        </Group>
      </Stack>
    </Modal>
  )
}
