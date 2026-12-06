import { spawn } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'
import { expect, test } from 'vitest'
import { checkProgress } from '../scripts/pr-check-progress.mjs'

const head = 'a'.repeat(40)
const url = 'https://github.com/BraveHeart-tex/Meddies/pull/7'

function run(conclusion: string | null, startedAt = '1') {
  const check = { name: 'Merge check', status: 'COMPLETED', conclusion, startedAt }
  return {
    status: conclusion ? 'COMPLETED' : 'IN_PROGRESS',
    workflowRun: { databaseId: 1 },
    checkRuns: { nodes: conclusion ? [{ ...check, detailsUrl: url, isRequired: true }] : [] },
  }
}
// An app that never reports, as Netlify and Render do on this repository.
const idleApp = { status: 'QUEUED', workflowRun: null, checkRuns: { nodes: [] } }

function pr(suites: object[], overrides: object = {}, oid = head) {
  return {
    state: 'OPEN',
    mergeable: 'MERGEABLE',
    mergeStateStatus: 'CLEAN',
    baseRef: { branchProtectionRule: { requiredStatusCheckContexts: ['Merge check'] } },
    commits: {
      nodes: [{ commit: { oid, status: null, checkSuites: { nodes: [idleApp, ...suites] } } }],
    },
    ...overrides,
  }
}

// The fake serves one state per read, then repeats the last. Its listener emits the same event
// until stopped ("events"), keeps reconnecting ("reconnects"), only connects ("silent") or is
// refused ("refused").
async function wait(states: object[], listener = 'events', args: string[] = [], stop = false) {
  const dir = mkdtempSync(join(tmpdir(), 'meddies-wait-pr-'))
  const log = join(dir, 'log')
  try {
    writeFileSync(join(dir, 'states'), JSON.stringify(states))
    writeFileSync(join(dir, 'git'), `#!/bin/sh\necho ${head}\n`, { mode: 0o755 })
    writeFileSync(
      join(dir, 'gh'),
      `#!/usr/bin/env node
const fs = require('node:fs')
const command = process.argv.slice(2, 4).join(' ')
fs.appendFileSync(${JSON.stringify(log)}, command + ' ' + process.pid + '\\n')
if (command === 'pr view') console.log('${url}')
if (command === 'api graphql') {
  const states = JSON.parse(fs.readFileSync(${JSON.stringify(join(dir, 'states'))}))
  const reads = fs.readFileSync(${JSON.stringify(log)}, 'utf8').match(/api graphql/g).length
  const pullRequest = states[Math.min(reads, states.length) - 1]
  console.log(JSON.stringify({ data: { repository: { pullRequest } } }))
}
if (command === 'event listen') {
  if ('${listener}' === 'refused') process.exit(1)
  console.error('Listening for events.')
  setInterval(() => {
    if ('${listener}' === 'events') console.log('{}')
    if ('${listener}' === 'reconnects') console.error('Listening for events.')
  }, 50)
}
`,
      { mode: 0o755 },
    )
    const child = spawn(process.execPath, ['scripts/wait-pr.mjs', '7', ...args], {
      env: { ...process.env, PATH: dir + delimiter + process.env.PATH },
    })
    let stdout = ''
    let stderr = ''
    child.stdout.on('data', (chunk) => (stdout += chunk))
    child.stderr.on('data', (chunk) => (stderr += chunk))
    const closed = new Promise<number | null>((resolve) => child.on('close', resolve))
    if (stop) {
      await expect
        .poll(() => existsSync(log) && readFileSync(log, 'utf8'), { timeout: 5000 })
        .toContain('api graphql')
      child.kill('SIGTERM')
    }
    const status = await closed
    const calls = readFileSync(log, 'utf8').trim().split('\n')
    const pid = Number(calls.find((call) => call.startsWith('event listen'))?.split(' ')[2])
    await expect.poll(() => alive(pid), { timeout: 5000 }).toBe(false)
    const names = calls.map((call) => call.split(' ').slice(0, 2).join(' '))
    return { status, names, stderr, output: stdout ? JSON.parse(stdout) : null }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

function alive(pid: number) {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

test('reads already finished checks once, after the listener connects', async () => {
  const { status, names, output } = await wait([pr([run('SUCCESS')])], 'silent')

  expect(status).toBe(0)
  expect(names).toEqual(['pr view', 'event listen', 'api graphql'])
  expect(output).toEqual({ result: 'passed', failed: [], url, head, mergeState: 'CLEAN' })
})

test.each([
  ['a run still going beside a finished one', [run('SUCCESS'), run(null)]],
  ['a required check not reported yet', [{ ...run(null), status: 'COMPLETED' }]],
  ['no run yet', []],
])('keeps waiting through repeated events with %s', async (_, suites) => {
  const { status, names } = await wait([pr(suites), pr(suites), pr([run('SUCCESS')])])

  expect(status).toBe(0)
  expect(names.filter((name) => name === 'api graphql')).toHaveLength(3)
})

test.each([
  ['a cancelled run replaced by a green one', ['CANCELLED', 'SUCCESS'], 0],
  ['a green run replaced by a failed one', ['SUCCESS', 'FAILURE'], 1],
])('judges the latest run: %s', async (_, [older, newer], expected) => {
  const suites = [run(newer, '2'), run(older, '1')]

  expect((await wait([pr(suites)], 'silent')).status).toBe(expected)
})

test.each([
  ['failed', pr([run('FAILURE')])],
  ['conflict', pr([], { mergeable: 'CONFLICTING' })],
  ['merged', pr([], { state: 'MERGED' })],
  ['head-changed', pr([run('SUCCESS')], {}, 'b'.repeat(40))],
])('stops with %s', async (result, state) => {
  const { status, output } = await wait([pr([run(null)]), state])

  expect(status).toBe(1)
  expect(output.result).toBe(result)
})

test('rereads after a reconnection, which loses events', async () => {
  expect((await wait([pr([run(null)]), pr([run('SUCCESS')])], 'reconnects')).status).toBe(0)
})

test('still reads the checks when the event stream is refused', async () => {
  expect((await wait([pr([run('SUCCESS')])], 'refused')).status).toBe(0)
})

test('times out with status 8', async () => {
  const { status, output } = await wait([pr([run(null)])], 'silent', ['--timeout', '1'])

  expect(status).toBe(8)
  expect(output.result).toBe('timeout')
})

test('stops its listener when cancelled', async () => {
  expect((await wait([pr([run(null)])], 'silent', [], true)).status).toBe(143)
})

test('reports state changes once on stderr and preserves the single JSON stdout result', async () => {
  const pending = run('SUCCESS')
  pending.status = 'IN_PROGRESS'
  pending.checkRuns.nodes[0] = {
    ...pending.checkRuns.nodes[0]!,
    status: 'IN_PROGRESS',
    conclusion: null,
  }
  const { status, stderr, output } = await wait([
    pr([pending]),
    pr([pending]),
    pr([run('SUCCESS')]),
  ])
  expect(status).toBe(0)
  expect(stderr.trim().split('\n')).toEqual([
    '[wait-pr] Merge check: IN_PROGRESS',
    '[wait-pr] Merge check: SUCCESS',
  ])
  expect(output.result).toBe('passed')
})

test('heartbeat summarizes unchanged checks after 75 seconds without extra API reads', () => {
  let elapsed = 0
  const lines: string[] = []
  const progress = checkProgress({ now: () => elapsed, write: (line: string) => lines.push(line) })
  const suite = run('SUCCESS')
  suite.checkRuns.nodes[0]!.conclusion = null
  suite.checkRuns.nodes[0]!.status = 'IN_PROGRESS'
  const commit = { checkSuites: { nodes: [suite] } }
  progress.update(commit)
  progress.update(commit)
  elapsed = 75_000
  progress.heartbeat()
  expect(lines).toEqual([
    '[wait-pr] Merge check: IN_PROGRESS',
    '[wait-pr] 75s elapsed: 1 in_progress',
  ])
})
