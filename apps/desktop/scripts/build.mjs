// Bundles the main process and preload into out/, next to the static files.
// The server address is fixed here, from DRGN_SERVER in the environment or in
// apps/desktop/.env, so the app opens straight onto it. DRGN_SIGNED=true says
// that the app is going to be signed.
import { build } from 'esbuild'
import { spawnSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, readdirSync, rmSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const out = path.join(root, 'out')
const production = process.env.NODE_ENV === 'production'

if (existsSync(path.join(root, '.env'))) process.loadEnvFile(path.join(root, '.env'))
let server
try {
  const url = new URL(process.env.DRGN_SERVER ?? '')
  if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new Error()
  server = url.origin
} catch {
  console.error('DRGN_SERVER is missing or not an http(s) URL. Set it in apps/desktop/.env (see .env.example).')
  process.exit(1)
}
console.log(`server: ${server}`)

rmSync(out, { recursive: true, force: true })
mkdirSync(out, { recursive: true })

const common = {
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'node22',
  sourcemap: production ? false : 'inline',
  minify: production,
  logLevel: 'info',
  // uiohook-napi loads a native binary and must stay a real package.
  external: ['electron', 'uiohook-napi'],
  define: {
    __DRGN_SERVER__: JSON.stringify(server),
    __DRGN_SIGNED__: JSON.stringify(process.env.DRGN_SIGNED === 'true'),
  },
}

await build({ ...common, entryPoints: [path.join(root, 'src/main.ts')], outfile: path.join(out, 'main.cjs') })
// A sandboxed preload may only require('electron'), so everything else is inlined.
await build({ ...common, entryPoints: [path.join(root, 'src/preload.ts')], outfile: path.join(out, 'preload.cjs') })

for (const dir of ['static', 'build']) {
  for (const name of readdirSync(path.join(root, dir))) {
    if (/\.(html|png)$/.test(name) && name !== 'icon-1024.png') copyFileSync(path.join(root, dir, name), path.join(out, name))
  }
}

if (process.platform === 'win32') {
  const headers = path.join(root, 'node_modules/node-api-headers/include')
  const script = path.join(root, '../../native/screen-capture/build.mjs')
  const { status } = spawnSync(process.execPath, [script, path.join(out, 'screen-capture.node'), headers], { stdio: 'inherit' })
  if (status !== 0) {
    console.warn('The screen capture module was not built; the app will use the browser engine to capture screens.')
    // A release must not go out without it unnoticed.
    if (process.env.CI) process.exit(1)
  }
}
