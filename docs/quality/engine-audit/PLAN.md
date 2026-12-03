# Scheduling engine: audit findings and implementation plan

Status: **revision 3, after the owner's conditional approval (2026-12-03).** The incremental correction is approved in principle; decisions D-A to D-K are made (§11). This revision resolves the gaps the owner named (§7), adds the defect closure matrix ([CLOSURE.md](CLOSURE.md)), the expanded verification (§9) and the workload rules (§7.8). It goes to a final adversarial review (§12) before any production change. Nothing here has been implemented.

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

**Persisted state.** One addition is needed: the long-ayah record gains its parts' ratings (`agenda.longAyah.rated`, inside the existing `long_ayah` settings key, read tolerantly, kept in the entry's undo `l` pair). No schema change, no new table. The day basis is derived, not stored (§7.1). The completion generation is in memory (§7.6). Backup compatibility: an older app reading a backup with `rated` ignores the field (the reader drops unknown fields); a newer app reading an older backup treats a missing `rated` as parts not yet rated.

## 7. Resolved designs

### 7.1 The day basis: rebuilds and restarts

**Problem.** A rebuild today calls `compose` on the snapshot after today's recitations. Recited material is then fresh, so the backlog, the late minutes and the split all change, and the done tasks' minutes are subtracted from a split that no longer matches the morning (E5, E29, E30). An allocation kept only in memory would differ after a restart.

**Design.** Every build of a day uses two snapshots:

- **The basis**: progress as it would be without today's recitations. It is derived, never stored: `lib/rewind` already computes "the history without these entries" exactly (the same replay deleting uses, property-tested). The basis removes today's recitation entries (planned tasks, extras, logged sessions) and keeps today's edits, checks and restores, because those are inputs that legitimately change the day. Cost is bounded by today's entries (a bench is added, budget: interaction).
- **The current snapshot**: progress now.

The split (each kind's minutes, the late minutes, the lap, rescue's choice of passage) comes from `scheduleOf` on **the basis** at the day's planning instant (§7.5). Each kind is then funded with its basis allocation less what that kind itself used today. Coverage comes from **the current snapshot** less today's holdouts. So:

- A restarted app, a restored backup (the log and its undo travel with it) and an uninterrupted app with the same authoritative state build the same day.
- An edit, a check or a settings change re-derives the basis with that input applied, which is the "unless an input changed" clause of S3.
- A fresh build (nothing recited today) has basis = current: the fresh plan is unchanged by this design.

**Holdouts at exact coverage (D-D).** One set, `heldToday`, built from today's frozen and closed records:

| Record | Holds out |
|---|---|
| A done task or extra (planned, Do more, logged, Recite now) | exactly the ayahs it credited (the stopped cut included) |
| A skipped task | exactly its coverage, for its own kind only; other kinds may still plan those ayahs if they owe them |
| An aside | its coverage (already a mask) |
| A pending extra | its coverage |

The rest of a passage stays eligible. The whole-surah walk (`allOf`) applies `heldToday`. The stopped tail of an old review continues as old review (the cursor is at it), never as a same-day rescue fragment. `withRecitedToday` keeps its rule for new lines (ayahs recited today stay out of new work even after an edit or a Forgot).

**Funding.** For each kind k: `room(k) = basisSplit(k) − used(k)`, where `used(k)` is the minutes of done planned tasks of kind k. A skipped kind's allocation is not spent and is not moved to another kind (skipping review never buys new lines; skipping old never shrinks rescue: E30). Extras and logged sessions are voluntary and never planned: they neither use nor free planned minutes (§7.8). Late minutes are granted from the basis's late set less what was recited, whether or not old is closed (E5's cause).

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

**Why nothing can disappear.** An ayah the walk steps over, for any reason, keeps its due day and deadline. If the walk does not reach it before its deadline, it becomes late, and late material is paid first, up to the whole budget, out of new work (the catch-up rule, G5). So the worst a cursor fault can do is delay an obligation to its deadline plus the catch-up, never erase it. E6 is such a delay; S4 removes it.

**Adversarial scenarios (Phase 0 property, run in the store harness):** several unreviewed gaps across several surahs; old review skipped on alternate days; inventory edits adding and removing ayahs between recitations; rescue and pulled pieces on most days; rebuilds after every action. Assertions: S4 (the cursor never passes a memorized, eligible, unrecited, non-resting ayah of the run), and every memorized ayah reviewed within its deadline plus the measured catch-up (feasible) or flagged overloaded (G15). If the existing cursor satisfies these after the S4 fix, it is kept (the expectation).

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
| Teacher check | moves strengths of ayahs not recited that day or later; no log row | a recitation's credit, streak or Noor |

**When repetition is intended** (the only cases S2 allows): the recent floor over a new task's last ayahs (the next day, not the same day); a retry after Forgot (new lines rated Forgot return as new the next day; a long-ayah part rated Forgot repeats that part, D-K); a Do more chosen explicitly as repetition (only if the reciter picks material already recited today; the default holds it out, D-C).

**Skipped versus completed.** A skip changes no history: the ayahs keep their due days, and today's build leaves that kind out (`skipped`) and holds out exactly the skipped coverage for that kind. Completed coverage changes history and is held out of every kind today.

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

**Justified fragmentation.** A break between two pieces of one surah in a day, or a cut inside a passage, is **justified** when the ayahs between them are any of: not memorized; ineligible (recent, young not due, by heart, aside); held out today (recited, skipped for that kind); of a different obligation (e.g. a rescue piece beside a resting neighbour); cut by the hard limit or a share cap at the end of that kind's room; or a long surah cut at a passage boundary. Otherwise it is **unnecessary**. The shape metrics in §10 count unnecessary breaks; justified ones are reported apart and are not targets.

**D-A, due phase per surah.** Resting passages of one surah share one due phase (the earliest due passage sets it; others are not reviewed before their own interval's lower bound, `FIRM_GAP_DAYS` for firm), so neighbours come due together and are read as one stretch. Each passage keeps its own strength, interval and history. Urgent needs (late, repair, rescue) keep their own timing. Long surahs use a hizb as the phase unit so a phase never asks more than a day's room.

**D-B, splitting.** A short surah (`SHORT_SURAHS`) fully eligible is whole or tomorrow, unless it alone exceeds the day's review room or part of it is past its deadline (then the late part is read, a justified break). Longer surahs may be split at passage boundaries, within `PULL_SHARE` and `REPAIR_FLOOR`.

**Validation over all 114 surahs:** a generated suite plans every surah alone, every surah inside a larger inventory, every surah partly memorized (front, back, middle, with gaps) and every pair of neighbouring short surahs, at budgets 5–90, and checks the strict rules and the unnecessary-break count.

### 7.5 Clock and date semantics

| Term | Meaning | Source |
|---|---|---|
| Recorded time | when an event was written: `reviewedAt`, `memorizedAt`, log `at` | the phone's clock at write; never rewritten |
| Current time | `Date.now()` | the phone |
| Planning day | the local calendar day the plan is for | `dayKey(current time)`, never earlier than lib/travel `floorDay` |
| Planning instant | noon of the planning day, local | one per day; every engine reader uses it (`buildPlan`, `rebuildPlan`, `whyOf`, `passageOutlook`, `explainPlan`, `sessionNew`, `addExtra`, `planStatus`), as `forecast.ts` already does |
| Credited day | the day a recitation belongs to | `resolveRecitationDay` (unchanged: begun yesterday counts for yesterday; set back counts for the floor day) |
| Trusted clock | the latest of the current time and the last look (`hudhud.clock`) | lib/travel |

**Age of a recorded time, as the engine reads it** (one helper, used by survey, strength decay, fresh share and recency):

- recorded on or before the planning day: its calendar age as now (`calendarDaysBetween`, noon to noon); strength decay is measured from the recorded time to the planning instant, floored at zero, so a session at 23:00 reads as age 0 on its own day;
- recorded after the end of the planning day (only possible when the clock was set back after writing it): **age unknown**. For review it reads as due today (age = its deadline), so it is never treated as fresh; for `memorizedAt`, as old material (not recent, not young). Stored times are never changed.

This replaces the earlier C5 ("never ahead of the trusted clock"), which contradicted keeping records as written. New C5: *no scheduling decision treats a recorded time after the end of the planning day as recent.* The cost of the rule is at most one early review after a clock correction, which is safe.

**Validated against** (Phase 3 fixtures, store harness with the clock moved by hand): a session at 00:30 and one at 23:30 on the same day give the same next-day plan; a rebuild at 07:00, 12:00 and 23:00 gives the same plan (S1); midnight with Recite open (credited to the start day, then today's plan built); DST start and end days (noon is never inside the skipped or repeated hour); travel east and west across the date line (lib/travel's existing tests extended with a plan comparison); the clock set forward a year, a recitation, then the clock corrected (the material is due, not hidden: E3); the clock set back (credit to the floor day, unchanged).

### 7.6 Completion identity and idempotency

**Identity.** A completion is bound to the **shown task**: Recite passes the task it showed (id, kind, coverage, `part`, `resume`, the plan day) plus a data generation (an in-memory counter the store bumps on restore and Start over). The store resolves it against the credited day's plan:

| Situation | Behaviour |
|---|---|
| Same id pending, same coverage | credit as today (the common path) |
| Same id pending, different coverage (the plan was rebuilt while Recite was open) | credit the shown coverage (cut at the stop point), each ayah through `ayahAfter` by its state now; the done record replaces the live task of that id; the rest of the day is rebuilt around it (holdout) |
| Same id already done (a second submission, a double tap, a replay after restart) | nothing written; result `already`, said on screen ("Already saved") |
| Id no longer in the plan (a kind dropped by Today only, a pause) | credit as an extra of that kind with the shown coverage; never dropped |
| Generation changed (restore or Start over while Recite was open) | nothing written; result `stale`, said on screen with Log a session offered, since the data it was recited against is gone |
| Long-ayah part not matching `agenda.longAyah` (another part was recorded meanwhile) | nothing written; result `stale`; the next part is offered |
| Recite open across midnight | credited to the start day's saved plan (unchanged rule), then today's plan is built |
| Shown ayahs no longer eligible (an edit unmarked them) | those ayahs get no review credit (`ayahAfter` returns null for review of an unmemorized ayah); the rest is credited |

**Duplicate versus repetition.** A duplicate is the same shown task id on the same credited day when that id is already done: refused. A legitimate repeat is a different task (an extra, `extra-N`), always allowed. A retry after Forgot is a new task on a later day. Restored data starts a new generation; a reset leaves no plan to match.

**Never silent.** Every refusal returns a reason that Recite shows; nothing returns `null` without one (C2). No credit leaves the shown coverage (C1).

### 7.7 Long-ayah state machine (D-K)

State: `agenda.longAyah = { ayah, parts, done, rated? }` (`rated[i]` is part i+1's rating). Absent or null: no long ayah in progress.

| From | Event | To | Writes |
|---|---|---|---|
| none | a new task reaches an ayah longer than the day allows | `{ayah, parts:n, done:0}` when part 1 is offered | task `part {index:1, of:n}` |
| `done = i-1` | part i rated Solid or Shaky, i < n | `done = i`, `rated[i-1]` = rating | log row, Noor; no progress row |
| `done = i-1` | part i rated Forgot | unchanged (part i repeats next time) | log row; no progress row |
| `done = n-1` | last part rated Solid or Shaky, and no earlier part rated Forgot unrepeated | null | the ayah's progress row: memorized with strength from the worst part rating; it enters recent review |
| `done = n-1` | last part rated Forgot | unchanged (the last part repeats) | log row |
| any | Do more or Memorize now while in progress | unchanged; the session offers the long ayah's next part, never the ayah after it (S12) | — |
| any | interruption (Recite closed, app ended) | unchanged | nothing |
| any | restart or restore | read from `long_ayah` (restored with the backup) | — |
| any | deleting a part's entry | the record before that entry (`undo.l`), later parts replayed (lib/rewind) | — |
| any | an edit marking the ayah memorized | null (`settleAgenda`, unchanged) | — |
| any | an edit marking it not memorized | unchanged | — |

The ayah is never memorized before its last part; no other new task may write a progress row for it or overwrite the record (S12). Graduation into recent review happens through the ordinary progress row (memorizedAt = that day).

### 7.8 Workload rules

| Quantity | Counted in planned minutes | Notes |
|---|---|---|
| Pending planned tasks | yes | |
| Done planned tasks | yes, as used by their kind | |
| Skipped planned tasks | their kind's allocation is unspent, never moved | |
| Extras, Do more, logged, Recite now | no | voluntary; the reciter may exceed the plan, the scheduler may not |
| Reading (khatm) | no | its own figure, said apart ("without reading") |

**The hard limit** is on what the scheduler plans: `Σ planned task minutes (done and pending) ≤ budget + dayAllowance(budget)`, except one indivisible long ayah (S5 fresh, S11 rebuilt). A reciter who does more than planned is not a violation and changes no planned figure. After every mid-day transition and restart, the planned total is recomputed from the day basis (§7.1), so the morning allocation is recoverable by derivation.

### 7.9 Retention (D-E)

- **E21, settling:** a Solid review counts toward settling when it comes at least the tier's current interval after the last review, not a fixed 14 days, so the walk's spacing can promote; measured on the long-run review counts.
- **E8, weak stretches:** the survey's tier and rescue eligibility read the weakest memorized stretch of a passage (by `RESCUE_BELOW` / `REPAIR_BELOW`), not the mean, so a third of a passage rated Forgot is scheduled at least as soon as it would be alone. No per-ayah performance is invented: strengths are only what ratings wrote.
- **Large Forgot:** when one rating would set more than one juz to Forgot, Recite's existing "Which parts?" is offered first (no new screen, no new setting); declining applies the rating as given.
- **Deferred** (behind the memory-model gate): lapse history, automatic relearning escalation.

## 8. Invariants

Each has a definition, scope, enforcement point, failure behaviour and test. "Fresh" and "rebuilt" are stated where they differ; feasibility-dependent ones say so.

**Quranic**

| Id | Invariant | Scope | Enforcement | On failure | Test |
|---|---|---|---|---|---|
| Q1 | Every task's coverage is valid, inside 1..6236, never reversed, memorized for review, not memorized for new | all builds | `coverage.ts` constructors; compose | throw in tests; in production the task is dropped and `recordError` called | property: 1,500 inventories, all 114 surahs, simulation |
| Q2 | A title names exactly its coverage | all tasks, the log | names from coverage | — | title parser vs bitset |
| Q3 | The player plays exactly the coverage, in recitation order | Recite, Today | player input type | — | unit; E2 regression; device check |

**Scheduling**

| Id | Invariant | Scope | Enforcement | Test |
|---|---|---|---|---|
| S1 | Same authoritative state on the same day → same plan, at any hour | fresh and rebuilt | planning instant | property, metamorphic |
| S2 | No ayah in two of today's tasks (pending or done), except the named repetitions (§7.3) | fresh and rebuilt | `heldToday`, compose | property, state machine |
| S3 | A rebuild keeps every pending obligation of the basis plan except coverage recited since, unless an input it reads changed | rebuilt | day basis | property: basis plan vs rebuild on random sequences, with restarts |
| S4 | The walk never passes a memorized, eligible, unrecited, non-resting ayah of its run | all | `saveRecitation` resume, holdout | E6 regression; property (§7.2) |
| S5 | Fresh plans keep the hard limit | fresh | allocate | `walk.test` (holds) |
| S6 | Every eligible ayah reviewed within 90 days | feasible budgets (≥ `neededMinutes`) | whole engine | load harness |
| S7 | Max gap ≤ 60 + 7 days | feasible | whole engine | load harness |
| S8 | No unnecessary break (§7.4) | all, measured | construction | shape metrics |
| S9 | Stretches per old task in month 12 ≤ 1.25 × month 2 | feasible | construction | load G12 |
| S10 | Precedence identical in a fresh build and a rebuild | rebuilt | funding | E5 property |
| S11 | Rebuilt plans keep the hard limit, counting every kind used | rebuilt | funding | E29 regression; state machine |
| S12 | A long ayah's record is never overwritten and the ayah never memorized before its last part | all | recitation, `going` | E28 regression; state machine |
| S13 | Forgot material is rescued at every budget at which rescue exists | all | rescue | E27 regression |
| S14 | Every memorized ayah is, per day and kind, in exactly one explainable state: planned, done, held out, deferred, not due, ineligible | all | survey and compose trace | property |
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
| D-G | Replan after a settings change when only extras or logged sessions are done, preserving every record; set-day changes keep their effective-date rule | Phase 3 |
| D-H | Assigned review allocation unchanged; suppressed obligations stay accountable (S15) | §7.3, Phase 4 |
| D-I | Titles from coverage: a concise card title, full coverage in details and History | Phase 1 |
| D-J | Tanzil numbering and markers kept; the four differences documented in `MARKERS.md` | Phase 1 |
| D-K | Each part's progress and rating kept; Forgot repeats that part; graduation needs every part | §7.7, Phase 6 |

**D-G and set days.** A change of set days made before anything is recited today applies to today (owner, 2026-12-02); otherwise from tomorrow. "Recited" for this rule keeps its meaning (any recitation, extras included), so D-G does not change it: D-G concerns engine-read settings other than days.

## 12. Adversarial reviews

Two reviews of revision 2 (adv-plan.md, hunt.md) found 19 plan problems and six defects; all were resolved in revision 2 (table kept in git history, commit cf7d072). Revision 3 goes to a third, independent review against the owner's requirements; its findings and their resolutions are recorded here before Phase 1 begins.

## 13. Implementation roadmap

Each phase: reproduce, failing tests first where feasible, the smallest coherent correction, `npm test`, `npm run test:long`, `npm run bench`, an independent code review, the phase's device checks, CLOSURE.md updated, committed on its own. No phase advances with a P1 failure open. Engine phases re-record `perf-identity` deliberately, listing changed lines.

| Phase | Objective | Closes | Main files | Gate |
|---|---|---|---|---|
| 0 | Baseline suite: fixtures promoted, generators, the store state machine, the metrics, U1–U5 settled, the nine scenarios of adv-plan §E5 | U1–U5 dispositions | `src/lib/*.test.ts`, `src/state/*.test.tsx`, `testing-sim.ts`, new `testing-gen.ts` | no behaviour change; every confirmed defect pinned by a test that fails or records it |
| 1 | Canonical coverage, names, playback, markers doc | E2, E17, E18, E26, D-I, D-J | `lib/coverage.ts`, `labels.ts`, `task-look.ts`, `stopped.ts`, `recite.tsx`, `ayah-player.ts`, `plan.ts` titles, `MARKERS.md` | Q1–Q3, X4 (store), title parser |
| 2 | Completion bound to the shown task; recovery; store fixes | E1, E22, E23, E31, E33, U1, U5 | `store.tsx`, `recite.tsx`, `plan.ts tasksFromLog` | C1–C3, P1, state machine with restarts |
| 3 | One planning instant; the age helper; engine-read settings only; attendance; D-G | E3, E19, E20 | `store.tsx`, `strength.ts`, `plan.ts`, `why.ts`, `extra.ts`, `attendance.ts` | S1, C5, metamorphic, temporal fixtures |
| 4 | Day basis, exact holdouts, funding, Do more, long-ayah slot | E4, E5, E6, E7, E16, E27, E28, E29, E30, D-C, D-D, D-H | `plan.ts`, `rewind.ts` (basis), `extra.ts`, `recitation.ts`, `store.tsx` | S2–S4, S10–S15, P3 |
| 5 | Surah-aware construction, due phase per surah | E9–E15, D-A, D-B | `plan.ts` | S8, S9, shape targets; G1–G10 kept |
| 6 | Retention | E8, E21, E32, U4, D-E, D-K | `strength.ts`, `plan.ts survey`, `recitation.ts`, `rewind.ts`, `recite.tsx` (parts offer) | §7.9 measures; memory-model gate untouched |
| 7 | Cross-feature | E24, E25, D-F | `forecast.ts`, `lib/health`, screens reading weakness | X1–X3 |
| 8 | Permanent quality system | — | `docs/SCHEDULING_CONTRACTS.md`, `.claude/skills/hudhud-scheduling-audit`, review checklist, CLAUDE.md, fast and long suites | contracts written; the skill reruns this audit |

**Order:** Phase 1 first (every later phase measures coverage through it); Phase 2 next (wrong credit is the most serious fault); Phase 3 before 4 and 5 (rebuild comparisons need one instant); Phase 4 before 5 (construction depends on holdouts); Phases 6 and 7 independent.

**User experience across phases:** no new settings, warnings, tooltips, banners or paragraphs. Visible changes are limited to: Recite's refusal reasons (one short line each, §7.6), titles naming their whole coverage (D-I), "Which parts?" offered before a juz-sized Forgot (existing control), and the three screens' weakness labels following one rule (D-F). Visual identity, illustrations, semantic colours and interaction patterns unchanged.

## 14. Risks and limits

- **Simulated ratings:** one fixed-pattern rating per task, not a memory model; retention effectiveness is not measured, only scheduling behaviour.
- **Device:** nothing has been checked on a device yet; the device list in §9 is planned.
- **Time zones:** fixtures use America/New_York plus the travel tests; Phase 3 adds others.
- **Day basis cost:** derived by replay; bounded by today's entries, benched in Phase 4. If a bench fails its budget the fallback is a tolerant `day_basis` settings key recomputed whenever an input changes (CLAUDE.md's rule for new plan state), decided then with evidence.
- **Plans shift once** for every reciter at Phases 3, 4 and 5 (by design); `perf-identity` diffs are reviewed line by line.
- **No guarantee of absence:** the suites raise confidence; they do not prove correctness.
