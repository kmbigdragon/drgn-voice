// The voice tunnel: voices over the WebSocket, for networks that let no media
// connection through. WebRTC does its own coding and playing, so both are done
// here instead: microphone -> Opus -> WebSocket, and back into a track for each
// person. TCP makes this too unsteady for video.

import { gateway } from '@drgn/core/api/gateway'
import type { FrameDecryptor, FrameEncryptor } from '@drgn/core/media/e2ee'
import type { VoicePacket } from '@drgn/core/proto/voice_pb'
import type { RoomCrypto } from '../encryption'
import type { Microphone, VoiceSamples } from '../microphone'
import playerUrl from './voice-player.js?url&no-inline'

const RATE = 48_000
const PACKET_US = 20_000
const FORMAT = { codec: 'opus', sampleRate: RATE, numberOfChannels: 1 }
const ENCODER: AudioEncoderConfig = { ...FORMAT, bitrate: 48_000, opus: { frameDuration: PACKET_US } }
/** About a second of voice. What waits longer than that is better left out. */
const BACKLOG_BYTES = 8_000

let supported: Promise<boolean> | null = null

/** Whether this browser can code and decode voices by itself (WebCodecs). */
export function canTunnel(): Promise<boolean> {
  supported ??= (async () => {
    if (!('AudioEncoder' in globalThis && 'AudioDecoder' in globalThis)) return false
    const [encoder, decoder] = await Promise.all([AudioEncoder.isConfigSupported(ENCODER), AudioDecoder.isConfigSupported(FORMAT)])
    return !!encoder.supported && !!decoder.supported
  })().catch(() => false)
  return supported
}

/** Runs tasks one after the other, so packets stay in order. */
class Line {
  private last: Promise<unknown> = Promise.resolve()

  add(task: () => Promise<void> | void) {
    this.last = this.last.then(task).catch((error) => console.warn('voice tunnel', error))
  }
}

// Codecs work in the background and give one result for each packet, in order.
// They do not pass on gaps in time, so timestamps wait in a list of their own.

/** The way of the own voice out. */
class Uplink {
  private encoder: AudioEncoder | null = null
  private timestamps: number[] = []
  private count = 0
  private line = new Line()
  private microphone: Microphone
  private encryptor: FrameEncryptor | null

  constructor(microphone: Microphone, encryptor: FrameEncryptor | null) {
    this.microphone = microphone
    this.encryptor = encryptor
    microphone.record((voice) => this.add(voice))
  }

  close() {
    this.microphone.record(null)
    if (this.encoder?.state === 'configured') this.encoder.close()
  }

  private add({ samples, timestamp }: VoiceSamples) {
    if (this.encoder?.state !== 'configured') {
      this.timestamps = []
      this.encoder = new AudioEncoder({ output: (chunk) => this.send(chunk), error: (error) => console.warn('voice encoder', error) })
      this.encoder.configure(ENCODER)
    }
    const audio = new AudioData({
      format: 'f32-planar',
      sampleRate: RATE,
      numberOfChannels: 1,
      numberOfFrames: samples.length,
      timestamp: this.count++ * PACKET_US,
      data: samples,
    })
    this.timestamps.push(timestamp)
    this.encoder.encode(audio)
    audio.close()
  }

  private send(chunk: EncodedAudioChunk) {
    const timestamp = this.timestamps.shift()
    if (timestamp === undefined) return
    const opus = new Uint8Array(chunk.byteLength)
    chunk.copyTo(opus)
    this.line.add(async () => {
      const sealed = this.encryptor ? await this.encryptor.encrypt(opus) : opus
      if (sealed) gateway.notify({ case: 'voice', value: { timestamp, opus: sealed } }, BACKLOG_BYTES)
    })
  }
}

/** The way of one other person's voice in. */
class Speaker {
  readonly track: MediaStreamTrack
  private player: AudioWorkletNode
  private decoder: AudioDecoder | null = null
  private timestamps: number[] = []
  private count = 0
  private line = new Line()
  private closed = false
  private decryptor: FrameDecryptor | null

  constructor(context: AudioContext, decryptor: FrameDecryptor | null) {
    this.decryptor = decryptor
    this.player = new AudioWorkletNode(context, 'voice-player', { numberOfInputs: 0, outputChannelCount: [1] })
    const destination = context.createMediaStreamDestination()
    this.player.connect(destination)
    this.track = destination.stream.getAudioTracks()[0]
  }

  receive({ timestamp, opus }: VoicePacket) {
    this.line.add(async () => {
      const packet = this.decryptor ? await this.decryptor.decrypt(new Uint8Array(opus)) : opus
      if (packet && !this.closed) this.decode(packet, timestamp)
    })
  }

  close() {
    this.closed = true
    if (this.decoder?.state === 'configured') this.decoder.close()
    this.player.port.postMessage(null)
    this.player.disconnect()
    this.track.stop()
  }

  private decode(packet: Uint8Array, timestamp: number) {
    if (this.decoder?.state !== 'configured') {
      this.timestamps = []
      this.decoder = new AudioDecoder({ output: (audio) => this.play(audio), error: (error) => console.warn('voice decoder', error) })
      this.decoder.configure(FORMAT)
    }
    this.timestamps.push(timestamp)
    this.decoder.decode(new EncodedAudioChunk({ type: 'key', timestamp: this.count++ * PACKET_US, data: packet as BufferSource }))
  }

  private play(audio: AudioData) {
    const samples = new Float32Array(audio.numberOfFrames)
    audio.copyTo(samples, { planeIndex: 0, format: 'f32-planar' })
    audio.close()
    const timestamp = this.timestamps.shift()
    if (timestamp !== undefined) this.player.port.postMessage({ samples, timestamp }, [samples.buffer])
  }
}

export class VoiceTunnel {
  /** The voices of the others, by user id. */
  onVoices: (voices: Record<string, MediaStreamTrack>) => void = () => {}

  private context = new AudioContext({ sampleRate: RATE })
  private speakers = new Map<string, Speaker>()
  private uplink: Uplink | null = null
  private unsubscribe: () => void = () => {}
  private closed = false
  private crypto: RoomCrypto | null

  constructor(crypto: RoomCrypto | null) {
    this.crypto = crypto
  }

  /** Without a microphone this side only listens. */
  async open(microphone: Microphone | null) {
    // Not awaited: it may take until the next click.
    void this.context.resume()
    await this.context.audioWorklet.addModule(playerUrl)
    if (this.closed) return
    this.unsubscribe = gateway.on('voice', (packet) => this.receive(packet))
    gateway.notify({ case: 'setVoiceTunnel', value: { on: true } })
    if (microphone) this.uplink = new Uplink(microphone, this.crypto?.voiceEncryptor() ?? null)
  }

  /** Forgets everyone who is not in the room any more. */
  keep(userIds: Set<string>) {
    for (const [userId, speaker] of this.speakers) {
      if (userIds.has(userId)) continue
      speaker.close()
      this.speakers.delete(userId)
      this.announce()
    }
  }

  close() {
    if (this.closed) return
    this.closed = true
    this.unsubscribe()
    this.uplink?.close()
    gateway.notify({ case: 'setVoiceTunnel', value: { on: false } })
    for (const speaker of this.speakers.values()) speaker.close()
    void this.context.close()
  }

  private receive(packet: VoicePacket) {
    let speaker = this.speakers.get(packet.userId)
    if (!speaker) {
      speaker = new Speaker(this.context, this.crypto?.voiceDecryptor() ?? null)
      this.speakers.set(packet.userId, speaker)
      this.announce()
    }
    speaker.receive(packet)
  }

  private announce() {
    this.onVoices(Object.fromEntries([...this.speakers].map(([userId, { track }]) => [userId, track])))
  }
}
