import { useEffect, useRef, useState, type ReactNode } from 'react'

/** Without a new picture for this long a video is stuck. Still screens repeat theirs about once a second. */
const STUCK = 6000

type Props = {
  track: MediaStreamTrack
  mirror?: boolean
  fit?: 'cover' | 'contain'
  /** Covers the video while there is no picture to show. */
  waiting?: ReactNode
}

/** Plays a video track. Remote audio is played separately, see AudioOutputs. */
export function VideoView({ track, mirror, fit = 'cover', waiting }: Props) {
  const ref = useRef<HTMLVideoElement>(null)
  /** The track whose picture is on screen and up to date. */
  const [live, setLive] = useState<MediaStreamTrack | null>(null)

  useEffect(() => {
    const video = ref.current
    if (!video) return
    video.srcObject = new MediaStream([track])
    const detach = () => {
      video.srcObject = null
    }
    // Older browsers lack it, whatever the types say.
    const countsFrames: boolean = 'requestVideoFrameCallback' in video
    if (!countsFrames) {
      const started = () => setLive(track)
      video.addEventListener('playing', started)
      return () => {
        video.removeEventListener('playing', started)
        detach()
      }
    }

    let playing = false
    let last = 0
    let request = 0
    const show = (now: boolean) => {
      if (now === playing) return
      playing = now
      setLive(now ? track : null)
    }
    const next = () => {
      request = video.requestVideoFrameCallback(() => {
        last = performance.now()
        show(true)
        next()
      })
    }
    next()
    const timer = setInterval(() => {
      // Nothing is drawn while nobody can see the page, which says nothing about the stream.
      if (video.ownerDocument.visibilityState === 'hidden') last = performance.now()
      else if (performance.now() - last > STUCK) show(false)
    }, 1000)
    return () => {
      clearInterval(timer)
      video.cancelVideoFrameCallback(request)
      detach()
    }
  }, [track])

  return (
    <div className="relative size-full">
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
      {waiting && live !== track && <div className="absolute inset-0">{waiting}</div>}
    </div>
  )
}
