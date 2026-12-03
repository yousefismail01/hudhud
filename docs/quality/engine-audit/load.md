# Engine audit: load, coverage and fairness under long simulation (brief §12–16, §26, §31, §33)

Investigator: load/simulation. Worktree at `666390b`. Nothing in `src/` was changed. Every figure below was produced by the scratch
files in `engine-audit/load/` (copied out of `src/lib/zz-audit-load-*.ts`). They are not committed. Raw outputs:
`load/baseline.json`, `load/baseline.txt`, `load/table.md`, `load/probes-output.txt`.

Reproduce: copy `load/zz-audit-load-*.ts` into `src/lib/`, then run
`LONG=1 npm test -- --testTimeout=1200000 src/lib/zz-audit-load-journeys.test.ts` (25 journeys, about 20 s) and
`LONG=1 npm test -- src/lib/zz-audit-load-probe` (the probes, about 3 s). TZ is America/New_York, as in `npm test`.

## 1. What already existed (so this work does not repeat it)

- `walk.test.ts` `check()`: budget allowance (A4), mushaf order of the run, nothing twice, review names memorized ayahs only, and per-ayah lateness against a generous deadline (the most generous of the passage's deadlines since the ayah's last review), tolerance 3 days, warm-up 30 days.
- `scheduling-audit.test.ts` (`run()`): budget, share by kind, longest gap, late passages, new and relearn lines, recovery after a gap, needed minutes. Regression bounds `LOW_BUDGET_GAP` and `ERRATIC_LATE`.
- `reciters.test.ts`, `whole-surah.test.ts` (whole surahs, **checked for the run only**), `trifle.test.ts` (trifle wait bound), `short-surah.test.ts` (**new work only**), `device-findings.test.ts` (needed minutes is a fixed point).

None of these measure: per-ayah review counts over windows, starvation per passage, reinforcement counts per newly learned ayah, graduation from young to old, rescue concentration, how the shape of review changes over time (stretches per task, fragments), short surahs cut by pulled pieces, or task titles against task ranges. The new harness adds those.

## 2. The harness (`zz-audit-load-harness.ts`), written so it can become a permanent suite

`measure(journey) → Metrics` wraps `simulate` (testing-sim) and takes every `simulate` option (`settingsOn`, `attend`, `away`, `rate`, `pattern`, `agenda`, `edit`) plus `steadyFrom` (default 30), `statusEvery` (default 7) and `watch` (ayah ids to follow).

**Review is detected from the snapshots, not from the plan.** An ayah counts as reviewed on a day when its `reviewedAt` moves forward while it is memorized. The check runs on each day's `before` snapshot and on the final snapshot. A task that names an ayah the recitation never credits therefore earns no credit. An ayah counts as learned the first day it is seen memorized, dated by its `memorizedAt`. Task kinds come from the `recited` callback.

Metrics, per journey:

| Group | Metric | Definition |
|---|---|---|
| Budget | `avgUse`, `overAllowanceDays` (+long-ayah days), `maxOverMin`, `share` | planned minutes / budget; days over `budget + dayAllowance` with no `longAyah` task; minutes share by kind |
| Coverage | `cov30`, `cov90`, `starved30/90` | share of eligible ayahs (memorized before the window, still memorized, not aside or by heart) reviewed in the last 30/90 days; passages with no review at all in that window |
| Lateness | `maxGapSteady`, `maxGapByTier`, `maxLateSteady`, `maxLateByTier`, `lateAyahDaysSteady` | age and lateness per ayah per day from `steadyFrom`, using walk.test's generous deadline; the tier is the day's outlook tier, with recent split into fresh, "old in recent" and young |
| Backlog | `lateSeries`, `latePassagesPeak@day`, `latePassagesEnd`, `recoverDay` | passages with any ayah past its deadline, per day; recovery is the first day after the peak back at or below the median before it |
| New vs load | `newLines`, `relearnLines`, `new on keep-short / behind / overloaded samples` | weekly `planStatus` (and `keepingShort` with `behind = 0`, which means review itself is unsustainable) against whether a non-relearn new task was planned |
| Reinforcement | `recentReviews min/median` (days L+1..L+14), `youngReviews min/median`, `youngZero`, `youngUnder3` (days L+15..L+30), `graduationLateMax` | for each ayah learned in the run whose windows fit inside it; graduation lateness is the ayah's lateness in the 90 days after day L+30 |
| Rescue | days, distinct passages, most repeats of one passage, rescue days with other material late | |
| Shape | stretches per old task by month, `tinyRanges` (review ranges of 1–2 ayahs that are not a whole surah), `holes` (memorized ayahs left between two ranges of one task in one surah), `dribble` (a passage read in part on 3 or more days within 7), `shortCut` (day × fully memorized short surah read in part, by piece role) | |

Proposed permanent form: keep `measure` in `src/lib/testing-load.ts` (test-only, like `testing-sim.ts`). Add a `describeLong` suite asserting the guarantees in §6 on the journey set in §3, and write `baseline.json` under `SCHED_OUT`, the convention scheduling-audit already uses.

## 3. Journeys and baseline (365 days each; mixed = 70 % Solid / 20 % Shaky / 10 % Forgot on review, 5 % Forgot on new lines)

Abbreviated from `load/table.md`. All 25 rows are there.

| Journey | min | lines start→end | use | over-allow days | cov90 | starved90 | maxGap | maxLate | late passages peak / end | new lines | new while behind (samples) | recent rev min/med of 14 | young rev med (<3) | grad. late | rescue days/passages/max | stretches per old task m1→m12 | short-surah cuts days/surahs |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| J1 beginner | 10 | 0→401 | 0.99 | 0 | 1.00 | 0 | 55 | 0 | 0 / 0 | 416 | 0/0 | 13/14 | 7 (0/586) | -1 | 57/26/5 | –→2.1 | 85/17 |
| J1b beginner, weekdays | 20 | 0→686 | 0.73 | 0 | 1.00 | 0 | 60 | 2 | 7 / 2 | 730 | 4/4 | 9/10 (of 10 weekdays) | 4 (13/990) | 0 | 66/36/6 | 1→3.2 | 40/14 |
| J2 steady 5 juz | 30 | 1538→2548 | 0.99 | 0 | 1.00 | 0 | 61 | 2 | 58@0 / 0 | 1061 | 17/20 | 13/14 | 6 (0/776) | 1 | 165/106/4 | 2.1→4.3 | 73/20 |
| J3 irregular (35 % missed) | 30 | 1538→2117 | 0.98 | 0 | 1.00 | 0 | 63 | 5 | 58 / 1 | 608 | 16/20 | 5/9 (of 9 attended) | 5 (10/370) | 3 | 115/78/5 | 3.1→3.7 | 32/13 |
| J4 10 juz | 45 | 3045→4441 | 1.00 | 0 | 1.00 | 0 | 61 | 2 | 72 / 0 | 1470 | 15/18 | 13/14 | 5 (7/996) | 1 | 226/143/6 | 2.5→4.5 | 21/10 |
| J5 whole Quran, keep | 60 | 9060 | 0.93 | 0 | 1.00 | 0 | 62 | 4 | 134 / 0 | – | – | – | – | – | 264/195/5 | 4.7→7.2 | 12/5 |
| J6 strengthening only, 3 juz | 20 | 945 | 0.67 | 0 | 1.00 | 0 | 46 | 0 | 20 / 0 | – | – | – | – | – | 145/60/7 | 1.6→3.6 | 12/8 |
| J7 extensive weak (0.55, forgets) | 30 | 3045→3135 | 0.91 | 0 | 1.00 | 0 | 59 | 4 | 67 / 0 | 140 | 3/29 | 13/14 | 7 (1/46) | 0 | 352/165/5 | 4.1→4.1 | 43/15 |
| J8 strong (settled), keep | 20 | 3045 | 0.61 | 0 | 1.00 | 0 | 43 | -17 | 0 / 0 | – | – | – | – | – | 0 | 1.9→2.0 | 0 |
| J9a away 30 at d60 | 30 | 3045→3612 | 0.97 | 0 | 1.00 | 0 | 93 | 33 | 135@90 / 2 | 609 | 18/27 | 0/14 | 6 (23/457) | 21 | 202/128/5 | 3.9→4.1 | 31/9 |
| J9b away 90 at d60 | 30 | 3045→3494 | 0.98 | 0 | 1.00 | 0 | 158 | 98 | 219@150 / 0 | 492 | 9/19 | 0/14 | 5 (29/367) | 78 | 167/121/4 | 3.9→3.8 | 12/6 |
| J10 10 juz at 10 | 10 | 3045 | 0.95 | 0 | 1.00 | 0 | 73 | 40 | 70@346 / 61 | **0** | 0/52 | – | – | – | 248/108/6 | 2.4→2.9 | 56/12 |
| J11 budget/days changed every 10/21 d | 15–60 | 1538→2460 | 0.98 | 0 | 1.00 | 0 | 63 | 5 | 12 / 5 | 954 | 11/17 | 9/11 | 4 (**138/720**) | 0 | 140/97/5 | 3→4.6 | 61/17 |
| J12 partial (first task only) | 30 | 1538→**1538** | 1.00 | 0 | 1.00 | 0 | 56 | 3 | 58 / 0 | **0** | 6/8 | – | – | – | 252/**0**/0 | 2.3→4.1 | 47/13 |
| J12b skips 25 % | 30 | 1538→2299 | 0.99 | 0 | 1.00 | 0 | 63 | 4 | 58 / 4 | 775 | 19/27 | 7/11 | 5 (19/646) | 4 | 190/78/4 | 2.7→4.4 | 69/16 |
| J14 ambitious goals | 15 | 945→1376 | 0.98 | 0 | 1.00 | 0 | 62 | 2 | 20 / 1 | 562 | 7/14 | 13/14 | 7 (0/458) | 1 | 119/65/6 | 2→3.2 | 87/21 |
| J15 backlog (15 min to d120, then 60) | 15→60 | 3045→4599 | – | 0 | 1.00 | 0 | 63 | 3 | 30@15 / 0 | 1648 | 14/24 | 13/14 | 4 (2/1076) | 1 | 213/137/5 | 3.7→4.4 | 42/15 |
| J16 scattered passages + single ayahs | 20 | 1667 | 0.87 | 0 | 1.00 | 0 | 54 | 0 | 18 / 0 | – | – | – | – | – | 163/73/7 | 12.5→13.8 | 20/7 |
| J17 four tiny ayahs only | 5 | 4 | 0.02 | 0 | 1.00 | 0 | 32 | -10 | 0 | – | – | – | – | – | 0 | 1→1.1 | 0 |
| J18 Al-Baqarah–An-Nisa, keep | 20 | 1565 | 0.88 | 0 | 1.00 | 0 | 52 | 0 | 0 | – | – | – | – | – | 172/63/7 | 1.6→3.1 | 0 |
| J19 9 juz + 108:1 and 2:255 alone (watched) | 25 | 2705 | 0.88 | 0 | 1.00 | 0 | 58 | 2 | 20 / 0 | – | – | – | – | – | 205/117/5 | 3→4.4 | 0 |
| J20 whole Quran, keep | 20 | 9060 | 0.95 | 0 | 1.00 | 0 | 100 | 72 | 334@293 / 286 | – | 0/53 | – | – | – | 314/237/4 | 2.9→3.1 | 12/6 |
| J21 whole Quran, keep (app minimum) | 10 | 9060 | 0.94 | 0 | 1.00 | 0 | 240 | 210 | 482@197 / 461 | – | 0/53 | – | – | – | 321/167/11 | 2.4→3.0 | 15/8 |
| J22 beginner | 90 | 0→4095 | 0.98 | 0 | 1.00 | 0 | 60 | 0 | 0 | 4234 | 5/5 | 13/13 | 5 (0/3465) | 0 | 170/115/4 | 2.1→4.2 | 18/11 |
| J23 15 juz, goal all | 20 | 4545→4568 | 0.97 | 0 | 1.00 | 0 | 72 | 24 | 55@229 / 30 | 32 | 1/49 | – | – | 22 | 250/186/5 | 3.6→3.2 | 60/14 |

J13 (reading beside memorization) is not simulated: reading never enters `buildPlan` (CLAUDE.md: "the plan engine never sees it"). For the engine it is the same as J2.

## 4. Questions the brief asked, answered with evidence

| Question | Answer | Evidence |
|---|---|---|
| Does new work continue when review is unsustainable? | **No, it stops (CONFIRMED).** No new lines in a year at 10 juz/10 min (J10) or whole Quran/10–20 (J20, J21); 32 lines in a year for 15 juz/20 (J23). Where new work does go on while `behind > 0` (J2: 17 of 20 behind samples), no late ayah was ever left out of a day that had new work. | `probe3`: J2, J4, J3 over 365 days. "new days 344/341/202, of which a late passage was left out 0". The rule is enforced at plan.ts:2878–2887 (`lateOut` → `held`). |
| Do overloaded rotations come round? | **Yes (CONFIRMED).** `cov90 = 1.00` and `starved90 = 0` in all 25 journeys, including J21 (whole Quran at 10 min). The steady longest gap is 73 (J10), 100 (J20) and 240 (J21) days, inside scheduling-audit's `LOW_BUDGET_GAP` bounds (252 and 119). | table |
| Are strong (firm or settled) passages starved? | **No (CONFIRMED).** J8 settled max gap 43 (cap 60); settled max lateness 1–3 days in feasible journeys. | `maxGapByTier` / `maxLateByTier` in baseline.json |
| Are long surahs or partial ranges under-reviewed? | **No coverage loss (CONFIRMED).** J18: every passage of Al-Baqarah to An-Nisa was reviewed 12–48 times in the steady window, and the second halves were reviewed as much as or more than the first (Al-Baqarah 511 vs 743 passage-days). J16 (every other passage, plus 30 single ayahs): max lateness 0. **But see D1 and D2: how they are read is the problem.** | `longSurahWorst` |
| Does a tiny excluded piece's obligation persist? | **Yes (CONFIRMED).** J19 watched 108:1 and 2:255 (alone in their passages, inside a 9-juz inventory): longest age 56 days, lateness 0. J17 (four single short ayahs, 5 min): every one reviewed, lateness -10. | `watch 56(0)` |
| Budget hard limits | **Held (CONFIRMED).** 0 days over `budget + max(3, 10 %)` in 25 × 365 simulated days, including budget changes every 10 days (J11 max over 5.9 at 60 min, allowance 6). | table |
| Young material | **Held within its deadline, but thinner than the design figure under load.** Young lateness ≤ 0 in every feasible journey. The young window (16 days at every 3 days, about 5 reviews) gives a median of 4–7, but fewer than 3 young reviews for 138 of 720 learned ayahs (19 %) in J11 and 19 of 646 in J12b. That stays inside the young deadline (interval 3 + 7 slack), as `compose` allows. | `youngUnder3` |
| Recent reinforcement | Daily: 13–14 reviews in the 14 recent days of every journey recited daily. Absences take it to 0 (J9a/b, 15 ayahs with no young review at all). | table |
| Transitions recent → old | **Preserve due obligations (CONFIRMED).** Graduation lateness (days L+31..L+120) is ≤ 1 in feasible journeys, 3–4 with skips or irregular days, 21–78 only across absences and 22 in the capacity-short J23. Old ayahs of a passage that turns recent are reviewed with it every day. | `probe` (Al-Mulk), `probe2` (J7: ages up to 23 at the moment a passage turns recent, then reviewed whole by the recent task) |
| Rescue and chronic weakness | Rescue on 352 of 365 days in J7 (11 % of minutes, 165 passages, at most 5 rescues for one passage) with max lateness 4 and `cov90` 1.00. **Weak material does not starve the rest (CONFIRMED)** at these settings. In J12 (only the first task recited) rescue was planned on 252 days and never recited (always second or later), but its material was still reviewed by old review (repair lateness ≤ 3). | table |
| Backlog growth and recovery | Starting backlogs clear in 6–27 days. After a 30- or 90-day absence: 15 and 23 days. Capacity-short journeys plateau rather than grow without bound (J10 settles at about 55–65 late passages, J21 at about 460 of 556). | `lateSeries` by month (in the session log; recompute from baseline.json) |

## 5. Findings

### D1. CONFIRMED: short surahs and whole passages are dribbled out in 1–2-ayah fragments by pieces pulled forward

**What happens.** A passage pulled forward (role `overdue`, which also carries the floor's due repair and passages the walk would reach late) is sized only by what is left of the pull room. It takes any prefix, down to one ayah. The rest becomes "fresh" (recited within `FRESH_SHARE` of its interval is not asked again), so the next day's piece starts after it, and the surah is read over several days in fragments. Neither the whole-surah rule (`walkWhole`) nor `SPLIT_FROM` applies to pieces.

- plan.ts:2743 `pullRoom = min((afterRescue − extra) · pullShare, piecesLeft) + extra`: a share of the day's *older review* minutes, not of the day's free minutes.
- plan.ts:2786–2787 `room = left ≥ first ? left : …; walk(…, ids[0], room, true)`.
- plan.ts:1912–1913: inside `walk`, `worth = takes.length === 0 || …`. The first take of a walk is always worth taking, however small, so a piece whose passage is its first take accepts a one-ayah prefix.

**Fixture 1** (`probe5`, J2: 5 juz at 30 min, mixed, a feasible budget; needed minutes 18–24). Al-Inshiqaq (a SHORT_SURAH: 13.9 lines, 25 ayahs, one passage):
```
d95 "Al-Fath 11–29": fragment Al-Inshiqaq 5 (overdue)   ages [4 4 4 4 11 11 …]
d96 "Al-Hujurat":    fragment Al-Inshiqaq 6–7
d97 "Adh-Dhariyat":  fragment Al-Inshiqaq 8–9
d98 "An-Najm":       fragment Al-Inshiqaq 10
d99 "Al-Qamar":      overdue: Al-Inshiqaq 1–4 and 11–25
```
**Fixture 2** (`probe7`, stale ayahs left out with minutes to spare, so not by-design freshness):
```
J6 3 juz keep @20  d230 old "Al-Jumu'ah to Al-Munafiqun": Al-Ghashiyah 1/26 read, 25 stale left out; plan old 10.1 of 20 min
J22 beginner @90   d56  Quraysh 2/4 read, 2 stale left out; d72 Al-'Asr 2/3 read, 1 stale left out; old 7.8 of 90 min
J1 beginner @10    d95–d108 At-Takwir read as 1–9, 1–13, 1–7 (rescue), 1–6 on four days
```
**Scale.** Across the 25 journeys a fully memorized short surah was read in part on up to 87 days a year (J14: 21 surahs; J2: 73 days / 20 surahs; J22, 90 min: 18 / 11). Of the J2 cases, 43 left stale ayahs out and 30 left out only fresh ones. "Dribbled" passages (read in part on 3 or more days within 7): up to 51 a year (J12b), 69 (J21), 20 in steady J2.

**Why the tests miss it.** whole-surah.test.ts checks "the walk's own part of the run" only, and only on days `trace.old?.whole`. short-surah.test.ts covers new work only.

**Defect or capacity.** A defect against the owner's stated intent (whole-surah directive 2026-12-02): it happens with ample minutes (J6, J22).

**RECOMMENDATION.** A piece taken *before* its passage is late (role `overdue` with `late ≤ 0`, and pre-deadline pulls) is taken whole or not at all, as `walk` already treats `early` passages (plan.ts:1906–1910), and a short surah is never cut by a piece unless the surah alone exceeds the room. Material already late may still be split, but at a passage boundary or ≥ `SPLIT_FROM`. Check against `npm run test:long`: pulled pieces feed the deadline guarantees, so a whole-only rule can push lateness; measure with this harness (maxLate, lateAyahDays). **DECISION FOR OWNER:** whether due repair (the floor, REPAIR_FLOOR) may still be split when the whole does not fit.

### D2. CONFIRMED: review gets more fragmented month by month

Stretches per old-review task, month 1 → month 12: J2 2.1 → 4.3, J4 2.5 → 4.5, J18 1.6 → 3.1 (4.0 in month 13), J1b 1 → 5.7 (month 12 only), J5 4.7 → 7.6 (month 13). One- or two-ayah review ranges that are not a whole surah appear in 95 of 365 old tasks in J2 and 116 in J7.

SUSPECTED cause, consistent with D1: per-ayah review dates become staggered by partial pieces, and `ayahsOf(p, …)` then skips the fresh ayahs (FRESH_SHARE, plan.ts:633), so later pieces are partial again. That is a feedback loop.

This matches the owner's "fragmented review assignments". **RECOMMENDATION:** fix D1 first and re-measure. Target in §6.

### D3. CONFIRMED: an old-review task's title (and so the History log row) names only the walk's piece

plan.ts:2923: `title: run.takes.length || pieces.length === 1 ? pieces[0].title : titleOfRanges(ranges)`. recitation.ts:167 writes `task.title` into the log. Today's card uses `placeParts(ranges)`, which is correct.

`probe4` (J18, Al-Baqarah to An-Nisa kept at 20): **25 of 60 old tasks** were titled differently from their ranges, e.g.
```
d21 title "An-Nisa 105–176" | ranges = "Al-Baqarah 282–283, Ali 'Imran 1–9 and An-Nisa 105–176"
d12 title "Al-Baqarah 148–182" | ranges = "Al-Baqarah 8–20, 30–39 and 148–182"
```
Also J6 d230: "Al-Jumu'ah to Al-Munafiqun" carried Al-Ghashiyah 1.

Impact: History rows, History search by surah (`lib/history-search` reads titles) and "Open in Mushaf" (`placeOfTitle`) do not see the pulled pieces. This breaks brief §29 "display matches ranges". **RECOMMENDATION:** log the title of all ranges (`titleOfRanges(ranges)` / `spanTitle`), or keep the run title for the card and write the full title to the log. **DECISION FOR OWNER** on wording. Hand to the labels / cross-feature investigator.

### Capacity limits (not defects; said honestly by the app)

J10, J20, J21, J23: lateness grows to a plateau, new work is held, rotations still come round. 15 juz at 20 min: late 24 days at most. Whole Quran at 10: 210. The app reports overloaded on every sample (53/53). After absences (J9a/b), lateness of 33 and 98 days clears 15–23 days after return.

### SUSPECTED / observations

- **S1. Young reinforcement thins under changing budgets or days** (J11: 19 % of learned ayahs got fewer than 3 of the about 5 young reviews), always inside the young deadline. Product question: is "every 3 days" a target or a ceiling? **DECISION FOR OWNER.**
- **S2. Beginners are "overloaded" every week** (J1 at 10 min: 53/53 samples, needed 35) only because the whole-Quran goal is never projected to finish (`minutesNeeded` → the end, M1 decision). The only consequence is the label; new work continues. This may read oddly to a beginner. **DECISION FOR OWNER** (already decided in M1; flagged for usability).
- **S3. Repeated partial completion (J12, only the first task).** No new line in a year, and rescue planned 252 times but never recited, because old review is always first. Coverage still holds. This is by design (review first), but the reciter is never told that the featured task alone never reaches new work. Hand to usability.
- `planStatus().behind` counts young passages (`behindCount` skips only `p.recent`, plan.ts:3233–3239) while compose's `old` excludes young (plan.ts:2531). The two could disagree about a young passage past its 10-day deadline. Not observed in these runs (young lateness ≤ 0); noted for the contracts work.

## 6. Proposed measurable guarantees (thresholds from the baselines above)

Feasible means budget ≥ `planStatus().neededMinutes` at the start, daily or near-daily attendance, and patterns solid, mixed or skips.

| # | Guarantee | Scope | Threshold | Baseline |
|---|---|---|---|---|
| G1 | Budget hard limit | all | 0 days over `budget + dayAllowance` without `longAyah` | 0 in 25 × 365 |
| G2 | Coverage | all, including overloaded | `cov90 = 1`, `starved90 = 0` from day 120 | 1.00 / 0 everywhere |
| G3 | Max gap | feasible | steady max gap ≤ 60 + 7 days (settled cap + slack) | 46–63 |
| G4 | Lateness | feasible, mixed or solid | max lateness ≤ 3 days, late-ayah-days (> 3) = 0 | 0–2 (J5 at 60: 4 / 13, investigate) |
| G5 | Catch-up rule | all | no day plans a non-relearn new task while a past-deadline ayah is left out | 0 / 887 new days (probe3) |
| G6 | No new work when keep is unsustainable | `keepingShort ∧ behind = 0` | new lines = 0 on those days | 0 |
| G7 | Recent reinforcement | days recited | every learned ayah reviewed on ≥ (recited days in L+1..L+14) − 1 | 13/14 |
| G8 | Young | feasible, daily | young lateness ≤ 0. Proposed after S1: ≥ 3 young reviews for ≥ 95 % of ayahs | u3 = 0 in J1, J2, J14, J22 |
| G9 | Graduation | feasible | lateness in days L+31..L+120 ≤ 3 | ≤ 1 |
| G10 | Trifles persist | all | watched isolated ayahs: lateness ≤ 0 | 0 |
| G11 | Whole short surahs (new, fails today) | all | 0 days a fully memorized short surah is read in part by any review piece, unless the surah alone exceeds the day's review room | 12–87 days a year (fails) |
| G12 | Fragment growth (new, fails today) | feasible | stretches per old task in month 12 ≤ 1.25 × month 2; tiny ranges ≤ 0.1 per task | 1.7–2× growth, 0.26/task in J2 (fails) |
| G13 | Titles match ranges (new, fails today) | all | `titleOfRanges(task.ranges)` is what the log records | 25/60 mismatched in J18 (fails) |
| G14 | Rescue never starves the rest | J7-like | `cov90 = 1` and maxLate ≤ 4 with rescue on most days | holds |
| G15 | Capacity honesty | overloaded | `planStatus().overloaded` on every sample where maxLate > 3 | 53/53 in J10, J20, J21 |

G11–G13 are the acceptance criteria for fixes to D1–D3. G1–G10, G14 and G15 are regression bounds the current engine already meets.

## 7. Limits of this work

- Ratings are a fixed hash pattern, not a memory model, so retention effects are approximate.
- Goals are not settled by `simulate` (`settleGoals` is not called), so J14 measures order and load, not goal completion.
- The reading journey was not simulated (the engine never reads it).
- Only America/New_York.
- No screens were looked at. D3's effect on History is inferred from the code path (recitation.ts:167), not seen on a device.
- Lateness uses walk.test's generous-deadline convention, so very short-lived tier changes can hide a day or two of lateness.
