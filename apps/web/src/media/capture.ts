// Camera and screen capture in the browser. Encoding plans live in core.

import type { CameraOptions, ScreenOptions } from '@drgn/core/media/layers'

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
  /** System audio was offered but dropped, because it would include the call itself. */
  audioDropped: boolean
}

export async function captureScreen(options: ScreenOptions): Promise<ScreenCapture> {
  const height = options.resolution
  const stream = await navigator.mediaDevices.getDisplayMedia({
    video: {
      // Upper bounds only: the browser scales on the GPU before encoding,
      // and smaller sources keep their native size.
      width: { max: Math.round((height * 16) / 9) },
      height: { max: height },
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
  // "motion" keeps 60 fps and lowers resolution under pressure; "detail"
  // keeps text crisp and lowers the frame rate instead.
  video.contentHint = options.content
  for (const track of stream.getAudioTracks()) track.contentHint = 'music'
  return { stream, audioDropped }
}

export async function captureCamera(options: CameraOptions): Promise<MediaStream> {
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
  stream.getVideoTracks()[0].contentHint = 'motion'
  return stream
}
