import { spawnSync } from 'node:child_process'
import {
  chmodSync,
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { expect, test, type TestContext } from 'vitest'
import manifest from '../package.json'

function runner(t: TestContext) {
  const cwd = mkdtempSync(join(tmpdir(), 'meddies-test-related-'))
  t.onTestFinished(() => rmSync(cwd, { recursive: true, force: true }))
  const bin = join(cwd, 'node_modules/.bin')
  mkdirSync(bin, { recursive: true })
  mkdirSync(join(cwd, 'scripts'))
  copyFileSync(resolve('scripts/test-related.mjs'), join(cwd, 'scripts/test-related.mjs'))
  writeFileSync(
    join(cwd, 'package.json'),
    JSON.stringify({
      packageManager: manifest.packageManager,
      scripts: { 'test:related': manifest.scripts['test:related'] },
    }),
  )
  writeFileSync(
    join(bin, 'vitest'),
    `#!/usr/bin/env node
const fs = require('node:fs')
fs.writeFileSync('vitest-args.json', JSON.stringify(process.argv.slice(2)))
process.exit(Number(process.env.TEST_RELATED_EXIT ?? 0))
`,
  )
  chmodSync(join(bin, 'vitest'), 0o755)
  const run = (files: string[], exit = 0) => {
    const result = spawnSync('pnpm', ['test:related', ...files], {
      cwd,
      encoding: 'utf8',
      env: { ...process.env, TEST_RELATED_EXIT: String(exit) },
      timeout: 10_000,
    })
    if (result.error) throw result.error
    return {
      ...result,
      args: JSON.parse(readFileSync(join(cwd, 'vitest-args.json'), 'utf8')) as string[],
    }
  }
  return { cwd, run }
}

for (const input of [
  'src/app/api/session/route.ts',
  './src/app/api/schedules/edit/route.ts',
  'absolute',
]) {
  test(`test:related selects route guards for API route ${input}`, (t) => {
    const { cwd, run } = runner(t)
    const file = input === 'absolute' ? join(cwd, 'src/app/api/medicines/route.ts') : input
    const result = run([file, 'src/features/example.ts'])
    expect(result.status, result.stderr).toBe(0)
    expect(result.args).toEqual([
      'related',
      '--run',
      '--project',
      'unit',
      '--project',
      'lint-rules',
      '--project',
      'component',
      '--project',
      'tooling',
      file,
      'src/features/example.ts',
      'tests/route-guards.test.ts',
    ])
  })
}

test('test:related preserves ordinary selection, deduplicates guards and returns failures', (t) => {
  const { run } = runner(t)
  const files = [
    'src/app/api/session/helpers.ts',
    'src/app/session/route.ts',
    'src/app/api/page.tsx',
  ]
  const ordinary = run(files)
  expect(ordinary.status, ordinary.stderr).toBe(0)
  expect(ordinary.args.slice(-files.length)).toEqual(files)
  expect(ordinary.args).not.toContain('tests/route-guards.test.ts')

  const failed = run(['src/app/api/session/route.ts', 'tests/route-guards.test.ts'], 7)
  expect(failed.status).toBe(7)
  expect(failed.args.filter((file) => file === 'tests/route-guards.test.ts')).toHaveLength(1)
})
