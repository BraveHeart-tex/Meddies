import { execFileSync, spawnSync } from 'node:child_process'
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { afterEach, expect, test } from 'vitest'
import { classifyDiff, selectMode } from '../scripts/verify-mode.mjs'

const dirs: string[] = []
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

// A repository with one base commit, then a PR commit made by `change`; returns both SHAs.
function pullRequest(change: (repo: Repo) => void) {
  const cwd = mkdtempSync(join(tmpdir(), 'verify-mode-'))
  dirs.push(cwd)
  const git = (...args: string[]) =>
    execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
  const write = (path: string, text = `${path}\n`) => {
    mkdirSync(dirname(join(cwd, path)), { recursive: true })
    writeFileSync(join(cwd, path), text)
  }
  git('init', '-q', '-b', 'main')
  git('config', 'user.email', 'test@example.com')
  git('config', 'user.name', 'Test')
  for (const path of [
    'docs/verification.md',
    '.agents/skills/implement-issue/SKILL.md',
    'tests/browser/README.md',
    'src/app.ts',
  ])
    write(path)
  git('add', '-A')
  git('commit', '-qm', 'base')
  const base = git('rev-parse', 'HEAD').trim()
  change({ cwd, git, write })
  git('add', '-A')
  git('commit', '-qm', 'change', '--allow-empty')
  const head = git('rev-parse', 'HEAD').trim()
  return { base, head, git: (args: string[]) => git(...args), cwd }
}
type Repo = {
  cwd: string
  git: (...args: string[]) => string
  write: (path: string, text?: string) => void
}

const pr = { event: 'pull_request', ref: 'refs/pull/7/merge' }
const modeOf = (change: (repo: Repo) => void) => {
  const { base, head, git } = pullRequest(change)
  return selectMode({ ...pr, base, head }, git).mode
}

test.each<[string, (repo: Repo) => void]>([
  // The sampled PRs: #726 changed one skill file, #727 a skill file and the journeys README.
  ['one skill file (#726)', ({ write }) => write('.agents/skills/implement-issue/SKILL.md', 'x')],
  [
    'a skill file and the browser README (#727)',
    ({ write }) => {
      write('.agents/skills/implement-issue/SKILL.md', 'x')
      write('tests/browser/README.md', 'x')
    },
  ],
  ['nested documentation Markdown', ({ write }) => write('docs/product/deep/new-topic.md')],
])('a complete allowlisted Markdown diff selects markdown: %s', (_, change) => {
  expect(modeOf(change)).toBe('markdown')
})

test.each<[string, (repo: Repo) => void]>([
  [
    'mixed Markdown and code',
    ({ write }) => {
      write('docs/verification.md', 'x')
      write('src/app.ts', 'x')
    },
  ],
  ['Markdown outside the allowlist', ({ write }) => write('README.md', 'x')],
  ['a nested skill Markdown file', ({ write }) => write('.agents/skills/design-ticket/refs/a.md')],
  ['a skill template', ({ write }) => write('.agents/skills/design-ticket/templates/a.html')],
  ['an uppercase extension', ({ write }) => write('docs/notes.MD')],
  [
    'an executable skill file',
    ({ cwd }) => chmodSync(join(cwd, '.agents/skills/implement-issue/SKILL.md'), 0o755),
  ],
  [
    'an executable new docs file',
    ({ cwd, write }) => {
      write('docs/run.md')
      chmodSync(join(cwd, 'docs/run.md'), 0o755)
    },
  ],
  ['a renamed doc', ({ git }) => git('mv', 'docs/verification.md', 'docs/checks.md')],
  ['a deleted doc', ({ git }) => git('rm', '-q', 'docs/verification.md')],
  [
    'a doc turned into a symlink',
    ({ cwd }) => {
      rmSync(join(cwd, 'docs/verification.md'))
      symlinkSync('../tests/browser/README.md', join(cwd, 'docs/verification.md'))
    },
  ],
  ['an empty diff', () => {}],
])('%s selects full', (_, change) => {
  expect(modeOf(change)).toBe('full')
})

test('unavailable, malformed or truncated input selects full', () => {
  const { base, head, git } = pullRequest(({ write }) => write('docs/verification.md', 'x'))
  const raw = git(['diff', '--raw', '-z', '-M', '--no-abbrev', base, head])
  expect(classifyDiff(raw).mode).toBe('markdown')
  for (const input of [undefined, '', raw.slice(0, -1), raw.slice(0, raw.indexOf('\0') + 1)])
    expect(classifyDiff(input).mode).toBe('full')
  expect(classifyDiff(`garbage\0docs/a.md\0`).mode).toBe('full')
  const missing = 'f'.repeat(40)
  expect(selectMode({ ...pr, base: missing, head }, git).mode).toBe('full')
  expect(selectMode({ ...pr, base, head: undefined }, git).mode).toBe('full')
  const failing = () => {
    throw new Error('fatal: bad object')
  }
  expect(selectMode({ ...pr, base, head }, failing)).toMatchObject({ mode: 'full' })
})

// Regression: Release calls Verify on main (push or dispatch), which must never go light.
test.each([
  { event: 'push', ref: 'refs/heads/main' },
  { event: 'workflow_dispatch', ref: 'refs/heads/main' },
  { event: 'pull_request', ref: 'refs/heads/main' },
])('a $event run on main selects full for a Markdown-only diff', (context) => {
  const { base, head, git } = pullRequest(({ write }) => write('docs/verification.md', 'x'))
  expect(selectMode({ ...pr, base, head }, git).mode).toBe('markdown')
  expect(selectMode({ ...context, base, head }, git).mode).toBe('full')
})

test('the CLI writes the selected mode to the step output', () => {
  const { base, head, cwd } = pullRequest(({ write }) => write('docs/verification.md', 'x'))
  const output = join(cwd, 'output')
  for (const [event, mode] of [
    ['pull_request', 'markdown'],
    ['push', 'full'],
  ]) {
    writeFileSync(output, '')
    const result = spawnSync(process.execPath, [resolve('scripts/verify-mode.mjs')], {
      cwd,
      encoding: 'utf8',
      env: {
        ...process.env,
        GITHUB_EVENT_NAME: event,
        GITHUB_REF: 'refs/pull/7/merge',
        BASE_SHA: base,
        HEAD_SHA: head,
        GITHUB_OUTPUT: output,
      },
    })
    expect(result.status, result.stderr).toBe(0)
    expect(readFileSync(output, 'utf8')).toBe(`mode=${mode}\n`)
  }
})
