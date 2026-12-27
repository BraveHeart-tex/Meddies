# Copy

How Meddies speaks. These rules cover every string the user sees or hears: labels, messages,
toasts, validation, empty, loading and error states, screen-reader text and push reminders.
Where wording quoted elsewhere differs, such as in DESIGN.md or a design lab frame, this doc wins.

## Voice

A calm friend who keeps your pill box tidy: warm and brief, never clinical, never cutesy.

- Address the user as "you", and by first name in greetings.
- Use sentence case and short instructions. Uppercase is only for small eyebrows ("UP NEXT").
- Buttons name the result: "Save as taken", never "OK".
- Reassure through facts. Confirmations state exactly what was saved.
- Never imply a dose was taken unless it was recorded.
- No guilt or pressure, no exclamation marks, no emoji.
- Give no medical advice.
- Avoid middle dots in visible and accessible copy. Preserve user-entered names and design citations.
- Put counts, quick times and settings ranges in parentheses: `Logged (2)`, `Now (08:55)`,
  `Quiet hours (23:00-08:00)`.
- Use commas between facts (`250 mg/5 ml, 5 ml`) and before the next dose in a routine
  (`Every day at 08:00, next at 08:00`). Keep `Next` capitalized on its own line.
- Link a status or date to its time with `at` (`Due now at 09:00`). Use a colon after a
  save label (`Saving: Taken`) or a scheduled time introducing a medication (`09:00: Iron`).

## Speaker

Meddies never says "I" or "we". Use no speaker, or name Meddies. The user's own choices use first
person: "I took it".

## Status words

Scheduled, Due now, Not logged, Taken and Skipped are fixed. Never write "Missed" or "Overdue".

## Banned words

These are banned in UI copy and stay fine in code, docs and tickets, including the
[glossary](../GLOSSARY.md) terms built on them.

| Banned                   | Write instead                             |
| ------------------------ | ----------------------------------------- |
| outcome                  | what happened, or name it: Taken, Skipped |
| intake                   | dose, or "taken"                          |
| correct (as a verb)      | change, fix                               |
| confirmed, unconfirmed   | saved, "might not have saved"             |
| routine (as a data noun) | schedule, doses                           |

Say "medication", never "medicine", and call the tab "Medications". The `/medications` URL and code
names stay.

Use “Amount” for an editable dose quantity in schedule and dose forms. Keep Strength distinct
from Amount; internal domain terminology stays unchanged. Use “dose unit” in UI copy for the
domain term Quantity unit. Keep Type and dose unit as separate facts.

"Edit details" names a Detail correction entry point; "Edit details for this period" names a
Strength period's. Change strength stays the name for a strength change.

`pnpm lint` fails when outcome, intake, confirmed, unconfirmed or correct appears as a whole word
in JSX text or in an `aria-label`, `label` or `title` prop in `src`. Review covers the rest:
"routine", which stays fine in sentences like the sign-in tagline, "medicine", and plain string
constants.

## Numbers

Put a space between a number and its unit (`200 mg`, `1000 IU`), and give quantities their unit
(`1 tablet`, `8 left`).

## Dates and times

Every date and time comes from `src/lib/calendar-date.ts`, in Istanbul time whatever the device
timezone. Lint rejects `Intl.DateTimeFormat` and `toLocale*String` anywhere else in `src`.

| Format             | Example                                                                | Used for                                                                                         |
| ------------------ | ---------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| Short day          | `Tue 10 Nov`, or `Tue 1 Jan 2036` outside the current Istanbul year    | Dates inside a sentence or status line, Taken date choices, and a dose from another day on Today |
| Long day           | `Tuesday, 10 November`, or `Tuesday, 1 January 2036` outside that year | Day headings and screen-reader day names                                                         |
| Today-relative day | `Today, Sun 8 Nov`                                                     | Date picker value and History's load error only                                                  |
| Time               | `14:05`, 24-hour, midnight `00:00`                                     | Every time of day                                                                                |

Never show or announce an ISO date. A dose due today shows no date.

## Dose save receipts

Show a factual receipt only after the server confirms the save. A scheduled dose keeps its
scheduled time in the heading and names its actual Taken time and quantity separately.
End `{head}` with a colon, as in `Melatonin 22:30: Taken at 22:35, 1 tablet`:

- Ordinary save: `{head} Taken at {time}{day}, {amount}` or `{head} Skipped`.
- Changed outcome: `{head} Changed to Taken at {time}{day}, {amount}` or
  `{head} Changed to Skipped`.
- Changed Taken time: `{head} Taken at {time}{day}, {amount}`. A quantity-only edit keeps
  `now {amount}`; reconciliation keeps `already saved as …`.
- Unscheduled save or changed time: `{label}: Taken at {time}{day}, {amount}`. A
  quantity-only edit keeps `{label} {time}{day}: now {amount}`; dose removal keeps its
  existing receipt.
- Doses saved together: `{count} doses {scheduled time}: Taken at {time}{day}` or
  `{count} doses {scheduled time}: Skipped`, with no amounts. Count only the doses confirmed
  by that Save; the Alert names the rest. With one confirmed dose, use its ordinary
  single-dose receipt. Name the scheduled day when it differs from today.
- Clear dose: `{head} Cleared`.

When Taken time falls on a different day, name that day. Use the date formats above, including
the year when it differs from the current Istanbul year.

## Reminder wording

A dose reminder names a medication only with medication names on
([#37](product/reminders.md#37---approved-medication-names-rules-november-17-2026)), and never
implies the dose was taken. Generic wording:

- **Title:** "Time for your dose"
- **Body:** "Open Meddies when you're ready to log it."
- **Several doses at once:** "Time for {count} doses" / "Open Meddies when you're ready to log
  them." `{count}` is the number of doses the reminder covers, as a numeral.
- **Follow-up reminder:** "Your {time} dose" / "Not logged yet. Open Meddies when you're ready to
  log it." `{time}` is the due time in the Time format.
- **Several follow-up reminders at once:** "Your {time} doses" / "{count} doses not logged yet.
  Open Meddies when you're ready to log them."

With medication names on, `{name}` is the Medicine's label and `{names}` lists the labels of the
Medicines covered, in label order, as "Aspirin, Metformin and Vitamin D":

- **Title:** "Time for {name}"; generic body.
- **Several doses at once:** generic title / "{names}. Open Meddies when you're ready to log
  them."
- **Follow-up reminder:** "Your {time} dose: {name}"; generic body.
- **Several follow-up reminders at once:** generic title / "{names} not logged yet. Open Meddies
  when you're ready to log them."

## Refill push wording

- Generic title: "Check your stock"
- With Medication names on: "Check stock for {name}", using the current Medicine label.

Both versions use a title only.

## Snooze wording

The action reads "Snooze 40 min", and "Snoozing..." while saving. A confirmed Snooze reads
"Reminder at {time}", or "No reminder" / "{time} is in quiet hours." Snooze copy never
implies intake or guaranteed delivery. Placement and behavior: [DESIGN.md](../DESIGN.md#screens)
and [Snooze saves](client-state.md#saves).

A rejection uses "Not saved." with its reason:

- Notifications off: "Turn on notifications to snooze." and "Open Settings".
- No slots: "No reminders are left for this dose."
- Expired: "It's too late to snooze this dose."
- Already pending: "This dose is already snoozed."
- Remaining slot in Quiet hours: "No reminder is left outside quiet hours."
- Changed dose: "This dose has changed. Check what's saved now." and "Check what's saved".

An Unconfirmed save uses "That might not have saved." / "Check your connection and try
again with the same details." and "Try snoozing again". Offline uses "You're offline.
Reconnect to snooze." and disabled "Connect to snooze". Accessible Snooze, offline and
retry names include the medication, scheduled time, optional day, and "40 min".

## Errors

Say what happened, what is safe, and what to do next.

- For reads with no usable data, say “Couldn’t load” and name the content. For refresh
  failures, say “Couldn’t update” and identify the previously loaded details still shown.
  Keep the retry action beside its error and preserve any loaded timestamp or requested date.
- Never say "failed" when the result is unknown. Say it might not have saved.
- Name a cause only when known. Otherwise say, for example, "Camera unavailable. Enter the
  medication details instead."
- Only promise retained details when the form holds details. For offline forms, state the
  boundary: "Keep Meddies open to retain these details. Reconnect to save." Forms without
  entered details say "You're offline. Reconnect to save."
- Conflicts name what changed elsewhere, then say "Your changes weren't saved." Keep the
  action to review the current saved details.
- Sign-out and session end never cancel a save: say Meddies can't show its result until the user
  signs in again, never that it was cancelled.

## Changing copy

- Change words only, never layout, flow or behaviour. A confusing flow becomes its own ticket.
- Rewrite existing strings. Add a new message only where a state gives no next step. Add no new
  greetings, encouragement or tips.
- Sign-in uses a task heading without a greeting or subtitle. Keep one restrained greeting on
  Today. Remove generic encouragement when changing copy while retaining natural warmth.
- Helper text explains consequences rather than repeating labels.
- Type helpers must not teach a later scheduling task.
- Include an empty-state body only when it adds information beyond the heading and action.
- Keep strings inline next to their components, except save messages repeated across forms and
  dose saves, which live in `src/lib/save-messages.ts`.
- Change tests in the same commit as their copy, and keep selecting by visible text and accessible
  name.

## Calibration examples

The target warmth. Dose strength disclosure names the strength for the Taken time, or says the
dose will be saved without one.

| Instead of                                                       | Write                                                                                       |
| ---------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| No doses scheduled for today.                                    | No doses scheduled today                                                                    |
| No medicines saved yet.                                          | No medications yet                                                                          |
| Today could not be refreshed. Connect to the internet and retry. | Couldn’t update Today. Showing previously loaded details.                                   |
| Unsaved details from earlier.                                    | Unsaved details restored.                                                                   |
| That date is not available.                                      | Nothing to show for that day.                                                               |
| Save could not be confirmed.                                     | That might not have saved. Check your connection, then retry. Retrying won't save it twice. |

For Strength, keep the pack example short: “On the pack, e.g. 200 mg. Not your dose amount.”

- **Archive:** “Moves to Archived medications and stops the schedule. Unsent reminders are
  cancelled. History and stock stay unchanged. You can restore it later.”
- **Restore:** “Returns to Medications. Its schedule and reminders won’t restart.”
- Keep “unsent” so the copy does not promise recall of submitted pushes.
- **Delete:** the confirmation says deletion cannot be undone.

## Scheduling examples

- Only doses after saving are added.
- An Interval preview needs an interval and start time. Its first dose counts forward from that
  time, including across midnight.
- A Last day includes its doses: “Includes doses on Tue 10 Nov.” No Last day needs no helper.
