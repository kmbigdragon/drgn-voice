// Plays one person's voice from the tunnel. TCP delivers in bursts: a lost
// packet holds up everything after it. So a little sound is kept in reserve,
// more of it on networks that need it, and after a hold-up the voice hurries a
// little until it is no longer late. Nothing said is left out, unless it is
// more than a second behind.

const ms = (n) => n * 48
const MIN_RESERVE = ms(60)
const MAX_RESERVE = ms(400)
const MORE = ms(40)
const LESS = ms(20)
/** Time without a hold-up after which a smaller reserve is tried. */
const CALM = ms(10_000)
/** Hurrying: a little is left out each time a window passes with sound to spare. */
const WINDOW = ms(120)
const SPARE = ms(30)
const SKIP = [ms(5), ms(15)]
const MUCH_SPARE = ms(200)
const LONG_SKIP = [ms(15), ms(30)]
const TOO_LATE = ms(1000)
const CAPACITY = 1 << 17

class VoicePlayer extends AudioWorkletProcessor {
  constructor() {
    super()
    this.ring = new Float32Array(CAPACITY)
    this.read = 0
    this.write = 0
    this.reserve = MIN_RESERVE
    this.playing = false
    this.waited = 0
    this.closed = false
    /** Where the voice continues if there is no pause. */
    this.next = null
    this.ranDry = false
    this.calm = 0
    this.window = 0
    this.lowest = Infinity
    this.port.onmessage = ({ data }) => {
      if (data) this.add(data.samples, data.timestamp)
      else this.closed = true
    }
  }

  get buffered() {
    return this.write - this.read
  }

  add(samples, timestamp) {
    // Running dry is normal at the end of a sentence. In the middle of one it
    // means that the reserve is too small for this network.
    if (this.ranDry && timestamp === this.next) {
      this.reserve = Math.min(MAX_RESERVE, this.reserve + MORE)
      this.calm = 0
    }
    this.ranDry = false
    this.next = (timestamp + samples.length) >>> 0
    for (let i = 0; i < samples.length; i++) this.ring[(this.write + i) % CAPACITY] = samples[i]
    this.write += samples.length
    if (this.buffered > this.reserve + TOO_LATE) this.read = this.write - this.reserve
  }

  process(_, outputs) {
    const output = outputs[0][0]
    const length = output.length
    if (!this.playing) {
      // The wait counts as well as the amount: a short word may be all there is.
      if (this.buffered > 0) this.waited += length
      if (this.waited < this.reserve && this.buffered < this.reserve) return !this.closed
      this.playing = true
      this.waited = this.window = 0
      this.lowest = Infinity
      this.copy(output, (i) => i / length)
      return !this.closed
    }

    this.lowest = Math.min(this.lowest, this.buffered)
    this.window += length
    this.calm += length
    if (this.window >= WINDOW) {
      const spare = this.lowest - this.reserve
      this.window = 0
      this.lowest = Infinity
      if (spare > SPARE) {
        this.skip(output, spare > MUCH_SPARE ? LONG_SKIP : SKIP)
        return !this.closed
      }
    }
    if (this.calm >= CALM) {
      this.reserve = Math.max(MIN_RESERVE, this.reserve - LESS)
      this.calm = 0
    }

    if (this.buffered >= 2 * length) {
      this.copy(output)
    } else {
      // The last of it: fade out instead of breaking off, which would click.
      this.copy(output, (i) => 1 - (i + 1) / length)
      this.read = this.write
      this.playing = false
      this.ranDry = true
    }
    return !this.closed
  }

  copy(output, gain) {
    const n = Math.min(output.length, this.buffered)
    for (let i = 0; i < n; i++) output[i] = this.ring[(this.read + i) % CAPACITY] * (gain ? gain(i) : 1)
    this.read += n
  }

  /** Fades over to a moment later, to where the sound goes on most alike. */
  skip(output, [least, most]) {
    const { ring, read } = this
    let by = most
    let smallest = Infinity
    for (let candidate = most; candidate >= least; candidate -= 4) {
      let difference = 0
      for (let i = 0; i < output.length && difference < smallest; i += 4) {
        difference += (ring[(read + i) % CAPACITY] - ring[(read + candidate + i) % CAPACITY]) ** 2
      }
      if (difference < smallest) {
        smallest = difference
        by = candidate
      }
    }
    for (let i = 0; i < output.length; i++) {
      const later = i / output.length
      output[i] = ring[(read + i) % CAPACITY] * (1 - later) + ring[(read + by + i) % CAPACITY] * later
    }
    this.read += by + output.length
  }
}

registerProcessor('voice-player', VoicePlayer)
