# Tests

`pnpm test` builds the Worker bundle, then runs the Vitest projects in
`vitest.config.mts` (`unit`, `lint-rules`, `component`, `tooling`, `integration`). The `integration` project
runs the Worker bundle (`.worker-build`) in local workerd/D1; its auth and design-lab suites
also start `next start`, so they need a production build in `.next`. The `tooling` project
tests scripts, workflows and the journey harness
([required checks](../docs/verification.md#required-checks)). `pnpm verify:local` includes
every tooling suite alongside unit, lint-rule and component tests, regardless of changed paths
or Git availability. No tooling checks are change-selected or CI-only. Static-check failure
or interruption can prevent the test stage from starting; the runner summary names that skip
and warns about dev-stack cases skipped because fixed local ports were unavailable.

The `lint-rules` project runs the ESLint rule tests (`*-lint.test.ts`) without per-file
isolation, so the repo ESLint config loads once per run; each file still builds its own
`ESLint` instance and writes no module-level state.

```sh
pnpm test:unit                           # unit, lint-rules and component projects, no Worker build
pnpm test:unit tests/http.test.ts       # one file
pnpm test:unit medications-list          # files matching a name
pnpm test:related src/lib/save-messages.ts # tests importing these files
pnpm test:tooling                        # tooling project
pnpm test:integration                    # builds the Worker, then integration
```

Tests import `test` and hooks from `vitest` and use synthetic configuration and
identities. A test that never settles fails on its project's timeout; pass a per-test
timeout only when the test's own deadlines are longer, as the dev-stack tests do.

Browser journeys: [browser/README.md](browser/README.md). What each level should prove:
[verification](../docs/verification.md#cheapest-proof).

## Component tests

Component tests prove a screen's loading, refresh and failure states in seconds, without a
browser, server or Worker. They render the real feature component with React Testing
Library and jest-dom matchers. [`medications-list.test.tsx`](medications-list.test.tsx) is
the reference.

- **Network:** MSW (`helpers/msw-server.ts`) answers at the network layer. Each test adds
  its handlers with `server.use`, counting reads where needed. An unhandled request fails
  the test. Teardown also fails the test and names each scheduled dose with a pending save
  or Unconfirmed save check. Await those operations before the test returns.
- **Query:** each test creates a client with `createQueryClient()` (the session client
  stays out of tests). Seed existing query data with `setQueryData` and `updatedAt`.
- **Forms:** when filling a form is only setup, seed values through the
  [production session-draft restore path](../docs/client-state.md#session-drafts), as
  [`seedScheduleDraft`](helpers/schedule-draft.ts) does. Keep one full UI path for each form.
- **Next.js:** mock `next/navigation` with `vi.mock`. Link clicks change the view only inside
  `WithRouter` (`helpers/router.tsx`); without it, `next/link` ignores them.
- **Time:** `vi.useFakeTimers({ shouldAdvanceTime: true, advanceTimeDelta: 1 })`; wrap
  `vi.advanceTimersByTimeAsync` in `act` and pass it to `userEvent.setup({ advanceTimers })`.
  The 1ms tick matters: with the 20ms default, React's scheduler and MSW's zero-delay timers
  wait for the next tick at every step. A fixed library or polling delay is skipped with
  `vi.advanceTimersByTimeAsync`, never waited out. Keep the default `userEvent` delay so
  actions yield between steps.
- **Focus and reconnect:** dispatch real DOM events on `window` (`focus` or
  `visibilitychange`, then `offline` and `online`) so the app's listener wiring is proven.
- `helpers/component-setup.ts` unmounts, resets MSW handlers and restores real timers after
  each test.

Compare test cost with isolated file runs (`pnpm exec vitest run tests/<file>`) because
full-suite times vary with load.
