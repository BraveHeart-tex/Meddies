import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { expect, test } from 'vitest'
import { mergeCheck } from '../scripts/merge-check.mjs'

const jobs = ['eligibility', 'vitest', 'journeys', 'pr-metadata']
const needs = (results: Record<string, string>) =>
  JSON.stringify(
    Object.fromEntries(
      Object.entries(results).map(([job, result]) => [job, { result, outputs: {} }]),
    ),
  )
const allSuccess = Object.fromEntries(jobs.map((job) => [job, 'success']))

test('passes only when every required Verify job succeeded', () => {
  expect(mergeCheck(needs(allSuccess), jobs).ok).toBe(true)
})

// Regression: a skipped required check counts as passing on GitHub, so any unsuccessful job
// result must turn the merge check red rather than letting it pass or skip.
test.each(['failure', 'skipped', 'cancelled'])('fails when a job result is %s', (result) => {
  for (const job of jobs) {
    const check = mergeCheck(needs({ ...allSuccess, [job]: result }), jobs)
    expect(check.ok).toBe(false)
    expect(check.lines).toContain(`${job}: ${result}`)
  }
})

test('fails on a missing job, unreadable input or no named jobs', () => {
  const { journeys: _, ...partial } = allSuccess
  expect(mergeCheck(needs(partial), jobs)).toMatchObject({ ok: false })
  expect(mergeCheck(needs(partial), jobs).lines).toContain('journeys: missing')
  expect(mergeCheck('', jobs).ok).toBe(false)
  expect(mergeCheck(undefined, jobs).ok).toBe(false)
  expect(mergeCheck(needs(allSuccess), []).ok).toBe(false)
})

test('the command exits nonzero unless every job succeeded', () => {
  const run = (results: Record<string, string>) =>
    spawnSync(process.execPath, [resolve('scripts/merge-check.mjs'), ...jobs], {
      env: { ...process.env, NEEDS: needs(results) },
      encoding: 'utf8',
    })
  expect(run(allSuccess).status).toBe(0)
  const failed = run({ ...allSuccess, vitest: 'cancelled' })
  expect(failed.status).toBe(1)
  expect(failed.stderr).toContain('vitest: cancelled')
})

test('Verify gates the merge check on every job and Release on Verify', () => {
  const verify = readFileSync('.github/workflows/verify.yml', 'utf8')
  const declared = [...verify.matchAll(/^ {2}([a-z-]+):$/gm)].map((match) => match[1])
  expect(declared).toEqual([...jobs, 'merge-check'])
  expect(verify).toContain('types: [opened, synchronize, reopened, edited]')
  expect(verify).toMatch(
    /pr-metadata:\n\s+name: PR metadata\n\s+if: github.event_name == 'pull_request'/,
  )
  const job = verify.slice(verify.indexOf('\n  merge-check:'))
  expect(job).toContain(`needs: [${jobs.join(', ')}]`)
  expect(job).toContain("if: always() && github.event_name == 'pull_request'")
  expect(job).toContain(`run: node scripts/merge-check.mjs ${jobs.join(' ')}`)

  const release = readFileSync('.github/workflows/release.yml', 'utf8')
  expect(release).toContain('uses: ./.github/workflows/verify.yml')
  expect(release).toMatch(/needs: verify\n\s+if: needs\.verify\.outputs\.eligible == 'true'\n/)
})

// Evaluates Verify's GitHub expressions against event contexts. GitHub's operators match
// JavaScript's for these expressions; property access on a missing object yields null.
function verifyRouting(github: Record<string, unknown>) {
  const verify = readFileSync('.github/workflows/verify.yml', 'utf8')
  const evaluate = (expression: string) => {
    const js = expression
      .replace(
        /\b(github|needs)((?:\.\w+)+)/g,
        (_, root, path) => root + path.replaceAll('.', '?.'),
      )
      .replaceAll('==', '===')
    return new Function('github', 'needs', 'startsWith', 'always', `return (${js})`)(
      github,
      {},
      (value: unknown, prefix: string) => typeof value === 'string' && value.startsWith(prefix),
      () => true,
    )
  }
  const interpolate = (value: string) =>
    value.replace(/\$\{\{ (.+?) \}\}(?=$|[^}])/g, (_, expression) => String(evaluate(expression)))
  const field = (block: string, key: string) =>
    block.match(new RegExp(`^ +${key}: (.+)$`, 'm'))?.[1]
  const job = (id: string) => verify.split(`\n  ${id}:\n`)[1]!.split(/\n {2}[a-z-]+:\n/)[0]!
  const runs = (id: string) => {
    const condition = field(job(id), 'if')
    if (!condition) return true
    return Boolean(
      condition.startsWith('${{') ? evaluate(condition.slice(4, -3)) : evaluate(condition),
    )
  }
  const concurrency = verify.split('\nconcurrency:\n')[1]!
  return {
    group: interpolate(field(concurrency, 'group')!),
    cancel: interpolate(field(concurrency, 'cancel-in-progress')!),
    eligibility: runs('eligibility'),
    metadata: runs('pr-metadata'),
    mergeCheck: runs('merge-check'),
    mergeCheckName: interpolate(field(job('merge-check'), 'name')!),
  }
}

const repository = 'BraveHeart-tex/Meddies'
const pullRequestEvent = (action: string, overrides: Record<string, unknown> = {}) => {
  const pullRequest = {
    draft: true,
    user: { login: 'mergify[bot]', type: 'Bot' },
    head: { repo: { full_name: repository } },
    ...overrides,
  }
  return {
    event_name: 'pull_request',
    event: { action, pull_request: pullRequest },
    head_ref: 'mergify/merge-queue/349dacb09d',
    ref: 'refs/pull/665/merge',
    repository,
    run_id: '47520303495',
  }
}
const fullRun = {
  group: 'verify-refs/pull/665/merge',
  cancel: 'true',
  eligibility: true,
  metadata: true,
  mergeCheck: true,
  mergeCheckName: 'Merge check',
}

test('ordinary pull requests share one cancelling group per pull request for every action', () => {
  for (const action of ['opened', 'synchronize', 'reopened', 'edited']) {
    expect(
      verifyRouting(
        pullRequestEvent(action, { draft: false, user: { login: 'someone', type: 'User' } }),
      ),
    ).toEqual(fullRun)
  }
})

test('a Mergify queue draft runs full verification in its pull request group', () => {
  for (const action of ['opened', 'synchronize', 'reopened']) {
    expect(verifyRouting(pullRequestEvent(action))).toEqual(fullRun)
  }
})

// Regression (#668): Mergify's description rewrite cancelled the draft's queue run. The edit
// run gets its own group, runs nothing, and never reports a check named `Merge check`.
test('a Mergify queue-draft edit cancels nothing and runs no job', () => {
  expect(verifyRouting(pullRequestEvent('edited'))).toEqual({
    group: 'verify-47520303495',
    cancel: 'true',
    eligibility: false,
    metadata: false,
    mergeCheck: false,
    mergeCheckName: 'Merge check (queue draft edit)',
  })
})

test('edits that only resemble a Mergify queue draft keep full verification', () => {
  const base = pullRequestEvent('edited')
  for (const github of [
    pullRequestEvent('edited', { draft: false }),
    pullRequestEvent('edited', { user: { login: 'someone', type: 'User' } }),
    pullRequestEvent('edited', { head: { repo: { full_name: 'fork/Meddies' } } }),
    { ...base, head_ref: 'feature/mergify/merge-queue/x' },
  ]) {
    expect(verifyRouting(github)).toEqual(fullRun)
  }
})

test('Release calls get a per-run group, run every release job and skip the merge check', () => {
  expect(
    verifyRouting({
      event_name: 'push',
      event: { ref: 'refs/heads/main' },
      ref: 'refs/heads/main',
      repository,
      run_id: '1',
    }),
  ).toEqual({
    group: 'verify-1',
    cancel: 'false',
    eligibility: true,
    metadata: false,
    mergeCheck: false,
    mergeCheckName: 'Merge check',
  })
})
