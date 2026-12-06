import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'

// This final wording needs no PR number or mid-CI edit to add a run URL.
const ci = "CI: See this PR's checks for the head above; handoff requires a green Merge check."
const sections = ['Local checks', 'Journeys', 'Visual/manual checks', 'Limitations']

function validate(body, rows, head, issue, title) {
  const lines = body.split(/\r?\n/)
  const start = lines.indexOf('## Evidence')
  if (start < 0) throw new Error('Missing ## Evidence section.')
  const end = lines.findIndex((line, index) => index > start && /^## /.test(line))
  const evidence = lines.slice(start + 1, end < 0 ? undefined : end).join('\n')
  if (/\bTODO\b/.test(body)) throw new Error('Replace every TODO before creating the PR.')
  if (
    lines.filter((line) => line.startsWith('Complete Meddies issue:')).join() !==
    `Complete Meddies issue: #${issue.number}`
  ) {
    throw new Error('Expected exactly one completion declaration for this issue.')
  }
  if (
    evidence
      .split('\n')
      .filter((line) => line.startsWith('Head commit:'))
      .join() !== `Head commit: ${head}`
  ) {
    throw new Error('Evidence must name the current HEAD exactly once.')
  }
  for (const row of rows) {
    const prefix = row.slice(0, -'TODO |'.length)
    const matches = evidence.split('\n').filter((line) => line.startsWith(prefix))
    if (
      matches.length !== 1 ||
      !matches[0]
        .slice(prefix.length)
        .replace(/\|\s*$/, '')
        .trim()
    ) {
      throw new Error(`Missing criterion result: ${prefix}`)
    }
  }
  for (const section of sections) {
    if (
      !evidence
        .split('\n')
        .some((line) => line.startsWith(`${section}: `) && line.slice(section.length + 2).trim())
    )
      throw new Error(`Missing ${section}.`)
  }
  if (
    !evidence.includes(ci) &&
    !/^CI: https:\/\/github\.com\/[^/]+\/[^/]+\/(?:actions\/runs\/\d+|pull\/\d+\/checks)\s*$/m.test(
      evidence,
    )
  ) {
    throw new Error('Use the final CI checks-panel wording or a GitHub checks/run URL.')
  }
  if (!title) throw new Error('Provide the PR title for metadata validation.')
  execFileSync(process.execPath, ['scripts/pr-metadata.mjs'], {
    input: JSON.stringify({ pull_request: { title, body } }),
    stdio: ['pipe', 'inherit', 'inherit'],
  })
}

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
  const args = process.argv.slice(2)
  const validating = args[0] === '--validate'
  if (validating) args.shift()
  const [issueFile, bodyFile, title] = args
  if (!issueFile || !bodyFile) {
    throw new Error(
      'Usage: node scripts/generate-pr-evidence.mjs [--validate] <issue.json> <pr.md> [title]',
    )
  }
  const { issue } = JSON.parse(readFileSync(issueFile, 'utf8'))
  if (!Number.isSafeInteger(issue?.number) || issue.number < 1 || typeof issue.body !== 'string') {
    throw new Error('Expected a start-issue JSON file with an issue number and body.')
  }

  const rows = evidenceRows(issue.body)
  const head = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim()
  if (validating) {
    validate(readFileSync(bodyFile, 'utf8'), rows, head, issue, title)
    console.log('PR evidence and metadata validated before creation.')
  } else {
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
        ...sections.map((section) => `${section}: TODO`),
        ci,
        '',
      ].join('\n'),
    )
  }
} catch (error) {
  console.error(error.message)
  process.exitCode = 1
}
