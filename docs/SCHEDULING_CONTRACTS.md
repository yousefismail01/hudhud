# Scheduling contracts

The permanent rules the plan engine, the store and every screen that shows scheduled work keep. They came out of the engine audit of 2026-12 (`docs/quality/engine-audit/PLAN.md` revision 4: §7 designs, §8 invariants, §11 owner decisions; `CLOSURE.md` the status of every defect). This file states what the code does **now** and which test holds it; where the audit's design is not yet built, it says so (§9). Change a contract only with its test, and say the change here.

Fast checks are `npm test` (every plain test, the short state machine, the pins). The expensive ones are `npm run test:long` (LONG=1: year-long simulations, the load and shape bounds, the state machine at 250 seeds × 40 steps) and `npm run bench` (perf budgets). An engine change runs all three; see `docs/quality/SCHEDULING_CHECKLIST.md`.

## 1. Canonical ranges (`lib/coverage.ts`)

- A **cover** is a list of inclusive `AyahRange`s, sorted, disjoint and non-adjacent, inside 1..6236 with integer ends. Two covers are equal exactly when they hold the same ayahs.
- `cover()` normalises any input: non-finite or reversed ranges dropped, the rest intersected with 1..6236 and joined. It never invents an ayah.
- Masks are applied **before** joining: a review range is built from the ids that qualify (`coverOfIds`, `coverOfMask`), never by joining the ends around an unmemorized gap.
- Order of recitation is not a cover's business: `runsOf` joins ids in the order given; `stopped.ts` reads a task in its order.
- `mergeRanges`, `ayahsCount`, `spanTitle`, `coverOf`, `rangesWithout` delegate here. Checked against a bitset model in `coverage.test.ts` (300 seeds, 3,000 under LONG).
- Names come from coverage (owner D-I, 2026-12-03): a task's title names exactly its coverage, short on the card, every stretch in the task sheet and History (`lib/labels` `everyStretch`); `ui/task-look` `mainTitle` is built from structure, never parsed. Held by `titles.test.ts` (a title parser against the bitset over 400 inventories and 12 simulations).
- Numbering and markers are Tanzil's (owner D-J); the four juz-marker differences from other prints are documented in `src/data/MARKERS.md`.
- Playback is exactly the task's stretches in recitation order (`lib/audio-reciters` `queueOf`, `ayah-player` `playStretches`): `audio-reciters.test.ts`.

## 2. Obligations, precedence and satisfaction

What a day owes, in the order it is paid (the plan's own construction, `plan.ts` `allocate` → `walk` → `compose`; the full design is PLAN §7.3–7.4):

| Obligation | Kind | Precedence | Satisfied by |
|---|---|---|---|
| The floor: lines memorized in the last `FLOOR_RECENT_DAYS`; forgotten lines relearned before further new ones; due repair (`REPAIR_FLOOR`) | `recent`, `new` (`relearn`), `rescue` | never removed by focus, motive, Today only or a lighter day | reciting the task, or any recitation over the same ayahs today |
| Past-deadline material | `old` (late pieces) | first, up to the whole budget, out of new work; new work and relearning held when it does not fit | the same |
| Recent block, young material (`youngEvery`) | `recent` | before older review | the same |
| Older review at its interval: the walk in mushaf order, pulled pieces, rescue, by-heart checks, assigned review | `old`, `rescue` | each extra source at most `PULL_SHARE` of older review (`OVERLOADED_PULL_SHARE` together when overloaded) | the same |
| New lines in `learningOrder()` | `new` | what the budget leaves | memorizing them |

- **No ayah in two of today's tasks** (S2), pending or done, except named repetitions.
- **Voluntary work satisfies, never replaces**: an extra, a logged session or Recite now over planned ayahs shrinks the planned task; nothing backfills it.
- **Do more holds out today** (owner D-C, 2026-12-03): `extra.ts` `extraChoices` builds its review without the ayahs already recited today (`engine-defects` E7, `extra.test.ts`). Repeating it stays possible by choosing it (Recite now), never by default.
- **One attention rule** (owner D-F): a section needs attention when the plan's tier is repair or it has waited past its deadline; by heart never. `lib/health` `attentionIn` / `attentionOf` is the one list; `retentionNow`, `lib/forecast` `weakSpots` / `weakSectionsByJuz`, Week ahead, You, the Quran tab and Weekly insights read it. "Developing" stays apart.
- Assigned review allocation is unchanged (D-H); an obligation suppressed by a backlog stays accountable (S15, design only; see §9).

## 3. The day basis and the rebuild rule (`lib/rebuild.ts`, `lib/rewind.ts` `dayBasis`)

- A rebuild during the day is **the basis plan less what today holds out** (owner D-D, 2026-12-03, replacing the passage-level rule).
- The **basis plan** is `buildPlan` on the day's basis: progress and agenda with today's recitations undone (from each log row's undo), every edit, check, aside, assignment and setting kept. It is funded and ranked exactly as a fresh day (S10) and within the hard limit (S5, S11).
- **Closed kinds**: a kind with a done planned task is closed for the day (its record frozen; what it did not reach is first tomorrow when still due, S3b); so is a kind skipped today and one done as Do more.
- **Ayah-exact holdout**: from the rest, exactly the ayahs held today are removed: every ayah a done task or extra recited, every ayah of a skipped task, every ayah of a pending extra, and whatever progress no longer allows (review only over memorized ayahs, new lines only over ayahs not memorized). The rest of a passage stays planned (E4).
- **No rescue beyond the basis** (E34); a skipped kind spends nothing (E30).
- **Hard-limit trim order** (`fitLimit`, E29): when done and pending work exceed the hard limit, the walk's run is trimmed from its end first (the walk resuming at the first ayah cut), then rescue; late, check and assigned pieces are never trimmed. Parts joined to the run for another reason keep their precedence: the walk's own ayahs are cut first (passing over joined parts), then a joined rescue from its end; joined late, returned, check and assigned parts are never cut, and the walk never resumes inside one (E40 review).
- **What the walk passed in its first passage** (E41 review; E43, 2026-12-04): when the walk stands inside a passage whose ayahs before it are due by their own last review, the run begins at the first of them that day and reads on in order (the walk's own ayahs: cut first by the hard limit, never marked overdue unless late, the passage one piece, review within the budget), never left a lap. Before E43 they were a piece of their own joined as 'overdue': a false Overdue mark, uncuttable, and on a short day read in part beside the run (one passage in two pieces, review over the budget). Pieces of one passage are joined over a gap only when no ayah of the gap waits (not memorized, set aside, by heart or recited lately).
- **Fallback**: a basis that cannot be known (`dayBasis` null: some recitation of the day kept no undo, older rows or a partial restore) falls back to `rebuildPlan` with passages touched today held out.
- **Settings during the day** (owner D-G): engine-read settings replan today while no **planned** task is done (extras and logged sessions alone preserved as records). A change of set days applies to today only when nothing has been recited today (the store's `recitedToday`, reading included), else from tomorrow; every rebuild uses the days set today.
- **Long ayah** (E28): while a long ayah's part was recited today, no other new lines are offered, in the day or a session.
- A deletion rebuilds today on the day's basis once committed.

Tests: `rebuild.test.ts`, `rebuild-day.test.ts`, `engine-defects.test.ts` (E4, E5, E6, E29, E30, E34 plain), the state machine (`state/engine-machine.test.tsx`, invariant OVER_LIMIT and basis checks).

## 4. Completion identity (`lib/completion.ts`)

- A completion is bound to the task Recite **showed**, carrying its fingerprint (credited day, id, kind, coverage, long-ayah part, walk position); the done record keeps it (`Task.fp`).
- `resolveCompletion` decides purely: same id done with the same fingerprint (or a pre-fingerprint record) → `already`, nothing written; same id pending, same fingerprint → credited in place; a planned kind pending under the id with other coverage → `replace` (what was shown is credited, the kind closes, the day rebuilds around it); an extra changed, removed or reused, a planned id dropped, or the id done with another fingerprint → a **new** extra under a fresh id; a long ayah's part whose record has moved on → `stale` (the screen offers the next part).
- **Recited vs credited**: the log row records what was recited; credit is the shown task's coverage cut at the stop point and eligible now (C1). A done task is never credited again, and Recite never opens on one.
- Every refusal carries a reason (C2). One credit per shown task per credited day across taps and restarts (C3). Recite then delete equals never recited (C4, `lib/rewind`, property-tested).

Tests: `state/completion.test.tsx`, `state/engine-defects.test.tsx` (E1, U1), `store.test.tsx`.

## 5. Clock and date semantics

- **The planning instant** is noon of the day `now` falls on (`plan.ts` `planningView`, every engine entry point): the same day gives the same plan at any hour (S1, E19). The forecast already planned its days this way.
- **Records after the planning day** (written while the clock was ahead, then corrected) read as that day at their recorded strength; a review so stamped is `unknownAge`: its passage is due today, not late, never "recited lately" (E3, C5). Stored times are never changed; the snapshot is returned unchanged when nothing lies ahead, keeping memoised identity.
- **Due is a calendar day** (`shiftDay`, `dueDayOf`, `isDueOn`); the day cache is reset on return from background and at midnight.
- **A clock set back credits nothing in the past** (`floorDay`): the floor credits only, never debits.
- **Corrected-clock excuse** (`lib/travel.ts` `skippedBySetBack`): only while the clock is seen set back, reading only rows written in the set-back window (latest instant less `CLOCK_RESET_MS`), dating each row in the zone of the last look (moving west never makes an evening recitation the day before), at most 7 days, and only a day already behind and really recited on: never today, a day ahead or a day with nothing recited. Days excused already stay as they are. Travel east is excused as a rest day (`travel_days`).
- An empty set day (its saved plan empty) counts as attended; a day emptied by skips does not (E20).

Tests: `planning-view.test.ts`, `engine-defects.test.ts` (E3, E19), `state/temporal.test.tsx`, `travel.test.ts`, `attendance.test.ts`.

## 6. Long-ayah state machine (owner D-K, as implemented)

- An ayah too long for a day is one continuing task (`Task.part`), its parts in `agenda.longAyah`. The record is never overwritten and the ayah is never memorized before its last part (S12, E28).
- **A part rated Forgot** (any part, the last included) is logged and leaves the record and progress untouched: the same part repeats.
- **An attempt** (lib/long-ayah): the entries for the ayah between two entries that end one; the history and the engine end it on the same entries (each clears `agenda.longAyah`). An entry ends an attempt at the ayah when it leaves the ayah memorized (the graduation, a whole-ayah lesson, a review; settleAgenda clears the record), names it in an edit (memorized, or not started to begin again: the store clears the record in the edit's transaction) or a check, moves the record to another ayah, or keeps nothing readable (saved before undo was kept, or cut by a partial restore: the safe side, nothing before it counts). Not an end: a part before the last, a part rated Forgot, a graduation taken back, and new lines on the ayah rated Forgot (a whole-ayah session: a try that leaves it not started, as a Forgot part is; the record stays and its Shaky parts still count, D-K). Reading an attempt goes back a page at a time only to its last end (lib/long-ayah `attemptBefore`, db `loadKeptBefore`), never the whole history (4398 entries: 1.8 ms against 106 ms whole, Node, `long-ayah.bench.ts`). Within an attempt a part is its index: the engine keeps the count when the parts left are re-sized to the day's minutes, so index k is the k-th portion of that attempt whatever the split was then; indices are never compared across attempts. What an attempt holds is the unbroken run of parts from part 1 with a non-Forgot entry in it.
- **Graduation** on the last part memorizes the ayah at the **worst** of every part's rating in the attempt going now (`longAyahRatings`: for each part before the last, its latest non-Forgot entry in this attempt, read from the undo `l` and `p.r` of the log and the edits; a legacy Forgot that advanced is passed over; an earlier attempt's parts never count). The store reads them before computing the recitation; a failed read fails the recitation as a failed commit does (nothing written, the reciter told it was not saved), never a graduation at the last part's rating alone. The log and the task keep the ratings, so a replay through `ayahAfter` gives the same row. Noor stays the part's own.
- **Deletion** (lib/rewind `deletion`, E32): the state after deleting any entry is what the remaining history gives. A part's entry deleted is judged by its attempt, read whole: every remaining entry of that attempt, before the deleted one as well as after it (so an older entry of a part redone still holds it), and nothing of an earlier or later attempt. Deleted while its attempt is the one going now, the record becomes what the attempt holds (at most n − 1). Deleted after the ayah graduated, the graduation is taken back when the attempt's remaining entries no longer hold parts 1 to n − 1: the last part's progress event is left out of the replay with the deleted entry (`rewind`'s `also`), later entries are worked out again on top (a later review writes nothing to an ayah no longer memorized; a later edit or whole recitation that memorized it still does), and the last part's undo is rewritten to keep no rows and no record (`b: []`, `g` the ayah, no `l`, no `m`), so it is inert in any later deletion, restart or backup round trip; its History and Noor stay. The record becomes what the attempt holds (null when part 1 is gone) unless something since memorized the ayah or ended the attempt. Goals met since the graduation (by it, a later recitation or an edit: met on or after its day) are unmet when no longer met and the ayah is not memorized since: one whose material holds the ayah; an amount only when the ayah completes one of its units (judged at the count it was met at, which is the count it asked for, not today's). Deleting a part of an earlier attempt leaves the record of the attempt going now as it is. A part entry (new lines that wrote no row for an ayah in their ranges) writes nothing in any replay (`wroteNothing`). Deleting a Forgot attempt changes nothing; deleting the last part reverts it to the last part in progress. Limitation: when a part has two non-Forgot entries and the newer one is deleted, the graduation stands at its recorded rating (the last part's own rating is not kept apart from the combined one).

Tests: `state/engine-defects.test.tsx` (E32, E32 (D-K), and "E32: deleting a part after the long ayah graduated": first, middle, final, several parts, a Forgot attempt, an edit since, later entries and the backup round trip, restart, and a seeded property against the remaining history; "E32: a long ayah's attempt": a redone part's newer entry deleted, graduated and in progress, a part of an attempt before an edit, either deletion order, the last part's rating read from this attempt only, a failed read refusing the last part, a goal met by a later lesson or an edit, amount goals, a whole-ayah Forgot session mid-attempt (graduation and deletion), an edit ending the attempt in the engine, the read bounded, and a seeded property with two attempts, redone parts, edits and several deletions in random orders against a replay from scratch, the record included), `lib/long-ayah.test.ts`, `lib/rewind.test.ts` (E32: a part writes nothing in a replay; a left-out graduation), `engine-defects.test.ts` (E28).

## 7. Workload

- `minutesNeeded()` is the one needed figure; `overloadedOf` the one overloaded rule; `planLevers()` the one set of levers (CLAUDE.md, "The plan engine").
- A fresh day's planned minutes exceed the budget by at most max(`DAY_OVER_MINUTES`, `DAY_OVER_SHARE`), except one indivisible long ayah (S5, `walk.test.ts`, 180 days, budgets 5–60). Review never exceeds the budget. Rebuilt days keep the same limit counting every kind used (S11, §3).
- `FRESH_SHARE` holds just-rated ayahs out of review for whole days, rounded down (E16: the rounding is the rule; removing it broke the on-time runs).
- A whole short surah in review is read whole or another day (E9, owner D-B): not divided unless late or costlier than the day's older review; a pulled piece may finish it within a tenth of the budget. One surah's pieces in a day are read in mushaf order (E10). Young passages of one surah share one due phase (E14).
- Feasibility-dependent bounds (S6 every eligible ayah within 90 days, S7 max gap ≤ 67 days, S9 fragment growth ≤ 1.25×) hold only at budgets at or above `neededMinutes`; below it the app says overloaded and the measured regression bounds in the LONG suites apply. **Recovery after a gap** (E42d, 2026-12-04) is one of them: where the same reciter without the gap needs no more than the budget (day 0 and the last day), the late count returns to its level before the gap within 45 days; below the needed figure it is judged against that reciter on the same days: the excess of late passages the gap left never grows after the first day back, and a three-week gap's is at least halved by day 89 (`scheduling-audit.test.ts`, `recovered`).
- **Minutes the run leaves** (E42b, E42c, 2026-12-04): after the run, what it left of its own minutes (stopped before a resting passage it may only read whole, or with less than `SPLIT_FROM` of the next passage room) goes to late material left out of the day, longest late first, whole passages; while keeping falls short, then to due material, as one stretch in mushaf order on from where the run stopped (past the passage it stopped before, where the walk still begins tomorrow), whole passages, at least `DUE_STRETCH_MIN` (1 minute); otherwise to new work as before. This is what keeps a passage stepped over at a wrap (the lap estimated from every minute of older review while pieces took part of them: E42a) within its deadline: once late it is read in minutes the run leaves rather than waiting for the pieces' share. (Sizing the lap and the lookahead from the run's expected minutes instead was built and measured on the development seeds: more pieces, two bounds lost and new late passages elsewhere; withdrawn.) Within the run's minutes, so never past the budget for review; the walk does not move for them; outside the pieces' share (H1's quarter is for what pieces take from the walk), reported as `trace.old.leftoverMinutes`. A due (not late) piece is never said overdue.
- **No new lines while keeping falls short** (owner, 2026-12-04, G6, E42c): when the minutes cannot keep what is memorized at the longest cycle (`keepingShort`'s rule without the late count), new lines are what `allocate` gives, nothing, whatever the day's review leaves (`compose` sized them from the day's actual review before). Relearning (the floor) is sized as before, without fresh lines after it; a session asked for is the reciter's own. Today keeps saying "Needs N min".
- **A resting passage longer than the day** (E43, 2026-12-04): never divided; as the run's first it is read whole within the allowance, or, longer than that, stepped over when a later passage of its surah is owed today (the run reads that one), and otherwise waits (before E43 it waited in an owed surah too: the run empty, the walk standing still).
- **Tails** (E11): a passage left with one or two ayahs is finished in the same piece when its cost fits the allowance the piece may use (an overdue piece's `shortOver`, the run's first passage divided because longer than the day: the day's allowance).

## 8. Invariants: where each is enforced and checked

| Id | Invariant | Enforced in | Checked by |
|---|---|---|---|
| Q1 | Coverage valid, inside 1..6236, memorized for review, not for new | `coverage.ts`, `compose` | `coverage.test.ts`, `engine-invariants.test.ts` |
| Q2 | A title names exactly its coverage | `labels`, `plan` `oldTitle`/`runTitle` | `titles.test.ts`, `split.test.ts` |
| Q3 | The player plays exactly the coverage, in order | `audio-reciters` `queueOf` | `audio-reciters.test.ts` (device check pending) |
| S1 | Same state, same day → same plan at any hour | `planningView` | `planning-view.test.ts`, `engine-defects` E19 |
| S2 | No ayah in two of today's tasks | `compose`, `rebuildDay` holdout | `engine-invariants.test.ts`, state machine |
| S3 / S3b | A rebuild keeps the basis plan's pending obligations except held-out and closed-kind coverage; a closed kind's remainder first tomorrow | `rebuildDay` | `rebuild.test.ts`, `rebuild-day.test.ts`, state machine |
| S4 | The walk never steps over an unrecited eligible ayah of its run | `saveRecitation` resume, holdout | `walk.test.ts`, `engine-defects` E6 |
| S5 / S11 | Fresh and rebuilt days within the hard limit | `allocate`, `fitLimit` | `walk.test.ts`, `engine-defects` E29, machine OVER_LIMIT |
| S6, S7 | 90-day coverage, 67-day max gap (feasible budgets) | whole engine | `test:long` suites (`scheduling-audit.test.ts`, `walk.test.ts`, `reciters.test.ts`, `goals-plan.test.ts` and the other `describeLong` blocks) |
| S9 | Fragment growth ≤ 1.25× | construction | `engine-defects` E15 pin (LONG): **not met** |
| S10 | Same precedence fresh and rebuilt | basis plan | `engine-defects` E5 |
| S12 | Long ayah never overwritten or memorized early | `applyRecitation`, compose | `engine-defects` E28, E32 |
| S13 | Forgot material rescued at every budget with rescue | rescue | `engine-defects` E27 pin: **not met** |
| C1–C4 | Credit bound to the shown task; reasons; once; delete = never | `completion.ts`, store, `rewind` | `state/completion.test.tsx`, `rewind` property tests |
| C5 | No time after the planning day reads as recent | `planningView` | `engine-defects` E3 |
| P1 | Damaged plan or walk recovers from the log | `tasksFromLog`, `walkFromLog` | `state/engine-defects` E22, E23 |
| P1b | No readable plan for today (damaged, or absent after a restore) with entries recited today: done tasks recovered from the undo records (ids, ranges, ratings, extras; entries credited ahead by a set-back clock count as the day recited, `workedOn`), the rest rebuilt on the day's basis; the backup's format and `PLAN_DAYS` unchanged (E36) | store `planNow`, `workedOn`, `recoveryOf` | `state/engine-defects` U2/E36, `state/backup-restore` E36, `lib/worked-on` |
| P2 | Backup round trip identical | `backup.ts` | backup property tests |
| P3 | A restart builds the same plan | store hydrate | state machine (restart after steps), `engine-defects` E35 |
| X1 | Forecast day 0 = the plan, day 1 = the next real plan; inputs never mutated | `forecast.ts` | `forecast.test.ts` › X1 |
| X2 | A reading-only reciter has no hifz tasks anywhere | `planNow`, `forecastDays` | `engine-defects` E24 |
| X3 | One attention rule everywhere | `health` `attentionOf` | `health.test.ts` › X3, `engine-defects` E25 |
| — | No engine answer changes unintentionally | — | `perf-identity.test.ts` (re-record only for a stated change) |

**Pins.** A defect not yet fixed is pinned as `test.failing` in `src/lib/engine-defects.test.ts` or `src/state/engine-defects.test.tsx`, stating the behaviour after the fix. `ENGINE_DEFECTS_PLAIN=1 npm test -- <file>` runs pins plainly to read why they fail. When a fix lands its pin starts failing: make it a plain `test` and close the `CLOSURE.md` row. Never weaken a pin to keep it failing.

**The state machine** (`src/state/engine-machine.test.tsx`) drives the real store and SQLite through random actions with restarts and checks the invariants that hold after every step. `npm test` runs 8 seeds × 20 steps, `test:long` 250 × 40; `HUNT_SEEDS`, `HUNT_STEPS`, `HUNT_FIRST` chase one seed. Generators: `src/lib/testing-gen.ts` (`genCase`, `genInventory`, `genSettings`, `auditScenario` for the audit's named seeds).

## 8a. Lateness (owner, 2026-12-03, lateness metric correction)

- **Late means past the deadline.** A passage is late on a day when the days since its last review (its oldest memorized ayah's) exceed `deadlineDays` of its tier and interval (`plan.ts` `daysPastDeadline` > 0): interval + `DEADLINE_SLACK_DAYS` for standard and repair, the cap for firm and settled, no further grace. It is counted from the review, never from the due day, so moving a due day (the interval nudge, a coordinated due phase) never moves a deadline. Recent material is the recent task's and never late; young material is judged at its own deadline (young cadence + slack). `planStatus().behind` and the scheduling audit's asserted `lateSteadyAvg` count exactly these passages (the audit checks the two agree on daily runs; `late-metric.test.ts` pins each tier's boundary: the day before the deadline, the deadline, the first day past). `lib/health` `isLate` gives the same answer from the due day, except that it never counts young material (a known difference, reported to the owner).
- **Due-day delay is a diagnostic, never asserted.** The original count (due day more than 7 days past) is reported as `dueLateSteadyAvg` beside the review-timing diagnostics (`testing-metrics` `reviewDiagnostics`: passages past their preferred due day and by how much, days past the deadline, actual intervals between reviews per tier, the share read by the preferred due day, reads before 0.8 of the interval, the longest gap, tiers over time). A meaningful fall in preferred review frequency is investigated and justified even when the deadline gate holds: the engine must not defer material to its deadline because the gate permits it.

## 8b. Robustness: seed ensembles (owner, 2026-12-03)

Every lateness, coverage and graduation bound is a final acceptance criterion at its stated value; none is raised. A deterministic fixture passing is regression protection, not proof: important scheduling metrics are also judged over reproducible seed ensembles (`node scripts/ensemble.mjs run`, seeds varying ratings, attendance and review ages; the same seeds for base and candidate).

**The permanent statistical evaluation methodology** (owner, 2026-12-03; `node scripts/ensemble.mjs gate`, classes and tolerances in `scripts/ensemble-gate.json`; rules and reasons: `CLOSURE.md` › Statistical evaluation methodology):
- *Strict correctness invariants* (coverage validity, duplicates, lost obligations, completion credit, hard workload limits, persistence and recovery, retention and status transitions, unaccounted starvation): zero tolerance, no noise allowance; any seed failing fails.
- *Absolute quality bounds*: unchanged, judged on median and p90 over the seeds. Where the base already fails one, an intermediate change is judged by the statistical gate (the non-regression policy); the bound stays an open final acceptance requirement and is never raised.
- *Stochastic metrics*: noise-aware paired comparison over development seeds 1–60. Per row, the paired median difference and the difference of the bad-side p90s with paired bootstrap confidence bounds (10,000 resamples, fixed seed), against tolerances pre-registered per metric before any candidate is evaluated. A regression is a statistic whose bootstrap test "within tolerance" is rejected by Holm's procedure at α = 0.05 within its family of correlated metrics; non-regression is established only when both one-sided 95 % upper bounds are within tolerance; anything else is inconclusive and investigated, never read as non-regression. Regressions in safety families (lateness, coverage, repair at the end) fail a candidate; in quality families (review frequency, fragmentation, progression) they fail unless the mechanism is measured and justified, and are then recorded as outstanding.
- *Held-out validation*: a frozen candidate is run once on a never-used seed set (the first: 401–460); a set used for a verdict is spent and refused afterwards, and a candidate tuned after it needs a new one. The failing-row count against an A/A run is a diagnostic, never an acceptance criterion.

## 9. Open items (from `CLOSURE.md`, 2026-12-03) and what each means for a reciter

| Id | State | What a reciter may see |
|---|---|---|
| E8 (with U4) | Open (Phase 6) | A passage's tier and rescue read its average strength, so a weak stretch inside an otherwise solid passage can wait for the passage's interval instead of coming back sooner; reading part of a passage can make its tail look late |
| E11 | Open | A review piece may stop with a short tail of a passage left for another day; the general rule tried cost lateness on the year-long run |
| E12 | Open | One late passage turns off whole-surah walking, so on those days review may start or stop mid-surah |
| E13 | Open | Neighbouring passages carry their own due days, so the strengthening days of one surah may not be read together |
| E15 | Open (pinned, LONG) | Over a year old review splits into more stretches (1.76× month 2 by month 12, bound 1.25×): more, shorter pieces a day |
| E27 | Open (Phase 6) | At very small budgets (around 5 minutes) material just rated Forgot can be held out of rescue for a few days |
| E21 | Fixed | A Solid settles a firm ayah at least min(14, the firm interval in force before the review) after its last review: the store works the interval out as it records the review (lib/plan `settleGapsFor`) and keeps it in the entry's undo (`p.s`), so a replay after a deletion reads the same gap; an entry without it (older entries, checks, the forecast) settles at 14 days as before. Still open in the walk (D-A): the lap may take a resting firm passage before its interval, and such reviews do not settle |
| E32 deletion | Fixed | Deletion in progress and after graduation both leave what the remaining history gives, read over the deleted part's whole attempt (§6); one limitation: a repeated part's newer entry deleted keeps the graduation at its recorded rating |
| E2, E25 | Fixed, device check pending | Logic tested; not yet seen on a device |

Each open row's root cause and the attempts tried (with the measured regressions that stopped them) are in `CLOSURE.md`.
