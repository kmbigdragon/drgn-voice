import { useEffect, useRef } from 'react'
import { useSettings } from '../../stores/settings'
import { useCurrentRoom, useVoice } from '../../stores/voice'

function RemoteAudio({ track, userId, kind }: { track: MediaStreamTrack; userId: string; kind: 'voice' | 'stream' }) {
  const ref = useRef<HTMLAudioElement>(null)
  const volume = useSettings((s) => (kind === 'voice' ? s.volumes : s.streamVolumes)[userId] ?? 1)
  const output = useSettings((s) => s.outputDevice)
  const deafened = useVoice((s) => s.deafened)

  useEffect(() => {
    const audio = ref.current
    if (!audio) return
    audio.srcObject = new MediaStream([track])
    void audio.play().catch(() => {})
    return () => {
      audio.srcObject = null
    }
  }, [track])

  useEffect(() => {
    if (ref.current) ref.current.volume = Math.min(1, Math.max(0, volume))
  }, [volume])

  useEffect(() => {
    const audio = ref.current
    if (audio && 'setSinkId' in audio) void audio.setSinkId(output).catch(() => {})
  }, [output])

  return <audio ref={ref} autoPlay muted={deafened} />
}

/** Plays every remote voice and the sound of screen shares, each with its own volume. */
export function AudioOutputs() {
  const remote = useVoice((s) => s.remote)
  const tunneled = useVoice((s) => s.tunneled)
  const room = useCurrentRoom()
  const members = new Set(room?.members.map((m) => m.userId) ?? [])
  const tracks: { id: string; userId: string; kind: 'voice' | 'stream'; track: MediaStreamTrack }[] = []
  for (const [userId, track] of Object.entries(tunneled ?? {})) {
    if (members.has(userId)) tracks.push({ id: `${userId}:mic`, userId, kind: 'voice', track })
  }
  for (const [userId, media] of Object.entries(remote)) {
    if (!members.has(userId)) continue
    if (media.microphone && !tunneled) tracks.push({ id: `${userId}:mic`, userId, kind: 'voice', track: media.microphone.track })
    if (media.screenAudio) tracks.push({ id: `${userId}:screen`, userId, kind: 'stream', track: media.screenAudio.track })
  }
  return (
    <div style={{ display: 'none' }}>
      {tracks.map((t) => (
        <RemoteAudio key={t.id} track={t.track} userId={t.userId} kind={t.kind} />
      ))}
    </div>
  )
}
