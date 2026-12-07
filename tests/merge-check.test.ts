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
const job = (name: string, conclusion: string | null = 'success') => ({
  name,
  status: 'completed',
  conclusion,
})
const fullPath = [...shards, 'Static checks', 'Journeys']
const codeJobs = ['Release eligibility', 'Verify mode: full', ...fullPath].map((name) => job(name))
const markdownJobs = [
  job('Release eligibility'),
  job('Verify mode: markdown'),
  job('Markdown checks'),
  ...fullPath.map((name) => job(name, 'skipped')),
]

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
    for (const target of codeJobs) {
      const jobs = codeJobs.map((entry) => (entry === target ? { ...target, conclusion } : entry))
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

// Regression (#732): a Markdown-only PR passes on its lightweight path only when that path
// is the one Verify selected and proved; skipped heavy jobs alone never certify it.
test('each mode passes only with a successful proof and its own path', () => {
  expect(codeCheckState([codeRun], codeJobs, expected)).toMatchObject({
    result: 'passed',
    mode: 'full',
  })
  expect(codeCheckState([codeRun], markdownJobs, expected)).toMatchObject({
    result: 'passed',
    mode: 'markdown',
  })
  const fullWithMarkdownSkipped = [...codeJobs, job('Markdown checks', 'skipped')]
  expect(codeCheckState([codeRun], fullWithMarkdownSkipped, expected).result).toBe('passed')
})

test.each(['missing', 'failure', 'skipped', 'cancelled'])(
  'markdown mode fails when Markdown checks is %s',
  (outcome) => {
    const jobs = markdownJobs.flatMap((entry) =>
      entry.name !== 'Markdown checks'
        ? [entry]
        : outcome === 'missing'
          ? []
          : [job('Markdown checks', outcome)],
    )
    expect(codeCheckState([codeRun], jobs, expected).result).toBe('failed')
  },
)

test('a missing, unsuccessful, duplicated or unknown mode proof fails', () => {
  const withProofs = (jobs: ReturnType<typeof job>[], ...proofs: ReturnType<typeof job>[]) =>
    jobs.filter((entry) => !entry.name.startsWith('Verify mode: ')).concat(proofs)
  for (const jobs of [codeJobs, markdownJobs]) {
    const proof = jobs.find((entry) => entry.name.startsWith('Verify mode: '))!
    for (const proofs of [
      [],
      [job(proof.name, 'failure')],
      [job(proof.name, 'skipped')],
      [job(proof.name, 'cancelled')],
      [job(proof.name, null)],
      [job('Verify mode: ')],
      [job('Verify mode: light')],
      [job('Verify mode: full'), job('Verify mode: markdown')],
      [proof, proof],
    ])
      expect(codeCheckState([codeRun], withProofs(jobs, ...proofs), expected).result).toBe('failed')
  }
})

test('the other path having run contradicts the selected mode', () => {
  // Markdown proof, but heavy jobs ran, or only skipped heavy jobs and no Markdown checks.
  for (const name of fullPath) {
    const ran = markdownJobs.map((entry) => (entry.name === name ? job(name) : entry))
    expect(codeCheckState([codeRun], ran, expected).result).toBe('failed')
  }
  const skippedOnly = markdownJobs.filter((entry) => entry.name !== 'Markdown checks')
  expect(codeCheckState([codeRun], skippedOnly, expected).result).toBe('failed')
  // Full proof with a successful or failed Markdown job, or with only the Markdown path.
  for (const conclusion of ['success', 'failure'])
    expect(
      codeCheckState([codeRun], [...codeJobs, job('Markdown checks', conclusion)], expected).result,
    ).toBe('failed')
  const markdownAsFull = markdownJobs.map((entry) =>
    entry.name === 'Verify mode: markdown' ? job('Verify mode: full') : entry,
  )
  expect(codeCheckState([codeRun], markdownAsFull, expected).result).toBe('failed')
})

const verifyWorkflow = readFileSync('.github/workflows/verify.yml', 'utf8')
const setupAction = readFileSync('.github/actions/setup-dependencies/action.yml', 'utf8')
const imagePattern = /^mcr\.microsoft\.com\/playwright:v(\d+\.\d+\.\d+)-[a-z]+@sha256:[0-9a-f]{64}$/

/** Problems with the Journeys container: its image must pin the installed Playwright. */
function journeysImageProblems(workflow: string, playwrightVersion: string) {
  const images = [...workflow.matchAll(/^ {6}image: (\S+)$/gm)].map((match) => match[1]!)
  if (images.length !== 1) return [`expected one job container image, found ${images.length}`]
  const image = images[0]!
  const problems: string[] = []
  const pinned = image.match(imagePattern)
  if (!pinned) problems.push(`${image} is not a version tag with a sha256 digest`)
  else if (pinned[1] !== playwrightVersion)
    problems.push(`image v${pinned[1]} differs from @playwright/test ${playwrightVersion}`)
  if (!workflow.includes(`environment: ${image}\n`))
    problems.push('setup-dependencies does not key its cache by the image')
  if (/playwright install|ms-playwright|apt-get/.test(workflow))
    problems.push('the workflow installs a browser or system package')
  return problems
}

// Regression (#733): an image that drifts from the installed Playwright runs journeys on a
// browser build the package does not expect, and a tag alone can be republished.
test('the Journeys image pins the installed Playwright version by digest', () => {
  const version = JSON.parse(readFileSync('package.json', 'utf8')).devDependencies[
    '@playwright/test'
  ] as string
  expect(version).toMatch(/^\d+\.\d+\.\d+$/)
  expect(journeysImageProblems(verifyWorkflow, version)).toEqual([])
  expect(verifyWorkflow).toMatch(/ {2}journeys:\n(?: {4}.*\n)+? {4}container:\n {6}image: /)

  const image = verifyWorkflow.match(/^ {6}image: (\S+)$/m)![1]!
  const retag = (to: string) => verifyWorkflow.replaceAll(image, to)
  expect(journeysImageProblems(retag(image.replace(`v${version}`, 'v1.0.0')), version)).toEqual([
    `image v1.0.0 differs from @playwright/test ${version}`,
  ])
  const unpinned = image.replace(/@sha256:.*/, '')
  expect(journeysImageProblems(retag(unpinned), version)).toEqual([
    `${unpinned} is not a version tag with a sha256 digest`,
  ])
  const unkeyed = verifyWorkflow.replace(`environment: ${image}\n`, '')
  expect(journeysImageProblems(unkeyed, version)).toEqual([
    'setup-dependencies does not key its cache by the image',
  ])
})

/** Renders the dependency cache key with the given expression values. */
function dependencyKey(values: Record<string, string>) {
  const key = setupAction.match(/^ {8}key: (.+)$/m)![1]!
  return key.replace(/\$\{\{ (.+?) \}\}/g, (_, expression: string) => {
    expect(values, expression).toHaveProperty([expression])
    return values[expression]!
  })
}

// Regression (#733): node_modules installed on the Ubuntu host and in the image carry
// different native binaries, so neither may restore the other's entry.
test('host and container installed dependencies never share a cache entry', () => {
  const image = verifyWorkflow.match(/^ {6}image: (\S+)$/m)![1]!
  const policy = "hashFiles('pnpm-lock.yaml', 'package.json', 'pnpm-workspace.yaml', '.npmrc')"
  const common = {
    'runner.os': 'Linux',
    'runner.arch': 'X64',
    'steps.node.outputs.node-version': 'v22.22.0',
    [policy]: 'policy-hash',
  }
  expect(setupAction).toMatch(/environment:\n(?: {4}.*\n)*? {4}default: host\n/)
  const host = dependencyKey({ ...common, 'inputs.environment': 'host' })
  const container = dependencyKey({ ...common, 'inputs.environment': image })
  expect(host).not.toBe(container)
  for (const key of [host, container]) {
    expect(key).toContain('v22.22.0')
    expect(key).toContain('policy-hash')
  }
  const template = setupAction.match(/^ {8}key: (.+)$/m)![1]!
  for (const input of [...Object.keys(common), 'inputs.environment'])
    expect(template).toContain(`\${{ ${input} }}`)
})
