// AudioWorklet side of the microphone pipeline. It runs on the audio thread and
// hands every block to the C++ processor (voice-dsp.wasm) in place. That one
// calls back for each 10 ms that DeepFilterNet is to filter.

const METER_INTERVAL = 2400 // samples between level reports, 50 ms
const FRAME = 480

/** DeepFilterNet (native/deep-filter), brought here in the state a worker prepared it in. */
class DeepFilter {
  constructor({ module, memory, input }) {
    this.wasm = new WebAssembly.Instance(module, {}).exports
    const missing = memory.byteLength - this.wasm.memory.buffer.byteLength
    if (missing > 0) this.wasm.memory.grow(missing / 65536)
    new Uint8Array(this.wasm.memory.buffer).set(new Uint8Array(memory))
    this.input = input
    this.look()
  }

  /** Views of the memory end when it grows. */
  look() {
    this.samples = new Float32Array(this.wasm.memory.buffer)
  }

  process(frame) {
    this.samples.set(frame, this.input / 4)
    const output = this.wasm.df_process()
    if (this.samples.length === 0) this.look()
    if (output) frame.set(this.samples.subarray(output / 4, output / 4 + FRAME))
  }
}

const PACKET = 960 // 20 ms
/** Packets sent on after the gate has closed, for the last sounds to fade. */
const TAIL = 5

/** Cuts what is said into packets for the voice tunnel, and leaves out silence. */
class Recorder {
  constructor(port) {
    this.port = port
    this.packet = new Float32Array(PACKET)
    this.filled = 0
    this.timestamp = 0
    this.quiet = TAIL
  }

  add(block, transmitting) {
    for (let at = 0; at < block.length; ) {
      const part = block.subarray(at, at + PACKET - this.filled)
      this.packet.set(part, this.filled)
      at += part.length
      this.filled += part.length
      if (this.filled < PACKET) return
      this.quiet = transmitting ? 0 : this.quiet + 1
      if (this.quiet <= TAIL) {
        this.port.postMessage({ type: 'packet', samples: this.packet, timestamp: this.timestamp }, [this.packet.buffer])
        this.packet = new Float32Array(PACKET)
      }
      this.filled = 0
      this.timestamp = (this.timestamp + PACKET) >>> 0
    }
  }
}

class VoiceProcessor extends AudioWorkletProcessor {
  constructor(options) {
    super()
    const dsp = new WebAssembly.Instance(options.processorOptions.module, {
      env: { deep_filter: (at) => this.deepFilter?.process(new Float32Array(dsp.memory.buffer, at, FRAME)) },
    }).exports
    dsp._initialize()
    this.dsp = dsp
    this.deepFilter = null
    this.block = new Float32Array(dsp.memory.buffer, dsp.vd_init(), 1024)
    this.transmitting = false
    this.metering = false
    this.sinceMeter = 0
    this.running = true
    this.recorder = null

    this.port.onmessage = ({ data }) => {
      switch (data.type) {
        case 'configure':
          dsp.vd_configure(data.denoiser, data.gate, data.thresholdDb)
          break
        case 'deep-filter':
          this.deepFilter = new DeepFilter(data.filter)
          break
        case 'meter':
          this.metering = data.enabled
          break
        case 'record':
          this.recorder = data.enabled ? new Recorder(this.port) : null
          break
        case 'stop':
          this.running = false
          break
      }
    }
  }

  process(inputs, outputs) {
    if (!this.running) return false
    const input = inputs[0][0]
    const output = outputs[0][0]
    const samples = output.length

    if (input) this.block.set(input)
    else this.block.fill(0, 0, samples)
    this.dsp.vd_process(samples)
    output.set(this.block.subarray(0, samples))

    const transmitting = this.dsp.vd_transmitting() === 1
    if (transmitting !== this.transmitting) {
      this.transmitting = transmitting
      this.port.postMessage({ type: 'transmitting', value: transmitting })
    }
    this.recorder?.add(output, transmitting)
    if (this.metering && (this.sinceMeter += samples) >= METER_INTERVAL) {
      this.sinceMeter = 0
      this.port.postMessage({ type: 'level', value: this.dsp.vd_level_db() })
    }
    return true
  }
}

registerProcessor('voice-processor', VoiceProcessor)
