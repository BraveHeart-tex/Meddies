import { execFileSync, spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from 'vitest'

test('the CLI writes the current head and only acceptance criteria in issue order', () => {
  const dir = mkdtempSync(join(tmpdir(), 'meddies-pr-evidence-'))
  try {
    const issueFile = join(dir, 'issue.json')
    const bodyFile = join(dir, 'pr.md')
    const head = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim()
    writeFileSync(
      issueFile,
      JSON.stringify({
        base: 'start-issue baseline',
        issue: {
          number: 42,
          body: [
            '## What to build',
            '- [ ] Earlier task - Evidence: ignore this',
            '## Acceptance criteria',
            '- [ ] Show the dose - Evidence: component test',
            '- [x] Keep `A | B` visible - Evidence: inspect A | B',
            '## Current state',
            '- [ ] Later task - Evidence: ignore this too',
          ].join('\r\n'),
        },
      }),
    )

    execFileSync(process.execPath, ['scripts/generate-pr-evidence.mjs', issueFile, bodyFile])

    expect(readFileSync(bodyFile, 'utf8')).toBe(
      [
        'Complete Meddies issue: #42',
        '',
        '## Evidence',
        '',
        `Head commit: ${head}`,
        '',
        '| Acceptance criterion | Evidence | Result |',
        '| --- | --- | --- |',
        '| Show the dose | component test | TODO |',
        '| Keep `A \\| B` visible | inspect A \\| B | TODO |',
        '',
        'Local checks: TODO',
        'Journeys: TODO',
        'Visual/manual checks: TODO',
        'Limitations: TODO',
        "CI: See this PR's checks for the head above; handoff requires a green Merge check.",
        '',
      ].join('\n'),
    )
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

function validate(change: (body: string) => string, title = 'ci(#42): improve verification') {
  const dir = mkdtempSync(join(tmpdir(), 'meddies-pr-evidence-validation-'))
  try {
    const issue = join(dir, 'issue.json')
    const body = join(dir, 'pr.md')
    writeFileSync(
      issue,
      JSON.stringify({
        issue: {
          number: 42,
          body: '## Acceptance criteria\n- [ ] Show the dose - Evidence: component test\n',
        },
      }),
    )
    execFileSync(process.execPath, ['scripts/generate-pr-evidence.mjs', issue, body])
    writeFileSync(body, change(readFileSync(body, 'utf8').replaceAll('TODO', 'Passed')))
    return spawnSync(
      process.execPath,
      ['scripts/generate-pr-evidence.mjs', '--validate', issue, body, title],
      { encoding: 'utf8' },
    )
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

test('validates complete evidence and final CI wording before a PR exists', () => {
  const result = validate((body) => body.replaceAll('\n', '\r\n'))
  expect(result.status, result.stderr).toBe(0)
  expect(result.stdout).toContain('validated before creation')
})

test('accepts a final checks URL instead of the static checks-panel wording', () => {
  const result = validate((body) =>
    body.replace(/^CI: .+$/m, 'CI: https://github.com/BraveHeart-tex/Meddies/actions/runs/123'),
  )
  expect(result.status, result.stderr).toBe(0)
})

test.each([
  ['unfinished result', (body: string) => body.replace('| Passed |', '| TODO |'), 'TODO'],
  ['empty result', (body: string) => body.replace('| Passed |', '|  |'), 'criterion result'],
  [
    'missing criterion',
    (body: string) => body.replace(/^\| Show the dose.+\n/m, ''),
    'criterion result',
  ],
  [
    'old head',
    (body: string) => body.replace(/^Head commit: .+$/m, 'Head commit: old'),
    'current HEAD',
  ],
  [
    'missing evidence',
    (body: string) => body.replace('## Evidence', '## Proof'),
    'Missing ## Evidence',
  ],
  [
    'missing declaration',
    (body: string) => body.replace('Complete Meddies issue: #42', ''),
    'declaration',
  ],
  [
    'empty local checks',
    (body: string) => body.replace('Local checks: Passed', 'Local checks: '),
    'Local checks',
  ],
  [
    'pending CI URL',
    (body: string) => body.replace(/^CI: .+$/m, 'CI: pending URL'),
    'checks-panel',
  ],
])('rejects %s before creation', (_, change, diagnostic) => {
  const result = validate(change)
  expect(result.status).toBe(1)
  expect(result.stderr).toContain(diagnostic)
})

test('validates the exact PR title along with the evidence before creation', () => {
  const result = validate((body) => body, 'invalid title')
  expect(result.status).toBe(1)
  expect(result.stderr).toContain('commitlint')
})
