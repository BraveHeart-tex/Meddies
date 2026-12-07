/**
 * Merge check's code half: reuse Verify for the exact PR head, never an edited-event run
 * or another branch's checks. Missing, skipped, cancelled and failed jobs cannot pass.
 * GitHub's default token needs actions:read; this runs before any branch is handed off.
 */
import { execFileSync } from 'node:child_process'
import { fileURLToPath, pathToFileURL } from 'node:url'

// Verify's matrix names one Vitest job per shard; both must succeed.
const required = ['Release eligibility', 'Vitest 1/2', 'Vitest 2/2', 'Static checks', 'Journeys']
const gh = fileURLToPath(new URL('./gh.sh', import.meta.url))

export function codeCheckState(runs, jobs, { head, branch, repository }) {
  const run = runs
    .filter(
      (run) =>
        run.head_sha === head &&
        run.head_branch === branch &&
        run.head_repository?.full_name === repository &&
        run.event === 'pull_request',
    )
    .sort((a, b) => b.id - a.id)[0]
  if (!run || run.status !== 'completed') return { result: 'pending', run }
  if (run.conclusion !== 'success') return { result: 'failed', run }
  if (!jobs) return { result: 'pending', run }
  const ok = required.every((name) =>
    jobs.some(
      (job) => job.name === name && job.status === 'completed' && job.conclusion === 'success',
    ),
  )
  return { result: ok ? 'passed' : 'failed', run }
}

async function waitForCode() {
  const {
    GITHUB_REPOSITORY: repo,
    PR_HEAD: head,
    PR_BRANCH: branch,
    PR_REPOSITORY: repository,
  } = process.env
  if (!repo || !/^[a-f0-9]{40}$/i.test(head ?? '') || !branch || !repository) {
    throw new Error('Expected GITHUB_REPOSITORY, PR_HEAD, PR_BRANCH and PR_REPOSITORY.')
  }
  const api = (path) =>
    JSON.parse(
      execFileSync(gh, ['api', path], {
        encoding: 'utf8',
        timeout: 30_000,
        stdio: ['ignore', 'pipe', 'inherit'],
      }),
    )
  const deadline = Date.now() + 60 * 60_000
  let previous
  while (Date.now() < deadline) {
    const { workflow_runs: runs } = api(
      `repos/${repo}/actions/workflows/verify.yml/runs?event=pull_request&head_sha=${head}&per_page=100`,
    )
    const expected = { head, branch, repository }
    let state = codeCheckState(runs, undefined, expected)
    if (state.run?.status === 'completed' && state.run.conclusion === 'success') {
      // Verify has only four jobs. Request 100 so future jobs do not truncate the proof.
      const { jobs } = api(`repos/${repo}/actions/runs/${state.run.id}/jobs?per_page=100`)
      state = codeCheckState(runs, jobs, expected)
    }
    const summary = `Verify ${state.run?.id ?? 'not started'}: ${state.result} (${head})`
    if (summary !== previous) console.log(summary)
    previous = summary
    if (state.result === 'passed') return
    if (state.result === 'failed')
      throw new Error(`Code verification failed: ${state.run.html_url}`)
    await new Promise((resolve) => setTimeout(resolve, 15_000))
  }
  throw new Error(`Timed out waiting for Verify on ${head}.`)
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  try {
    await waitForCode()
  } catch (error) {
    console.error(error.message)
    process.exitCode = 1
  }
}
