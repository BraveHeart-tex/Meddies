/** Select cases before Playwright boots fixtures; direct Playwright full runs stay unchanged. */
export function labCaptureSelection(prefix) {
  const scanner = prefix === '193-b-scanner'
  const review = '515-a1'.startsWith(prefix)
  return [
    scanner ? 'browser/lab-capture(-scanner)?\\.spec\\.ts$' : 'browser/lab-capture\\.spec\\.ts$',
    '--project=phone',
    `--grep=@lab-(frame${scanner ? '|scanner' : ''}${review ? '|review' : ''})\\b`,
  ]
}
