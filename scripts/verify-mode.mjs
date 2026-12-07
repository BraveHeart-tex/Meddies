/**
 * Selects Verify's mode for one run (docs/deployment.md "Verify workflow"): `markdown` only
 * for a pull request whose complete diff, merge base to head, adds or edits ordinary
 * allowlisted Markdown; `full` for everything else. Renames, copies, deletes, type or mode
 * changes, an empty diff and any git failure select `full`, as does every non-PR run, so
 * Release's reusable call always verifies in full.
 */
import { execFileSync } from 'node:child_process'
import { appendFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

// Exact repo-relative paths. Templates, scripts and other assets under .agents stay full.
const allowlist = [
  /^docs\/(?:[^/]+\/)*[^/]+\.md$/,
  /^\.agents\/skills\/[^/]+\/SKILL\.md$/,
  /^tests\/browser\/README\.md$/,
]
const regular = '100644'
const sha = /^[a-f0-9]{40}$/

export const allowed = (path) => allowlist.some((pattern) => pattern.test(path))

/** Classifies `git diff --raw -z` output; anything unreadable or unexpected selects `full`. */
export function classifyDiff(raw) {
  const full = (reason) => ({ mode: 'full', reason })
  if (typeof raw !== 'string' || raw === '') return full('empty or unavailable diff')
  if (!raw.endsWith('\0')) return full('truncated diff')
  const tokens = raw.slice(0, -1).split('\0')
  if (tokens.length % 2 !== 0) return full('unreadable diff')
  for (let index = 0; index < tokens.length; index += 2) {
    const [header, path] = [tokens[index], tokens[index + 1]]
    const match = /^:(\d{6}) (\d{6}) [a-f0-9]+ [a-f0-9]+ ([A-Z])$/.exec(header)
    if (!match) return full(`unreadable diff entry ${JSON.stringify(header)}`)
    const [, from, to, status] = match
    if (status === 'A' ? from !== '000000' : status !== 'M' || from !== regular)
      return full(`${status} ${path}`)
    if (to !== regular) return full(`${path} is not a regular, non-executable file`)
    if (!allowed(path)) return full(`${path} is outside the Markdown allowlist`)
  }
  return { mode: 'markdown', reason: `${tokens.length / 2} allowlisted Markdown file(s)` }
}

export function selectMode({ event, ref, base, head }, git) {
  if (event !== 'pull_request' || ref === 'refs/heads/main')
    return { mode: 'full', reason: `${event} runs verify in full` }
  if (!sha.test(base ?? '') || !sha.test(head ?? ''))
    return { mode: 'full', reason: 'pull request base or head unavailable' }
  try {
    const mergeBase = git(['merge-base', base, head]).trim()
    if (!sha.test(mergeBase)) return { mode: 'full', reason: 'merge base unavailable' }
    return classifyDiff(git(['diff', '--raw', '-z', '-M', '--no-abbrev', mergeBase, head]))
  } catch (error) {
    return { mode: 'full', reason: `git failed: ${error.message.split('\n')[0]}` }
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const git = (args) =>
    execFileSync('git', ['--no-pager', ...args], {
      encoding: 'utf8',
      maxBuffer: 64 * 1024 * 1024,
      stdio: ['ignore', 'pipe', 'pipe'],
    })
  const { mode, reason } = selectMode(
    {
      event: process.env.GITHUB_EVENT_NAME,
      ref: process.env.GITHUB_REF,
      base: process.env.BASE_SHA,
      head: process.env.HEAD_SHA,
    },
    git,
  )
  console.log(`Verify mode: ${mode} (${reason})`)
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `mode=${mode}\n`)
}
