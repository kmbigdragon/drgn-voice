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

  async createRoom(name: string, options: { password?: string; limit?: number; encrypted?: boolean } = {}) {
    const { page } = this
    await page.getByRole('button', { name: 'Create room' }).first().click()
    const form = page.getByRole('dialog')
    await form.getByLabel('Room name').fill(name)
    if (options.password) await form.getByRole('textbox', { name: 'Password' }).fill(options.password)
    if (options.limit) await form.getByLabel('People allowed').fill(String(options.limit))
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

  async shareScreen() {
    await this.page.getByRole('navigation').getByRole('button', { name: 'Screen', exact: true }).click()
    await this.page.getByRole('dialog').getByRole('button', { name: 'Choose screen' }).click()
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

export type ContextOptions = { relayOnly?: boolean }

async function openPage(browser: Browser, { relayOnly = false }: ContextOptions): Promise<{ context: BrowserContext; page: Page }> {
  const context = await browser.newContext({
    extraHTTPHeaders: { 'X-Forwarded-For': `10.${process.pid % 250}.${Math.floor(users / 250)}.${users % 250}` },
  })
  await context.addInitScript((relayOnly) => {
    // The fake microphone beeps, which is noise to the voice detection and the noise filter.
    const settings = { state: { inputMode: 'ptt', noiseSuppression: 'off' }, version: 1 }
    if (!localStorage.getItem('drgn-voice-settings')) localStorage.setItem('drgn-voice-settings', JSON.stringify(settings))
    const connections: RTCPeerConnection[] = []
    Object.assign(window, { connections })
    window.RTCPeerConnection = class extends RTCPeerConnection {
      constructor(config: RTCConfiguration = {}) {
        super(relayOnly ? { ...config, iceTransportPolicy: 'relay' } : config)
        connections.push(this)
      }
    }
  }, relayOnly)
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
