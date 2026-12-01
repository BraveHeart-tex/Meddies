import { execFileSync, spawnSync } from 'node:child_process'
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { expect, test, type TestContext } from 'vitest'
import manifest from '../package.json'

function repository(t: TestContext, config: string) {
  const cwd = mkdtempSync(join(tmpdir(), 'meddies-lint-changed-'))
  t.onTestFinished(() => rmSync(cwd, { recursive: true, force: true }))
  const git = (...args: string[]) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim()
  const write = (file: string, content: string) => {
    const path = join(cwd, file)
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, content)
  }
  const commit = () =>
    git(
      '-c',
      'core.hooksPath=/dev/null',
      '-c',
      'user.name=Fixture',
      '-c',
      'user.email=fixture@example.com',
      'commit',
      '-qm',
      'Fixture',
    )

  git('init', '-q')
  symlinkSync(resolve('node_modules'), join(cwd, 'node_modules'), 'dir')
  write('.gitignore', '/node_modules\n/git-ignored.ts\n')
  write(
    'package.json',
    JSON.stringify({
      name: 'lint-changed-fixture',
      packageManager: manifest.packageManager,
      scripts: { 'lint:changed': manifest.scripts['lint:changed'] },
    }),
  )
  write('eslint.config.mjs', config)
  mkdirSync(join(cwd, 'scripts'))
  for (const file of ['lint-changed.mjs', 'lint-compact-formatter.mjs']) {
    copyFileSync(resolve('scripts', file), join(cwd, 'scripts', file))
  }

  return {
    git,
    write,
    commit,
    remove: (file: string) => rmSync(join(cwd, file)),
    lint: (base: string) => {
      const result = spawnSync('pnpm', ['lint:changed', base], {
        cwd,
        encoding: 'utf8',
      })
      // pnpm adds its own lifecycle summary when the script fails.
      const lines = result.stdout
        .trim()
        .split('\n')
        .filter((line) => !line.startsWith('[ELIFECYCLE] '))
      return { ...result, lines }
    },
  }
}

test(
  'lints only eligible net changes from the base, including untracked files',
  { timeout: 20_000 },
  (t) => {
    const { git, write, commit, remove, lint } = repository(
      t,
      `
    export default [
      { ignores: ['eslint-ignored.ts'] },
      { files: ['**/*.{js,cjs,mjs,ts,tsx,jsx}'], rules: { 'no-debugger': 'warn' } },
    ]
  `,
    )
    for (const file of ['committed.js', 'staged.cjs', 'unstaged.mjs', 'staged-then-restored.js'])
      write(file, '')
    for (const file of ['deleted.ts', 'unchanged.ts', 'staged-removal-recreated.ts'])
      write(file, 'debugger;\n')
    git('add', '.')
    commit()
    const base = git('rev-parse', 'HEAD')
    write('notes.md', 'debugger;\n')
    const clean = lint(base)
    expect(clean.status, clean.stderr).toBe(0)
    expect(clean.stdout).toBe('')
    expect(lint('missing-base').status).toBe(1)

    write('committed.js', 'debugger;\n')
    git('add', 'committed.js')
    commit()
    write('staged.cjs', 'debugger;\n')
    write('staged-then-restored.js', 'debugger;\n')
    git('add', 'staged.cjs', 'staged-then-restored.js')
    write('staged-then-restored.js', '')
    remove('deleted.ts')
    git('rm', 'staged-removal-recreated.ts')
    write('staged-removal-recreated.ts', 'debugger;\n')
    const eligible = [
      'committed.js',
      'staged.cjs',
      'unstaged.mjs',
      'a folder/untracked.ts',
      'untracked.tsx',
      'untracked.jsx',
    ]
    for (const file of [...eligible.slice(2), 'git-ignored.ts', 'eslint-ignored.ts'])
      write(file, 'debugger;\n')

    const result = lint(base)
    expect(result.status, result.stderr).toBe(0)
    expect(result.lines.sort()).toEqual(
      eligible.map((file) => `${file}:1 no-debugger Unexpected 'debugger' statement.`).sort(),
    )
  },
)

test(
  'prints a single line per diagnostic and preserves ESLint exit codes',
  { timeout: 20_000 },
  (t) => {
    const { git, write, commit, remove, lint } = repository(
      t,
      `
    export default [{
      plugins: {
        fixture: {
          rules: {
            multiline: {
              create: (context) => ({
                Program: (node) => context.report({
                  node,
                  message: 'First line.\\r\\n  Second line.\\nThird line.',
                }),
              }),
            },
          },
        },
      },
      rules: { 'no-debugger': 'warn', 'fixture/multiline': 'error' },
    }]
  `,
    )
    git('add', '.')
    commit()
    const base = git('rev-parse', 'HEAD')

    write('parse.js', 'const = 1;\n')
    const syntax = lint(base)
    expect(syntax.status, syntax.stderr).toBe(1)
    expect(syntax.lines).toEqual(['parse.js:1 - Parsing error: Unexpected token ='])

    remove('parse.js')
    write('rules.js', '\ndebugger;\n')
    const rules = lint(base)
    expect(rules.status, rules.stderr).toBe(1)
    expect(rules.lines).toEqual([
      'rules.js:1 fixture/multiline First line. Second line. Third line.',
      "rules.js:2 no-debugger Unexpected 'debugger' statement.",
    ])

    write('eslint.config.mjs', 'export default [{ rules: { "no-debugger": "warn" } }]\n')
    const warnings = lint(base)
    expect(warnings.status, warnings.stderr).toBe(0)
    expect(warnings.stdout.trim()).toBe("rules.js:2 no-debugger Unexpected 'debugger' statement.")
  },
)
