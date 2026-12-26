// Prepares DeepFilterNet for the audio thread and measures how fast it is here.

import type { DeepFilter } from '.'

export type ToWorker = { wasm: string; model: string }
export type FromWorker = { type: 'ready'; filter: DeepFilter; load: number } | { type: 'failed'; message: string }

type Exports = {
  memory: WebAssembly.Memory
  df_alloc(size: number): number
  df_init(model: number, size: number): number
  df_process(): number
}

const FRAME = 480
const SAMPLE_RATE = 48000
const FRAME_MS = (FRAME / SAMPLE_RATE) * 1000

/** The engine optimizes the code while it runs, which takes it about this long. */
const WARM_UP_MS = 1000
const MEASURED_FRAMES = 60

async function prepare({ wasm, model }: ToWorker): Promise<FromWorker> {
  const [module, file] = await Promise.all([
    WebAssembly.compileStreaming(fetch(wasm)),
    fetch(model).then((response) => {
      if (!response.ok) throw new Error(`model: HTTP ${response.status}`)
      return response.arrayBuffer()
    }),
  ])
  const exports = (await WebAssembly.instantiate(module, {})).exports as Exports
  const at = exports.df_alloc(file.byteLength)
  new Uint8Array(exports.memory.buffer).set(new Uint8Array(file), at)
  const input = exports.df_init(at, file.byteLength)
  if (!input) throw new Error('the model cannot be used')
  // All of the filter's state is in its memory. The copy is from before the
  // measurement, so nothing of that is left in it.
  const memory = exports.memory.buffer.slice(0)
  return { type: 'ready', filter: { module, memory, input }, load: measure(exports, input) }
}

/** Share of the time that filtering takes, for something like a voice in a noisy room. */
function measure({ memory, df_process }: Exports, input: number): number {
  const times: number[] = []
  const measureFrom = performance.now() + WARM_UP_MS
  let t = 0
  while (times.length < MEASURED_FRAMES) {
    const samples = new Float32Array(memory.buffer, input, FRAME)
    for (let k = 0; k < FRAME; k++, t++) {
      let voice = 0
      for (let harmonic = 1; harmonic <= 12; harmonic++) voice += Math.sin((2 * Math.PI * 140 * harmonic * t) / SAMPLE_RATE) / harmonic
      const syllable = 0.5 + 0.5 * Math.sin((2 * Math.PI * 4 * t) / SAMPLE_RATE)
      samples[k] = 0.1 * voice * syllable + 0.02 * (Math.random() * 2 - 1)
    }
    const start = performance.now()
    df_process()
    if (start > measureFrom) times.push(performance.now() - start)
  }
  // The faster ones count: whatever else keeps the computer busy at this moment
  // slows down a worker far more than it does the audio thread.
  times.sort((a, b) => a - b)
  return times[Math.floor(times.length * 0.25)] / FRAME_MS
}

self.onmessage = async ({ data }: MessageEvent<ToWorker>) => {
  let result: FromWorker
  try {
    result = await prepare(data)
  } catch (error) {
    result = { type: 'failed', message: String(error) }
  }
  self.postMessage(result, { transfer: result.type === 'ready' ? [result.filter.memory] : [] })
}
