// Microphone capture: getUserMedia -> AudioWorklet running the C++ processor
// (RNNoise, voice gate) -> a MediaStreamTrack that is sent over WebRTC.

import workletUrl from './dsp/voice-processor.js?url&no-inline'
import wasmUrl from './dsp/voice-dsp.wasm?url'

export type NoiseSuppression = 'rnnoise' | 'browser' | 'off'

export type MicrophoneOptions = {
  deviceId: string
  noiseSuppression: NoiseSuppression
  echoCancellation: boolean
  autoGainControl: boolean
}

/** Mirrors the Gate enum of voice_dsp.cpp. */
export enum Gate {
  Closed = 0,
  Voice = 1,
  Open = 2,
}

let dspModule: Promise<WebAssembly.Module> | null = null

function loadDsp(): Promise<WebAssembly.Module> {
  dspModule ??= WebAssembly.compileStreaming(fetch(wasmUrl)).catch((error) => {
    dspModule = null
    throw error
  })
  return dspModule
}

/** Starts downloading the noise suppression model ahead of time. */
export function preloadMicrophone() {
  void loadDsp().catch(() => {})
}

export class Microphone {
  /** The processed audio, ready to send. */
  readonly track: MediaStreamTrack
  onTransmitting: (transmitting: boolean) => void = () => {}
  onLevel: (db: number) => void = () => {}
  onDeviceLost: () => void = () => {}

  private source: MediaStreamAudioSourceNode | null = null
  private raw: MediaStream | null = null
  private options: MicrophoneOptions
  private gate = Gate.Closed
  private thresholdDb = -60
  private context: AudioContext
  private node: AudioWorkletNode

  private constructor(context: AudioContext, node: AudioWorkletNode, options: MicrophoneOptions) {
    this.context = context
    this.node = node
    this.options = options
    const destination = context.createMediaStreamDestination()
    node.connect(destination)
    this.track = destination.stream.getAudioTracks()[0]
    node.port.onmessage = ({ data }) => {
      if (data.type === 'transmitting') this.onTransmitting(data.value)
      else if (data.type === 'level') this.onLevel(data.value)
    }
  }

  /** Must be called from a user gesture so audio is allowed to start. */
  static async open(options: MicrophoneOptions): Promise<Microphone> {
    const context = new AudioContext({ sampleRate: 48000, latencyHint: 'interactive' })
    try {
      const [module] = await Promise.all([loadDsp(), context.audioWorklet.addModule(workletUrl)])
      const node = new AudioWorkletNode(context, 'voice-processor', {
        numberOfInputs: 1,
        numberOfOutputs: 1,
        outputChannelCount: [1],
        channelCount: 1,
        channelCountMode: 'explicit',
        processorOptions: { module },
      })
      const mic = new Microphone(context, node, options)
      await context.resume()
      await mic.acquire()
      return mic
    } catch (error) {
      void context.close()
      throw error
    }
  }

  /** Applies new capture options, reopening the device only when needed. */
  async update(options: MicrophoneOptions) {
    const previous = this.options
    this.options = options
    const reopen =
      previous.deviceId !== options.deviceId ||
      previous.echoCancellation !== options.echoCancellation ||
      previous.autoGainControl !== options.autoGainControl ||
      (previous.noiseSuppression === 'browser') !== (options.noiseSuppression === 'browser')
    if (reopen) await this.acquire()
    else this.configure()
  }

  setGate(gate: Gate, thresholdDb: number) {
    this.gate = gate
    this.thresholdDb = thresholdDb
    this.configure()
    // A closed gate already outputs silence; disabling the capture as well
    // makes the browser's recording indicator honest.
    for (const track of this.raw?.getAudioTracks() ?? []) track.enabled = gate !== Gate.Closed || this.metering
  }

  private metering = false

  setMetering(enabled: boolean) {
    this.metering = enabled
    this.node.port.postMessage({ type: 'meter', enabled })
    this.setGate(this.gate, this.thresholdDb)
  }

  close() {
    this.node.port.postMessage({ type: 'stop' })
    for (const track of this.raw?.getTracks() ?? []) track.stop()
    this.track.stop()
    void this.context.close()
  }

  private configure() {
    this.node.port.postMessage({
      type: 'configure',
      denoise: this.options.noiseSuppression === 'rnnoise',
      gate: this.gate,
      thresholdDb: this.thresholdDb,
    })
  }

  private async acquire() {
    const { deviceId, echoCancellation, autoGainControl, noiseSuppression } = this.options
    const constraints: MediaTrackConstraints = {
      echoCancellation,
      autoGainControl,
      noiseSuppression: noiseSuppression === 'browser',
      channelCount: 1,
      sampleRate: 48000,
    }
    let stream: MediaStream
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: { ...constraints, deviceId: deviceId ? { exact: deviceId } : undefined },
      })
    } catch (error) {
      // A remembered device may have been unplugged since.
      if (!deviceId || (error as DOMException).name !== 'OverconstrainedError') throw error
      stream = await navigator.mediaDevices.getUserMedia({ audio: constraints })
    }

    const old = this.raw
    this.source?.disconnect()
    this.raw = stream
    this.source = this.context.createMediaStreamSource(stream)
    this.source.connect(this.node)
    for (const track of old?.getTracks() ?? []) track.stop()

    const [track] = stream.getAudioTracks()
    track.onended = () => this.onDeviceLost()
    this.configure()
    this.setGate(this.gate, this.thresholdDb)
  }
}
