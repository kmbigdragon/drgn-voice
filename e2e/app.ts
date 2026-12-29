// What the tests do over and over: users with an account, rooms, and a look
// at the media that really arrives.

import { test as base, expect, type Browser, type BrowserContext, type Page } from '@playwright/test'
import { codeFor } from './server.ts'

export { expect }
export const PASSWORD = 'Str0ng!pass'

let users = 0
const unique = () => `${process.pid}-${Date.now()}-${++users}`

/** Received media of one kind, over all connections of a page. */
export type Received = { bytes: number; frames: number; energy: number; codecs: string[] }

export class User {
  readonly page: Page
  readonly name: string
  readonly email: string

  constructor(page: Page, name: string, email: string) {
    this.page = page
    this.name = name
    this.email = email
  }

  async createRoom(name: string, options: { password?: string; limit?: number; encrypted?: boolean; hidden?: boolean } = {}) {
    const { page } = this
    await page.getByRole('button', { name: 'Create room' }).first().click()
    const form = page.getByRole('dialog')
    await form.getByLabel('Room name').fill(name)
    if (options.password) await form.getByRole('textbox', { name: 'Password' }).fill(options.password)
    if (options.limit) await form.getByLabel('People allowed').fill(String(options.limit))
    if (options.hidden) await form.getByRole('switch', { name: 'Hidden room' }).check({ force: true })
    if (options.encrypted) await form.getByRole('switch', { name: 'End-to-end encryption' }).check({ force: true })
    await form.getByRole('button', { name: 'Create and join' }).click()
    await this.connected()
  }

  /** Picks a room in the sidebar. */
  async pickRoom(name: string) {
    await this.page.getByRole('navigation').getByRole('button', { name }).click()
  }

  connected() {
    return expect(this.page.getByText('Voice connected')).toBeVisible({ timeout: 20_000 })
  }

  /** Shares the screen, after picking the given options by their label. */
  async shareScreen(choices: (string | RegExp)[] = []) {
    await this.page.getByRole('navigation').getByRole('button', { name: 'Screen', exact: true }).click()
    const form = this.page.getByRole('dialog')
    for (const choice of choices) await form.getByText(choice, { exact: true }).click()
    await form.getByRole('button', { name: 'Choose screen' }).click()
    await expect(this.page.getByText('You are sharing your screen')).toBeVisible()
  }

  async openSettings(tab: string) {
    await this.page.getByRole('navigation').getByRole('button', { name: 'Settings' }).click()
    await this.page.getByRole('tab', { name: tab }).click()
  }

  async received(kind: 'audio' | 'video'): Promise<Received> {
    return this.page.evaluate(async (kind) => {
      const total = { bytes: 0, frames: 0, energy: 0, codecs: [] as string[] }
      for (const pc of (window as unknown as { connections: RTCPeerConnection[] }).connections) {
        if (pc.connectionState === 'closed') continue
        const report = await pc.getStats()
        for (const s of report.values()) {
          if (s.type !== 'inbound-rtp' || s.kind !== kind) continue
          total.bytes += s.bytesReceived
          total.frames += s.framesDecoded ?? 0
          total.energy += s.totalAudioEnergy ?? 0
          const codec = report.get(s.codecId)?.mimeType
          if (s.bytesReceived && codec) total.codecs.push(codec)
        }
      }
      return total
    }, kind)
  }

  /** Waits until more video frames arrive and can be decoded. */
  async seesVideo() {
    const before = (await this.received('video')).frames
    await expect.poll(async () => (await this.received('video')).frames, { timeout: 25_000 }).toBeGreaterThan(before + 10)
  }

  /** Waits until nothing but voices gets through. */
  voiceOnly() {
    return expect(this.page.getByText('Voice only', { exact: true })).toBeVisible({ timeout: 20_000 })
  }

  /** Waits until a voice can be heard on the page itself, whichever way it came. */
  async playsVoice() {
    await expect
      .poll(
        () =>
          this.page.evaluate(async () => {
            const context = new AudioContext()
            const analyser = context.createAnalyser()
            for (const { srcObject } of document.querySelectorAll('audio')) {
              if (srcObject) context.createMediaStreamSource(srcObject as MediaStream).connect(analyser)
            }
            let loudest = 0
            const samples = new Float32Array(analyser.fftSize)
            for (const end = performance.now() + 1500; performance.now() < end; ) {
              await new Promise((resolve) => setTimeout(resolve, 20))
              analyser.getFloatTimeDomainData(samples)
              loudest = Math.max(loudest, ...samples)
            }
            await context.close()
            return loudest
          }),
        { timeout: 25_000 },
      )
      .toBeGreaterThan(0.02)
  }

  /** Holds the push-to-talk key from now on. The fake microphone beeps once a second. */
  async talk() {
    await this.page.keyboard.down('KeyV')
  }

  /** Waits until sound arrives. */
  async hears() {
    const before = (await this.received('audio')).energy
    await expect.poll(async () => (await this.received('audio')).energy, { timeout: 25_000 }).toBeGreaterThan(before + 0.0005)
  }
}

/** Frames of the wire protocol by their field number, for tests that hold some back or make up others. */
export type Wire = {
  /** Numbers of the messages the page has sent. */
  sent: number[]
  /** Holds back what the page sends under this number. */
  hold: (field: number) => void
  /** Lets it through again, starting with the last message held back, or a changed one. */
  release: (change?: (frame: Buffer) => Buffer) => void
  /** Hands the page a message as if the server had sent it. */
  pretend: (field: number, body: number[]) => void
  /** Ends the connection, as a restart of the server would. The page makes a new one. */
  drop: () => void
}

/** Stands between a page and the server. The page is loaded anew. */
export async function tapWire(page: Page): Promise<Wire> {
  // Every field of a frame that matters here is a message shorter than 128 bytes, or only its number is read.
  const tag = (field: number) => (field < 16 ? [(field << 3) | 2] : [((field << 3) & 0x7f) | 2 | 0x80, field >> 4])
  const fieldOf = (frame: Buffer) => {
    // Requests start with their id.
    let at = 0
    if (frame[0] === 1 << 3) for (at = 2; frame[at - 1] & 0x80; ) at++
    return frame[at] & 0x80 ? ((frame[at] & 0x7f) >> 3) | (frame[at + 1] << 4) : frame[at] >> 3
  }
  let holding = 0
  let held: Buffer | null = null
  let toServer: (frame: Buffer) => void = () => {}
  let toPage: (frame: Buffer) => void = () => {}
  let drop = () => {}
  const sent: number[] = []
  await page.routeWebSocket(/^ws:/, (socket) => {
    const server = socket.connectToServer()
    toServer = (frame) => server.send(frame)
    toPage = (frame) => socket.send(frame)
    drop = () => void Promise.all([server.close(), socket.close()])
    socket.onMessage((message) => {
      const frame = Buffer.from(message)
      const field = fieldOf(frame)
      sent.push(field)
      if (field === holding) held = frame
      else server.send(message)
    })
  })
  await page.reload()
  return {
    sent,
    hold: (field) => (holding = field),
    release: (change = (frame) => frame) => {
      holding = 0
      if (held) toServer(change(held))
      held = null
    },
    pretend: (field, body) => toPage(Buffer.from([...tag(field), body.length, ...body])),
    drop: () => drop(),
  }
}

export type ContextOptions = {
  /** Media only gets out over a TURN relay. */
  relayOnly?: boolean
  /** Media does not get out at all, until the page's `mediaBlocked` is set to false. */
  mediaBlocked?: boolean
}

async function openPage(browser: Browser, { relayOnly = false, mediaBlocked = false }: ContextOptions): Promise<{ context: BrowserContext; page: Page }> {
  const context = await browser.newContext({
    extraHTTPHeaders: { 'X-Forwarded-For': `10.${process.pid % 250}.${Math.floor(users / 250)}.${users % 250}` },
  })
  await context.addInitScript(({ relayOnly, mediaBlocked }) => {
    // The fake microphone beeps, which is noise to the voice detection and the noise filter.
    const settings = { state: { inputMode: 'ptt', noiseSuppression: 'off' }, version: 1 }
    if (!localStorage.getItem('drgn-voice-settings')) localStorage.setItem('drgn-voice-settings', JSON.stringify(settings))
    const connections: RTCPeerConnection[] = []
    const state = Object.assign(window, { connections, mediaBlocked })
    window.RTCPeerConnection = class extends RTCPeerConnection {
      constructor(config: RTCConfiguration = {}) {
        const relay = { ...config, iceTransportPolicy: 'relay' as const }
        super(state.mediaBlocked ? { ...relay, iceServers: [] } : relayOnly ? relay : config)
        connections.push(this)
      }
    }
  }, { relayOnly, mediaBlocked })
  return { context, page: await context.newPage() }
}

type Fixtures = {
  /** A page of a new visitor, who has no account. */
  visitor: (options?: ContextOptions) => Promise<Page>
  /** A new user, signed in and looking at the lobby. */
  user: (label: string, options?: ContextOptions & { path?: string }) => Promise<User>
}

export const test = base.extend<Fixtures>({
  visitor: async ({ browser }, provide) => {
    const contexts: BrowserContext[] = []
    await provide(async (options = {}) => {
      users++
      const { context, page } = await openPage(browser, options)
      contexts.push(context)
      return page
    })
    await Promise.all(contexts.map((context) => context.close()))
  },
  user: async ({ visitor }, provide) => {
    await provide(async (label, { path = '/app', ...options } = {}) => {
      const page = await visitor(options)
      // Every test sees the rooms of all others, so names must differ.
      const name = `${label}${process.pid}x${users}`
      const email = `${name.toLowerCase()}@example.com`
      const headers = { 'Accept-Language': 'en' }
      const register = await page.request.post('/api/auth/register', { headers, data: { email, username: name, password: PASSWORD } })
      expect(register.ok()).toBe(true)
      const verify = await page.request.post('/api/auth/verify', { data: { email, code: await codeFor(email) } })
      expect(verify.ok()).toBe(true)
      await page.goto(path)
      await expect(page.getByText(`Hello, ${name}`)).toBeVisible()
      return new User(page, name, email)
    })
  },
})

/** A name no other test uses: all of them see the same list of rooms. */
export const roomName = (label: string) => `${label} ${unique()}`
