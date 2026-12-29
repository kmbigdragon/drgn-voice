// Whether the engine works with the graphics card. It decides on starting, so
// a new choice needs a restart.

import { app } from 'electron'
import type { GpuMode, GpuState } from '@drgn/core/desktop'

/** Call before the app is ready. */
export function applyGpuMode(mode: GpuMode) {
  if (mode === 'cpu') app.disableHardwareAcceleration()
  // Chromium keeps a list of cards and drivers it does not trust, and leaves
  // their work to the processor. It still does so when the card fails.
  if (mode === 'gpu') app.commandLine.appendSwitch('ignore-gpu-blocklist')
}

export function gpuState(running: GpuMode, chosen: GpuMode): GpuState {
  const status = app.getGPUFeatureStatus()
  const enabled = (feature: string) => feature.startsWith('enabled')
  return {
    running,
    chosen,
    uses: { rendering: enabled(status.gpu_compositing), encoding: enabled(status.video_encode), decoding: enabled(status.video_decode) },
  }
}
