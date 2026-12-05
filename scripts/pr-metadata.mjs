/**
 * Validate the metadata snapshot for a pull_request event before main can squash-merge it.
 * Usage: node scripts/pr-metadata.mjs < "$GITHUB_EVENT_PATH"
 */
import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import commitlintCli from '@commitlint/cli'

const { pull_request: pullRequest } = JSON.parse(readFileSync(0, 'utf8'))
const title = pullRequest?.title

// Mergify tests a queued pull request through a draft it opens and closes itself. The draft is
// never merged: main squash-merges the queued pull request, whose own Merge check validated the
// title and description main receives. Only Mergify's own draft, on its queue branch in this
// repository, skips validation.
const { user, head, base } = pullRequest ?? {}
if (
  pullRequest?.draft === true &&
  user?.login === 'mergify[bot]' &&
  user?.type === 'Bot' &&
  typeof head?.ref === 'string' &&
  head.ref.startsWith('mergify/merge-queue/') &&
  typeof head?.repo?.full_name === 'string' &&
  head.repo.full_name === base?.repo?.full_name
) {
  console.log('Mergify merge queue draft: the queued pull request carries the metadata.')
  process.exit(0)
}

if (typeof title !== 'string' || !title.trim() || /[\r\n]/.test(title)) {
  console.error('PR title must be a single commitlint header.')
  process.exit(1)
}

if (title.length > 92) {
  console.error('PR title must be at most 92 characters.')
  process.exit(1)
}

const attribution = /^(?:Co-Authored-By[ \t]*:|(?:\p{RGI_Emoji}\s*)*Generated[ \t]+with\b)/iv
const lines = (pullRequest.body ?? '').split(/\r\n|\n|\r/)
if (lines.some((line) => attribution.test(line.trimStart()))) {
  console.error('PR description must omit standalone attribution lines.')
  process.exit(1)
}

const commitlint = spawnSync(
  process.execPath,
  [commitlintCli, '--config', 'commitlint.config.mjs', '--quiet'],
  { input: `${title}\n` },
)
if (commitlint.status !== 0) {
  console.error('PR title must pass commitlint. Use type(#n): subject.')
  process.exit(1)
}
