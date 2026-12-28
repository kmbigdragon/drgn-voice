// The call: joining and leaving, microphone, camera, and what others send.
// The connections themselves are the shared MediaLink of packages/core.

import { Alert, AppState } from 'react-native'
import InCallManager from 'react-native-incall-manager'
import { mediaDevices, MediaStream, type MediaStreamTrack } from 'react-native-webrtc'
import { create } from 'zustand'
import { gateway } from '@drgn/core/api/gateway'
import { cameraLayers } from '@drgn/core/media/layers'
import { MediaLink, type RemoteMedia } from '@drgn/core/media/link'
import { EvictReason, Quality, Source, type IceServer, type Room } from '@drgn/core/proto/voice_pb'
import { useSession } from '@drgn/core/session'
import { startCallService, stopCallService } from '../modules/call-service'
import { describe, T } from './strings'

type Phase = 'idle' | 'joining' | 'connecting' | 'connected' | 'reconnecting'

type VoiceStore = {
  phase: Phase
  roomId: string | null
  muted: boolean
  deafened: boolean
  loudspeaker: boolean
  noMicrophone: boolean
  camera: MediaStream | null
  frontCamera: boolean
  speaking: Record<string, boolean>
  pings: Record<string, number>
  remote: Record<string, RemoteMedia>
  /** Whose screen share is on screen. */
  watching: string | null
}

const resting = {
  phase: 'idle' as Phase,
  roomId: null,
  noMicrophone: false,
  camera: null,
  frontCamera: true,
  speaking: {},
  pings: {},
  remote: {},
  watching: null,
}

export const useVoice = create<VoiceStore>()(() => ({ ...resting, muted: false, deafened: false, loudspeaker: true }))

const set = useVoice.setState
const get = useVoice.getState

const PING_INTERVAL = 2000
const LEVEL_INTERVAL = 200
/** Share of full scale at which the microphone counts as speaking. */
const SPEAKING_LEVEL = 0.02
const SPEAKING_HOLD = 400
const RETRY_DELAY = 1500
const ACTIVE_INTERVAL = 30_000
const CAMERA = { width: 1280, height: 720, fps: 30 }

let microphone: MediaStream | null = null
let link: MediaLink | null = null
let password = ''
let iceServers: RTCIceServer[] = []
let retryTimer: ReturnType<typeof setTimeout> | undefined
let timers: ReturnType<typeof setInterval>[] = []
let wasSilenced = false
let lastViews = ''

export const selfId = () => useSession.getState().account?.id ?? ''
const findRoom = (id: string | null) => useSession.getState().rooms.find((r) => r.id === id)

export const useSelfId = () => useSession((s) => s.account?.id ?? '')

export function useCurrentRoom(): Room | undefined {
  const roomId = useVoice((s) => s.roomId)
  return useSession((s) => s.rooms.find((r) => r.id === roomId))
}

// The library's classes are the browser's in all that matters here.
const forCore = (track: MediaStreamTrack | undefined) => (track ?? null) as unknown as globalThis.MediaStreamTrack | null

export const trackOf = (receiver: RTCRtpReceiver | undefined) => receiver?.track as unknown as MediaStreamTrack | undefined

/** Off means the earpiece. On leaves it to the phone to prefer a headset. */
const setLoudspeaker = (on: boolean) => InCallManager.setForceSpeakerphoneOn((on ? null : false) as boolean)

// ---- joining and leaving ----

const mediaState = () => {
  const { muted, deafened, noMicrophone, camera } = get()
  // Few phones decode AV1 in hardware, and doing without that drains them.
  return { muted: muted || deafened || noMicrophone, deafened, camera: !!camera, screen: false, decodesAv1: false, reportsActivity: true }
}

type Request = Parameters<typeof gateway.request>[0]

async function enter(request: () => Request, roomPassword: string) {
  if (get().phase === 'joining') return
  leaveRoom()
  set({ phase: 'joining' })
  try {
    microphone = await mediaDevices.getUserMedia({ audio: true }).catch(() => null)
    set({ noMicrophone: !microphone })
    const reply = await gateway.request(request())
    if (reply.case !== 'roomJoined' || !reply.value.room) throw new Error(T.failed)
    const { room } = reply.value
    password = roomPassword
    setIceServers(reply.value.iceServers)
    wasSilenced = false
    set({ roomId: room.id, phase: 'connecting' })
    InCallManager.start({ media: 'video' })
    setLoudspeaker(get().loudspeaker)
    // Android refuses this service without the microphone permission.
    if (microphone) void startCallService(room.name, T.inCall)
    else Alert.alert(T.noMicrophone)
    applyMute()
    startMedia()
  } catch (error) {
    cleanup()
    throw error
  }
}

export const createRoom = (name: string, roomPassword: string) =>
  enter(() => ({ case: 'createRoom', value: { name, password: roomPassword, media: mediaState() } }), roomPassword)

export const joinRoom = (roomId: string, roomPassword = '') =>
  enter(() => ({ case: 'joinRoom', value: { roomId, password: roomPassword, media: mediaState() } }), roomPassword)

export function leaveRoom() {
  if (!get().roomId) return
  gateway.notify({ case: 'leaveRoom', value: {} })
  cleanup()
}

const stopTracks = (stream: MediaStream | null) => stream?.getTracks().forEach((track) => track.stop())

function cleanup() {
  stopMedia()
  stopTracks(microphone)
  stopTracks(get().camera)
  microphone = null
  password = ''
  InCallManager.stop()
  void stopCallService()
  set(resting)
}

function setIceServers(servers: IceServer[]) {
  iceServers = servers.map(({ urls, username, credential }) => ({ urls, username, credential }))
}

// ---- connections ----

function startMedia() {
  stopMedia()
  lastViews = ''
  const current = new MediaLink({ iceServers })
  link = current
  const retry = () => {
    if (link !== current) return
    set({ phase: 'reconnecting' })
    clearTimeout(retryTimer)
    retryTimer = setTimeout(() => get().roomId && startMedia(), RETRY_DELAY)
  }
  current.onRemoteMedia = (media) => {
    set({ remote: Object.fromEntries(media) })
    applyDeafen()
  }
  current.onState = (state) => {
    if (link !== current) return
    if (state === 'connected') set({ phase: 'connected' })
    if (state === 'failed') retry()
  }
  void (async () => {
    await current.setMicrophone(forCore(microphone?.getAudioTracks()[0]))
    await publishCamera()
    await current.start()
    sendViews()
  })().catch(retry)
  timers = [
    setInterval(() => void ping(), PING_INTERVAL),
    setInterval(() => void checkLevel(), LEVEL_INTERVAL),
    // Watching a stream takes no touches.
    setInterval(() => get().watching && AppState.currentState === 'active' && reportActivity(), ACTIVE_INTERVAL),
  ]
}

function stopMedia() {
  clearTimeout(retryTimer)
  for (const timer of timers) clearInterval(timer)
  timers = []
  link?.close()
  link = null
}

async function ping() {
  const measured = await link?.rtt().catch(() => null)
  if (!measured) return
  const rttMs = Math.max(1, measured.ms)
  gateway.notify({ case: 'ping', value: { rttMs } })
  set((s) => ({ pings: { ...s.pings, [selfId()]: rttMs } }))
}

let reported = 0

/**
 * Tells the server now and then that someone is there: rooms take out people
 * who have been away for long.
 */
export function reportActivity() {
  const now = Date.now()
  if (!get().roomId || now - reported < ACTIVE_INTERVAL) return
  reported = now
  gateway.notify({ case: 'active', value: {} })
}

AppState.addEventListener('change', (state) => state === 'active' && reportActivity())

let loudUntil = 0

/** Tells the others when this side speaks, from the level of the microphone. */
async function checkLevel() {
  const stats = await link?.sender(Source.MICROPHONE).getStats().catch(() => null)
  let level = 0
  stats?.forEach((report: { type: string; audioLevel?: number }) => {
    if (report.type === 'media-source') level = report.audioLevel ?? 0
  })
  const now = Date.now()
  if (level > SPEAKING_LEVEL && isOpen()) loudUntil = now + SPEAKING_HOLD
  const speaking = now < loudUntil
  if (!get().roomId || speaking === !!get().speaking[selfId()]) return
  set((s) => ({ speaking: { ...s.speaking, [selfId()]: speaking } }))
  gateway.notify({ case: 'setSpeaking', value: { speaking } })
}

// ---- controls ----

const isSilenced = () => findRoom(get().roomId)?.members.find((m) => m.userId === selfId())?.serverMuted ?? false
const isOpen = () => !get().muted && !get().deafened && !isSilenced()

function applyMute() {
  for (const track of microphone?.getAudioTracks() ?? []) track.enabled = isOpen()
}

function applyDeafen() {
  const { remote, deafened } = get()
  for (const { microphone: voice, screenAudio } of Object.values(remote)) {
    for (const receiver of [voice, screenAudio]) if (receiver) receiver.track.enabled = !deafened
  }
}

function publishState() {
  applyMute()
  applyDeafen()
  if (get().roomId) gateway.notify({ case: 'updateMedia', value: { media: mediaState() } })
}

export function toggleMute() {
  const { muted, deafened } = get()
  // Unmuting while deafened brings back both, as in the web app.
  set(muted || deafened ? { muted: false, deafened: false } : { muted: true })
  publishState()
}

export function toggleDeafen() {
  set((s) => ({ deafened: !s.deafened }))
  publishState()
}

export function toggleLoudspeaker() {
  const loudspeaker = !get().loudspeaker
  set({ loudspeaker })
  setLoudspeaker(loudspeaker)
}

export async function toggleCamera() {
  const { camera } = get()
  if (camera) {
    set({ camera: null })
    publishState()
    await publishCamera()
    stopTracks(camera)
    return
  }
  try {
    const { width, height, fps } = CAMERA
    const opened = await mediaDevices.getUserMedia({ video: { facingMode: 'user', width, height, frameRate: fps } })
    if (!get().roomId) return stopTracks(opened)
    set({ camera: opened, frontCamera: true })
    publishState()
    await publishCamera()
  } catch {
    Alert.alert(T.noCamera)
  }
}

export function flipCamera() {
  get().camera?.getVideoTracks()[0]?._switchCamera()
  set((s) => ({ frontCamera: !s.frontCamera }))
}

async function publishCamera() {
  const track = get().camera?.getVideoTracks()[0]
  await link?.setVideo(Source.CAMERA, forCore(track), cameraLayers(CAMERA, 'h264'))
}

// ---- watching ----

/** Shows someone's screen share, or none. */
export function watch(userId: string | null) {
  set({ watching: userId })
  sendViews()
}

/** Tells the server which videos to send, and how large. */
function sendViews() {
  const { roomId, watching } = get()
  const members = findRoom(roomId)?.members ?? []
  const quality = members.filter((m) => m.camera).length > 2 || watching ? Quality.LOW : Quality.MEDIUM
  const views = members
    .filter((m) => m.camera && m.userId !== selfId())
    .map((m) => ({ userId: m.userId, source: Source.CAMERA, quality }))
  if (watching) views.push({ userId: watching, source: Source.SCREEN, quality: Quality.HIGH })
  const wanted = JSON.stringify(views)
  if (!roomId || !link || wanted === lastViews) return
  lastViews = wanted
  gateway.notify({ case: 'setViews', value: { views, watching: watching ? [watching] : [] } })
}

// ---- server events ----

gateway.on('subscriberOffer', ({ sdp, revision, seats }) => {
  void link?.handleOffer(sdp, revision, seats).catch((error) => console.warn('subscriber negotiation failed', error))
})
gateway.on('seatMap', ({ seats }) => link?.setSeats(seats))
gateway.on('layerDemand', ({ source, rids }) => {
  if (source === Source.CAMERA || source === Source.SCREEN) void link?.setDemand(source, rids).catch(() => {})
})
gateway.on('speaking', ({ userId, speaking }) => set((s) => ({ speaking: { ...s.speaking, [userId]: speaking } })))
gateway.on('pings', ({ rttMs }) => set((s) => ({ pings: { ...rttMs, [selfId()]: s.pings[selfId()] ?? 0 } })))

gateway.on('roomUpserted', ({ room }) => {
  const { roomId, watching } = get()
  if (!room || room.id !== roomId) return
  const silenced = isSilenced()
  if (silenced !== wasSilenced) {
    wasSilenced = silenced
    applyMute()
    if (silenced) Alert.alert(T.mutedByOwner)
  }
  if (watching && !room.members.some((m) => m.userId === watching && m.screen)) set({ watching: null })
  sendViews()
})

gateway.on('evicted', ({ code }) => {
  cleanup()
  Alert.alert(code === EvictReason.REMOVED ? T.removed : code === EvictReason.INACTIVE ? T.wasAway : T.otherDevice)
})

gateway.on('inactivityWarning', ({ secondsLeft }) => {
  reported = 0
  Alert.alert(T.stillThere, T.leavingSoon(secondsLeft), [{ text: T.stillHere, onPress: reportActivity }])
})

// The server forgets members whose socket drops; get back in on reconnect.
gateway.onStatus((status) => {
  if (!get().roomId) return
  if (status === 'signed-out') return cleanup()
  if (status !== 'online') {
    stopMedia()
    set({ phase: 'reconnecting' })
  }
})

gateway.on('snapshot', async () => {
  const { roomId } = get()
  if (!roomId) return
  try {
    const reply = await gateway.request({ case: 'joinRoom', value: { roomId, password, media: mediaState() } })
    if (reply.case !== 'roomJoined' || get().roomId !== roomId) return
    setIceServers(reply.value.iceServers)
    startMedia()
  } catch (error) {
    cleanup()
    Alert.alert(describe(error))
  }
})
