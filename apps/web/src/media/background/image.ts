// The user's own background picture, kept in this browser only.

const CACHE = 'drgn-voice-background'
const KEY = '/background-picture'
const MAX = { width: 1920, height: 1080 }

/** Stores a picture for later, scaled down to what a camera can show. */
export async function saveBackgroundImage(file: Blob) {
  const bitmap = await createImageBitmap(file)
  const scale = Math.min(1, Math.max(MAX.width / bitmap.width, MAX.height / bitmap.height))
  const canvas = new OffscreenCanvas(Math.round(bitmap.width * scale), Math.round(bitmap.height * scale))
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  bitmap.close()
  const blob = await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.9 })
  await (await caches.open(CACHE)).put(KEY, new Response(blob))
}

export async function hasBackgroundImage(): Promise<boolean> {
  return !!(await (await caches.open(CACHE)).match(KEY))
}

/** Null when no picture was chosen yet: the background is then blurred. */
export async function loadBackgroundImage(): Promise<ImageBitmap | null> {
  const stored = await (await caches.open(CACHE)).match(KEY)
  return stored ? createImageBitmap(await stored.blob()) : null
}
