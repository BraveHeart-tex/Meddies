/**
 * Tooling tests prove scripts, workflows and the journey harness, not product behavior. They
 * form their own Vitest project. Local verification and CI run every suite, regardless of Git
 * impact: indirect inputs include dynamically loaded helpers, migration SQL, bundled Worker
 * source and runtime configuration. No tooling checks are CI-only.
 */
export const toolingTests = [
  'tests/agent-format-hook.test.ts',
  'tests/architecture-build.test.ts',
  'tests/browser-measure.test.ts',
  'tests/catalog-migration.test.ts',
  'tests/closeout-pr.test.ts',
  'tests/commitlint.test.ts',
  'tests/create-issue.test.ts',
  'tests/dev-server.test.ts',
  'tests/dev-stack.test.ts',
  'tests/duplicate-ids.test.ts',
  'tests/finish-issue.test.ts',
  'tests/generate-pr-evidence.test.ts',
  'tests/journey-build.test.ts',
  'tests/journey-server.test.ts',
  'tests/journey-worker.test.ts',
  'tests/lab-capture.test.ts',
  'tests/lab-check.test.ts',
  'tests/lab-compare.test.ts',
  'tests/line-budget.test.ts',
  'tests/lint-changed.test.ts',
  'tests/merge-check.test.ts',
  'tests/next-output-lock.test.ts',
  'tests/pre-commit.test.ts',
  'tests/pr-metadata.test.ts',
  'tests/refresh-pr-evidence-head.test.ts',
  'tests/release-guard.test.ts',
  'tests/release.test.ts',
  'tests/simulator-frames.test.ts',
  'tests/start-issue.test.ts',
  'tests/test-related.test.ts',
  'tests/today-imports.test.ts',
  'tests/verify.test.ts',
  'tests/verify-mode.test.ts',
  'tests/wait-pr.test.ts',
]
