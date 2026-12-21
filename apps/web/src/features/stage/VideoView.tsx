import { useEffect, useRef } from 'react'

/** Plays a video track. Remote audio is played separately, see AudioOutputs. */
export function VideoView({ track, mirror, fit = 'cover' }: { track: MediaStreamTrack; mirror?: boolean; fit?: 'cover' | 'contain' }) {
  const ref = useRef<HTMLVideoElement>(null)
  useEffect(() => {
    const video = ref.current
    if (!video) return
    video.srcObject = new MediaStream([track])
    return () => {
      video.srcObject = null
    }
  }, [track])
  return (
    <video
      ref={ref}
      autoPlay
      playsInline
      muted
      disablePictureInPicture={false}
      style={{
        width: '100%',
        height: '100%',
        objectFit: fit,
        transform: mirror ? 'scaleX(-1)' : undefined,
        display: 'block',
      }}
    />
  )
}
