// Camera and screen capture in the browser. Encoding plans live in core.

import type { CameraOptions, ScreenOptions } from '@drgn/core/media/layers'
import { BackgroundCamera, type Background } from './background'
import { captureNatively } from './native-capture'

type Size = { width: number; height: number }

/**
 * Whether a shared audio track is free of this app's own sound. Tab audio is
 * only that tab; screen and window audio is everything the computer plays, so
 * it is safe only when the browser left our own output out (restrictOwnAudio).
 */
function excludesOwnAudio(audio: MediaStreamTrack, video: MediaStreamTrack): boolean {
  const surface = (video.getSettings() as { displaySurface?: string }).displaySurface
  if (surface === 'browser') return true
  return (audio.getSettings() as { restrictOwnAudio?: boolean }).restrictOwnAudio === true
}

export type ScreenCapture = {
  stream: MediaStream
  /** Of the picture, where the track itself cannot tell. */
  size?: Size
  /** System audio was offered but dropped, because it would include the call itself. */
  audioDropped: boolean
}

export async function captureScreen(options: ScreenOptions, native: boolean): Promise<ScreenCapture> {
  const height = options.resolution
  const limit = { width: Math.round((height * 16) / 9), height, fps: options.fps }
  const stream = await navigator.mediaDevices.getDisplayMedia({
    video: {
      // Upper bounds only: the browser scales on the GPU before encoding,
      // and smaller sources keep their native size.
      width: { max: limit.width },
      height: { max: limit.height },
      frameRate: { ideal: options.fps, max: options.fps },
    },
    audio: options.audio
      ? {
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: false,
          channelCount: 2,
          sampleRate: 48000,
          // Keeps the voices of this call out of a shared desktop's audio.
          restrictOwnAudio: true,
          suppressLocalAudioPlayback: false,
        }
      : false,
    systemAudio: options.audio ? 'include' : 'exclude',
    selfBrowserSurface: 'exclude',
    surfaceSwitching: 'include',
    monitorTypeSurfaces: 'include',
  })
  const [video] = stream.getVideoTracks()
  // Sharing audio that contains the room's own voices would send everyone
  // back to themselves, and two such shares would feed each other forever.
  let audioDropped = false
  for (const audio of stream.getAudioTracks()) {
    if (excludesOwnAudio(audio, video)) continue
    stream.removeTrack(audio)
    audio.stop()
    audioDropped = true
  }
  // The picker and the audio stay the browser's; only the picture is swapped.
  const better = native ? await captureNatively(limit) : null
  if (better) {
    stream.removeTrack(video)
    video.stop()
    stream.addTrack(better.track)
  }
  // "motion" keeps 60 fps and lowers resolution under pressure; "detail"
  // keeps text crisp and lowers the frame rate instead.
  stream.getVideoTracks()[0].contentHint = options.content
  for (const track of stream.getAudioTracks()) track.contentHint = 'music'
  return { stream, size: better?.size, audioDropped }
}

export type CameraCapture = {
  stream: MediaStream
  size?: Size
  /** Turns the camera off. */
  stop: () => void
}

export async function captureCamera(options: CameraOptions, background: Background): Promise<CameraCapture> {
  const height = options.resolution
  const video: MediaTrackConstraints = {
    width: { ideal: Math.round((height * 16) / 9) },
    height: { ideal: height },
    frameRate: { ideal: options.fps, max: options.fps },
  }
  let stream: MediaStream
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      video: { ...video, deviceId: options.deviceId ? { exact: options.deviceId } : undefined },
    })
  } catch (error) {
    if (!options.deviceId || (error as DOMException).name !== 'OverconstrainedError') throw error
    stream = await navigator.mediaDevices.getUserMedia({ video })
  }
  const [camera] = stream.getVideoTracks()
  camera.contentHint = 'motion'
  if (background === 'none') return { stream, stop: () => camera.stop() }
  try {
    const { width = 0, height = 0 } = camera.getSettings()
    const changed = await BackgroundCamera.open(camera, background)
    return {
      stream: new MediaStream([changed.track]),
      size: width && height ? { width, height } : undefined,
      stop: () => changed.close(),
    }
  } catch (error) {
    // Never the plain picture instead: whoever hides their room means it.
    camera.stop()
    throw error
  }
}
