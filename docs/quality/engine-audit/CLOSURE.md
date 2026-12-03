# Defect closure matrix

One row per confirmed defect (E1–E33) and per suspicion (U1–U5). Root causes are at commit 666390b (details and file:line in the linked report). A row is closed only with its regression test passing, the change named, and its verification recorded. Status values: **Open**, **Pinned** (a test records it, failing or marked), **Fixed** (test passes), **Unresolved** (with justification and impact), and for suspicions **Confirmed → Exx**, **Disproven**, **Outside supported behaviour**.

Fixture paths are under `fixtures/`. Regression test names are where the test lands in the repo.

## Confirmed defects

| Id | Sev | Root cause | Fixture | Phase | Expected behaviour after the fix | Regression test | Changes | Verification | Status |
|---|---|---|---|---|---|---|---|---|---|
| E1 | P1 | Recite sends only the task id; the store looks it up in the live plan, which a rebuild may have swapped (ret.md D1) | ret/zz-audit-ret-store C1 | 2 | Credit is the shown task's coverage, cut at the stop point, eligible now; refusals carry a reason (PLAN §7.6) | `store.test.tsx` › completion is bound to the shown task | — | — | Open |
| E2 | P1 | Playback span built from the first stretch's start to the last stretch's end (ranges.md F2) | ranges/zz-audit-ranges-fixtures F2 | 1 | The player plays exactly the task's stretches, in recitation order | `recite-play.test.ts` (pure: stretches to play) | — | — | Open |
| E3 | P1 | A future `reviewedAt` reads as fresh; no age rule for future records (ret.md D5) | ret/zz-audit-ret-clock | 3 | A recorded time after the planning day is age unknown: due, never fresh; records unchanged (PLAN §7.5) | `strength.test.ts` › future records; `temporal.test.tsx` › clock forward then corrected | — | — | Open |
| E4 | P1 | Rebuild holds out whole passages touched today (oblig.md F2, F2b, F2c) | oblig/zz-audit-oblig-fixtures F2* | 4 | Exact-coverage holdout; the rest of a passage stays planned (PLAN §7.1) | `rebuild.test.ts` › exact holdout | — | — | Open |
| E5 | P1 | Late minutes zeroed once old is closed while still counted spent; secondary double subtraction in the backlog (adv-plan A1) | adv-plan/zz-adv-e5 | 4 | Funding from the day basis, per kind; rescue keeps its precedence after old is recited | `rebuild.test.ts` › precedence after old (seeds 1–400) | — | — | Open |
| E6 | P1 | Passage-level exclusion lets the walk step over unreviewed ayahs; store filters without rebuilding (oblig.md F5) | oblig/zz-audit-oblig-fixtures F5 | 4 | The cursor never passes a memorized, eligible, unrecited ayah of its run (S4) | `walk.test.ts` › never steps over | — | — | Open |
| E7 | P2 | Do more's review is a fresh build blind to today's done tasks (oblig.md F1) | oblig/zz-audit-oblig-overlap | 4 | Do more holds out today's recited coverage (D-C) | `extra.test.ts` › holds out today | — | — | Open |
| E8 | P1 | Tier and rescue read the passage mean, hiding weak ayahs (ret.md D3) | ret/zz-audit-ret-mixed | 6 | The weakest stretch decides tier and rescue | `plan.test.ts` › weak stretch not hidden | — | — | Open |
| E9 | P2 | Pulled pieces and rescue take any prefix; no short-surah rule outside the run (shape.md D1) | shape/zz-audit-shape-fixtures D1 | 5 | A fully eligible short surah is whole or tomorrow (D-B) | `short-surah.test.ts` › pieces and rescue | — | — | Open |
| E10 | P2 | Pieces sorted by lateness; `joinSegments` joins only exact neighbours (shape.md D2) | shape/zz-audit-shape-fixtures D2 | 5 | One surah's pieces joined in mushaf order | `plan.test.ts` › one surah in order | — | — | Open |
| E11 | P2 | SPLIT_FROM keeps a prefix once half fits (shape.md D3) | shape/zz-audit-shape-fixtures D3 | 5 | A tail within the allowance is finished | `plan.test.ts` › no tail | — | — | Open |
| E12 | P2 | One late passage turns off whole-surah walking (`keepWhole`) (shape.md D4) | shape/zz-audit-shape-late | 5 | Whole-surah walking on except on overloaded days | `walk.test.ts` › whole surahs with late material | — | — | Open |
| E13 | P2 | Per-passage nudged due days, short lap, day bound to the cycle share (shape.md D5) | shape/zz-audit-shape-probe | 5 | Due phase per surah (D-A): neighbours read together | `plan.test.ts` › strengthening days contiguous | — | — | Open |
| E14 | P2 | Each young passage has its own due phase (shape.md D6) | shape/zz-audit-shape-fixtures D6 | 5 | Young passages of one surah share one phase | `plan.test.ts` › recent without holes | — | — | Open |
| E15 | P2 | Consequence of E9–E12 with FRESH_SHARE (load.md D2) | load/zz-audit-load-journeys | 5 | Growth ≤ 1.25× (S9) | `long-plan.test.ts` (LONG) › fragment growth | — | — | Open |
| E16 | P3 | `floor(3 × 0.5) = 1` against FRESH_SHARE's doc (oblig.md F6) | oblig/zz-audit-oblig-fixtures F6 | 4 | Fresh share as documented (rounding stated and tested) | `plan.test.ts` › fresh share rounding | — | — | Open |
| E17 | P2 | Old title names only the walk's run; pieces never named (ranges.md F3/F4) | ranges/zz-audit-ranges-plan | 1 | Title from coverage; concise on the card, full in details and History (D-I) | `split.test.ts` › title = coverage | — | — | Open |
| E18 | P3 | A new task names new lines as relearning: `mainTitle` cuts at the last ", then " (`task-look.ts:50–54`; ranges.md F1) | ranges/zz-audit-ranges-fixtures F1 | 1 | Names built from structure, never parsed | `task-look.test.ts` | — | — | Open |
| E19 | P2 | The engine reads the exact instant; any settings change replans (ret.md D2) | ret/zz-audit-ret-props I3 | 3 | Noon planning instant everywhere; only engine-read keys replan | `plan.test.ts` › any hour same plan; `store.test.tsx` › unrelated setting | — | — | Open |
| E20 | P3 | A set day with nothing planned counts as missed in attendance (shape.md D7) | shape/zz-audit-shape-attend | 3 | An empty set day counts as attended | `attendance.test.ts` | — | — | Open |
| E21 | P2 | Settling needs a Solid 14 days apart; firm intervals are shorter (ret.md D4) | ret/zz-audit-ret-settle | 6 | Settling reachable on schedule (PLAN §7.9) | `strength.test.ts` › settles; long-run counts | — | — | Open |
| E22 | P2 | `tasksFromLog` rebuilds done tasks without ranges (xf.md) | xf/zz-audit-xf-store | 2 | Recovery from the undo's ranges and ids; no invented work | `store.test.tsx` › damaged plan | — | — | Open |
| E23 | P2 | An unreadable walk restarts elsewhere though `undo.w` keeps it (xf.md P1c) | xf/zz-audit-xf-store | 2 | Walk recovered from the newest `undo.w` | `store.test.tsx` › damaged walk | — | — | Open |
| E24 | P2 | Forecast ignores `hifz === false` (xf.md F3) | xf/zz-audit-xf-forecast | 7 | No hifz tasks for a reading-only reciter anywhere | `forecast.test.ts` › reading only | — | — | Open |
| E25 | P2 | Two weakness rules (xf.md K1) | xf (screens) | 7 | One rule (D-F), Developing kept apart | `health.test.ts` | — | — | Open |
| E26 | P3 | Latent edge cases in `spanTitle`, `ayahsCount`, `mergeRanges` (ranges.md §3) | ranges/zz-audit-ranges-props | 1 | `coverage.ts` rejects or normalises; callers use it | `coverage.test.ts` (bitset model) | — | — | Open |
| E27 | P1 | FRESH_SHARE holds just-rated ayahs out of rescue at small budgets (adv-plan D1) | adv-plan/zz-adv-rescue5 | 4 | Forgot material rescued at every budget where rescue exists (S13) | `plan.test.ts` › rescue at 5 min | — | — | Open |
| E28 | P1 | Session learn mask hides the long ayah (`going` null); the single slot is overwritten (hunt.md H1) | hunt/zz-hunt-fuzz H1 | 4 | Sessions offer the long ayah's next part; the record is never overwritten (S12; record rules of PLAN §7.7 brought into Phase 4) | `store.test.tsx` › long ayah and Do more | — | — | Open |
| E29 | P1 | Rebuilds never subtract new work done when sizing review (hunt.md H2) | hunt/zz-hunt-fuzz H2 | 4 | Rebuilt plans keep the hard limit (S11) | `rebuild.test.ts` › hard limit | — | — | Open |
| E30 | P2 | Skipped old's minutes count as spent, then rescue's minimum applies (hunt.md H3) | hunt/zz-hunt-fuzz H3 | 4 | A skipped kind's allocation is unspent and not moved | `rebuild.test.ts` › skip keeps rescue | — | — | Open |
| E31 | P2 | Undo skip checks `only.kinds`, not `ONLY_DROPS` (hunt.md H4) | hunt/zz-hunt-fuzz H4 | 2 | Undo restores old review in every Today-only state | `store.test.tsx` › undo skip under Today only | — | — | Open |
| E32 | P2 | Only the last part's rating counts; Forgot restarts the ayah (hunt.md H5) | hunt/zz-hunt-fuzz H5 | 6 | Long-ayah state machine (PLAN §7.7, D-K) | `recitation.test.ts` › long-ayah parts | — | — | Open |
| E33 | P3 | Extras never re-checked against progress (hunt.md H6) | hunt/zz-hunt-fuzz H6 | 2 | Pending extras re-checked on every rebuild; an extra over ayahs no longer eligible is dropped or trimmed | `store.test.tsx` › stale extra | — | — | Open |

## Suspicions

| Id | Suspicion | Phase | How settled | Disposition |
|---|---|---|---|---|
| U1 | Foreground settlement rebuilds the plan while Recite is open | 0 | store fixture (Recite open across a skip's expiry) | — |
| U2 | A future-day plan pushes today's out of the backup's newest two | 0 | backup fixture with a floor-day plan | — |
| U3 | The run skipped 67:15 once at 5 minutes | 0 | rerun the seed with the walk traced | — |
| U4 | Reading part of a passage makes its tail read as late | 0 | fixture | — |
| U5 | A teacher check auto-applied while Recite is open interleaves with the commit | 0 | store fixture | — |

## Mutation spot checks

Recorded per phase: the mutation, the test that failed, the commit.

| Phase | Mutation | Failing test | Result |
|---|---|---|---|
