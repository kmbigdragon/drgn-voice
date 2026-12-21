import {
  Box,
  Button,
  Group,
  Kbd,
  Modal,
  Progress,
  SegmentedControl,
  Select,
  Slider,
  Stack,
  Switch,
  Tabs,
  Text,
  TextInput,
  Title,
} from '@mantine/core'
import { useMediaQuery } from '@mantine/hooks'
import { notifications } from '@mantine/notifications'
import { IconDeviceDesktop, IconMicrophone, IconUser, IconVideo } from '@tabler/icons-react'
import { useEffect, useState } from 'react'
import { describeError } from '@drgn/core/api/gateway'
import { desktop } from '@drgn/core/desktop'
import type { CameraOptions } from '@drgn/core/media/layers'
import type { CodecChoice } from '@drgn/core/media/codecs'
import type { NoiseSuppression } from '../../media/microphone'
import { useSession } from '@drgn/core/session'
import { keyLabel, mouseCode, useSettings, type InputMode } from '../../stores/settings'
import { openUi, useUi } from '../../stores/ui'
import { changeUsername, startCamera, startMicTest, stopCamera, useSelfId, useVoice } from '../../stores/voice'
import { useDevices } from './useDevices'

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <Stack gap="sm">
      <Title order={5}>{title}</Title>
      {children}
    </Stack>
  )
}

function AccountTab() {
  const account = useSession((s) => s.account)
  const signOut = useSession((s) => s.signOut)
  const [name, setName] = useState(account?.username ?? '')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const length = [...name.trim()].length
  const changed = name.trim() !== account?.username

  const save = async (event: React.FormEvent) => {
    event.preventDefault()
    setSaving(true)
    setError('')
    try {
      await changeUsername(name.trim())
      notifications.show({ color: 'teal', message: 'Đã đổi tên hiển thị.' })
    } catch (e) {
      setError(describeError(e))
    } finally {
      setSaving(false)
    }
  }

  return (
    <Stack gap="xl">
      <Section title="Hồ sơ">
        <form onSubmit={save}>
          <Group align="flex-start" wrap="nowrap">
            <TextInput
              flex={1}
              label="Tên hiển thị"
              description="Đổi thoải mái, mọi người trong phòng thấy ngay"
              value={name}
              onChange={(e) => setName(e.currentTarget.value)}
              error={error || (length > 0 && (length < 2 || length > 32) ? 'Từ 2 đến 32 ký tự' : undefined)}
            />
            <Button type="submit" mt={44} loading={saving} disabled={!changed || length < 2 || length > 32}>
              Lưu
            </Button>
          </Group>
        </form>
        {account?.email && <TextInput label="Email" value={account.email} readOnly />}
      </Section>
      <Section title="Phiên đăng nhập">
        <Group>
          <Button variant="light" color="red" onClick={() => void signOut()}>
            Đăng xuất
          </Button>
        </Group>
      </Section>
      <DesktopSection />
    </Stack>
  )
}

function DesktopSection() {
  const bridge = desktop()
  if (!bridge) return null
  return (
    <Section title="Ứng dụng máy tính">
      <Text size="sm" c="dimmed">
        drgn voice {bridge.version} · {location.host}
      </Text>
    </Section>
  )
}

function MicMeter() {
  const threshold = useSettings((s) => s.voiceThreshold)
  const mode = useSettings((s) => s.inputMode)
  const update = useSettings((s) => s.update)
  const self = useSelfId()
  const liveSpeaking = useVoice((s) => !!s.speaking[self])
  const inRoom = useVoice((s) => s.roomId !== null)
  const [level, setLevel] = useState(-100)
  const [testSpeaking, setTestSpeaking] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    let stop: (() => void) | null = null
    let cancelled = false
    startMicTest(setLevel, setTestSpeaking).then(
      (s) => (cancelled ? s() : (stop = s)),
      () => setError('Không mở được micro để thử.'),
    )
    return () => {
      cancelled = true
      stop?.()
    }
  }, [])

  const toPercent = (db: number) => Math.min(100, Math.max(0, db + 100))
  const speaking = inRoom ? liveSpeaking : testSpeaking

  return (
    <Stack gap={6}>
      <Group justify="space-between">
        <Text size="sm" fw={500}>
          {mode === 'voice' ? 'Độ nhạy kích hoạt giọng nói' : 'Mức âm micro'}
        </Text>
        <Text size="xs" c={speaking ? 'teal' : 'dimmed'}>
          {speaking ? 'Đang phát' : 'Im lặng'}
        </Text>
      </Group>
      <Box pos="relative">
        <Progress value={toPercent(level)} color={speaking ? 'teal' : 'gray'} size="lg" transitionDuration={60} />
        {mode === 'voice' && (
          <Slider
            value={threshold}
            onChange={(v) => update({ voiceThreshold: v })}
            min={-100}
            max={0}
            label={(v) => `${v} dB`}
            mt="xs"
          />
        )}
      </Box>
      <Text size="xs" c="dimmed">
        {error ||
          (mode === 'voice'
            ? 'Micro chỉ mở khi có giọng người nói to hơn ngưỡng. Bộ lọc AI tự bỏ qua tiếng gõ phím, quạt, tiếng ồn nền.'
            : 'Thanh đo mức âm thực của micro.')}
      </Text>
    </Stack>
  )
}

function KeyCapture() {
  const pttKey = useSettings((s) => s.pttKey)
  const update = useSettings((s) => s.update)
  const [capturing, setCapturing] = useState(false)

  useEffect(() => {
    if (!capturing) return
    document.body.dataset.capturingKey = '1'
    const onKey = (e: KeyboardEvent) => {
      e.preventDefault()
      e.stopPropagation()
      if (e.code !== 'Escape') update({ pttKey: e.code })
      setCapturing(false)
    }
    const onMouse = (e: MouseEvent) => {
      const code = mouseCode(e.button)
      if (!code) return
      e.preventDefault()
      e.stopPropagation()
      update({ pttKey: code })
      setCapturing(false)
    }
    window.addEventListener('keydown', onKey, { capture: true })
    window.addEventListener('mousedown', onMouse, { capture: true })
    return () => {
      delete document.body.dataset.capturingKey
      window.removeEventListener('keydown', onKey, { capture: true })
      window.removeEventListener('mousedown', onMouse, { capture: true })
    }
  }, [capturing, update])

  return (
    <Group gap="sm">
      <Text size="sm">Phím nhấn để nói:</Text>
      <Kbd>{capturing ? '…' : keyLabel(pttKey)}</Kbd>
      <Button size="xs" variant="default" onClick={() => setCapturing(true)}>
        {capturing ? 'Nhấn phím hoặc nút chuột' : 'Đổi phím'}
      </Button>
    </Group>
  )
}

function VoiceTab() {
  const s = useSettings()
  const inputs = useDevices('audioinput')
  const outputs = useDevices('audiooutput')
  const canChooseOutput = 'setSinkId' in HTMLMediaElement.prototype

  return (
    <Stack gap="xl">
      <Section title="Thiết bị">
        <Group grow align="flex-start">
          <Select label="Micro" data={inputs} value={s.inputDevice} onChange={(v) => s.update({ inputDevice: v ?? '' })} allowDeselect={false} />
          <Select
            label="Loa / tai nghe"
            data={outputs}
            value={s.outputDevice}
            onChange={(v) => s.update({ outputDevice: v ?? '' })}
            disabled={!canChooseOutput}
            allowDeselect={false}
          />
        </Group>
      </Section>

      <Section title="Chế độ nói">
        <SegmentedControl
          value={s.inputMode}
          onChange={(v) => s.update({ inputMode: v as InputMode })}
          data={[
            { label: 'Kích hoạt bằng giọng nói', value: 'voice' },
            { label: 'Nhấn để nói', value: 'ptt' },
          ]}
        />
        {s.inputMode === 'ptt' && (
          <Stack gap={4}>
            <KeyCapture />
            <Text size="xs" c="dimmed">
              {desktop()
                ? 'Phím hoạt động cả khi bạn đang ở ứng dụng khác.'
                : 'Phím chỉ hoạt động khi cửa sổ trình duyệt này đang được chọn. Ứng dụng máy tính nhận phím ở mọi nơi.'}
            </Text>
          </Stack>
        )}
        <MicMeter />
      </Section>

      <Section title="Xử lý âm thanh">
        <Stack gap={4}>
          <Text size="sm" fw={500}>
            Lọc tiếng ồn
          </Text>
          <SegmentedControl
            value={s.noiseSuppression}
            onChange={(v) => s.update({ noiseSuppression: v as NoiseSuppression })}
            data={[
              { label: 'AI (RNNoise)', value: 'rnnoise' },
              { label: 'Của trình duyệt', value: 'browser' },
              { label: 'Tắt', value: 'off' },
            ]}
          />
          <Text size="xs" c="dimmed">
            RNNoise chạy bằng WebAssembly SIMD ngay trên máy bạn, tốn khoảng 3% một nhân CPU.
          </Text>
        </Stack>
        <Switch label="Khử tiếng vọng" checked={s.echoCancellation} onChange={(e) => s.update({ echoCancellation: e.currentTarget.checked })} />
        <Switch label="Tự động cân bằng âm lượng micro" checked={s.autoGainControl} onChange={(e) => s.update({ autoGainControl: e.currentTarget.checked })} />
      </Section>
    </Stack>
  )
}

function VideoTab() {
  const camera = useSettings((s) => s.camera)
  const update = useSettings((s) => s.update)
  const cameras = useDevices('videoinput')
  const cameraOn = useVoice((s) => !!s.camera)

  const patch = (p: Partial<CameraOptions>) => {
    update({ camera: { ...camera, ...p } })
    // Apply right away if the camera is running.
    if (cameraOn) void stopCamera().then(startCamera)
  }

  return (
    <Stack gap="xl">
      <Section title="Camera">
        <Select label="Thiết bị" data={cameras} value={camera.deviceId} onChange={(v) => patch({ deviceId: v ?? '' })} allowDeselect={false} />
        <Stack gap={4}>
          <Text size="sm" fw={500}>
            Độ phân giải
          </Text>
          <SegmentedControl
            value={String(camera.resolution)}
            onChange={(v) => patch({ resolution: Number(v) as CameraOptions['resolution'] })}
            data={[
              { label: '720p', value: '720' },
              { label: '1080p', value: '1080' },
              { label: '1440p', value: '1440' },
            ]}
          />
        </Stack>
        <Stack gap={4}>
          <Text size="sm" fw={500}>
            Tốc độ khung hình
          </Text>
          <SegmentedControl
            value={String(camera.fps)}
            onChange={(v) => patch({ fps: Number(v) as CameraOptions['fps'] })}
            data={[
              { label: '30 FPS', value: '30' },
              { label: '60 FPS', value: '60' },
            ]}
          />
        </Stack>
        <Text size="xs" c="dimmed">
          Camera được gửi ở 3 mức chất lượng cùng lúc. Người xem tự nhận mức vừa với khung hình và đường truyền của họ.
        </Text>
      </Section>
    </Stack>
  )
}

function ScreenTab() {
  const codec = useSettings((s) => s.codec)
  const preview = useSettings((s) => s.screenPreview)
  const update = useSettings((s) => s.update)
  const [hardware, setHardware] = useState<Record<string, boolean | null>>({})

  useEffect(() => {
    const probe = async (contentType: string) => {
      try {
        const info = await navigator.mediaCapabilities.encodingInfo({
          type: 'webrtc',
          video: { contentType, width: 2560, height: 1440, framerate: 60, bitrate: 16_000_000 },
        })
        return info.supported ? info.powerEfficient : null
      } catch {
        return null
      }
    }
    void Promise.all([probe('video/H264'), probe('video/AV1')]).then(([h264, av1]) => setHardware({ h264, av1 }))
  }, [])

  const describe = (value: boolean | null | undefined) =>
    value === undefined ? 'đang kiểm tra' : value === null ? 'không hỗ trợ' : value ? 'GPU' : 'CPU'

  return (
    <Stack gap="xl">
      <Section title="Bộ mã hóa video">
        <SegmentedControl
          value={codec}
          onChange={(v) => update({ codec: v as CodecChoice })}
          data={[
            { label: 'Tự động', value: 'auto' },
            { label: 'H.264', value: 'h264' },
            { label: 'AV1', value: 'av1' },
          ]}
        />
        <Text size="sm">
          Máy này mã hóa 1440p60: H.264 bằng <b>{describe(hardware.h264)}</b>, AV1 bằng <b>{describe(hardware.av1)}</b>.
        </Text>
        <Text size="xs" c="dimmed">
          Tự động chọn AV1 khi GPU mã hóa được và mọi người trong phòng xem được AV1, nếu không thì dùng H.264.
          AV1 cho hình đẹp hơn ở cùng băng thông, nhưng mã hóa bằng CPU sẽ gây giật.
        </Text>
      </Section>
      <Section title="Mặc định khi chia sẻ">
        <Text size="sm" c="dimmed">
          Độ phân giải, khung hình và âm thanh được chọn mỗi lần bấm chia sẻ màn hình và được ghi nhớ cho lần sau.
        </Text>
        <Switch
          label="Hiện bản xem trước màn hình của mình"
          description="Tắt thì GPU dồn hết cho việc mã hóa, luồng gửi đi mượt hơn. Bật/tắt được ngay trên khung chia sẻ."
          checked={preview}
          onChange={(e) => update({ screenPreview: e.currentTarget.checked })}
        />
      </Section>
    </Stack>
  )
}

export function SettingsModal() {
  const opened = useUi((s) => s.settings)
  const mobile = useMediaQuery('(max-width: 48em)')
  return (
    <Modal
      opened={opened}
      onClose={() => openUi({ settings: false })}
      title="Cài đặt"
      size="xl"
      fullScreen={mobile}
      styles={{ body: { minHeight: 480 } }}
    >
      <Tabs defaultValue="voice" orientation={mobile ? 'horizontal' : 'vertical'} keepMounted={false}>
        <Tabs.List mb={mobile ? 'md' : undefined}>
          <Tabs.Tab value="account" leftSection={<IconUser size={16} />}>
            Tài khoản
          </Tabs.Tab>
          <Tabs.Tab value="voice" leftSection={<IconMicrophone size={16} />}>
            Giọng nói
          </Tabs.Tab>
          <Tabs.Tab value="video" leftSection={<IconVideo size={16} />}>
            Video
          </Tabs.Tab>
          <Tabs.Tab value="screen" leftSection={<IconDeviceDesktop size={16} />}>
            Màn hình
          </Tabs.Tab>
        </Tabs.List>
        <Box px={mobile ? 0 : 'lg'} flex={1}>
          <Tabs.Panel value="account">
            <AccountTab />
          </Tabs.Panel>
          <Tabs.Panel value="voice">
            <VoiceTab />
          </Tabs.Panel>
          <Tabs.Panel value="video">
            <VideoTab />
          </Tabs.Panel>
          <Tabs.Panel value="screen">
            <ScreenTab />
          </Tabs.Panel>
        </Box>
      </Tabs>
    </Modal>
  )
}
