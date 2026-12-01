import { execFileSync } from 'node:child_process'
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
      ].join('\n'),
    )
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
