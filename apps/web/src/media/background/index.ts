// Blurs or replaces what is behind the person in front of the camera. All of
// it happens in a worker on this device: segmentation by a small neural
// network, compositing on the GPU.

import modelUrl from './selfie-segmenter.tflite?url'
import wasmLoaderUrl from '@mediapipe/tasks-vision/vision_wasm_module_internal.js?url&no-inline'
import wasmBinaryUrl from '@mediapipe/tasks-vision/vision_wasm_module_internal.wasm?url'
import { loadBackgroundImage } from './image'
import type { FromWorker, ToWorker } from './worker'

export type Background = 'none' | 'blur' | 'image'

type TrackProcessor = { readable: ReadableStream<VideoFrame> }
type TrackGenerator = MediaStreamTrack & { writable: WritableStream<VideoFrame> }
type InsertableStreams = {
  MediaStreamTrackProcessor?: new (init: { track: MediaStreamTrack }) => TrackProcessor
  MediaStreamTrackGenerator?: new (init: { kind: 'video' }) => TrackGenerator
}

const { MediaStreamTrackProcessor, MediaStreamTrackGenerator } = globalThis as InsertableStreams

/** Chrome and Edge, and so the desktop app; others cannot feed frames back into a track yet. */
export const canChangeBackground = () => !!MediaStreamTrackProcessor && !!MediaStreamTrackGenerator

const absolute = (url: string) => new URL(url, location.href).href

/** A camera track with its background changed. Stopping `track` does not stop the camera; close() does. */
export class BackgroundCamera {
  readonly track: MediaStreamTrack
  private readonly camera: MediaStreamTrack
  private readonly worker: Worker

  private constructor(camera: MediaStreamTrack, worker: Worker) {
    this.camera = camera
    this.worker = worker
    const generator = new MediaStreamTrackGenerator!({ kind: 'video' })
    generator.contentHint = camera.contentHint
    this.track = generator
    const { readable } = new MediaStreamTrackProcessor!({ track: camera })
    const { writable } = generator
    this.send({ type: 'start', readable, writable }, [readable, writable])
    camera.addEventListener('ended', () => {
      this.track.dispatchEvent(new Event('ended'))
      this.close()
    })
  }

  static async open(camera: MediaStreamTrack, background: Exclude<Background, 'none'>): Promise<BackgroundCamera> {
    const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' })
    try {
      const image = background === 'image' ? await loadBackgroundImage() : null
      await new Promise<void>((resolve, reject) => {
        worker.onmessage = ({ data }: MessageEvent<FromWorker>) =>
          data.type === 'ready' ? resolve() : reject(new Error(data.message))
        worker.onerror = (event) => reject(new Error(event.message || 'background worker failed'))
        const setup: ToWorker = {
          type: 'setup',
          model: absolute(modelUrl),
          wasmLoader: absolute(wasmLoaderUrl),
          wasmBinary: absolute(wasmBinaryUrl),
          image,
        }
        worker.postMessage(setup, image ? [image] : [])
      })
      return new BackgroundCamera(camera, worker)
    } catch (error) {
      worker.terminate()
      throw error
    }
  }

  close() {
    this.camera.stop()
    this.track.stop()
    this.worker.terminate()
  }

  private send(message: ToWorker, transfer: Transferable[]) {
    this.worker.postMessage(message, transfer)
  }
}
