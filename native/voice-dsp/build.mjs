// Builds apps/web/src/media/dsp/voice-dsp.wasm. The result is committed, so this only
// has to run after changing the C++ code. Needs Emscripten (emcc) in PATH.
import { createHash } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const vendor = join(here, '.vendor')
const output = join(here, '../../apps/web/src/media/dsp/voice-dsp.wasm')

const RNNOISE_COMMIT = '70f1d256acd4b34a572f999a05c87bf00b67730d'
const MODEL_SHA256 = '0a8755f8e2d834eff6a54714ecc7d75f9932e845df35f8b59bc52a7cfe6e8b37'

function run(command, args, cwd) {
  const result = spawnSync(command, args, { cwd, stdio: 'inherit' })
  if (result.error) throw result.error
  if (result.status !== 0) process.exit(result.status ?? 1)
}

async function unpack(name, url, strip, sha256) {
  const target = join(vendor, name)
  const complete = join(target, '.complete')
  if (existsSync(complete)) return target
  console.log(`Downloading ${url}`)
  const response = await fetch(url)
  if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`)
  const data = Buffer.from(await response.arrayBuffer())
  if (sha256 && createHash('sha256').update(data).digest('hex') !== sha256) {
    throw new Error(`${url}: checksum mismatch`)
  }
  rmSync(target, { recursive: true, force: true })
  mkdirSync(target, { recursive: true })
  writeFileSync(join(target, 'archive.tgz'), data)
  run('tar', ['-xzf', 'archive.tgz', `--strip-components=${strip}`], target)
  writeFileSync(complete, '')
  return target
}

const rnnoise = await unpack(
  'rnnoise',
  `https://codeload.github.com/xiph/rnnoise/tar.gz/${RNNOISE_COMMIT}`,
  1,
)
const model = await unpack(
  'model',
  `https://media.xiph.org/rnnoise/models/rnnoise_data-${MODEL_SHA256}.tar.gz`,
  0,
  MODEL_SHA256,
)

const emcc = process.platform === 'win32' ? 'emcc.exe' : 'emcc'
const includes = ['-I', join(rnnoise, 'include'), '-I', join(rnnoise, 'src'), '-I', join(model, 'src')]
// RNNoise ships AVX2 kernels. Emscripten maps them onto WebAssembly SIMD, which
// runs three times faster than auto-vectorizing the portable C version.
const optimize = ['-O3', '-flto', '-msimd128', '-mavx2', '-DNDEBUG', '-DDISABLE_DEBUG_FLOAT']

const sources = ['denoise', 'rnn', 'pitch', 'kiss_fft', 'celt_lpc', 'nnet', 'nnet_default', 'rnnoise_tables', 'parse_lpcnet_weights']
  .map((name) => join(rnnoise, 'src', `${name}.c`))
  .concat(join(model, 'src', 'rnnoise_data.c'))

const objects = []
for (const [index, source] of sources.entries()) {
  const object = join(vendor, `rnnoise-${index}.o`)
  run(emcc, [...optimize, ...includes, '-w', '-c', source, '-o', object])
  objects.push(object)
}

run(emcc, [
  ...optimize, ...includes, '-std=c++20', '-Wall', '-Wextra', '-fno-exceptions', '-fno-rtti',
  join(here, 'voice_dsp.cpp'), ...objects, '-o', output,
  '--no-entry', '-sSTANDALONE_WASM', '-sFILESYSTEM=0', '-sDEFAULT_TO_CXX', '-sSTACK_SIZE=262144', '-sINITIAL_MEMORY=8MB',
])

const module = new WebAssembly.Module(readFileSync(output))
console.log(`voice-dsp.wasm: ${(statSync(output).size / 1024).toFixed(0)} KiB`)
console.log('imports:', WebAssembly.Module.imports(module).map((i) => `${i.module}.${i.name}`).join(', ') || 'none')
console.log('exports:', WebAssembly.Module.exports(module).map((e) => e.name).join(', '))
