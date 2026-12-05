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

// Regression (#668): Mergify's merge queue draft carries Mergify's own title, so validating it
// failed every queue run. Only Mergify's draft on its queue branch in this repository is exempt.
test('accepts only Mergify merge queue drafts from this repository without validation', () => {
  const repo = { full_name: 'BraveHeart-tex/Meddies' }
  const draft = {
    title: 'merge queue: checking #663 on main (cf20805)',
    body: null,
    draft: true,
    user: { login: 'mergify[bot]', type: 'Bot' },
    head: { ref: 'mergify/merge-queue/349dacb09d', repo },
    base: { ref: 'main', repo },
  }
  const run = (pullRequest: object) =>
    spawnSync(process.execPath, ['scripts/pr-metadata.mjs'], {
      input: JSON.stringify({ pull_request: pullRequest }),
      encoding: 'utf8',
    })
  expect(run(draft).status).toBe(0)

  for (const lookalike of [
    { ...draft, draft: false },
    { ...draft, user: { login: 'someone', type: 'User' } },
    { ...draft, user: { login: 'mergify[bot]', type: 'User' } },
    { ...draft, head: { ...draft.head, ref: 'feature/mergify/merge-queue/x' } },
    { ...draft, head: { ...draft.head, repo: { full_name: 'fork/Meddies' } } },
    { ...draft, head: { ...draft.head, repo: null }, base: { ...draft.base, repo: null } },
  ]) {
    const result = run(lookalike)
    expect(result.status).toBe(1)
    expect(result.stderr).toContain('commitlint')
  }
}, 15_000)
