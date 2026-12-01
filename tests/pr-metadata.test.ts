import { spawnSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { expect, test } from 'vitest'

const require = createRequire(import.meta.url)
const validTitle = 'ci(#558): validate pull request metadata'

function checkMetadata(title: string, body: string | null = null) {
  return spawnSync(process.execPath, ['scripts/pr-metadata.mjs'], {
    input: JSON.stringify({ pull_request: { title, body } }),
    encoding: 'utf8',
  })
}

test('validates pull request titles against commitlint and the 92-character squash limit', () => {
  const longestTitle = `ci(#558): ${'a'.repeat(82)}`
  expect(checkMetadata(validTitle).status).toBe(0)
  expect(checkMetadata(longestTitle).status).toBe(0)

  for (const title of ['ci(ci): validate metadata', 'v1.2.3']) {
    const result = checkMetadata(title)
    expect(result.status).toBe(1)
    expect(result.stderr).toContain('commitlint')
  }

  const tooLong = `${longestTitle}a`
  const commitlint = spawnSync(process.execPath, [require('@commitlint/cli')], {
    input: `${tooLong}\n`,
    encoding: 'utf8',
  })
  expect(commitlint.status).toBe(0)
  const result = checkMetadata(tooLong)
  expect(result.status).toBe(1)
  expect(result.stderr).toContain('92 characters')
}, 15_000)

test('rejects standalone attribution lines and accepts inline quoted examples', () => {
  const description = [
    'Complete Meddies issue: #558',
    '',
    '## Evidence',
    '',
    'The fixtures cover "Co-Authored-By: Example <example@example.com>".',
    'They also cover "🤖 Generated with Example".',
  ].join('\n')

  expect(checkMetadata(validTitle, description).status).toBe(0)

  for (const footer of [
    'Co-Authored-By: Example <example@example.com>',
    'Generated with Example',
    '🤖 Generated with [Example](https://example.com)',
  ]) {
    const result = checkMetadata(validTitle, `${description}\r\n\r\n${footer}\r\n`)
    expect(result.status).toBe(1)
    expect(result.stderr).toContain('standalone attribution')
  }
}, 15_000)
