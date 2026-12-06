# Client state

What the browser keeps between screens: pending saves, unconfirmed saves, session drafts
and the Query cache, and how session end clears them. What the user sees is the
[session contract](product/ux-journeys.md#session-contract) in topic 02; this doc is how the
browser implements it. Screen states follow [DESIGN.md](../DESIGN.md#loading-and-saving).

All private client state lives in memory, in one browser Query client per authenticated
session (`src/lib/session-query-client.ts`, [Next.js](nextjs.md#query-ownership)). No
browser storage is used. Losing it on reload, app closure or browser eviction is accepted.

## Saves

- **One action ID per attempt.** The browser generates an action UUID per user attempt and
  reuses it, with the identical payload, on every retry, so Worker idempotency returns the
  original outcome instead of writing twice. Edited values start a new attempt with a new
  ID. Dose saves send it too, so a re-log after Clear dose confirms from a revision bearing
  that ID. Corrections also send the expected revision. Attempts are never replayed after
  reload.
- **Lifetime.** Save tracking lives above routes. Pending saves and their failures survive
  unmount and navigation, stay visible app-wide, and are never cancelled by navigation.
  The session feedback host reports confirmation or recovery through the app Toast host.
- **Dose saves** live in the session dose save store (`dose-saves.ts`). A pending save
  survives the drawer and Today, its row badge reads the store, and a result with no
  drawer watching arrives as a Toast. Unscheduled dose saves (log, change, remove) work the
  same way in `unscheduled-saves.ts`; a removal has no read evidence, so only its retry
  confirms it.
- **Clear dose** shares the session dose save store. Its retry keeps the action ID, expected outcome, expected revision and exact payload. Only its matching command receipt confirms it; missing outcomes in reads never do. A pending or unconfirmed clear keeps its recovery row even when a History read omits a replaced-only dose. The receipt publishes no outcome to Today and the cached History date, removes replaced-only doses, and rereads Stock and Dose history. Session-owned clear revisions prevent stale reads, hydration and replayed older receipts from restoring outcomes; a higher re-log revision can pass them.
- **Snooze saves** live above routes in `snoozes/saves.ts`, with the same action ID and
  payload retained for an Unconfirmed retry. Snooze uses inline drawer feedback, with no
  Toast. A receipt publishes to Today and the cached History date; browser reads take an
  ordering version before starting, so a pre-confirmation read or untagged hydration cannot
  erase a confirmed result. A later browser read can clear a sent or dropped pending Snooze.
  A `pending` rejection refreshes the loaded dose reads and never clears an existing Snooze.
  Session end clears attempts and prevents late responses from publishing.
- **Medicine deletion** confirms only from its matching command receipt, never absence from a list.
  Confirmed deletion IDs stay in memory for the session, beyond list garbage collection; reads,
  hydration and replayed creation receipts cannot restore them.
- **Medicine stock** on, off, Count correction, Refill and Low-stock threshold confirm only from a record bearing their action ID, revision + 1
  and the requested stock (the server total for a Refill, or the requested threshold including off), so a count shows only once the server has it. After cancelling older
  medicine reads they publish that record; revision merges keep a delayed read from showing the
  old count. A confirmed dose save, Unscheduled log, change or removal changes Stock without a
  revision, so it invalidates medicine reads; the fresh read cancels any older one in flight, so
  only the server's count shows.
- **Type Detail correction** reviews the saved Medicine and its Schedule versions and doses before
  submitting explicit repairs. A review is advisory. The save checks both the Medicine revision
  and the review version so a dose or Schedule write can require a fresh review. An Unconfirmed
  retry keeps the original action ID and submitted payload and returns its original receipt.
  A fresh read can confirm the same action ID at the expected successor revision. Either
  confirmation cancels older reads before publishing the corrected Type, amounts and Stock,
  then returns to Medication detail with “Details saved” if final review is still open.
  Dose history reloads its affected pages and totals. An outstanding attempt restores its
  final review after navigation. When offline, final review keeps the Session
  draft visible and disables Connect to save. Reconnect requires an explicit save or retry.
  A definite rejection keeps the draft editable.
  Review saved medication discards a stale draft only after a fresh read succeeds.
- **Medicine archive** confirms only from a record bearing its action ID, revision + 1 and
  `archivedAt`. After cancelling older reads it publishes that record and the head Schedule
  version's stop successor (the server's, keyed by the action ID). Schedule versions only advance
  in snapshot merges, so late reads and hydration cannot return the Medicine to future doses.
  The published stop carries `archiveStop` like the server's.
- **Medicine restore** confirms only from a record bearing its action ID, revision + 1 and no
  `archivedAt`. After cancelling older reads it publishes that record and invalidates medicine
  and schedule reads; it changes no Schedule version. Revision merges keep a delayed archived
  read or hydration from returning it to Archived medications.
- **Unscheduled doses** have no read of their own: Today's snapshot read and each History
  date read carry their date's Unscheduled doses and seed `['schedules', 'unscheduled', date]`.
  A confirmed change or removal stays cached at its new revision, so a stale read never
  restores it.
- **Optimistic doses.** The pending badge on Today and History rows, and Dose history's
  overlay below, are the only optimistic state; nothing is written to the cache before the
  server confirms. A confirmed record,
  from either view, is written into Today's snapshot when the dose is due today and into
  the dose's cached History date, then those exact query keys reconcile. Merges never move
  a revision back, so stale reads and late hydration cannot undo it.
- **Dose history** lays the medication's pending and unconfirmed dose and Unscheduled saves
  over its read (`dose-history/view.ts`): an attempted intake shows in place of the dose it
  changes, or as a new dose, marked as saving and counted in its totals; a pending skip or
  removal keeps the dose, marked. Any confirmed dose record or Unscheduled save rereads every
  Dose history.
- **Detail correction receipts** amend loaded dose snapshots only for the selected Strength
  revision, after cancelling older reads. Dose-edit revisions stay unchanged; equal-revision
  reads and hydration keep those confirmed facts. Strength changes leave earlier snapshots alone.
- **Server-confirmed only.** Medicine setup, schedule edits and snooze show no optimistic
  state, and new writes need connectivity.
- **Turn on and Turn off notifications** show On or Off only from a confirmed save, removal
  or registration read. Their attempts share the session's mutation cache, so a pending save
  and its failure survive navigation; a Turn on retry resends the same installation ID and
  token. The browser remembers only the installation ID of a confirmed registration
  (`localStorage`), which survives session end so launches and Sign out can renew or remove it.
- **Turn on and Turn off quiet hours or medication names** show On or Off only from a
  confirmed save or a read of the saved value. Each preference's attempts share the session's
  mutation cache; a retry of an unconfirmed save resends the same change and action ID, and an
  unconfirmed save rereads the saved value.
- **Definite rejection** clears only that save's pending state and writes no cache, never
  touching a newer unrelated save. HTTP 400, 403, 413 and 415 reject the save: validation,
  origin, body-size and content-type refusals happen before any write.
- **Unconfirmed save.** A timeout or lost response keeps the attempted details and action
  ID, reconciles, and offers a retry of the same request. Network failures and HTTP 5xx
  remain unconfirmed. Unconfirmed dose saves stay on their rows, are rechecked on focus
  and reconnect by reading Today (dose due today) or
  the dose's History date, and confirm once any Today or History date read shows a
  matching record.
- **Conflict** needs explicit user recovery; the server's current outcome is shown, never
  silently overwritten.

## Session drafts

Medicine Add, Detail correction, Strength change, schedule setup and the dose drawer keep raw editing values in an in-memory
store scoped to the session Query client, keyed by form and medicine ID. Medicine record drafts retain the selected period and the revision first edited, so
returning never silently rebases unsaved details. Type correction drafts retain raw amount
replacements by preflight conflict key and a fresh Stock count for the chosen Type.
Selecting another Type clears both on the next review. The guided queue follows the advisory
preflight order, with Taken doses before Schedule amounts. Back retains incomplete entries.
Final review retains the entered amounts and fresh Stock count when revisiting either step.
Nothing writes or publishes confirmed facts during Type correction review. A successful
conflict review discards the stale draft after reading current saved details. A schedule change
is keyed by the Schedule version it edits, so a newer version opens without an older draft.

- Returning restores values through React Hook Form `reset`, with the
  `saveMessages.draftRestored` notice and a ghost "Clear form". The dose drawer reopens
  itself with its chosen outcome and Taken values; explicit dismissal is its Clear form.
  Add's Drawer is the only exception: with a draft, swipe, Close, backdrop and Escape ask before
  discarding it and any failed save. Back and other navigation keep both without asking.
- A confirmed save or Clear form discards the draft; Clear form also resets defaults.
  Navigation, refresh and clock rollover keep it.
- `/medications` query states (`?add`, `?archived`, `?medicine` (including `record`, `period` and `manage`), `?schedule`, `?resume`) share one mounted
  `MedicinePanel`, so reset per-screen state when the screen changes. Changes between them
  use the native History API (`medications-nav.tsx`), with a URL subscription for Back/Forward
  after reload as well as view changes, so they read the Query cache without a
  server round trip; `features/medicines/routes.ts` owns view parsing and hrefs.
- The selected History date lives in the URL.

## Session end

Every session end goes through `endSession` (`src/features/auth/session-end.ts`). It clears
the session Query client, session drafts, pending and unconfirmed saves and private Toasts,
replaces authenticated content with sign-in, and starts a new session empty. Expiry passes
the validated current location as `returnTo`, including supported query state. Sign-out
passes `/` so the next session starts on Today. In-flight responses, retained client
references and mounted forms cannot restore any cleared state.

- **What establishes it.** The absolute deadline, with no request. Otherwise only a 401 from
  a no-store `/api/session` check, run when focus returns and after a 401 from a private read
  or save. Sign-out keeps its own confirmation so it can report a still-active or unknown
  result. Losing the network, an unavailable check or an active session is not session end;
  server operations always check independently
  ([authentication](authentication.md#sessions-and-revocation)).
- **A save's 401** stays pending through the check, then continues as an unconfirmed save if
  the session is not over.
- **Pending and unconfirmed saves.** Before clearing, only whether one existed survives, as
  a generic sign-in notice that the save may still finish, with no medication details. Sign-out
  with one outstanding warns by name first and offers to stay signed in.
