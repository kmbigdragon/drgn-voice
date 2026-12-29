// Plays the sound of one track, up to twice as loud as it comes. An audio
// element stops at 100%, so anything louder goes through Web Audio first. The
// element still plays the result: muting and the output device stay with it.

export const MAX_VOLUME = 2

/** Peaks above this many decibels are held back, so that loud moments do not crackle. */
const LIMIT = -3
const RATIO = 20
/** A compressor makes everything louder by this factor to make up for what it takes, see "makeup gain" in the Web Audio API. */
const MAKEUP = 10 ** ((-LIMIT * (1 - 1 / RATIO) * 0.6) / 20)

let context: AudioContext | null = null

class Amplifier {
  readonly output: MediaStream
  private readonly source: MediaStreamAudioSourceNode
  private readonly gain: GainNode
  private readonly context: AudioContext
  private readonly onReady: () => void

  constructor(input: MediaStream, onReady: () => void) {
    this.context = context ??= new AudioContext({ latencyHint: 'interactive' })
    this.onReady = onReady
    this.source = this.context.createMediaStreamSource(input)
    this.gain = new GainNode(this.context)
    const limiter = new DynamicsCompressorNode(this.context, { threshold: LIMIT, ratio: RATIO, knee: 0, attack: 0.002, release: 0.1 })
    const destination = this.context.createMediaStreamDestination()
    this.source.connect(this.gain).connect(limiter).connect(destination)
    this.output = destination.stream
    this.context.addEventListener('statechange', onReady)
    void this.context.resume().catch(() => {})
  }

  /** Browsers may not start Web Audio before the first click. */
  get ready() {
    return this.context.state === 'running'
  }

  set volume(volume: number) {
    // Over a moment instead of at once, which would click.
    this.gain.gain.setTargetAtTime(volume / MAKEUP, this.context.currentTime, 0.02)
  }

  close() {
    this.context.removeEventListener('statechange', this.onReady)
    this.source.disconnect()
  }
}

export class TrackPlayer {
  private readonly element: HTMLAudioElement
  private readonly plain: MediaStream
  private amplifier: Amplifier | null = null
  private volume = 1

  constructor(element: HTMLAudioElement, track: MediaStreamTrack) {
    this.element = element
    this.plain = new MediaStream([track])
    this.route()
  }

  /** From 0 to MAX_VOLUME. */
  setVolume(volume: number) {
    this.volume = Math.min(MAX_VOLUME, Math.max(0, volume))
    this.element.volume = Math.min(1, this.volume)
    if (this.volume > 1) {
      this.amplifier ??= new Amplifier(this.plain, () => this.route())
      this.amplifier.volume = this.volume
    }
    this.route()
  }

  close() {
    this.amplifier?.close()
    this.element.srcObject = null
  }

  private route() {
    // Rather not loud enough than silent.
    const stream = this.volume > 1 && this.amplifier?.ready ? this.amplifier.output : this.plain
    if (this.element.srcObject === stream) return
    this.element.srcObject = stream
    void this.element.play().catch(() => {})
  }
}
