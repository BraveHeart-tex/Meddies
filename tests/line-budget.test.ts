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

    const sourceFiles = [379, 380, 400].map((count) => {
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

test(
  'line-budget reports every file over 400 counted lines and fails',
  { timeout: 30_000 },
  (t) => {
    const sourceDir = mkdtempSync('src/line-budget-fixtures-')
    t.onTestFinished(() => rmSync(sourceDir, { recursive: true, force: true }))
    const files = [401, 425].map((count) => {
      const file = join(sourceDir, `count-${count}.ts`)
      writeFileSync(file, '\n// Skipped line\n' + 'void 0\n'.repeat(count))
      return file
    })
    const result = spawnSync(process.execPath, ['scripts/line-budget.mjs', ...files], {
      encoding: 'utf8',
      timeout: 25_000,
    })
    if (result.error) throw result.error

    expect(result.status, result.stdout + result.stderr).toBe(1)
    expect(result.stdout.trim().split('\n')).toEqual([
      `${files[0]}: 401 (1 over 400-line limit)`,
      `${files[1]}: 425 (25 over 400-line limit)`,
    ])
  },
)
