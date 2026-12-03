import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test } from 'vitest'

test(
  'line-budget reports only enabled files at 380 through 400 counted lines',
  { timeout: 30_000 },
  ({ onTestFinished }) => {
    const sourceDir = mkdtempSync('src/line-budget-fixtures-')
    onTestFinished(() => rmSync(sourceDir, { recursive: true, force: true }))
    const testDir = mkdtempSync('tests/line-budget-fixtures-')
    onTestFinished(() => rmSync(testDir, { recursive: true, force: true }))

    const sourceFiles = [379, 380, 400, 401].map((count) => {
      const file = join(sourceDir, `count-${count}.ts`)
      writeFileSync(
        file,
        '\n// Skipped line\n/* Skipped\n   block */\n' + 'void 0 // Counted line\n'.repeat(count),
      )
      return file
    })
    const testFile = join(testDir, 'count-380.test.ts')
    writeFileSync(testFile, 'void 0\n'.repeat(380))

    const result = spawnSync('pnpm', ['lint:line-budget', ...sourceFiles, testFile], {
      encoding: 'utf8',
      timeout: 25_000,
    })
    if (result.error) throw result.error

    expect(result.status, result.stdout + result.stderr).toBe(0)
    expect(result.stdout.trim().split('\n')).toEqual([
      `${sourceFiles[1]}: 380`,
      `${sourceFiles[2]}: 400`,
      `${testFile}: 380`,
    ])
  },
)
