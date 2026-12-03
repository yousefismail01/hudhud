# Scheduling engine: audit findings and implementation plan

Status: **for the owner's review. Nothing here has been implemented.** Investigation ran on 2026-12-03 at commit 666390b, by six independent investigators, followed by two adversarial reviews (§12) that corrected this plan and added E27–E33. Each finding below links to a detailed report in this folder, with file:line references and an executable fixture. The fixtures are in `fixtures/<area>/*.test.ts(x).txt`: drop the `.txt` and put them in `src/lib/` or `src/state/` to rerun them. Labels used: **CONFIRMED** (reproduced by a fixture), **SUSPECTED**, **RECOMMENDATION**, **DECISION** (for the owner).

| Report | Area |
|---|---|
| [ranges.md](ranges.md) | Quran data, range operations, task naming and playback, reference coverage model |
| [oblig.md](oblig.md) | Lifecycle map, obligation sources, precedence as coded, overlap and lost work on rebuilds |
| [shape.md](shape.md) | Assignment shape, fragmentation, continuity; 83 runs of 150–365 days |
| [load.md](load.md) | Workload, coverage, fairness; 25 journeys × 365 days; metrics harness; guarantees G1–G15 |
| [ret.md](ret.md) | Retention model, completion semantics, determinism, time |
| [xf.md](xf.md) | Persisted state, races, recovery, cross-feature consistency, migration constraints, performance |
| [adv-plan.md](adv-plan.md) | Adversarial review of this plan: 19 findings, resolved in §12 |
| [hunt.md](hunt.md) | Adversarial hunt in the store: ~2,320 seeded action sequences (~85,000 actions), 6 new defects (E28–E33) |
| [baseline-shape.md](baseline-shape.md), [baseline-load.md](baseline-load.md), [schedules/](schedules/) | Baseline metric tables, and full-year daily plans for six profiles |

## 1. Executive assessment

**The foundations hold.** Across 1,500 random inventories, about 900 rebuilds, 80 × 45 simulated days and 25 year-long journeys, the investigators found:

- **Data and ranges:**
  - The Quran data is sound: all 114/30/60/240/556/604 divisions cover 1..6236 with no gaps or overlaps.
  - Every range operation matches an independent bitset model.
  - No plan held an invalid or reversed range, an unmemorized ayah in review, or an ayah in two tasks of a fresh day.
- **Limits and coverage:**
  - No day went over the budget's hard limit.
  - Every memorized ayah was reviewed within 90 days, even for the whole Quran at the 10-minute minimum.
  - No passage starved.
  - Lateness stayed within 2–3 days whenever the minutes are enough.
  - New work stops when review can't be kept.
- **Completion and determinism:**
  - Completion is idempotent, and deleting an entry restores the history exactly.
  - The same inputs at the same instant give the same plan.
  - The races tested hold, the forecast matches the store, and midnight and DST behave.

**The faults are in four places:**

1. How review pieces are cut and grouped. These are the owner's fragmented assignments and skipped portions.
2. What happens when today's plan is rebuilt partway through the day.
3. Which task a completion is credited to.
4. How tasks are named and played.

Two adversarial reviews then added seven defects (E27–E33: rescue blocked at small budgets, a long ayah overwritten, a rebuilt day over the budget's hard limit, rescue shrunk after a skip, an undo that loses old review, a long ayah's ratings ignored, stale extras) and corrected the plan (§12). None calls for a new scheduling architecture, a persistent queue or a coverage ledger: the evidence shows coverage is kept. The recommendation is an **incremental correction of the existing engine** (§6), in eight phases, each gated by tests that fail today.

## 2. How the engine works today (summary; the full map is oblig.md §1, the persisted state xf.md §1)

The flow, from data to the next day:

1. **Canonical data:** `data/quran.ts` (ids 1–6236, 556 passages).
2. **Progress:** the snapshot (`lib/snapshot.ts`: state, strength, reviewedAt per ayah).
3. **Survey:** `plan.ts survey`, one record per passage, with `scheduleOf` the one place tiers, intervals and due days are set.
4. **Allocate:** review first (recent, then old at its cycle share; new work gets the rest; the floor, deadlines, overloaded).
5. **Walk:** old review from `agenda.walk` in mushaf order, plus pulled pieces (overdue, repair, returned, checks, assigned) and rescue.
6. **Compose:** the day's tasks.
7. **Store:** saves the plan.
8. **Recite:** `completeTask(id, rating, …)`, then `applyRecitation` through `ayahAfter` per ayah.
9. **Commit:** the log row with its undo.
10. **Next plan:** the next build.

**Authoritative state:**

- **Authoritative:** progress, the log and its undo, edits, `agenda.walk`, skips, asides, long ayah, goals, pace, the schedule history.
- **Mixed:** the saved plan (done tasks are frozen records; pending tasks are a cache).
- **In memory only:** attendance.

**Rebuilds partway through the day:** the store does not rebuild after an ordinary recitation. It does rebuild after unskip, Today only, set aside, bring back, by heart, pause, Recite now, a logged session, an edit, and a settings change while nothing is recited (oblig.md §7).

## 3. Confirmed defects (deduplicated; one row per root cause)

Severity: **P1** wrong credit, lost or wrongly dropped work, or a broken journey; **P2** a poor recitation experience or a consistency fault; **P3** latent or cosmetic.

| Id | Sev | Defect | Root cause (file:line at 666390b) | Evidence |
|---|---|---|---|---|
| E1 | P1 | Recite can credit a different review from the one recited, or save nothing silently. 143 ayahs never shown were credited, and 96 recited ones were not. | Recite sends only the task id; the store looks it up in the plan as it is now (`store.tsx:1221`, `recite.tsx:118`). A rebuild while Recite is open (an auto-applied teacher check, an assignment sync, foreground settlement) swaps the task. | ret.md D1, fixture C1 |
| E2 | P1 | "Play these ayahs" plays from the first stretch's start to the last stretch's end: a 17-ayah new task played 6,168 ayahs three times. | One span built from the ends (`recite.tsx:360,366,630` → `ayah-player.ts:499`). | ranges.md F2 |
| E3 | P1 | A clock set forward stamps reviews in the future; after it is corrected, that material stays out of the plan for about a year. | `Date.now()` stamps with no bound; `reviewedAt` in the future reads as fresh. | ret.md D5 |
| E4 | P1 | A rebuild drops whole passages when only part was recited or skipped: recent review of the rest of a passage after its new lines; old review 66 days unreviewed, past its deadline; a recent task never recited, after new lines were skipped. | `exclude = passagesTouched(...)` holds out the whole passage (`plan.ts:2427`), where a fresh build clips ayahs (`plan.ts:3083`). | oblig.md F2, F2b, F2c |
| E5 | P1 | A rebuild inverts precedence: after old review, rescue disappears and its minutes go to new lines (16/298 seeds; 51 of 125 rebuilds in the review's fixture, 50 of them on days with late material); after rescue, recent loses an ayah and a 2-ayah old task appears. | Corrected by the adversarial review: once old review is done the late minutes are zeroed (`plan.ts:2588`) while still counted as spent (`2431`, `2540`). A secondary double subtraction sits in the backlog sum (`2535`). Recent's room is the budget less all review done (`2487`). | oblig.md F3, F4; adv-plan.md A1 |
| E6 | P1 | The walk can step over a passage that was never reviewed: choosing Recite now on 3 ayahs takes the whole 14-ayah passage out of old review, and if that stretch is removed, the old review's recitation moves `agenda.walk` past it. | Passage-level exclusion (`plan.ts:2427`), the walk stepping over it (`1886–1890`), and the store filtering without rebuilding (`store.tsx:2025`). | oblig.md F5 |
| E7 | P2 | Do more re-asks ayahs recited earlier today (11 of 631 extras). | Its review is a fresh `buildPlan` blind to today's done tasks (`extra.ts:95`); `allOf` reads the whole surah (`plan.ts:2455`). | oblig.md F1 |
| E8 | P1 | Weak ayahs inside a passage are hidden by the passage average: a third of a passage rated Forgot beside settled ayahs got a 20-day interval and no rescue. | Tier and rescue read the passage mean (`surveyOf`/`tierOf`). Reached whenever a passage's ayahs are recited apart. | ret.md D3 |
| E9 | P2 | Short surahs cut by pulled pieces and rescue, down to 1–2 ayahs, with minutes to spare. Al-Inshiqaq was read over five days running. Up to 87 days a year, 21 surahs. | Pulled pieces take any prefix that fits (`plan.ts:2743, 2786–2787`); prefixes for review (`1912–1918`, rescue `2600`) have no short-surah rule. The whole-surah tests cover only the walk's run and new work. | shape.md D1, load.md D1 |
| E10 | P2 | One surah in several pieces in a day, later ayahs first (up to 8 pieces a day). | Pieces sorted by lateness (`plan.ts:2742`); `joinSegments` joins only exact neighbours (`2158–2180`). | shape.md D2 |
| E11 | P2 | Tails: a passage read except its last 1–2 ayahs, which then wait (Al-Qalam 52 for 33 days; its resume point ignored). | SPLIT_FROM keeps a prefix once half fits (`plan.ts:1912–1919`). | shape.md D3 |
| E12 | P2 | One late passage anywhere turns off whole-surah walking for the day (58–100% of days on the whole Quran). | `keepWhole` (`plan.ts:2570`). | shape.md D4 |
| E13 | P2 | Strengthening-only reciters get scattered, tiny old-review days ("An-Nazi'at to An-Nasr, in parts"; Al-Baqarah 164–167 as a whole 1-minute day on a 20-minute budget). | Per-passage nudged due days (INTERVAL_SPREAD, `plan.ts:703/1003`), a short lap (`2348–2359`), and the day bound to the cycle share (`2538–2540, 2575`). | shape.md D5 → DECISION D-A |
| E14 | P2 | The recent task has holes inside a surah even with every rating Solid (up to 43% of days). | Each young passage has its own due phase (`plan.ts:2486`). | shape.md D6 |
| E15 | P2 | Fragmentation grows over time: stretches per old task roughly double from month 1 to month 12. | Consequence of E9–E12 with FRESH_SHARE (recently recited ayahs skipped inside passages). Suspected feedback loop. | load.md D2 |
| E16 | P3 | FRESH_SHARE rounds against its own doc: ayahs recited yesterday are asked again in repair passages on a 3-day interval. | `floor(3 × 0.5) = 1` (`plan.ts:2443`). | oblig.md F6 |
| E17 | P2 | An old task's title names only the walk's run; the pulled pieces are recited and credited but never named, in the log, History, search and Open in mushaf (25/60 tasks in one journey; 1,077 of about 3,900 planned days). | `plan.ts:2923` (copied in `stopped.ts:183`); the title is written to `review_log` (`recitation.ts:167`); Today's card names from the title when the run wraps (`today.tsx:1131–1133, 1550–1552`). | ranges.md F3/F4, shape.md D8, load.md D3 |
| E18 | P3 | A new task names new lines as relearning: `mainTitle` cuts at the last ", then ". | `task-look.ts:50–54`. | ranges.md F1 |
| E19 | P2 | The same day's plan differs by the hour it is rebuilt (3 of 4 scenarios, 33–38 of 120 days differed between noon and 23:00); settings the engine never reads (reminders, streak goal) still trigger a rebuild. | The engine reads the exact instant; `updateSettings` replans on any change while nothing is recited (`store.tsx:1712`). | ret.md D2 |
| E20 | P3 | A set day with nothing planned counts as missed in attendance, pushing the share to its 0.2 floor; one fixture planned nothing at 5–8 minutes with material due. | `store.tsx:793–795` (mirrored in `testing-sim`). | shape.md D7 |
| E21 | P2 | Firm material rarely settles on schedule: median 49 days firm, 239 Solid reviews a year that could not promote. | Settling needs a Solid 14 days after the last review, but firm intervals at cycle 7 are 12–16 days and the walk takes them early. | ret.md D4 |
| E22 | P2 | Recovery from a damaged saved plan (`tasksFromLog`) rebuilds done tasks with no ranges, drops today's real new task, and offers material memorized minutes earlier as a pending recent task. | `plan.ts:3424`, used at `store.tsx:814`. | xf.md |
| E23 | P2 | An unreadable `review_walk` restarts old review elsewhere, though the position is kept in the log's undo (`undo.w`). | Nothing reads it back. | xf.md P1c |
| E24 | P2 | The forecast ignores `hifz === false`: a reading-only reciter gets old review in Week ahead. | `forecast.ts:186` (the store filters at `store.tsx:817`; `week.tsx:116,130` draw it). Whether that reciter can reach the page is unverified. | xf.md F3 |
| E25 | P2 | "Needs attention" follows two rules: below 0.75 on Week ahead, You and the Quran tab, but "Developing" on Weekly insights (repair below 0.65, or late), and the plan schedules nothing for a section at 0.69. | `weakSpots`/`weakSectionsByJuz` vs `retentionNow`. | xf.md K1 → DECISION D-F |
| E27 | P1 | FRESH_SHARE stops rescue of Forgot material at small budgets: a passage at 0.29 got no rescue at 5–6 minutes while standard material was pulled ahead of it (rescued at 7). | The fresh share holds the just-rated ayahs out of rescue; small budgets leave rescue only that passage. | adv-plan.md D1 |
| E28 | P1 | Do more or Memorize now during a long ayah offers the next ayah; reciting it overwrites the long-ayah record: 2:283 is memorized before 2:282, which restarts at day 1 of 7. | A session's learn mask holds out today's ayahs, so `going` is null (`plan.ts:2996–2999`); `recitation.ts:190` overwrites the single slot. | hunt.md H1 |
| E29 | P1 | Rebuilds never subtract new work already done when sizing review, so a rebuilt day breaks the budget's hard limit (26.6 against 23; a seed with 62.2 against 33). A minutes change made after a recitation is picked up by the next unrelated rebuild. | `plan.ts:2536, 2539`. | hunt.md H2 |
| E30 | P2 | Skipping old review, then any rebuild, shrinks the pending rescue from 3 ayahs to 1: two weak ayahs leave the day. | The skipped old's minutes count as spent (`plan.ts:2431, 2540`), then the one-ayah minimum applies (`2600`). Same family as E5. | hunt.md H3 |
| E31 | P2 | Undo skip of old, when it was skipped by hand before "Only new today", reports success, and old then vanishes for good (neither pending nor skipped, across restarts) while new work grows from 3 to 29 minutes. | `store.tsx:2044` checks `only.kinds`, not the kinds Today only drops (`ONLY_DROPS`). | hunt.md H4 |
| E32 | P2 | A long ayah: every part's rating but the last is ignored, and Forgot on the last part restarts the whole ayah at day 1 (12 more days for 2:282). No doc or test states the rule. | `recitation.ts:160–163, 190`. | hunt.md H5 → DECISION D-K |
| E33 | P3 | Extras are never re-checked when progress changes: a review extra over ayahs later marked not started stays pending beside a new task on the same ayahs; reciting it logs 80 Noor and a History row but credits nothing. | Extras kept as built (`rebuildPlan` keeps extras). | hunt.md H6 |
| E26 | P3 | Latent: `spanTitle` given unsorted or overlapping ranges drops ayahs or reverses; `ayahsCount` counts overlaps twice; `mergeRanges` passes invalid ranges through. No caller reaches these today. | ranges.md §3. | ranges.md |

**Duplicated logic** (ranges.md §10):
- two range joiners that differ on invalid input;
- eight hand-written "mask or ids to ranges" copies;
- four line counters, two distinct size measures and three page-touch builders;
- three ", then " title splitters;
- no single rule for task ranges: old, recent and rescue are sorted and joined, but new work is in learning order and split at surah boundaries.

## 4. Suspected, not yet confirmed

- **Foreground rebuild during Recite:** the agenda settled on return to the foreground can rebuild the plan while Recite is open, the same exposure as E1 and E19 (ret.md §11).
- **Backups:** a plan saved for a future day could push today's plan out of the backup's newest two (xf.md §9).
- **Budget change at 5 minutes:** the run skipped 67:15 once, unexplained (shape.md §3).
- **Lateness accounting:** reading part of a passage changes its tier, so the old tail suddenly reads as late (shape.md S1). Max-age figures are the trustworthy measure.

## 5. What the engine should balance, and where each rule comes from

- **Traditional hifz practice:**
  - *Sabaq*: new lines.
  - *Sabqi*: recent material, reviewed often until it settles.
  - *Manzil*: cumulative revision of everything, a fixed portion a day in mushaf order, coming round on a cycle.
  - Hudhud already has all three: new, recent/young and old. The walk is a manzil, and rescue is targeted repair.
- **Evidence-supported principles:** spacing beats massing, retrieval strengthens memory, and lapses need sooner return. The engine follows these through `scheduleOf` tiers and repair. No interval is claimed universally optimal. The learned curve stays gated (`memory-eval.test.ts`).
- **Hudhud product decisions:** review before new, the floor, deadlines, overloaded, the softened rule and young-every-3-days (CLAUDE.md, "Owner decisions"). This plan changes none of them unless listed in §11.

## 6. Recommended architecture

**Keep:** the survey → allocate → walk → compose pipeline, `scheduleOf` as the one schedule, the stored walk cursor, and the deadline and floor rules. They are why coverage, budget and lateness held in every journey.

**Alternatives weighed** (brief §27), each judged against the evidence:

| Approach | Verdict |
|---|---|
| Independent section-based scheduling | That is what pulled pieces already are, and the source of E9–E13. More of it would fragment further. |
| Pure due-date or priority queue | Would lose the continuity the walk gives (manzil order) and make the day jump around the Quran. Rejected. |
| Persistent review queue or coverage ledger | Coverage is already never lost (G2 holds everywhere). A ledger adds persisted state, a migration and new ways to disagree with the snapshot, with no defect it fixes. Rejected unless the adversarial review finds coverage loss. |
| Sequential cycle (strict manzil) for resting material | Fixes E13 directly, but changes the plan for every strengthening-only reciter. Offered as DECISION D-A, with three graded options. |
| Unified obligation reconciliation | Yes, in the narrow form of one rule for what "touched today" means and one way to fund each kind on a rebuild (Phase 3). Not as a new layer. |
| Surah-aware grouping | Yes, for pieces built outside the walk's run (Phase 4). The run already does it (`walkWhole`). |

**The changes, by layer:**

1. **Canonical coverage:** one pure `lib/coverage.ts`, replacing the eight copies, with:
   - `Coverage`: sorted, joined, validated ranges; every task's `ranges` is one;
   - the set operations, checked against a bitset reference model in tests.

   The order a task is read in stays where it already is: `stopped.ts` `rangesInOrder` (no new type, per the review). Names are always built from the structure, never parsed back out of a title. The player takes those stretches in that order.
2. **Completion bound to what was shown:** `completeTask` receives the task Recite showed (its coverage), the day it began, and a data generation (bumped by restore, Start over and edits). Credit is that coverage cut at the stop point and intersected with what is still eligible now, wherever the live plan has moved. A changed day or generation refuses with a reason, and Recite shows it. **Clock forward (E3):** a write-time cap would record a review that never happened, so instead the engine treats a `reviewedAt` later than the trusted clock as unknown age (due by its deadline), and lib/travel's last-look clock gains the forward case. Log times are kept as written. The design is settled in Phase 2 with fixtures for log times and day credit.
3. **Rebuild semantics: one meaning of "today":**
   - hold out, at ayah level, exactly what was recited today, in every path including the whole-surah walk (`allOf` ignores FRESH_SHARE today), with the stopped tail of an old review continuing as old review, never as a same-day rescue fragment. This overturns CLAUDE.md's "passages touched today are left out", so it is DECISION D-D;
   - a skip, an aside or a pending extra excludes only its own coverage and never moves the walk past it;
   - funding on a rebuild: the day's split is worked out once from the day's first snapshot (the morning plan) and kept in memory for the day; each kind gets that allocation less what that kind itself used, and minutes of a skipped kind are not counted as spent (fixes E5, E29, E30);
   - Do more uses `compose`'s existing `extras` holdout over today's done tasks, not `rebuildPlan` (where old and recent are already closed);
   - extras are re-checked against progress on every rebuild (E33).
4. **Surah-aware construction** for pulled pieces, rescue and recent:
   - a short surah is taken whole or left whole (only short surahs: due repair of longer passages may still be split, within PULL_SHARE and REPAIR_FLOOR);
   - same-surah pieces are joined in mushaf order;
   - a tail costing no more than the day's allowance is finished;
   - whole-surah walking stays on except on overloaded days;
   - young passages of one surah share one due phase.

   The budget's hard limit (G1) and deadlines (G3–G4) bound every rule, and the day's over-budget allowance is one pool shared by all of them, never spent twice.
5. **One instant per day:** the engine is called at **noon** of the day (as `forecast.ts:183` already does), and the same instant reaches every engine reader: `whyOf`, `passageOutlook`, `explainPlan`, `sessionNew`, `addExtra`, or the Why sheet explains a different plan. Only changes to engine-read settings keys replan.
6. **Retention fixes** that need the owner (§11): weak stretches scheduled at least as soon as alone, and a settling rule that can be met.
7. **Recovery and consistency:**
   - `tasksFromLog` from the undo's ranges and ids;
   - the walk recovered from the newest `undo.w`;
   - the forecast filtered for reading-only;
   - one "Needs attention" rule;
   - titles from coverage, with the log keeping the full title;
   - attendance counting an empty set day as attended.

No new persisted state is required. Everything above is derived or lives in existing keys (xf.md §9).

## 7. Models and contracts

### 7.1 Canonical ranges

| Aspect | Rule |
|---|---|
| Form | Inclusive `{start, end}`, `1 ≤ start ≤ end ≤ 6236`. |
| `Coverage` | Sorted ascending, adjacent and overlapping ranges joined, invalid input rejected (never clamped silently). |
| Identity | Two coverages are equal when they hold the same ayah set. |
| Adjacency | Joined in `Coverage`. A display may still name surahs separately (`titleOfRanges`). |
| Unmemorized gaps | Never joined into a review range: masks are applied before joining. |
| Operations | Union, intersection, difference, containment and measure (ayahs, lines, minutes), each property-tested against the bitset model. |
| Recitation order | `stopped.ts` `rangesInOrder`: the task's coverage in the order it is read. |

### 7.2 Obligations and precedence (as recommended; the as-coded matrix is in oblig.md §3)

| Kind | Source | Eligible coverage | Precedence | Completion satisfies | On skip | On a rebuild |
|---|---|---|---|---|---|---|
| Floor: recent and young | memorized in the last 30 days | memorized, recent | 1 | the recited ayahs' recent need | kept for tomorrow | recited ayahs held out, the rest kept |
| Due repair and late material | strength or past deadline | memorized | 2 (the floor) | recited ayahs | stays owed, pulled again | same |
| Rescue | weakest due | memorized | 3 | recited ayahs | stays owed | keeps its precedence over new |
| Old review (walk) | cursor plus lap rule | memorized, resting excluded | 4 | moves the cursor to after the last recited ayah of the run | cursor unchanged | cursor unchanged, recited held out |
| Checks and assigned review | yearly or teacher | memorized | within old (share-capped) | recited ayahs | stays | same |
| New and relearning | learning order | not memorized | 5 (after review; held while late) | memorized ayahs | not rebuilt today | recited held out |
| Extras (Do more, logged) | reciter | per kind | outside the plan, never planned | recited ayahs | n/a | never duplicate today's recited ayahs |

The same coverage in two kinds on one day is never planned twice, except where a rule names the repetition (S2 lists them: the recent floor over a new task's last ayahs; a retry after Forgot). One recitation satisfies every obligation it covers: its ayahs' state moves once through `ayahAfter`. Intentional repetition (the recent floor on top of a new task's last ayahs, a retry after Forgot) is allowed only where a rule names it.

### 7.3 Continuity

- **The old cursor is the continuation point.** A partial old task moves it to the ayah after the last recited one (`stopped.ts`, already holds).
- **Skip and defer leave it in place:** skipping old review (holds), and with Phase 3, any held-out passage.
- **Urgency deviations are pieces beside the run, never moves of the cursor.**
- **A cycle completes when the cursor wraps.** Renewal keeps going.

### 7.4 Completion contract

`completeTask(shown, rating, startedAt, seconds, parts, stop)`:
- credits `coverage(shown) ∩ upTo(stop) ∩ memorized-or-eligible`;
- runs compute → commit (one transaction) → publish;
- is idempotent per task per day;
- refuses with a reason; never silent.

Deleting replays history (holds). Session ratings apply only to the recited coverage, or to named parts. No per-ayah performance is invented.

## 8. Invariants (each with its enforcement point and test)

**Quranic:**

| Id | Invariant | Enforcement point | Test |
|---|---|---|---|
| Q1 | Every task's coverage is valid, inside 1..6236, and memorized for review (not memorized for new) | `coverage.ts` constructors; compose | property, 1,500 inventories plus simulation (holds) |
| Q2 | A title names exactly its coverage | name from coverage | title parser vs bitset (ranges.md) |
| Q3 | The player plays exactly the coverage, in recitation order | player input type | unit, plus E2 regression |

**Scheduling:**

| Id | Invariant | Enforcement point | Test |
|---|---|---|---|
| S1 | Same inputs at the same day instant → same plan, at any hour of that day | `dayStart` | property (ret.md I3) |
| S2 | No ayah in two pending tasks, or pending and done, the same day, except the named repetitions (§7.2) | compose and rebuild | property (oblig.md) |
| S3 | A rebuild keeps every pending obligation of the morning plan except coverage recited since, unless an input it reads changed (a skip, an aside, an edit, a check, a settings change): compared with the morning plan, not a fresh build (a fresh build re-plans completed kinds and spends the budget again) | rebuild | property: morning plan vs rebuild on random sequences |
| S4 | The walk never moves past a memorized, unrecited, non-resting passage | `saveRecitation` resume | E6 regression, plus a property |
| S5 | Budget hard limit (G1) | allocate | `walk.test` (holds) |
| S6 | Coverage: every eligible ayah reviewed within 90 days | whole engine | load harness (holds) |
| S7 | No starvation when feasible: max gap ≤ 60 + 7 days | whole engine | load harness (holds) |
| S8 | Whole short surahs: no review piece reads part of a fully memorized short surah unless the surah alone exceeds the day's review room (measured over eligible coverage: resting and recently recited ayahs are not gaps) | construction | shape metric `shortCut` = 0 (fails today) |
| S9 | Fragment growth: stretches per old task do not grow over the year beyond the solid runs' baseline (threshold set in Phase 0 from the solid profiles, which show none today) | construction | load G12 (fails today) |
| S10 | Precedence identical in a fresh build and a rebuild | rebuild funding | E5 property |
| S11 | A rebuilt day keeps the budget's hard limit, counting every kind already done | rebuild funding | E29 regression |
| S12 | A long ayah's record is never overwritten by another new task | recitation | E28 regression |
| S13 | Forgot material is rescued at every budget at which rescue exists | rescue | E27 regression |

**Completion:**

| Id | Invariant | Enforcement point | Test |
|---|---|---|---|
| C1 | Credit ⊆ the shown task's coverage, cut by its stop point | `completeTask` | ret.md I1, C1 fixture |
| C2 | No completion is dropped silently | completion result | ret.md I2 |
| C3 | Idempotent per task per day, across taps and restarts | done check | holds; kept |
| C4 | Recite, then delete, equals never recited | rewind | holds; kept |
| C5 | `reviewedAt` never ahead of the trusted clock | store writes | E3 regression |

**Persistence:**

| Id | Invariant | Enforcement point | Test |
|---|---|---|---|
| P1 | Damaged plan or walk keys recover from the log without inventing or dropping work | `tasksFromLog`, walk recovery | E22, E23 fixtures |
| P2 | The backup round trip stays identical | backup | holds |

**Cross-feature:**

| Id | Invariant | Enforcement point | Test |
|---|---|---|---|
| X1 | Forecast day 0 = the plan; the forecast never mutates its inputs | forecast | holds; kept (deep freeze) |
| X2 | A reading-only reciter's forecast has no hifz tasks | forecast | E24 |
| X3 | One weakness rule behind every "Needs attention" | lib/health | E25 |

Feasibility-dependent guarantees (S6–S9) are stated for budgets at or above `planStatus().neededMinutes`. Below it the app says overloaded (G15, holds), and the guarantees become the regression bounds measured today.

## 9. Verification strategy

1. **Promote the fixtures:** the ~80 scratch fixtures become permanent tests. Defects whose fixes will change behaviour start as "records current behaviour" tests, then become assertions of the corrected behaviour.
2. **Reference model:** `coverage.ts` against a bitset over 1..6236. Plans checked for Q1–Q3 and S2 on generated inventories over all 114 surahs: none, single ayahs, partial and whole short, medium and long surahs, gaps, page, surah and juz crossings, whole and nonconsecutive juz, the whole Quran.
3. **Property tests with seeds:** rebuild vs fresh (S3, S10), walk monotonicity (S4), credit containment (C1), instant independence (S1).
4. **State-machine tests in the store harness:** random sequences of recite, partial recite, skip and undo, aside, Recite now, logged session, edit, settings change, restart, restore, midnight. Invariants are checked after each step.
5. **Metamorphic tests:**
   - splitting an inventory into adjacent edits gives the same plan;
   - an unrelated settings change gives no change;
   - the same day at another hour gives the same plan.
6. **Simulation suite** (`describeLong`, from load.md §2 and shape.md §6): the 25 journeys, plus the profile × budget × pattern grid, with metrics G1–G15 and `shortCut`, `surah2pcs`, `reversed`, `tails`, `1ayahPc`, `walkMode%` and recent holes.
7. **Mutation spot checks:** break the joiner, the precedence and the stop-point cut; each break must fail a test.
8. **End to end:** existing flows plus a Recite flow that checks that the ayahs named, played and credited agree (agent-device on a bench).

No assertion is weakened. Baselines are re-recorded only for deliberate changes: `perf-identity` will change in Phases 3–6 by design. Each re-record lists the changed lines and why.

## 10. Acceptance criteria

These must all hold after implementation, measured on the same fixtures as the baselines.

**Correctness:**
- E1–E8 and E22–E24 regressions pass.
- No unmemorized ayah in review, no invalid range, and no duplicate coverage in a day (Q1, S2) across the generated inventories and 25 × 365 simulated days.
- No credit outside the shown coverage (C1) in the state-machine runs.
- Rebuild ≡ fresh for kept obligations (S3).

**Shape:**

| Metric | Today | Target |
|---|---|---|
| `shortCut` | up to 128 | 0 (unless the surah alone exceeds the day's review room) |
| `surah2pcs` | up to 66 | 0 |
| `reversed` | up to 23 | 0 |
| `tails` | up to 81 | 0 when the remainder ≤ the allowance |
| `1ayahPc` | up to 40 | 0 unless that ayah is longer than the day's limit |
| Recent holes | up to 43% of days | 0 |
| `walkMode%` | up to 100 | 0 outside overloaded days |
| Fragment growth (G12) | 1.7–2× | ≤ 1.25× |
| Title = coverage (G13) | 25/60 mismatched | 100% |

**Regression bounds kept:** G1–G10, G14 and G15 at their measured values (load.md §6), and `maxAge` ≤ 67 days when not overloaded.

**Performance:** within PERF_BUDGETS. Today `buildPlan` at 30 juz takes 1.25 ms, forecast 8 takes 10.8 ms, and the projection 13 ms at 10 juz (xf.md §10). No new bench may go over its target.

## 11. Decisions for the owner

| Id | Question | Recommendation |
|---|---|---|
| D-A | Should old review of resting material come round as a contiguous cycle (manzil) rather than per-passage due days? (E13) | Option (a) of shape.md R4: one due phase per surah (or hizb) instead of per passage, so neighbours come due together. The review showed option (b), reading resting passages early, stops firm material settling (it works against E21's fix). Lands in Phase 4. |
| D-B | May due repair still be split when its whole passage doesn't fit? (E9) | Yes for passages of longer surahs, within PULL_SHARE and REPAIR_FLOOR. A short surah is whole or tomorrow, except past its deadline. |
| D-C | Same-day Do more: hold out what was already recited, or re-read for coherence? (E7) | Hold out. |
| D-D | A rebuild holds out only the ayahs recited today, in every kind, instead of whole passages touched today. This changes a rule written in CLAUDE.md. (E4, E6) | Yes: the passage rule is what drops unrecited work. |
| D-E | Retention: should a lapse history shorten intervals, should repeated Forgot escalate to relearning, should settling need the decayed strength to be at least standard, and should a whole-task Forgot over many passages ask for parts first? (ret.md §12) | Fix E21's settling gap first (measurable). Defer lapse history and escalation behind the memory-model gate. Ask for parts when one rating would set more than one juz to Forgot. |
| D-F | One "Needs attention" rule (E25) | Use the plan's own repair and late rule (`retentionNow`) everywhere, so what is called weak is what gets scheduled. |
| D-G | Should a settings change with only a logged extra done today replan? (xf.md R5) | Yes: extras are never planned, so they shouldn't freeze the plan. |
| D-H | Should assigned review keep a minimum share during a backlog? (oblig.md) | Keep as is (suppressed) until a teacher asks. |
| D-I | Wording of a full old-review title in the log (E17) | `titleOfRanges(coverage)`, as everywhere else. |
| D-K | A long ayah's parts: should each part's rating count, and should Forgot on the last part restart the whole ayah? (E32) | Each part's rating moves that part's progress; Forgot on a part repeats that part, not the whole ayah. |
| D-J | Juz starts follow Tanzil; four differ by an ayah from printed page tops (ranges.md §1) | Keep Tanzil and document all four in `MARKERS.md`. |

## 12. Adversarial review

Two independent reviewers attacked this plan and the engine; their reports are adv-plan.md and hunt.md.

**The hunt** (about 2,320 seeded store sequences, about 85,000 actions, invariants after every step, 200 sequences restarting after every action) found six defects the investigation missed, now E28–E33. It confirmed these hold:
- restart identity;
- no duplicate ids;
- kinds skipped today stay skipped;
- lighter days, asides, autoHeart, goals, assignments, focus and motives, relearning;
- restore, Start over, delete entry, undo edit.

**The plan review** found 19 problems. Each is resolved in this revision:

| Review finding | Resolution |
|---|---|
| A1: E5's root cause misdiagnosed | §3 E5 corrected (late minutes zeroed while counted spent; the double subtraction is secondary) |
| A2: ayah-level holdout overturns a CLAUDE.md rule | D-D widened to every kind |
| A3: S3 impossible as written | S3 compares with the morning plan, not a fresh build |
| A4: rebuild funding undefined | Defined: the split from the day's first snapshot, kept for the day (§6.3) |
| A5: repetition contradiction | S2 names the allowed repetitions |
| B1: holdout misses the whole-surah walk | Holdout applies in `allOf` too (§6.3) |
| B2: stopped tail as a same-day rescue fragment | Continues as old review (§6.3) |
| B3: Do more through `rebuildPlan` offers nothing | Uses `compose`'s `extras` holdout |
| B4: whole-or-tomorrow vs PULL_SHARE and the floor | Limited to short surahs; D-B narrowed |
| B5: shared allowance spent twice | One allowance pool (§6.4) |
| B6: D-A (b) works against E21 | Recommendation changed to option (a); placed in Phase 4 |
| B7: instant must reach every reader; noon | Noon, every reader (§6.5) |
| B8: clock cap records a review that never was | Future `reviewedAt` read as unknown age; settled in Phase 2 |
| B9: completion needs day and generation | Added (§6.2) |
| D1: FRESH_SHARE blocks rescue at small budgets | New defect E27, invariant S13 |
| E1: shape targets impossible without definitions | Measured over eligible coverage (S8) |
| E2: unsupported thresholds | S9 set in Phase 0 from baselines; S7 kept at the measured 62 + slack |
| E3: phase order | Phase 5 (one instant) moved before rebuild work (now Phase 3) |
| E4: `RecitationOrder` unnecessary | Dropped; `rangesInOrder` reused |
| E5: nine missing scenarios | Added to Phase 0 (adv-plan.md §E5) |

**What remains contested:** none of the review's points was rejected. The review's suspected items (B2, B5, B8, B9) are carried as design constraints with fixtures to write in their phases.

## 13. Implementation roadmap

Each phase lands with its tests, `npm test`, `npm run test:long` and `npm run bench`; engine phases also need a deliberate `perf-identity` re-record with the changed lines listed. Each phase is reversible by reverting its commits: no phase adds persisted state or a migration.

| Phase | Objective | Problems | Main files | Tests and acceptance | Risks |
|---|---|---|---|---|---|
| 0 | Baseline suite: promote fixtures, harness, metrics, the nine missing scenarios (adv-plan.md §E5), the hunt's fuzzer as a seeded store state machine | — | `src/lib/*.test.ts`, `src/state/*.test.tsx`, `testing-sim.ts` | baselines recorded, defects pinned, S9's threshold set from the solid runs | none (no behaviour change) |
| 1 | Canonical coverage, names and playback | E2, E17, E18, E26, duplicated logic | new `lib/coverage.ts`, `labels.ts`, `task-look.ts`, `stopped.ts` (`rangesInOrder` reused), `recite.tsx`, `ayah-player.ts`, `plan.ts` titles | Q1–Q3, title parser, E2 regression; `whyOf` and title lines of perf-identity only | History search must keep reading old titles |
| 2 | Completion bound to what was shown; clock forward; recovery; store fixes | E1, E3, E22, E23, E31 | `store.tsx`, `recite.tsx`, `travel.ts`, `plan.ts tasksFromLog` | C1, C2, C5, P1, E31 regression, store state machine | touches the store, the only writer: one action at a time, a store case each |
| 3 | One instant per day (noon, every reader); engine-read settings only; attendance | E19, E20, D-G | `store.tsx` (plan instant, updateSettings), `why.ts`, `extra.ts`, attendance | S1, metamorphic | plans shift once for everyone (expected, documented) |
| 4 | Rebuild semantics and funding | E4, E5, E6, E7, E16, E27, E28, E29, E30, E33, D-C, D-D | `plan.ts` (holdout incl. `allOf`, funding from the morning split, walk resume, rescue fresh share, long-ayah slot), `extra.ts`, `recitation.ts`, `store.tsx:2025` | S2, S3, S4, S10–S13; G1–G10 unchanged | precedence edge cases: the morning-plan property test is the gate |
| 5 | Surah-aware construction | E9–E15, D-A (option a), D-B | `plan.ts` (pulled pieces, prefix, joinSegments, keepWhole, due phase per surah, shared allowance) | S8, S9, shape metrics to target; G3–G4 kept | lateness could rise if whole-or-tomorrow delays repair: G4 is the gate |
| 6 | Retention decisions | E8, E21, E32, D-E, D-K | `strength.ts`, `plan.ts survey/tierOf`, `recitation.ts` long-ayah parts | I5/I6 (ret.md), memory-model gate untouched | interval changes move every plan: test:long and long-run review counts |
| 7 | Cross-feature | E24, E25, D-F | `forecast.ts`, `lib/health`, `weakSectionsByJuz`, screens | X2, X3 | labels change on three screens |
| 8 | Permanent quality system | — | `docs/SCHEDULING_CONTRACTS.md`, `.claude/skills/hudhud-scheduling-audit`, review checklist, CLAUDE.md, CI running `test:long` | contracts documented; the skill reruns this audit | none |

**Order and dependencies:**
- Phase 1 first: every later phase measures coverage through it.
- Phase 2 next: wrong credit is the most serious fault.
- Phase 3 before Phases 4–5 (per the review): rebuild comparisons need one instant per day.
- Phase 4 before Phase 5: construction rules depend on what a rebuild holds out.
- Phases 6 and 7 are independent of each other.

## 14. Risks and limits of this investigation

- **Simulated ratings:** the simulator gives each task one fixed-pattern rating, not a memory model, and never rates parts. Mixed and skip fragment counts are upper bounds; solid runs are unaffected.
- **Not exercised in the overlap search:** by-heart checks, edits, Today only, lighter days and teacher checks were not part of the generated sequences. The adversarial review covers part of this.
- **No device:** nothing was checked on a device. Every finding comes from pure or store-level fixtures.
- **Never simulated:** goals were never marked met in the simulations, and reading was not simulated (the engine never sees it).
- **One time zone:** America/New_York, plus the existing travel tests.
- **Same-instant determinism:** equal plans at the same instant don't rule out the hour dependence (E19).
- **No guarantee of absence:** no investigator ran mutation testing; it is part of Phase 0.
