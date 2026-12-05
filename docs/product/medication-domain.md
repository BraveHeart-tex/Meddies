# 03 - Medication & Dose Domain

## Domain and Dose Logging - Approved Contract

The entities below are conceptual distinctions, not an approved database schema.

- **UserMedication** is the personal medication record, independent of a later **CatalogProduct**. It may have no catalog reference and no recurring schedule.
- **MedicationSchedule** defines recurrence, effective dates and versioned expectations. **DoseOccurrence** identifies one expected dose; **DoseRecord** holds an explicit outcome, actual taken time, quantity and corrections. Unscheduled intake does not require an occurrence.
- **StockMovement** represents intake consumption, refill and count reconciliation independently of reminder delivery. Medication strength (e.g., mg) and recorded quantity are different fields.
- Only user confirmation establishes **Taken** or **Skipped**, attributed to the intended occurrence; a reminder being delivered, acknowledged or opened never does. An unconfirmed occurrence is **Due now** for 15 minutes from its due time, then **Not logged**, never automatically missed or skipped ([#275 rules](#275---approved-dose-status-and-late-logging-rules-november-14-2026)). Actual intake time is distinct from scheduled due time.
- Supported Medicine types and quantities follow [Medicine types and quantity units](#medicine-types-and-quantity-units). Fractional capsules and unlisted forms are unsupported.
- Taken consumes the explicitly recorded quantity; Skipped consumes nothing. Corrections, refills and retries reconcile stock once. A count correction is a reconciliation point: a Taken dose whose Taken time is before the latest count correction never changes current stock. A refill adds to stock and is a reconciliation point only while more was taken than counted ([#48 rules](#48---approved-refill-rules-november-21-2026)). A zero/insufficient count never blocks truthful intake; displayed stock is non-negative with a correction prompt.
- Optimistic dose outcomes are unconfirmed presentation only. Server records remain authoritative; success announcements, reminder cancellation and confirmed stock require server receipt. Rejection and uncertain receipt follow the topic 02 [session contract](./ux-journeys.md#session-contract).
- Stable occurrence IDs, schedule versions, action IDs and revisions preserve dose history and prevent duplicate effects. If two online saves disagree about the same dose, reject the stale save and show the saved outcome for review before a fresh correction. A rejected save leaves Stock and reminders governed by the saved record.
- Unscheduled intake does not reschedule future expected doses. Server history remains until deliberate history/account deletion; deleting history does not reverse past inventory consumption. Full deletion and the session contract belong to [02 - UX & User Journeys](./ux-journeys.md).

Low-stock thresholds follow [#52](#52---approved-low-stock-alert-rules-november-21-2026); re-arming and
refill pushes follow #10 below.

### Medicine types and quantity units

Medicine type describes the form; Quantity unit describes the amount taken. Strength is a
separate descriptive field. Meddies never derives the amount taken from strength or converts
between dose amounts and container counts.

| Medicine type | Quantity unit | Allowed dose amounts      | Minimum and step | New dose amount |
| ------------- | ------------- | ------------------------- | ---------------- | --------------- |
| Tablet        | tablet        | Positive multiples of 0.5 | 0.5              | 1               |
| Capsule       | capsule       | Positive whole numbers    | 1                | 1               |
| Liquid        | ml            | Positive multiples of 0.1 | 0.1              | 1               |
| Inhaler       | puff          | Positive whole numbers    | 1                | 1               |
| Drops         | drop          | Positive whole numbers    | 1                | 1               |
| Suppository   | suppository   | Positive whole numbers    | 1                | 1               |
| Ovule         | ovule         | Positive whole numbers    | 1                | 1               |
| Spray         | spray         | Positive whole numbers    | 1                | 1               |

Suppository refers to the rectal form and Ovule to the vaginal form.

The + and - buttons move a Liquid amount by 1 ml, to the next whole ml in that direction,
never below the 0.1 ml minimum or below zero for a Stock count; a blank amount becomes 1 ml.
Typed Liquid amounts keep the 0.1 ml grid. Every other unit's buttons move by its step.

These rules apply to Clock and Interval schedules, scheduled Taken quantities and their
corrections, and Unscheduled doses and their changes. Numeric bounds preserve safe quantity
arithmetic; there is no medical dose recommendation or arbitrary medical maximum.
A Medicine type determines its Quantity unit. When a Detail correction changes Type,
Meddies keeps every compatible number and requires an explicit valid replacement for each
incompatible amount. This applies to current doses and every Schedule version, including
earlier versions. Meddies never converts or rounds amounts to fit a different unit.

Liquid amounts display decimals, such as `0.5 ml` and `1.5 ml`; `ml` never pluralizes. Tablet
halves keep their existing half-glyph wording. Counted units use singular/plural wording,
such as `1 puff` and `2 puffs`. The Type menu starts unset and lists Tablet, Capsule, Liquid,
Inhaler, Drops, Suppository, Ovule and Spray in that order. Strength help follows the selected
Medicine type and describes the pack's strength without recommending how much to take.

Future stock counts, refills, count corrections and low-stock thresholds use the Medicine's
Quantity unit, such as ml, puffs, drops, suppositories, ovules or sprays, rather than containers.
Stock remains optional and follows its existing non-negative display and truthful-intake rules.

Injection is unsupported until its forms and Quantity units have been separately approved.

### #28 - Approved Unscheduled dose rules (November 13, 2026)

See **Unscheduled dose** and **History date** (GLOSSARY.md).

- An Unscheduled dose is always Taken: it keeps an actual intake time and quantity and never requires a schedule or DoseOccurrence. It never stands in for an occurrence: due and Not logged occurrences, later occurrences, Interval Anchors and reminders stay unchanged.
- The user logs it from Medication detail, for any medication, whether its schedule is missing, running, paused or Ended. When the medication still has a dose to log today, Log a dose first asks _Which dose did you take?_, offering today's Due now and Not logged doses and the next Scheduled dose today, each by its time, plus _Not on a schedule_. A scheduled dose chosen there is saved as Taken under #275, never as an Unscheduled dose (#593). Today and History do not start one. Its save reads _Save as taken_, like every other Taken save (#283, in place of #241's _Save dose_).
- Intake time is Now, or a minute today or yesterday (Istanbul), never in the future. Quantity starts at 1 of the medication's unit and follows the supported quantities above.
- It shows on Today and on History for its History date, the Istanbul day it was taken, in time order among scheduled doses and marked as not on a schedule. It never becomes Today's next dose. Today lists it in place of its empty state. Medication detail itself shows no list of past doses; its Dose history screen does (#385).
- When the saved intake falls on a day other than today, the save message names that day.
- From Today or History the user can change its intake time and quantity under the same rules, or remove it after a confirm step. A removed Unscheduled dose leaves Today and History; the server keeps its revisions for retry safety and export, and stock treats it as never taken (#47).
- Meddies records what the user reports and gives no advice: no suggestion to take an extra dose, no warning about earlier doses and no limit on how many are logged. The question in Log a dose is a choice, not a warning.
- Each log is its own action with its own action ID: an identical retry returns the saved dose, and two logs at the same minute are two doses. Saves follow the [session contract](./ux-journeys.md#session-contract); stock effects belong to #47.

| Example           | Setup                                                         | Expected                                                                                                            |
| ----------------- | ------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| No schedule       | Medication with no schedule; log 1 tablet Now at Nov 3 14:10  | Today and the Nov 3 History show it at 14:10, marked; no occurrence is created.                                     |
| Beside a schedule | Daily 08:00 Not logged and 20:00 due; log 0.5 tablet at 14:10 | 08:00 stays Not logged, 20:00 stays due and next; the 14:10 dose sits between them, marked.                         |
| Cross-midnight    | At Nov 4 00:20, log a dose taken Nov 3 23:30                  | It shows on the Nov 3 History, not on Nov 4 Today; the save message names Nov 3.                                    |
| Separate logs     | Two logs of 1 capsule at 14:10 with different action IDs      | Two Unscheduled doses; neither merges with the other.                                                               |
| Remove            | Remove the 14:10 dose after its confirm step                  | It leaves Today and History; its revisions stay on the server; stock treats it as never taken.                      |
| Choose the dose   | Daily 14:00, nothing recorded; at 13:53 open Log a dose       | It offers "The 14:00 dose" and "Not on a schedule"; choosing 14:00 saves it Taken at 13:53 and no Unscheduled dose. |

### #275 - Approved dose status and late logging rules (November 14, 2026)

See **Due now** and **Not logged** (GLOSSARY.md). These rules decide what Today and History show
and accept; reminder timing stays in [topic 04](./reminders.md) and changes with none of them. The
Due now and Up next windows present doses; they are not medical guidance.

- **Due now** lasts from an occurrence's due instant until 15 minutes after it, exclusive; then the
  occurrence is Not logged. Follow-ups at +40 and +80 minutes still follow topic 04. A Not logged
  occurrence stays loggable and correctable.
- **Up next** features the most recently due unresolved occurrence due within the last 80 minutes,
  inclusive, the last automatic follow-up slot. With none in that window it features the next
  Scheduled occurrence due today, never one due tomorrow or later. It holds every unresolved or
  Scheduled occurrence due at that same instant, in To log's order; one due close to it is not due
  together. Two or more leave To log or Later today while Up next holds them; a single one stays
  listed there too. Older unresolved occurrences stay in To log. Once Today lists doses and
  none is left to feature today, a done-for-today line takes the hero's slot: "All logged for
  today" while To log is empty, then the next dose in the empty day's sentence (373·B1-B4). It never
  shows while a dose due today is unresolved or Scheduled, nor with rows in To log and no next dose.
  Medication detail's first dose after scheduling names the next Scheduled occurrence.
- **Today** also lists, in To log, unresolved occurrences due in the 24 hours before now, showing
  their date. Logging one removes it from Today, and its save message names its History date.
  Logged lists only today's doses.
- **History** lets the user log or skip a Not logged occurrence on any History date, and review
  and change a Taken or Skipped one, with the same dose drawer and rules as Today.
- **Taken time** for an occurrence is never after now and falls on its due date, the day before or
  the day after, in Istanbul time. The server enforces this on every Taken save and every
  correction that sets a time; a correction that keeps the saved time is accepted even when an
  earlier save placed it outside this window. The record drawer offers only those dates, never a
  future one, as actual calendar dates. Unscheduled doses keep their own today-or-yesterday rule
  (#28).

| Example            | Setup                                                               | Expected                                                                                                            |
| ------------------ | ------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| Due now window     | Daily 09:00, nothing recorded                                       | Due now from 09:00:00 to 09:14:59; Not logged from 09:15. Follow-ups still target 09:40 and 10:20.                  |
| Up next window     | 09:00 Not logged and 21:00 scheduled; now 10:20, then 10:21         | At 10:20 Up next is 09:00, Not logged. At 10:21 Up next is 21:00; 09:00 stays in To log.                            |
| Most recent first  | A due 09:00 and B due 09:30, both unresolved; now 09:35             | Up next is B, Due now. A is Not logged in To log.                                                                   |
| Same instant       | A, B and C due 08:00, unresolved; now 08:05                         | Up next holds all three and To log none; once A is saved, B and C.                                                  |
| Same medicine      | Every 1 hour, 09:00 and 10:00 unresolved; now 10:05                 | Up next is 10:00, Due now; 09:00 is Not logged in To log.                                                           |
| Across midnight    | Daily 23:30, unresolved; now Nov 14 00:10                           | To log lists the Nov 13 23:30 dose with its date; Up next features it until 00:50. It leaves Today at Nov 14 23:30. |
| From History       | Nov 10 08:00 Not logged; on Nov 14 open the Nov 10 History          | The row opens the record drawer offering Nov 9, 10 and 11; Taken Nov 10 08:30 saves on the Nov 10 History.          |
| Outside the window | Same dose; Taken time Nov 12 08:30                                  | The server rejects it; nothing saves.                                                                               |
| Day before         | At Nov 14 00:20, record the Nov 14 00:15 dose as taken Nov 13 23:50 | Accepted; it shows on the Nov 14 History, taken on Nov 13.                                                          |
| Earlier saved time | Nov 10 dose saved before these rules as taken Nov 14 10:00          | Changing only its quantity is accepted. Changing its time to Nov 14 11:00 is rejected.                              |

### #594 - Approved Clear dose rules (December 5, 2026)

See **Clear a dose** (GLOSSARY.md).

- The dose drawer of a Taken or Skipped scheduled dose, on Today or History, offers Clear dose
  after a confirm step, like Remove dose for an Unscheduled dose. It follows the correction rules:
  it names the expected outcome and revision, has its own action ID, and an identical retry
  returns the saved result.
- A cleared dose has no Dose outcome: Today, History, Dose history, Up next and reminders treat it
  as never recorded, and it can be logged again Taken or Skipped through the same drawer. The
  server keeps every revision for retry safety and export.
- Stock treats a cleared Taken dose as never taken (#47); clearing a Skipped dose changes no stock.
- Unsent Original and Follow-up reminders and Snoozes of a cleared dose resume under
  [topic 04](./reminders.md); one dropped while the dose was recorded stays dropped and nothing
  catches up.
- A cleared dose that its Schedule version kept only because it was recorded, such as one logged
  early before a schedule edit, leaves Today and History and cannot be logged again.

| Example          | Setup                                                                    | Expected                                                               |
| ---------------- | ------------------------------------------------------------------------ | ---------------------------------------------------------------------- |
| Clear Taken      | Daily 08:00 Taken 08:05, 1 tablet, 29 tablets left; clear at 08:30       | 08:00 shows Not logged; 30 tablets left; the 08:40 follow-up goes out. |
| Clear early      | 08:00 logged Taken at 07:50 by mistake; clear at 07:55                   | 08:00 shows Scheduled; its 08:00 Original reminder goes out.           |
| Clear Skipped    | 08:00 Skipped; clear at 09:00                                            | 08:00 shows Not logged; stock unchanged.                               |
| Log again        | Clear the 08:00 Taken dose, then log it Taken at 09:10                   | Saved Taken at 09:10; stock lowers once.                               |
| Replaced version | Daily 20:00 logged Taken at 19:50; at 19:55 edited to 21:00; clear 20:00 | 20:00 leaves Today and History; 21:00 stays.                           |

### #275 - Approved medicine record rules (November 14, 2026)

See **Detail correction**, **Strength change** and **Archived medicine** (GLOSSARY.md).

- A Medicine with no schedule is a complete record for occasional use, not unfinished setup. It
  reads "No schedule", leads with logging a dose and offers setting a schedule second.
- Editing a Medicine never changes the details its earlier doses were recorded with; History and
  export keep them.
- Strength is kept as effective-dated revisions, and every dose saves a snapshot of the strength
  in effect at its Taken time, or at its due time when it has none.
- A **Detail correction** fixes details entered wrongly, including a mistyped strength.
  Name and Strength amend the selected Strength period and its linked doses.
  Type and Quantity unit apply to the whole Medicine across Strength periods, doses and
  all Schedule versions. Review shows which amounts need explicit repairs before saving.
  Dose identities, outcomes and Taken times and Schedule identities and timing stay intact.
  The server retains earlier details and amounts for export (#55).
- The Type correction, amount repairs, any fresh Stock count and Low-stock threshold clearing
  save together. Cancellation, an invalid repair or a stale review leaves the Medicine as saved.
- A **Strength change** records that the user now takes a different strength of the same Medicine.
  It adds a revision effective from the moment it names, never in the future and never before the
  latest Taken time already recorded for that Medicine, so no recorded dose changes strength.
  Later doses use the new strength.
- When a late Taken time falls under a different strength revision than the one now in effect,
  the record drawer shows the strength that will be saved before the user saves. Changing a
  recorded dose compares with the revision saved with that dose instead, so an unchanged Taken
  time never shows it.
- Archiving a Medicine stops its schedule at its Edit time and cancels its unsent dose and refill
  reminders. Every dose, outcome and detail stays in History and export, and stock is
  unchanged. Unarchiving restores the Medicine without restarting anything; schedules restart only
  through an explicit schedule change.
- Only a Medicine that has never had a schedule or a dose can be deleted.

### #385 - Approved Dose history rules (November 17, 2026)

See **Dose history**, **Taken** and **Unscheduled dose** (GLOSSARY.md).

- Dose history answers when a medication was last taken and how much was taken recently. It is
  not adherence: it lists only Taken doses, scheduled and Unscheduled, never Skipped or Not
  logged.
- Every medication has it, including one with no schedule and an Archived medicine. Its own
  screen opens from a Dose history row above Strength history on Medication detail, and on
  Archived medication detail. The History tab is unchanged.
- Doses group by the Istanbul day of their intake time, not their History date: a 23:00 dose
  taken at 00:30 counts toward the next day. Days without a Taken dose are not listed.
- A summary leads: the last dose with its intake time and amount, then totals for today, the last
  7 days and the last 30 days. Each window is today plus the 6 or 29 calendar days before it, in
  Istanbul time. No charts.
- Totals add amounts in the Quantity unit, never strength. When doses in a day or window saved
  different strengths, the total splits by strength, such as "2 tablets (500 mg) · 1 tablet
  (1000 mg)".
- The daily list runs newest first back to the first Taken dose, loaded in pages.
- It shows current values only: a corrected intake time or amount moves the dose and changes the
  totals; a removed Unscheduled dose and deleted history (#56) leave it. A Pending save or
  Unconfirmed save shows and counts, marked as saving.
- It is read-only. Each dose links to its History date, where it can be corrected.
- With no Taken doses, it shows an empty message and leads with logging a dose.
- It shows no stock (#46-#54) and gives no advice or limits, like the [#28 rules](#28---approved-unscheduled-dose-rules-november-13-2026).

| Example         | Setup                                                          | Expected                                                          |
| --------------- | -------------------------------------------------------------- | ----------------------------------------------------------------- |
| Late intake     | 23:00 dose on Nov 3 saved as Taken at Nov 4 00:30              | Counts on Nov 4 in Dose history; History still shows it on Nov 3. |
| Mixed           | Nov 4: scheduled 1 tablet at 08:00, Unscheduled 1 tablet 14:10 | Nov 4 lists both; its total reads 2 tablets.                      |
| Strength change | 500 mg until Nov 3, 1000 mg from Nov 4; 1 tablet each day      | 7-day total splits: "N tablets (500 mg) · M tablets (1000 mg)".   |
| Skipped         | Nov 4 08:00 Skipped, 20:00 Taken                               | Nov 4 lists only the 20:00 dose.                                  |
| Never taken     | New medication with no Taken dose                              | Empty message and Log a dose; no summary totals.                  |

### #46 - Approved stock tracking rules (November 19, 2026)

See **Stock** and **Quantity unit** (GLOSSARY.md).

- Stock tracking is optional per Medicine and off by default. A Medicine without it works as
  before: Today, History, reminders and Dose history never depend on it.
- The user turns it on with a starting count, from the Stock row on Medication detail or
  with the optional count in Add medicine. Left empty in Add, stock stays off.
- The starting count is required to turn tracking on. It counts in the Medicine's Quantity unit
  and follows that unit's step: halves of a tablet, tenths of a ml, whole capsules, puffs, drops,
  suppositories, ovules and sprays. Zero is allowed and negative counts are rejected. Numeric
  bounds keep arithmetic safe; there is no medical maximum. Strength never enters the count: 30
  tablets of 500 mg is 30 tablets.
- The starting count is a reconciliation point, like a count correction: a Taken dose whose
  Taken time is before it never changes stock, and turning tracking on never deducts earlier
  doses.
- Medication detail and the Medications list show the current count, such as "24 tablets left",
  never below zero. Only a server-confirmed count shows as the count; a save in flight shows as
  saving.
- Turning tracking off asks first. While off, Meddies does not count. Turning it back on asks
  for a fresh count with the field empty. Earlier counts stay on the server for export (#55).
- A Detail correction that changes Type requires a fresh count in the corrected Quantity unit
  when Stock is tracked. The count becomes the new reconciliation point and earlier Stock
  movements keep their recorded amounts and units for export. When tracking is off, it stays off.
- An Archived medicine keeps its stock unchanged and shows its count read-only; tracking cannot
  be turned on or off until it is restored. Deleting a Medicine deletes its stock.
- Each on or off save has its own action ID and follows the
  [session contract](./ux-journeys.md#session-contract); a retry applies once.
- Taken doses lower stock (#47); refills (#48) and count corrections (#49) change it. Low-stock
  thresholds follow #52 and #10. Stock gives no estimate of days left.

| Example           | Setup                                                    | Expected                                             |
| ----------------- | -------------------------------------------------------- | ---------------------------------------------------- |
| Turn on           | Tablets, stock off; Track stock with 30                  | "30 tablets left" on Medication detail and the list. |
| Half tablet       | Starting count 12.5 tablets                              | Accepted; shows "12½ tablets left".                  |
| Half capsule      | Starting count 7.5 capsules                              | Rejected with a field error.                         |
| Suppository       | Starting count 0 suppositories                           | Accepted; shows "0 suppositories left".              |
| Ovule             | Starting count 7.5 ovules                                | Rejected with a field error.                         |
| Spray             | Starting count 0 sprays; refill 0 sprays                 | Count accepted as "0 sprays left"; refill rejected.  |
| Liquid            | Starting count 150 ml                                    | Accepted; shows "150 ml left".                       |
| Zero              | Starting count 0 tablets                                 | Accepted; shows "0 tablets left".                    |
| Add with count    | Add a Capsule medication with count 28                   | Saved with stock on at 28 capsules.                  |
| Add without count | Add a medication with the count empty                    | Saved with stock off.                                |
| Late dose         | Turn on at 10:00 with 30; log the 08:00 dose Taken 08:00 | Stock stays 30.                                      |
| Off and on again  | Stock 24; turn off; later turn on                        | The count field starts empty; the new count stands.  |
| Retry             | Turn-on save retried with the same action ID             | One starting count.                                  |
| Type correction   | Correct a tracked Tablet to Capsule with a fresh count   | Stock uses the new count and keeps prior records.    |

### #47 - Approved intake stock rules (November 19, 2026)

See **Stock** (GLOSSARY.md).

- Stock follows each dose's latest saved version. A dose counts when it is Taken, its Medicine
  tracks stock, and its Taken time is not in a minute before the latest reconciliation point (the
  starting count, a count correction or a refill past the count); a Taken time in the same minute
  counts. It counts its recorded quantity. Doses of an Archived medicine count too; its count stays
  read-only.
- Each dose save changes stock once, by the difference between what its new and previous
  versions count: a first log, Taken to Skipped and back, a quantity or Taken time change, or an
  Unscheduled removal. A retry changes nothing further.
- Intake past the count is kept: the stored count goes below zero, Medication detail and the
  Medications list show 0, and a later correction restores the true remainder. Exactly zero is
  not past the count. The correction prompt for intake past the count belongs to #49.
- Liquid counts stay exact to 0.1 ml. Each change is a StockMovement for that dose save.

| Example             | Setup (start 30 tablets at 10:00:40)       | Expected                   |
| ------------------- | ------------------------------------------ | -------------------------- |
| Taken               | Taken 1 at 12:00                           | 29 tablets left            |
| Same minute         | Taken 1 at 10:00                           | 29 tablets left            |
| Half tablet         | Taken 0.5                                  | 29½ tablets left           |
| Skipped             | Skipped                                    | 30 tablets left            |
| Unscheduled         | Unscheduled 2 at 14:10                     | 28 tablets left            |
| Late from History   | Taken at 08:00, logged at 14:00            | 30 tablets left            |
| Taken to Skipped    | Taken 1; corrected to Skipped              | 30 tablets left            |
| Quantity change     | Taken 1; quantity corrected to 2           | 28 tablets left            |
| Time before start   | Taken 1 at 11:00; time corrected to 09:00  | 30 tablets left            |
| Removed Unscheduled | Unscheduled 1; removed                     | 30 tablets left            |
| Past the count      | Start 0.5; Taken 1                         | 0 tablets left             |
| Undo past the count | Previous row; corrected to Skipped         | ½ tablet left              |
| Liquid              | Start 0.3 ml; Taken 0.1 ml three times     | 0 ml left                  |
| Stock off           | Any dose save                              | Nothing counted            |
| Archived            | Archived at 30; late Taken 1 logged        | 29 tablets left, read-only |
| Retry               | Taken save retried with the same action ID | 29 tablets left            |

### #49 - Approved count correction rules (November 19, 2026)

See **Count correction** and **Stock** (GLOSSARY.md). In UI copy it is "Change the count".

- While stock tracking is on, the user can enter the count they have now, from Change the count
  in the stock Drawer on Medication detail. The new count replaces the tracked count, including a
  count below zero after intake past the count. The field starts empty.
- The count follows the starting count rules (#46): the Medicine's Quantity unit and its step,
  zero allowed, negative counts rejected, no medical maximum.
- A count correction is a reconciliation point at its server time, replacing the previous one. A
  dose counts against it by the #47 minute rule; corrections never rewrite doses or their intake
  movements. Each correction is its own StockMovement with the entered count and its Quantity
  unit, kept for export (#55).
- Saving the current count is a recount: it saves and moves the reconciliation point.
- An Archived medicine's count stays read-only, and a Medicine without stock tracking has no count
  to change. Low-stock evaluation after a correction follows #10 D4 (#52).
- While more was taken than counted (the stored count below zero), the Stock row on Medication
  detail shows "0 {unit} left" with "More was taken than counted. Change the count to fix it.",
  and the Medications list row adds "More was taken than counted". Exactly zero shows neither.
  The line clears once the count is zero or above.
- Each correction has its own action ID and follows the
  [session contract](./ux-journeys.md#session-contract); a retry applies once.

| Example            | Setup (start 30 tablets at 10:00:40)                | Expected                         |
| ------------------ | --------------------------------------------------- | -------------------------------- |
| Change             | Change the count to 24 at 12:00                     | 24 tablets left                  |
| Half tablet        | Change the count to 12.5                            | 12½ tablets left                 |
| Half capsule       | Capsules; change the count to 7.5                   | Rejected with a field error      |
| Zero               | Change the count to 0                               | 0 tablets left, no line          |
| Past the count     | Start 0.5; Taken 1                                  | 0 tablets left with the line     |
| Fix past the count | Previous row; change the count to 10                | 10 tablets left, line gone       |
| Late from History  | Change to 20 at 12:00:30; Taken 1 at 11:00 logged   | 20 tablets left                  |
| Same minute        | Change to 20 at 12:00:30; Taken 1 at 12:00          | 19 tablets left                  |
| Earlier dose fixed | Taken 1 at 11:00; change to 20 at 12:00; to Skipped | 20 tablets left                  |
| Recount            | Count 20; change the count to 20                    | 20 tablets left; new point saved |
| Archived           | Archived medicine with stock                        | No Change the count              |
| Retry              | Correction retried with the same action ID          | One correction                   |

### #48 - Approved refill rules (November 21, 2026)

See **Refill** and **Stock** (GLOSSARY.md). In UI copy it is "Add a refill".

- While stock tracking is on, the user enters the amount they got from Add a refill in the stock
  Drawer on Medication detail. The field starts empty.
- The amount counts in the Medicine's Quantity unit and follows its step (#46). It must be above
  zero; zero and negative amounts are rejected. There is no medical maximum; the resulting count
  stays within the safe bound.
- A refill adds its amount to the tracked count. It is not a reconciliation point: a dose logged
  or changed later still counts by the #47 rules, even when its Taken time is before the refill.
- While more was taken than counted (the stored count below zero), a refill starts from zero: the
  count becomes the refill amount, and the refill is a reconciliation point at its server time,
  replacing the previous one. Exactly zero is not past the count, so the refill only adds.
- A refill saves at its server time. It cannot be backdated, changed or undone; a wrong count is
  fixed with Change the count (#49). Refills never rewrite doses or their intake movements.
- Each refill is its own StockMovement with its amount and Quantity unit, kept for export (#55).
- An Archived medicine's count stays read-only, and a Medicine without stock tracking has no
  refill. Low-stock evaluation after a refill follows #10 D4 (#52).
- Each refill has its own action ID and follows the
  [session contract](./ux-journeys.md#session-contract); a retry applies once.

| Example            | Setup (start 30 tablets at 10:00:40)                  | Expected                    |
| ------------------ | ----------------------------------------------------- | --------------------------- |
| Refill             | Refill 30 at 12:00                                    | 60 tablets left             |
| Half tablet        | Refill 0.5                                            | 30½ tablets left            |
| Half capsule       | Capsules; refill 7.5                                  | Rejected with a field error |
| Zero               | Refill 0                                              | Rejected with a field error |
| Liquid             | Start 150 ml; refill 100 ml                           | 250 ml left                 |
| Late from History  | Refill 30 at 12:00; Taken 1 at 11:00 logged           | 59 tablets left             |
| Earlier dose fixed | Taken 1 at 11:00; refill 30 at 12:00; to Skipped      | 60 tablets left             |
| Past the count     | Start 0.5; Taken 1 at 11:00; refill 30 at 12:00       | 30 tablets left, line gone  |
| Undo after refill  | Previous row; the 11:00 dose to Skipped               | 30 tablets left             |
| Exactly zero       | Start 1; Taken 1 at 11:00; refill 30; dose to Skipped | 31 tablets left             |
| Archived           | Archived medicine with stock                          | No Add a refill             |
| Retry              | Refill retried with the same action ID                | One refill                  |

### #52 - Approved low-stock alert rules (November 21, 2026)

See **Low-stock threshold** and **Stock** (GLOSSARY.md). In UI copy it is "Low-stock alert".

- A low-stock threshold is optional per Medicine and off until the user sets one. While stock
  tracking is on, the user sets, changes or turns it off from Low-stock alert in the stock Drawer
  on Medication detail. The field starts with the current threshold, or empty when off.
- The threshold counts in the Medicine's Quantity unit and follows its step (#46). It must be above
  zero; zero and negative amounts are rejected. There is no medical maximum; it stays within the
  safe bound.
- Stock is low while the tracked count is below the threshold (#10 D1), including a count below
  zero after intake past the count. Equality is not low. The notice always follows the current
  count and threshold, so threshold edits, dose saves, refills and count corrections show or clear
  it at once (#10 D3, D4).
- While low, the Stock row on Medication detail and the Medications list row show "Running low:
  fewer than {threshold} left." with a warning icon; the text carries the meaning, not color. While
  more was taken than counted, the low line comes first, then the past-the-count line (#49).
- The Low-stock alert row's value reads "Below {threshold}", such as "Below 5 tablets", or "Off".
  Its drawer has the title "{label} low-stock alert", the field "Alert below" with the help "Shows
  when fewer than this are left.", the submit "Save alert", and "Turn off alert" while one is set.
- Stopping stock tracking keeps the threshold; turning tracking back on evaluates the fresh count
  against it (#10 D2). A Detail correction that changes Type clears the threshold in the same
  save, even if its number fits the corrected Quantity unit. The user can set a new alert while
  tracking is on. An Archived medicine keeps its threshold, shows no low notice and has no
  Low-stock alert. Deleting a Medicine deletes its threshold.
- Low-stock episodes and the refill push belong to #53 and #54. The notice shows only on Medication detail and the Medications list, not on Today.
- Each threshold save has its own action ID and follows the
  [session contract](./ux-journeys.md#session-contract); a retry applies once.

| Example          | Setup (tablets)                                | Expected                                  |
| ---------------- | ---------------------------------------------- | ----------------------------------------- |
| Set              | 30 left; set the alert to 5                    | Row "Below 5 tablets"; no notice          |
| Half tablet      | Set the alert to 4.5                           | Accepted; row "Below 4½ tablets"          |
| Half capsule     | Capsules; set the alert to 7.5                 | Rejected with a field error               |
| Zero             | Set the alert to 0                             | Rejected with a field error               |
| Equality         | 6 left, alert 5; Taken 1                       | 5 tablets left, no notice                 |
| Below            | Previous row; Taken 0.5                        | 4½ tablets left with the notice           |
| Raised           | 5 left; alert 5 to 6                           | Notice shows                              |
| Lowered          | 4 left; alert 5 to 4                           | Notice clears                             |
| Turned off       | 4 left, alert 5; Turn off alert                | Notice clears; row "Off"                  |
| Refill           | 2 left, alert 5; refill 3                      | 5 tablets left, notice clears             |
| Past the count   | Alert 5; start 0.5; Taken 1                    | 0 tablets left; low line, past-count line |
| Stop and restart | Alert 5; stop tracking; start again with 4     | Notice shows                              |
| Archived         | Archived with 2 left, alert 5                  | No notice and no Low-stock alert          |
| Retry            | Threshold save retried with the same action ID | One threshold save                        |

## Required product behavior

1. Manual medication creation must work without a barcode catalog.
2. A recurring schedule populates Today with expected doses.
3. Taken and skipped are deliberate, distinct outcomes.
4. History reflects the confirmed outcome of each dose, not just the current schedule.
5. The product can display Not logged doses and feed reminder/follow-up logic.
6. Optional per-medicine inventory tracking is part of the approved MVP; it belongs to the user's medication record, not a mutable catalog record.

## Remaining technical and interaction decisions

Still open, as implementation choices: exact schema, APIs, concurrency and locking, migration format and cross-platform accessibility. Raise a missing product rule for approval rather than choosing a default. Reminder slots and snooze: [04 - Notifications & Reminder Delivery](./reminders.md). Session and export/deletion: topic 02.

## Scheduling - Approved Contract

The #8 decision table and the acceptance examples below are normative.

### Recurrence and timezone

Daily and selected-weekday schedules use one or more fixed local clock times. Interval recurrence uses an explicit first date/time and repeats by elapsed whole hours, across midnight. All schedules use Europe/Istanbul regardless of device timezone; late logging never re-anchors recurrence.

### Occurrence identity and edit cutoff

Schedule versions and stable occurrence identities preserve already-due expectations and history. An online, server-confirmed edit only replaces occurrences strictly after its effective instant; equality belongs to the old schedule. Logging and corrections never rewrite the planned times.

### End dates, pause and resume

An optional Last day includes its final Istanbul calendar day. No new occurrences or unsent dose-related sends remain at 00:00 the following day; historical occurrences and records remain. Paused periods produce no occurrences/backlog; clock schedules resume at the next configured time and interval schedules require an explicit new anchor. Pending sends also obey outcome, quiet-hour and next-occurrence suppression rules from topic 04.

### #8 - Approved scheduling boundaries (November 3, 2026)

#### Approved decisions

| ID  | Approved rule                                                                                                                                                                                                                                                                                                                             | Rationale                                                                                                                          |
| --- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| D1  | Every X hours accepts whole hours from 1 through 24, inclusive. Reject fractions, zero, negative values and values above 24.                                                                                                                                                                                                              | Simple bounded MVP input; includes non-divisors of 24 without changing elapsed recurrence. This is input scope, not dosage advice. |
| D3  | Let C be the server-confirmed edit effective instant. Preserve old occurrences with due time <= C, including their identity and records. Replace only occurrences due > C; new-version occurrences must also be due > C. Cancel unsent reminders tied to replaced occurrences. Retained occurrences retain existing reminder eligibility. | Equality belongs to the already-due dose, independent of scheduler processing order. No duplicate dose at C.                       |
| D4  | End date E stops both new occurrences and all unsent dose-related reminders at 00:00 on E + 1 day in Europe/Istanbul. Includes automatic follow-ups and explicit snoozes. Preserve every earlier occurrence and record for logging/correction.                                                                                            | Makes the course end a clear stop boundary; avoids reminders continuing into the next day. No refill-policy change.                |

An occurrence due after C that already has a Taken or Skipped outcome (recorded early on its
day) is not replaced: it stays with the earlier schedule version, keeping its identity and record,
alongside the new version's occurrences.

An edit changing the end date still follows D3: it cannot erase an already-due
occurrence. D4 suppresses its remaining sends if the new end boundary has passed.
See [topic 04](./reminders.md#reminder-policy---approved-contract) for notification submission and snooze rules.

#### #25 - Approved Last day rules (November 10, 2026)

The end date is called the **Last day** (GLOSSARY.md).

- The Last day is optional and included: its doses are expected; none from 00:00 the next day (D4).
- It can be set in first-time setup and in a schedule change, for Clock and Interval schedules. Setting, moving or removing it is a schedule change: a new Schedule version at the Edit time (D3). A change always states the Last day it wants; it is never copied over silently.
- A Last day must be today or later (Istanbul, at server confirmation) and on or after the start date or Anchor date. Stopping a schedule right now is stopping it (#218), not a past Last day.
- An **Ended schedule** (Last day passed) expects no more doses and keeps its earlier doses and outcomes. It restarts only through a change that moves the Last day to today or later or removes it; doses return only after the Edit time.
- Previews and next-dose summaries never show a dose after the Last day. Ending changes nothing on Today.

#### #218 - Approved stop rules (November 10, 2026)

See **Stop a schedule** (GLOSSARY.md).

- Stopping a schedule is a schedule change: a new Schedule version at the Edit time (D3). Occurrences due at or before it, and any later occurrence that already has an outcome, stay with the earlier version and can still be logged and corrected. None after it are expected.
- The stopped schedule is an **Ended schedule** dated the stop day (Istanbul). It restarts only through a schedule change with no Last day; occurrences return only after that change's Edit time.
- Any schedule not already Ended can be stopped, including one with a later Last day or one not yet started. Stopping an Ended schedule is rejected.
- Stopping cancels every unsent dose-related reminder for occurrences after the Edit time, including follow-ups and snoozes.
- Previews and next-dose summaries never show a dose after the stop. Stopping changes nothing on Today. Logging intake without a schedule belongs to #28.

#### #26 - Approved pause and resume rules (November 12, 2026)

See **Pause a schedule** and **Resume a schedule** (GLOSSARY.md).

- Pausing a schedule is a schedule change: a new Schedule version at the Edit time (D3). Occurrences due at or before it, and any later occurrence that already has an outcome, stay with the earlier version and can still be logged and corrected. None are expected while paused, and none are made up later; paused days never show Not logged.
- Pause is open-ended until the user resumes. Any schedule not Ended or paused can be paused, including one with a later Last day or one not yet started. A paused schedule can be stopped (#218) but not changed. If its Last day passes while paused, it becomes an Ended schedule and can no longer be resumed.
- Resuming is a schedule change at its Edit time that keeps the routine, start date and Last day. A Clock schedule's first occurrence is its next set time after the Edit time, never before its start date. An Interval schedule requires a new Anchor of today or later. Resuming on the Last day is allowed even when no occurrence is left.
- Pausing suppresses pending dose-related reminders (topic 04). Refill alerts continue while paused (#10 D5). Previews and next-dose summaries never show a dose while paused.

#### Acceptance examples

All dates below are in 2026. Times are Europe/Istanbul. Notification rows
describe unsent reminders.

| Case                        | Input / timeline                                                                 | Expected result                                                                                                                                                       |
| --------------------------- | -------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Interval range              | X = 1, 7, 24 hours; X = 0, -1, 1.5, 25                                           | First three accepted; remaining values rejected (D1).                                                                                                                 |
| Midnight / late intake      | Anchor Nov 3 22:00, X = 7; first dose logged Taken at 23:15                      | Due Nov 3 22:00, Nov 4 05:00, 12:00, 19:00, Nov 5 02:00. Logging does not shift them.                                                                                 |
| Edit before due             | Old daily 09:00; C = Nov 3 08:59:59; change to 10:00                             | Old Nov 3 09:00 replaced and its pending reminders canceled; new Nov 3 10:00 expected (D3).                                                                           |
| Edit exactly due            | Same edit, C = Nov 3 09:00:00                                                    | Preserve old 09:00 occurrence and history; new 10:00 expected. Old follow-ups remain subject to normal cancellation and expiry (D3).                                  |
| Edit after due              | Same edit, C = Nov 3 09:00:01                                                    | Preserve 09:00; new 10:00 expected. Earlier Taken/Skipped remains unchanged (D3).                                                                                     |
| New time equals cutoff      | Old 10:00; C = Nov 3 09:00; change to daily 09:00                                | Old future 10:00 replaced; no new dose at C. First new dose Nov 4 09:00 (D3).                                                                                         |
| Final day                   | End Nov 3; daily 23:30                                                           | Nov 3 23:30 expected; Nov 4 23:30 absent. Pending +40 at Nov 4 00:10 and +80 at 00:50 canceled even with quiet hours disabled (D4).                                   |
| Exact end boundary          | End Nov 3; interval would fall Nov 4 00:00; pending snooze also targets 00:00    | Neither occurrence nor snooze send is allowed at the boundary (D4).                                                                                                   |
| End preserves history       | End Nov 3; unresolved Nov 3 23:30 dose; open history Nov 4                       | Dose remains Not logged and can later be logged/corrected; ending never marks it Skipped or Taken (D4).                                                               |
| Last day today              | At Nov 3 10:00, daily 09:00 and 21:00 with no end date; change Last day to Nov 3 | Preserve 09:00 and its history; 21:00 expected; Nov 4 absent; cancel remaining unsent dose-related reminders after the boundary (D3, D4). Last day Nov 2 is rejected. |
| Stop now                    | At Nov 3 14:00, daily 08:00 and 20:00 unlogged; stop                             | Preserve 08:00 as Not logged, still loggable; 20:00 and Nov 4 absent; Ended Nov 3; cancel unsent reminders after 14:00 (D3, #218).                                    |
| Stop keeps an early record  | Nov 3 20:00 logged Taken at 13:30; stop at 14:00                                 | 20:00 stays with its record on the earlier version (D3, #218).                                                                                                        |
| Stop before start           | Schedule starting Nov 5; stop at Nov 3 10:00                                     | No occurrences ever; Ended Nov 3 (#218).                                                                                                                              |
| Restart after stop          | Stopped Nov 3 14:00; change at Nov 4 10:00 to daily 08:00 and 20:00, no Last day | First occurrence Nov 4 20:00; Nov 3 20:00 and Nov 4 08:00 do not return (D3, #218).                                                                                   |
| Pause now                   | At Nov 3 14:00, daily 08:00 and 20:00 unlogged; pause                            | Preserve 08:00 as Not logged, still loggable; 20:00 and Nov 4 absent, never Not logged; paused since Nov 3 (D3, #26).                                                 |
| Pause keeps an early record | Nov 3 20:00 logged Taken at 13:30; pause at 14:00                                | 20:00 stays with its record on the earlier version (D3, #26).                                                                                                         |
| Last day while paused       | Last day Nov 10; paused Nov 5                                                    | From Nov 11 the schedule is Ended Nov 10, no longer paused, and cannot be resumed (#26).                                                                              |
| Stop while paused           | Paused Nov 3; stop Nov 4 10:00                                                   | Ended Nov 4; no occurrences between the pause and the stop (#218, #26).                                                                                               |
| Resume clock                | Daily 08:00 and 20:00 paused Nov 3 14:00; resume Nov 5 10:00                     | First occurrence Nov 5 20:00; nothing from Nov 3 20:00 through Nov 5 08:00 (#26).                                                                                     |
| Resume before start         | Daily 08:00 starting Nov 5; paused Nov 3; resume Nov 4                           | Start date kept; first occurrence Nov 5 08:00 (#26).                                                                                                                  |
| Resume on the Last day      | Last day Nov 3, daily 08:00; paused Nov 2; resume Nov 3 10:00                    | Resume accepted; no occurrence left; Ended from Nov 4 (#26).                                                                                                          |
| Resume interval             | Pause Nov 3 10:00; resume Nov 5 with new anchor 11:00 and X = 7                  | No paused-period doses; resumed sequence 11:00, 18:00, Nov 6 01:00.                                                                                                   |
| Travel                      | Daily 09:00 Istanbul; device changes to another timezone                         | Due instant stays tied to 09:00 Europe/Istanbul.                                                                                                                      |

## #10 - Approved low-stock transitions (November 3, 2026)

## Approved decisions

| ID  | Approved rule                                                                                                                                                                                                                                                                                                                                                                                                                     | Reason                                                                                               |
| --- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| D1  | For tracked, saved Stock S and per-medicine threshold T, low means S < T. Equality is sufficient stock. A low episode starts on entry into low and ends when saved Stock becomes S >= T.                                                                                                                                                                                                                                          | Matches the approved wording "below" and gives one exact boundary.                                   |
| D2  | Enabling tracking with an initially low count starts an episode immediately, with an in-app notice and one eligible refill push. Disabling tracking cancels unsent refill alerts and ends the episode; re-enabling evaluates the entered count afresh.                                                                                                                                                                            | Initial setup does not silently miss a warning.                                                      |
| D3  | Threshold edits evaluate the current certain count immediately. Non-low to low starts an episode; low to non-low ends it and cancels its unsent push; remaining low keeps the same episode and push budget.                                                                                                                                                                                                                       | Configurable thresholds take effect without repeated pushes for edits within low.                    |
| D4  | Refills, Count corrections and saved dose corrections use the same boundary. A refill that remains below T keeps the same episode. Reaching T or above ends the episode. A later fall below T starts a new one. Retried or rejected dose saves leave Stock and the episode unchanged.                                                                                                                                             | An episode follows saved changes to Stock.                                                           |
| D5  | Pause affects dose-related reminders only. Stock notices and refill pushes remain active while paused, including initial low counts, corrections and refills. Resume alone never creates a new low episode.                                                                                                                                                                                                                       | Inventory remains useful independently of the dose schedule.                                         |
| D6  | Each episode has one logical refill push, with no repeated push after submission or ambiguous acceptance. Known failed attempts may retry that same alert. With quiet hours enabled, defer at 23:00 inclusive until 08:00 exclusive Europe/Istanbul. At submission, recheck tracking, saved Stock, current episode, budget and quiet hours. Recovery after 08:00 may submit the still-valid alert; never revive an ended episode. | Preserves one push per episode and overnight deferral without claiming exactly-once device delivery. |

The in-app low notice persists while saved Stock is low even after its push.
Confirmed Stock and threshold writes persist episode transitions in the same transaction.
Closing an episode cancels unsent work. Archiving forfeits the current episode's remaining
push eligibility, and restoring low Stock does not grant it again. Already submitted
notifications cannot be retracted.
Thresholds and counts use the supported units, and stock consumption follows the
contract above. These decisions do not change dose pause, resume or course-end rules.

### Refill push delivery

At the first send check outside enabled Quiet hours, select the account's current Device
registrations for the eligible episode. This is one logical refill push with at most one
accepted or ambiguous submission per selected Device registration. A known failure may retry
the same alert for the same registration. Skip any registration that is turned off before
submission. Later registrations do not join the episode, even if the first check found none.

When refill pushes launch, a Medicine already below its Low-stock threshold keeps its in-app
notice. It first becomes eligible for a refill push in a new low-stock episode.

### Acceptance examples

All quantities are tablets unless stated. T = 5 except where specified. Times
are Europe/Istanbul, November 3-4, 2026. Push means submission eligibility, not
confirmed device receipt. Each row is independent unless its sequence says otherwise.

| Case                  | Input / timeline                                               | Expected result                                                                                                                                   |
| --------------------- | -------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| Equality              | S = 6; Taken 1; then Taken 0.5                                 | At 5 no low episode; at 4.5 start one, show notice, one push eligible.                                                                            |
| Initially low         | Enable at S = 4                                                | Start episode and show notice immediately; one push eligible.                                                                                     |
| Initial equality      | Enable at S = 5                                                | No low notice or push.                                                                                                                            |
| Threshold raised      | S = 5, T changes 5 to 6                                        | Enter low; one new episode and push.                                                                                                              |
| Edit within low       | S = 4, T changes 5 to 6 after push                             | Same episode; no second push.                                                                                                                     |
| Threshold lowered     | S = 4, pending push; T changes 5 to 4                          | End episode at equality; hide low notice and cancel pending push.                                                                                 |
| Partial refill        | S = 2, push submitted; refill +2                               | S = 4 remains same episode; no second push.                                                                                                       |
| Refill re-arms        | S = 2; refill +3; then Taken 0.5                               | At 5 end episode; at 4.5 start a new episode with one push.                                                                                       |
| Correction re-arms    | S = 4; correct count to 5; later correct to 4                  | End old episode, then start new episode; corrections obey the same boundary.                                                                      |
| Intake correction     | S = 5; Taken 1; correct to Skipped; later new Taken 1          | 4 starts episode; restoring 5 ends it; later 4 starts a new episode. Retrying any action changes nothing further.                                 |
| Stale dose save       | S = 4 with a pending push. A stale dose save is rejected.      | Stock stays at 4 and the same episode and pending push remain.                                                                                    |
| Paused stock          | Paused medicine S = 2; refill +2, then +1; later correct to 4  | At 4 remain low; at 5 end episode; correction to 4 starts another, refill push eligible despite pause. No dose reminders or paused backlog added. |
| Resume                | Low episode already pushed while paused; resume                | Keep same episode; no extra refill push. Dose resume rules remain unchanged.                                                                      |
| Quiet start           | Enter low at 23:00 with quiet hours enabled                    | Notice immediate; push deferred until Nov 4 08:00.                                                                                                |
| Morning equality      | Previous case; refill to 5 at 07:59                            | End episode; no 08:00 push.                                                                                                                       |
| Still low morning     | Enter low at 23:30; still low at 08:00                         | One push eligible at 08:00; further checks do not create another.                                                                                 |
| Replacement episode   | Low at 23:30; refill to 5 at 01:00; Taken 1 at 02:00           | Old pending alert canceled; only new episode's alert eligible at 08:00.                                                                           |
| Delayed morning check | Low overnight; first recovery check 09:15; still low           | Submit same episode's one pending alert, with current eligibility rechecked.                                                                      |
| Quiet hours disabled  | Enter low at 23:30; quiet hours disabled                       | Push immediately eligible.                                                                                                                        |
| Tracking toggle       | Low episode already pushed; disable, then re-enable with S = 4 | Cancel old pending work; re-enable starts a fresh episode with one push.                                                                          |
| Zero stock            | S = 0, T = 5; Taken 1 then Skipped                             | Intake allowed; display remains 0 with correction prompt; same low episode, no extra push.                                                        |
| Capsule boundary      | Capsules, T = 5, S = 5; Taken 1 capsule                        | S = 4 starts low episode. No fractional capsule introduced.                                                                                       |
