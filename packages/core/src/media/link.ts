// The two WebRTC connections to the server: one to publish, where this side
// offers, one to subscribe, where the server offers. Every source has a fixed
// m-line from the start, so turning a camera or screen share on or off is a
// replaceTrack() away and never waits for a renegotiation.

import type { MessageInitShape } from '@bufbuild/protobuf'
import { gateway } from '../api/gateway'
import { Source, type PublishedSourceSchema, type Seat } from '../proto/voice_pb'
import { CAMERA_RIDS, SCREEN_RIDS, initialEncodings, type LayerPlan } from './layers'
import { negotiatedCodec, videoCodecPreferences, type VideoCodec } from './codecs'
import { tunePublisherAnswer, tuneSubscriberAnswer } from './sdp'

export type RemoteMedia = Partial<Record<'microphone' | 'camera' | 'screen' | 'screenAudio', RTCRtpReceiver>>

export type LinkState = 'connecting' | 'connected' | 'failed'

/** The way media takes: straight to the server, or through a relay where a network does not allow that. */
export type Route = 'direct' | 'relay'

/** End-to-end encryption of a room's media, attached to every track. */
export interface FrameCrypto {
  encrypt(sender: RTCRtpSender, kind: 'audio' | 'video'): void
  decrypt(receiver: RTCRtpReceiver, kind: 'audio' | 'video'): void
}

export type LinkOptions = {
  /** Servers that help to connect where the media port cannot be reached. */
  iceServers?: RTCIceServer[]
  crypto?: FrameCrypto | null
}

type VideoSource = Source.CAMERA | Source.SCREEN

/**
 * What gives when the network or the computer cannot keep up. A camera gets
 * smaller. A screen keeps the size its presenter chose: it gets less sharp,
 * and loses frames where that is not enough.
 */
const PREFERENCE: Record<VideoSource, RTCDegradationPreference> = {
  [Source.CAMERA]: 'maintain-framerate',
  [Source.SCREEN]: 'maintain-resolution',
}

const MIC_BITRATE = 64_000
const SCREEN_AUDIO_BITRATE = 192_000
const START_BITRATE_KBPS = 4000
// The browser's congestion control climbs from its estimate by ~8% a second,
// which leaves a fresh 1440p60 share blurry for 15+ seconds. A renegotiation
// with a new start bitrate resets the estimate, so a share reaches full
// quality within a few seconds; a link that cannot carry it backs off at once.
// The reset waits until new layers send steadily: a keyframe burst right after
// it reads as congestion and undoes it.
const BOOST_MAX_KBPS = 20000
const BOOST_MIN_BPS = 2_500_000
const BOOST_DELAY_MS = 1500
/** How often to look whether the screen is still being encoded. */
const PROGRESS_INTERVAL_MS = 2000
/** Bits a second for each pixel of a picture that let an encoder send about ten frames of it. */
const BITS_FOR_SOME_FRAMES = 0.4

/**
 * Tells the server under which addresses this side of a connection can be
 * reached, so that it can call here. A server behind a router without an open
 * port has no other way to get through.
 */
class Addresses {
  /** Kept until the server knows the connection they belong to. */
  private held: string[] | null = []
  private readonly subscriber: boolean

  constructor(connection: RTCPeerConnection, subscriber: boolean) {
    this.subscriber = subscriber
    connection.onicecandidate = ({ candidate }) => {
      if (!candidate?.candidate) return
      if (this.held) this.held.push(candidate.candidate)
      else this.send([candidate.candidate])
    }
  }

  release() {
    if (this.held?.length) this.send(this.held)
    this.held = null
  }

  private send(candidates: string[]) {
    gateway.notify({ case: 'iceCandidates', value: { subscriber: this.subscriber, candidates } })
  }
}

export class MediaLink {
  onRemoteMedia: (media: Map<string, RemoteMedia>) => void = () => {}
  onState: (state: LinkState) => void = () => {}

  private pub: RTCPeerConnection
  private sub: RTCPeerConnection
  private pubAddresses: Addresses
  private subAddresses: Addresses
  private lines: Record<Source.MICROPHONE | Source.CAMERA | Source.SCREEN | Source.SCREEN_AUDIO, RTCRtpTransceiver>
  private plans = new Map<VideoSource, { layers: LayerPlan[]; codec: VideoCodec }>()
  private demand = new Map<VideoSource, Set<string>>()
  private queue: Promise<unknown> = Promise.resolve()
  private seats: Seat[] = []
  private closed = false
  private state: LinkState = 'connecting'
  /** Set by a new video track: allows one bandwidth estimate reset. */
  private boostPending = false
  private boostTimer: ReturnType<typeof setTimeout> | undefined
  private progressTimer: ReturnType<typeof setInterval>
  /** Frames of the screen so far, and how many times in a row none were encoded. */
  private progress = { captured: 0, encoded: 0, stuck: 0 }

  constructor({ iceServers = [], crypto }: LinkOptions = {}) {
    this.pub = new RTCPeerConnection({ bundlePolicy: 'max-bundle', iceServers })
    this.sub = new RTCPeerConnection({ bundlePolicy: 'max-bundle', iceServers })
    this.pubAddresses = new Addresses(this.pub, false)
    this.subAddresses = new Addresses(this.sub, true)
    const sendonly = 'sendonly' as const
    this.lines = {
      [Source.MICROPHONE]: this.pub.addTransceiver('audio', {
        direction: sendonly,
        sendEncodings: [{ maxBitrate: MIC_BITRATE, priority: 'high', networkPriority: 'high' }],
      }),
      [Source.CAMERA]: this.pub.addTransceiver('video', { direction: sendonly, sendEncodings: initialEncodings(CAMERA_RIDS) }),
      [Source.SCREEN]: this.pub.addTransceiver('video', { direction: sendonly, sendEncodings: initialEncodings(SCREEN_RIDS) }),
      [Source.SCREEN_AUDIO]: this.pub.addTransceiver('audio', {
        direction: sendonly,
        sendEncodings: [{ maxBitrate: SCREEN_AUDIO_BITRATE, priority: 'high' }],
      }),
    }
    const codecs = videoCodecPreferences()
    for (const line of [this.lines[Source.CAMERA], this.lines[Source.SCREEN]]) {
      if (codecs.length) line.setCodecPreferences(codecs)
    }
    if (crypto) {
      // Attached before anything is negotiated, so not one frame leaves or
      // arrives in the clear.
      for (const line of Object.values(this.lines)) {
        crypto.encrypt(line.sender, line.receiver.track.kind as 'audio' | 'video')
      }
      this.sub.ontrack = ({ receiver, track }) => crypto.decrypt(receiver, track.kind as 'audio' | 'video')
    }
    this.pub.onconnectionstatechange = () => this.updateState()
    this.sub.onconnectionstatechange = () => this.updateState()
    this.progressTimer = setInterval(() => void this.checkProgress().catch(() => {}), PROGRESS_INTERVAL_MS)
  }

  get connected() {
    return this.state === 'connected'
  }

  /** Negotiates the publisher connection; the subscriber one follows from the server. */
  start() {
    return this.serialize(() => this.negotiate(START_BITRATE_KBPS, false))
  }

  private async negotiate(startKbps: number, renegotiate: boolean) {
    const offer = await this.pub.createOffer()
    await this.pub.setLocalDescription(offer)
    const sources: MessageInitShape<typeof PublishedSourceSchema>[] = Object.entries(this.lines).map(
      ([source, line]) => ({ mid: line.mid ?? '', source: Number(source) as Source }),
    )
    const request = gateway.request({
      case: 'publisherOffer',
      value: { sdp: this.pub.localDescription!.sdp, sources, renegotiate },
    })
    this.pubAddresses.release()
    const reply = await request
    if (reply.case !== 'publisherAnswer' || this.closed) return
    const sdp = tunePublisherAnswer(
      reply.value.sdp,
      [
        { mid: this.lines[Source.MICROPHONE].mid!, stereo: false, maxBitrate: MIC_BITRATE, dtx: true },
        { mid: this.lines[Source.SCREEN_AUDIO].mid!, stereo: true, maxBitrate: SCREEN_AUDIO_BITRATE, dtx: false },
      ],
      startKbps,
    )
    await this.pub.setRemoteDescription({ type: 'answer', sdp })
  }

  /** Resets the bandwidth estimate once a new video source wants more than it. */
  private boost() {
    return this.serialize(async () => {
      if (!this.boostPending || this.closed || this.pub.signalingState !== 'stable' || !this.pub.remoteDescription) return
      let wanted = MIC_BITRATE
      for (const line of [this.lines[Source.CAMERA], this.lines[Source.SCREEN]]) {
        for (const encoding of line.sender.getParameters().encodings ?? []) {
          if (encoding.active && line.sender.track) wanted += encoding.maxBitrate ?? 0
        }
      }
      if (wanted < BOOST_MIN_BPS) return
      const estimate = (await this.selectedPair())?.availableOutgoingBitrate ?? 0
      if (estimate >= wanted * 0.8) return
      this.boostPending = false
      try {
        await this.negotiate(Math.min(Math.round(wanted / 1000), BOOST_MAX_KBPS), true)
      } catch {
        // Keep sending on the current description; only the boost is lost.
        if ((this.pub.signalingState as RTCSignalingState) === 'have-local-offer') {
          await this.pub.setLocalDescription({ type: 'rollback' })
        }
      }
      // The answer lists every layer as unpaused, which turns idle layers back
      // on: restore what viewers asked for once this task is done.
      for (const source of [Source.CAMERA, Source.SCREEN] as const) void this.applyEncodings(source).catch(() => {})
    })
  }

  async setMicrophone(track: MediaStreamTrack | null) {
    await this.lines[Source.MICROPHONE].sender.replaceTrack(track)
  }

  async setScreenAudio(track: MediaStreamTrack | null) {
    await this.lines[Source.SCREEN_AUDIO].sender.replaceTrack(track)
  }

  /** Starts sending a video source. Layers stay paused until somebody watches. */
  async setVideo(source: VideoSource, track: MediaStreamTrack | null, layers: LayerPlan[] = [], codec: VideoCodec = 'h264') {
    const sender = this.lines[source].sender
    if (!track) {
      this.plans.delete(source)
      await sender.replaceTrack(null)
      return
    }
    this.plans.set(source, { layers, codec })
    if (sender.track !== track) this.boostPending = true
    await sender.replaceTrack(track)
    await this.applyEncodings(source)
  }

  /** Switches codec without a renegotiation, e.g. when an AV1-less viewer joins. */
  async setCodec(source: VideoSource, codec: VideoCodec) {
    const plan = this.plans.get(source)
    if (!plan || plan.codec === codec) return
    plan.codec = codec
    await this.applyEncodings(source)
  }

  /** Server request: only encode the layers somebody is watching. */
  async setDemand(source: VideoSource, rids: string[]) {
    this.demand.set(source, new Set(rids))
    await this.applyEncodings(source)
  }

  sender(source: Source): RTCRtpSender {
    return this.lines[source as keyof typeof this.lines].sender
  }

  private async applyEncodings(source: VideoSource) {
    await this.serialize(async () => {
      const sender = this.lines[source].sender
      const plan = this.plans.get(source)
      const demand = this.demand.get(source) ?? new Set<string>()
      const params = sender.getParameters()
      if (!params.encodings?.length) return
      const codec = plan ? negotiatedCodec(params, plan.codec) : undefined
      for (const encoding of params.encodings) {
        const layer = plan?.layers.find((l) => l.rid === encoding.rid)
        // Without simulcast support there is a single encoding without rid.
        encoding.active = !!plan && (!encoding.rid ? demand.size > 0 : !!layer && demand.has(encoding.rid))
        if (layer) {
          encoding.scaleResolutionDownBy = layer.scaleResolutionDownBy
          encoding.maxBitrate = layer.maxBitrate
          encoding.maxFramerate = layer.maxFramerate
        }
        if (codec) encoding.codec = codec
      }
      params.degradationPreference = PREFERENCE[source]
      try {
        await sender.setParameters(params)
      } catch {
        // Browsers without per-encoding codec selection or degradation
        // preference: use the negotiated codec and the browser's default.
        for (const encoding of params.encodings) delete encoding.codec
        delete params.degradationPreference
        await sender.setParameters(params)
      }
    })
    if (this.boostPending) {
      clearTimeout(this.boostTimer)
      this.boostTimer = setTimeout(() => void this.boost().catch(() => {}), BOOST_DELAY_MS)
    }
  }

  /**
   * With too much to do, some graphics cards stop encoding for good and never
   * report it, which viewers see as a frozen picture. Starts the encoder of
   * the screen again then, with half the frames.
   */
  private async checkProgress() {
    const { sender } = this.lines[Source.SCREEN]
    const plan = this.plans.get(Source.SCREEN)
    if (!plan || !this.connected) return
    let captured = 0
    let encoded = 0
    let pixels = 0
    let bitrate = 0
    for (const s of (await sender.getStats()).values()) {
      if (s.type === 'media-source') {
        captured = s.frames ?? 0
        pixels = (s.width ?? 0) * (s.height ?? 0)
      }
      if (s.type !== 'outbound-rtp') continue
      encoded += s.framesEncoded ?? 0
      if (s.active) bitrate = Math.max(bitrate, s.targetBitrate ?? 0)
    }
    // There is no bitrate while the browser has paused it, for want of a network
    // or of viewers. With little of it, frames that are seconds apart are normal.
    const expected = bitrate > pixels * BITS_FOR_SOME_FRAMES
    const before = this.progress
    const stuck = expected && encoded === before.encoded && captured > before.captured + 10 ? before.stuck + 1 : 0
    this.progress = { captured, encoded, stuck }
    if (stuck < 2 || this.plans.get(Source.SCREEN) !== plan) return
    console.warn('the encoder of the screen stopped, starting it again')
    this.progress.stuck = 0
    for (const layer of plan.layers) layer.maxFramerate = Math.max(15, Math.round(layer.maxFramerate / 2))
    await this.applyEncodings(Source.SCREEN)
  }

  /** Applies a subscriber offer from the server and answers it. */
  handleOffer(sdp: string, revision: number, seats: Seat[]) {
    return this.serialize(async () => {
      await this.sub.setRemoteDescription({ type: 'offer', sdp })
      const answer = await this.sub.createAnswer()
      answer.sdp = tuneSubscriberAnswer(answer.sdp!, sdp)
      await this.sub.setLocalDescription(answer)
      const request = gateway.request({ case: 'subscriberAnswer', value: { sdp: answer.sdp, revision } })
      this.subAddresses.release()
      await request
      this.setSeats(seats)
    })
  }

  setSeats(seats: Seat[]) {
    this.seats = seats
    const byMid = new Map(this.sub.getTransceivers().map((t) => [t.mid, t.receiver]))
    const media = new Map<string, RemoteMedia>()
    for (const seat of this.seats) {
      media.set(seat.userId, {
        microphone: byMid.get(seat.microphoneMid),
        camera: byMid.get(seat.cameraMid),
        screen: byMid.get(seat.screenMid),
        screenAudio: byMid.get(seat.screenAudioMid),
      })
    }
    this.onRemoteMedia(media)
  }

  /** Round trip time of the media path in milliseconds, and which way it goes. */
  async rtt(): Promise<{ ms: number; route: Route } | null> {
    const pair = await this.selectedPair()
    if (pair?.currentRoundTripTime === undefined) return null
    return { ms: Math.round(pair.currentRoundTripTime * 1000), route: pair.route }
  }

  private async selectedPair(): Promise<(RTCIceCandidatePairStats & { route: Route }) | undefined> {
    const stats = await this.pub.getStats()
    for (const report of stats.values()) {
      if (report.type !== 'transport' || !report.selectedCandidatePairId) continue
      const pair = stats.get(report.selectedCandidatePairId) as RTCIceCandidatePairStats | undefined
      const local = pair && (stats.get(pair.localCandidateId) as { candidateType?: string } | undefined)
      return pair && { ...pair, route: local?.candidateType === 'relay' ? 'relay' : 'direct' }
    }
    return undefined
  }

  close() {
    this.closed = true
    clearTimeout(this.boostTimer)
    clearInterval(this.progressTimer)
    this.pub.close()
    this.sub.close()
  }

  private updateState() {
    const states = [this.pub.connectionState, this.sub.connectionState]
    const next: LinkState = states.includes('failed')
      ? 'failed'
      : states.every((s) => s === 'connected')
        ? 'connected'
        : 'connecting'
    if (next !== this.state && !this.closed) {
      this.state = next
      this.onState(next)
    }
  }

  private serialize<T>(task: () => Promise<T>): Promise<T> {
    const run = this.queue.then(task, task)
    this.queue = run.catch(() => {})
    return run
  }
}
