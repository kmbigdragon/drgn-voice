// AudioWorklet side of the microphone pipeline. It runs on the audio thread and
// hands every block to the C++ processor (voice-dsp.wasm) in place.

const METER_INTERVAL = 2400 // samples between level reports, 50 ms

class VoiceProcessor extends AudioWorkletProcessor {
  constructor(options) {
    super()
    const dsp = new WebAssembly.Instance(options.processorOptions.module, {}).exports
    dsp._initialize()
    this.dsp = dsp
    this.block = new Float32Array(dsp.memory.buffer, dsp.vd_init(), 1024)
    this.transmitting = false
    this.metering = false
    this.sinceMeter = 0
    this.running = true

    this.port.onmessage = ({ data }) => {
      switch (data.type) {
        case 'configure':
          dsp.vd_configure(data.denoise ? 1 : 0, data.gate, data.thresholdDb)
          break
        case 'meter':
          this.metering = data.enabled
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
    if (this.metering && (this.sinceMeter += samples) >= METER_INTERVAL) {
      this.sinceMeter = 0
      this.port.postMessage({ type: 'level', value: this.dsp.vd_level_db() })
    }
    return true
  }
}

registerProcessor('voice-processor', VoiceProcessor)
