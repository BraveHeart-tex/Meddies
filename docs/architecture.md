# Architecture

Next.js on Vercel calls a narrow private HTTPS Worker; Drizzle runs inside that Worker
against its D1 binding. Each layer below has one owner. Prefer direct feature calls over
configurable handler pipelines and generic command or repository frameworks.

## Source layout

Routes live in `src/app`, features in `src/features/<feature>`, shared code in
`src/components` and `src/lib`, and the Worker with its schema and `migrations/` in
`worker/`. `experiments/` holds isolated feasibility evidence with its own manifests and npm
locks, outside root app checks; the root has one pnpm lockfile.

## Environment

`.env.example` is the variable inventory: add new variables there with placeholder
values, and keep real values in ignored `.env.local` and `worker/.dev.vars`. Secrets stay
server-only, without `NEXT_PUBLIC_`. Missing auth configuration disables sign-in with
HTTP 503; missing database configuration renders an explicit unavailable state.

## Next.js layers

- **Routes** adapt HTTP to feature operations: they import shared HTTP policy and feature
  server entry points, and leave domain validation, database code and storage transport
  to the layers below. Auth.js stays its own protocol handler; the session endpoint keeps
  its human-readable errors.
- **`src/lib/http.ts`** owns mutation origin and content-type guards, no-store JSON and
  failure mapping, which reports each 503 once to Sentry
  ([error reporting](deployment.md#web-app-error-reporting)). **`src/lib/json-request.ts`** owns the default 4096-byte streamed JSON limit
  shared with the Worker.
- **Feature operations** (`src/features/*/operations.ts`) authenticate through
  `requireUser` before protected work, server pages included, and send the Worker owner
  IDs from the signed session ([authentication](authentication.md)). Schedules PUT keeps
  its compatibility order: reject invalid outcome or Skipped fields, then authenticate,
  then parse occurrence and intake details.
- **Contracts** own domain parsing and command and response types, legacy compatibility
  included. Contracts and `application-error.ts` are runtime-neutral: no Next.js, Node,
  `server-only`, environment or persistence imports.
- **Medicine types and quantities** have one runtime-neutral policy shared by browser forms,
  contracts and Worker validation. It defines supported types, their Quantity units, labels,
  numeric increments and safe bounds, defaults, stepping and quantity wording. Forms retain
  text conversion and error presentation; UI modules retain decorative rendering. Unknown
  types reject rather than inheriting another type's rules. A new type adds an explicit
  policy definition together with its first complete user path, any compatible persistence
  changes and focused evidence. Do not duplicate per-unit rules across layers.
- **Feature `server.ts`** owns server-only wiring and Worker response decoding.
  **`medicine-storage.ts`** owns the private capability, Access service-token headers, Worker URL, timeout, redirect
  policy and network and status mapping; domain envelopes are decoded in `server.ts`.
- **Browser code** is every `src/features/**/*.tsx` file and feature `queries.ts`; it
  reaches data through API routes only. Server composition (prefetch, dehydrate) lives in
  a feature `.ts` module marked `server-only`, such as `schedules/prefetch.ts`, or in
  `src/app/**`.

## Worker

The Worker trusts the shared capability as proof that Next.js authenticated the user. It
has no public browser API and no arbitrary SQL endpoint, and scopes every operation on personal
rows by owner.

- `worker/index.ts` owns the HTTP lifecycle, D1 and clock wiring and explicit dispatch, and
  wires the cron trigger and the scheduler command to dose reminders and refill pushes.
- `http.ts` owns capability authentication, route guards, bounded JSON, no-store
  responses and failure mapping. `commands.ts` decodes input into shared typed commands
  after those checks, keeping owner-first validation, defaults and legacy optional dates.
- `medicines.ts` and `schedules.ts` own feature persistence and snapshot composition.
  `doses/mutations.ts` owns ordinary dose saves; `doses/corrections.ts` owns correction, Clear dose
  and re-log revisions and retry reconciliation; `doses/queries.ts` the read
  contracts, `doses/occurrence.ts` owner-scoped occurrence context. `doses/unscheduled.ts` owns
  Unscheduled dose revisions, action retries and History date reads. `doses/history.ts` owns the
  Dose history read.
  `device-registrations.ts` owns Device registration writes and reads, `quiet-hours.ts` the
  account's Quiet hours reads and sets, and `medication-names.ts` its Medication names reads and
  sets. `snoozes.ts` owns the Snooze command. `catalog-products.ts` owns the Catalog product
  lookup, which reads no personal rows. `due-reminders.ts` owns the due-reminder operation,
  its Original reminder, Follow-up reminder and Snooze claims and Delivery attempts, and the
  provider port. `refill-pushes.ts` owns low-stock episode targeting and refill Delivery
  attempts, including Quiet hours deferral and the one-time launch cutoff. `fcm.ts` implements both
  provider ports with FCM HTTP v1. The `schedules.ts`,
  `doses/mutations.ts`, `snoozes.ts`, `due-reminders.ts`, `refill-pushes.ts` and `fcm.ts`
  headers state their invariants.
- SQL stays beside its behavior. Map selected rows to wire fields explicitly; snapshot
  null metadata and omitted mutation fields are compatibility contracts.
- Worker modules import only runtime-neutral contracts, scheduling rules, the Reminder link
  and errors, and HTTP and command modules stay free of persistence; ESLint enforces both.

## Persistence rules

These guarantees hold for every personal-data write. Request shapes live in each feature's
`contract.ts`; storage detail in the owning Worker module's header; product exceptions in the
[product docs](product/README.md).

- **Owner scope:** every read and write on personal rows is scoped by the signed session's
  owner ID; an unknown or another owner's row is `not_found`. Catalog products are shared
  reference rows with no foreign keys to or from personal tables, and lookups log no barcode
  values. Device registration tokens are stored for the sender and never returned or logged.
- **Atomic writes:** validation, the state change, its derived effects and the exact retry
  receipt commit in one statement or roll back together, through a receipt insert and
  database triggers. Triggers also bind writes from an older Worker during rollout: strength
  snapshots on each dose version, one intake Stock movement per dose version, Type checks and
  threshold clearing. Races are arbitrated by database constraints, not preflight reads. A
  refused write writes nothing.
- **Action identity:** every mutation carries an action UUID, kept with an immutable
  owner-scoped receipt. An exact retry is read by that ID before clock, revision or state
  validation and returns its original receipt, even after later edits, removal or deletion;
  the same ID with a changed payload returns conflict (409). Edits also name the expected
  revision (and, for doses, outcome) and append by compare-and-append. Deletion receipts
  outlive the Medicine and block creation replay. Dose saves never change the Medicine
  revision.
- **Immutable versions:** Schedule versions, dose revisions, strength periods and Unscheduled
  dose revisions are appended, never rewritten; originals keep their action ID, earlier
  versions keep their doses and outcomes, and reads project the latest revision. At equal effective instants the later strength revision wins
  for new doses. A version
  has one successor, so a replaced version rejects further edits. Occurrence identity is the
  Schedule version UUID plus its UTC due instant; clock conversion uses Istanbul's UTC+03:00
  rules, never the device timezone. Only times strictly after server confirmation produce
  occurrences, and a retry keeps that cutoff across midnight.
- **Clear dose and re-log:** Clear dose appends a cleared revision with its own receipt;
  reads omit the cleared outcome, Stock follows the latest revision, and unsent reminders and
  Snoozes recheck it at send time. A re-log appends under its own action UUID, which its retry
  replays. A save without one is rejected, since it cannot be told from a late retry of an
  attempt made before the clear; that attempt's UUID replays the original receipt. A cleared
  dose that a replaced Schedule version kept only for its outcome leaves reads and rejects new
  saves.
- **Send-time rechecks:** Quiet hours, Medication names, Snoozes and dose outcomes are read by
  the due-reminder operation at send time; setting them writes no reminder rows.
- **Wire mapping:** map selected rows to wire fields explicitly; snapshot null metadata and
  omitted mutation fields are compatibility contracts.

| Area                                               | Owner                                                        | Product rules                                                                                                    |
| -------------------------------------------------- | ------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------- |
| Medicines, Strength, archive, restore, delete      | `worker/medicines.ts`                                        | [medicine record](product/medication-domain.md#275---approved-medicine-record-rules-november-14-2026)            |
| Type correction                                    | `worker/medicine-type-correction.ts`                         | [types and units](product/medication-domain.md#medicine-types-and-quantity-units)                                |
| Stock, intake, count correction, refill, threshold | `worker/medicines.ts`, migrations `0026`, `0028`, `0030`     | [stock tracking](product/medication-domain.md#46---approved-stock-tracking-rules-november-19-2026) and following |
| Schedules, pause, resume, stop, archive stop       | `worker/schedules.ts`                                        | [scheduling](product/medication-domain.md#scheduling---approved-contract)                                        |
| Dose saves                                         | `worker/doses/mutations.ts`                                  | [dose logging](product/medication-domain.md#domain-and-dose-logging---approved-contract)                         |
| Corrections, Clear dose, re-log                    | `worker/doses/corrections.ts`                                | [Clear dose](product/medication-domain.md#594---approved-clear-dose-rules-december-5-2026)                       |
| Unscheduled doses                                  | `worker/doses/unscheduled.ts`                                | [Unscheduled](product/medication-domain.md#28---approved-unscheduled-dose-rules-november-13-2026)                |
| Dose history                                       | `worker/doses/history.ts`                                    | [Dose history](product/medication-domain.md#385---approved-dose-history-rules-november-17-2026)                  |
| Device registrations                               | `worker/device-registrations.ts`                             | [reminders](product/reminders.md#29---approved-device-registration-rules-november-16-2026)                       |
| Quiet hours, Medication names, Snoozes             | `worker/quiet-hours.ts`, `medication-names.ts`, `snoozes.ts` | [reminders](product/reminders.md)                                                                                |
| Catalog products                                   | `worker/catalog-products.ts`                                 | [Catalog](product/catalog-barcode.md)                                                                            |

Client retry and action-ID rules: [client state](client-state.md#saves).

## Schema changes

Write each migration by hand as the next numbered
`worker/migrations/NNNN_<name>.sql` and mirror it in the Drizzle tables in
`worker/schema.ts`. The local stack, tests and Release apply migrations in order. Keep
each one additive and backward compatible, since the old app with the new Worker and the
old Worker with the new schema coexist during release and recovery: a new column is
nullable or has a default. Leave applied migrations unchanged and repair forward with a
new one. A destructive change needs a separately planned expand/contract rollout and a
backup and recovery review. Never drop or rebuild a table with `ON DELETE CASCADE`
children: D1 executes those cascades even with `PRAGMA defer_foreign_keys = ON`, so
copying the parent rows back does not restore its children. In particular, do not reuse
migration 0017's `user_medications` rebuild now that stock movements, stock action
receipts and intake stock movements cascade from it. Use additive changes instead;
seed existing rows before later migrations in tests to prove they survive.

Catalog products are refreshed by data migration, not by hand. Replace
`worker/catalog-products.csv` and run `pnpm catalog:migration`: it rejects the whole file
on any invalid row, prints added, removed and changed GTINs against the committed CSV, and
writes the next `NNNN_catalog_data_<YYYY-MM-DD>.sql`, which deletes every Catalog product
and inserts the file in statements under D1's 100 KB limit. Roll back by generating a new
data migration from the previous CSV commit; the release's D1 Time Travel bookmark is the
emergency path. Tests skip data migrations unless they opt in with `catalogData`.

## Automated dependency checks

`pnpm lint` runs ESLint, Knip and `scripts/check-architecture.mjs`, an architecture-only pass that
inline `eslint-disable` cannot bypass. `eslint-rules/architecture.mjs` owns the module roles,
the runtime-neutral surface and the named exceptions, with fixtures in
`tests/architecture-lint.test.ts`; `tests/architecture-build.test.ts` proves Next.js rejects
indirect browser-to-server imports. Each violation names the boundary it crosses: move the
code to the layer that owns it; a new named exception changes the rule and its fixtures.

Knip fails on unused files, exports and dependencies. Remove what it reports. Code that only a
script, hook or URL reaches gets an entry in `knip.jsonc`, with the reason in a comment.
