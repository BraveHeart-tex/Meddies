import { execFileSync, spawnSync } from 'node:child_process'
import { lstatSync, statSync } from 'node:fs'
import { extname } from 'node:path'
import { fileURLToPath } from 'node:url'

// Match the JavaScript and TypeScript extensions in lint-staged.
const extensions = new Set(['.js', '.cjs', '.mjs', '.ts', '.tsx', '.jsx'])
const formatter = fileURLToPath(new URL('./lint-compact-formatter.mjs', import.meta.url))
const git = (...args) =>
  execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })

function matchesBase(commit, file) {
  const stat = lstatSync(file, { throwIfNoEntry: false })
  if (!stat?.isFile()) return false

  const [mode, blob] = git(
    'ls-tree',
    '--format=%(objectmode) %(objectname)',
    commit,
    '--',
    `:(literal)${file}`,
  )
    .trim()
    .split(' ')
  if (mode !== '100644' && mode !== '100755') return false
  const tracksMode = git('config', '--type=bool', '--default=true', '--get', 'core.filemode').trim()
  if (tracksMode === 'true' && (mode === '100755') !== Boolean(stat.mode & 0o100)) return false

  return git('hash-object', '--', file).trim() === blob
}

function changedFiles(base) {
  const commit = git('rev-parse', '--verify', '--end-of-options', `${base}^{commit}`).trim()
  const tracked = git('diff', '--name-status', '-z', '--no-renames', commit, '--').split('\0')
  const files = new Set(git('ls-files', '--others', '--exclude-standard', '-z').split('\0'))

  for (let index = 0; index < tracked.length - 1; index += 2) {
    const status = tracked[index]
    const file = tracked[index + 1]
    if (!extensions.has(extname(file))) continue

    if (status !== 'D') files.add(file)
    // A staged removal can leave an untracked copy identical to the base.
    else if (files.has(file) && matchesBase(commit, file)) files.delete(file)
  }

  return [...files].filter(
    (file) => extensions.has(extname(file)) && statSync(file, { throwIfNoEntry: false })?.isFile(),
  )
}

function main() {
  const [base] = process.argv.slice(2)
  if (process.argv.length !== 3 || !base) {
    console.error('Usage: pnpm lint:changed <base>')
    return 1
  }

  const files = changedFiles(base)
  if (files.length === 0) return 0

  const result = spawnSync(
    'eslint',
    ['--no-warn-ignored', '--format', formatter, '--', ...files.map((file) => `./${file}`)],
    { stdio: 'inherit' },
  )
  if (result.error) throw result.error
  if (result.signal) console.error(`ESLint terminated by ${result.signal}`)
  return result.status ?? 1
}

try {
  process.exitCode = main()
} catch (error) {
  console.error(error.stderr?.trim() || error.message)
  process.exitCode = 1
}
