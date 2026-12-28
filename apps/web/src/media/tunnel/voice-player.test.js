import assert from 'node:assert/strict'
import { test } from 'node:test'

// What the audio thread provides.
let VoicePlayer
globalThis.AudioWorkletProcessor = class {
  port = {}
}
globalThis.registerProcessor = (_, processor) => (VoicePlayer = processor)
await import('./voice-player.js')

const BLOCK = 128
const PACKET = 960
const RATE = 48_000

/**
 * Plays a voice that starts at 0 and says its own position: each sample is its
 * number. `arrival` tells when each packet of 20 ms arrives, in ms.
 */
function play(arrival, packets, { from = 0, player = new VoicePlayer(), timestamp = (n) => n * PACKET } = {}) {
  const heard = []
  let sent = 0
  const end = Math.max(...Array.from({ length: packets }, (_, n) => arrival(n))) + 3000
  for (let block = 0; (block * BLOCK * 1000) / RATE < end; block++) {
    const now = (block * BLOCK * 1000) / RATE
    for (; sent < packets && arrival(sent) <= now; sent++) {
      const samples = Float32Array.from({ length: PACKET }, (_, i) => from + sent * PACKET + i + 1)
      player.port.onmessage({ data: { samples, timestamp: timestamp(sent) } })
    }
    const output = new Float32Array(BLOCK)
    assert.equal(player.process([], [[output]]), true)
    heard.push(...output)
  }
  return { heard, player }
}

const loud = (heard) => heard.filter((s) => s > 0).length
/** How late a position of the voice is heard, in ms. */
const delayOf = (heard, position) => ((heard.findIndex((s) => s >= position) - position) * 1000) / RATE

test('a steady voice is played whole, a moment later', () => {
  const { heard } = play((n) => n * 20, 100)
  assert.ok(loud(heard) > 100 * PACKET - 2 * BLOCK, `${loud(heard)} samples`)
  assert.ok(delayOf(heard, 48_000) < 85, `${delayOf(heard, 48_000)} ms`)
})

test('a short word is not held back', () => {
  const { heard } = play(() => 0, 1)
  assert.ok(loud(heard) > PACKET - 2 * BLOCK)
  assert.ok(delayOf(heard, BLOCK) < 85)
})

test('after a hold-up everything is said, and the delay goes away again', () => {
  // Packets 50 to 89 arrive together, 800 ms late.
  const { heard } = play((n) => (n >= 50 && n < 90 ? 90 * 20 : n * 20), 1500)
  const missing = 1500 * PACKET - loud(heard)
  assert.ok(delayOf(heard, 90 * PACKET) > 500, 'it is late at first')
  assert.ok(delayOf(heard, 500 * PACKET) < 200, `${delayOf(heard, 500 * PACKET)} ms late 8 seconds after`)
  // Only the many tiny skips that make up the time.
  assert.ok(missing < 0.8 * RATE, `${missing} samples missing`)
  let longest = 0
  for (let i = 1; i < heard.length; i++) if (heard[i] && heard[i - 1]) longest = Math.max(longest, heard[i] - heard[i - 1])
  assert.ok(longest < 1500, `${longest} samples left out at once`)
})

test('what is far too late is left out', () => {
  // Five seconds at once: only about the last of them is still worth hearing.
  const { heard } = play((n) => (n < 250 ? 5000 : n * 20), 400)
  assert.ok(delayOf(heard, 399 * PACKET) < 1100, `${delayOf(heard, 399 * PACKET)} ms late at the end`)
  assert.ok(loud(heard) < 250 * PACKET)
})

test('hurrying cannot be heard in a steady tone', () => {
  const player = new VoicePlayer()
  const tone = (at) => Math.sin((2 * Math.PI * 220 * at) / RATE)
  // Half a second at once, then as it comes.
  const packet = (n) => player.port.onmessage({ data: { samples: Float32Array.from({ length: PACKET }, (_, i) => tone(n * PACKET + i)), timestamp: n * PACKET } })
  for (let n = 0; n < 25; n++) packet(n)
  const heard = []
  for (let block = 0; block < 1500; block++) {
    if (block % 7.5 < 1) packet(25 + Math.floor(block / 7.5))
    const output = new Float32Array(BLOCK)
    player.process([], [[output]])
    heard.push(...output)
  }
  assert.ok(player.buffered < 200 * 48, `${player.buffered / 48} ms left`)
  // A click is a jump that the tone itself never makes.
  const steepest = (2 * Math.PI * 220) / RATE
  let jump = 0
  for (let i = 2 * BLOCK; i < heard.length; i++) jump = Math.max(jump, Math.abs(heard[i] - heard[i - 1]))
  assert.ok(jump < 1.3 * steepest, `a jump of ${jump}, the tone has ${steepest}`)
})

test('the reserve grows where packets come in bursts, and only there', () => {
  // Three at a time, now and then six.
  const { player } = play((n) => (n % 60 > 53 ? Math.ceil(n / 6) * 120 : Math.ceil(n / 3) * 60), 600)
  assert.ok(player.reserve > 60 * 48)
  // Pauses between words are not hold-ups.
  const words = play((n) => n * 20 + Math.floor(n / 10) * 500, 300, { timestamp: (n) => n * PACKET + Math.floor(n / 10) * 24_000 })
  assert.equal(words.player.reserve, 60 * 48)
})
