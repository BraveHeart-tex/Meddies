import { execFileSync, spawnSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve, join, matchesGlob } from 'node:path'
import { afterEach, expect, test } from 'vitest'

const script = resolve('scripts/release-guard.mjs')
const directories: string[] = []

function history() {
  const cwd = mkdtempSync(join(tmpdir(), 'release-guard-'))
  directories.push(cwd)
  const git = (...args: string[]) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim()
  git('init', '-q')
  git('config', 'user.email', 'test@example.com')
  git('config', 'user.name', 'Test')
  function commit(path: string, content = 'content') {
    mkdirSync(resolve(cwd, path, '..'), { recursive: true })
    writeFileSync(join(cwd, path), content)
    git('add', '.')
    git('commit', '-qm', 'change')
    return git('rev-parse', 'HEAD')
  }
  const sha = commit('app.ts')
  const guard = (current = git('rev-parse', 'HEAD'), released = sha) =>
    spawnSync(process.execPath, [script, released, current], { cwd }).status
  return { commit, guard, git, sha }
}

afterEach(() => directories.splice(0).forEach((cwd) => rmSync(cwd, { recursive: true })))

test('allows the current main SHA and docs-only advances', () => {
  const { commit, guard } = history()
  expect(guard()).toBe(0)
  commit('docs/setup.txt')
  commit('README.md')
  commit('nested/notes.md')
  expect(guard()).toBe(0)
})

test('refuses newer code changes even when later reverted', () => {
  const { commit, guard } = history()
  commit('app.ts', 'new code')
  expect(guard()).toBe(1)
  commit('app.ts', 'content')
  expect(guard()).toBe(1)
})

test('refuses unknown or non-descendant history', () => {
  const { commit, guard, git, sha } = history()
  expect(guard('a'.repeat(40))).toBe(1)
  expect(guard('invalid')).toBe(1)
  const newer = commit('README.md')
  expect(guard(sha, newer)).toBe(1)
  git('checkout', '--orphan', 'unrelated')
  const unrelated = commit('other.md')
  expect(guard(unrelated)).toBe(1)
})

test('refuses a code rename into docs', () => {
  const { git, guard } = history()
  git('mv', 'app.ts', 'app.md')
  git('commit', '-qm', 'rename')
  expect(guard()).toBe(1)
})

test('early check verifies head and docs-only advances, but skips superseded code', () => {
  const { commit, git, sha } = history()
  const output = join(directories.at(-1)!, '.git', 'decision')
  const check = () => {
    writeFileSync(output, '')
    const result = spawnSync(process.execPath, [script, sha, git('rev-parse', 'HEAD'), '--early'], {
      cwd: directories.at(-1),
      env: { ...process.env, GITHUB_OUTPUT: output },
    })
    expect(result.status).toBe(0)
    return readFileSync(output, 'utf8')
  }
  expect(check()).toBe('eligible=true\n')
  commit('docs/setup.txt')
  expect(check()).toBe('eligible=true\n')
  commit('app.ts', 'new code')
  expect(check()).toBe('eligible=false\n')
  commit('app.ts', 'content')
  expect(check()).toBe('eligible=false\n')
})

// These are the complete push exclusions, not a sample: additions must prove guard parity.
const ignoredPaths = ['docs/**', '**/*.md']

test('Release push exclusions match the audited non-runtime paths', () => {
  const workflow = readFileSync(resolve('.github/workflows/release.yml'), 'utf8')
  const block = workflow.match(/    paths-ignore:\n((?:      - .*\n)+)/)?.[1]
  expect(
    block
      ?.trim()
      .split('\n')
      .map((line) => line.trim().slice(2).replace(/^'|'$/g, '')),
  ).toEqual(ignoredPaths)
})

test.each<[string, boolean]>([
  ['docs/brand/two-capsules.svg', true],
  ['README.md', true],
  ['nested/notes.md', true],
  ['.agents/skills/design-ticket/templates/comparison.html', false],
  ['src/app.ts', false],
  ['worker/http.ts', false],
  ['tests/browser/example.spec.ts', false],
  ['scripts/release-guard.mjs', false],
  ['.github/workflows/release.yml', false],
  ['package.json', false],
])('push filter and guard agree for %s', (path, nonRuntime) => {
  expect(ignoredPaths.some((pattern) => matchesGlob(path, pattern))).toBe(nonRuntime)
  const { commit, guard } = history()
  commit(path)
  expect(guard()).toBe(nonRuntime ? 0 : 1)
})

const verifyJob = (workflow: string, job: string) =>
  workflow.split(`\n  ${job}:\n`)[1]?.split(/\n  [\w-]+:\n/)[0] ?? ''
// A job's steps as the runner sees them, with matrix values substituted.
const steps = (block: string, matrix: Record<string, string> = {}) =>
  block
    .replace(/\$\{\{ matrix\.(\w+) \}\}/g, (_, key: string) => matrix[key]!)
    .replace(/\n *#.*/g, '')
    .split('\n      - ')
    .slice(1)
    .map((step) => step.trimEnd())

const staticCommands = ['pnpm lint', 'pnpm format:check', 'pnpm typecheck']

test('Verify gates parallel Vitest shards, Static checks and journeys behind one eligibility check', () => {
  const workflow = readFileSync(resolve('.github/workflows/verify.yml'), 'utf8')
  expect(workflow).toContain('value: ${{ jobs.eligibility.outputs.eligible }}')
  expect(workflow.match(/node scripts\/release-guard.mjs/g)).toHaveLength(1)
  for (const job of ['vitest', 'static', 'journeys']) {
    const block = verifyJob(workflow, job)
    expect(block).toMatch(/\n    needs: eligibility\n/)
    expect(block).toContain("if: needs.eligibility.outputs.eligible == 'true'")
    expect(block).not.toContain('continue-on-error')
  }
  for (const job of ['vitest', 'journeys']) {
    expect(verifyJob(workflow, job)).toContain('run: pnpm build')
  }
  expect(verifyJob(workflow, 'journeys')).toContain('run: pnpm test:browser')
  const vitest = verifyJob(workflow, 'vitest')
  expect(vitest.match(/shard: \[(.+)\]/)![1]).toBe('1, 2')
  // Each shard's runner builds Next.js and the Worker before its unfiltered Vitest slice.
  for (const shard of ['1', '2']) {
    const run = steps(vitest, { shard })
    const at = (command: string) => run.findIndex((step) => step.includes(`run: ${command}`))
    const slice = at(`pnpm exec vitest run --shard=${shard}/2`)
    expect(slice).toBe(run.length - 1)
    expect(run[slice]).not.toContain('--project')
    for (const prerequisite of ['pnpm build', 'pnpm worker:build']) {
      expect(at(prerequisite)).toBeGreaterThan(-1)
      expect(at(prerequisite)).toBeLessThan(slice)
    }
  }
  // scripts/wait-code-checks.mjs requires `Vitest 1/2`, `Vitest 2/2` and `Static checks`
  // by these names.
  expect(vitest).toContain('name: Vitest ${{ matrix.shard }}/2')
  expect(verifyJob(workflow, 'static')).toContain('name: Static checks')
})

// Regression (#731): each static command runs once, in its own job on its own runner, and
// no job waits on it, so Journeys starts its build without the static commands.
test('Verify runs each static command once in Static checks, which no job waits on', () => {
  const workflow = readFileSync(resolve('.github/workflows/verify.yml'), 'utf8')
  const run = steps(verifyJob(workflow, 'static'))
  expect(run.slice(0, 2)).toEqual([
    'uses: actions/checkout@v4\n        with:\n          persist-credentials: false',
    'uses: ./.github/actions/setup-dependencies',
  ])
  expect(run.slice(2)).toEqual(staticCommands.map((command) => `run: ${command}`))
  for (const command of staticCommands) {
    expect(workflow.split('\n').filter((line) => line.endsWith(`run: ${command}`))).toHaveLength(1)
  }
  expect(workflow).not.toMatch(/needs:.*static/)
  expect(verifyJob(workflow, 'journeys')).not.toMatch(/pnpm (lint|format:check|typecheck)\b/)
})

// A failed Static checks fails the reusable Verify call; the release job needs that call
// with no status function, so a static failure skips every production mutation.
test('Release requires the whole reusable Verify, Static checks included', () => {
  const release = readFileSync(resolve('.github/workflows/release.yml'), 'utf8')
  const verify = verifyJob(release, 'verify')
  expect(verify).toContain('uses: ./.github/workflows/verify.yml')
  expect(verify).not.toContain('continue-on-error')
  const job = verifyJob(release, 'release')
  expect(job).toContain('needs: verify')
  expect(job).toContain("if: needs.verify.outputs.eligible == 'true'")
  expect(job.split('\n    steps:\n')[0]).not.toMatch(
    /always\(\)|failure\(\)|cancelled\(\)|!success/,
  )
})

// Builds skip only their duplicate typecheck; Static checks keeps the explicit app and
// Worker gate (`pnpm typecheck`) in the same Verify run.
test('Verify skips build typechecking only in build steps while Static checks typechecks', () => {
  const workflow = readFileSync(resolve('.github/workflows/verify.yml'), 'utf8')
  expect(workflow.match(/CI_SKIP_BUILD_TYPECHECK/g)).toHaveLength(2)
  for (const job of ['vitest', 'journeys']) {
    const block = verifyJob(workflow, job)
    const [header] = block.split('\n    steps:\n')
    expect(header).not.toContain('CI_SKIP_BUILD_TYPECHECK')
    const skipping = steps(block).filter((step) => step.includes('CI_SKIP_BUILD_TYPECHECK'))
    expect(skipping).toHaveLength(1)
    expect(skipping[0]).toMatch(/CI_SKIP_BUILD_TYPECHECK: '1'[\s\S]*\n {8}run: pnpm build$/)
  }
  expect(steps(verifyJob(workflow, 'static'))).toContain('run: pnpm typecheck')
  expect(verifyJob(workflow, 'static')).not.toContain('CI_SKIP_BUILD_TYPECHECK')
})
