import type { Page } from '@playwright/test'
import { expect, roomName, tapWire, test, type User } from '../app.ts'

type Picture = { width: number; height: number; fps: number }
type Sent = { rid: string; height: number; fps: number; frames: number }

/** Makes a page share a lively picture instead of the small fake screen, and optionally gives it too few bits for that. */
async function prepare(page: Page, picture: Picture, bitrate = Infinity) {
  await page.addInitScript(
    ({ width, height, fps, bitrate }) => {
      navigator.mediaDevices.getDisplayMedia = async (options = {}) => {
        Object.assign(window, { asked: options.video })
        const track = new (window as unknown as { MediaStreamTrackGenerator: new (init: { kind: 'video' }) => MediaStreamTrack & { writable: WritableStream<VideoFrame> } })
          .MediaStreamTrackGenerator({ kind: 'video' })
        const writer = track.writable.getWriter()
        // Like a game: a detailed ground that moves with every frame.
        const canvas = new OffscreenCanvas(width, height)
        const draw = canvas.getContext('2d')!
        const tile = new OffscreenCanvas(512, 512)
        const dot = tile.getContext('2d')!
        for (let i = 0; i < 700; i++) {
          dot.fillStyle = `hsl(${Math.random() * 360} 60% ${20 + Math.random() * 50}%)`
          dot.beginPath()
          dot.arc(Math.random() * 512, Math.random() * 512, 4 + Math.random() * 26, 0, 7)
          dot.fill()
        }
        draw.fillStyle = draw.createPattern(tile, 'repeat')!
        const start = performance.now()
        let count = 0
        setInterval(() => {
          for (; count < ((performance.now() - start) * fps) / 1000; count++) {
            draw.setTransform(1, 0, 0, 1, (count * 4) % 512, (count * 2) % 512)
            draw.fillRect(-512, -512, width + 512, height + 512)
            void writer.write(new VideoFrame(canvas, { timestamp: (count * 1e6) / fps }))
          }
        }, 4)
        return new MediaStream([track])
      }
      const setParameters = RTCRtpSender.prototype.setParameters
      RTCRtpSender.prototype.setParameters = function (parameters, ...rest) {
        for (const encoding of parameters.encodings) {
          if (encoding.rid) encoding.maxBitrate = Math.min(encoding.maxBitrate ?? Infinity, bitrate)
        }
        return setParameters.call(this, parameters, ...rest)
      }
    },
    { ...picture, bitrate: Math.min(bitrate, 1e9) },
  )
  await page.reload()
}

/** The layers of video a page is sending right now. */
async function sending(page: Page): Promise<Sent[]> {
  const read = () =>
    page.evaluate(async () => {
      const layers: Sent[] = []
      for (const pc of (window as unknown as { connections: RTCPeerConnection[] }).connections) {
        if (pc.connectionState === 'closed') continue
        for (const s of (await pc.getStats()).values()) {
          if (s.type !== 'outbound-rtp' || s.kind !== 'video' || !s.framesSent) continue
          layers.push({ rid: s.rid, height: s.frameHeight, fps: s.framesPerSecond ?? 0, frames: s.framesSent })
        }
      }
      return layers
    })
  const before = await read()
  await page.waitForTimeout(1000)
  return (await read()).filter((layer) => layer.frames > (before.find((b) => b.rid === layer.rid)?.frames ?? 0))
}

/** Bob watches what Alice shares. `asked` runs once his page has asked for it. */
async function watch(alice: User, bob: User, label: string, choices: string[] = [], asked = () => {}) {
  const room = roomName(label)
  await alice.createRoom(room)
  await bob.pickRoom(room)
  await bob.connected()
  await alice.shareScreen(choices)
  await bob.page.getByRole('button', { name: 'Watch stream' }).click()
  await bob.page.waitForTimeout(500)
  asked()
  await bob.seesVideo()
}

for (const priority of ['Smooth motion', 'Sharp detail']) {
  test(`a shared screen keeps its size on a narrow connection: ${priority}`, async ({ user }) => {
    const [alice, bob] = [await user('Alice'), await user('Bob')]
    await prepare(alice.page, { width: 1280, height: 720, fps: 30 }, 400_000)
    await watch(alice, bob, 'Narrow', [priority])
    // Encoders used to make it smaller within a few seconds.
    await alice.page.waitForTimeout(8000)
    expect((await sending(alice.page)).map((layer) => [layer.rid, layer.height])).toEqual([['f', 720]])
  })
}

test('viewers on a weak connection get fewer frames of the same size', async ({ user }) => {
  const [alice, bob] = [await user('Alice'), await user('Bob')]
  await prepare(alice.page, { width: 1280, height: 720, fps: 60 })
  const wire = await tapWire(bob.page)
  // The server decides who is on one. Here the viewer asks for the lower quality, which has the same effect.
  wire.hold(9)
  await watch(alice, bob, 'Weak', [], () =>
    wire.release((frame) => {
      // ClientFrame.set_views: source 3 is a screen, quality 3 the highest and 1 the lowest.
      const at = frame.indexOf(Buffer.from([2 << 3, 3, 3 << 3, 3]))
      expect(at).toBeGreaterThan(0)
      frame[at + 3] = 1
      return frame
    }),
  )
  const layers = await sending(alice.page)
  expect(layers.map((layer) => [layer.rid, layer.height])).toEqual([['q', 720]])
  expect(layers[0].fps).toBeGreaterThan(5)
  expect(layers[0].fps).toBeLessThan(40)
})

test('sharing at 720p and 120 frames a second', async ({ user }) => {
  const [alice, bob] = [await user('Alice'), await user('Bob')]
  await prepare(alice.page, { width: 320, height: 180, fps: 120 })
  await watch(alice, bob, 'Fast', ['720p (HD)', '120 FPS'])
  const asked = await alice.page.evaluate(() => (window as unknown as { asked: MediaTrackConstraints }).asked)
  expect(asked).toMatchObject({ width: { max: 1280 }, height: { max: 720 }, frameRate: { max: 120 } })
  await expect.poll(async () => (await sending(alice.page))[0]?.fps ?? 0, { timeout: 20_000 }).toBeGreaterThan(70)
})
