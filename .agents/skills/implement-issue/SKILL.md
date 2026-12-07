---
name: implement-issue
description: Implement one Meddies GitHub issue end to end, from reading it to a green PR handed off for merge.
disable-model-invocation: true
---

Implement the GitHub issue the user passed with the invocation (a URL or `#n`). No issue
given: ask for one. Done is the [AGENTS.md](../../../AGENTS.md) definition: a PR to main
with a green `Merge check` on its current head, declaring the issue and carrying evidence for
every criterion, handed off to the maintainer, who reviews and merges. Never push to main or
close the issue yourself; the merge closes it.

Work **lean** throughout:

- Discover unknown file paths with `rg --files`; read cited sections with `rg` and bounded
  line ranges. Do not concatenate documentation files. Read complete source files only
  when necessary to
  understand or modify them; never reread unchanged content already in context, this
  skill included.
- Use 1–3 targeted reads (~200 lines max each) per exec call; keep total output below
  8k tokens to prevent truncation.
- Scope large diffs by file or hunk so each read stays bounded.
- Retain each test/visual attempt in a unique log: `mktemp /tmp/meddies-issue-<n>/check-XXXXXX` (X's last: macOS `mktemp` only fills trailing X's)
  (use a capture attempt directory too). Read failures and the final summary; never overwrite logs.
- Run the smallest relevant check while iterating.
- Preflight environment requirements once before implementation when the issue needs
  local servers, browser tests, or external services.
- On `EPERM`, `EACCES`, blocked port binding, or sandbox denial, request escalation once
  if supported. Otherwise record the blocker and stop the affected verification. Never
  retry an unchanged blocked command or modify application code to work around the
  execution environment. Never ship or close with required verification blocked.
- Run long-running commands in the background and act once on their exit: Claude Code's
  `run_in_background`, or a Codex exec session waited on with its longest yield. Do
  independent work meanwhile when safe.
- Run GitHub CLI as `scripts/gh.sh`, with `gh`'s arguments. It clears Codex and Claude
  Code detection, so `gh` prints no event-listen hint. Keep stderr visible; choose JSON
  fields for the task and filter with `--jq`.

- One review, done by you. Spawn parallel reviewers or subagents only when the user asks.

## Steps

1. **Load the issue.** Use `/tmp/meddies-issue-<n>/` for this issue's artifacts across turns
   (`mkdir -p /tmp/meddies-issue-<n>`). Run
   `node scripts/start-issue.mjs <n|url> > /tmp/meddies-issue-<n>/issue.json`
   ([tickets](../../../docs/tickets.md#selecting-work)): it prints the issue and its
   relations, and sets Project Status to In progress. Read the issue text with
   `jq -r .issue.body /tmp/meddies-issue-<n>/issue.json` and everything else with
   `jq 'del(.issue.body)' /tmp/meddies-issue-<n>/issue.json`, state the issue title, open reference frames at
   their `images` paths, and reuse that path in step 8. A refusal (closed issue or open
   blocker) stops the run: report it and ask. A design ticket (`design: true`) leaves this
   skill here and runs the `design-ticket` skill instead; its approval comment is the
   evidence. Otherwise branch from current main:
   `git fetch origin main && git switch -c codex/<n>-<slug> origin/main` (or a worktree on that
   branch when asked), then record `base=$(git merge-base HEAD origin/main)`, not the
   script's `base`, so commits main gains later stay out of the review diff and lint.
   Save it with `printf '%s\n' "$base" > /tmp/meddies-issue-<n>/base`.
   Recompute and save it after a rebase; each later step reloads it from that path.
   _Done when_ the script exits 0, the title is stated, the branch exists and `base` is
   recorded.

2. **Check the size.** Before reading docs or code, count the issue against the
   [size limits](../../../docs/tickets.md#size), from its Size line or from its body. Over a
   limit, or a scope that will not fit the stated budget: stop, propose a split by layer,
   and ask. On approval, rewrite the issue to the slice you will build and create the
   follow-up ticket per [changing scope](../../../docs/tickets.md#changing-scope).
   _Done when_ the issue is within every limit, or the user approved building it as it is.

3. **Find the owner and its rules.** Start from the approved scope. First locate the owning
   code: the files the issue's Ownership or Current state names, else find them with `rg`,
   and read them. UI work then loads context per [UI build routing](#ui-build-routing).
   Then open the sections that govern it: every spec section, rule and design frame the
   issue cites, plus the [AGENTS.md](../../../AGENTS.md#docs) row sections that
   apply to the owner (authorization, layers, schema changes, saves and retries). Open
   sections, not whole docs.
   Before editing owning files, run `pnpm lint:line-budget <files...>`. Plan any extraction
   needed to keep each reported file within its budget.
   _Done when_ the owner is read, applicable line budgets are checked, and each
   acceptance criterion maps to the rule or frame that governs it.

4. **Name the proof.** Each acceptance criterion and each Rules bullet names its evidence: an
   existing test, a new test where [one is required](../../../docs/verification.md#when-a-test-is-required),
   or a visual or manual check. A required test goes at the
   [cheapest level](../../../docs/verification.md#cheapest-proof) and names the regression it
   catches. Note any required preflight, test-first test or `before` capture. Ask the user
   only when an ambiguity changes scope; otherwise pick the reading that matches the cited
   spec and name it in the evidence.
   _Done when_ every criterion and Rules bullet names its evidence. Start building now. A
   further read answers a named implementation or verification question; open the rest of verification,
   commit rules and closing steps at the step that runs them.

5. **Build.** Reload `base=$(cat /tmp/meddies-issue-<n>/base)`. For UI work, follow
   [UI build routing](#ui-build-routing); skip UI build routing if already loaded in step 3.
   Test-first for the new tests step 4 requires; load `tdd` only when designing a net-new test seam.
   Retain each test and visual attempt in its own log/directory under the issue path.
   While iterating, run `pnpm test:related <changed files>`, `pnpm typecheck` and
   `pnpm lint:changed "$base"` as relevant, using the base recorded in step 1. Check changed-file
   lint before broad verification. Work that touches a design-critical screen follows
   [built frames](../../../docs/design/README.md#built-frames): a design's build ticket
   moves its frames for design-critical screens to `built/` and deletes the rest, and a
   screen change updates its [outline](../../../docs/design/README.md#outlines).
   A significant visual change runs `pnpm lab:capture` for those frames before building
   and again after. For visual checks, first use the existing
   [capture commands](../../../docs/design/README.md#capture),
   [screen captures](../../../tests/browser/README.md#screen-captures) (its table indexes every opt-in case by screen) and relevant browser
   fixtures. Extend an opt-in visual case when interaction coverage is missing; use an
   ad-hoc browser session only for checks the existing infrastructure cannot cover.
   _Done when_ relevant tests and changed-file lint pass, and every changed outline and
   capture is reviewed.

6. **Review.** Reload `base=$(cat /tmp/meddies-issue-<n>/base)` and run `git add -N .`.
   First run `git diff --stat "$base"`, then read `git diff "$base" -- <file>` per file/hunk
   against two axes: the standards in AGENTS.md and the docs from step 3, and each acceptance
   criterion and Rules bullet. Fix what you accept.
   _Done when_ every changed file has been read in the diff, every criterion and Rules bullet
   points to code plus its named evidence, and every finding is fixed or rejected with a
   one-line reason.

7. **Verify locally.** Start only after implementation, tests, captures, outlines, review
   fixes and targeted checks are complete, with no changes ongoing. Before final broad checks,
   every Step 4 acceptance assertion and affected component test must pass cleanly in targeted runs.
   Reload `base=$(cat /tmp/meddies-issue-<n>/base)`. Run checks from [validation order](../../../docs/verification.md#required-checks):
   `pnpm typecheck`, changed-file lint and the issue's required proof; `pnpm format:check`
   alone for docs-only changes. `pnpm verify:local` is for reproducing a Verify failure, not
   a required step. An environment blocker is not a passing result; report blocked required
   proof instead of handing off.
   _Done when_ the final local checks exit 0 on the final code or docs.

8. **Open the PR.** On the step 1 branch, commit per [commits](../../../docs/commits.md)
   and push the branch. Generate the [PR description](../../../docs/commits.md#pr-descriptions):
   `node scripts/generate-pr-evidence.mjs /tmp/meddies-issue-<n>/issue.json /tmp/meddies-issue-<n>/pr-body.md`.
   Replace every `TODO` with complete [evidence](../../../docs/verification.md#evidence).
   Keep the final CI checks-panel wording, or supply a valid checks URL now; it must need no
   later edit. Validate the exact body and title BEFORE creation:
   `node scripts/generate-pr-evidence.mjs --validate /tmp/meddies-issue-<n>/issue.json /tmp/meddies-issue-<n>/pr-body.md "<type(#n): subject>"`.
   Then run `scripts/gh.sh pr create --draft --base main --title "<type(#n): subject>" --body-file /tmp/meddies-issue-<n>/pr-body.md`,
   adding `--attach <png>` per reviewed screenshot when visual checks are evidence. Read
   the saved body back and save `scripts/gh.sh pr view --json number --jq .number` output to
   `/tmp/meddies-issue-<n>/pr-number` for step 9.
   No cosmetic `gh pr edit` while CI runs. An edit during CI is only for evidence after a new
   push, including `refresh-pr-evidence-head.mjs`; prepare affected evidence before the push.
   _Done when_ the PR exists with the prevalidated declaration and complete evidence.

9. **Hand off green.** Follow [handoff](../../../docs/verification.md#handoff): run one
   background `node scripts/wait-pr.mjs "$(cat /tmp/meddies-issue-<n>/pr-number)"` and yield
   to its completion. In Codex, use the longest supported `yield_time_ms` per wait call
   (e.g. `120000`-`300000`), never short (`1000`-`10000`) polling waits.
   It reports state changes and a heartbeat; no manual polling, repeated
   status checks or status spam. On a failure read the failed job log
   (`scripts/gh.sh run view <run> --log-failed`), fix and push. If main moved, rebase, recompute
   `/tmp/meddies-issue-<n>/base` and push. After each push to the open PR, run
   `node scripts/refresh-pr-evidence-head.mjs "$(cat /tmp/meddies-issue-<n>/pr-number)"`
   and update every affected evidence line before waiting again. Keep logs from every attempt.
   Do not merge or run `finish-issue.mjs`.
   _Done when_ `Merge check` is green on the current head and the evidence names that head.

## UI build routing

- **Brief:** with approved frames, the cited frame IDs and the issue are the brief: build
  their exact copy and criteria from production components and approved lab parts, with no
  alternative directions. A design decision the frames and rules leave open stops that
  build: ask, proposing a design ticket through [design-ticket](../design-ticket/SKILL.md),
  and resume from its approved hand-off.
- **Context once:** name the target file or route, then run each applicable skill's required
  setup once for it (`impeccable`: its `context --target <path>`) before opening UI docs.
  With approved frames, skip the `impeccable` setup and read only the
  [DESIGN.md](../../../DESIGN.md) sections that apply to the change.
  Use what it delivers or directs you to read, once; open nothing it covers again, AGENTS.md
  rows included. Read directly what it omits, and the skill's fallback when setup fails. Run
  setup in its own call, apart from source reads, so a truncated result shows what was cut.
- **Supplements:** each further read answers a named question. Answer component questions
  from the affected code and its `src/components/ui` source; load external skill or API
  guidance only for a named gap. Load `shadcn` only when creating net-new UI primitives,
  `agent-browser` only when invoking its CLI directly, and `tdd` only when designing a net-new
  test seam. Existing components, capture scripts and test patterns are the default.
- All other required skill steps, approval, exact copy, accessibility and security still apply.
  [Visual verification](../../../docs/verification.md#visual-verification) sets the baseline,
  final evidence, and screen and text sizes, over any a skill asks for.

Report: the PR link, what changed, what failed, what's next.
