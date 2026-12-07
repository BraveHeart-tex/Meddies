import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, join, resolve } from 'node:path'
import { expect, test } from 'vitest'
import { mergeCheck } from '../scripts/merge-check.mjs'
import { codeCheckState } from '../scripts/wait-code-checks.mjs'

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

test('metadata edits cannot trigger or cancel code verification', () => {
  const verify = readFileSync('.github/workflows/verify.yml', 'utf8')
  const metadata = readFileSync('.github/workflows/pr-metadata.yml', 'utf8')
  const actions = (workflow: string) => workflow.match(/types: \[([^\]]+)\]/)![1]!.split(', ')
  const group = (workflow: string) => workflow.match(/group: (.+)/)![1]!
  expect(actions(verify)).toEqual(['opened', 'synchronize', 'reopened'])
  expect(actions(metadata)).toEqual(['opened', 'synchronize', 'reopened', 'edited'])
  expect(group(metadata)).toContain('pr-metadata-${{')
  expect(group(verify)).toContain('verify-')
  expect(group(verify)).not.toContain('pr-metadata-')
  expect(metadata).not.toMatch(/pnpm (lint|typecheck|build|test)/)
  expect(metadata).toContain('needs: pr-metadata')
  expect(metadata).toContain("if: always() && github.event_name == 'pull_request'")
  expect(metadata).toContain('node scripts/merge-check.mjs pr-metadata')
  expect(metadata).toContain('node scripts/wait-code-checks.mjs')
  expect(metadata).toContain('PR_HEAD: ${{ github.event.pull_request.head.sha }}')
  expect(metadata).toContain('actions: read')
  expect(readFileSync('.github/workflows/release.yml', 'utf8')).toContain(
    'uses: ./.github/workflows/verify.yml',
  )
})

const repository = 'BraveHeart-tex/Meddies'
const head = 'a'.repeat(40)
const expected = { head, branch: 'feature', repository }
const codeRun = {
  id: 2,
  head_sha: head,
  head_branch: 'feature',
  head_repository: { full_name: repository },
  event: 'pull_request',
  status: 'completed',
  conclusion: 'success',
}
const shards = ['Vitest 1/2', 'Vitest 2/2']
const codeJobs = ['Release eligibility', ...shards, 'Static checks', 'Journeys'].map((name) => ({
  name,
  status: 'completed',
  conclusion: 'success',
}))

test('the aggregate CLI reads Verify runs for the exact head and requires their jobs', () => {
  const dir = mkdtempSync(join(tmpdir(), 'meddies-code-checks-'))
  try {
    writeFileSync(
      join(dir, 'gh'),
      `#!/usr/bin/env node
const path = process.argv[3]
if (path === 'repos/${repository}/actions/workflows/verify.yml/runs?event=pull_request&head_sha=${head}&per_page=100') {
  console.log(JSON.stringify({ workflow_runs: ${JSON.stringify([codeRun])} }))
} else if (path === 'repos/${repository}/actions/runs/2/jobs?per_page=100') {
  console.log(process.env.CODE_JOBS)
} else { throw new Error('Unexpected API request: ' + path) }
`,
      { mode: 0o755 },
    )
    for (const jobs of [codeJobs, codeJobs.slice(1)]) {
      const result = spawnSync(process.execPath, ['scripts/wait-code-checks.mjs'], {
        encoding: 'utf8',
        env: {
          ...process.env,
          PATH: dir + delimiter + process.env.PATH,
          GITHUB_REPOSITORY: repository,
          PR_HEAD: head,
          PR_BRANCH: 'feature',
          PR_REPOSITORY: repository,
          CODE_JOBS: JSON.stringify({ jobs }),
        },
      })
      expect(result.status, result.stderr).toBe(jobs === codeJobs ? 0 : 1)
      expect(result.stdout).toContain(jobs === codeJobs ? 'passed' : 'failed')
    }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('an unchanged-head edited gate waits for code, then reuses its success', () => {
  expect(codeCheckState([{ ...codeRun, status: 'in_progress' }], undefined, expected).result).toBe(
    'pending',
  )
  expect(codeCheckState([codeRun], codeJobs, expected).result).toBe('passed')
  expect(codeCheckState([], codeJobs, expected).result).toBe('pending')
})

test.each(['head_sha', 'head_branch', 'event'])(
  'never borrows checks with a different %s',
  (key) => {
    expect(codeCheckState([{ ...codeRun, [key]: 'other' }], codeJobs, expected).result).toBe(
      'pending',
    )
  },
)

test('never borrows code checks from another repository', () => {
  expect(
    codeCheckState(
      [{ ...codeRun, head_repository: { full_name: 'fork/repo' } }],
      codeJobs,
      expected,
    ).result,
  ).toBe('pending')
})

test('a newer failed or pending Verify supersedes an older green run', () => {
  for (const status of ['completed', 'in_progress']) {
    const state = codeCheckState(
      [codeRun, { ...codeRun, id: 3, status, conclusion: 'failure' }],
      codeJobs,
      expected,
    )
    expect(state.result).toBe(status === 'completed' ? 'failed' : 'pending')
  }
})

test.each(['failure', 'cancelled', 'skipped', null])(
  'rejects code jobs that are %s',
  (conclusion) => {
    for (const job of codeJobs) {
      const jobs = codeJobs.map((entry) => (entry === job ? { ...job, conclusion } : entry))
      expect(codeCheckState([codeRun], jobs, expected).result).toBe('failed')
    }
    expect(codeCheckState([codeRun], [], expected).result).toBe('failed')
  },
)

// Regression (#730): Vitest runs as two matrix shards, so one shard's success, or a lone
// job still named `Vitest`, must not stand in for the pair.
test.each(['missing', 'failure', 'skipped', 'cancelled'])(
  'an incomplete Vitest shard pair fails the code gate when a shard is %s',
  (outcome) => {
    expect(codeCheckState([codeRun], codeJobs, expected).result).toBe('passed')
    for (const shard of shards) {
      const jobs = codeJobs.flatMap((job) =>
        job.name !== shard ? [job] : outcome === 'missing' ? [] : [{ ...job, conclusion: outcome }],
      )
      expect(codeCheckState([codeRun], jobs, expected).result).toBe('failed')
      const renamed = jobs.concat({ name: 'Vitest', status: 'completed', conclusion: 'success' })
      expect(codeCheckState([codeRun], renamed, expected).result).toBe('failed')
    }
  },
)

// Regression (#731): lint, format and typecheck moved out of Journeys, so a green Journeys
// must not pass the code gate while Static checks is absent or unsuccessful.
test.each(['missing', 'failure', 'skipped', 'cancelled'])(
  'the code gate fails when Static checks is %s',
  (outcome) => {
    const jobs = codeJobs.flatMap((job) =>
      job.name !== 'Static checks'
        ? [job]
        : outcome === 'missing'
          ? []
          : [{ ...job, conclusion: outcome }],
    )
    expect(codeCheckState([codeRun], jobs, expected).result).toBe('failed')
  },
)

// Preserve #668: an ignored Mergify queue-draft edit cannot publish a passing skipped gate.
test('only Mergify queue-draft edits skip metadata and name the gate apart', () => {
  const workflow = readFileSync('.github/workflows/pr-metadata.yml', 'utf8')
  const condition = workflow.match(/if: github.event_name == 'pull_request' && !\((.+)\)/)![1]!
  const github = {
    event: {
      action: 'edited',
      pull_request: {
        draft: true,
        user: { login: 'mergify[bot]' },
        head: { repo: { full_name: repository } },
      },
    },
    head_ref: 'mergify/merge-queue/123',
    repository,
  }
  const skipped = (context: typeof github) =>
    new Function('github', 'startsWith', `return (${condition})`)(
      context,
      (value: string, prefix: string) => value.startsWith(prefix),
    )
  expect(skipped(github)).toBe(true)
  const groupExpression = workflow.match(/group: pr-metadata-\$\{\{ (.+) \}\}/)![1]!
  const group = (context: typeof github & { ref: string; run_id: string }) =>
    new Function('github', 'startsWith', `return (${groupExpression})`)(
      context,
      (value: string, prefix: string) => value.startsWith(prefix),
    )
  expect(group({ ...github, ref: 'refs/pull/7/merge', run_id: '123' })).toBe('123')
  expect(group({ ...github, head_ref: 'feature', ref: 'refs/pull/7/merge', run_id: '123' })).toBe(
    'refs/pull/7/merge',
  )
  expect(skipped({ ...github, head_ref: 'feature' })).toBe(false)
  for (const pull_request of [
    { ...github.event.pull_request, draft: false },
    { ...github.event.pull_request, user: { login: 'someone' } },
    { ...github.event.pull_request, head: { repo: { full_name: 'fork/repo' } } },
  ]) {
    expect(skipped({ ...github, event: { ...github.event, pull_request } })).toBe(false)
  }
  for (const action of ['opened', 'synchronize', 'reopened']) {
    expect(skipped({ ...github, event: { ...github.event, action } })).toBe(false)
  }
  expect(workflow).toContain("&& 'Merge check (queue draft edit)' || 'Merge check'")
})
