// Starts Electron against the Vite dev server (pnpm dev in apps/web).
// DRGN_URL picks another server, e.g. DRGN_URL=http://localhost:8080.
import { spawn } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import electron from 'electron'

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const child = spawn(electron, [root], {
  stdio: 'inherit',
  env: { ...process.env, DRGN_URL: process.env.DRGN_URL ?? 'http://localhost:5173' },
})
child.on('exit', (code) => process.exit(code ?? 0))
