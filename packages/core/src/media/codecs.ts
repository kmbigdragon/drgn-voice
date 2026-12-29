// Video codec selection. Encoding is left to the browser's hardware encoder;
// this module only makes sure the best one gets picked.

export type CodecChoice = 'auto' | 'h264' | 'av1'
export type VideoCodec = 'h264' | 'av1'

// High profile first: same bitrate, visibly sharper text and edges.
const H264_PROFILES = ['6400', '4d00', '42e0', '4200']

function h264Profile(codec: RTCRtpCodec): number {
  const fmtp = codec.sdpFmtpLine ?? ''
  if (!/packetization-mode=1/.test(fmtp)) return -1
  const profile = /profile-level-id=([0-9a-f]{4})/i.exec(fmtp)?.[1]?.toLowerCase() ?? ''
  return H264_PROFILES.indexOf(profile)
}

const isAv1 = (codec: RTCRtpCodec) => codec.mimeType.toLowerCase() === 'video/av1'
const isH264 = (codec: RTCRtpCodec) => codec.mimeType.toLowerCase() === 'video/h264' && h264Profile(codec) >= 0
const isRtx = (codec: RTCRtpCodec) => codec.mimeType.toLowerCase() === 'video/rtx'

function canSend(codec: RTCRtpCodec): boolean {
  const send = RTCRtpSender.getCapabilities('video')?.codecs ?? []
  return send.some((c) => c.mimeType.toLowerCase() === codec.mimeType.toLowerCase() &&
    (!isH264(codec) || h264Profile(c) === h264Profile(codec)))
}

/** Codec list for setCodecPreferences: H.264 profiles, AV1, then RTX. */
export function videoCodecPreferences(): RTCRtpCodec[] {
  const all = RTCRtpReceiver.getCapabilities('video')?.codecs ?? []
  const h264 = all.filter((c) => isH264(c) && canSend(c)).sort((a, b) => h264Profile(a) - h264Profile(b))
  const av1 = all.filter((c) => isAv1(c) && canSend(c))
  return [...h264, ...av1, ...all.filter(isRtx)]
}

export function canDecodeAv1(): boolean {
  return (RTCRtpReceiver.getCapabilities('video')?.codecs ?? []).some(isAv1)
}

async function encodingInfo(codec: VideoCodec, width: number, height: number, fps: number, bitrate: number) {
  try {
    return await navigator.mediaCapabilities.encodingInfo({
      type: 'webrtc',
      video: {
        // Without a profile, H.264 means Baseline, which browsers never give to the GPU.
        contentType: codec === 'av1' ? 'video/AV1' : 'video/H264;packetization-mode=1;profile-level-id=640034',
        width, height, framerate: fps, bitrate,
      },
    })
  } catch {
    return null
  }
}

/** Whether the GPU encodes this codec at this size without breaking a sweat. */
export async function encodesInHardware(codec: VideoCodec, width: number, height: number, fps: number, bitrate = 12_000_000) {
  const info = await encodingInfo(codec, width, height, fps, bitrate)
  return !!info && info.supported && info.powerEfficient && info.smooth
}

/** What encodes a codec on this computer. Null when nothing does. */
export type Encoder = 'gpu' | 'cpu' | null

export async function encoderOf(codec: VideoCodec, width: number, height: number, fps: number): Promise<Encoder> {
  const info = await encodingInfo(codec, width, height, fps, 12_000_000)
  return info?.supported ? (info.powerEfficient ? 'gpu' : 'cpu') : null
}

/**
 * Picks the codec for a stream. AV1 is only chosen automatically when the GPU
 * encodes it and every viewer can decode it: a software AV1 encoder at 2K60
 * would eat the CPU and stutter, which is exactly what we want to avoid.
 */
export async function chooseCodec(
  choice: CodecChoice,
  everyoneDecodesAv1: boolean,
  size: { width: number; height: number; fps: number; bitrate: number },
): Promise<VideoCodec> {
  const prefs = videoCodecPreferences()
  const hasH264 = prefs.some(isH264)
  const hasAv1 = prefs.some(isAv1)
  if (!hasH264) return 'av1'
  if (!hasAv1 || !everyoneDecodesAv1) return 'h264'
  if (choice !== 'auto') return choice
  const { width, height, fps, bitrate } = size
  return (await encodesInHardware('av1', width, height, fps, bitrate)) ? 'av1' : 'h264'
}

/**
 * The negotiated codec object setParameters expects for a choice. Takes the
 * parameters being edited: calling getParameters() again would invalidate them.
 */
export function negotiatedCodec(params: RTCRtpSendParameters, codec: VideoCodec): RTCRtpCodec | undefined {
  const codecs = params.codecs ?? []
  return codec === 'av1' ? codecs.find(isAv1) : codecs.filter(isH264).sort((a, b) => h264Profile(a) - h264Profile(b))[0]
}
