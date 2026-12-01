import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'

function tableCell(text) {
  return text
    .trim()
    .replace(/(\\*)\|/g, (match, slashes) => (slashes.length % 2 ? match : slashes + '\\|'))
}

function evidenceRows(body) {
  const rows = []
  let inCriteria = false
  for (const line of body.split(/\r?\n/)) {
    const heading = /^## (.+?)\s*$/.exec(line)
    if (heading) {
      if (inCriteria) break
      inCriteria = heading[1] === 'Acceptance criteria'
    }
    if (!inCriteria || !/^- \[[ x]\] /.test(line)) continue

    const parts = line.slice(6).split(' - Evidence: ')
    if (parts.length !== 2 || parts.some((part) => !part.trim())) {
      throw new Error(
        `Criterion ${rows.length + 1} needs one outcome and one " - Evidence: <proof>".`,
      )
    }
    const [criterion, proof] = parts.map(tableCell)
    rows.push(`| ${criterion} | ${proof} | TODO |`)
  }
  if (rows.length === 0) throw new Error('No checkboxes under ## Acceptance criteria.')
  return rows
}

try {
  const [issueFile, bodyFile] = process.argv.slice(2)
  if (!issueFile || !bodyFile) {
    throw new Error('Usage: node scripts/generate-pr-evidence.mjs <start-issue.json> <pr-body.md>')
  }
  const { issue } = JSON.parse(readFileSync(issueFile, 'utf8'))
  if (!Number.isSafeInteger(issue?.number) || issue.number < 1 || typeof issue.body !== 'string') {
    throw new Error('Expected a start-issue JSON file with an issue number and body.')
  }

  const rows = evidenceRows(issue.body)
  const head = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim()
  writeFileSync(
    bodyFile,
    [
      `Complete Meddies issue: #${issue.number}`,
      '',
      '## Evidence',
      '',
      `Head commit: ${head}`,
      '',
      '| Acceptance criterion | Evidence | Result |',
      '| --- | --- | --- |',
      ...rows,
      '',
    ].join('\n'),
  )
} catch (error) {
  console.error(error.message)
  process.exitCode = 1
}
