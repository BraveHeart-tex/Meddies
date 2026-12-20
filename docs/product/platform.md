# 06 - Architecture, Storage & Integration

How it is built and run: [architecture](../architecture.md) and [deployment](../deployment.md).
Spike history lives in #3-#7.

<a id="selected-architecture-and-evidence-status"></a>

## Selected architecture

- **App:** Next.js mobile-first PWA on Vercel.
- **Data:** Cloudflare D1 with Drizzle, reached only through an authenticated Cloudflare Worker
  called by Vercel Node. D1 was chosen for low cost and low operations at a very small audience.
- **Scheduling:** a Worker Cron Trigger every minute, with an authenticated command for the
  approved [cron-job.org](http://cron-job.org) alternative (#30).
- **Push:** Firebase Cloud Messaging.
- **Catalog:** indexed D1 tables kept separate from user records.
- **No Redis** without a measured need. Standard Web Push, Neon/PostgreSQL and an external
  scheduler are conditional fallbacks, not parallel deployments; no D1 blocker warrants one.
  Keep shared behavior independent of invocation transport; avoid generic multi-provider
  frameworks without a measured need.

## Frontend streaming, Query and session contract - approved November 6, 2026

#82 approved streamed, server-prefetched sections that hydrate TanStack Query, which owns browser data for the session. What the user sees: the [session contract](./ux-journeys.md#session-contract) in topic 02. How it is built: [Next.js](../nextjs.md) and [client state](../client-state.md).

## Data ownership boundaries

- **Catalog:** Infrequently changing Turkish medication identifiers and labels, with an ingest/update process.
- **User medications:** Personal medication instances and their configuration.
- **Schedules / dose occurrences:** What should happen and when.
- **Dose outcomes:** What the user explicitly confirmed, kept distinct from notification events.
- **Notification delivery:** Subscriptions, delivery attempts, retries and scheduling state.
- **Inventory:** Remaining count and refill thresholds.

These are conceptual modules, not a finalized table schema.

## Operational requirements

- Reliable reminders and idempotent dose confirmations.
- Cost discipline, particularly avoiding database plans with idle-instance friction.
- Explicit privacy/security review: this involves personal medication information.
- Device-realistic iOS/Android installation, permissions and push tests.
- Observability sufficient to distinguish scheduled delivery, provider acceptance, user receipt and explicit intake.
- Online writes and in-memory session recovery follow the topic 02 [session contract](./ux-journeys.md#session-contract).

## Approved operations, privacy and recovery requirements

- Private Google identity limited to an allowlist of approved accounts, each with its own data; server-side ownership checks and private deployment configuration; no hard-coded global user. Personal medication/catalog storage remain logically separate, and catalog replacements must never modify personal history.
- D1/Drizzle migrations and constraints; atomic intake+stock reconciliation and safe concurrent reminder claims. Stable action IDs/revisions and provider-attempt recording must handle duplicate/retry ambiguity. DB writes and external push submission are **not** a single atomic transaction.
- International hosting permitted. Minimize personal data; exclude medication details, OAuth secrets, notification endpoints and push credentials from routine logs and scheduler responses. No advertising analytics.
- Daily encrypted backups independently stored from D1, retained up to **30 days**; independently recoverable keys, tested decryption/restore, failed-backup monitoring and deletion-safe restore/replay protection. Time Travel is supplemental. Recovery targets are at most **24 hours of disaster data loss** and service restoration within **24 hours** (targets, not guarantees).
- Worker logs (#61): one event per command and per scheduler run, and one app gateway failure event, each limited to closed-list fields. No owner IDs, request bodies, headers, medication details, Device registration tokens, credentials or error messages; invocation logs stay off. Exact fields and causes: [Worker logs](../deployment.md#worker-logs).
- Web app error reporting (#643): Bora approved on December 4, 2026 sending error messages and stack traces from the Next.js app, in the browser and on the server, to Sentry on the free plan, with every request traced. Error capture and tracing only: no Session Replay, feedback widget, Sentry Logs or push service worker monitoring. Sentry never receives user identity, IP addresses, request or response bodies, headers, cookies, query strings or medication details, in errors, traces or breadcrumbs, whatever Sentry's own settings. The browser sends directly to Sentry, not through a Meddies route; nothing is sent without `NEXT_PUBLIC_SENTRY_DSN`, which only Vercel Production sets; source maps are deleted from the public build output after upload. Setup and the filter: [Web app error reporting](../deployment.md#web-app-error-reporting).
- Monitor stalled reminder processing independently of website uptime (#61). After each **Healthy run** the Worker pings an external check through a private secret; the ping carries no data, a failed ping never fails the run and an unhealthy run sends nothing. Missing pings email the maintainer once when down and once on recovery. Exact Healthy run predicate, timing and stall drill: [Reminder processing heartbeat](../deployment.md#reminder-processing-heartbeat).
- Complete a one-week real-iPhone trial alongside the existing reminder method before relying on Meddies daily.
- Free-tier-first cost discipline; approximately **USD 5/month plus measured usage** is acceptable if justified. Do not add Redis, a separate queue, multiple databases, a Google scheduler or microservices without evidence of need.

## Verification boundaries

- **Behavioral:** Verify shared application operations for schedules, dose records, reminders, inventory and online retry/recovery with controlled time and observable state, not only internal function calls.
- **Integration:** Exercise real database migration/constraints, atomic intake+stock, concurrent claims, authentication/ownership, provider submission, and encrypted backup restoration.
- **User and device:** A focused set of browser accessibility, cached-navigation and online uncertainty/conflict journeys plus mandatory real-iPhone closed-app/locked-device notification and deep-link tests. Browser or simulator tests do not establish iPhone push delivery.
- **Failures:** Cover retries, partial acceptance, stale dose writes against tracked Stock, stale reminder processing, backup failures, history/account deletion, and deleted-account suppression on restore. Topic 02 governs session and export/deletion expectations.

<a id="feasibility-evidence-and-remaining-gates"></a>

## Evidence limits

The spikes (#3-#7) proved only narrow runtime properties. Before any production-readiness claim,
record evidence for: sustained throughput, capacity, long-term quotas and pricing; the full
production schema and final revocation and ownership policies; provider delivery guarantees and
real-iPhone delivery; minute scheduler reliability; and an automated daily backup schedule, independent key custody, live
restore and deleted-account safety on restore.
