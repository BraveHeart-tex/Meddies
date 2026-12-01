import { spawnSync } from 'node:child_process'
import { expect, test } from 'vitest'

function lint(message: string) {
  const result = spawnSync('pnpm', ['exec', 'commitlint'], {
    input: message,
    encoding: 'utf8',
    timeout: 5_000,
  })
  if (result.error) throw result.error
  return { status: result.status, output: result.stdout + result.stderr }
}

const header = 'fix(#557): validate commit messages'

test.each([
  `${header}\n\nCo-authored-by: Fixture <fixture@example.com>`,
  `${header}\n\nSigned-off-by: Fixture <fixture@example.com>`,
  `${header}\n\nReviewed-by: Fixture <fixture@example.com>`,
  `${header}\n\nGenerated with Example Tool`,
  `${header}\n\n🤖 Generated with [Example Tool](https://example.com)`,
  'chore(#557): 1.2.3\n\nSigned-off-by: Fixture <fixture@example.com>',
])('commitlint rejects a trailer or attribution footer in %j', (message) => {
  const { status, output } = lint(message)
  expect(status, output).toBe(1)
  expect(output).toContain('[no-trailers]')
})

test('commitlint accepts ordinary body prose that mentions attribution and contains a label', () => {
  const { status, output } = lint(
    [
      header,
      '',
      'Context: local commit validation.',
      '',
      'The phrase "Generated with Example Tool" appears here as prose.',
    ].join('\n'),
  )

  expect(status, output).toBe(0)
})
