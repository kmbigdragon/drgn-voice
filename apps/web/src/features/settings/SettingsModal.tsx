import {
  Box,
  Button,
  FileButton,
  Group,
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
} from '@mantine/core'
import { useMediaQuery } from '@mantine/hooks'
import { notifications } from '@mantine/notifications'
import {
  IconDeviceDesktop,
  IconKeyboard,
  IconLink,
  IconMicrophone,
  IconPhoto,
  IconPhotoUp,
  IconShieldLock,
  IconTrash,
  IconUser,
  IconVideo,
} from '@tabler/icons-react'
import { useEffect, useState } from 'react'
import { desktop } from '@drgn/core/desktop'
import type { CameraOptions } from '@drgn/core/media/layers'
import type { CodecChoice } from '@drgn/core/media/codecs'
import { canChangeBackground, type Background } from '../../media/background'
import { hasBackgroundImage, saveBackgroundImage } from '../../media/background/image'
import { loadDeepFilter, type LoadedDeepFilter } from '../../media/deep-filter'
import type { NoiseSuppression } from '../../media/microphone'
import { hasNativeCapture } from '../../media/native-capture'
import { useSession } from '@drgn/core/session'
import { UserAvatar } from '../../components/UserAvatar'
import { locales, setLocale, t, useLocale, useT, type Locale } from '../../i18n'
import { describeError } from '../../i18n/errors'
import { useSettings, type InputMode } from '../../stores/settings'
import { openUi, useUi } from '../../stores/ui'
import { changeUsername, setAvatar, startCamera, startMicTest, stopCamera, useSelfId, useVoice } from '../../stores/voice'
import { MAX_FILE_BYTES, probeImage, squareAvatar } from './avatarImage'
import { KeyCapture } from './KeyCapture'
import { Section } from './Section'
import { SecurityTab } from './SecurityTab'
import { ShortcutsTab } from './ShortcutsTab'
import { useDevices } from './useDevices'

/** Profile picture: an upload, a link to an image anywhere on https, or none. */
function AvatarSection() {
  const account = useSession((s) => s.account)
  const T = useT()
  const [linkOpen, setLinkOpen] = useState(false)
  const [link, setLink] = useState('')
  const [busy, setBusy] = useState<'upload' | 'link' | 'remove' | null>(null)
  const [error, setError] = useState('')

  const run = async (kind: 'upload' | 'link' | 'remove', work: () => Promise<string | null>) => {
    setBusy(kind)
    setError('')
    try {
      const done = await work()
      if (done) notifications.show({ color: 'teal', message: done })
    } catch (e) {
      setError(describeError(e))
    } finally {
      setBusy(null)
    }
  }

  const upload = (file: File | null) =>
    file &&
    run('upload', async () => {
      if (file.size > MAX_FILE_BYTES) throw new Error(t().avatar.tooLarge)
      const image = await squareAvatar(file).catch(() => {
        throw new Error(t().avatar.notImage)
      })
      await setAvatar({ image })
      setLinkOpen(false)
      return t().avatar.saved
    })

  const applyLink = (event: React.FormEvent) => {
    event.preventDefault()
    void run('link', async () => {
      const url = link.trim()
      if (!/^https:\/\/[^\s/]+/i.test(url)) throw new Error(t().avatar.linkInvalid)
      if (!(await probeImage(url))) throw new Error(t().avatar.linkBroken)
      await setAvatar({ url })
      setLink('')
      setLinkOpen(false)
      return t().avatar.saved
    })
  }

  const remove = () =>
    void run('remove', async () => {
      await setAvatar({})
      return t().avatar.removed
    })

  return (
    <Stack gap="sm">
      <Group align="center" wrap="nowrap" gap="lg">
        <UserAvatar name={account?.username} url={account?.avatarUrl} size={72} radius={999} />
        <Stack gap={6} flex={1}>
          <Text size="sm" fw={500}>
            {T.avatar.title}
          </Text>
          <Group gap="xs">
            <FileButton onChange={upload} accept="image/png,image/jpeg,image/gif,image/webp">
              {(props) => (
                <Button {...props} size="xs" leftSection={<IconPhotoUp size={14} />} loading={busy === 'upload'}>
                  {T.avatar.upload}
                </Button>
              )}
            </FileButton>
            <Button
              size="xs"
              variant={linkOpen ? 'light' : 'default'}
              leftSection={<IconLink size={14} />}
              onClick={() => setLinkOpen(!linkOpen)}
            >
              {T.avatar.useLink}
            </Button>
            {account?.avatarUrl && (
              <Button
                size="xs"
                variant="subtle"
                color="red"
                leftSection={<IconTrash size={14} />}
                loading={busy === 'remove'}
                onClick={remove}
              >
                {T.avatar.remove}
              </Button>
            )}
          </Group>
        </Stack>
      </Group>
      {linkOpen && (
        <form onSubmit={applyLink}>
          <Group align="flex-start" wrap="nowrap">
            <TextInput
              flex={1}
              label={T.avatar.linkLabel}
              description={T.avatar.linkHint}
              placeholder={T.avatar.linkPlaceholder}
              value={link}
              onChange={(e) => setLink(e.currentTarget.value)}
              type="url"
              autoComplete="off"
              data-autofocus
            />
            <Button type="submit" mt={44} loading={busy === 'link'} disabled={!link.trim()}>
              {T.avatar.apply}
            </Button>
          </Group>
        </form>
      )}
      {error ? (
        <Text size="xs" c="red">
          {error}
        </Text>
      ) : (
        <Text size="xs" c="dimmed">
          {T.avatar.hint}
        </Text>
      )}
    </Stack>
  )
}

function LanguageSection() {
  const locale = useLocale((s) => s.locale)
  const T = useT()
  return (
    <Section title={T.settings.language}>
      <SegmentedControl
        value={locale}
        onChange={(v) => setLocale(v as Locale)}
        data={locales}
        w="fit-content"
      />
    </Section>
  )
}

function AccountTab() {
  const account = useSession((s) => s.account)
  const signOut = useSession((s) => s.signOut)
  const M = useT()
  const T = M.settings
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
      notifications.show({ color: 'teal', message: t().settings.nameSaved })
    } catch (e) {
      setError(describeError(e))
    } finally {
      setSaving(false)
    }
  }

  return (
    <Stack gap="xl">
      <Section title={T.profile}>
        <AvatarSection />
        <form onSubmit={save}>
          <Group align="flex-start" wrap="nowrap">
            <TextInput
              flex={1}
              label={T.displayName}
              description={T.displayNameHint}
              value={name}
              onChange={(e) => setName(e.currentTarget.value)}
              error={error || (length > 0 && (length < 2 || length > 32) ? T.nameLength : undefined)}
            />
            <Button type="submit" mt={44} loading={saving} disabled={!changed || length < 2 || length > 32}>
              {M.common.save}
            </Button>
          </Group>
        </form>
      </Section>
      <LanguageSection />
      <Section title={T.session}>
        <Group>
          <Button variant="light" color="red" onClick={() => void signOut()}>
            {T.signOut}
          </Button>
        </Group>
      </Section>
      <DesktopSection />
    </Stack>
  )
}

function DesktopSection() {
  const bridge = desktop()
  const T = useT()
  if (!bridge) return null
  return (
    <Section title={T.settings.desktopApp}>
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
  const [error, setError] = useState(false)
  const T = useT().settings

  useEffect(() => {
    let stop: (() => void) | null = null
    let cancelled = false
    startMicTest(setLevel, setTestSpeaking).then(
      (s) => (cancelled ? s() : (stop = s)),
      () => setError(true),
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
          {mode === 'voice' ? T.sensitivity : T.micLevel}
        </Text>
        <Text size="xs" c={speaking ? 'teal' : 'dimmed'}>
          {speaking ? T.transmitting : T.silent}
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
        {error ? T.micTestFailed : mode === 'voice' ? T.voiceHint : T.levelHint}
      </Text>
    </Stack>
  )
}

function VoiceTab() {
  const s = useSettings()
  const inputs = useDevices('audioinput')
  const outputs = useDevices('audiooutput')
  const canChooseOutput = 'setSinkId' in HTMLMediaElement.prototype
  const T = useT().settings

  return (
    <Stack gap="xl">
      <Section title={T.devices}>
        <Group grow align="flex-start">
          <Select label={T.microphone} data={inputs} value={s.inputDevice} onChange={(v) => s.update({ inputDevice: v ?? '' })} allowDeselect={false} />
          <Select
            label={T.output}
            data={outputs}
            value={s.outputDevice}
            onChange={(v) => s.update({ outputDevice: v ?? '' })}
            disabled={!canChooseOutput}
            allowDeselect={false}
          />
        </Group>
      </Section>

      <Section title={T.inputMode}>
        <SegmentedControl
          value={s.inputMode}
          onChange={(v) => s.update({ inputMode: v as InputMode })}
          data={[
            { label: T.voiceActivity, value: 'voice' },
            { label: T.pushToTalk, value: 'ptt' },
          ]}
        />
        {s.inputMode === 'ptt' && (
          <Stack gap={4}>
            <KeyCapture label={T.pttKey} value={s.pttKey} onChange={(pttKey) => s.update({ pttKey })} />
            <Text size="xs" c="dimmed">
              {desktop() ? T.pttGlobal : T.pttFocused}
            </Text>
          </Stack>
        )}
        <MicMeter />
      </Section>

      <Section title={T.processing}>
        <Stack gap={4}>
          <Text size="sm" fw={500}>
            {T.noise}
          </Text>
          <SegmentedControl
            value={s.noiseSuppression}
            onChange={(v) => s.update({ noiseSuppression: v as NoiseSuppression })}
            data={[
              { label: T.noiseAi, value: 'rnnoise' },
              { label: T.noiseDeep, value: 'deepfilter' },
              { label: T.noiseBrowser, value: 'browser' },
              { label: T.off, value: 'off' },
            ]}
          />
          <Text size="xs" c="dimmed">
            {s.noiseSuppression === 'deepfilter' ? <DeepFilterHint /> : T.noiseHint}
          </Text>
        </Stack>
        <Switch label={T.echo} checked={s.echoCancellation} onChange={(e) => s.update({ echoCancellation: e.currentTarget.checked })} />
        <Switch label={T.agc} checked={s.autoGainControl} onChange={(e) => s.update({ autoGainControl: e.currentTarget.checked })} />
      </Section>

      <Section title={T.sounds}>
        <Switch label={T.soundsLabel} checked={s.sounds} onChange={(e) => s.update({ sounds: e.currentTarget.checked })} />
      </Section>
    </Stack>
  )
}

/** What DeepFilterNet costs on this computer, measured when it is loaded. */
function DeepFilterHint() {
  const [loaded, setLoaded] = useState<LoadedDeepFilter | null>(null)
  const [failed, setFailed] = useState(false)
  const T = useT().settings

  useEffect(() => {
    loadDeepFilter().then(setLoaded, () => setFailed(true))
  }, [])

  if (failed) return T.noiseDeepFailed
  return loaded && !loaded.filter ? T.noiseDeepSlow : T.noiseDeepHint(loaded?.percent ?? 0)
}

function BackgroundSection({ restartCamera }: { restartCamera: () => void }) {
  const background = useSettings((s) => s.background)
  const update = useSettings((s) => s.update)
  const [stored, setStored] = useState(true)
  const [error, setError] = useState('')
  const M = useT()
  const T = M.settings
  const supported = canChangeBackground()

  useEffect(() => {
    void hasBackgroundImage().then(setStored, () => setStored(false))
  }, [])

  const choose = (next: Background) => {
    update({ background: next })
    restartCamera()
  }
  const pick = async (file: File | null) => {
    if (!file) return
    setError('')
    try {
      await saveBackgroundImage(file)
      setStored(true)
      choose('image')
    } catch {
      setError(M.avatar.notImage)
    }
  }

  return (
    <Section title={T.background}>
      <SegmentedControl
        value={background}
        onChange={(v) => choose(v as Background)}
        disabled={!supported}
        data={[
          { label: T.backgroundNone, value: 'none' },
          { label: T.backgroundBlur, value: 'blur' },
          { label: T.backgroundImage, value: 'image', disabled: !stored },
        ]}
      />
      {supported && (
        <FileButton onChange={(file) => void pick(file)} accept="image/png,image/jpeg,image/webp">
          {(props) => (
            <Button {...props} w="fit-content" size="xs" variant="default" leftSection={<IconPhoto size={14} />}>
              {T.backgroundChoose}
            </Button>
          )}
        </FileButton>
      )}
      <Text size="xs" c={error ? 'red' : 'dimmed'}>
        {error || (supported ? T.backgroundHint : T.backgroundUnsupported)}
      </Text>
    </Section>
  )
}

function VideoTab() {
  const camera = useSettings((s) => s.camera)
  const update = useSettings((s) => s.update)
  const cameras = useDevices('videoinput')
  const cameraOn = useVoice((s) => !!s.camera)
  const T = useT().settings

  /** Applies a change right away if the camera is running. */
  const restartCamera = () => {
    if (cameraOn) void stopCamera().then(startCamera)
  }
  const patch = (p: Partial<CameraOptions>) => {
    update({ camera: { ...camera, ...p } })
    restartCamera()
  }

  return (
    <Stack gap="xl">
      <Section title={T.camera}>
        <Select label={T.cameraDevice} data={cameras} value={camera.deviceId} onChange={(v) => patch({ deviceId: v ?? '' })} allowDeselect={false} />
        <Stack gap={4}>
          <Text size="sm" fw={500}>
            {T.resolution}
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
            {T.frameRate}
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
          {T.cameraHint}
        </Text>
      </Section>
      <BackgroundSection restartCamera={restartCamera} />
    </Stack>
  )
}

function ScreenTab() {
  const codec = useSettings((s) => s.codec)
  const preview = useSettings((s) => s.screenPreview)
  const autoWatch = useSettings((s) => s.autoWatch)
  const nativeCapture = useSettings((s) => s.nativeCapture)
  const update = useSettings((s) => s.update)
  const [hardware, setHardware] = useState<Record<string, boolean | null>>({})
  const T = useT().settings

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
    value === undefined ? T.probe.checking : value === null ? T.probe.unsupported : value ? 'GPU' : 'CPU'

  return (
    <Stack gap="xl">
      <Section title={T.encoder}>
        <SegmentedControl
          value={codec}
          onChange={(v) => update({ codec: v as CodecChoice })}
          data={[
            { label: T.auto, value: 'auto' },
            { label: 'H.264', value: 'h264' },
            { label: 'AV1', value: 'av1' },
          ]}
        />
        <Text size="sm">
          {T.encodesWith} <b>{describe(hardware.h264)}</b> {T.and} <b>{describe(hardware.av1)}</b>.
        </Text>
        <Text size="xs" c="dimmed">
          {T.encoderHint}
        </Text>
      </Section>
      <Section title={T.shareDefaults}>
        <Text size="sm" c="dimmed">
          {T.shareDefaultsHint}
        </Text>
        <Switch
          label={T.showPreview}
          description={T.showPreviewHint}
          checked={preview}
          onChange={(e) => update({ screenPreview: e.currentTarget.checked })}
        />
        {hasNativeCapture() && (
          <Switch
            label={T.nativeCapture}
            description={T.nativeCaptureHint}
            checked={nativeCapture}
            onChange={(e) => update({ nativeCapture: e.currentTarget.checked })}
          />
        )}
      </Section>
      <Section title={T.watching}>
        <Switch
          label={T.autoWatch}
          description={T.autoWatchHint}
          checked={autoWatch}
          onChange={(e) => update({ autoWatch: e.currentTarget.checked })}
        />
      </Section>
    </Stack>
  )
}

export function SettingsModal() {
  const opened = useUi((s) => s.settings)
  const mobile = useMediaQuery('(max-width: 48em)')
  const T = useT().settings
  return (
    <Modal
      opened={opened}
      onClose={() => openUi({ settings: false })}
      title={T.title}
      size="xl"
      fullScreen={mobile}
      styles={{ body: { minHeight: 480 } }}
    >
      <Tabs defaultValue="voice" orientation={mobile ? 'horizontal' : 'vertical'} keepMounted={false}>
        <Tabs.List mb={mobile ? 'md' : undefined}>
          <Tabs.Tab value="account" leftSection={<IconUser size={16} />}>
            {T.tabs.account}
          </Tabs.Tab>
          <Tabs.Tab value="security" leftSection={<IconShieldLock size={16} />}>
            {T.tabs.security}
          </Tabs.Tab>
          <Tabs.Tab value="voice" leftSection={<IconMicrophone size={16} />}>
            {T.tabs.voice}
          </Tabs.Tab>
          <Tabs.Tab value="shortcuts" leftSection={<IconKeyboard size={16} />}>
            {T.tabs.shortcuts}
          </Tabs.Tab>
          <Tabs.Tab value="video" leftSection={<IconVideo size={16} />}>
            {T.tabs.video}
          </Tabs.Tab>
          <Tabs.Tab value="screen" leftSection={<IconDeviceDesktop size={16} />}>
            {T.tabs.screen}
          </Tabs.Tab>
        </Tabs.List>
        <Box px={mobile ? 0 : 'lg'} flex={1}>
          <Tabs.Panel value="account">
            <AccountTab />
          </Tabs.Panel>
          <Tabs.Panel value="security">
            <SecurityTab />
          </Tabs.Panel>
          <Tabs.Panel value="voice">
            <VoiceTab />
          </Tabs.Panel>
          <Tabs.Panel value="shortcuts">
            <ShortcutsTab />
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
