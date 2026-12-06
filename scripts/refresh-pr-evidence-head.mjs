import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const gh = fileURLToPath(new URL('./gh.sh', import.meta.url))
const headLine = /^(Head commit:[ \t]+)[0-9a-fA-F]{4,40}([ \t]*\r?)$/

function refreshEvidenceHead(selector) {
  const pr = JSON.parse(
    execFileSync(gh, ['pr', 'view', selector, '--json', 'body,headRefOid,state,url'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'inherit'],
    }),
  )
  if (pr.state !== 'OPEN') throw new Error(`Pull request is not open: ${pr.url}`)
  if (!/^[0-9a-f]{40}$/i.test(pr.headRefOid)) {
    throw new Error(`GitHub did not report a valid head commit for ${pr.url}.`)
  }

  // Keep each line's original carriage return and preserve trailing newlines on join.
  const lines = pr.body.split('\n')
  const matches = []
  let inEvidence = false
  for (const [index, line] of lines.entries()) {
    if (/^#{1,2}[ \t]/.test(line)) inEvidence = /^## Evidence[ \t]*\r?$/.test(line)
    if (inEvidence && headLine.test(line)) matches.push(index)
  }
  if (matches.length !== 1) {
    throw new Error(
      `${pr.url}: expected one Head commit: line in ## Evidence, found ${matches.length}.`,
    )
  }
  const [index] = matches
  if (lines[index].trim() === `Head commit: ${pr.headRefOid}`) return
  lines[index] = lines[index].replace(
    headLine,
    (_, prefix, suffix) => prefix + pr.headRefOid + suffix,
  )
  execFileSync(gh, ['pr', 'edit', pr.url, '--body-file', '-'], {
    input: lines.join('\n'),
    stdio: ['pipe', 'inherit', 'inherit'],
  })
}

try {
  const [selector, ...rest] = process.argv.slice(2)
  if (!selector || selector.startsWith('-') || rest.length) {
    throw new Error('Usage: node scripts/refresh-pr-evidence-head.mjs <pr-number|url|branch>')
  }
  refreshEvidenceHead(selector)
} catch (error) {
  console.error(error.message)
  process.exitCode = 1
}
