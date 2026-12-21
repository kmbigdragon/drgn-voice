// Collects which remote videos are on screen and at what size, and tells the
// server, which then forwards only the simulcast layer each one needs.

import { useEffect, useRef, type RefObject } from 'react'
import { Source } from '@drgn/core/proto/voice_pb'
import { qualityForHeight, setViews } from '../../stores/voice'

export type TileKind = Source.CAMERA | Source.SCREEN

export const tileKey = (userId: string, kind: TileKind) => `${userId}:${kind}`

type Entry = { userId: string; source: Source; pixels: number; visible: boolean; focused: boolean }

const entries = new Map<object, Entry>()
let flushTimer = 0

function scheduleFlush() {
  clearTimeout(flushTimer)
  flushTimer = window.setTimeout(() => {
    const hidden = document.visibilityState === 'hidden' && !document.pictureInPictureElement
    const views = [...entries.values()]
      .filter((e) => e.visible && !hidden)
      .map((e) => ({ userId: e.userId, source: e.source, quality: qualityForHeight(e.source, e.pixels, e.focused) }))
    setViews(views)
  }, 150)
}

document.addEventListener('visibilitychange', scheduleFlush)

export function useViewReport(ref: RefObject<HTMLElement | null>, userId: string, source: Source, focused: boolean, enabled: boolean) {
  const key = useRef({})
  useEffect(() => {
    const el = ref.current
    if (!el || !enabled) return
    const id = key.current
    const entry: Entry = { userId, source, pixels: 0, visible: false, focused }
    entries.set(id, entry)
    const resize = new ResizeObserver(([e]) => {
      entry.pixels = e.contentRect.height * devicePixelRatio
      scheduleFlush()
    })
    const intersect = new IntersectionObserver(([e]) => {
      entry.visible = e.isIntersecting
      scheduleFlush()
    })
    resize.observe(el)
    intersect.observe(el)
    return () => {
      resize.disconnect()
      intersect.disconnect()
      entries.delete(id)
      scheduleFlush()
    }
  }, [ref, userId, source, focused, enabled])
}
