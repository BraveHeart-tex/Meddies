# Meddies design system

Cozy Care is the approved visual direction for Meddies. The app should feel warm, calm, and dependable. Wording follows [docs/copy.md](docs/copy.md).

## Foundations

- **Color:** cream canvas, flat white cards, and cocoa text. Berry is for primary actions. Blush is for selected surfaces, the next-dose hero, and the sign-in welcome. Use the Tailwind semantic roles in [the global theme](src/global.css). Pale card borders are decorative; controls use the stronger input border and solid focus ring. This is a light theme.
- **Type:** Nunito is served through Next.js. Use the theme's type roles (`text-display`, `text-title`, `text-heading`, `text-body-lg`, `text-body-sm`, `text-caption`, `text-label`, `text-micro`), heavy headings and action labels, readable supporting text, caption line height of 1.4, and tabular numerals. Show the actual date when it differs from the scheduled date; formats follow [copy](docs/copy.md#dates-and-times).
- **Spacing:** start with 20px page and section spacing, 10px list gaps, and 16px card padding. Use the theme's larger radii for cards, the hero, and the drawer. Reserve shadows for floating surfaces.
- **Surfaces:** cards are flat and white with a pale border. A card that needs a response adds the 1.5px attention border. A medication with no schedule is a complete record and uses the plain card. Never use a colored left-border accent. Backgrounds are flat fills: no gradients, images, textures or blur; only the drawer scrim is translucent.
- **Motion and press:** motion is short and calm on the theme's `ease-calm` curve, with no bounce or confetti, and reduced motion removes it. A row that opens in place grows over 300ms on the gentler `ease-expand` curve, so its height never jumps, while its chevron turns over. A pressed fill goes one step darker (the `*-pressed` roles) and a pressed button scales to 0.98. A pressable card or row (dose and Medications rows, choice toggles) shows its press after 80ms, and a scroll that starts on it releases the press.
- **Targets:** primary buttons are Button `lg` (52px) and a drawer's primary is `drawer` (56px); the 44px minimum applies everywhere else.
- **Reach:** let text wrap and layout grow. Targets, focus, safe areas and motion follow the [accessibility safeguards](PRODUCT.md#accessibility--inclusion).

## Components

- Build with the shadcn components in `src/components/ui` (Base UI primitives), themed to Cozy Care through their variants: Button, Drawer, Card, Item, Badge, ToggleGroup, Field, Input, Select, DatePicker (Popover + Calendar), TimePicker (hour and minute Selects), Switch, Alert, Toast. They cover every drawer, select, option set and status pill; dates and times always use DatePicker and TimePicker, never native date or time inputs. The one exception is a dose's Taken date, a ToggleGroup of its allowed days.
- Use real route links for navigation. Control links and their visible labels suppress iOS long-press callouts and text selection. Ordinary text and links inside text retain native behavior.
- On entry, focus the page heading. A History date change or Retry focuses the selected day's title, including empty and error titles; a late entry day must not consume that focus request. Script-focused headings and titles have no control ring, and later keyboard interaction keeps its focus.
- New places push a history entry. A confirmed medicine or schedule save replaces the URL with that medication's page (`?medicine=ID`) and shows the confirmation there, so Back never returns to a filled form and reload keeps the saved result. When the form opened from that medication's page, or from its Manage view opened from that page, the save returns to that page's own entry instead of adding one, so a single Back leaves it. Cancel, Discard changes and Review current schedule on Change schedule, Set schedule and Resume use the same return: go back to the medication page's own entry when opened from it, otherwise replace the form URL with the medication page. Cancel and confirmed Discard from Today's _Set schedule_ action return to Today's own entry, so a single Back leaves Today. The dose drawer never changes the URL, except that a Reminder link opens it; the link is then cleared with `history.replaceState`, so Back and reload never reopen it.
- The bottom bar holds four tabs: Today, Medications, History and Settings (sliders icon), and the current page's tab is selected. Tabs share the bar's width equally but never shrink below their label, so _Medications_ never truncates (`238·A1`-`A5`).
- Page headers carry only page actions beside the title, never Settings; a title-only header stands alone with no spacer. A Medication sub-screen's row is its Back link alone.

## Icons

- Import every UI icon directly from `lucide-react` and pass the component, never a glyph-name string.
- Containers own icon sizes; Button icons use `data-icon`. Center icon-and-label groups with symmetric horizontal padding.
- One global `.lucide` rule sets stroke width to 2.5, and icons inherit `currentColor`.
- Every medication tile is its Type tile (`TypeTile`): the Type icon on that Type's tint, card-colored on the accent card, never derived from the medication's ID. Tiles stay decorative.

## Forms

- Forms follow the [form conventions](docs/forms.md), with Add medicine as the reference.
- Show each error under its control, above its help text, after the first submit; focus the first invalid control.
- Dose quantities use `QuantityStepper`, deriving the minimum, step and initial amount from the shared Quantity unit policy: tablets step by a half, Liquid by 0.1 ml, and capsules, puffs, drops, suppositories, ovules and sprays by one. The minimum is one step, new dose amounts start at 1, and typing stays allowed. Liquid uses decimal wording. Weekdays are a Mon to Sun ToggleGroup, Monday first, with full day names as accessible labels.
- Choices of two or three short options are a ToggleGroup, with nothing preselected when a wrong default could be saved. An option set expected to grow past three is a Select row, also with nothing preselected; Add medicine's Type is the reference.
- Use one Alert above one full-width primary action. While the device is known offline (the browser reports no network), the primary reads _Connect to save_ (disabled; sign-out reads _Connect to sign out_) and an Alert says the entered values stay for this session. Nothing saves on its own when the connection returns.

## Drawers

- In the installed iOS app, the status bar band follows the modal Drawer scrim throughout opening, swipe and dismissal. Otherwise it matches the cream canvas. Keep status icons legible over a flat fill that conceals scrolled content.
- Use Drawer for every slide-in panel: a content-sized bottom drawer on phone and desktop, capped at a readable width, without snap points. Keep its swipe handle and Cozy Care scrim, radius, and safe-area padding.
- Swiping, Close, backdrop press, and Escape dismiss it and discard unsaved input. Only Add medication asks first, once something is entered: _Discard this medication?_ with _Discard_ and _Keep editing_. While a save is pending, all of them are refused and Close is disabled.
- A swipe that starts on a form control (Amount, pickers, the outcome choice) never closes the drawer; swipes on the handle, header and empty space still do.
- In Dose review (`515·A1`), Amount opens its stepper in the cream-tinted row. A changed
  value shows in berry when collapsed and replaces the switch action with Save changes and
  Cancel in the pinned footer. Save problem Alerts sit above Save changes.
- Add medicine is this Drawer over Medications, built like the Settings inset list.
- The dose drawer for a scheduled dose uses the Dose review header and status line, with no badge before the dose is due. Opened from To log or History it asks _What happened?_ over a disabled _Choose what happened_ (`595·S1`). Once answered, the question goes away, focus moves to the title, and the quiet _I took it instead_ or _I skipped it instead_ under Save changes the answer (`595·S2`). Changing a saved answer keeps the question and has no _instead_ button. Save stays pinned in the footer with save problems above it (`595·S3`), and nothing saves until the user saves. There is no Cancel: dismissing the drawer discards the changes.
- Taken and an Unscheduled dose show two rows, _Taken at_ and _Amount_ with its stepper. _Taken at_ reads _Now_ with its minute, or the chosen time and its day, over its offset from a scheduled time (`595·A1`, `595·A3`). Opened, it offers _Now_, _10 min ago_, _30 min ago_, _1 hour ago_, the scheduled time once it has passed, and _Earlier_, only on allowed days ([#275 rules](docs/product/medication-domain.md#275---approved-dose-status-and-late-logging-rules-november-14-2026)). One tap picks a time, closes the row and returns focus to it (`595·A2`). _Earlier_ keeps it open with Day and Time, starting from the time chosen last, and names today beside Day (`595·A4`). An error in _Taken at_ opens the row. Only _Now_ follows the clock, and it saves the minute shown.
- When _Now_ isn't allowed for an older dose, _Taken at_ opens by itself and reads _Choose a time_. It offers only the scheduled time, the allowed days and a time, with none chosen, and Save is disabled and reads _Choose when you took it_ (`595·A5`).
- The Unscheduled dose drawers use the same header row and pinned Save, with _Not on a schedule_ in place of the status line, no scheduled time and no _instead_ button (`595·A6`). Changing a saved one starts on its saved time and ends its scrolling content with _Remove dose_.
- With a dose left to log today, Log a dose first asks _Which dose did you take?_ in the _What happened?_ pattern, with Save disabled until a dose is chosen; a scheduled answer switches to that dose's Taken rows and status line, _Not on a schedule_ to the Unscheduled dose rows.
- Day choices are a ToggleGroup of the allowed days as short days, none in the future: the scheduled dose's due day, the day before and the day after, or today and yesterday for an Unscheduled dose. The time sits on its own row so its digits stay on one line. Skipped confirms the skip and records no intake time or quantity.

## Dose status and confirmation

- Distinguish _Scheduled_, _Due now_, _Not logged_, _Taken_, and _Skipped_ with text and icon. Keep scheduled time separate from actual intake and from skip confirmation.
- Keep explicit confirmation, progress, retries, correction, and stale-state handling. Use a factual success announcement after the server confirms the save; `toast.add({ title, type })` shows it.
- Snooze confirmation stays under the drawer's status line as a status (Reminder at the target time, or No reminder with the Quiet hours explanation). Snooze creates no Toast.
- Save confirmations for other actions are Toasts. On-screen save problems, conflicts, offline, load failures, pre-action warnings and screen descriptions stay inline Alerts. Save problems found after she leaves the screen and session-end feedback stay Toasts ([client state](docs/client-state.md#saves)).
- A Toast's glyph follows this grammar: the check only for a save, restore or Taken; none for a pause, stop or deletion. Every Toast has a 44px _Dismiss_ that fades it out with no slide. Swiping left, right or down past 40px sends it off in that direction; a shorter swipe springs back in 320 ms on `ease-calm`. With reduced motion it fades in and out over 220 ms with no slide, and swipe still works. Two Toasts show at once: the older peeks behind, scaled; a tap or keyboard focus fans them out and pauses their timers, and a third drops the oldest. A Toast stays 4 s, or 6 s with a detail line, unless it sets its own `timeout`.
- Dose outcomes have no Undo: correct them through the dose drawer, or Clear dose with its confirm step (#594). A Skipped dose opens the shared Dose review header with its Skipped badge and scheduled time. The full-width outline _I took it instead_ opens the record flow (`515·A1`).
- _Due now_ is the blush `due` badge on rows and drawer chips. In the blush Up next hero the status is its eyebrow line with the clock icon, never a badge, so the berry primary stays the one loud element; among doses due together, a row whose save is in flight or unconfirmed shows that save's badge and details.
- With a single dose, the hero's _I took it_ and _I skipped it_ open the dose drawer with that answer, so it doesn't ask _What happened?_ again (`595·S2`). _I took it_ starts on the _Taken at_ row. The answer stays changeable and nothing saves until she saves. They show for any featured dose due today or earlier.
- A save in flight shows the `pending` badge (neutral dashed, _Saving · Taken_); an unconfirmed one shows `unconfirmed` (amber dashed with a warning icon). Neither is a stored status. Alerts have no info or warning variants: use Alert default with the info or warning icon, because amber means a dose or stock status.

## Empty states

- Use `EmptyState` only after the read finishes; a failed read stays an Alert. State what is empty and include a reason or next step when it adds information.
- Geometry: a centred column with an 88px, 26px-radius muted tile and a 36px decorative Lucide icon, a `text-title` heavy heading, `text-body-lg` muted body, and an optional full-width `lg` primary action. Gaps are 40px below whatever sits above it (the parent's 20px plus the component's 20px), 20px tile to title, 8px title to body, 20px body to action.
- Never use a check icon, because a check means Taken.
- Allow at most one primary action per view: while the list is known to be empty, the header Add uses the soft Button variant.
- A not-found screen is recovery, not an empty state: show one heading and an outline recovery link, like the app 404.

## Screens

- **Medications** shows a Clock schedule's weekdays and times, followed by its next eligible dose
  when one exists. Clock and Interval schedules use the same wording: “Next at 09:00” today or
  “Next Fri 4 Dec at 09:00” on a later day (`238·A2`).

- **Today** groups its doses under headed lists in a fixed order, each heading with its count: _To log_ (Due now and Not logged, with the attention border), _Later today_ (Scheduled) and _Logged_ (Taken and Skipped). Empty groups are hidden. _To log_ also lists unresolved doses from the previous 24 hours with their short day. The Up next hero sits above them and chooses its dose due today or earlier by the [#275 rules](docs/product/medication-domain.md#275---approved-dose-status-and-late-logging-rules-november-14-2026); a single dose also stays in its group (`238·A1`). Doses due together are rows in the hero instead, each with its Type tile, name, strength and amount under their shared status and due time, and leave their group and its count (`592·A1`). A row opens its dose drawer, which asks _What happened?_ (`592·A4`). Once nothing is left to feature today, the done-for-today line takes the hero's slot, aligned with the list headings: plain text beside Taken's check chip, or the empty day's calendar chip while To log still lists yesterday's doses; no button, link, heading or live region. Logging today's last dose swaps the hero for it at once, with no exit motion (373·B1-B4).
- **Medication detail** is a summary: under the identity header, the read-only schedule card (its title "Schedule" inside it), then a full-width soft _Log a dose_, one inset group of the _Stock_ row and the _Dose history_ row, and one inset group holding _Manage medication_ ("Schedule and details"). The Stock row's quiet value reads "Not tracking" or the confirmed count ("120 ml left"), never display type; it opens the turn-on drawer while off, or the stock Drawer ("Amoxicillin stock", the count, then _Add a refill_, _Change the count_, _Low-stock alert_ ("Below {threshold}" or "Off") and _Stop tracking_. Add a refill opens a drawer with an empty _Refill amount_, adding to the current count. Change the count opens a drawer with an empty _Current count_; Low-stock alert opens "{label} low-stock alert" with _Alert below_, the current threshold or an empty field, _Save alert_ and _Turn off alert_ while set; Stop tracking opens its confirm) while on, and every stock drawer returns focus to the row. While low, Stock and the Medications list row show a warning icon and "Running low: fewer than {threshold} left." from the confirmed Stock, before the past-count line. When intake passes the count, Stock shows zero with a line pointing to _Change the count_. It carries no schedule actions while the schedule runs; paused, a berry _Resume_ under the card leads and Log a dose turns outline (`238·A3`).
- **Manage** (`?medicine=ID&manage`) holds every other change. Back names the medication and the identity carries the eyebrow "Manage". Inset group "Schedule": _Change schedule_ (or _Set schedule_ for a medication with none), _Pause_ while running or starting later, _Stop schedule_ in destructive text until it ends. Group "Details": _Edit details_ and _Change strength_, each with its consequence line as its accessible description, then _Strength history_. Then a ghost _Archive medication_, and a destructive _Delete medication_ only for a medication never scheduled or dosed. Rows that navigate end in a chevron; rows that open a confirm have none. A confirmed Pause focuses Stop schedule, a confirmed Stop Change schedule (`403·B14`).
- **History** shows one day: Previous day and Next day icon buttons around the DatePicker, Next day disabled on today. Every date change pushes `/history?date=`, so Back returns to the day seen before. Picking a date navigates with no View button, and rows reuse Today's row. Every dose row opens the dose drawer on any day: a Not logged row to record it, a Taken or Skipped row to review and change it (`238·A4`).
- **Sign-in** is a blush screen with the logo and wordmark above a cream bottom sheet.
- **Settings** shows one white inset group under the Notifications heading, then the sign-out button with its log-out icon below. Notifications has three rows: This device's status word and icon, with a Switch only when Meddies can change it and its steps right under it; then "Quiet hours · 23:00-08:00" and Names in reminders, each with Off or On, what changes and a Switch that is always there. Each row's save alert sits inside it, under its line, and the note under the card says quiet hours and medication names apply to all your devices. (`238·A5`).

## Loading and saving

- Show headings, navigation, and data-independent controls immediately. Use a skeleton only for a section with no usable data, never while refreshing or saving content already shown.
- Match the loaded layout so nothing shifts when content arrives: same widths, radii, gaps, and minimum heights. Today shows the hero (28px radius) and three rows of 64px minimum height with 10px gaps. Medications shows four 76px rows. History shows the 46px date field and three rows. Use fixed placeholder counts; never size skeletons from guessed list lengths.
- Fill skeletons with the sunken surface (the hero uses blush). Skeletons are static: no shimmer or pulse at any motion setting. Mark skeletons `aria-hidden` and give each loading section one polite `role="status"` label, such as _Loading Today_. Don't announce individual placeholders or background refreshes.
- Route skeletons compose the shared `Skeleton` and `LoadingSection` primitives; Today's composition is shared with the cold launch. The cold launch (`109·L1`, the root loading fallback) is the reference: shell and its four tabs, header skeleton bars with no Settings button, Today's skeleton and one _Opening Meddies_ status.
- Refreshing keeps content and shows progress only on the refresh control. A failed refresh keeps content and adds a recoverable alert.
- Saving disables the form and gives the primary action a saving label. Dose recording and correction show the chosen outcome on affected rows as a pending outline badge until the server confirms; setup and schedule edits never show optimistic state.
- A definite failure clears only that save's pending state, keeps the entered values, and shows an alert above the primary action. An unconfirmed save keeps the values and turns the primary action into a retry of the same attempt. A conflict applies nothing and offers a way to review what is saved now.
- Wording for these states follows [copy](docs/copy.md#errors).
- Pending saves and their failures stay visible after navigating away.

## Reference screens

Use synthetic data in production routes. Review Today with a next occurrence and unresolved doses, Medications with and without schedules, and the dose drawer for record and review. Check History for cross-date intake, first-schedule setup for validation, and signed-out and unavailable states for recovery. These are reference scenarios, not a checklist for every change; which screens and checks a change needs follows the [verification guide](docs/verification.md#visual-verification).

## Brand

- The logo is Two capsules, a heart of two capsules on berry; the master is [docs/brand/two-capsules.svg](docs/brand/two-capsules.svg). Use it for app icons, favicons and sign-in, and keep its vertical centre seam: overlapping capsules read as a check mark, which means Taken.
- Elsewhere write "Meddies" as the wordmark in Nunito 800. Draw no other marks.
- The only sound is the match sound, two soft rising mallet notes that echo the logo, played when a scan finds a Catalog match ([catalog-barcode.md](docs/product/catalog-barcode.md#scope)); its generator and master are in [docs/brand/](docs/brand/scan_sounds.py).

## Sources

This file states the design rules and `src/global.css` holds every token. Design lab frames show them on production code ([design lab](docs/design/README.md)). Interactions follow the [UX and dose-state boundaries](docs/product/ux-journeys.md#approved-ux-and-dose-state-boundaries) and the [dose logging contract](docs/product/medication-domain.md#domain-and-dose-logging---approved-contract).
