import { useElementSize } from '@mantine/hooks'

const GAP = 8
const PADDING = 12 * 2
const ASPECT = 16 / 9

/** Largest 16:9 tile size at which `count` tiles fit the container. */
export function fitTiles(width: number, height: number, count: number) {
  const w = width - PADDING
  const h = height - PADDING
  let best = { width: 0, height: 0 }
  for (let cols = 1; cols <= Math.max(1, count); cols++) {
    const rows = Math.ceil(count / cols)
    const tileW = Math.min((w - GAP * (cols - 1)) / cols, ((h - GAP * (rows - 1)) / rows) * ASPECT)
    if (tileW > best.width) best = { width: Math.floor(tileW), height: Math.floor(tileW / ASPECT) }
  }
  return best
}

export function useTileArea() {
  return useElementSize()
}
