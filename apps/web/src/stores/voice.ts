// Everything about being in a room: microphone, camera, screen share, the
// media connections, and getting back in after a network drop.

import { notifications } from '@mantine/notifications'
import { create } from 'zustand'
import { describeError, gateway, RequestError } from '@drgn/core/api/gateway'
import { desktop } from '@drgn/core/desktop'
import { captureCamera, captureScreen } from '../media/capture'
import { cameraLayers, screenLayers, trackSize, type ScreenOptions } from '@drgn/core/media/layers'
import { canDecodeAv1, chooseCodec, type VideoCodec } from '@drgn/core/media/codecs'
import { MediaLink, type RemoteMedia } from '@drgn/core/media/link'
import { Gate, Microphone } from '../media/microphone'
import { ErrorCode, Quality, Source, type Room, type View } from '@drgn/core/proto/voice_pb'
import { useSession } from '@drgn/core/session'
import { useSettings } from './settings'

export type VoicePhase = 'idle' | 'joining' | 'connecting' | 'connected' | 'reconnecting'

type VoiceStore = {
  phase: VoicePhase
  roomId: string | null
  muted: boolean
  deafened: boolean
  /** No microphone (missing or permission denied): listening only. */
  micUnavailable: boolean
  camera: MediaStream | null
  screen: MediaStream | null
  speaking: Record<string, boolean>
  pings: Record<string, number>
  remote: Record<string, RemoteMedia>
  /** Video tile shown large, as "userId:source". */
  focus: string | null
  /** Sender of the own screen share, for its live statistics. */
  screenSender: RTCRtpSender | null
}

export const useVoice = create<VoiceStore>()(() => ({
  phase: 'idle',
  roomId: null,
  muted: false,
  deafened: false,
  micUnavailable: false,
  camera: null,
  screen: null,
  speaking: {},
  pings: {},
  remote: {},
  focus: null,
  screenSender: null,
}))

const PTT_RELEASE_DELAY = 200
const PING_INTERVAL = 2000
const MEDIA_RETRY_DELAY = 1500

let mic: Microphone | null = null
let link: MediaLink | null = null
let password = ''
let pttPressed = false
let pttTimer = 0
let pingTimer = 0
let retryTimer = 0
let lastViews = ''
let codecs: Partial<Record<Source.CAMERA | Source.SCREEN, VideoCodec>> = {}

const set = useVoice.setState
const get = useVoice.getState

export const selfId = () => useSession.getState().account?.id ?? ''

export function currentRoom(): Room | undefined {
  const { roomId } = get()
  return useSession.getState().rooms.find((r) => r.id === roomId)
}

// Components must use these hooks rather than the plain getters above: the
// React Compiler memoizes plain calls, so they would never update.

export function useSelfId(): string {
  return useSession((s) => s.account?.id ?? '')
}

export function useCurrentRoom(): Room | undefined {
  const roomId = useVoice((s) => s.roomId)
  return useSession((s) => s.rooms.find((r) => r.id === roomId))
}

function mediaState() {
  const { muted, deafened, micUnavailable, camera, screen } = get()
  return { muted: muted || deafened || micUnavailable, deafened, camera: !!camera, screen: !!screen, decodesAv1: canDecodeAv1() }
}

function micSettings() {
  const s = useSettings.getState()
  return {
    deviceId: s.inputDevice,
    noiseSuppression: s.noiseSuppression,
    echoCancellation: s.echoCancellation,
    autoGainControl: s.autoGainControl,
  }
}

function applyGate() {
  if (!mic) return
  const { muted, deafened, roomId } = get()
  const { inputMode, voiceThreshold } = useSettings.getState()
  let gate = Gate.Closed
  if (roomId && !muted && !deafened) gate = inputMode === 'ptt' ? (pttPressed ? Gate.Open : Gate.Closed) : Gate.Voice
  mic.setGate(gate, voiceThreshold)
}

function publishMedia() {
  if (get().roomId) gateway.notify({ case: 'updateMedia', value: { media: mediaState() } })
}

async function openMicrophone(): Promise<Microphone | null> {
  try {
    const opened = await Microphone.open(micSettings())
    opened.onTransmitting = (speaking) => {
      set((s) => ({ speaking: { ...s.speaking, [selfId()]: speaking } }))
      gateway.notify({ case: 'setSpeaking', value: { speaking } })
    }
    opened.onDeviceLost = () => {
      // Unplugged: fall back to the default device.
      void opened.update({ ...micSettings(), deviceId: '' }).catch(() => {})
    }
    return opened
  } catch (error) {
    const denied = (error as DOMException).name === 'NotAllowedError'
    notifications.show({
      color: 'yellow',
      title: 'Không dùng được micro',
      message: denied
        ? 'Trình duyệt đã chặn quyền micro. Bạn vẫn nghe được, hãy cấp quyền rồi vào lại phòng để nói.'
        : 'Không tìm thấy micro. Bạn vẫn nghe được mọi người.',
    })
    return null
  }
}

// ---- joining and leaving ----

type MediaInit = ReturnType<typeof mediaState>
type EnterRequest =
  | { case: 'createRoom'; value: { name: string; password: string; media: MediaInit } }
  | { case: 'joinRoom'; value: { roomId: string; password: string; media: MediaInit } }

/** Creates a room and enters it. Call from a click handler. */
export function createRoom(name: string, roomPassword: string) {
  return enter((media) => ({ case: 'createRoom', value: { name, password: roomPassword, media } }), roomPassword)
}

/** Joins a room. Call from a click handler. */
export function joinRoom(roomId: string, roomPassword = '') {
  if (get().roomId === roomId) return Promise.resolve()
  return enter((media) => ({ case: 'joinRoom', value: { roomId, password: roomPassword, media } }), roomPassword)
}

async function enter(build: (media: MediaInit) => EnterRequest, roomPassword: string) {
  const switching = get().roomId !== null
  set({ phase: 'joining' })
  try {
    // The microphone must be opened inside the user's click, before any await
    // on the network, or audio may refuse to start.
    if (!mic) {
      mic = await openMicrophone()
      set({ micUnavailable: !mic })
    }
    const reply = await gateway.request(build(mediaState()))
    if (reply.case !== 'roomJoined' || !reply.value.room) throw new Error('Phản hồi không hợp lệ')
    if (switching) teardownMedia()
    password = roomPassword
    set({ roomId: reply.value.room.id, phase: 'connecting', speaking: {}, pings: {}, remote: {}, focus: null })
    applyGate()
    startMedia()
  } catch (error) {
    set({ phase: get().roomId ? 'connected' : 'idle' })
    if (!get().roomId) closeMicrophone()
    throw error
  }
}

export async function leaveRoom() {
  if (!get().roomId) return
  gateway.notify({ case: 'leaveRoom', value: {} })
  cleanup()
}

function cleanup() {
  teardownMedia()
  stopStream(get().camera)
  stopStream(get().screen)
  closeMicrophone()
  password = ''
  codecs = {}
  set({ phase: 'idle', roomId: null, camera: null, screen: null, speaking: {}, pings: {}, remote: {}, focus: null })
}

function closeMicrophone() {
  mic?.close()
  mic = null
}

function stopStream(stream: MediaStream | null) {
  for (const track of stream?.getTracks() ?? []) track.stop()
}

// ---- media connections ----

function startMedia() {
  teardownMedia()
  const current = new MediaLink()
  link = current
  set({ screenSender: current.sender(Source.SCREEN) })
  current.onRemoteMedia = (media) => set({ remote: Object.fromEntries(media) })
  current.onState = (state) => {
    if (link !== current) return
    if (state === 'connected') set({ phase: 'connected' })
    if (state === 'failed') {
      set({ phase: 'reconnecting' })
      clearTimeout(retryTimer)
      retryTimer = window.setTimeout(() => get().roomId && startMedia(), MEDIA_RETRY_DELAY)
    }
  }
  void (async () => {
    await current.setMicrophone(mic?.track ?? null)
    const { camera, screen } = get()
    if (camera) await publishVideo(Source.CAMERA, camera)
    if (screen) {
      await publishVideo(Source.SCREEN, screen)
      await current.setScreenAudio(screen.getAudioTracks()[0] ?? null)
    }
    await current.start()
  })().catch((error) => {
    if (link !== current) return
    console.error('media start failed', error)
    set({ phase: 'reconnecting' })
    clearTimeout(retryTimer)
    retryTimer = window.setTimeout(() => get().roomId && startMedia(), MEDIA_RETRY_DELAY)
  })

  clearInterval(pingTimer)
  pingTimer = window.setInterval(async () => {
    const rtt = await link?.rtt().catch(() => null)
    if (rtt != null) {
      gateway.notify({ case: 'ping', value: { rttMs: Math.max(1, rtt) } })
      set((s) => ({ pings: { ...s.pings, [selfId()]: Math.max(1, rtt) } }))
    }
  }, PING_INTERVAL)
}

function teardownMedia() {
  clearTimeout(retryTimer)
  clearInterval(pingTimer)
  link?.close()
  link = null
  lastViews = ''
}

function everyoneDecodesAv1(): boolean {
  const me = selfId()
  return (currentRoom()?.members ?? []).every((m) => m.userId === me || m.decodesAv1)
}

async function publishVideo(source: Source.CAMERA | Source.SCREEN, stream: MediaStream) {
  const target = link
  const [track] = stream.getVideoTracks()
  if (!target || !track) return
  const { screen, camera, codec: choice } = useSettings.getState()
  const fallback =
    source === Source.SCREEN
      ? { width: Math.round((screen.resolution * 16) / 9), height: screen.resolution, fps: screen.fps }
      : { width: Math.round((camera.resolution * 16) / 9), height: camera.resolution, fps: camera.fps }
  const size = trackSize(track, fallback)
  const plan = (c: VideoCodec) => (source === Source.SCREEN ? screenLayers(size, c) : cameraLayers(size, c))
  const codec = await chooseCodec(choice, everyoneDecodesAv1(), { ...size, bitrate: plan('h264').at(-1)!.maxBitrate })
  codecs[source] = codec
  await target.setVideo(source, track, plan(codec), codec)
}

/** Re-evaluates codecs when the room changes, e.g. a viewer without AV1 joined. */
async function refreshCodecs() {
  const { camera, screen } = get()
  for (const [source, stream] of [[Source.CAMERA, camera], [Source.SCREEN, screen]] as const) {
    const [track] = stream?.getVideoTracks() ?? []
    if (!track || !codecs[source]) continue
    const { width = 1920, height = 1080, frameRate = 30 } = track.getSettings()
    const wanted = await chooseCodec(useSettings.getState().codec, everyoneDecodesAv1(), {
      width, height, fps: frameRate, bitrate: 8_000_000,
    })
    if (wanted !== codecs[source]) await publishVideo(source, stream!)
  }
}

// ---- controls ----

export function toggleMute() {
  const { muted, deafened, micUnavailable } = get()
  if (micUnavailable) return
  // Unmuting while deafened also undeafens, like everyone expects.
  if (deafened) set({ deafened: false, muted: false })
  else set({ muted: !muted })
  applyGate()
  publishMedia()
}

export function toggleDeafen() {
  set((s) => ({ deafened: !s.deafened }))
  applyGate()
  publishMedia()
}

export function setPushToTalk(pressed: boolean) {
  clearTimeout(pttTimer)
  if (pressed) {
    pttPressed = true
    applyGate()
  } else {
    // A short tail so the last syllable is not cut off.
    pttTimer = window.setTimeout(() => {
      pttPressed = false
      applyGate()
    }, PTT_RELEASE_DELAY)
  }
}

export async function startCamera() {
  try {
    const stream = await captureCamera(useSettings.getState().camera)
    stopStream(get().camera)
    set({ camera: stream })
    stream.getVideoTracks()[0].onended = () => void stopCamera()
    await publishVideo(Source.CAMERA, stream)
    publishMedia()
  } catch (error) {
    if (get().camera) await stopCamera()
    notifications.show({ color: 'red', title: 'Không bật được camera', message: describeMediaError(error) })
  }
}

export async function stopCamera() {
  stopStream(get().camera)
  set({ camera: null })
  publishMedia()
  await link?.setVideo(Source.CAMERA, null)
}

/**
 * Starts sharing, or switches to another screen or window while sharing: the
 * new source replaces the old one in place, and cancelling keeps the old one.
 */
export async function startScreenShare(options: ScreenOptions) {
  let stream: MediaStream
  try {
    const capture = await captureScreen(options)
    stream = capture.stream
    if (capture.audioDropped) {
      notifications.show({
        color: 'yellow',
        title: 'Đã bỏ âm thanh chia sẻ',
        message:
          'Trình duyệt này không tách được tiếng của drgn voice khỏi âm thanh máy tính, nên chia sẻ kèm âm thanh sẽ làm mọi người nghe lại chính mình. Hãy chia sẻ một tab, hoặc dùng Chrome/Edge mới hay app máy tính.',
      })
    }
  } catch (error) {
    const name = (error as DOMException).name
    // Cancelling the picker: NotAllowedError in browsers, AbortError in the desktop app.
    const cancelled = name === 'NotAllowedError' || (name === 'AbortError' && !!desktop())
    if (!cancelled) {
      notifications.show({ color: 'red', title: 'Không chia sẻ được màn hình', message: describeMediaError(error) })
    }
    return
  }
  const previous = get().screen
  set({ screen: stream })
  // Ending from the browser's own "stop sharing" bar.
  stream.getVideoTracks()[0].onended = () => {
    if (get().screen === stream) void stopScreenShare()
  }
  try {
    await publishVideo(Source.SCREEN, stream)
    await link?.setScreenAudio(stream.getAudioTracks()[0] ?? null)
    publishMedia()
  } catch (error) {
    await stopScreenShare()
    notifications.show({ color: 'red', title: 'Không chia sẻ được màn hình', message: describeMediaError(error) })
  } finally {
    // The old source stops only once the new one is on the wire, so viewers see no gap.
    stopStream(previous)
  }
}

/** Picks another screen or window with the current share settings. */
export function changeScreenSource() {
  return startScreenShare(useSettings.getState().screen)
}

export async function stopScreenShare() {
  const { screen, focus } = get()
  stopStream(screen)
  set({ screen: null, focus: focus === `${selfId()}:${Source.SCREEN}` ? null : focus })
  publishMedia()
  await link?.setVideo(Source.SCREEN, null)
  await link?.setScreenAudio(null)
}

export function setFocus(focus: string | null) {
  set({ focus })
}

/** Tells the server which videos are on screen and how large. */
export function setViews(views: { userId: string; source: Source; quality: Quality }[]) {
  const key = JSON.stringify(views)
  if (key === lastViews || !get().roomId) return
  lastViews = key
  gateway.notify({ case: 'setViews', value: { views: views as unknown as View[] } })
}

function describeMediaError(error: unknown): string {
  switch ((error as DOMException).name) {
    case 'NotAllowedError':
      return 'Trình duyệt đã chặn quyền truy cập.'
    case 'NotFoundError':
    case 'OverconstrainedError':
      return 'Không tìm thấy thiết bị phù hợp.'
    case 'NotReadableError':
      return 'Thiết bị đang được ứng dụng khác sử dụng.'
    default:
      return describeError(error)
  }
}

// ---- server events ----

gateway.on('subscriberOffer', ({ sdp, revision, seats }) => {
  void link?.handleOffer(sdp, revision, seats).catch((error) => console.error('subscriber negotiation failed', error))
})

gateway.on('seatMap', ({ seats }) => link?.setSeats(seats))

gateway.on('layerDemand', ({ source, rids }) => {
  if (source === Source.CAMERA || source === Source.SCREEN) void link?.setDemand(source, rids).catch(() => {})
})

gateway.on('speaking', ({ userId, speaking }) => set((s) => ({ speaking: { ...s.speaking, [userId]: speaking } })))

gateway.on('pings', ({ rttMs }) => set((s) => ({ pings: { ...rttMs, [selfId()]: s.pings[selfId()] ?? 0 } })))

gateway.on('roomUpserted', ({ room }) => {
  if (room?.id === get().roomId) void refreshCodecs()
})

gateway.on('evicted', () => {
  cleanup()
  notifications.show({ title: 'Đã rời phòng', message: 'Bạn vừa vào phòng từ một tab hoặc thiết bị khác.' })
})

// The server forgets members whose socket drops; get back in on reconnect.
gateway.onStatus((status) => {
  const { roomId } = get()
  if (!roomId) return
  if (status === 'signed-out') return cleanup()
  if (status !== 'online') {
    teardownMedia()
    set({ phase: 'reconnecting' })
  }
})

gateway.on('snapshot', async () => {
  const { roomId } = get()
  if (!roomId) return
  try {
    const reply = await gateway.request({ case: 'joinRoom', value: { roomId, password, media: mediaState() } })
    if (reply.case === 'roomJoined' && get().roomId === roomId) startMedia()
  } catch (error) {
    cleanup()
    const gone = error instanceof RequestError && error.code === ErrorCode.ROOM_NOT_FOUND
    notifications.show({
      color: 'yellow',
      title: 'Mất kết nối phòng',
      message: gone ? 'Phòng đã đóng khi bạn mất kết nối.' : describeError(error),
    })
  }
})

// Live settings changes.
useSettings.subscribe((now, before) => {
  if (!mic) return
  if (
    now.inputDevice !== before.inputDevice ||
    now.noiseSuppression !== before.noiseSuppression ||
    now.echoCancellation !== before.echoCancellation ||
    now.autoGainControl !== before.autoGainControl
  ) {
    void mic.update(micSettings()).catch((error) =>
      notifications.show({ color: 'red', title: 'Không đổi được micro', message: describeMediaError(error) }),
    )
  }
  if (now.inputMode !== before.inputMode || now.voiceThreshold !== before.voiceThreshold) applyGate()
})

export const qualityForHeight = (source: Source, pixels: number, focused: boolean): Quality => {
  if (source === Source.SCREEN) return focused || pixels > 500 ? Quality.HIGH : Quality.LOW
  if (pixels > 560) return Quality.HIGH
  if (pixels > 260) return Quality.MEDIUM
  return Quality.LOW
}

/**
 * Meters the microphone for the settings page. Uses the live microphone when
 * in a room, otherwise opens a temporary one. Returns a stop function.
 */
export async function startMicTest(onLevel: (db: number) => void, onTransmitting: (on: boolean) => void) {
  if (mic) {
    const live = mic
    const previous = live.onLevel
    live.onLevel = onLevel
    live.setMetering(true)
    return () => {
      live.onLevel = previous
      live.setMetering(false)
    }
  }
  const test = await Microphone.open(micSettings())
  const { inputMode, voiceThreshold } = useSettings.getState()
  test.setGate(inputMode === 'ptt' ? Gate.Open : Gate.Voice, voiceThreshold)
  test.onLevel = onLevel
  test.onTransmitting = onTransmitting
  test.setMetering(true)
  const unsubscribe = useSettings.subscribe((s) => {
    test.setGate(s.inputMode === 'ptt' ? Gate.Open : Gate.Voice, s.voiceThreshold)
    void test.update(micSettings()).catch(() => {})
  })
  return () => {
    unsubscribe()
    test.close()
  }
}

export async function changeUsername(username: string) {
  await gateway.request({ case: 'updateProfile', value: { username } })
}
