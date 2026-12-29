const two = (n: number) => String(n).padStart(2, '0')

/** Seconds as a clock: 0:07, 12:34, 1:02:03. Hours go on beyond a day. */
export function clockText(seconds: number): string {
  const hours = Math.floor(seconds / 3600)
  const minutes = Math.floor(seconds / 60) % 60
  const rest = two(seconds % 60)
  return hours ? `${hours}:${two(minutes)}:${rest}` : `${minutes}:${rest}`
}

/** Shows how long ago a moment was, every second until the returned function is called. */
export function countUp(since: number, show: (text: string) => void): () => void {
  let timer: ReturnType<typeof setTimeout>
  const tick = () => {
    const age = Math.max(0, Date.now() - since)
    show(clockText(Math.floor(age / 1000)))
    // Aimed at the next full second, so none is skipped or shown for too long.
    timer = setTimeout(tick, 1000 - (age % 1000))
  }
  tick()
  return () => clearTimeout(timer)
}
