// How camera and screen video is encoded: simulcast layers and bitrates.
// Pure planning, shared by every client.

import type { VideoCodec } from './codecs'

export type ScreenResolution = 1080 | 1440
export type FrameRate = 30 | 60
export type ScreenContent = 'motion' | 'detail'

export type ScreenOptions = {
  resolution: ScreenResolution
  fps: FrameRate
  content: ScreenContent
  audio: boolean
}

export type CameraOptions = {
  deviceId: string
  resolution: 720 | 1080 | 1440
  fps: FrameRate
}

/** Bits per pixel per frame: enough for clean motion with H.264. */
const BPP = { camera: 0.07, screen: 0.1 }
const AV1_SAVING = 0.7

function bitrateFor(kind: 'camera' | 'screen', width: number, height: number, fps: number, codec: VideoCodec) {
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
 * Full quality plus a 720p fallback for small tiles and weak connections. The
 * fallback keeps the full frame rate: a share that drops to 30 fps whenever
 * someone looks at it in a grid reads as stutter. It saves bits on detail.
 */
export function screenLayers({ width, height, fps }: Size, codec: VideoCodec): LayerPlan[] {
  const lowScale = Math.max(1, height / 720)
  return [
    {
      rid: 'q',
      scaleResolutionDownBy: lowScale,
      maxBitrate: bitrateFor('camera', width / lowScale, height / lowScale, fps, codec),
      maxFramerate: fps,
    },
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
