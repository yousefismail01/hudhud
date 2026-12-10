# Scheduling engine: audit findings and implementation plan

Status: **revision 4, approved for implementation (owner, 2026-12-03).** Revision 3 recorded the owner's decisions D-A to D-K (§11), resolved the gaps the owner named (§7), and added the defect closure matrix ([CLOSURE.md](CLOSURE.md)), the expanded verification (§9) and the workload rules (§7.8). A third adversarial review found 4 critical, 15 major and 10 minor problems in revision 3; revision 4 resolves all of them (§12), together with the owner's final requirements of the same day. Implementation proceeds by the phases in §13.

Investigation ran on 2026-12-03 at commit 666390b, by six independent investigators, followed by two adversarial reviews that corrected the plan and added E27–E33. Each finding links to a detailed report in this folder, with file:line references and an executable fixture in `fixtures/<area>/*.test.ts(x).txt` (drop the `.txt` and put it in `src/lib/` or `src/state/` to rerun). Labels: **CONFIRMED** (reproduced by a fixture), **SUSPECTED**, **RECOMMENDATION**, **DECIDED** (by the owner).

| Report | Area |
|---|---|
| [ranges.md](ranges.md) | Quran data, range operations, task naming and playback, reference coverage model |
| [oblig.md](oblig.md) | Lifecycle map, obligation sources, precedence as coded, overlap and lost work on rebuilds |
| [shape.md](shape.md) | Assignment shape, fragmentation, continuity; 83 runs of 150–365 days |
| [load.md](load.md) | Workload, coverage, fairness; 25 journeys × 365 days; metrics harness; guarantees G1–G15 |
| [ret.md](ret.md) | Retention model, completion semantics, determinism, time |
| [xf.md](xf.md) | Persisted state, races, recovery, cross-feature consistency, migration constraints, performance |
| [adv-plan.md](adv-plan.md) | First adversarial review of the plan: 19 findings |
| [hunt.md](hunt.md) | Adversarial hunt in the store: ~2,320 seeded action sequences, 6 new defects (E28–E33) |
| [CLOSURE.md](CLOSURE.md) | Defect closure matrix: every confirmed and suspected defect, its phase, test and status |
| [baseline-shape.md](baseline-shape.md), [baseline-load.md](baseline-load.md), [schedules/](schedules/) | Baseline metric tables, and full-year daily plans for six profiles |

## 1. Executive assessment

What the evidence supports, with its scope stated. "Fresh plan" means a plan built once at the start of a day; "rebuilt plan" means today's plan rebuilt after something changed during the day. The two are not equally sound today.

**Holds today (measured, not guaranteed beyond what was run):**

- **Data and ranges:** all 114/30/60/240/556/604 divisions cover 1..6236 with no gaps or overlaps; every range operation used by the engine matches an independent bitset model on 1,500 random inventories.
- **Fresh plans:** no invalid or reversed range, no unmemorized ayah in review and no ayah in two tasks, across 1,500 inventories and 25 × 365 simulated days. No fresh day exceeded the budget's hard limit.
- **Coverage in simulation:** with the minutes at or above the needed figure, every memorized ayah was reviewed within 90 days, no passage starved and lateness stayed within 2–3 days. Overloaded configurations (J10, J20, J21) did not meet those bounds; the app said overloaded on every such sample (G15). These are simulated outcomes with fixed rating patterns, not measured retention.
- **Completion:** completing the same task twice has no extra effect; deleting an entry restores the history exactly (property-tested).
- **Determinism:** the same inputs at the same instant give the same plan. The same day rebuilt at another hour does not (E19).

**Does not hold today:**

1. **Rebuilt plans** drop unrecited work (E4, E6), invert precedence (E5, E30), and can exceed the budget's hard limit (E29).
2. **Completion credit** can go to a different task from the one recited (E1), and a long ayah can be overwritten or restarted (E28, E32).
3. **Assignment shape** fragments: short surahs cut, one surah in several pieces, tails left behind, growing over the year (E9–E15).
4. **Names and playback** disagree with coverage (E2, E17, E18).

None of these calls for a new scheduling architecture, a persistent queue or a coverage ledger: obligations are derived each day from per-ayah history, and no fixture lost coverage permanently (G2 holds in every journey). The recommendation, approved in principle, is an **incremental correction of the existing engine** (§6) in nine phases (0–8), each gated by tests that fail today.

## 2. How the engine works today (summary; the full map is oblig.md §1, the persisted state xf.md §1)

1. **Canonical data:** `data/quran.ts` (ids 1–6236, 556 passages).
2. **Progress:** the snapshot (`lib/snapshot.ts`: state, strength, reviewedAt, memorizedAt per ayah).
3. **Survey:** `plan.ts survey`, one record per passage, with `scheduleOf` the one place tiers, intervals and due days are set.
4. **Allocate:** review first (recent, then old at its cycle share; new work gets the rest; the floor, deadlines, overloaded).
5. **Walk:** old review from `agenda.walk` in mushaf order, plus pulled pieces (overdue, repair, returned, checks, assigned) and rescue.
6. **Compose:** the day's tasks.
7. **Store:** saves the plan (`daily_plan`, one JSON task list per day).
8. **Recite:** `completeTask(id, rating, …)`, then `applyRecitation`, through `ayahAfter` per ayah.
9. **Commit:** progress, the log row with its undo, the plan and the agenda in one transaction.
10. **Next plan:** the next build.

**Authoritative state:** progress, the log and its undo, edits, `agenda.walk`, skips, asides, the long-ayah record, goals, pace, the schedule history. **Mixed:** the saved plan (done tasks are frozen records; pending tasks are a cache of a derivation). **In memory only:** attendance (derived from the log, today excluded, so it is the same all day and after a restart).

**Rebuilds during the day:** not after an ordinary recitation. After unskip, Today only, set aside, bring back, by heart, pause, Recite now, a logged session, an edit, a teacher check, an assignment change, and a settings change while nothing is recited (oblig.md §7).

## 3. Confirmed defects

The full list, with root cause, fixture, severity, phase, expected behaviour, regression test and status, is [CLOSURE.md](CLOSURE.md). Summary by area:

| Area | Defects | Severity |
|---|---|---|
| Wrong or lost credit | E1 (credit to a swapped task), E28 (long ayah overwritten), E31 (undo skip loses old review), E33 (stale extra credits nothing) | P1, P1, P2, P3 |
| Rebuilt plans | E4 (passage holdout drops work), E5 and E30 (precedence and funding), E6 (walk steps over), E29 (hard limit broken), E7 (Do more repeats) | P1 ×4, P2 ×2 |
| Shape and continuity | E9–E15 (short surahs cut, pieces out of order, tails, whole-surah walking off, scattered strengthening days, recent holes, growth), E16 (fresh share rounding) | P2, P3 |
| Retention | E8 (weak ayahs hidden by averages), E21 (settling unreachable), E27 (rescue blocked at small budgets), E32 (long-ayah part ratings ignored) | P1, P2, P1, P2 |
| Time | E3 (clock forward hides material), E19 (plan depends on the hour), E20 (attendance counts empty days) | P1, P2, P3 |
| Recovery | E22 (plan recovery), E23 (walk recovery) | P2 |
| Names, playback, consistency | E2 (playback span), E17 (old titles), E18 (new named as relearning), E24 (reading-only forecast), E25 (two weakness rules), E26 (latent range edge cases) | P1, P2, P3, P2, P2, P3 |

**Duplicated logic** (ranges.md §10): two range joiners that differ on invalid input; eight hand-written "mask or ids to ranges" copies; four line counters, two size measures and three page-touch builders; three ", then " title splitters; no single rule for task ranges.

## 4. Suspected, not yet confirmed

Each gets a fixture in Phase 0 and a final disposition (confirmed, disproven, unresolved, or outside supported behaviour) in CLOSURE.md.

| Id | Suspicion | How it is settled |
|---|---|---|
| U1 | The agenda settled on return to the foreground rebuilds the plan while Recite is open (same exposure as E1, E19) | Store fixture: Recite open, background, foreground across a skip's expiry. Closed by Phase 2 either way (credit is bound to the shown task). |
| U2 | A plan saved for a future day pushes today's out of the backup's newest two (xf.md §9) | Backup fixture with a floor-day plan. |
| U3 | At a 5-minute budget the run skipped 67:15 once, unexplained (shape.md §3) | Rerun the seed with the walk traced; disposition from the trace. |
| U4 | Reading part of a passage changes its tier, so its old tail reads as late (shape.md S1) | Fixture; if confirmed it joins E8's fix (tier from the weakest stretch, not the mean). |
| U5 | Foreground settlement and a teacher check interleave with a recitation commit (adv-plan §E5 item 9) | Store fixture with the check auto-applied while Recite is open. |

## 5. What the engine should balance, and where each rule comes from

- **Traditional hifz practice:** *sabaq* (new lines), *sabqi* (recent material, reviewed often until it settles), *manzil* (cumulative revision in mushaf order, a portion a day, coming round on a cycle). Hudhud has all three: new, recent/young and old; the walk is the manzil, rescue is targeted repair.
- **Evidence-supported principles:** spacing beats massing, retrieval strengthens memory, lapses need sooner return. The engine follows these through `scheduleOf` tiers and repair. No interval is claimed universally optimal. The learned curve stays gated (`memory-eval.test.ts`).
- **Hudhud product decisions:** review before new, the floor, deadlines, overloaded, the softened rule, young every 3 days, set-day changes effective tomorrow (CLAUDE.md, "Owner decisions"). This plan changes only what §11 lists.

## 6. Architecture: what stays and what changes

**Keep:** the survey → allocate → walk → compose pipeline, `scheduleOf` as the one schedule, the stored walk cursor, the deadline and floor rules, `ayahAfter` as the one per-ayah rule, compute → commit → publish. They are why coverage, the hard limit and lateness held in every fresh-plan journey.

**Alternatives weighed** (brief §27):

| Approach | Verdict |
|---|---|
| Independent section-based scheduling | That is what pulled pieces already are, and the source of E9–E13. More of it would fragment further. |
| Pure due-date or priority queue | Loses the continuity the walk gives (manzil order); the day would jump around the Quran. Rejected. |
| Persistent review queue or coverage ledger | Obligations are already derived from per-ayah history every day (§7.2), so nothing a ledger holds is missing. A ledger adds persisted state, a migration and a second truth to disagree with the snapshot, and fixes no confirmed defect. Rejected. Reopened only if a fixture shows an obligation that cannot be derived from authoritative state. |
| Sequential cycle (strict manzil) for resting material | Option (c) of D-A; not chosen. Option (a), one due phase per surah, gives contiguous review while keeping per-passage intervals. |
| Unified obligation reconciliation | Yes, in a narrow form: one holdout rule (exact coverage) and one funding rule (§7.1) used by every build. Not a new layer. |
| Surah-aware grouping | Yes, for pieces built outside the walk's run (Phase 5). The run already does it (`walkWhole`). |

**The changes, by layer** (each detailed in §7):

1. **Canonical coverage:** one pure `lib/coverage.ts` replaces the eight copies: sorted, joined, validated ranges and the set operations, tested against a bitset model. Recitation order stays `stopped.ts` `rangesInOrder`. Names are built from coverage, never parsed from a title. The player takes those stretches in that order.
2. **Completion bound to what was shown** (§7.6).
3. **One day basis for rebuilds** (§7.1): exact-coverage holdouts and per-kind funding from the day's basis, derived from authoritative state, so a restarted app rebuilds the same day.
4. **Surah-aware construction** (§7.4) for pulled pieces, rescue and recent, with D-A's due phase per surah.
5. **One planning instant per day** (§7.5) and a clock rule for future-dated records.
6. **Retention fixes** (§11 D-E, D-K): weak stretches no longer hidden by averages, a settling rule that can be met, long-ayah parts.
7. **Recovery and consistency:** plan recovery from the log's undo, walk recovery from `undo.w`, the forecast filtered for reading-only, one weakness and urgency rule, titles from coverage, attendance counting an empty set day as attended.

**Persisted state.** One addition: a done task keeps the fingerprint of what was shown (`Task.fp`, a string inside the saved plan's existing JSON, read tolerantly by `readTask`; §7.6). No schema change, no new key, no new table. The day basis is derived (§7.1); the long-ayah record keeps its shape, its part ratings read from the log (§7.7); the completion generation is in memory. Backup compatibility: an older app reading a plan with `fp` ignores the field (`readTask` copies known fields only); a newer app reading an older plan treats a done task without `fp` as matching any submission of its id (today's rule), so nothing changes for plans saved before the update.

## 7. Resolved designs

### 7.1 The day basis: rebuilds and restarts

**Problem.** A rebuild today calls `compose` on the snapshot after today's recitations. Recited material is then fresh, so the backlog, the late minutes and the split all change, and the done tasks' minutes are subtracted from a split that no longer matches the morning (E5, E29, E30). An allocation kept only in memory would differ after a restart.

**Design (revised after review R1, R2, R11, R29).** Every rebuild of a day works from **the basis plan**: the plan the day would have had with nothing recited today, built from authoritative state.

- **The basis** is a pair, snapshot and agenda, derived, never stored:
  - *snapshot*: progress without today's recitation entries (planned tasks, extras, logged sessions, Recite now), selected by the log row's credited `day`, computed by `lib/rewind`'s replay (the same rule deleting uses, property-tested), so today's edits, checks and restores stay applied in their recorded order, and a check replayed onto ayahs it originally skipped gives the counterfactual (consistent with deletion);
  - *agenda*: the current agenda with today's recitation effects undone from the undo records: `walk` from the earliest of today's `undo.w[0]`, `longAyah` from the earliest `undo.l[0]`, goals marked met today (`undo.m`) unmet, by-heart items ended today (`undo.h`) restored; today's skips and Today only removed (they are applied as holdouts and closed kinds below); asides, pauses and assigned changes kept (inputs).
  - Recitations credited to yesterday across midnight are not today's and stay in the basis.
  - An entry without its prior rows (a partial restore, legacy rows) cannot be removed: that day's basis is marked approximate and the rebuild falls back to the current rule (the fresh build on the current snapshot, as today), counted in a test so it is never the common path.
- **The basis plan** = `compose(basisSnapshot, settings, planning instant, [], basisAgenda)` with a trace. The trace already holds the allocations: the recent minutes, `baseLeft` and the late `extra` of older review, rescue's minutes (folded into old or not), pulled and check minutes, the new minutes.
- **The rebuild** = the basis plan, less what is held out today (below), with each kind's room = its basis allocation less what that kind used today; plus any obligation created by an input that changed since (an edit, a check, an aside ending, an assignment, a settings change), funded within the same rooms. Pending coverage of each kind ⊆ (the basis plan's coverage of that kind − held out) ∪ coverage created by changed inputs.

Consequences:

- A restarted app, a restored backup (the log and its undo travel with it) and an uninterrupted app with the same authoritative state build the same day (P3).
- A fresh build (nothing recited today) has basis = current: the fresh plan is unchanged by this design.
- Voluntary work (an extra, a logged session, Recite now) over planned coverage satisfies it: the task shrinks by what was recited and nothing replaces it (no backfill). The planned figure is the basis plan's less what voluntary work satisfied; the satisfied part shows as done by the extra, so the workload is not hidden.
- Cost: one replay over today's entries and two composes per rebuild (about 2.5 ms at 30 juz today); benched. The undo data is made available at each `rebuildPlan` call site (5 in the store, 1 in `rewind`); today undos are read only at hydrate.

**Holdouts at exact coverage (D-D).** One set, `heldToday`, built from today's records, applied to **every** kind (R10: a skip keeps today's behaviour of not returning under another name):

| Record | Holds out |
|---|---|
| A done task or extra (planned, Do more, logged, Recite now) | exactly the ayahs it recited (the stopped cut included) |
| A skipped task | exactly its coverage |
| An aside | its coverage (already a mask) |
| A pending extra | its coverage |

The rest of a passage stays eligible. The whole-surah walk (`allOf`) applies `heldToday`. `withRecitedToday` keeps its rule for new lines. Removing a pending extra rebuilds the pending tasks (R21).

**Closed kinds.** A kind with a done planned task is closed for the day (unchanged). Its remaining basis coverage (for old: the tail after the stop point) is not re-planned today under another kind; it keeps its due day and the cursor, so it is first tomorrow (S3b).

**Funding.** `room(k) = basisAllocation(k) − used(k)`, with `used(k)` the minutes of done planned tasks of kind k. Rescue keeps its own allocation whether old is done or skipped (whether or not it was folded into old in the basis). A skipped kind's allocation is not spent and not moved to another kind (skipping review never buys new lines; skipping old never shrinks rescue: E30). Late minutes come from the basis's late set less what was recited, whether or not old is closed (E5).

### 7.2 Review cursor, coverage and cycle completion

**What carries an obligation.** Every review obligation is derived each day from per-ayah history (`reviewedAt`, strength, `memorizedAt`) through `scheduleOf`: a passage's due day and deadline. **The cursor carries no obligation.** It only orders eligible material for the walk. Therefore:

| Event | Effect on obligations | Effect on the cursor |
|---|---|---|
| Ayah actually reviewed | its due day and deadline move forward (`ayahAfter`) | an old task moves it to the ayah after the last one recited in the run |
| Deferred (resting, not yet due) | none: it comes due on its day | none |
| Skipped (task skipped today) | unchanged: still due, still has its deadline | unchanged (holds) |
| Set aside | held out until the aside ends; when it ends its obligations are as history says (overdue if overdue) | unchanged |
| Temporarily ineligible (by heart, young, recent, not memorized) | carried by its own kind (by-heart check, recent, new) | stepped over by design (not a review obligation of the walk) |
| Partially completed task | recited ayahs move; the rest keep their due day | moves to after the last recited ayah |
| Urgent interruption (rescue, pulled piece, check) | the pieces' ayahs move | unchanged: pieces are beside the run, never moves of the cursor |
| Inventory grows | new material enters recent; later old by its own history | unchanged |
| Inventory shrinks | obligations of removed ayahs vanish with them (correct: not memorized) | unchanged; the walk skips unmemorized ayahs |
| Plan regenerated | none (derived again from the same history) | unchanged (the cursor moves only in `saveRecitation`) |

**Cycle completion is not inferred from the cursor.** Nothing in the app claims a round is complete when the cursor wraps (checked: no screen or figure reads `wrapped`). Coverage is measured only from `reviewedAt` (S6). The cursor's wrap is not proof of coverage, and no future feature may treat it as such (contract in Phase 8).

**Why nothing can disappear.** An ayah the walk steps over, for any reason, keeps its due day and deadline: its obligation exists as long as its history says so (stored obligations, `assigned`, `returned`, by-heart checks, the long ayah, persist until met). **Existence holds unconditionally. Timeliness is conditional:** when the budget is at or above the needed minutes and old review is not skipped, late material is paid first, up to the whole budget, out of new work (the catch-up rule, G5), so a cursor fault delays an obligation at most to its deadline plus the catch-up. There is no catch-up on a "Today only: new" day, on a lighter day, or while old review is skipped; overloaded, the lap is sized to the minutes there are (up to `LAP_MAX_OVERLOADED`) and the app says overloaded (G15). E6 is a delay of this kind; S4 removes it. A future-dated record could satisfy an obligation falsely; the age rule (§7.5) removes that.

**Adversarial scenarios (Phase 0 property, run in the store harness):** several unreviewed gaps across several surahs; old review skipped on alternate days, and for N consecutive days then resumed; inventory edits adding and removing ayahs between recitations; rescue and pulled pieces on most days; rebuilds after every action. Assertions: S4 (the cursor never passes a memorized, eligible, unrecited, non-resting ayah of the run, where eligible excludes ayahs inside the fresh share), and every memorized ayah reviewed within its deadline plus the measured catch-up (feasible, old not skipped) or flagged overloaded (G15). If the existing cursor satisfies these after the S4 fix, it is kept (the expectation).

### 7.3 Obligations, classification and satisfaction

**Precedence** (unchanged in kind; now identical in fresh builds and rebuilds, S10):

| Rank | Kind | Source | Eligible coverage |
|---|---|---|---|
| 1 | Floor: recent and young | memorized in the last `RECENT_DAYS` / young on its due day | memorized, recent or young |
| 2 | Late material and the floor's due repair | past deadline / repair due | memorized, old |
| 3 | Rescue | weakest due below `RESCUE_BELOW` | memorized, old |
| 4 | Old review (walk) | cursor plus lap rule | memorized, old, not resting beyond the lap |
| 4 | Checks and assigned review | yearly by-heart check / teacher | memorized (share-capped inside old) |
| 5 | New and relearning | `learningOrder()` | not memorized (relearning: forgotten) |
| — | Extras (Do more, logged, Recite now) | the reciter | per kind; never planned |

**Satisfaction matrix: what a recitation satisfies.** Every ayah in a credited coverage moves once through `ayahAfter`, by its own state now. That one move satisfies every obligation the ayah had today, whatever kind the task was:

| Recited as | Satisfies | Does not satisfy |
|---|---|---|
| Recent task | that ayah's recent or young need, and any late, repair or rescue need it had | nothing else on other ayahs |
| Old task | the ayah's review need of any kind; moves the cursor | ayahs of the run not recited (stop point) |
| Rescue | the ayah's review need; strength from the rating | the rest of a long passage cut by the share (stays owed, tomorrow first) |
| New task | memorizes (`Forgot`: stays not memorized, retried); its last ayahs also enter tomorrow's recent | review of ayahs it did not name |
| Extra or logged session | as the matching kind, for its ayahs | nothing it did not name; it closes no kind (logged, Recite now) or closes its kind (Do more, as today) |
| Teacher check | moves strengths and `reviewedAt` of ayahs not recited that day or later (`checkOutcome` → `ayahAfter`), so it moves due days and satisfies due and assigned review of those ayahs; no log row | a recitation's credit, streak or Noor |

**Intentional repetition versus accidental duplicate.** Intentional repetition is a same-coverage recitation that a rule names or the reciter chooses: the recent floor over a new task's last ayahs (the next day); a retry after Forgot (new lines rated Forgot return as new the next day; a long-ayah part rated Forgot repeats that part, D-K); a Do more or Recite now the reciter points at material already recited today (the default Do more holds it out, D-C). Each is its own task (`extra-N` or a later day's task) with its own completion identity (§7.6). An accidental duplicate is the scheduler planning the same ayah twice in a day without such a rule: forbidden (S2).

**Skipped versus completed.** A skip changes no history: the ayahs keep their due days and are first tomorrow; today's build leaves that kind out (`skipped`) and holds out exactly the skipped coverage from every kind (today's behaviour, now ayah-exact). Completed coverage changes history and is held out of every kind today.

**Becoming eligible again.** A completed assignment's ayahs are eligible again only when their history makes them due again (a later day), or when a rule names same-day repetition above. Within a day a completed coverage is never offered again, through any path (S2).

**Not confused:** excluded (held out today: recited, skipped for that kind, aside), completed (history moved), deferred (resting, due later), not yet due (inside its interval), ineligible (not memorized for review; memorized for new; by heart). Each ayah's state on a day is exactly one of these per kind, and the explainable-state property (S14) checks it.

**Weak ratings.** Same day: a Shaky or Forgot changes strength now; nothing of that coverage is re-planned today (it was recited). Future: repair or rescue by the new strength from tomorrow; Forgot on new lines returns them as new; on a long-ayah part, that part repeats (D-K).

**Manual recitations and extras.** A logged session and Recite now are credited like any recitation, hold out their coverage from today's pending tasks, and close no kind. Do more closes its kind for the day (unchanged). None is counted in planned minutes.

**Assigned review (D-H).** Allocation unchanged: suppressed while late material is paid. Accountability: an assigned stretch not reached stays in `agenda.assigned` until done or withdrawn; a property checks it is offered on the first day the backlog clears.

### 7.4 Assignment construction: strict requirements and optimization objectives

**Strict (a failure is a defect):**

1. Every range valid, inside 1..6236, never reversed (Q1).
2. Exact eligible coverage: review names memorized, eligible ayahs only; new names not-memorized ayahs only.
3. No ayah in two of today's tasks except the named repetitions (S2).
4. No lost obligation: everything not planned keeps its due day and deadline (§7.2).
5. Completion credit equals what was recited (C1).
6. The budget's hard limit for planned work (S5, S11), except one indivisible long ayah.

**Optimization (measured, with targets; never bought by breaking a strict rule, a deadline, or by reviewing early what is not due):**

1. Whole surahs: a fully eligible short surah is read whole or not at all (D-B).
2. Fewer fragments: pieces of one surah joined in mushaf order; no tail left when finishing it fits the day's allowance.
3. Meaningful boundaries: a longer surah is cut at passage (ruku') boundaries; inside a passage only when the passage alone exceeds the room.
4. Coherent order: a day's review reads in mushaf order within each kind.
5. Predictable continuation: the walk resumes where it stopped; neighbours come due together (D-A).

**Justified fragmentation, judged by an independent reference** (R19). The classifier never reads the engine's trace. It sees only the snapshot, the day's held set and the budget. A break between two pieces of one surah in a day, or a cut inside a passage, is **justified** iff the ayahs between them are not memorized, held out today, ineligible (recent, young not due, by heart, aside) or of a different tier, **or** extending the piece across the gap to the surah's end (or the next passage boundary) would exceed the budget plus the allowance, **or** it is a longer surah cut at a passage boundary at the end of the day's room. A share-cap cut counts as justified only when the hard-limit test also holds. Otherwise the break is **unnecessary**. The shape metrics in §10 count unnecessary breaks; justified ones are reported apart.

**D-A, coordinated due phases (revised, R12; owner's scope item 3). Withdrawn by the owner on 2026-12-10 after four measured versions (CLOSURE E13): not to be rebuilt without new evidence.** The coordination unit and the assignment size are separate:

- *Coordination*: resting passages of one surah (a hizb inside a long surah) form a group with one target day: the latest own due day among the members within a window, subject to two bounds per member: never later than its own due day + `DEADLINE_SLACK/2` (well inside its deadline), and never earlier than its own due day − 20% of its interval (and never before the tier's lower bound, so settling stays reachable). A member whose bounds cannot meet the group's target keeps its own day: no earlier-due obligation waits to synchronise.
- *Assignment*: a group larger than the day's room is read as contiguous assignments over consecutive days in mushaf order, each within the day's room, cut at passage boundaries; what is not read today keeps its own due day and deadline (accountable). Urgent needs (late, repair, rescue) keep their own timing and are never pulled into or held back by a group. The hard limit is unchanged.
- Tests: no review earlier than (due − 20% of interval); no member later than its deadline; a group larger than the budget is read over consecutive days with no member lost; the settling count over 365 days is at least today's. Run over all 114 surahs, the generated inventories and budgets 5–90.

**D-B, splitting.** A short surah (`SHORT_SURAHS`) fully eligible is whole or tomorrow, unless it alone exceeds the day's review room or part of it is past its deadline (then the late part is read, a justified break). Longer surahs may be split at passage boundaries, within `PULL_SHARE` and `REPAIR_FLOOR`.

**Validation over all 114 surahs:** a generated suite plans every surah alone, every surah inside a larger inventory, every surah partly memorized (front, back, middle, with gaps) and every pair of neighbouring short surahs, at budgets 5–90, and checks the strict rules and the unnecessary-break count.

### 7.5 Clock and date semantics

| Term | Meaning | Source |
|---|---|---|
| Recorded time | when an event was written: `reviewedAt`, `memorizedAt`, log `at` | the phone's clock at write; never rewritten |
| Current time | `Date.now()` | the phone |
| Planning day | the local calendar day the plan is for | always `dayKey(current time)` (unchanged); the floor never moves it (R4) |
| Planning instant | noon of the planning day, local | one per day; every engine reader uses it (`buildPlan`, `rebuildPlan`, `whyOf`, `passageOutlook`, `explainPlan`, `sessionNew`, `addExtra`, `planStatus`), as `forecast.ts` already does |
| Credited day | the day a recitation belongs to | `resolveRecitationDay` (unchanged: begun yesterday counts for yesterday; set back counts for the floor day) |
| Trusted clock | the latest of the current time and the last look (`hudhud.clock`) | lib/travel |

**Age of a recorded time, as the engine reads it.** One helper (`ageOf` in `strength.ts`) used by every scheduling reader. The list comes from the grep `reviewedAt\[|memorizedAt\[` (36 hits in 15 files): survey, decay, fresh share, `inFloor`, recency and youth, assigned review readiness, teacher checks, by-heart checks, returned asides, `trifleWaits`, `lib/why`, `lib/guidance`, `lib/order`. A guard test (as `ui-guard.test.ts` does for literals) bans raw `calendarDaysBetween(snapshot.…)` and `reviewedAt[id] <` comparisons outside the helper.

- recorded on or before the planning day: its calendar age (`calendarDaysBetween`, noon to noon); strength decay runs from the recorded **day's noon** to the planning noon (R24: half-lives are in days), so every session of one calendar day reads alike.
- recorded after the end of the planning day (the clock was ahead when it was written, then corrected). Each time reads in its safe direction (R6):
  - a future `reviewedAt` reads as **due today** (age = its deadline): never fresh, never satisfying an assigned, returned or by-heart obligation;
  - a future `memorizedAt` reads as **memorized on the planning day**: recent and in the floor, so new lines are never dropped from their reinforcement. This also bounds today's over-review: a `memorizedAt` a year ahead keeps material recent only until real time passes the stamp plus `RECENT_DAYS`.
- Stored times are never changed.

This replaces the earlier C5. New C5: *no scheduling decision treats a recorded review time after the end of the planning day as recent, or a recorded memorization time after it as anything but new.* The rule's cost is at most one early review after a clock correction.

**The clock set ahead, then corrected** (R4, R7; owner's scope item 2):

- *Planning:* plans always follow the real current day. No future planning day can persist.
- *Crediting:* the floor (lib/travel `floorDay`) still credits a recitation to the day the phone had reached, within `CLOCK_RESET_MS` (7 days), as the anti-abuse rule requires.
- *Streak and freezes:* when a set-back is detected, the real days between the corrected today and the floor are passed over, as travel days are (never missed, never recited, no freeze spent), so a reciter who recited every real day keeps the streak. Nothing is credited to those days, so the rule gives an abuser nothing.
- *Review and retention:* progress written while the clock was ahead reads as due (above), never hidden.
- *History:* the sessions keep their recorded dates (no fabricated timestamps).
- *Forecast:* follows the real day, as plans do.

**Unavoidable limit:** offline, the phone cannot tell a wrong clock corrected from a clock set back to fill a missed day inside the 1 hour–7 day window; Hudhud treats both the same safe way (credit to the floor day, the window passed over). History shows sessions recorded during the wrong-clock period on the dates the clock said. Above 7 days no floor applies.

**Validated against** (Phase 3 fixtures, store harness with the clock moved by hand): a session at 00:30 and one at 23:30 on the same day give the same next-day plan; a rebuild at 07:00, 12:00 and 23:00 gives the same plan (S1); midnight with Recite open (credited to the start day, then today's plan built); DST start and end days (noon is never inside the skipped or repeated hour); travel east and west across the date line; the clock set forward 3 days and a year, recitations, then corrected: each real day gets its own plan, the material is due, not hidden (E3), the streak holds (R7); the clock set back (credit to the floor day, unchanged).

### 7.6 Completion identity and idempotency

**Task id and credited day are not enough** (review R8, confirmed): `nextExtraId` reuses the lowest free id, so a removed `extra-1` and a new `extra-1` share an id with different coverage; and stop points resolved against the live task can lose a session. So the identity is a **fingerprint of the shown task**: `fp = hash(credited day, id, kind, merged ranges, part, resume)`, computed by one pure function, passed by Recite with the shown task, and stored on the done record (`Task.fp`, inside the saved plan; no new key). A data generation (an in-memory counter bumped on restore and Start over) travels with it; an in-memory counter is enough because Recite does not survive a restart.

The store resolves a submission against the credited day's plan:

| Situation | Behaviour |
|---|---|
| A submission is already being saved (second tap) | nothing written; result `busy` (C2: a reason, not `null`) |
| Same id done with the same `fp` (a repeated submission) | nothing written; result `already` ("Already saved") |
| Same id pending, same `fp` | credit as today, the stop point cut on the **shown** task (the common path) |
| Planned kind (`old`, `recent`, `rescue`, `new`), same id pending with a different `fp` (rebuilt while Recite was open) | the shown coverage is credited (implemented in Phase 2 rather than refused until Phase 4: nothing recited is lost; the rebuild around it uses today's passage holdout until Phase 4 makes it exact) (cut on the shown task), the done record replaces the live task of that id, the kind closes, the live task's other coverage is "closed kind, first tomorrow" (S3b) |
| An extra (`extra-*`) pending under the same id with a different `fp`, or no longer there | credited as a **new** extra under `nextExtraId`; a pending extra is never replaced |
| Planned id no longer in the plan (dropped by Today only or a pause) | credited as a new extra of that kind with the shown coverage (it closes the kind as Do more does; a later "Today only" off does not rebuild it: stated, accepted) |
| Same id done with a different `fp` (the task was done from elsewhere, then this older screen submits) | credited as a new extra of that kind; never overwrites the done record |
| Generation changed (restore or Start over while Recite was open) | nothing written; result `stale`, one line saying the data changed while reciting |
| Long-ayah part not matching the record (another part was recorded meanwhile) | nothing written; result `stale`; the next part is offered |
| Recite open across midnight | credited to the start day's saved plan (unchanged rule), then today's plan is built |
| Shown ayahs no longer eligible (an edit unmarked them meanwhile) | those ayahs get no retention credit (`ayahAfter` returns null for review of an unmemorized ayah); the rest is credited |

**Recited versus credited** (R9). Two coverages are kept apart: *recited* = the shown coverage cut at the stop point, which the log title and History name; *credited* = the rows written (`undo.p`), which retention and figures read. Credited ⊆ recited, always; History never claims a credit it did not make and never hides what was recited. No new copy is added to History.

**Why this is sufficient.** A duplicate needs the same id and the same fingerprint on the same credited day, so a legitimate recitation of a regenerated task (different coverage, different `fp`) is never rejected, and a stale screen whose task changed is credited only with what it showed, never by replacing unrelated pending work. Each case of the owner's list maps to a row above (repeated submission, regenerated id, changed coverage, partial, interrupted and resumed: same screen and `fp`; intentional repetition and extras: new extra ids; restarts: Recite gone, the done record's `fp` refuses a replay; midnight; restore and reset: generation; concurrent inventory change: eligibility). The state machine checks C1–C3 on every step.

**Never silent.** Every refusal returns a reason that Recite shows in one short line; nothing returns `null` without one (C2). No credit leaves the shown coverage (C1). No new action is added to the refusal (R27).

### 7.7 Long-ayah state machine (D-K)

State: `agenda.longAyah = { ayah, parts, done }`, the record's existing shape (no new field, R15). It is created when part 1 is **recited** (as today; a `done: 0` record would be dropped by `readLongAyah` on reload). Each part's rating is already in the log (the part's entry); the final step reads them from the undo records of that ayah's part entries (at most `parts` entries). Absent or null: no long ayah in progress; part 1 is offered from the task (`part {index: done+1, of: n}`).

| From | Event | To | Writes |
|---|---|---|---|
| none | part 1 offered (the ayah is longer than the day allows) | none until recited | task `part {index:1, of:n}` |
| none or `done = i-1` | part i rated Solid or Shaky, i < n | `{ayah, parts:n, done:i}` | log row (rating, Noor); no progress row; `undo.l` keeps the record before |
| none or `done = i-1` | part i rated Forgot, i < n | unchanged (part i repeats next time) | log row; no progress row |
| `done = n-1` | last part rated Solid or Shaky | null | the ayah's progress row: memorized, strength from the worst of the parts' ratings (each part's latest non-Forgot entry); it enters recent review (memorizedAt = that day) |
| `done = n-1` | last part rated Forgot | unchanged (the last part repeats) | log row |
| any | Do more or Memorize now while in progress | unchanged; the session offers the long ayah's next part, never the ayah after it (S12) | — |
| any | interruption (Recite closed, app ended) | unchanged | nothing |
| any | restart or restore | read from `long_ayah` (restored with the backup) | — |
| in progress | deleting part j's entry (j ≤ done) | `done = j − 1` plus the later parts that still have entries in an unbroken run after it; later entries kept (their Noor and History stay) | lib/rewind: the record set by the rule, not by re-chaining alone (R14) |
| graduated | deleting a part's entry (any part) | un-graduated: the progress row is reverted through the final entry's undo, and the record is set by the row above (D-K: graduation needs every part); deleting the final entry reverts as today | lib/rewind |
| any | an edit marking the ayah memorized | null (`settleAgenda`, unchanged) | — |
| any | an edit marking it not memorized | unchanged | — |

C4 holds for long ayahs under this rule: deleting an entry leaves exactly the state the remaining entries justify. The ayah is never memorized before every part has a non-Forgot entry; no other new task may write a progress row for it or overwrite the record (S12). Legacy records (an older version advanced on Forgot) are read as they are; their parts' ratings come from the log.

### 7.8 Workload rules

| Quantity | Counted in planned minutes | Notes |
|---|---|---|
| Pending planned tasks | yes | |
| Done planned tasks | yes, as used by their kind | |
| Skipped planned tasks | their kind's allocation is unspent, never moved | |
| Extras, Do more, logged, Recite now | no | voluntary; the reciter may exceed the plan, the scheduler may not |
| Reading (khatm) | no | its own figure, said apart ("without reading") |

**The hard limit** is on what the scheduler plans: `Σ planned task minutes (done and pending) ≤ budget + dayAllowance(budget) + L`, where `L` is the minutes by which **one** indivisible ayah (a single ayah longer than its kind's room, a `Task.part` or a one-ayah `longAyah` piece) exceeds that room, and at most one task a day may use it (R17). Tests assert this bound, not the presence of a flag. A reciter who does more than planned is not a violation and changes no planned figure; voluntary work over planned coverage reduces the pending task, never adds replacement work (§7.1). After every mid-day transition and restart the planned total is derived from the basis plan, so the morning allocation is recoverable.

### 7.9 Retention (D-E)

- **E21, settling:** a Solid review counts toward settling when it comes at least the tier's current interval after the last review, not a fixed 14 days, so the walk's spacing can promote; measured on the long-run review counts.
- **E8, weak stretches, and its inverse** (R13; owner's scope item 4): a weak stretch inside a passage (contiguous ayahs below `REPAIR_BELOW`, by their own recorded strengths) becomes its own coverage obligation: repair timing and rescue apply to the stretch (with the existing context rule for a piece's neighbours, at most one ayah each side), while the rest of the passage keeps the tier its own strengths give. So weakness is never averaged away, and one weak ayah never makes the whole passage or surah urgent day after day. Short surahs keep D-B: a rescued stretch inside a short surah is read with the surah only when the surah fits the rescue share; otherwise the stretch alone (a justified break: different tier). Property: a stretch of ≤ 25% of a passage rated Forgot causes at most (stretch + context) to be read early, and the rest's next review day does not move. Simulations: mixed-strength passages, repeated weak ratings, isolated weak ayahs, large grouped assignments, persistent rescue. No per-ayah performance is invented: strengths are only what ratings wrote.
- **Large Forgot:** no new prompt (R27). "Which parts?" stays a choice the reciter opens on the rating screen, as today.
- **Deferred** (behind the memory-model gate): lapse history, automatic relearning escalation.

## 8. Invariants

Each has a definition, scope, enforcement point, failure behaviour and test. "Fresh" and "rebuilt" are stated where they differ; feasibility-dependent ones say so.

**Quranic**

| Id | Invariant | Scope | Enforcement | On failure | Test |
|---|---|---|---|---|---|
| Q1 | Every task's coverage is valid, inside 1..6236, never reversed, memorized for review, not memorized for new | all builds | `coverage.ts` constructors; compose | throw in tests; in production the task is clipped to its valid coverage (dropped only when nothing valid remains) and `recordError` called; the clipped ayahs keep their obligations, derived again from history the next build | property: 1,500 inventories, all 114 surahs, simulation; no kind clipped away on two consecutive days |
| Q2 | A title names exactly its coverage | all tasks, the log | names from coverage | — | title parser vs bitset |
| Q3 | The player plays exactly the coverage, in recitation order | Recite, Today | player input type | — | unit; E2 regression; device check |

**Scheduling**

| Id | Invariant | Scope | Enforcement | Test |
|---|---|---|---|---|
| S1 | Same authoritative state on the same day → same plan, at any hour | fresh and rebuilt | planning instant | property, metamorphic |
| S2 | No ayah in two of today's tasks (pending or done), except the named repetitions (§7.3) | fresh and rebuilt | `heldToday`, compose | property, state machine |
| S3 | A rebuild keeps every pending obligation of the basis plan except (a) coverage held out today and (b) the remaining coverage of a kind closed today by a done planned task, unless an input it reads changed; and plans nothing beyond the basis plan's coverage except what a changed input created | rebuilt | basis plan | property: basis plan vs rebuild on random sequences, with restarts |
| S3b | The remaining coverage of a closed kind (e.g. an old review's tail after its stop point) is first in the next day's plan when still due | next day | cursor, due days | property |
| S4 | The walk never passes a memorized, eligible, unrecited, non-resting ayah of its run | all | `saveRecitation` resume, holdout | E6 regression; property (§7.2) |
| S5 | Fresh plans keep the hard limit as bounded in §7.8 (one indivisible ayah's excess at most, one task a day) | fresh | allocate | `walk.test`, asserting the bound, not the flag |
| S6 | Every eligible ayah reviewed within 90 days | feasible budgets (≥ `neededMinutes`) | whole engine | load harness |
| S7 | Max gap ≤ 60 + 7 days | feasible | whole engine | load harness |
| S8 | No unnecessary break (§7.4) | all, measured | construction | shape metrics |
| S9 | Stretches per old task in month 12 ≤ 1.25 × month 2 | feasible | construction | load G12 |
| S10 | Precedence identical in a fresh build and a rebuild | rebuilt | funding | E5 property |
| S11 | Rebuilt plans keep the hard limit, counting every kind used | rebuilt | funding | E29 regression; state machine |
| S12 | A long ayah's record is never overwritten and the ayah never memorized before its last part | all | recitation, `going` | E28 regression; state machine |
| S13 | Forgot material is rescued at every budget at which rescue exists | all | rescue | E27 regression |
| S14 | Every ayah is, per day and kind, in exactly one explainable state, the first that applies: (1) ineligible (not memorized for review, memorized for new, by heart, recent or young for old); (2) held out: recited today, then skipped, then aside, then pending extra; (3) closed kind remainder; (4) planned; (5) not due (inside its interval, or resting); (6) deferred (due, beyond today's room, or a group's later assignment). "Completed" is the reason inside "held out"; a teacher check is not completion | all | survey and compose trace | property |
| S15 | Assigned review suppressed by a backlog is offered on the first day the backlog clears | all | assigned | property |

**Completion**

| Id | Invariant | Enforcement | Test |
|---|---|---|---|
| C1 | Credit ⊆ the shown task's coverage, cut by its stop point, eligible now | `completeTask` | C1 fixture; state machine |
| C2 | No completion is dropped without a reason shown | completion result | state machine |
| C3 | One credit per shown task per credited day, across taps and restarts | done check | holds; kept |
| C4 | Recite, then delete, equals never recited | rewind | holds; kept |
| C5 | No scheduling decision treats a recorded time after the end of the planning day as recent | age helper | E3 regression |

**Persistence**

| Id | Invariant | Test |
|---|---|---|
| P1 | Damaged plan or walk keys recover from the log without inventing or dropping work | E22, E23 fixtures; corrupted-state suite |
| P2 | The backup round trip stays identical (with `longAyah.rated`) | holds; extended |
| P3 | A restart after any action builds the same plan as the uninterrupted app | state machine with restart after every step |

**Cross-feature**

| Id | Invariant | Test |
|---|---|---|
| X1 | Forecast day 0 = the plan; forecast day 1 = the next day's real plan when nothing is recited; the forecast never mutates its inputs | holds (day 0); day 1 added |
| X2 | A reading-only reciter has no hifz tasks anywhere | E24 |
| X3 | One weakness and urgency rule behind every "Needs attention" (D-F) | E25 |
| X4 | The named, displayed, played, recited, credited and logged coverage agree | store test + device check |

Feasibility-dependent invariants (S6, S7, S9) hold for budgets at or above `planStatus().neededMinutes`. Below it the app says overloaded (G15), and the measured regression bounds apply instead.

## 9. Verification strategy

**Layers and where they run:**

| Layer | What | Runs in |
|---|---|---|
| Unit | coverage operations, age helper, long-ayah transitions, funding arithmetic | `npm test` |
| Reference model | `coverage.ts` and plans vs a bitset over 1..6236 | `npm test` (small seeds), `test:long` (large) |
| Property (seeded, with shrinking by seed bisection) | S1–S4, S10–S15, C1, Q1 on generated inventories | `npm test` (≤ 2 s per file), `test:long` |
| State machine | the store harness: random action sequences, invariants after each step, restart after each step | `npm test` (short), `test:long` (~2,000 sequences) |
| Metamorphic | split an inventory into adjacent edits → same plan; unrelated setting → same plan; another hour → same plan | `npm test` |
| Simulation | 25 journeys, the profile × budget × pattern grid, metrics G1–G15 and the shape metrics | `test:long` |
| Mutation spot checks | break the joiner, precedence, the stop-point cut, the holdout, the hard limit, the age helper; each must fail a test | once per phase, recorded in CLOSURE.md |
| Device | §9 device list | after phases 1, 2, 4, 5, 6, 7 |

**Generated inputs.** Inventories over all 114 surahs: none; single ayahs; partial and whole short, medium and long surahs; several partial ranges inside one surah; gaps; page, surah and juz crossings; whole and nonconsecutive juz; nearly and fully the whole Quran; long-ayah surahs (2:282). Configurations: budgets 5, 10, 20, 30, 45, 60, 90; every focus and direction; review only (`goal: 'keep'`); reading only (`hifz: false`); reading with hifz; set-day patterns (daily, weekdays, 3 a week, changed mid-run); goals (several, conflicting, met, changed, expired); assigned review; by-heart items and their checks; Today only; lighter days; asides; long ayahs in progress. Actions: recite (each rating, parts, stop points), skip and undo, aside and bring back, Recite now, Do more (several), logged session, edit (add, remove, correct), teacher check, settings change (engine-read and not), goal change, restore mid-day, Start over, restart, midnight, clock forward, clock back, travel east and west, DST, sessions spanning midnight. Persisted state: corrupted plan, agenda, long-ayah and walk keys; legacy plans (`isStalePlan`); a backup from the previous version.

**Not only hand-picked examples:** every property and state-machine test draws its inventory, configuration and actions from seeded generators; hand-picked fixtures are regressions on top.

**Device verification** (agent-device or Maestro on the simulators, through `.claude/skills/hudhud-device-qa`), after the phases that change them:

1. Review card coverage: the card's name, Recite's ayahs and the History row name the same coverage.
2. Coherent sequencing over several days (bench clock, `/dev/today`).
3. Old, recent and rescue on one day: no ayah twice; order as the plan.
4. Recite ranges and audio: Play plays exactly the named ayahs, in order (E2).
5. Partial completion: stop midway; the rest stays; History names what was recited.
6. Regeneration: skip, unskip, aside, edit; the plan changes only as §7.1 says.
7. Long ayah: parts over days, a Forgot part repeats, graduation.
8. Credit and retention: the section's Quran-tab state after a recitation.
9. Remaining workload: Today's minutes left, Week ahead day 0 and day 1.
10. Restart: kill and relaunch after each of the above; the same plan.
11. Reading only: no hifz anywhere, Week ahead included.

What cannot be done on the simulator (real clock changes across days, background termination by iOS, audio route changes) is reported as not verified, with the store-level test that covers it instead.

**Baselines.** No assertion is weakened. `perf-identity` and the shape and load baselines are re-recorded only for a decided change, each re-record listing the changed lines and the decision or defect that justifies them.

## 10. Acceptance criteria

**Correctness (all phases):** every CLOSURE.md row has a final disposition; no P1 open; Q1–Q3, S1–S4, S10–S15, C1–C5, P1–P3, X1–X4 pass in their property and state-machine suites; the mutation spot checks each fail a test.

**Shape** (measured on the baseline fixtures; unnecessary breaks only, §7.4):

| Metric | Today (all breaks) | Target |
|---|---|---|
| `shortCut` (short surah read in part) | up to 128 days | 0 unnecessary |
| `surah2pcs` (one surah in two or more pieces in a day) | up to 66 | 0 unnecessary |
| `reversed` (later ayahs before earlier in a day) | up to 23 | 0 |
| `tails` (1–2 ayahs of a passage left when finishing fitted) | up to 81 | 0 |
| `1ayahPc` (a one-ayah piece) | up to 40 | 0 unnecessary |
| Recent holes inside a surah, all Solid | up to 43% of days | 0 unnecessary |
| `walkMode%` (whole-surah walking off) | up to 100 | 0 outside overloaded days |
| Fragment growth (G12) | 1.7–2× | ≤ 1.25× |
| Title = coverage (G13) | 25/60 mismatched | 100% |

**Regression bounds kept:** G1–G10, G14, G15 at their measured values (load.md §6), `maxAge` ≤ 67 days when not overloaded. A shape fix that raises lateness (G4) or the max gap (G3) beyond those values fails acceptance.

**Performance:** within `PERF_BUDGETS`; today `buildPlan` at 30 juz takes 1.25 ms, forecast 8 takes 10.8 ms, the projection 13 ms at 10 juz (xf.md §10). The day basis gets its own bench.

**Honesty:** the final report distinguishes fresh from rebuilt correctness, feasible from overloaded, simulated outcomes from retention effectiveness, and measured performance from a guarantee. No claim of absence of bugs.

## 11. Owner decisions (DECIDED 2026-12-03)

| Id | Decision | Where |
|---|---|---|
| D-A | Option (a): coordinate due phases (per surah; per hizb for long surahs) for contiguous manzil review, complete surahs where appropriate, meaningful subdivisions for long ones; individual history and urgent needs preserved | §7.4, Phase 5 |
| D-B | Meaningful splitting of longer surahs; complete short surahs when feasible; exceptions for incomplete memorization, completed coverage, urgency, reinforcement differences, hard limits; outstanding coverage preserved | §7.4, Phase 5 |
| D-C | Do more holds out today's recited coverage by default; intentional repetition stays possible; verified useful when the day's review is done | §7.3, Phase 4 |
| D-D | Exact coverage-level holdouts replace passage-level ones; CLAUDE.md and the contracts updated | §7.1, Phase 4 |
| D-E | Fix settling and average masking; defer lapse history and escalation; offer parts before one Forgot covers more than a juz, no mandatory extra step | §7.9, Phase 6 |
| D-F | One authoritative retention and urgency classification, keeping "Developing" apart from "Needs attention" | Phase 7 |
| D-G | Replan after a settings change when only extras or logged sessions are done, preserving every record; set-day changes keep their effective-date rule | Phase 4 (needs the basis plan) |
| D-H | Assigned review allocation unchanged; suppressed obligations stay accountable (S15) | §7.3, Phase 4 |
| D-I | Titles from coverage: a concise card title, full coverage in details and History | Phase 1 |
| D-J | Tanzil numbering and markers kept; the four differences documented in `MARKERS.md` | Phase 1 |
| D-K | Each part's progress and rating kept; Forgot repeats that part; graduation needs every part | §7.7; the record rules that stop overwriting in Phase 4, the ratings and deletion in Phase 6 |

**D-G and set days** (R16). One predicate, `recitedToday(log, day)`, is shared by both rules: true when any log row is credited to today (reading included, as "before anything is recited today" means now). A change of set days applies to today only when it is false (owner, 2026-12-02); otherwise from tomorrow. D-G concerns other engine-read settings: they replan today whenever no planned task is done (extras, logged sessions and readings do not block it). Every replan builds today with the set days **in effect today** (`daysOn(schedule, today)`), never the newly chosen days, so D-G never brings a set-day change into today against the rule.

## 12. Adversarial reviews

Two reviews of revision 2 (adv-plan.md, hunt.md) found 19 plan problems and six defects; all were resolved in revision 2 (table in git history, commit cf7d072). A third independent review of revision 3, against the owner's requirements, found 29 problems (report and probes kept with the audit's scratch work; summarised here). None was rejected.

| Finding | Sev | Resolution in revision 4 |
|---|---|---|
| R1 basis rolled back progress, not the agenda (309 of 400 seeds differed) | CRITICAL | basis = snapshot and agenda, undone from `undo.w/l/m/h` (§7.1); regression: basis plan = morning plan |
| R2 per-kind split undefined; task minutes the wrong unit | CRITICAL | basis plan = traced compose; rooms from its allocations; rescue keeps its own (§7.1) |
| R3 S3 failed on every stopped old review | CRITICAL | S3 restated with the closed-kind clause; S3b added (§8) |
| R4 the floor would hold a future planning day for up to 7 days | CRITICAL | planning day is always the real day; the floor credits only (§7.5) |
| R5 age helper missed readers | MAJOR | full list from the grep, guard test (§7.5) |
| R6 future `memorizedAt` as old dropped the floor | MAJOR | asymmetric: memorized on the planning day (§7.5) |
| R7 corrected forward clock broke streaks | MAJOR | window between today and the floor passed over, as travel days; limit documented (§7.5) |
| R8 id + day insufficient (extra ids reused; live stop points) | MAJOR | shown-task fingerprint `fp`; extras never replaced; stop cut on the shown task (§7.6) |
| R9 recited vs credited | MAJOR | both kept; credited ⊆ recited; X4 compares (§7.6) |
| R10 skip "own kind only" re-offered skipped ayahs | MAJOR | skip holds out from every kind, ayah-exact (§7.1, §7.3) |
| R11 voluntary work triggered backfill | MAJOR | rebuild ⊆ basis plan − held ∪ changed inputs (§7.1, S3) |
| R12 D-A early reviews, unit vs size | MAJOR | bounded target day, groups split into contiguous assignments (§7.4) |
| R13 inverse of E8 | MAJOR | weak stretch as its own obligation; rest keeps its tier (§7.9) |
| R14 long-ayah deletion | MAJOR | deletion sets the record and un-graduates by rule (§7.7) |
| R15 `rated` unneeded; `done:0` dropped on reload | MAJOR | no new field; ratings from the log; record created on recital (§7.7) |
| R16 set days vs D-G | MAJOR | one `recitedToday` predicate; replans use today's days (§11) |
| R17 long-ayah exception unbounded | MAJOR | bound: one ayah's excess, one task a day (§7.8, S5, S11) |
| R18 gates and order | MAJOR | per-phase gate; D-G and long-ayah record rules to Phase 4; Phase 2 refuses changed coverage until Phase 4 (§13) |
| R19 fragmentation metric self-certifying | MAJOR | independent reference classifier (§7.4) |
| R20 S14 overlaps | MINOR | precedence order (§8) |
| R21 S4 and fresh share; removing an extra | MINOR | eligible excludes the fresh share; removal rebuilds (§7.1, §7.2) |
| R22 catch-up conditional | MINOR | existence vs timeliness stated (§7.2) |
| R23 Q1 drop | MINOR | clip, drop only when empty (§8) |
| R24 decay in hours | MINOR | decay noon to noon (§7.5) |
| R25 second tap returns null | MINOR | `busy` reason (§7.6) |
| R26 checks in the matrix | MINOR | stated (§7.3) |
| R27 UX limits | MINOR | no new prompt, no new action on refusal (§7.6, §7.9) |
| R28 E18 text | MINOR | aligned in CLOSURE.md |
| R29 basis lookup details | MINOR | by credited day; approximate fallback; counterfactual stated (§7.1) |

**What held under attack:** no counterexample of an obligation lost permanently (obligations are derived; stored ones persist until met); the cursor carries no coverage claim; an in-memory generation suffices for restore and Start over.

## 13. Implementation roadmap

Each phase: reproduce, failing tests first where feasible, the smallest coherent correction, `npm test`, `npm run test:long`, `npm run bench`, an independent code review, the phase's device checks, CLOSURE.md updated, committed on its own. **Gate:** the phase's own CLOSURE rows are fixed (or explicitly unresolved with justification), no new regression or new critical defect, and the pinned tests of later phases stay pinned (never weakened). No unresolved critical correctness defect at final acceptance. Engine phases re-record `perf-identity` deliberately, listing changed lines.

| Phase | Objective | Closes | Main files | Gate |
|---|---|---|---|---|
| 0 | Baseline suite: fixtures promoted, generators, the store state machine, the metrics, U1–U5 settled, the nine scenarios of adv-plan §E5 | U1–U5 dispositions | `src/lib/*.test.ts`, `src/state/*.test.tsx`, `testing-sim.ts`, new `testing-gen.ts` | no behaviour change; every confirmed defect pinned by a test that fails or records it |
| 1 | Canonical coverage, names, playback, markers doc | E2, E17, E18, E26, D-I, D-J | `lib/coverage.ts`, `labels.ts`, `task-look.ts`, `stopped.ts`, `recite.tsx`, `ayah-player.ts`, `plan.ts` titles, `MARKERS.md` | Q1–Q3, X4 (store), title parser |
| 2 | Completion bound to the shown task (fingerprint; changed coverage refused with a reason until Phase 4); recovery; store fixes | E1, E22, E23, E31, E33, U1, U5 | `store.tsx`, `recite.tsx`, `plan.ts tasksFromLog`, `stopped.ts` | C1–C3, P1, state machine with restarts |
| 3 | One planning instant; the age helper and its guard; engine-read settings only; attendance; the corrected-clock window | E3, E19, E20 | `store.tsx`, `strength.ts`, `plan.ts`, `why.ts`, `extra.ts`, `attendance.ts`, `travel.ts`, `freeze.ts` | S1, C5, metamorphic, temporal fixtures |
| 4 | Basis plan, exact holdouts, funding, voluntary work, Do more, long-ayah record rules, D-G, changed-coverage credit | E4, E5, E6, E7, E16, E27, E28, E29, E30, D-C, D-D, D-G, D-H | `plan.ts`, `rewind.ts` (basis), `extra.ts`, `recitation.ts`, `store.tsx` | S2–S4, S3b, S10–S15, P3 |
| 5 | Surah-aware construction, due phase per surah | E9–E15, D-A, D-B | `plan.ts` | S8, S9, shape targets; G1–G10 kept |
| 6 | Retention: weak stretches, settling, long-ayah ratings and deletion | E8, E21, E32, U4, D-E, D-K | `strength.ts`, `plan.ts survey`, `recitation.ts`, `rewind.ts` | §7.9 measures; memory-model gate untouched |
| 7 | Cross-feature | E24, E25, D-F | `forecast.ts`, `lib/health`, screens reading weakness | X1–X3 |
| 8 | Permanent quality system | — | `docs/SCHEDULING_CONTRACTS.md`, `.claude/skills/hudhud-scheduling-audit`, review checklist, CLAUDE.md, fast and long suites | contracts written; the skill reruns this audit |

**Order:** Phase 1 first (every later phase measures coverage through it); Phase 2 next (wrong credit is the most serious fault); Phase 3 before 4 and 5 (rebuild comparisons need one instant); Phase 4 before 5 (construction depends on holdouts); Phases 6 and 7 independent.

**User experience across phases:** no new settings, warnings, tooltips, banners or paragraphs. Visible changes are limited to: Recite's refusal reasons (one short line each, §7.6), titles naming their whole coverage (D-I), and the three screens' weakness labels following one rule (D-F). Visual identity, illustrations, semantic colours and interaction patterns unchanged.

## 14. Risks and limits

- **Simulated ratings:** one fixed-pattern rating per task, not a memory model; retention effectiveness is not measured, only scheduling behaviour.
- **Device:** nothing has been checked on a device yet; the device list in §9 is planned.
- **Time zones:** fixtures use America/New_York plus the travel tests; Phase 3 adds others.
- **Day basis cost:** derived by replay; bounded by today's entries, benched in Phase 4. If a bench fails its budget the fallback is a tolerant `day_basis` settings key recomputed whenever an input changes (CLAUDE.md's rule for new plan state), decided then with evidence.
- **Plans shift once** for every reciter at Phases 3, 4 and 5 (by design); `perf-identity` diffs are reviewed line by line.
- **No guarantee of absence:** the suites raise confidence; they do not prove correctness.
