import { defineConfig, globalIgnores } from 'eslint/config'
import nextVitals from 'eslint-config-next/core-web-vitals'
import prettier from 'eslint-config-prettier/flat'
import playwright from 'eslint-plugin-playwright'
import architecture from './eslint-rules/architecture.mjs'
import bannedUiWords from './eslint-rules/banned-ui-words.mjs'
import labClientImports from './eslint-rules/lab-client-imports.mjs'
import noCosmeticClassAssertions from './eslint-rules/no-cosmetic-class-assertions.mjs'
import noRawDateFormat from './eslint-rules/no-raw-date-format.mjs'
import noWidthLoopTests from './eslint-rules/no-width-loop-tests.mjs'
import settledCaptures from './eslint-rules/settled-captures.mjs'

const browserJourneys = 'tests/browser/**'
/** Capture cases whose screenshots must go through captureSettled. */
export const settledCaptureTests = ['capture save recovery copy']
const meddies = {
  rules: {
    architecture,
    'banned-ui-words': bannedUiWords,
    'lab-client-imports': labClientImports,
    'no-cosmetic-class-assertions': noCosmeticClassAssertions,
    'no-raw-date-format': noRawDateFormat,
    'no-width-loop-tests': noWidthLoopTests,
    'settled-captures': settledCaptures,
  },
}
const browserRestrictedImports = [
  'server-only',
  '**/server',
  '**/operations',
  '**/lib/http',
  '**/lib/medicine-storage',
]
const workerRestrictedImports = [
  'next',
  'next/**',
  'node:*',
  'react',
  'react/**',
  'server-only',
  '**/server',
  '**/operations',
  '**/components/**',
  '**/lib/http',
  '**/lib/medicine-storage',
]

// Route links keep link semantics: Base UI Button with nativeButton={false} adds role="button".
const routeLinkSyntax = {
  selector:
    "JSXAttribute[name.name='nativeButton'] > JSXExpressionContainer > Literal[value=false]",
  message: 'Render route links as <Link className={buttonVariants(...)}> instead.',
}
// "Now" comes from the server scheduling clock, so journeys can freeze it. `new Date(value)` is fine.
const wallClockMessage =
  'Do not read the wall clock. Use schedulingNow() on the server or useSchedulingClock() in the client; for elapsed browser time that is not scheduling time, such as animation frames, use performance.now().'
const wallClockSyntax = [
  { selector: "NewExpression[callee.name='Date'][arguments.length=0]", message: wallClockMessage },
  {
    selector: "CallExpression[callee.object.name='Date'][callee.property.name='now']",
    message: wallClockMessage,
  },
]
// Wall clock owners: the server scheduling clock, the schedule operations default, auth, whose
// session lifetime is real time by design, and tapped links, whose expiry the service worker sets.
export const wallClockOwners = [
  'src/features/schedules/server.ts',
  'src/features/schedules/operations.ts',
  'src/features/auth/server.ts',
  'src/features/auth/session-boundary.tsx',
  'src/features/device-registrations/tapped-links.tsx',
]

const eslintConfig = defineConfig([
  ...nextVitals,
  {
    files: ['src/**/*.{ts,tsx}', 'worker/**/*.{ts,tsx}', 'tests/**/*.{ts,tsx}'],
    plugins: { meddies },
    rules: { 'meddies/architecture': 'error' },
  },
  prettier,
  {
    files: ['src/**/*.ts'],
    rules: { 'no-restricted-syntax': ['error', ...wallClockSyntax] },
  },
  // Module size budget. Exemptions need an inline disable with a reason; test files get none.
  {
    files: ['{src,tests}/**/*.{ts,tsx}'],
    rules: { 'max-lines': ['error', { max: 400, skipBlankLines: true, skipComments: true }] },
  },
  {
    files: ['src/**/*.tsx'],
    rules: { 'no-restricted-syntax': ['error', routeLinkSyntax, ...wallClockSyntax] },
  },
  {
    files: wallClockOwners,
    rules: { 'no-restricted-syntax': ['error', routeLinkSyntax] },
  },
  // Internal words stay out of visible copy (docs/copy.md).
  {
    files: ['src/**/*.tsx'],
    plugins: { meddies },
    rules: { 'meddies/banned-ui-words': 'error' },
  },
  // Lab frame files render on the server: only components from client modules.
  {
    files: ['src/features/design-lab/**/frames.tsx', 'src/features/design-lab/**/*-frames.tsx'],
    plugins: { meddies },
    rules: { 'meddies/lab-client-imports': 'error' },
  },
  // Every UI date and time comes from the central date module (docs/copy.md).
  {
    files: ['src/**/*.{ts,tsx}'],
    ignores: ['src/lib/calendar-date.ts'],
    plugins: { meddies },
    rules: { 'meddies/no-raw-date-format': 'error' },
  },
  // Browser code reads through authenticated API routes, never server wiring or storage transport.
  {
    files: [
      'src/components/**/*.{ts,tsx}',
      'src/features/**/*.tsx',
      'src/features/*/queries.ts',
      'src/lib/session-query-client.ts',
    ],
    rules: {
      'no-restricted-imports': ['error', { patterns: browserRestrictedImports }],
    },
  },
  // Built frames render production code (docs/design/README.md#design-lab): no lab-only modules
  // and no styling of their own. These options replace the browser and src/**/*.tsx ones, so they
  // repeat them.
  {
    files: ['src/features/design-lab/built/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            { group: browserRestrictedImports },
            {
              regex: '^(\\.|@/features/design-lab/)(.*/)?(draft|approved)(/|$)',
              message: 'Built frames may not import draft or approved frames.',
            },
            {
              regex: '^(\\.|@/features/design-lab/).*-(parts|screens|drawers)$',
              message: 'Built frames may not import lab parts, screens or drawers.',
            },
          ],
        },
      ],
      'no-restricted-syntax': [
        'error',
        routeLinkSyntax,
        ...wallClockSyntax,
        {
          selector:
            "JSXOpeningElement[name.type='JSXIdentifier'][name.name=/^[a-z]/] > JSXAttribute[name.name='className']",
          message: 'Built frames take styling from production components, not className.',
        },
      ],
    },
  },
  // Worker code may consume neutral contracts/rules, never app wiring or browser policy.
  {
    files: ['worker/**/*.ts'],
    rules: { 'no-restricted-imports': ['error', { patterns: workerRestrictedImports }] },
  },
  {
    files: ['worker/http.ts', 'worker/commands.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            ...workerRestrictedImports,
            'drizzle-orm',
            'drizzle-orm/**',
            '**/schema',
            '**/doses/**',
            './medicines',
            './schedules',
          ],
        },
      ],
    },
  },
  // Component tests assert behavior, not styling (docs/verification.md). Exceptions need an
  // inline disable naming why the class is the behavior's only observable signal.
  {
    files: ['tests/**/*.test.tsx'],
    plugins: { meddies },
    rules: { 'meddies/no-cosmetic-class-assertions': 'error' },
  },
  // Browser journeys: role-first locators, web-first assertions, no fixed waits.
  {
    ...playwright.configs['flat/recommended'],
    files: [browserJourneys],
    plugins: { ...playwright.configs['flat/recommended'].plugins, meddies },
    rules: {
      ...playwright.configs['flat/recommended'].rules,
      // Width variants never earn a journey; exceptions need an inline disable with a reason.
      'meddies/no-width-loop-tests': 'error',
      // Owned capture cases screenshot through captureSettled (tests/browser/settled-capture.ts).
      'meddies/settled-captures': ['error', { tests: settledCaptureTests }],
      // Playwright fixtures call `use`, which is not a React hook.
      'react-hooks/rules-of-hooks': 'off',
      'playwright/no-wait-for-timeout': 'error',
      'playwright/no-wait-for-selector': 'error',
      'playwright/no-eval': 'error',
      'playwright/no-element-handle': 'error',
      // Raw CSS selectors live in locators.ts as named domain locators.
      'playwright/no-raw-locators': 'error',
      'no-restricted-syntax': [
        'error',
        {
          selector:
            'CallExpression[callee.property.name=/^(evaluate|evaluateHandle|evaluateAll)$/]',
          message:
            'Use a user-facing API, or add a commented escape hatch to tests/browser/actions.ts.',
        },
      ],
    },
  },
  { files: ['tests/browser/locators.ts'], rules: { 'playwright/no-raw-locators': 'off' } },
  { files: ['tests/browser/actions.ts'], rules: { 'no-restricted-syntax': 'off' } },
  // Override default ignores of eslint-config-next.
  globalIgnores([
    '.worker-build/**',
    '.cache/**',
    '.browser-artifacts/**',
    '.impeccable',
    // Default ignores of eslint-config-next:
    '.next/**',
    'out/**',
    'build/**',
    'next-env.d.ts',
    'experiments/**',
  ]),
])

export default eslintConfig
