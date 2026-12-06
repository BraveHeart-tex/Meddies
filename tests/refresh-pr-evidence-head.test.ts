import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'
import { expect, test } from 'vitest'

const head = '0123456789abcdef0123456789abcdef01234567'
const url = 'https://github.com/BraveHeart-tex/Meddies/pull/7'

function refresh(body: string) {
  const dir = mkdtempSync(join(tmpdir(), 'meddies-refresh-pr-'))
  try {
    const pr = JSON.stringify({ body, headRefOid: head, state: 'OPEN', url })
    writeFileSync(
      join(dir, 'gh'),
      `#!/usr/bin/env node
const fs = require('node:fs')
const args = process.argv.slice(2).join(' ')
if (args === 'pr view 7 --json body,headRefOid,state,url') {
  process.stdout.write(process.env.PR_FIXTURE)
} else if (args === 'pr edit ${url} --body-file -') {
  process.stdout.write(fs.readFileSync(0))
} else {
  throw new Error('Unexpected gh args: ' + args)
}
`,
      { mode: 0o755 },
    )
    const result = spawnSync(process.execPath, ['scripts/refresh-pr-evidence-head.mjs', '7'], {
      encoding: 'utf8',
      env: { ...process.env, PATH: dir + delimiter + process.env.PATH, PR_FIXTURE: pr },
    })
    if (result.error) throw result.error
    return result
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

test('refreshes only the Evidence head value using the head read from GitHub', () => {
  const before = 'Résumé  \r\nHead commit: a1b2c3d\r\n\r\n## Evidence\n\n'
  const after = '  \r\n- [Proof](https://example.com)\n\n## Notes\nHead commit: a1b2c3d\r\n\n'
  const { status, stdout, stderr } = refresh(before + 'Head commit: a1b2c3d' + after)

  expect(status, stderr).toBe(0)
  expect(stdout).toBe(before + 'Head commit: ' + head + after)
})

test.each([
  ['missing', '## Evidence\n- Proof\n\n## Notes\nHead commit: a1b2c3d', 0],
  ['duplicate', '## Evidence\nHead commit: a1b2c3d\nHead commit: f5e6d7c', 2],
])('leaves the body untouched when the Evidence head line is %s', (_, body, count) => {
  const { status, stdout, stderr } = refresh(body)

  expect(status).toBe(1)
  expect(stdout).toBe('')
  expect(stderr).toContain(`expected one Head commit: line in ## Evidence, found ${count}`)
})

test('does not emit a redundant edited event when evidence already names the pushed head', () => {
  const { status, stdout, stderr } = refresh(`## Evidence\n\nHead commit: ${head}\n`)
  expect(status, stderr).toBe(0)
  expect(stdout).toBe('')
})
