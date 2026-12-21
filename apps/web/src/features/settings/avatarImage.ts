// Turns a picked image file into the small square picture the server stores.

const SIZE = 256
/** The server refuses larger uploads (MaxAvatarBytes). */
const MAX_BYTES = 256 * 1024
/** Files larger than this are refused before decoding. */
export const MAX_FILE_BYTES = 10 * 1024 * 1024

function encode(canvas: HTMLCanvasElement, type: string, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, type, quality))
}

/**
 * Crops the middle square of an image and scales it to 256×256. WebP where
 * the browser can encode it (Safari falls back to PNG), JPEG if that is still
 * too large. Throws when the file is not a readable image.
 */
export async function squareAvatar(file: Blob): Promise<Uint8Array> {
  const bitmap = await createImageBitmap(file)
  const side = Math.min(bitmap.width, bitmap.height)
  const canvas = document.createElement('canvas')
  canvas.width = SIZE
  canvas.height = SIZE
  const context = canvas.getContext('2d')
  if (!context) throw new Error('canvas unavailable')
  context.imageSmoothingQuality = 'high'
  context.drawImage(bitmap, (bitmap.width - side) / 2, (bitmap.height - side) / 2, side, side, 0, 0, SIZE, SIZE)
  bitmap.close()

  let blob = await encode(canvas, 'image/webp', 0.9)
  if (!blob || blob.size > MAX_BYTES) blob = await encode(canvas, 'image/jpeg', 0.85)
  if (!blob || blob.size > MAX_BYTES) throw new Error('image too large')
  return new Uint8Array(await blob.arrayBuffer())
}

/** Whether a link loads as an image here (the page's CSP allows https images). */
export function probeImage(url: string): Promise<boolean> {
  return new Promise((resolve) => {
    const image = new Image()
    image.referrerPolicy = 'no-referrer'
    const timer = setTimeout(() => resolve(false), 10_000)
    image.onload = () => {
      clearTimeout(timer)
      resolve(image.naturalWidth > 0)
    }
    image.onerror = () => {
      clearTimeout(timer)
      resolve(false)
    }
    image.src = url
  })
}
