// Type-checks the plugin against the haraka it is installed with. The test in test/types uses the video call provider
// interface, which haraka first exports in 4.0.0-alpha.18; with an older haraka there is nothing to check against,
// so that one file is skipped and the plugin's own definitions are still checked.
import { spawnSync } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import * as core from 'haraka/core'

// `tsc` is `tsc.cmd` on Windows, which spawnSync cannot start without a shell; typescript exports no bin path
const tscDir = path.dirname(
  fileURLToPath(import.meta.resolve('typescript/package.json')),
)
const tsc = path.join(tscDir, 'bin', 'tsc')

const hasSeam = typeof core.videoProviderRef === 'object'
if (!hasSeam)
  console.log(
    'skip: test/types/index.test-d.ts (haraka does not export the video call provider interface yet; needs 4.0.0-alpha.18)',
  )
const project = hasSeam
  ? 'test/types/tsconfig.json'
  : 'test/types/plugin-only.json'
const r = spawnSync(process.execPath, [tsc, '-p', project], {
  stdio: 'inherit',
})
if (r.error) throw r.error
process.exit(r.status ?? 1)
