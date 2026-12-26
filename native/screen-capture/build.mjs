// Compiles the Windows screen capture module with MinGW-w64, which GitHub's
// Windows machines have installed (elsewhere: MSYS2, package
// mingw-w64-ucrt-x86_64-gcc). It has no other dependencies.
//
//   node native/screen-capture/build.mjs <output file> <node-api-headers dir>
import { spawnSync } from 'node:child_process'
import path from 'node:path'

const [output, headers] = process.argv.slice(2)
const source = path.join(import.meta.dirname, 'screen_capture.cpp')

const { error, status } = spawnSync(
  process.env.CXX ?? 'g++',
  [
    '-std=c++20', '-O2', '-Wall', '-Wextra', '-shared', '-static', '-s',
    '-isystem', headers,
    source, '-o', output,
    '-ld3d11', '-ldxgi', '-ld3dcompiler_47', '-ldxguid', '-luuid',
  ],
  { stdio: 'inherit' },
)
if (error) console.error(`Cannot run the C++ compiler: ${error.message}`)
process.exit(status ?? 1)
