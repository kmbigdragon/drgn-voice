// Collects which remote videos are on screen and at what size, and tells the
// server, which then forwards only the simulcast layer each one needs.

import { useEffect, useRef, type RefObject } from 'react'
import { Source } from '@drgn/core/proto/voice_pb'
import { qualityForHeight, setViews } from '../../stores/voice'

export type TileKind = Source.CAMERA | Source.SCREEN

export const tileKey = (userId: string, kind: TileKind) => `${userId}:${kind}`

type Entry = { element: HTMLElement; userId: string; source: Source; pixels: number; inView: boolean; focused: boolean }

const entries = new Map<object, Entry>()
let flushTimer = 0

/** Whether anyone can see the tile: its window may be hidden, or it plays in a floating picture. */
function isVisible({ element, inView }: Entry): boolean {
  const page = element.ownerDocument
  if (element.contains(page.pictureInPictureElement)) return true
  return inView && page.visibilityState !== 'hidden'
}

function scheduleFlush() {
  clearTimeout(flushTimer)
  flushTimer = window.setTimeout(() => {
    const views = new Map<string, { userId: string; source: Source; quality: number }>()
    for (const entry of entries.values()) {
      if (!isVisible(entry)) continue
      const { userId, source, pixels, focused } = entry
      const quality = qualityForHeight(source, pixels, focused)
      const key = `${userId}:${source}`
      if (quality > (views.get(key)?.quality ?? -1)) views.set(key, { userId, source, quality })
    }
    setViews([...views.values()])
  }, 150)
}

/** Reports a video for as long as it is enabled. Works in pop-out windows too. */
export function useViewReport(ref: RefObject<HTMLElement | null>, userId: string, source: Source, focused: boolean, enabled: boolean) {
  const key = useRef({})
  useEffect(() => {
    const element = ref.current
    if (!element || !enabled) return
    const page = element.ownerDocument
    const view = page.defaultView ?? window
    const id = key.current
    const entry: Entry = { element, userId, source, pixels: 0, inView: page !== document, focused }
    entries.set(id, entry)
    const resize = new ResizeObserver(([e]) => {
      entry.pixels = e.contentRect.height * view.devicePixelRatio
      scheduleFlush()
    })
    resize.observe(element)
    // A pop-out shows nothing but its video, so it is always in view.
    const intersect =
      page === document
        ? new IntersectionObserver(([e]) => {
            entry.inView = e.isIntersecting
            scheduleFlush()
          })
        : null
    intersect?.observe(element)
    page.addEventListener('visibilitychange', scheduleFlush)
    element.addEventListener('enterpictureinpicture', scheduleFlush, true)
    element.addEventListener('leavepictureinpicture', scheduleFlush, true)
    return () => {
      resize.disconnect()
      intersect?.disconnect()
      page.removeEventListener('visibilitychange', scheduleFlush)
      element.removeEventListener('enterpictureinpicture', scheduleFlush, true)
      element.removeEventListener('leavepictureinpicture', scheduleFlush, true)
      entries.delete(id)
      scheduleFlush()
    }
  }, [ref, userId, source, focused, enabled])
}
