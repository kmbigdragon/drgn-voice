// DeepFilterNet, the stronger noise filter (native/deep-filter). Preparing it
// takes a good part of a second, far too long for the audio thread. So a worker
// does it and passes on the memory of the finished filter.

import type { FromWorker, ToWorker } from './worker'
import modelUrl from './DeepFilterNet3.tar.gz?url&no-inline'
import wasmUrl from './deep-filter.wasm?url&no-inline'

export type DeepFilter = {
  module: WebAssembly.Module
  memory: ArrayBuffer
  /** Where in the memory samples go in. */
  input: number
}

export type LoadedDeepFilter = {
  /** Null when this computer is too slow for it. */
  filter: DeepFilter | null
  /** How much of one processor core it takes. */
  percent: number
}

/** More than this, and the audio thread may miss its deadline when the computer is busy. */
const MAX_PERCENT = 50

/** After a failure, e.g. without a network, the next try has to wait this long. */
const RETRY_AFTER = 60_000

let loaded: Promise<LoadedDeepFilter> | null = null

/** Downloads and prepares the filter, once for all microphones. */
export function loadDeepFilter(): Promise<LoadedDeepFilter> {
  loaded ??= prepare().catch((error) => {
    console.warn('DeepFilterNet is unavailable', error)
    setTimeout(() => (loaded = null), RETRY_AFTER)
    throw error
  })
  return loaded
}

function prepare(): Promise<LoadedDeepFilter> {
  const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' })
  return new Promise<LoadedDeepFilter>((resolve, reject) => {
    worker.onmessage = ({ data }: MessageEvent<FromWorker>) => {
      if (data.type === 'failed') return reject(new Error(data.message))
      const percent = Math.max(1, Math.round(data.load * 100))
      resolve({ percent, filter: percent > MAX_PERCENT ? null : data.filter })
    }
    worker.onerror = (event) => reject(new Error(event.message || 'worker failed'))
    worker.postMessage({ wasm: wasmUrl, model: modelUrl } satisfies ToWorker)
  }).finally(() => worker.terminate())
}
