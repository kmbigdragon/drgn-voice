// Everything about being in a room: microphone, camera, screen share, the
// media connections, and getting back in after a network drop.

import { notifications } from '@mantine/notifications'
import { useMemo } from 'react'
import { create } from 'zustand'
import { gateway, RequestError } from '@drgn/core/api/gateway'
import { desktop, type Invite } from '@drgn/core/desktop'
import { captureCamera, captureScreen } from '../media/capture'
import { hasNativeCapture } from '../media/native-capture'
import { cameraLayers, screenLayers, trackSize, type ScreenOptions } from '@drgn/core/media/layers'
import { canDecodeAv1, chooseCodec, encodesInHardware, type VideoCodec } from '@drgn/core/media/codecs'
import { createRoomKey, formatRoomKey, isRoomKey, keyCheck, parseRoomKey } from '@drgn/core/media/e2ee'
import { MediaLink, type RemoteMedia, type Route } from '@drgn/core/media/link'
import { canEncrypt, EncryptionError, RoomCrypto } from '../media/encryption'
import { Gate, Microphone } from '../media/microphone'
import { play } from '../media/sounds'
import { canTunnel, VoiceTunnel } from '../media/tunnel'
import {
  ErrorCode,
  EvictReason,
  ModerateAction,
  Quality,
  Source,
  type IceServer,
  type Room,
  type View,
} from '@drgn/core/proto/voice_pb'
import { useSession } from '@drgn/core/session'
import { t } from '../i18n'
import { describeError } from '../i18n/errors'
import { useSettings } from './settings'

export type VoicePhase = 'idle' | 'joining' | 'connecting' | 'connected' | 'reconnecting'

type VoiceStore = {
  phase: VoicePhase
  roomId: string | null
  /** Key of an end-to-end encrypted room, as it appears in invite links. */
  roomKey: string | null
  muted: boolean
  deafened: boolean
  /** No microphone (missing or permission denied): listening only. */
  micUnavailable: boolean
  camera: MediaStream | null
  screen: MediaStream | null
  speaking: Record<string, boolean>
  pings: Record<string, number>
  /** How the own media travels, null while that is not known. */
  route: Route | null
  remote: Record<string, RemoteMedia>
  /**
   * Voices from the voice tunnel, which stands in while there is no media
   * connection. Null otherwise. There is no video while it is in use.
   */
  tunneled: Record<string, MediaStreamTrack> | null
  /** Whose screen share to receive, where the user chose; others follow the setting. */
  watching: Record<string, boolean>
  /** Video tile shown large, as "userId:source". */
  focus: string | null
  /** Sender of the own screen share, for its live statistics. */
  screenSender: RTCRtpSender | null
  /** The room this user was taken out of for being away, to offer the way back. */
  away: Invite | null
}

export const useVoice = create<VoiceStore>()(() => ({
  phase: 'idle',
  roomId: null,
  roomKey: null,
  muted: false,
  deafened: false,
  micUnavailable: false,
  camera: null,
  screen: null,
  speaking: {},
  pings: {},
  route: null,
  remote: {},
  tunneled: null,
  watching: {},
  focus: null,
  screenSender: null,
  away: null,
}))

const PTT_RELEASE_DELAY = 200
const PING_INTERVAL = 2000
const MEDIA_RETRY_DELAY = 1500
/** Browsers can go on trying without ever reporting that a connection failed. */
const MEDIA_TIMEOUT = 15_000
// A connection takes a second or two to come up, and may recover by itself when
// it stops. After this long, voices take the tunnel until it does.
const TUNNEL_DELAY = 4000
const TUNNEL_DELAY_AFTER_LOSS = 1000
/** In the tunnel there is no hurry: each attempt costs a little on both sides. */
const MEDIA_RETRY_DELAY_IN_TUNNEL = 10_000

let mic: Microphone | null = null
let link: MediaLink | null = null
let tunnel: VoiceTunnel | null = null
let tunnelTimer = 0
/** The last attempt to connect failed, so the next one does not have to wait for the tunnel. */
let needsTunnel = false
let toldAboutTunnel = false
let password = ''
let pttPressed = false
let pttTimer = 0
let pingTimer = 0
let retryTimer = 0
let lastViews = ''
let views: { userId: string; source: Source; quality: Quality }[] = []
let iceServers: RTCIceServer[] = []
let roomCrypto: RoomCrypto | null = null
let codecs: Partial<Record<Source.CAMERA | Source.SCREEN, VideoCodec>> = {}
/** Picture sizes, for tracks that do not know their own. */
let sizes: Partial<Record<Source.CAMERA | Source.SCREEN, { width: number; height: number }>> = {}
let turnCameraOff: () => void = () => {}

const set = useVoice.setState
const get = useVoice.getState

export const selfId = () => useSession.getState().account?.id ?? ''

export function currentRoom(): Room | undefined {
  const { roomId } = get()
  return useSession.getState().rooms.find((r) => r.id === roomId)
}

const memberOf = (room: Room | undefined, userId: string) => room?.members.find((m) => m.userId === userId)

// Components must use these hooks rather than the plain getters above: the
// React Compiler memoizes plain calls, so they would never update.

export function useSelfId(): string {
  return useSession((s) => s.account?.id ?? '')
}

export function useCurrentRoom(): Room | undefined {
  const roomId = useVoice((s) => s.roomId)
  return useSession((s) => s.rooms.find((r) => r.id === roomId))
}

/** Everything needed to invite someone to the current room. */
export function useRoomInvite(): Invite | null {
  const code = useCurrentRoom()?.code
  const key = useVoice((s) => s.roomKey)
  return useMemo(() => (code ? { code, key } : null), [code, key])
}

/** Whether the room owner silenced this user. */
export function useServerMuted(): boolean {
  const self = useSelfId()
  return memberOf(useCurrentRoom(), self)?.serverMuted ?? false
}

function mediaState() {
  const { muted, deafened, micUnavailable, camera, screen } = get()
  return {
    muted: muted || deafened || micUnavailable,
    deafened,
    camera: !!camera,
    screen: !!screen,
    decodesAv1: canDecodeAv1(),
    // See features/useActivity.tsx.
    reportsActivity: true,
  }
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
  const silenced = memberOf(currentRoom(), selfId())?.serverMuted
  let gate = Gate.Closed
  if (roomId && !muted && !deafened && !silenced) gate = inputMode === 'ptt' ? (pttPressed ? Gate.Open : Gate.Closed) : Gate.Voice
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
      title: t().voice.micUnavailable,
      message: denied ? t().voice.micDenied : t().voice.micMissing,
    })
    return null
  }
}

// ---- joining and leaving ----

type MediaInit = ReturnType<typeof mediaState>
type EnterRequest =
  | {
      case: 'createRoom'
      value: Omit<NewRoom, 'encrypted'> & { keyCheck: Uint8Array; media: MediaInit }
    }
  | { case: 'joinRoom'; value: { roomId: string; password: string; media: MediaInit } }

export type NewRoom = {
  name: string
  password: string
  /** 0: only the server's limit. */
  maxMembers: number
  encrypted: boolean
  /** Not in the list, only found by its code. */
  hidden: boolean
  /** Do not take people out for being away. */
  keepInactive: boolean
}

/** Keys of encrypted rooms seen since the page was opened, to rejoin them without the link. */
const knownKeys = new Map<string, string>()

/** The key to join an encrypted room with: the given one, or one used before. */
export async function findRoomKey(room: Room, offered: string | null): Promise<string | null> {
  for (const text of [offered, knownKeys.get(room.id)]) {
    const key = text ? parseRoomKey(text) : null
    if (text && key && (await isRoomKey(key, room.keyCheck))) return text
  }
  return null
}

/** Creates a room and enters it. Call from a click handler. */
export async function createRoom({ encrypted, ...options }: NewRoom) {
  if (encrypted && !canEncrypt()) throw new EncryptionError('unsupported')
  const key = encrypted ? createRoomKey() : null
  await enter(
    async (media) => ({
      case: 'createRoom',
      value: { ...options, keyCheck: key ? await keyCheck(key) : new Uint8Array(), media },
    }),
    options.password,
    key && formatRoomKey(key),
  )
}

/** Joins a room, encrypted ones with the key from their link. Call from a click handler. */
export async function joinRoom(roomId: string, roomPassword = '', offeredKey: string | null = null) {
  if (get().roomId === roomId) return
  const room = useSession.getState().rooms.find((r) => r.id === roomId)
  const encrypted = !!room?.keyCheck.length
  if (encrypted && !canEncrypt()) throw new EncryptionError('unsupported')
  const find = async () => {
    const key = room && encrypted ? await findRoomKey(room, offeredKey) : null
    if (encrypted && !key) throw new EncryptionError('key')
    return key
  }
  await enter(
    async (media) => ({ case: 'joinRoom', value: { roomId, password: roomPassword, media } }),
    roomPassword,
    await find(),
  )
}

/** Uses what the server says about a room that was just entered. */
function applyRoomSetup(room: Room, servers: IceServer[]) {
  iceServers = servers.map(({ urls, username, credential }) => ({ urls, username, credential }))
  present = new Set(room.members.map((m) => m.userId))
  wasSilenced = memberOf(room, selfId())?.serverMuted ?? false
  wasOwner = room.ownerId === selfId()
}

async function enter(build: (media: MediaInit) => Promise<EnterRequest>, roomPassword: string, roomKey: string | null) {
  const switching = get().roomId !== null
  set({ phase: 'joining' })
  try {
    // The microphone must be opened inside the user's click, before any await
    // on the network, or audio may refuse to start.
    if (!mic) {
      mic = await openMicrophone()
      set({ micUnavailable: !mic })
    }
    const reply = await gateway.request(await build(mediaState()))
    if (reply.case !== 'roomJoined' || !reply.value.room) throw new Error(t().errors.badReply)
    const { room } = reply.value
    if (switching) teardownMedia()
    password = roomPassword
    applyRoomSetup(room, reply.value.iceServers)
    roomCrypto?.close()
    roomCrypto = null
    if (roomKey) {
      knownKeys.set(room.id, roomKey)
      roomCrypto = new RoomCrypto(parseRoomKey(roomKey)!)
    }
    set({
      roomId: room.id,
      roomKey,
      phase: 'connecting',
      speaking: {},
      pings: {},
      remote: {},
      watching: {},
      focus: null,
      away: null,
    })
    applyGate()
    startMedia()
    play('join')
  } catch (error) {
    set({ phase: get().roomId ? 'connected' : 'idle' })
    if (!get().roomId) closeMicrophone()
    throw error
  }
}

export async function leaveRoom() {
  if (!get().roomId) return
  gateway.notify({ case: 'leaveRoom', value: {} })
  play('leave')
  cleanup()
}

function cleanup() {
  teardownMedia()
  turnCameraOff()
  stopStream(get().screen)
  closeMicrophone()
  roomCrypto?.close()
  roomCrypto = null
  password = ''
  codecs = {}
  sizes = {}
  views = []
  present = new Set()
  set({
    phase: 'idle',
    roomId: null,
    roomKey: null,
    camera: null,
    screen: null,
    speaking: {},
    pings: {},
    remote: {},
    watching: {},
    focus: null,
  })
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
  closeLink()
  const current = new MediaLink({ iceServers, crypto: roomCrypto })
  link = current
  set({ screenSender: current.sender(Source.SCREEN) })
  current.onRemoteMedia = (media) => set({ remote: Object.fromEntries(media) })
  const retry = () => {
    if (link !== current) return
    if (!tunnel) set({ phase: 'reconnecting' })
    void openTunnel()
    clearTimeout(retryTimer)
    retryTimer = window.setTimeout(() => get().roomId && startMedia(), tunnel ? MEDIA_RETRY_DELAY_IN_TUNNEL : MEDIA_RETRY_DELAY)
  }
  current.onState = (state) => {
    if (link !== current) return
    if (state === 'connected') {
      clearTimeout(retryTimer)
      needsTunnel = false
      closeTunnel()
      set({ phase: 'connected' })
    } else if (state === 'failed') {
      retry()
    } else {
      openTunnelIn(TUNNEL_DELAY_AFTER_LOSS)
      clearTimeout(retryTimer)
      retryTimer = window.setTimeout(retry, MEDIA_TIMEOUT)
    }
  }
  openTunnelIn(needsTunnel ? 0 : TUNNEL_DELAY)
  retryTimer = window.setTimeout(retry, MEDIA_TIMEOUT)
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
    if (link === current) console.error('media start failed', error)
    retry()
  })

  clearInterval(pingTimer)
  pingTimer = window.setInterval(async () => {
    const measured = await (tunnel ? gatewayRtt() : link?.rtt())?.catch(() => null)
    if (!measured) return
    const rttMs = Math.max(1, measured.ms)
    gateway.notify({ case: 'ping', value: { rttMs } })
    set((s) => ({ pings: { ...s.pings, [selfId()]: rttMs }, route: measured.route }))
  }, PING_INTERVAL)
}

function closeLink() {
  clearTimeout(retryTimer)
  clearInterval(pingTimer)
  link?.close()
  link = null
  lastViews = ''
  set({ route: null })
}

function teardownMedia() {
  closeLink()
  closeTunnel()
}

async function gatewayRtt() {
  const start = performance.now()
  await gateway.request({ case: 'ping', value: { rttMs: get().pings[selfId()] } })
  return { ms: Math.round(performance.now() - start), route: null }
}

// ---- voice tunnel ----

function openTunnelIn(delay: number) {
  clearTimeout(tunnelTimer)
  if (!tunnel) tunnelTimer = window.setTimeout(() => void openTunnel(), delay)
}

async function openTunnel() {
  clearTimeout(tunnelTimer)
  const attempt = link
  if (tunnel || !(await canTunnel())) return
  // Meanwhile the connection may have come up, or the room may be gone.
  if (tunnel || !attempt || link !== attempt || attempt.connected) return
  const opened = new VoiceTunnel(roomCrypto)
  tunnel = opened
  needsTunnel = true
  opened.onVoices = (tunneled) => tunnel === opened && set({ tunneled })
  set({ tunneled: {}, phase: 'connected' })
  if (!toldAboutTunnel) {
    toldAboutTunnel = true
    notifications.show({ color: 'yellow', title: t().voice.tunnelTitle, message: t().voice.tunnelText })
  }
  try {
    await opened.open(mic)
  } catch (error) {
    console.error('voice tunnel failed', error)
    if (tunnel !== opened) return
    closeTunnel()
    set({ phase: 'reconnecting' })
  }
}

function closeTunnel() {
  clearTimeout(tunnelTimer)
  tunnel?.close()
  tunnel = null
  if (get().tunneled) set({ tunneled: null })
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
  const size = trackSize(track, { ...fallback, ...sizes[source] })
  const plan = (c: VideoCodec) => (source === Source.SCREEN ? screenLayers(size, c) : cameraLayers(size, c))
  // AV1 frames cannot be encrypted: their packets are cut along the frame's inner structure.
  const codec = roomCrypto
    ? 'h264'
    : await chooseCodec(choice, everyoneDecodesAv1(), { ...size, bitrate: plan('h264').at(-1)!.maxBitrate })
  codecs[source] = codec
  await target.setVideo(source, track, plan(codec), codec)
}

/** Re-evaluates codecs when the room changes, e.g. a viewer without AV1 joined. */
async function refreshCodecs() {
  if (roomCrypto) return
  const { camera, screen } = get()
  for (const [source, stream] of [[Source.CAMERA, camera], [Source.SCREEN, screen]] as const) {
    const [track] = stream?.getVideoTracks() ?? []
    if (!track || !codecs[source]) continue
    const size = trackSize(track, { width: 1920, height: 1080, fps: 30, ...sizes[source] })
    const wanted = await chooseCodec(useSettings.getState().codec, everyoneDecodesAv1(), { ...size, bitrate: 8_000_000 })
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
  play(muted || deafened ? 'unmute' : 'mute')
  applyGate()
  publishMedia()
}

export function toggleDeafen() {
  set((s) => ({ deafened: !s.deafened }))
  play(get().deafened ? 'deafen' : 'undeafen')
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
    const { camera, background } = useSettings.getState()
    const { stream, size, stop } = await captureCamera(camera, background)
    turnCameraOff()
    if (!get().roomId) return stop()
    turnCameraOff = stop
    sizes[Source.CAMERA] = size
    set({ camera: stream })
    stream.getVideoTracks()[0].onended = () => void stopCamera()
    await publishVideo(Source.CAMERA, stream)
    publishMedia()
  } catch (error) {
    if (get().camera) await stopCamera()
    notifications.show({ color: 'red', title: t().voice.cameraFailed, message: describeMediaError(error) })
  }
}

export async function stopCamera() {
  turnCameraOff()
  set({ camera: null })
  publishMedia()
  await link?.setVideo(Source.CAMERA, null)
}

/**
 * Pictures of the desktop app's own capture never leave the graphics card,
 * which only helps when the encoder is there too.
 */
async function capturesNatively({ resolution, fps }: ScreenOptions) {
  const { nativeCapture, codec } = useSettings.getState()
  if (!nativeCapture || !hasNativeCapture()) return false
  return encodesInHardware(codec === 'av1' ? 'av1' : 'h264', Math.round((resolution * 16) / 9), resolution, fps)
}

/**
 * Starts sharing, or switches to another screen or window while sharing: the
 * new source replaces the old one in place, and cancelling keeps the old one.
 */
export async function startScreenShare(options: ScreenOptions) {
  let stream: MediaStream
  try {
    const capture = await captureScreen(options, await capturesNatively(options))
    stream = capture.stream
    sizes[Source.SCREEN] = capture.size
    if (capture.audioDropped) {
      notifications.show({
        color: 'yellow',
        title: t().voice.audioDroppedTitle,
        message: t().voice.audioDropped,
      })
    }
  } catch (error) {
    const name = (error as DOMException).name
    // Cancelling the picker: NotAllowedError in browsers, AbortError in the desktop app.
    const cancelled = name === 'NotAllowedError' || (name === 'AbortError' && !!desktop())
    if (!cancelled) {
      notifications.show({ color: 'red', title: t().voice.screenFailed, message: describeMediaError(error) })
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
    notifications.show({ color: 'red', title: t().voice.screenFailed, message: describeMediaError(error) })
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

/** Starts or stops receiving someone's screen share, picture and sound. */
export function watch(userId: string, on: boolean) {
  const key = `${userId}:${Source.SCREEN}`
  set((s) => ({
    watching: { ...s.watching, [userId]: on },
    focus: on ? key : s.focus === key ? null : s.focus,
  }))
  sendViews()
}

const watches = (userId: string) => get().watching[userId] ?? useSettings.getState().autoWatch

export function useWatching(userId: string): boolean {
  const auto = useSettings((s) => s.autoWatch)
  return useVoice((s) => s.watching[userId]) ?? auto
}

/** Tells the server which videos are on screen and how large. */
export function setViews(next: typeof views) {
  views = next
  sendViews()
}

/** Whether someone's screen share can be seen right now. */
export const isWatching = () => views.some((v) => v.source === Source.SCREEN && watches(v.userId))

function sendViews() {
  const room = currentRoom()
  if (!room) return
  const watching = room.members.filter((m) => m.screen && m.userId !== selfId() && watches(m.userId)).map((m) => m.userId)
  const wanted = views.filter((v) => v.source !== Source.SCREEN || watching.includes(v.userId))
  const key = JSON.stringify([wanted, watching])
  if (key === lastViews) return
  lastViews = key
  gateway.notify({ case: 'setViews', value: { views: wanted as unknown as View[], watching } })
}

/** Room owner only: mutes a member for everyone, removes them, or hands the room over. */
export async function moderate(userId: string, action: ModerateAction) {
  try {
    await gateway.request({ case: 'moderate', value: { userId, action } })
  } catch (error) {
    notifications.show({ color: 'red', title: t().rooms.actionFailed, message: describeError(error) })
  }
}

/** Room owner only: changes how the room works. */
export async function updateRoom(change: { hidden?: boolean; keepInactive?: boolean }) {
  try {
    await gateway.request({ case: 'updateRoom', value: change })
  } catch (error) {
    notifications.show({ color: 'red', title: t().rooms.actionFailed, message: describeError(error) })
  }
}

function describeMediaError(error: unknown): string {
  switch ((error as DOMException).name) {
    case 'NotAllowedError':
      return t().voice.media.denied
    case 'NotFoundError':
    case 'OverconstrainedError':
      return t().voice.media.notFound
    case 'NotReadableError':
      return t().voice.media.busy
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

// What was last known of the current room, to tell what changed.
let present = new Set<string>()
let wasSilenced = false
let wasOwner = false

gateway.on('roomUpserted', ({ room }) => {
  if (!room || room.id !== get().roomId) return
  void refreshCodecs()

  const now = new Set(room.members.map((m) => m.userId))
  // Not while this side is reconnecting: everyone else stayed where they were.
  if (now.has(selfId())) {
    if (!get().deafened) {
      if ([...now].some((id) => !present.has(id))) play('join')
      else if ([...present].some((id) => !now.has(id))) play('leave')
    }
    present = now
    tunnel?.keep(now)

    const silenced = memberOf(room, selfId())?.serverMuted ?? false
    if (silenced !== wasSilenced) {
      wasSilenced = silenced
      applyGate()
      play(silenced ? 'mute' : 'unmute')
      notifications.show({
        color: silenced ? 'yellow' : 'teal',
        message: silenced ? t().voice.mutedByOwner : t().voice.unmutedByOwner,
      })
    }
    const owner = room.ownerId === selfId()
    if (owner && !wasOwner) notifications.show({ color: 'teal', message: t().voice.nowOwner })
    wasOwner = owner
  }

  // A choice to watch, or not to, is about one share and ends with it.
  const sharing = new Set(room.members.filter((m) => m.screen).map((m) => m.userId))
  const { watching } = get()
  if (Object.keys(watching).some((id) => !sharing.has(id))) {
    set({ watching: Object.fromEntries(Object.entries(watching).filter(([id]) => sharing.has(id))) })
  }
  sendViews()
})

gateway.on('evicted', ({ code }) => {
  const room = currentRoom()
  const { roomKey } = get()
  play('leave')
  cleanup()
  if (code === EvictReason.INACTIVE) {
    // Shown in the lobby rather than for a few seconds: nobody is there to see it.
    set({ away: room ? { code: room.code, key: roomKey } : null })
  } else if (code === EvictReason.REMOVED) {
    notifications.show({ color: 'yellow', title: t().voice.removedTitle, message: t().voice.removedText })
  } else {
    notifications.show({ title: t().voice.leftTitle, message: t().voice.leftText })
  }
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
    if (reply.case === 'roomJoined' && reply.value.room && get().roomId === roomId) {
      applyRoomSetup(reply.value.room, reply.value.iceServers)
      startMedia()
      applyGate()
      sendViews()
    }
  } catch (error) {
    cleanup()
    const code = error instanceof RequestError ? error.code : null
    notifications.show({
      color: 'yellow',
      title: t().voice.lostTitle,
      message: code === ErrorCode.ROOM_NOT_FOUND ? t().voice.lostText : describeError(error),
    })
  }
})

// Live settings changes.
useSettings.subscribe((now, before) => {
  if (now.autoWatch !== before.autoWatch) sendViews()
  if (!mic) return
  if (
    now.inputDevice !== before.inputDevice ||
    now.noiseSuppression !== before.noiseSuppression ||
    now.echoCancellation !== before.echoCancellation ||
    now.autoGainControl !== before.autoGainControl
  ) {
    void mic.update(micSettings()).catch((error) =>
      notifications.show({ color: 'red', title: t().voice.micChangeFailed, message: describeMediaError(error) }),
    )
  }
  if (now.inputMode !== before.inputMode || now.voiceThreshold !== before.voiceThreshold) applyGate()
})

/** What to ask for, by the height of the tile. */
export const qualityForHeight = (source: Source, pixels: number): Quality => {
  // Always whole, so that the presenter encodes it only once however many
  // people watch. The server lowers it for those who cannot receive all of it.
  if (source === Source.SCREEN) return Quality.HIGH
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

/** Sets the profile picture to uploaded image bytes or an https link; neither removes it. */
export async function setAvatar(avatar: { image?: Uint8Array; url?: string }) {
  await gateway.request({ case: 'setAvatar', value: avatar })
}
