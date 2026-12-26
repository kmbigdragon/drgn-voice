import { ImageSegmenter } from '@mediapipe/tasks-vision'
import { Compositor } from './compositor'

export type ToWorker =
  | { type: 'setup'; model: string; wasmLoader: string; wasmBinary: string; image: ImageBitmap | null }
  | { type: 'start'; readable: ReadableStream<VideoFrame>; writable: WritableStream<VideoFrame> }

export type FromWorker = { type: 'ready' } | { type: 'failed'; message: string }

/** Input size of the segmentation network. */
const WIDTH = 256
const HEIGHT = 144
/** Masks are made at most this often; frames in between use the last one. */
const MASK_INTERVAL_US = 30_000
/** How much of the previous mask stays, against flickering edges. */
const PERSISTENCE = 0.35

let segmenter: ImageSegmenter
let compositor: Compositor

// The library expects its host to provide these in a module worker.
Object.assign(self, {
  custom_dbg: (...message: unknown[]) => console.debug(...message),
  import: async (url: string) => {
    const { default: ModuleFactory } = (await import(/* @vite-ignore */ url)) as { default: unknown }
    Object.assign(self, { ModuleFactory })
  },
})

async function setup({ model, wasmLoader, wasmBinary, image }: Extract<ToWorker, { type: 'setup' }>) {
  const modelAssetBuffer = new Uint8Array(await (await fetch(model)).arrayBuffer())
  segmenter = await ImageSegmenter.createFromOptions(
    { wasmLoaderPath: wasmLoader, wasmBinaryPath: wasmBinary },
    {
      baseOptions: { modelAssetBuffer, delegate: 'GPU' },
      runningMode: 'VIDEO',
      outputConfidenceMasks: true,
      outputCategoryMask: false,
    },
  )
  compositor = new Compositor(image)
  // The first run compiles the network for the GPU, which can take seconds:
  // better before the camera is on than as a black picture after.
  const blank = new OffscreenCanvas(WIDTH, HEIGHT)
  blank.getContext('2d')
  segmenter.segmentForVideo(blank, 0, () => {})
}

function process(readable: ReadableStream<VideoFrame>, writable: WritableStream<VideoFrame>) {
  const input = new OffscreenCanvas(WIDTH, HEIGHT)
  const shrink = input.getContext('2d', { alpha: false })!
  const mask = new Uint8Array(WIDTH * HEIGHT)
  let lastMask = -Infinity

  const change = new TransformStream<VideoFrame, VideoFrame>({
    transform(frame, controller) {
      const { timestamp, duration } = frame
      if (timestamp - lastMask >= MASK_INTERVAL_US) {
        const keep = lastMask === -Infinity ? 0 : PERSISTENCE
        lastMask = timestamp
        shrink.drawImage(frame, 0, 0, WIDTH, HEIGHT)
        segmenter.segmentForVideo(input, 1 + timestamp / 1000, ({ confidenceMasks }) => {
          const person = confidenceMasks?.at(-1)
          if (!person) return
          const values = person.getAsFloat32Array()
          for (let i = 0; i < mask.length; i++) mask[i] = mask[i] * keep + values[i] * 255 * (1 - keep)
        })
        compositor.setMask(mask, WIDTH, HEIGHT)
      }
      compositor.draw(frame)
      frame.close()
      controller.enqueue(new VideoFrame(compositor.canvas, { timestamp, duration: duration ?? undefined, alpha: 'discard' }))
    },
  })
  // Ends when the camera stops or the track is no longer used.
  void readable.pipeThrough(change).pipeTo(writable).catch(() => {})
}

const reply = (message: FromWorker) => postMessage(message)

addEventListener('message', ({ data }: MessageEvent<ToWorker>) => {
  if (data.type === 'start') return process(data.readable, data.writable)
  setup(data).then(
    () => reply({ type: 'ready' }),
    (error: unknown) => reply({ type: 'failed', message: String(error) }),
  )
})
