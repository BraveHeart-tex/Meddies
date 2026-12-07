import { spawnSync } from 'node:child_process'
import { relative } from 'node:path'

const files = process.argv.slice(2)
// Route guards discover API routes dynamically, outside Vitest's import graph.
if (
  files.some((file) => /^src\/app\/api\/(?:.*\/)?route\.ts$/.test(relative(process.cwd(), file)))
) {
  const guards = 'tests/route-guards.test.ts'
  if (!files.some((file) => relative(process.cwd(), file) === guards)) files.push(guards)
}

const result = spawnSync(
  'vitest',
  [
    'related',
    '--run',
    ...['unit', 'lint-rules', 'component', 'tooling'].flatMap((name) => ['--project', name]),
    ...files,
  ],
  { stdio: 'inherit' },
)
if (result.error) throw result.error
if (result.signal) console.error(`Vitest terminated by ${result.signal}`)
process.exitCode = result.status ?? 1
