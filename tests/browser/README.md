# Browser journeys

Playwright Test specs in `tests/browser/*.spec.ts`. Whether behavior earns one:
[when a journey is allowed](../../docs/verification.md#when-a-journey-is-allowed). How to
write and run them: [verification](../../docs/verification.md#browser-journeys).

## Running

Install the browser once with `pnpm exec playwright install chromium`, then use the
wrapper:

```sh
pnpm test:browser:build # every journey except @visual (CI's job)
pnpm test:browser:build tests/browser/medicine-add-drawer.spec.ts # only this spec, excluding @visual
pnpm test:browser:visual # only the @visual journeys, on phone
```

The wrapper always runs `pnpm worker:build`, runs the shared production build only when the
build is stale, then `playwright test --project=phone` with your arguments. `pnpm test:browser` (what CI
runs) also skips `@visual`. Outside CI,
global setup fails fast when a build input is newer than the wrapper success marker, or when
the matching success marker, `.next/BUILD_ID` or `.worker-build/index.js` is missing; rerun
through the wrapper. Run builds and journeys sequentially when they share `.next` or `.worker-build`.

Steps that create or delete generated Next.js files hold `.cache/next-output.lock` for one
checkout: `pnpm typecheck` (typegen and tsc), production builds, dev-mode journeys (global
setup to teardown) and `pnpm lab:capture`. A second holder fails before starting and names
the running one; rerun it after that finishes. Holders release on failure, a killed holder's
lock is replaced on the next run, and nested wrappers re-enter. `pnpm dev` holds nothing.

**Dev mode** for iterating on one spec needs the Worker bundle, including in a fresh
worktree. After `pnpm install` and the browser install above, stop any running
`pnpm dev` or `pnpm dev:stack` first (they share the `.next/dev` lock), then run:

```sh
pnpm worker:build
MEDDIES_BROWSER_DEV=1 pnpm test:browser tests/browser/medicine-add-drawer.spec.ts
```

This starts `next dev --webpack` per test with no production build. StrictMode double
effects and on-demand compilation make dev mode iteration-only: confirm streaming, request
counts, layout shift and Back/Forward scroll restoration with the wrapper
(`pnpm test:browser:build`) before trusting them. `next dev` does not prefetch, so
cold-navigation journeys need the production build.

**Does it fail without the change?** Run it on the commit before the change in a separate
worktree instead of stashing, or read that commit's Release run:

```sh
git worktree add ../meddies-base <commit>^
cd ../meddies-base && pnpm install && pnpm test:browser:build tests/browser/medicine-add-drawer.spec.ts
git worktree remove ../meddies-base
```

**Failures** keep a trace, screenshot and redacted `service.log` in ignored
`.browser-artifacts/` (cleared each run); open a trace with
`pnpm exec playwright show-trace <path>/trace.zip`. CI uploads that folder as
`browser-artifacts-<attempt>`.

## Projects

`phone` is Chromium at the iPhone 17 CSS size (402x874, portrait), not WebKit, iOS or an
installed PWA, and what `pnpm test:browser` selects; a bare `pnpm exec playwright test` runs
the configured project. Safari toolbars and safe areas shrink the usable height below 874px,
so assert that content scrolls rather than relying on the full height.

## Fixtures

Each spec declares `test.use({ journey: { auth, storage, initialScheduleTime, seed } })`.
[`fixtures.ts`](fixtures.ts) splits the harness by lifetime:

- **Per Playwright worker:** one local Worker (Miniflare,
  [`journey-worker.ts`](journey-worker.ts)) with its D1 database migrated once, and its
  Worker secret. The first journey that declares `storage` starts it.
- **Per test:** the Next.js server and port, the Worker proxy with its rules and request
  log, the clock file, and the D1 database emptied before `seed` runs. A journey without
  `initialScheduleTime` gets real time on the Worker, never an earlier journey's clock.

- **Auth** is a short-lived synthetic Auth.js session; no Google provider or real
  credentials. `app.api` and `page.request` act as the signed-in user; the `request`
  fixture stays anonymous.
- **Duplicate ids:** the `page` fixture fails a journey, unless tagged `@visual`, when its
  page ends with two elements sharing an id ([`actions.ts`](actions.ts)): the trace a
  streamed boundary rendered twice leaves.
- **Device registration:** `registerDevice(app)` in
  [`device-registration.ts`](device-registration.ts) registers a synthetic installation the
  contract parser accepts; never hand-write installation IDs or tokens.
  [`snooze-capture.spec.ts`](snooze-capture.spec.ts) is the example.
- **Clock:** every journey that depends on the date or time declares
  `initialScheduleTime`, freezing the scheduling clock for Next.js, the Worker and the
  browser (`useSchedulingClock()`); `app.setScheduleTime` moves it. Auth stays real time so
  sessions stay valid. Use `page.clock` only to advance elapsed time, installed at the
  real current time.
- Spec files run on three workers locally and in CI. After the flake fixes, three was the
  fastest count with no failures in the repeated 2/3-worker trial
  ([#245](https://github.com/BraveHeart-tex/Meddies/issues/245)). Dev mode stays serial
  because it shares the `.next/dev` lock. Retries stay zero, and tests within a file run serially.

## Worker controls

`page.route` sees only browser requests. With `storage`, a Node proxy
([`worker-proxy.ts`](worker-proxy.ts)) sits between Next.js and Miniflare, controlled through
`app.worker`. Seeding and the `/api/session` readiness check bypass it. Product code has no
test hooks.

Next.js calls the Worker as `POST /medicines` or `POST /schedules` with an `operation` in
the body, so rules match a `WorkerRoute`: method, path prefix and optional operation, e.g.
`{ method: 'POST', path: '/schedules', operation: 'listOutcomes' }`.

- `hold(route)`: the Worker runs the request; the response to Next.js waits.
- `release(route?)`: sends held responses matching `route` (all when omitted) and drops the
  hold rules it covers. A broader rule, such as `{ method: 'POST', path: '/' }`, stays
  until released with a route that covers it.
- `fail(route, status)`: answers with `status` without reaching the Worker.
- `delay(route, ms)`: a fixed delay, only when a case needs one; prefer `hold`.
- `clear()`, `held(route?)`, `requests(route?)`: the timing log (method, path, operation,
  status, monotonic `start` and `end`).

## Streaming evidence

[`streaming.ts`](streaming.ts) turns Worker rules into evidence without duration
thresholds:

- `expectReadsOverlap(worker, routes)`: every route has a held request, so all started
  before any was released.
- `expectStreamingOrder(worker, { routes, fallback, content })`: the fallback shows while a
  read is held, then content replaces it after release.
- `routeRender(route)` ([`worker-proxy.ts`](worker-proxy.ts)) is a rule for a page with no
  Worker read ahead of its route fallback (Settings, sign-in error, History before its session
  resolves): hold it to keep the page unresolved through `holdRouteRender`. The fixture alone
  sets the variable that enables that seam, so the app never waits on it outside journeys.
- `blockPrefetch(page, path)` aborts router prefetches for the target; `expectBlocked()`
  asserts one was aborted. Install it before the linking page loads.

Route journeys hold their reads first, then navigate: `page.goto(url, { waitUntil:
'commit' })` for a direct load (a held stream never fires `load`), or a link click after
`blockPrefetch` for a cold client navigation. Then call both assertions.
[`today-streaming.spec.ts`](today-streaming.spec.ts) is the reference, including failure with
`fail(route, 503)`, the request counter and a layout-shift budget.

## Request counts and layout shift

**Request counter** ([`requests.ts`](requests.ts)): `countApiRequests(page, app.origin)`
counts browser requests per app API path, any method, query ignored. Server reads never
appear, so zero proves hydration reuse. Start it before `page.goto`, `reset()` just before
a client navigation, and read it after content is visible (on a direct load, after
`waitForLoadState('load')`).

**Layout helper** ([`layout.ts`](layout.ts)): `trackLayout(page, viewport)` observes
`layout-shift` from the next document, so call it before `page.goto`; call `start()` just
before a client-navigation click. `snapshot(stage)` records shell boxes; `result()`
returns `cumulativeLayoutShift`, `shifts`, `inputShift(s)` and the snapshots. New checks
follow the [viewport rule](../../docs/verification.md#writing-a-journey). Limits:

- Chromium only (Layout Instability API), not WebKit or a real iPhone.
- A plain sum since the start, not web-vitals' session window, so long loads score higher.
- Shifts within 500ms of input are excluded, so cold-navigation numbers undercount; budget
  against direct loads.
- Inserted or removed elements are not shifts: compare `fallback` and `loaded` snapshot
  boxes to catch geometry jumps.

## Loading captures

The `@visual` journeys are `history-spacing`, `cozy-visual`, `loading-capture` and
`screen-capture`.

[`capture.ts`](capture.ts) produces opt-in review artifacts, never a CI baseline.
`loading-capture.spec.ts` registers routes (name, path, fallback and content locators). The
helper holds every Worker read (or the route's `hold`, for a route fallback), saves the
fallback, releases and saves the loaded page, and writes `loading-capture.json` (case, status labels, overflow, shell boxes).

```sh
MEDDIES_VISUAL_OUT=/tmp/meddies-capture pnpm test:browser:visual loading-capture
MEDDIES_VISUAL_OUT=/tmp/meddies-capture MEDDIES_CAPTURE_ROUTES=today MEDDIES_CAPTURE_CASES=phone,reduced-motion pnpm test:browser:visual loading-capture
```

Cases: `phone` (402x874, the default) and `reduced-motion` (402x874), or
a typed `CaptureCase[]` for a specific risk. Omitting `MEDDIES_CAPTURE_ROUTES` selects all
registered routes; unknown or empty route and case selections fail. A route that loads in the client uses its client loading status as
the fallback.

## Screen captures

The `screen-capture*.spec.ts` files share one journey ([`screen-capture.ts`](screen-capture.ts)).
`screen-capture.spec.ts` signs in, seeds one medicine (`…0d0001`) with a daily 08:00
schedule (`…0d0002`) at 09:00 on 15 June 2035, and screenshots each path in
`MEDDIES_SCREENS` once loading fallbacks are gone. All captures use 402x874 with normal text.
Paths must be Today (`/`) or Medications (`/medications…`); the run fails on horizontal
overflow.

Every other case is opt-in by flag. Find the screen here, then run
`<FLAG>=1 MEDDIES_VISUAL_OUT=<dir> pnpm test:browser:visual screen-capture --grep "<test>"`.
For a new state of a screen already listed, extend that case rather than writing a new spec.

| Flag                            | Screen and states                                                                     | Test (`--grep`)                              | Spec                                 |
| ------------------------------- | ------------------------------------------------------------------------------------- | -------------------------------------------- | ------------------------------------ |
| `MEDDIES_DOSE_CAPTURE`          | Dose drawer: Taken form loading and loaded, older dose from History, Unscheduled dose | capture older and Unscheduled dose drawers   | `screen-capture-doses.spec.ts`       |
| `MEDDIES_CLEAR_CAPTURE`         | Dose drawer: Clear dose confirm and recovery                                          | capture Clear dose confirmation and recovery | `screen-capture-doses.spec.ts`       |
| `MEDDIES_LOG_DOSE_CAPTURE`      | Log a dose: dose choice and its Taken form                                            | capture Log a dose choice and its Taken form | `screen-capture-log-dose.spec.ts`    |
| `MEDDIES_GROUP_CAPTURE`         | Group dose drawer: form, recovery, conflict                                           | capture group dose                           | `screen-capture-group-doses.spec.ts` |
| `MEDDIES_HISTORY_CARDS_CAPTURE` | History: selected past day cards                                                      | capture the selected past day cards          | `screen-capture-doses.spec.ts`       |
| `MEDDIES_COPY_CAPTURE`          | Empty, no-schedule and future-schedule copy                                           | capture schedule copy at normal text         | `screen-capture-doses.spec.ts`       |
| `MEDDIES_AMOUNT_CAPTURE`        | Schedule Amount inputs                                                                | capture schedule amount inputs               | `screen-capture-doses.spec.ts`       |
| `MEDDIES_RECORD_CAPTURE`        | Medication record forms, Edit details groups                                          | capture medication record forms and recovery | `screen-capture-record.spec.ts`      |
| `MEDDIES_SAVE_CAPTURE`          | Save recovery and receipts                                                            | capture save recovery copy                   | `screen-capture-recovery.spec.ts`    |
| `MEDDIES_READ_CAPTURE`          | Read recovery: unavailable and cached screens                                         | capture read recovery copy                   | `screen-capture-recovery.spec.ts`    |
| `MEDDIES_STOCK_CAPTURE`         | Stock row, stock Drawer, Stop tracking                                                | capture the Stock row and stock Drawer       | `screen-capture-stock.spec.ts`       |
| `MEDDIES_LOW_STOCK_CAPTURE`     | Low-stock alert states                                                                | capture low-stock alert states               | `screen-capture-stock.spec.ts`       |
| `MEDDIES_ARCHIVED_CAPTURE`      | Archived medications                                                                  | capture archived medications                 | `screen-capture-manage.spec.ts`      |
| `MEDDIES_ARCHIVE_CAPTURE`       | Medication archive                                                                    | medication archive                           | `screen-capture-manage.spec.ts`      |
| `MEDDIES_RESTORE_CAPTURE`       | Medication restore                                                                    | medication restore                           | `screen-capture-manage.spec.ts`      |
| `MEDDIES_DELETE_CAPTURE`        | Medication deletion                                                                   | medication deletion                          | `screen-capture-manage.spec.ts`      |
| `MEDDIES_TOAST_CAPTURE`         | Long-label and two stacked confirmation Toasts                                        | long label confirmation, two stacked         | `screen-capture-manage.spec.ts`      |
| `MEDDIES_ADD_CAPTURE`           | Cold Add medicine recording (video)                                                   | capture one Add tap while the list streams   | `screen-capture.spec.ts`             |
| `MEDDIES_FOCUS_CAPTURE`         | Add medicine row focus                                                                | capture Add medicine row focus               | `screen-capture.spec.ts`             |

```sh
MEDDIES_VISUAL_OUT=/tmp/meddies-screens MEDDIES_SCREENS='/,/medications,/medications?medicine=00000000-0000-4000-8000-0000000d0001' pnpm test:browser:visual screen-capture
```

For Today, Medications and History empty states and the History count, capture each
state once at 402x874 with normal text (9 screenshots named `copy-…-402.png`):

```sh
MEDDIES_COPY_CAPTURE=1 MEDDIES_VISUAL_OUT=/tmp/meddies-copy pnpm test:browser:visual screen-capture --grep "schedule copy"
```

Record forms include the Detail correction form, Change strength, Strength history, validation with
keyboard focus, offline and conflict recovery (6 screenshots named `record-…`). Save
feedback includes offline, conflict, Unconfirmed save, changed details and Skipped
(5 screenshots named `save-…-402.png`). These use normal text at 402x874 and retain their
interaction assertions. The save recovery case also captures each scheduled and Unscheduled
success receipt once at 402x874 with normal text (4 screenshots named
`receipt-…-form-402.png` and `receipt-…-402.png`); the Unscheduled receipt saves under reduced
motion, and each receipt's Toast transitions transform and opacity, or only opacity under
reduced motion. It checks the drawer heading, Amount name,
reachable save action, no horizontal overflow and the receipt's polite live announcement. It
asserts the drawer's real opening and short swipe-return, then screenshots only through
`captureSettled` (`settled-capture.ts`), which finishes finite animations and waits for a
visible Drawer to rest; `meddies/settled-captures` fails a direct screenshot in that case. Run
all three affected capture groups in one invocation:

```sh
MEDDIES_RECORD_CAPTURE=1 MEDDIES_COPY_CAPTURE=1 MEDDIES_SAVE_CAPTURE=1 MEDDIES_VISUAL_OUT=/tmp/meddies-recovery pnpm test:browser:visual screen-capture --grep "record forms|schedule copy|save recovery"
```

Read recovery captures unavailable and cached Today, Medications and detail states, an
unknown schedule, unavailable History and the not-found page once at 402x874 with normal text
(8 screenshots named `read-…-402.png`). `read-review.json` records each state's viewport and
accessible outline without a text-size override:

```sh
MEDDIES_READ_CAPTURE=1 MEDDIES_VISUAL_OUT=/tmp/meddies-read pnpm test:browser:visual screen-capture --grep "read recovery"
```

Archived medications captures the empty state, then archives the seeded medicine and captures
the Medications entry, the list and the archived detail with keyboard focus (4 screenshots named
`archived-…-402.png`):

```sh
MEDDIES_ARCHIVED_CAPTURE=1 MEDDIES_VISUAL_OUT=/tmp/meddies-archived pnpm test:browser:visual screen-capture --grep "archived medications"
```

Deletion confirmation and the Medications result (2 screenshots at 402x874) also check keyboard
focus and swipe dismissal, including refusal while pending:

```sh
MEDDIES_DELETE_CAPTURE=1 MEDDIES_VISUAL_OUT=/tmp/meddies-delete pnpm test:browser:visual screen-capture --grep "medication deletion"

```

A long label's confirmation Toast at 320x693 (1 screenshot, `toast-long-label-320.png`) checks
that the label wraps, Dismiss stays 44px and nothing scrolls horizontally:

```sh
MEDDIES_TOAST_CAPTURE=1 MEDDIES_VISUAL_OUT=/tmp/meddies-toast pnpm test:browser:visual screen-capture --grep "long label confirmation"
```

Two stacked confirmation Toasts at 402x874 (2 screenshots, `toast-stack-collapsed-402.png` and
`toast-stack-expanded-402.png`) check the older Toast peeking behind, scaled, and the hovered
stack fanned out with a Dismiss on each:

```sh
MEDDIES_TOAST_CAPTURE=1 MEDDIES_VISUAL_OUT=/tmp/meddies-toast pnpm test:browser:visual screen-capture --grep "two stacked"
```

Archive confirmation and the archived detail it lands on (2 screenshots at 402x874) also check
keyboard focus and swipe dismissal, including refusal while pending:

```sh
MEDDIES_ARCHIVE_CAPTURE=1 MEDDIES_VISUAL_OUT=/tmp/meddies-archive pnpm test:browser:visual screen-capture --grep "medication archive"
```

Restore confirmation and the restored detail (2 screenshots at 402x874) check the same keyboard
focus and swipe dismissal, plus Log a dose before Set schedule:

```sh
MEDDIES_RESTORE_CAPTURE=1 MEDDIES_VISUAL_OUT=/tmp/meddies-restore pnpm test:browser:visual screen-capture --grep "medication restore"
```

An older dose opened from History, Log a dose and a saved Unscheduled dose (5 screenshots named
`dose-…-402.png`) also check focus returns to the Taken at row:

```sh
MEDDIES_DOSE_CAPTURE=1 MEDDIES_VISUAL_OUT=/tmp/meddies-dose pnpm test:browser:visual screen-capture --grep "older and Unscheduled"
```

The Stock row with a count, the stock Drawer, its Stop tracking confirm and the row after the
confirmed stop (4 screenshots named `stock-…-402.png`) also check focus returns to the row:

```sh
MEDDIES_STOCK_CAPTURE=1 MEDDIES_VISUAL_OUT=/tmp/meddies-stock pnpm test:browser:visual screen-capture --grep "Stock row and stock Drawer"
```

Low-stock alert's off/set rows, empty, validation, saving and recovery drawers, and low notices
on Medication detail and Medications (with keyboard focus checks):

```sh
MEDDIES_LOW_STOCK_CAPTURE=1 MEDDIES_VISUAL_OUT=/tmp/meddies-low-stock pnpm test:browser:visual screen-capture --grep "low-stock alert states"
```

Schedule Amount inputs (#265) add a second Clock time row with a plural amount, then open the
Interval Amount sheet on the seeded medicine's Change schedule (2 screenshots named
`amount-…-402.png`); singular and plural rows must share one input width:

```sh
MEDDIES_AMOUNT_CAPTURE=1 MEDDIES_VISUAL_OUT=/tmp/meddies-amount pnpm test:browser:visual screen-capture --grep "schedule amount"
```

`cozy-visual` saves design-review screenshots at the running project's viewport; set
`MEDDIES_VISUAL_OUT` to keep them outside `.browser-artifacts/`.

## Locators

Enforced by lint in `tests/browser/**`:

- Prefer role, then label, then text, then a domain `data-*` id such as `data-dose-id`.
- Raw CSS selectors live only in [`locators.ts`](locators.ts) as named domain locators, such
  as `doseRow(page, dueAt)`.
- `page.evaluate` lives only in [`actions.ts`](actions.ts), each helper commented with why no
  user-facing API works.
- Wait with web-first assertions.
