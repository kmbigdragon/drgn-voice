// Small edits to session descriptions for settings WebRTC has no API for.

type Section = { lines: string[]; mid: string; kind: string }

function sections(sdp: string): { head: string[]; media: Section[] } {
  const head: string[] = []
  const media: Section[] = []
  for (const line of sdp.split(/\r?\n/)) {
    if (!line) continue
    if (line.startsWith('m=')) media.push({ lines: [line], mid: '', kind: line.slice(2).split(' ')[0] })
    else if (media.length) {
      const section = media[media.length - 1]
      section.lines.push(line)
      if (line.startsWith('a=mid:')) section.mid = line.slice(6)
    } else head.push(line)
  }
  return { head, media }
}

function join(head: string[], media: Section[]): string {
  return [...head, ...media.flatMap((m) => m.lines)].join('\r\n') + '\r\n'
}

/** Adds parameters to the fmtp lines of the codecs that match. */
function addFmtp(section: Section, codec: RegExp, params: string) {
  const payloadTypes = section.lines
    .map((line) => /^a=rtpmap:(\d+) (\S+)/.exec(line))
    .filter((m): m is RegExpExecArray => m !== null && codec.test(m[2]))
    .map((m) => m[1])
  for (const pt of payloadTypes) {
    const index = section.lines.findIndex((line) => line.startsWith(`a=fmtp:${pt} `))
    if (index >= 0) section.lines[index] += `;${params}`
    else section.lines.push(`a=fmtp:${pt} ${params}`)
  }
}

export type AudioTuning = { mid: string; stereo: boolean; maxBitrate: number; dtx: boolean }

/**
 * Tunes how this browser sends, by editing the server's answer:
 * - video starts at a few Mbit/s instead of 300 kbit/s, so a screen share is
 *   sharp within a second instead of after ten;
 * - Opus gets stereo / bitrate / DTX per audio source.
 */
export function tunePublisherAnswer(sdp: string, audio: AudioTuning[], startKbps: number): string {
  const { head, media } = sections(sdp)
  for (const section of media) {
    if (section.kind === 'video') addFmtp(section, /^(H264|AV1)\//i, `x-google-start-bitrate=${startKbps}`)
    const tuning = audio.find((a) => a.mid === section.mid)
    if (tuning) {
      const params = [`maxaveragebitrate=${tuning.maxBitrate}`, `usedtx=${tuning.dtx ? 1 : 0}`]
      if (tuning.stereo) params.push('stereo=1', 'sprop-stereo=1')
      addFmtp(section, /^opus\//i, params.join(';'))
    }
  }
  return join(head, media)
}

/** Asks the server for stereo on the audio m-lines of screen streams. */
export function tuneSubscriberAnswer(answer: string, offer: string): string {
  const stereo = new Set(
    sections(offer)
      .media.filter((m) => m.kind === 'audio' && m.lines.some((line) => line.startsWith('a=msid:screen-')))
      .map((m) => m.mid),
  )
  const { head, media } = sections(answer)
  for (const section of media) {
    if (stereo.has(section.mid)) addFmtp(section, /^opus\//i, 'stereo=1')
  }
  return join(head, media)
}
