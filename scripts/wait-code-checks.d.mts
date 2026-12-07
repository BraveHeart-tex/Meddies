interface CodeRun {
  id: number
  head_sha: string
  head_branch: string
  head_repository: { full_name: string } | null
  event: string
  status: string
  conclusion: string | null
  html_url?: string
}

interface CodeJob {
  name: string
  status: string
  conclusion: string | null
}

export function codeCheckState(
  runs: CodeRun[],
  jobs: CodeJob[] | undefined,
  expected: { head: string; branch: string; repository: string },
): { result: 'pending' | 'passed' | 'failed'; run?: CodeRun; mode?: 'full' | 'markdown' }
