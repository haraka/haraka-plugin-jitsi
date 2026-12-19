// Type-checks the plugin against the haraka it is installed with. The test in test/types uses the video call provider
// interface, which haraka first exports in 4.0.0-alpha.18; with an older haraka there is nothing to check against,
// so that one file is skipped and the plugin's own definitions are still checked.
import { spawnSync } from 'node:child_process'
import * as core from 'haraka/core'

const hasSeam = typeof core.videoProviderRef === 'object'
if (!hasSeam)
  console.log(
    'skip: test/types/index.test-d.ts (haraka does not export the video call provider interface yet; needs 4.0.0-alpha.18)',
  )
const r = spawnSync(
  'tsc',
  ['-p', hasSeam ? 'test/types/tsconfig.json' : 'test/types/plugin-only.json'],
  { stdio: 'inherit' },
)
process.exit(r.status ?? 1)
