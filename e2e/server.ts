// Builds and starts the backend for the tests, with an empty database and the
// built web app. Emails go to its log, where the tests read their codes.

import { execFileSync, spawn, type ChildProcess } from 'node:child_process'
import { createSocket } from 'node:dgram'
import { appendFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import path from 'node:path'

const root = path.resolve(import.meta.dirname, '..')
const work = path.join(import.meta.dirname, '.server')
const log = path.join(work, 'server.log')

const port = 8099
export const baseURL = `http://localhost:${port}`

/** The backend repository: next to this one, or wherever DRGN_API_DIR says. */
const api = path.resolve(root, process.env.DRGN_API_DIR ?? '../drgn-voice-api')

let server: ChildProcess | undefined

const isFree = (port: number) =>
  Promise.all([
    new Promise<boolean>((resolve) => {
      const tcp = createServer().once('error', () => resolve(false))
      tcp.listen(port, () => tcp.close(() => resolve(true)))
    }),
    new Promise<boolean>((resolve) => {
      const udp = createSocket('udp6').once('error', () => resolve(false))
      udp.bind(port, () => udp.close(() => resolve(true)))
    }),
  ]).then((free) => free.every(Boolean))

/** A port free for both TCP and UDP. Windows reserves whole ranges, different ones for each. */
async function freePort(): Promise<string> {
  for (;;) {
    const port = 20_000 + Math.floor(Math.random() * 20_000)
    if (await isFree(port)) return String(port)
  }
}

export async function startServer() {
  const web = path.join(root, 'apps/web/dist')
  if (!existsSync(path.join(web, 'index.html'))) throw new Error('Build the web app first: pnpm build')
  if (!existsSync(path.join(api, 'go.mod'))) throw new Error(`No backend at ${api}: check it out there or set DRGN_API_DIR`)
  rmSync(work, { recursive: true, force: true })
  mkdirSync(work, { recursive: true })
  writeFileSync(log, '')
  const binary = path.join(work, process.platform === 'win32' ? 'server.exe' : 'server')
  execFileSync('go', ['build', '-o', binary, './cmd/server'], { cwd: api, stdio: 'inherit' })

  const { PATH, SystemRoot, HOME, USERPROFILE, TEMP } = process.env
  server = spawn(binary, {
    cwd: work,
    env: {
      PATH, SystemRoot, HOME, USERPROFILE, TEMP,
      ADDR: `127.0.0.1:${port}`,
      MEDIA_PORT: await freePort(),
      TURN_PORT: await freePort(),
      PUBLIC_IP: '127.0.0.1',
      DATA_DIR: path.join(work, 'data'),
      WEB_DIR: web,
      // Every test user gets an address of their own, so they do not share rate limits.
      TRUST_PROXY: 'true',
    } as NodeJS.ProcessEnv,
  })
  const failed = new Promise<never>((_, reject) => {
    server!.once('exit', (code) => reject(new Error(`the server exited with ${code}:\n${readFileSync(log, 'utf8')}`)))
  })
  failed.catch(() => {})
  for (const stream of [server.stdout, server.stderr]) stream?.on('data', (data) => appendFileSync(log, data))
  await Promise.race([ready(), failed])
}

async function ready() {
  for (let attempt = 0; attempt < 100; attempt++) {
    if (await fetch(`${baseURL}/healthz`).then((r) => r.ok, () => false)) return
    await new Promise((resolve) => setTimeout(resolve, 100))
  }
  throw new Error('the server did not answer')
}

export function stopServer() {
  server?.removeAllListeners('exit')
  server?.kill()
}

/** The code in the newest email to an address. */
export async function codeFor(email: string): Promise<string> {
  for (let attempt = 0; attempt < 50; attempt++) {
    const mail = readFileSync(log, 'utf8').split('\n').findLast((line) => line.includes(`to=${email}`))
    const code = mail && /: (\d{6})/.exec(mail)?.[1]
    if (code) return code
    await new Promise((resolve) => setTimeout(resolve, 100))
  }
  throw new Error(`no code was sent to ${email}`)
}
