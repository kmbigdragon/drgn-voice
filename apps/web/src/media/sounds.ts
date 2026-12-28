// Short sounds for things that happen in a room. They are synthesized, so
// there are no files to load and they play the moment something happens.

import { useSettings } from '../stores/settings'

export type Sound = 'join' | 'leave' | 'mute' | 'unmute' | 'deafen' | 'undeafen' | 'attention'

/** Notes of each sound: frequency in Hz, start and length in seconds. */
const SOUNDS: Record<Sound, [frequency: number, start: number, length: number][]> = {
  join: [
    [523.25, 0, 0.12],
    [783.99, 0.09, 0.2],
  ],
  leave: [
    [659.25, 0, 0.12],
    [440, 0.09, 0.2],
  ],
  mute: [[329.63, 0, 0.1]],
  unmute: [[493.88, 0, 0.1]],
  deafen: [
    [329.63, 0, 0.08],
    [246.94, 0.07, 0.12],
  ],
  undeafen: [
    [392, 0, 0.08],
    [587.33, 0.07, 0.12],
  ],
  attention: [
    [659.25, 0, 0.18],
    [880, 0.16, 0.18],
    [659.25, 0.5, 0.18],
    [880, 0.66, 0.3],
  ],
}

const PEAK = 0.12

let context: (AudioContext & { setSinkId?: (id: string) => Promise<void> }) | null = null
let sink = ''

export function play(sound: Sound) {
  const { sounds, outputDevice } = useSettings.getState()
  if (!sounds) return
  context ??= new AudioContext({ latencyHint: 'interactive' })
  if (sink !== outputDevice && context.setSinkId) {
    sink = outputDevice
    void context.setSinkId(outputDevice).catch(() => {})
  }
  void context.resume()
  const now = context.currentTime + 0.01
  for (const [frequency, start, length] of SOUNDS[sound]) {
    const at = now + start
    const tone = new OscillatorNode(context, { type: 'triangle', frequency })
    const level = new GainNode(context, { gain: 0 })
    // Ramps instead of steps: a sudden start or stop would click.
    level.gain.setValueAtTime(0, at)
    level.gain.linearRampToValueAtTime(PEAK, at + 0.01)
    level.gain.exponentialRampToValueAtTime(0.0001, at + length)
    tone.connect(level).connect(context.destination)
    tone.start(at)
    tone.stop(at + length + 0.02)
  }
}
