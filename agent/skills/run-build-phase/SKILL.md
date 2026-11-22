---
name: run-build-phase
description: Build one phase of a build plan made by update-build-plan, start to finish, in a fresh session - orient from a generated context pack and the phase doc, run the drift check, write a step plan and build straight on (in plan mode, one approval at the plan), gate on the plan's checks, prove the screens against the design files, run the manual checklist, the adversarial review, the catalogue screenshots and the demo guide in parallel, write a short progress entry, and update the plan page so it names the next phase. Use when a kick-off prompt says "Load the run-build-phase skill and follow it for Phase <id>", or when asked to build, run or resume a plan phase.
argument-hint: "<phase id> (e.g. 21a, U4); the kick-off prompt adds what is specific to the phase"
---

# Run a build phase

A build plan (the plan folder, `PLAN` below) splits the work of bringing the app up to the
requirements catalogue into phases. Each phase has a plan doc (`PLAN/phases/phase-<id>-<slug>.md`:
goal, drift check, work items, demo triggers, checklist, screenshots, review steer, progress updates)
and a short kick-off prompt that names the phase, loads this skill and adds only what the doc does
not say. The owner pastes the prompt and comes back when the phase is done. This skill is everything
between: the same for every phase.

**The prompt wins.** Where the kick-off prompt says something different from this skill (commits on
a branch, a worktree root, "When done" after each session, a session-1-only run, a stop the doc does
not name), follow the prompt, and write the override as the first line of the plan file and of your
final notes. The phase doc wins over this skill for what to build; the prompt wins over the doc.

## This repo

The only repo-specific facts this skill uses. When the board moves to another repo, rewrite this
block (the board's `ADOPTING.md` says how) and leave the rest alone. Paths are relative to the repo
root.

- `PLAN` = `docs/build-plan` (made by `update-build-plan`); its config is `PLAN/plan.config.json`,
  key `runner` (see "The tools"). `T` = `requirements-board/agent/skills/run-build-phase/tools`;
  `P` = `requirements-board/agent/skills/update-build-plan/tools`. `REQ` = `requirements-board/requirements`.
- **Rules:** `<TODO: the file holding the project's coding rules, e.g. CLAUDE.md>`. Standing rules:
  `PLAN/ROADMAP.md` "Owner review: agents test themselves".
- **The app:** `<TODO: your app folder>`; its tests and builds are the `runner.checks`.
- **House rules:** `<TODO: the project's rules for state, determinism, tests and copy, in brief>`.
- **Design:** `<TODO: the design references and the viewports to compare at, or "none">`. The skill
  is `frontend-design`.
- **Catalogue:** read evidence with `npm --prefix requirements-board run source -- --item <ID> --text`
  (Node 22.18 or newer). A phase never edits a requirement's text or status or any artifact: it names
  the change for `/update-requirements` in its progress entry.
- **Screenshots:** `<TODO: on or off; with capture, recipes in REQ/capture/recipes/ and ATLAS.md>`.
- **Demo guide:** `<TODO: the demo or user guide files a phase patches (and any large page to grep, never read whole), or "none">`.
- **State version:** `<TODO: the app's persisted-state version a phase bumps when stored data changes shape (file and constant), or "none">`.
- **Source rule:** `<TODO: the rule that wins where a design mockup simplified a business rule (for example "the requirements catalogue"), or "none">`.
- **Progress file:** `<TODO: the progress file, or none (then PLAN/status.json says what is built)>`.
  Status rows `| <id> | <title> | DONE | <YYYY-MM-DD> | <summary> |` (or `IN PROGRESS`); entries
  `### Phase <id> · <title> (<YYYY-MM-DD>)`; its decisions section `<TODO: heading, e.g. "## Decisions log">`
  and handoff list `<TODO: heading, e.g. "## Discovered for later">` (other headings: set
  `runner.context.decisionsSection` and `handoffSection`).
- **Plan page:** `PLAN/status.json` (`in_progress`, `next`, `guidance`) rendered into
  `PLAN/index.html` by `node P/build-index.mjs`. Run order: `PLAN/ROADMAP.md` "Sequencing rules".
- **Tracks:** one, the plan's numbered phases.

## Ground rules

- **One approval point at most.** Both starts are normal:
  - *Normal mode:* write the plan to `<logDir>/<id>-plan.md` and build to the end without stopping.
    Never call EnterPlanMode yourself.
  - *Plan mode* (the owner often starts the next phase this way while the previous one's tests or
    capture are still running): do everything that can be done read-only first, so the build never
    starts half-oriented: Stage 0, Stage 1 with `node T/phase-context.mjs <id> --stdout` (it writes
    nothing; or read an existing pack), Stage 2 in full, and the plan of Stage 3 step 1. Then call
    ExitPlanMode once with that plan, concise and self-contained so the owner can approve at a
    glance: the phase and session, any prompt override, the drift result and any stop or
    `NEEDS OWNER` in a few lines, the ordered steps, the screens and their design references. That is
    the single approval point. Once approved, write the plan file and build to the end without
    further stops.
- **Never commit or push** unless the prompt allows it, and then only as it says.
- **The agent is the tester.** You run every check and the checklist yourself; nothing is handed to
  the owner per phase. "Ask the owner" in a doc becomes a built default, logged for the owner's review.
- **Stop only** on a stop the doc or prompt names, a dependency not DONE that the doc gives no way
  round, a blocker no documented default resolves, or a destructive or hard-to-undo action.
  Everything else: decide, record in the log, carry on.
- **Wait, never poll.** Run anything over a minute (`phase-check`, capture, a full Vitest) with
  `run_in_background` and act on the notification. No `sleep`, no loops reading a log file. Only one
  `phase-check` runs at a time (it holds a lock); a second one exits at once.
- **Keep the main context small.** Read the pack and the phase doc; grep the big files (the progress
  file, ROADMAP, ATLAS, the gap analysis, any large page "This repo" names) by heading and read the lines you
  need, never whole. Ask an Explore subagent code-map questions ("where is X written, who reads it")
  instead of reading folders. Hand self-contained writing (recipes and ATLAS, the demo guide, the
  progress entry draft) to subagents with a precise brief.
- **Edit with the Edit tool.** Exact edits, not Python or sed rewrites of source files.
- **Working files** go in the runner's `logDir` (`.build-phase/`, git-ignored): the pack `<id>.md`,
  the plan `<id>-plan.md`, a running log `<id>-log.md`, design pairs `<id>-design/`, checklist
  evidence `<id>-checklist/`, throwaway scripts. Never in the app or the plan folder.

## The tools

Run from the repo root as `node T/<tool>` or `node P/<tool>`. Each finds the plan by itself (the
repo's only `plan.config.json`); pass `--plan PLAN` when there are several.

| Tool | What it does |
|---|---|
| `T/phase-context.mjs <id> [--stdout]` | Writes the context pack `<logDir>/<id>.md` (about 60 KB; `--stdout` prints it and writes nothing, for plan mode): the phase's plan entry, built status and dependencies; the drift check already run since the doc's baseline; the owner decisions that gate it; its catalogue items' current text and questions; the progress file's conventions, dependency status rows, their entries trimmed to handoffs, and the Decisions-log entries the doc names; ROADMAP's standing rules and the sequencing rules naming the phase; pointers (anchors, maps, design files, artifacts, recipes) |
| `T/phase-check.mjs` | Every check in `runner.checks`, side by side where safe, one line each, failures' tails, one summary line. `--changed` the quick partial loop; `--only a,b`; `--failed` re-runs every check whose record says failed or skipped (only a full-form pass clears one; a `--changed` pass never does); `--list` the schedule; `--capture <IDs>` dev servers up, dry run of those recipes, then capture; `--capture all` one full capture with no dry pass |
| `P/plan-state.mjs --diff <IDs> [--from <sha>]` | Rename-aware catalogue diff since the plan's baseline, or since `--from` (the pack prints the command with its own baseline); never a plain `git diff` of the catalogue |
| `P/recipe-status.mjs <id>` | The phase's covered items with their recipes and shots |
| `P/build-index.mjs` | Renders `PLAN/index.html` from `plan.json`, `status.json`, the progress file and the prompts |
| `P/config.mjs --json` | The resolved plan config (paths, rules); the tools read `runner` from the file directly |

**The `runner` key** of `plan.config.json` (full shape in `phase-check.mjs --help`): `skill` (this
skill's name: kick-off prompts load it, and update-build-plan writes slim prompts when it is set); `maxParallel`;
`logDir`; `concurrency` (why the schedule is safe); `checks` (each `name`, `aliases`, `cwd`, `cmd`,
`needs` (runs only if those passed), `after` (ordering only), `changed` (its `--changed` form),
`focus`, `timeout`, `equivalent`: the project command it stands for); `devServers` (name, port, url,
cmd) and `devCommand`; `startTimeout`; `capture` (`cwd`, `cmd`, `onlyFlag`, `dryFlag`, `report`);
`context` (the pack's budget, the progress sections and ROADMAP sections it quotes, the sequencing
section and always-on rules, the design folder, `countNouns` and `notPhaseBefore` (the plan's own words
that make a number not a phase), `decisionsSection` and `handoffSection` (the progress file's decisions
log and handoff list headings)). Here the checks are typecheck, build, build-pwa,
vitest, verify-board and shots: together they are the project's green commands.

## Stage 0: which phase, which session

1. The phase id is in the prompt's first line. Note its track ("This repo" names them) and any
   override block.
2. `date +%F` is today for the progress file (any clock the app keeps for demos is something else).
3. The pack (Stage 1) says whether the phase is not built, IN PROGRESS (an earlier session stopped
   at or past the checkpoint: resume) or DONE (stop and say so). Two-session phases normally run
   in one session (see "Two-session phases").

## Stage 1: orient (about 5 minutes)

1. Run `node T/phase-context.mjs <id>` (in plan mode add `--stdout`) and read the pack whole.
2. Read the phase doc whole (it is your plan; 30 to 100 KB, read it by section if larger).
3. Read the prompt's "Also read" items, by section.
4. Nothing else whole. For anything more, follow the pack's pointers to a line range, grep, or ask
   an Explore subagent.
5. Resuming (IN PROGRESS): read your own progress entry (in the pack) and `<logDir>/<id>-log.md` and
   `<id>-plan.md` if they survive; resume where the log's last checkpoint line says, which may be
   past the checkpoint the entry names. Do not redo built work.

## Stage 2: drift check

The pack has already run the catalogue diff since the doc's baseline. Its baseline beats any hash or
version number a doc or prompt quotes as narrative.

1. **Changed in substance:** re-read each item the pack lists and adjust the plan to its current text.
   For a diff the pack trimmed, run the command it prints (`node P/plan-state.mjs --diff <ID> --from
   <the pack's baseline>`): it diffs from the same baseline as the pack.
2. **Now Retired or out of scope:** drop that work; record it for the progress entry.
3. **A change that would undo built work** (an earlier phase's, or session 1's): do not build it.
   Record `NEEDS OWNER: <item>: <what changed>, <what stays built>` and carry on with the rest.
4. **Questions and decisions:** answered ones are built as answered, with no provisional label; open
   ones get the doc's default, labelled provisional where the doc says, pinned by a test where it is
   a rule, and logged for the owner's review.
5. **Dependencies:** each phase in the pack's "Depends on" must be DONE (owner-added phases
   included). If one is not and the doc gives no way round it, stop: say which, and update the plan
   page (Stage 7) with a wait note. Write down the names each built dependency actually shipped
   (functions, selectors, fields, triggers, hooks) from its handoff; plan on those, not the doc's
   guesses.
6. Note the app's state version, if "This repo" names one, and, on a UI-only track, the Vitest and
   Playwright counts.
7. The doc's and prompt's own stops and checks (`rg` counts, baseline shots, grep gates) run here too.

## Stage 3: plan, then build

1. Write `<logDir>/<id>-plan.md`: any prompt override first; the drift result in five lines; then
   the work items as ordered, work-sized steps (domain and store first, UI after), each naming its
   files and tests; the checkpoint (the doc's session boundary) if the phase has two; the screens that change and the
   design reference for each (for Stage 4). In normal mode, do not wait for anyone: start step 1. In
   plan mode, this plan is what ExitPlanMode presents (Ground rules); write the file once approved.
2. Keep `<logDir>/<id>-log.md` as you go, one line per entry: each default or reading built, each
   deviation from the doc with why, each name you ship that a later phase will use, tests added,
   state-version moves, anything for `/update-requirements`. It is the brief for the progress
   entry and what a resumed session starts from: after each work item, a line
   `Checkpoint: items 1 to n built, <inner loop result>`.
3. Build. Follow the house rules ("This repo") and the doc's work items. Before building or
   reshaping any UI (screens, sheets, dialogs, panels, rows, banners, pills, empty and error states)
   load the `frontend-design` skill and apply it inside the design system: the design files and
   theme tokens stay authoritative, so use it for layout, hierarchy, spacing, states and finish,
   never a new palette, typeface or visual language. Store, seed and pure-domain steps do not need it.
4. **Inner loop:** `node T/phase-check.mjs --changed` (partial: typecheck, Vitest related to your
   changes, the catalogue check), or one Vitest file (`npx vitest run <file>` in the app). Never the
   full suite or a build after each edit.
5. **Full gate** (`node T/phase-check.mjs`, in the background) only at: a two-session phase's
   checkpoint, the end of the build, after the review fixes, and the final close. On failure fix and
   run `--failed` (it re-runs every check whose last full run failed or was skipped, however many
   `--changed` loops ran since).

## Stage 4: prove it (UI phases: all three; others: 1 and 3)

1. **Green.** The full gate passes (`phase-check` with no `--changed`): both builds, Vitest, the board
   check and the screenshot suite.
2. **Design fidelity, before calling anything done.** For each screen the phase changed, screenshot
   the running app at the design's viewport and the matching mockup at the same size (a throwaway
   Playwright script in `logDir`, importing Playwright from the app's `node_modules`, or the `run`
   skill), save the pair in `<logDir>/<id>-design/`, and look at both images side by side. Compare
   layout, hierarchy, spacing, type, states and the components used; where the phase doc names
   another reference (a mock app, an earlier screen) compare against that too. Fix what differs,
   unless the source rule ("This repo") or a Decisions-log ruling made the difference on purpose (say which). A screen
   no mockup draws is compared with the nearest one in the same app for the same patterns. Record
   the pairs compared and what you fixed. You may hand the shooting to a subagent; the comparison
   and the call are yours.
3. **Manual checklist.** Run every item of the doc's "Manual test checklist" yourself in the running
   app (start `runner.devCommand` in the background if a dev server is down): Playwright or the `run`
   skill, screenshots checked by eye, "handset" items in the mobile viewport. Record each item pass
   or fail with its evidence (a screenshot path, a value read) in `<logDir>/<id>-checklist/`. A
   subagent may run the clicks from the checklist text; you read its evidence. Fix fails and re-run
   them.

## Stage 5: close out, in parallel

Start these together as soon as Stage 4 is green, each in the background:

1. **Review** (the plan's review convention; "This repo" names it). About three Opus subagents (`model: opus`), one per lens:
   quality (conventions, design tokens, one component per job, no gold-plating), bugs and correctness
   (guards, lifecycle, determinism, purity, audit, maths), plan adherence (every work item, checklist
   item and covered item delivered; scope fences; Decisions-log rulings honoured). Add the lenses the
   doc's "Steer this phase's reviewers at:" and the prompt name (for example money integrity). Give
   each the phase doc path, the pack path, `git diff` as the scope, its lens and the steer bullets,
   and tell it: read-only, no builds, servers or `phase-check`; a new private copy of a shared
   component is a finding; return ranked findings with `file:line` and a concrete failure scenario.
2. **Recipes and ATLAS** (one subagent). Brief: the doc's "Catalogue screenshots" table and "Recipes
   this phase breaks" list, `node P/recipe-status.mjs <id>`, ATLAS's recipe format, the routes, seed
   ids and hooks you shipped (from the log), and the ROADMAP "Catalogue screenshots" rules (status
   `captured`, `partial` with a reason naming the later phase, or `absent`; captions in current words,
   no en or em dashes; keep shot names; stage triggers with the `trigger` step). It edits recipes and
   ATLAS only, then runs nothing. Then you run `node T/phase-check.mjs --capture <those IDs>` (a dry
   run of just those recipes, then their capture), fix what fails, re-run only the failed IDs, and
   open the covered items' new images to check each shows the feature with its highlight and a true
   caption. Never a full dry run.
3. **Demo guide** (one subagent). Brief: the doc's "Demo guide updates" beats, the files in "This
   repo", the changed behaviour from the log, and that every figure comes from the running app (it
   may read it with Playwright). It patches each demo guide file "This repo" names, as it
   says. A milestone phase adds the consistency read. Read its diff when it returns.

Then:

4. **Verify each review finding yourself** against the code and the catalogue before touching
   anything: never fix on a paraphrase, never re-raise a settled Decisions-log ruling. Fix the
   confirmed ones, with a test where a bug had none. Record the rest with why.
5. **Re-gate:** the full `phase-check`. Re-capture only the IDs whose screens the fixes changed.
6. **Final capture:** `node T/phase-check.mjs --capture all` in the background (it prints the
   report's counts before and after). Meanwhile write the progress entry (Stage 6). If a recipe
   fails, fix it and run `--capture <failed IDs>`: that run rewrites those IDs' rows of the report and
   its totals, so the report you leave lists no failure you fixed (check its "Failed recipes" section);
   then `node T/phase-check.mjs --only verify-board`.
7. Stop the dev servers `phase-check` started: `node T/phase-check.mjs --stop-servers` (it stops only
   the ones in `<logDir>/dev-servers.pid` and leaves any it did not start running).

## Stage 6: the progress entry

Short: aim for 40 lines or fewer. A subagent may draft it from `<id>-log.md`, the plan file and the
gate, review and capture results; you check every name and number in it.

1. **Status row** in the status table, in run order after the last row: `DONE` and today, or
   `IN PROGRESS` at a checkpoint; the summary one sentence of what was built.
2. **The entry**, after the last phase entry, headed exactly as "This repo" gives it (a session that resumes on a later day adds its date to the range). Bold-label paragraphs, so the tools can
   find them:
   - `**Drift check against <baseline>.**` what changed, what was dropped, built as answered or default.
   - `**Built.**` three to eight bullets: model, the one place each rule lives, writers, UI, triggers,
     seed (the state version a to b, where "This repo" names one).
   - `**Tests.**` new and re-expressed test files; Vitest and Playwright counts; the gate result.
   - `**Checked.**` checklist n of n pass (evidence folder); design pairs compared and what was fixed.
   - `**Review.**` lenses; findings confirmed and fixed; those declined, with why.
   - `**Catalogue screenshots.**` recipes created and updated; REPORT counts before and after.
   - `**Demo guide.**` files and beats patched.
   - `**Handoffs.**` one bullet per later phase that builds on this: the exact names it will use
     (functions, types, store actions, hooks, seed ids, trigger ids). Later phases' packs read this
     part first, so make it complete.
   - `**Deviations.**` where the build differs from the doc, and why (omit if none).
   - `**For /update-requirements.**` catalogue changes the phase found (omit if none).
   - `**For the owner's review.**` defaults built for open questions, provisional readings, anything
     logged rather than fixed, any `NEEDS OWNER`, the screens worth a look.
3. **Decisions log** (the progress file's decisions section; "This repo" names it): the entries the
   doc's "PROGRESS.md updates" names, one short paragraph each in
   the format in "This repo", pointing to the phase entry for detail.
4. The handoff-list items the doc names, if any.

## Stage 7: the plan page, then the final notes

The owner refreshes the plan page and runs what it says, so it must name the next phase.

1. In `PLAN/status.json` (keep the existing entries' style and length):
   - `in_progress`: this id when stopping at a checkpoint; remove it when DONE.
   - `next`: `phases` (what to run next) and a one-paragraph `note`.
   - `guidance.as_of`: today. `headline`: "Start <next> now. <what this phase built, in a clause>."
     `headline_sub`: what this phase built in one sentence, that it is done and not yet committed,
     and what follows in run order.
   - `safe`: the owner has delegated this call to you. Mark a phase safe only if every phase in its
     plan entry's `depends_on` is DONE (counting this one), it is next in ROADMAP's run order, and no
     sequencing rule bars it; each reason says why and that this phase must be committed first.
     After stopping at a checkpoint the only safe phase is this one, to resume.
   - `wait`: drop entries for phases now DONE or now safe; update reasons that named this phase.
   - `parallel`: which safe phases may run side by side (only where the sequencing rules allow).
2. Run `node P/build-index.mjs`: it must print no index warnings.
3. **Final notes to the owner,** short: any prompt override and any `NEEDS OWNER` first; what was
   built; checks (the gate, the checklist count, design pairs, the review, capture counts); files
   for `/update-requirements`; what you decided on the plan page and why; that nothing is committed.
   End with the "For the owner's review" list, then `Next: <phase> (page updated)`.

## Two-session phases

A doc's "2 sessions" is a size, not a stop. The boundary it names (or the prompt names) is a
**checkpoint**: a green, demoable point to fall back to. One session normally builds the whole phase,
straight through the checkpoint.

- **At the checkpoint:** run the full gate (Stage 3 step 5) and fix it green. Write the status row
  `IN PROGRESS` and the entry with a short `**Session 1 (<date>).**` paragraph: what is built, what
  the rest starts with, and the handoffs so far. If the session ends unexpectedly after this point,
  the next one can resume. Log `Checkpoint: session 1's items built, gate green`. Then **carry
  on** with the remaining items in the same session. No plan page update and no checklist run yet:
  Stage 4 covers the whole phase at the end.
- **Stop at the checkpoint instead** only when one of these is true:
  - the prompt says so (a session-1-only run);
  - this session's context has already been compacted;
  - the context or a usage limit is warning that it is near its end.

  To stop, update the plan page as Stage 7 says (this phase, to resume, is the only safe one) and
  give the final notes: what is built, that the gate is green, and that the same prompt resumes it.
  Review, capture and the demo guide wait for the resumed session unless the prompt says "When done
  at the end of each session".
- **Finishing:** whichever session builds the last item runs Stages 4 to 7 for the whole phase and
  completes the entry: one entry, not two. If the whole phase was built in one session, the full
  entry replaces the `**Session 1**` paragraph.
- If the rest runs long after the checkpoint, stop at the doc's fallback point, never mid-step, as
  if stopping at the checkpoint: green, entry updated, plan page updated.

## Phases in a worktree

When the prompt puts the phase in its own git worktree ("This repo" names which): every path is from the
worktree's root; follow the prompt's branch, commit, port-lock, sync and merge rules exactly; take
the port lock before any `phase-check --capture`, dev server or screenshot suite run. Only the session
that finishes the merge updates the plan page, on the merge branch, for both phases; the first to
finish says in its notes that the other will.
