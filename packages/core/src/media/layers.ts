// How camera and screen video is encoded: simulcast layers and bitrates.
// Pure planning, shared by every client.

import type { VideoCodec } from './codecs'

export type Resolution = 720 | 1080 | 1440
export type ScreenContent = 'motion' | 'detail'

export type ScreenOptions = {
  resolution: Resolution
  fps: 30 | 60 | 90 | 120
  content: ScreenContent
  audio: boolean
}

export type CameraOptions = {
  deviceId: string
  resolution: Resolution
  fps: 30 | 60
}

/** Bits per pixel per frame: enough for clean motion with H.264, or in `weak` for just about following it. */
const BPP = { camera: 0.07, screen: 0.1, weak: 0.04 }
const AV1_SAVING = 0.7
/** Frame rate of a screen for viewers whose connection is too weak for all of it. */
const WEAK_FPS = 30

function bitrateFor(kind: keyof typeof BPP, width: number, height: number, fps: number, codec: VideoCodec) {
  // Doubling the frame rate needs far less than double the bits.
  const fpsFactor = fps > 30 ? 30 * Math.pow(fps / 30, 0.6) : fps
  const bitrate = width * height * fpsFactor * BPP[kind] * (codec === 'av1' ? AV1_SAVING : 1)
  return Math.round(Math.min(bitrate, 25_000_000))
}

/** Simulcast layer names, worst to best; the server uses the same ones. */
export const CAMERA_RIDS = ['q', 'h', 'f'] as const
export const SCREEN_RIDS = ['q', 'f'] as const

export function initialEncodings(rids: readonly string[]): RTCRtpEncodingParameters[] {
  return rids.map((rid, i) => ({ rid, active: false, scaleResolutionDownBy: 2 ** (rids.length - 1 - i) }))
}

type Size = { width: number; height: number; fps: number }

export function trackSize(track: MediaStreamTrack, fallback: Size): Size {
  const s = track.getSettings()
  return {
    width: s.width ?? fallback.width,
    height: s.height ?? fallback.height,
    fps: Math.round(s.frameRate ?? fallback.fps),
  }
}

export type LayerPlan = { rid: string; scaleResolutionDownBy: number; maxBitrate: number; maxFramerate: number }

/**
 * Full quality, plus a fallback for viewers who lose too much of it. Both have
 * the size the presenter chose. The fallback saves on frames and detail.
 */
export function screenLayers({ width, height, fps }: Size, codec: VideoCodec): LayerPlan[] {
  const weakFps = Math.min(fps, WEAK_FPS)
  return [
    { rid: 'q', scaleResolutionDownBy: 1, maxBitrate: bitrateFor('weak', width, height, weakFps, codec), maxFramerate: weakFps },
    { rid: 'f', scaleResolutionDownBy: 1, maxBitrate: bitrateFor('screen', width, height, fps, codec), maxFramerate: fps },
  ]
}

export function cameraLayers({ width, height, fps }: Size, codec: VideoCodec): LayerPlan[] {
  return CAMERA_RIDS.map((rid, i) => {
    const scale = 2 ** (CAMERA_RIDS.length - 1 - i)
    const layerFps = rid === 'q' ? Math.min(fps, 30) : fps
    return {
      rid,
      scaleResolutionDownBy: scale,
      maxBitrate: Math.max(150_000, bitrateFor('camera', width / scale, height / scale, layerFps, codec)),
      maxFramerate: layerFps,
    }
  })
}
