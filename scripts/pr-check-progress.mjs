/** Stderr progress for wait-pr; repeated events stay quiet and stdout remains final JSON. */
export function checkProgress({ write = console.error, now = Date.now } = {}) {
  const started = now()
  let previous = new Map()
  let summary = 'waiting for checks'
  return {
    update(commit) {
      const latest = new Map()
      for (const suite of commit.checkSuites.nodes) {
        for (const run of suite.checkRuns.nodes) {
          const seen = latest.get(run.name)
          if (!seen || (run.startedAt ?? '') >= (seen.startedAt ?? '')) latest.set(run.name, run)
        }
      }
      const current = new Map(
        [...latest.values()].map((run) => [run.name, run.conclusion ?? run.status]),
      )
      for (const status of commit.status?.contexts ?? []) current.set(status.context, status.state)
      for (const [name, state] of current) {
        if (previous.get(name) !== state) write(`[wait-pr] ${name}: ${state}`)
      }
      previous = current
      const counts = new Map()
      for (const state of current.values()) counts.set(state, (counts.get(state) ?? 0) + 1)
      summary = [...counts].map(([state, count]) => `${count} ${state.toLowerCase()}`).join(', ')
      if (!summary) summary = 'waiting for checks'
    },
    heartbeat() {
      write(`[wait-pr] ${Math.floor((now() - started) / 1000)}s elapsed: ${summary}`)
    },
  }
}
