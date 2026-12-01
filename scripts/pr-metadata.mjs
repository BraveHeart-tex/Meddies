/**
 * Validate the metadata snapshot for a pull_request event before main can squash-merge it.
 * Usage: node scripts/pr-metadata.mjs < "$GITHUB_EVENT_PATH"
 */
import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import commitlintCli from '@commitlint/cli'

const { pull_request: pullRequest } = JSON.parse(readFileSync(0, 'utf8'))
const title = pullRequest?.title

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
