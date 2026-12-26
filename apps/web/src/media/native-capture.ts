// Whole-screen capture by the desktop app instead of the browser engine, for
// a steady 60 frames a second. Frames arrive one by one and are fed into an
// ordinary video track.

import { desktop } from '@drgn/core/desktop'

type Generator = MediaStreamTrack & { writable: WritableStream<VideoFrame> }
type Size = { width: number; height: number }

const { MediaStreamTrackGenerator } = globalThis as {
  MediaStreamTrackGenerator?: new (init: { kind: 'video' }) => Generator
}

type Feed = {
  track: Generator
  writer: WritableStreamDefaultWriter<VideoFrame>
  /** A frame got here. */
  started: () => void
}

/** How long the first frame may take before the browser's own capture is used after all. */
const START_TIMEOUT = 2000

/** The app runs one capture at a time; this is the track it feeds. */
let current: Feed | null = null
let listening = false

function listen() {
  const native = desktop()?.capture
  if (!native || listening) return
  listening = true
  native.onFrame((frame) => {
    current?.started()
    // Better to drop a frame than to queue them up and fall behind.
    if (!current || (current.writer.desiredSize ?? 0) <= 0) return frame.close()
    current.writer.write(frame).catch(() => frame.close())
  })
  native.onEnd(() => {
    const ended = current?.track
    ended?.stop()
    ended?.dispatchEvent(new Event('ended'))
  })
}

export const hasNativeCapture = () => !!desktop()?.capture && !!MediaStreamTrackGenerator

/** Captures the screen picked last. Null when this is not possible for it, or on this computer. */
export async function captureNatively(limit: Size & { fps: number }): Promise<{ track: MediaStreamTrack; size: Size } | null> {
  const native = desktop()?.capture
  if (!native || !MediaStreamTrackGenerator) return null
  listen()
  const track = new MediaStreamTrackGenerator({ kind: 'video' })
  const previous = current
  let started = () => {}
  const firstFrame = new Promise<boolean>((resolve) => {
    started = () => resolve(true)
    setTimeout(resolve, START_TIMEOUT, false)
  })
  const own: Feed = { track, writer: track.writable.getWriter(), started }
  current = own
  const size = await native.start(limit).catch(() => null)
  const stop = track.stop.bind(track)
  // Some graphics drivers accept everything and then deliver nothing.
  if (!size || !(await firstFrame)) {
    stop()
    if (size) native.stop()
    if (current === own) current = size ? null : previous
    return null
  }
  track.stop = () => {
    stop()
    // Another capture may have taken over already.
    if (current !== own) return
    current = null
    native.stop()
  }
  return { track, size }
}
