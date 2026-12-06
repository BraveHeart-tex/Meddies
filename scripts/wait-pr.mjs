/**
 * Waits for a pull request's checks (docs/verification.md "Handoff"), then prints one JSON line.
 * Run it from the PR's branch: it judges the checks of the local HEAD, so an older push's green
 * run never counts.
 *
 * Usage: node scripts/wait-pr.mjs [pr-number|url|branch] [--timeout <seconds>]
 * Exit: 0 passed, 8 timed out, 1 anything else (`result` says what).
 *
 * `gh event listen` says when to read, never what happened: every event and (re)connection
 * triggers one read of the PR. Its subscription is shared by every session waiting on the PR and
 * expires by itself, so it is never deleted here.
 */
import { execFileSync, spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { checkProgress } from './pr-check-progress.mjs'

const gh = fileURLToPath(new URL('./gh.sh', import.meta.url))
const events = ['check_suite.status.changed', 'head.changed', 'state.changed', 'merge_conflict']
  .map((type) => `com.github.pull_request.${type}.v1`)
  .join(',')
// Rereads cover a lagging API after an event, missed events and commit statuses, which send none.
const SOON = 15_000
const LISTENING = 300_000
const NOT_LISTENING = 60_000

const query = `query($owner:String!,$name:String!,$number:Int!){
  repository(owner:$owner,name:$name){pullRequest(number:$number){
    state mergeable mergeStateStatus
    baseRef{branchProtectionRule{requiredStatusCheckContexts}}
    commits(last:1){nodes{commit{oid
      status{contexts{context state targetUrl}}
      checkSuites(first:50){nodes{status workflowRun{databaseId}
        checkRuns(first:100,filterBy:{checkType:LATEST}){nodes{
          name status conclusion startedAt detailsUrl isRequired(pullRequestNumber:$number)}}}}}}}
  }}}`

function readPr(url) {
  const [owner, name, , number] = new URL(url).pathname.slice(1).split('/')
  const args = ['-F', `owner=${owner}`, '-F', `name=${name}`, '-F', `number=${number}`]
  const json = execFileSync(gh, ['api', 'graphql', ...args, '-f', `query=${query}`], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    timeout: 30_000,
  })
  return JSON.parse(json).data.repository.pullRequest
}

function judge(pr, commit) {
  if (pr.state !== 'OPEN') return { result: pr.state.toLowerCase() }
  // GitHub does not run pull_request workflows on a conflicting PR.
  if (pr.mergeable === 'CONFLICTING') return { result: 'conflict' }

  // Other apps can leave empty suites queued forever; only workflow runs are sure to finish.
  const suites = commit.checkSuites.nodes
  const runs = suites.filter((suite) => suite.workflowRun)
  if (!runs.length || runs.some((run) => run.status !== 'COMPLETED')) return { result: 'pending' }

  // A head can have several runs of one workflow, such as one cancelled by a description edit.
  const latest = new Map()
  for (const run of suites.flatMap((suite) => suite.checkRuns.nodes)) {
    const seen = latest.get(run.name)
    if (!seen || (run.startedAt ?? '') >= (seen.startedAt ?? '')) latest.set(run.name, run)
  }
  const checks = [...latest.values()].map((run) => ({
    name: run.name,
    conclusion: run.status === 'COMPLETED' ? run.conclusion : 'PENDING',
    url: run.detailsUrl,
    required: run.isRequired,
  }))
  for (const status of commit.status?.contexts ?? []) {
    checks.push({ name: status.context, conclusion: status.state, url: status.targetUrl })
  }

  const contexts = pr.baseRef?.branchProtectionRule?.requiredStatusCheckContexts ?? []
  const marked = checks.filter((check) => check.required || contexts.includes(check.name))
  const required = marked.length || contexts.length ? marked : checks
  const missing = contexts.some((name) => !checks.some((check) => check.name === name))
  const waiting = ({ conclusion }) => ['PENDING', 'EXPECTED'].includes(conclusion)
  const passed = ({ conclusion }) => ['SUCCESS', 'NEUTRAL', 'SKIPPED'].includes(conclusion)
  if (missing || required.some(waiting)) return { result: 'pending' }
  return {
    result: required.every(passed) ? 'passed' : 'failed',
    failed: checks
      .filter((check) => !passed(check) && !waiting(check))
      .map(({ name, conclusion, url }) => ({ name, conclusion, url })),
  }
}

async function waitForPr(url, head, seconds) {
  const started = Date.now()
  const progress = checkProgress()
  const heartbeat = setInterval(() => progress.heartbeat(), 75_000)
  heartbeat.unref()
  const left = () => started + seconds * 1000 - Date.now()
  let listener
  let signalled = false
  let wake = () => {}
  const signal = () => {
    signalled = true
    wake()
  }
  const pause = async (ms) => {
    if (!signalled) {
      await new Promise((resolve) => {
        const timer = setTimeout(resolve, Math.max(0, Math.min(ms, left())))
        wake = () => {
          clearTimeout(timer)
          resolve()
        }
      })
    }
    const woken = signalled
    signalled = false
    return woken
  }
  const listen = () => {
    const opened = Date.now()
    const timeout = String(Math.ceil(left() / 1000) + 5)
    const args = ['--resource', url, '--event', events, '--follow', '--timeout', timeout]
    listener = spawn(gh, ['event', 'listen', ...args], { stdio: ['ignore', 'pipe', 'pipe'] })
    // stdout carries events; stderr reports each (re)connection, before which events are lost.
    listener.stdout.on('data', signal)
    listener.stderr.on('data', signal)
    listener.on('close', () => {
      listener = undefined
      // An expired subscription ends a working listener. One that fails at once is not retried.
      if (Date.now() - opened > 60_000 && left() > 0) listen()
      signal()
    })
  }
  process.on('exit', () => listener?.kill())
  for (const [name, code] of Object.entries({ SIGHUP: 129, SIGINT: 130, SIGTERM: 143 })) {
    process.on(name, () => process.exit(code))
  }

  listen()
  let woken = await pause(30_000)
  let seenHead = false
  let errors = 0
  for (;;) {
    let soon = woken
    let mergeState
    let outcome = { result: 'pending' }
    try {
      const pr = readPr(url)
      errors = 0
      mergeState = pr.mergeStateStatus
      const { commit } = pr.commits.nodes[0]
      if (commit.oid === head || pr.state !== 'OPEN') {
        seenHead = true
        progress.update(commit)
        outcome = judge(pr, commit)
      } else if (seenHead || Date.now() - started > 60_000) {
        outcome = { result: 'head-changed', current: commit.oid }
      } else {
        soon = true // The PR can lag behind a push.
      }
    } catch (error) {
      if (++errors === 5) throw error
      soon = true
    }
    if (outcome.result === 'pending' && left() <= 0) outcome = { result: 'timeout' }
    if (outcome.result !== 'pending') {
      clearInterval(heartbeat)
      return { ...outcome, url, head, mergeState }
    }
    woken = await pause(soon ? SOON : listener ? LISTENING : NOT_LISTENING)
  }
}

try {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: { timeout: { type: 'string', default: '3600' } },
  })
  const seconds = Number(values.timeout)
  if (positionals.length > 1 || !(seconds > 0)) {
    throw new Error('Usage: node scripts/wait-pr.mjs [pr-number|url|branch] [--timeout <seconds>]')
  }
  const read = (command, args) => execFileSync(command, args, { encoding: 'utf8' }).trim()
  const head = read('git', ['rev-parse', 'HEAD'])
  const url = read(gh, ['pr', 'view', ...positionals, '--json', 'url', '--jq', '.url'])
  const outcome = await waitForPr(url, head, seconds)
  console.log(JSON.stringify(outcome))
  process.exit({ passed: 0, timeout: 8 }[outcome.result] ?? 1)
} catch (error) {
  console.error(error.stderr?.toString().trim() || error.message)
  process.exit(1)
}
