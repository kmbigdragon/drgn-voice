// Builds apps/web/src/media/deep-filter/deep-filter.wasm and puts the model next
// to it. Both are committed, so this only has to run after changing the Rust
// code. Needs git and Rust with the target wasm32-unknown-unknown.
import { spawnSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { gzipSync } from 'node:zlib'

const here = dirname(fileURLToPath(import.meta.url))
const vendor = join(here, '.vendor')
const output = join(here, '../../apps/web/src/media/deep-filter')

// Newer than the last release, whose network library makes no use of
// WebAssembly SIMD.
const REPOSITORY = 'https://github.com/Rikorose/DeepFilterNet'
const COMMIT = '7b14b895fe7fc42cab72b4a4c1e49c982bd6404b'

function run(command, args, options) {
  const result = spawnSync(command, args, { stdio: 'inherit', ...options })
  if (result.error) throw result.error
  if (result.status !== 0) process.exit(result.status ?? 1)
}

const complete = join(vendor, '.complete')
if (!existsSync(complete) || readFileSync(complete, 'utf8') !== COMMIT) {
  rmSync(vendor, { recursive: true, force: true })
  mkdirSync(vendor)
  const git = (...args) => run('git', args, { cwd: vendor })
  git('init', '--quiet')
  git('remote', 'add', 'origin', REPOSITORY)
  git('config', 'core.autocrlf', 'false')
  // The repository holds hundreds of megabytes of other models.
  git('sparse-checkout', 'set', '--no-cone', '/libDF/', '/models/DeepFilterNet3_onnx.tar.gz', '/LICENSE*')
  git('fetch', '--quiet', '--depth', '1', '--filter=blob:none', 'origin', COMMIT)
  git('-c', 'advice.detachedHead=false', 'checkout', '--quiet', COMMIT)
  const file = join(vendor, 'libDF/src/tract.rs')
  let source = readFileSync(file, 'utf8')
  const patch = (from, to) => {
    if (!source.includes(from)) throw new Error(`${file} has no "${from}"`)
    source = source.replaceAll(from, to)
  }
  // The first release of the network library with SIMD renamed one field.
  patch('m.symbol_table.', 'm.symbols.')
  // It also makes up names for new nodes while it optimizes, refuses them when
  // they are taken, and so refuses this model. Nothing looks at the names by
  // then, so numbers do.
  patch('.into_optimized()', '.numbered().into_optimized()')
  source += `
trait Numbered {
    fn numbered(self) -> Self;
}

impl Numbered for TypedModel {
    fn numbered(mut self) -> Self {
        for (i, node) in self.nodes.iter_mut().enumerate() {
            node.name = i.to_string();
        }
        self
    }
}
`
  writeFileSync(file, source)
  writeFileSync(complete, COMMIT)
}

// Panics name the source file they come from. The result is public, so the
// folders of whoever builds it are left out.
const cargoHome = process.env.CARGO_HOME ?? join(homedir(), '.cargo')
const rustFlags = [
  '-Ctarget-feature=+simd128',
  `--remap-path-prefix=${cargoHome}=/cargo`,
  `--remap-path-prefix=${here}=/deep-filter`,
]
run('cargo', ['build', '--release', '--locked', '--target', 'wasm32-unknown-unknown'], {
  cwd: here,
  // Unlike RUSTFLAGS, this one allows spaces in the folders.
  env: { ...process.env, CARGO_ENCODED_RUSTFLAGS: rustFlags.join('\x1f') },
})

const target = process.env.CARGO_TARGET_DIR ?? join(here, 'target')
const wasm = readFileSync(join(target, 'wasm32-unknown-unknown/release/deep_filter_wasm.wasm'))
const model = join(vendor, 'models/DeepFilterNet3_onnx.tar.gz')
if (wasm.includes(homedir())) throw new Error('the filter names the home folder')

// That it compiles does not mean that the network library can use the model.
const module = new WebAssembly.Module(wasm)
const { memory, df_alloc, df_init, df_process } = new WebAssembly.Instance(module, {}).exports
const file = readFileSync(model)
const at = df_alloc(file.length)
new Uint8Array(memory.buffer).set(file, at)
const input = df_init(at, file.length)
if (!input) throw new Error('the filter cannot load its model')
const FRAMES = 300
const samples = Float32Array.from({ length: 480 * FRAMES }, () => 0.05 * (Math.random() * 2 - 1))
const start = performance.now()
for (let i = 0; i < FRAMES; i++) {
  new Float32Array(memory.buffer).set(samples.subarray(i * 480, (i + 1) * 480), input / 4)
  if (!df_process()) throw new Error('the filter does not run')
}
// Speech takes about three times as long.
console.log(`takes ${((performance.now() - start) / FRAMES).toFixed(1)} ms for every 10 ms of noise`)

writeFileSync(join(output, 'deep-filter.wasm'), wasm)
copyFileSync(model, join(output, 'DeepFilterNet3.tar.gz'))
const mib = (size) => `${(size / 1024 / 1024).toFixed(1)} MiB`
console.log(`deep-filter.wasm: ${mib(wasm.length)}, ${mib(gzipSync(wasm).length)} compressed`)
