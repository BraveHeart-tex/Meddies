# Design lab

Design references are executable lab frames built from production components. Rules live in
[DESIGN.md](../../DESIGN.md), wording in [copy](../copy.md), tokens in `src/global.css`, and
behavior in the [product docs](../product/README.md); a frame shows them, it never adds behavior.
Run `pnpm dev`, then open `/lab` for the registry or `/lab/109-l1` for cold launch `109·L1`. The
lab exists only under `next dev`; production and preview builds return the themed HTTP 404.

Standalone HTML is for temporary exploration only, such as the design ticket's comparison page,
and is never committed as a reference. Keep committed frames and captures synthetic: use example
addresses and role names, and keep personal approval attribution in the GitHub issue evidence.

## Finding a design

- **By route or screen:** the [built frames](#built-frames) table maps each design-critical screen
  to its frame.
- **By component:** `rg -n "<Component>" src/features/design-lab` lists the frames that render it.
- **By ticket:** `rg -n "citation: '241·" src/features/design-lab` lists a design's frames; an
  archived design's frames are in its ticket's "Approved design" table.
- **By ID:** search the literal citation, such as `rg -n "241·A5" src/features/design-lab`.

## Lifecycle folders

A frame's status is its folder under `src/features/design-lab/`:

| Folder      | Holds                                                                   | Leaves when                                  |
| ----------- | ----------------------------------------------------------------------- | -------------------------------------------- |
| `draft/`    | A design ticket's directions                                            | Approval: the winner moves, the rest go      |
| `approved/` | Approved designs waiting for their build ticket                         | The build ticket moves or deletes each frame |
| `built/`    | **Built frames:** design-critical screens rendered from production code | A redesign's build ticket replaces it        |

Each folder's `frames.tsx` lists its frames, and the registry `frames.tsx` stamps their
status, so no frame states its own. Only built frames carry a `route`; a `route` on a draft
or approved frame is a type error. A design's modules (`<topic>-frames.tsx`, `-parts`,
`-screens`, `-drawers`, `-model`) live in its frames' folder and move or go with them.

An **archived design** has no frames left in the registry. Its citations stay valid and
resolve through its design ticket's "Approved design" table and approval comment, and its
frames stay in git history. Citations of the deleted snapshot designs 106, 107, 108, 110 and 200
are not allowed; 109 and 193 keep only their registered frames.

## Citations

`241·A5` is frame `A5` of design ticket #241. A frame's slug is its citation lowercased with
`·` as `-`: `193·B·Scanner` is `/lab/193-b-scanner`. Write every slug and citation out
literally, never from a template, so `rg` finds them. While a design has frames in the
registry, every citation of it in `src`, `tests`, `docs`, `.agents`, `DESIGN.md`,
`PRODUCT.md` and `AGENTS.md` must be a registered frame. `tests/design-citations.test.ts`
enforces this in `pnpm verify:local`. Pre-commit runs it against the staged snapshot when
a staged path is in scope.

## Rules

Routes only adapt and compose. Import production compositions; reusable UI belongs in shared
UI, layout or feature modules from day one. Synthetic fixtures must be typed against feature
contracts and seeded into a per-frame Query client, with no data network reads.

- **Built frames render production code only.** They may import production components,
  `@/components/ui/**`, layout and feature modules, `lab-fixtures.ts`, `fixture-query.tsx` and
  `*-model` values, never `draft/`, `approved/` or lab `-parts`, `-screens` and `-drawers`
  modules, and put no `className` on lowercase elements. Lint fails `built/**` files that break
  this.
- **Registry imports stay hook-free.** The `frames.tsx` files are server modules, so frame
  files they import render client screens marked `'use client'` and hold no hooks
  themselves. `meddies/lab-client-imports` catches a break statically, and `pnpm lab:capture`
  renders frames under `next dev`.
- **Frame files take only components from client modules.** Plain values a frame needs live in
  `<topic>-model.ts`; `meddies/lab-client-imports` fails a frame file that imports anything else
  from a `'use client'` module.
- **Shared example data lives in `lab-fixtures.ts`**, typed against feature contracts, so
  frames show the same medicine, clock and schedule. Data only one design uses lives in its
  `<topic>-model.ts`.
- **Server-rendered ids are stable.** Frames render on the server first, so ids come from
  fixtures or `useId`, never from random values such as `useFieldArray`'s row ids, which
  break hydration.

## Built frames

A **built frame** renders a **design-critical screen** from production code, so the lab shows
what ships. Each design-critical screen has exactly one built frame, titled by the screen
(`designCriticalScreens` in the registry `frames.tsx`).

| Screen                       | Frame           | Route                                   |
| ---------------------------- | --------------- | --------------------------------------- |
| Today                        | `238·A1`        | `/`                                     |
| Medications                  | `238·A2`        | `/medications`                          |
| Medication detail            | `238·A3`        | `/medications?medicine=<id>`            |
| Manage                       | `403·B14`       | `/medications?medicine=<id>&manage`     |
| History                      | `238·A4`        | `/history`                              |
| Settings                     | `238·A5`        | `/settings`                             |
| Dose repair                  | `440·D2`        | `/medications?medicine=<id>&record=fix` |
| Schedule amount repair       | `440·D5`        | `/medications?medicine=<id>&record=fix` |
| Fresh Stock count            | `440·D3`        | `/medications?medicine=<id>&record=fix` |
| Final Type correction review | `440·D4`        | `/medications?medicine=<id>&record=fix` |
| Cold launch                  | `109·L1`        | `/`                                     |
| Scanner                      | `193·B·Scanner` | `/medications?add`                      |
| Dose review                  | `515·A1`        | `/?occurrence=<id>`                     |

- A built frame composes what its page renders, with the page's server reads replaced by
  fixtures seeded into `FixtureQuery` (`fixture-query.tsx`). Seeded data never goes stale and
  nothing reads the network. The shared data is `routine` in `lab-fixtures.ts`.
- When a page can't render from seeded data alone, the frame renders the production child its
  view selects: Medication detail and Manage render `MedicinePanel`, because the lab URL carries
  no Medications view. Styled markup a frame needs moves out of the page into a production
  component, such as `ScreenStack` and `SettingsScreen`. Production code takes props for its own
  callers only.
- To open a dose drawer in a built frame, wrap the list in `ReminderLinkProvider` and pass
  the Occurrence ID in its `occurrence` prop, as in Dose review (`515·A1`).
- In Dose review (`515·A1`), open Amount and tap minus once to review the changed Amount
  and pinned footer. `pnpm lab:capture 515-` captures this state as `515-a2-402x874.png`.
- The same capture command proves the production Taken at panel from Dose review. Select
  **At 08:00** for the scheduled shortcut. Select Sun 8 Nov and 23:30 and open Amount for the
  earlier strength period. Select Sun 8 Nov and 07:30 and save with a validation rejection for
  the pinned **Not saved.** Alert.
- It also proves Dose review's save states from that changed Amount: **Save changes** held
  pending for saving, its PATCH failing for **Might not have saved**, the browser offline for
  **Connect to save**, and an HTTP 409 for the read-only conflict with **Check what's saved**.
- A design's build ticket moves its frames for design-critical screens to `built/` and deletes
  the rest. Deleting a frame retargets every citation of it to the built frame that
  replaces it; `tests/design-citations.test.ts` fails on a citation to a deleted frame. A redesign's build ticket replaces the built frame in place.

## Outlines

`tests/built-frames.test.tsx` renders every built frame and compares its text outline (roles,
accessible names, states and text; no classes) with `tests/outlines/<slug>.txt`. It goes red on
a copy or structure change in a production screen, never on visual drift. After an intended
change, review the outline diff, then update it:

```sh
pnpm exec vitest run tests/built-frames.test.tsx -u
```

The same test checks that each design-critical screen has exactly one built frame and that no
built frame reads the network.

## Capture

Run `pnpm lab:check` for the whole lab's production HTTP and citation checks. The command takes
no slug prefix and reuses a fresh successful production build.

Capture frames for review by slug prefix, with `pnpm dev` stopped:

```sh
pnpm lab:capture 241-            # prints the capture folder
pnpm lab:capture 241- --scale 3  # inspect details like icons
```

Before building the Worker or starting services, the command launches and closes a browser
probe using the capture runner's Chromium configuration. If browser setup is missing, it exits
with the launch error and a setup command. Install explicitly with
`pnpm exec playwright install --with-deps chromium`; capture never installs dependencies.

It writes one normal-text `<slug>-402x874.png` (screen-size) and `<slug>.json` per
frame, with one entry in the existing `captures` array. An integer `--scale <n>` greater
than 1 adds a `<slug>-402x874@<n>x.png` at the same CSS viewport and normal text size.
For example, `--scale 3` adds a 1206×2622 PNG and preserves the standard PNG and JSON.
Use `--out <dir>` to choose the output folder, in either order with `--scale`.

For capture review, use separate, fresh output folders before and after the change:

```sh
pnpm lab:capture 241- --out /tmp/241-before
pnpm lab:capture 241- --out /tmp/241-after --compare /tmp/241-before
```

Compare mode pairs standard PNGs by frame slug within the requested prefix. Each shared
frame gets a `<slug>-diff.png` with changed pixels in magenta on a transparent background.
The output folder's `<prefix>comparison.json` maps each shared slug to its inclusive,
zero-based image-pixel bounds (`minX`, `minY`, `maxX`, `maxY`), or `null` for identical
images. Frames present in only one folder produce no diff. An unreadable matching PNG or
a pair with different dimensions makes the command fail.

The command hides the Next dev overlay and exits non-zero on horizontal overflow or a
console error. The design-ticket skill (`.agents/skills/design-ticket/`) runs the full
process, including attaching captures to the issue. Choose additional checks by risk under
[verification](../verification.md#visual-verification). The deeper `109·L1` shell geometry
check stays opt-in:

```sh
MEDDIES_BROWSER_DEV=1 MEDDIES_VISUAL_OUT=/tmp/meddies-lab pnpm exec playwright test design-lab-capture --project=phone --grep=@visual
```

A significant visual change to a design-critical screen (layout, spacing, type, color or
control placement) gets a capture review: capture its built frames before building and again
after. Use the diff PNG and bounds to locate changed areas in the original captures and name
the affected controls or regions in the evidence. Fix unintended drift and attach both sets
with every remaining difference named. Outlines cover copy and structure, not this.

`gh issue comment --attach` takes images and video only; link JSON from the CI run or paste
it in a collapsed block. Commit no binary artifacts.
