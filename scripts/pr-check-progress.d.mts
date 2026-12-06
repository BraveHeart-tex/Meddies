interface CommitChecks {
  checkSuites: {
    nodes: {
      checkRuns: {
        nodes: {
          name: string
          startedAt?: string | null
          status: string
          conclusion: string | null
        }[]
      }
    }[]
  }
  status?: { contexts: { context: string; state: string }[] } | null
}

export function checkProgress(options?: { write?: (line: string) => void; now?: () => number }): {
  update(commit: CommitChecks): void
  heartbeat(): void
}
