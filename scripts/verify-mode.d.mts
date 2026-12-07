type Selection = { mode: 'full' | 'markdown'; reason: string }

export function allowed(path: string): boolean
export function classifyDiff(raw: string | undefined): Selection
export function selectMode(
  context: { event?: string; ref?: string; base?: string; head?: string },
  git: (args: string[]) => string,
): Selection
