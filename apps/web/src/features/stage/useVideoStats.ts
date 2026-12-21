import { useEffect, useState } from 'react'
import type { Messages } from '../../i18n/en'

export type VideoStats = {
  width: number
  height: number
  fps: number
  kbps: number
  codec: string
  hardware: boolean | null
  limitation?: string
  /** Frames the capture delivered: below the sent rate means static content or a slow source. */
  sourceFps?: number
}

/** Live numbers of a received (receiver) or sent (sender) video. */
export function useVideoStats(endpoint: RTCRtpReceiver | RTCRtpSender | undefined, enabled: boolean) {
  const [stats, setStats] = useState<VideoStats | null>(null)
  useEffect(() => {
    if (!endpoint || !enabled) return
    let previous: { bytes: number; at: number } | null = null
    let alive = true
    const poll = async () => {
      const report = await endpoint.getStats()
      let best: (RTCInboundRtpStreamStats & RTCOutboundRtpStreamStats) | null = null
      let bytes = 0
      let sourceFps: number | undefined
      for (const s of report.values()) {
        if (s.type === 'media-source' && s.kind === 'video') sourceFps = s.framesPerSecond
        if (s.type !== 'inbound-rtp' && s.type !== 'outbound-rtp') continue
        if (s.kind !== 'video') continue
        bytes += s.type === 'inbound-rtp' ? s.bytesReceived : s.bytesSent
        // With simulcast there is one outbound stream per layer: show the largest.
        if (!best || (s.frameHeight ?? 0) > (best.frameHeight ?? 0)) best = s
      }
      if (!alive || !best) return
      const now = performance.now()
      const kbps = previous ? ((bytes - previous.bytes) * 8) / (now - previous.at) : 0
      previous = { bytes, at: now }
      const codec = best.codecId ? (report.get(best.codecId) as { mimeType: string } | undefined)?.mimeType.split('/')[1] : ''
      setStats({
        width: best.frameWidth ?? 0,
        height: best.frameHeight ?? 0,
        fps: Math.round(best.framesPerSecond ?? 0),
        kbps: Math.max(0, Math.round(kbps)),
        codec: codec ?? '',
        hardware: best.powerEfficientDecoder ?? best.powerEfficientEncoder ?? null,
        limitation: best.qualityLimitationReason,
        sourceFps: sourceFps === undefined ? undefined : Math.round(sourceFps),
      })
    }
    void poll()
    const timer = setInterval(() => void poll(), 1000)
    return () => {
      alive = false
      clearInterval(timer)
    }
  }, [endpoint, enabled])
  return enabled ? stats : null
}

/** One line of numbers; takes the strings from useT() so it follows the language. */
export function formatStats(s: VideoStats, m: Messages): string {
  const parts = [`${s.width}×${s.height}`, `${s.fps} fps`]
  // Sent and captured rates apart tell whether frames are missing at the
  // source (static content) or dropped by the encoder (network, CPU).
  if (s.sourceFps !== undefined && Math.abs(s.sourceFps - s.fps) > 3) parts[1] += ` / ${m.stage.sourceFps(s.sourceFps)}`
  if (s.kbps) parts.push(s.kbps >= 1000 ? `${(s.kbps / 1000).toFixed(1)} Mbps` : `${s.kbps} kbps`)
  if (s.codec) parts.push(s.codec + (s.hardware === true ? ' · GPU' : s.hardware === false ? ' · CPU' : ''))
  if (s.limitation && m.stage.limitedBy[s.limitation]) parts.push(m.stage.limitedBy[s.limitation])
  return parts.join(' · ')
}
