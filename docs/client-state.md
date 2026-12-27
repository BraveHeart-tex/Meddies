# Client state

What the browser keeps between screens: pending saves, unconfirmed saves, session drafts
and the Query cache, and how session end clears them. What the user sees is the
[session contract](product/ux-journeys.md#session-contract) in topic 02; this doc is how the
browser implements it. Screen states follow [DESIGN.md](../DESIGN.md#loading-and-saving).

All private client state lives in memory, in one browser Query client per authenticated
session (`src/lib/session-query-client.ts`, [Next.js](nextjs.md#query-ownership)). Losing it on reload, app closure or browser eviction is accepted. The only browser storage is
the notification installation ID ([saves](#saves)).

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
- **Server evidence confirms.** A save confirms only from its command receipt or a read
  bearing its action ID; a Medicine record save also needs revision + 1 and the requested
  values. Absence from a read never confirms a removal, Clear dose or deletion. Confirmation
  cancels older reads of the affected queries, publishes the confirmed record to the exact
  keys it changes (Today's snapshot when due today, the cached History date, medicine reads),
  then reconciles them. Merges never move a revision or Schedule version back, and
  session-owned facts (cleared revisions, deletion IDs, Snooze ordering versions) outlive list
  garbage collection, so stale reads, late hydration and replayed older receipts cannot undo a
  confirmed result.
- **Optimistic state** is only the pending badge on Today and History rows and Dose history's
  overlay of pending and unconfirmed saves (`dose-history/view.ts`); nothing is written to the
  cache before the server confirms. Medicine setup, schedule edits, Snooze and preferences
  show no optimistic state, and new writes need connectivity.
- **Exceptions**, each with its owner:
  - Dose and Clear dose saves (`schedules/dose-saves.ts`), Unscheduled saves
    (`unscheduled-saves.ts`): a result with no drawer watching arrives as a Toast. A removal
    or clear has no read evidence, so only its receipt confirms it; a pending or unconfirmed
    clear keeps its recovery row when a History read omits a replaced-only dose. A clear
    receipt publishes no outcome, removes replaced-only doses and rereads Stock and Dose
    history; a higher re-log revision can pass it. Unscheduled doses have no read of their
    own: Today and History date reads seed `['schedules', 'unscheduled', date]`.
  - Snooze (`snoozes/saves.ts`): inline drawer feedback, no Toast. A receipt publishes to
    Today and the cached History date; browser reads take an ordering version before starting,
    so a pre-confirmation read or untagged hydration cannot erase it. A later read can clear a
    sent or dropped pending Snooze; a `pending` rejection refreshes loaded dose reads and never
    clears an existing Snooze.
  - Medicine stock on, off, Count correction, Refill and Low-stock threshold
    (`medicines/use-medicine-stock.ts`): the requested stock is the server total for a Refill
    and the threshold, off included, for an alert. Dose and Unscheduled saves change Stock
    without a revision, so a confirmed one invalidates medicine reads and the fresh read
    cancels any older one.
  - Medicine archive publishes the server's stop successor, carrying `archiveStop`; restore
    changes no Schedule version and invalidates medicine and schedule reads. Medicine deletion
    (`medicines/use-medicine-delete.ts`) confirms only from its receipt.
  - Detail correction receipts amend loaded dose snapshots only for the selected Strength
    revision; Strength changes leave earlier snapshots alone.
  - Type Detail correction (`medicines/use-type-correction-save.ts`): review is advisory and
    the save checks both the Medicine revision and the review version. A fresh read can confirm
    the action ID at the expected successor revision. Confirmation returns to Medication
    detail with “Details saved” if final review is open and reloads affected Dose history. An
    outstanding attempt restores its final review after navigation; offline it keeps the
    Session draft and disables Connect to save, and reconnect needs an explicit save or retry.
    A definite rejection keeps the draft editable; Review saved medication discards a stale
    draft only after a fresh read succeeds.
  - Turn on and Turn off notifications, quiet hours and medication names share the session's
    mutation cache, so a pending save and its failure survive navigation; an unconfirmed
    preference save rereads the saved value. A notifications retry resends the same
    installation ID and token. The installation ID of a confirmed registration is the only
    value in browser storage (`localStorage`); it survives session end so launches and Sign
    out can renew or remove it.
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
  silently overwritten. The check reads Today's snapshot for any date it covers, so an
  earlier-day dose listed in _To log_ shows its saved outcome there and stays listed until
  she checks what's saved.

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
  In Add and the dose drawer, swipe, Close, backdrop and Escape ask before discarding unsaved
  edits. Only Discard clears the draft and any failed save at this prompt. Back and other navigation keep both without asking.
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
