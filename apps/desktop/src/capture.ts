// Runs the Windows screen capture module (native/screen-capture) and passes its
// frames to the page. A frame is a texture on the graphics card from the module
// all the way to the video encoder; only references to it travel.

import { app, screen, sharedTexture, type ColorSpace, type DesktopCapturerSource, type WebContents } from 'electron'
import path from 'node:path'

type Size = { width: number; height: number }
type Options = Size & { fps: number }

type Module = {
  start(
    options: Options & { x: number; y: number; vendorId: number; deviceId: number },
    /** `handle` is null when the display is gone. */
    onFrame: (handle: Buffer | null, slot: number, timestamp: number) => void,
  ): Size | null
  release(slot: number): void
  stop(): void
}

/** What the module converts to: the usual colors of HD video. */
const COLORS: ColorSpace = { primaries: 'bt709', transfer: 'bt709', matrix: 'bt709', range: 'limited' }

type GpuInfo = { gpuDevice?: { active: boolean; vendorId: number; deviceId: number }[] }

function load(): Module | null {
  if (process.platform !== 'win32') return null
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require(path.join(__dirname, 'screen-capture.node'))
  } catch (error) {
    console.error('screen capture module is unavailable', error)
    return null
  }
}

export class ScreenCapture {
  private readonly module = load()
  /** Where the screen picked last is, in physical pixels. */
  private point: { x: number; y: number } | null = null

  get available() {
    return this.module !== null
  }

  /** Remembers what was picked, so the page can only capture what the user chose. */
  picked(source: DesktopCapturerSource | null) {
    const display = source?.id.startsWith('screen:') && screen.getAllDisplays().find((d) => String(d.id) === source.display_id)
    if (!display || process.platform !== 'win32') {
      this.point = null
      return
    }
    const { x, y, width, height } = screen.dipToScreenRect(null, display.bounds)
    this.point = { x: Math.round(x + width / 2), y: Math.round(y + height / 2) }
  }

  /** Captures the picked screen for the page. Null, leaving a running capture alone, when that is not possible. */
  async start(options: Options, page: WebContents, onEnd: () => void): Promise<Size | null> {
    const { point } = this
    if (!this.module || !point) return null
    // Textures cannot cross from one graphics card to another, so the display
    // has to be on the one that the browser engine uses.
    // Only the complete information tells which one that is.
    const { gpuDevice = [] } = (await app.getGPUInfo('complete')) as GpuInfo
    const gpu = gpuDevice.find((device) => device.active)
    if (!gpu || page.isDestroyed()) return null
    const module = this.module
    const size = module.start({ ...options, ...point, vendorId: gpu.vendorId, deviceId: gpu.deviceId }, (handle, slot, timestamp) => {
      if (!handle) return onEnd()
      if (page.isDestroyed() || !size) return module.release(slot)
      const texture = sharedTexture.importSharedTexture({
        textureInfo: { codedSize: size, pixelFormat: 'nv12', colorSpace: COLORS, timestamp, handle: { ntHandle: handle } },
        allReferencesReleased: () => module.release(slot),
      })
      sharedTexture
        .sendSharedTexture({ frame: page.mainFrame, importedSharedTexture: texture })
        // The page went away or is too busy to answer; the next frame may get through.
        .catch(() => {})
        .finally(() => texture.release())
    })
    return size
  }

  stop() {
    this.module?.stop()
  }
}
