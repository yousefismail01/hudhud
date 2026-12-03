# Old / recent review shape: fragmentation, skipped portions, progression (brief §9, §10, §11, §31)

Investigator: shape. Code at 666390b (worktree agent-a116c9a6fd91d61ef). Nothing under `src/` was changed. Every result below comes from a test I ran; the tests live only in my worktree and are copied to `shape/tests/` (not committed).

## 0. Method and artefacts

- **Harness**: `shape/tests/zz-audit-shape-sim.test.ts`. It runs `testing-sim.simulate` (the plan day by day as the store runs it, attendance included) for 8 profiles × budgets × patterns, 83 runs of 150 to 365 days, and measures every day's planned `old`, `recent` and `rescue` tasks against the snapshot and passage outlook the plan was built from. Run it with `npm test -- src/lib/zz-audit-shape-sim.test.ts` (about 14 s).
- **Outputs** (all under `.../scratchpad/engine-audit/shape/`):
  - `metrics.json` and `table_all.md`: one row per run.
  - `dump_<profile>_<min>_<pattern>.txt`: metrics, examples of each defect, then **every day's plan** in a form you can read like a reciter would. A day line looks like this: `walk=<saved position> | OLD <min> [role(+cont) min ranges] ... -> resume | REC ... | RESC ... | NEW ...`.
  - `tools/hist.py <dump> <surah>`: every day a surah appears. "OLD:x:y" alone is usually the resume pointer.
- **Fixtures**: `fixtures/*.json` hold the exact day state (snapshot rows, settings, agenda, time) extracted from the runs. `tests/zz-audit-shape-fixtures.test.ts` replays each one through `buildPlan` alone and asserts the defect. Its output is in `replay.txt`. All 16 pass, which means every defect still reproduces.
- **Other probes**: `zz-audit-shape-attend.test.ts` writes `attendance.txt`. `zz-audit-shape-late.test.ts` writes `late_*.txt`. `zz-audit-shape-probe*.test.ts` are probes.
- **Profiles**:
  - `amma`: `mixedStart(30,30)`, keep.
  - `j29-30`: keep.
  - `five-nonconsec`: Juz 1, 5, 12, 20, 30 with mixed strengths, keep.
  - `whole`: `mixedStart(1,30)`, keep.
  - `baqarah-half+amma`: 2:1–141 plus Juz 30.
  - `gaps-in-surahs`: Al-Baqarah 1–20, 40–80, 142–176, 255–286; Ali 'Imran 1–30, 100–120; Al-Kahf 1–10, 101–110; Ya-Sin; Al-Mulk.
  - `growing-from-amma`: Juz 30 known, goal all, 365 days.
  - `growing-from-zero`: 365 days.
  - Budgets run: 10 / 20 / 30 / 45 / 60 / 90. Patterns: solid / mixed / skips / partial.
- **Caveat that matters**: the simulator rates a whole task with **one** rating (mixed: 70% solid, 20% shaky, 10% forgot). The app lets the reciter rate parts. Repair cycling, and so the number of pulled pieces, is therefore probably **higher** in mixed and skips than in real use. Solid runs are unaffected.

## 1. Baseline metrics (selection; the full table is `table_all.md`)

How to read the columns:

- `oMin`: mean planned old minutes.
- `old<1m`: old tasks under 1 minute.
- `pcs` / `pcsMax`: pieces per old task.
- `allWhole%`: old tasks in which every surah touched is covered in full (all its memorized old-review ayahs).
- `walkMode%`: days whose run fell back from `walkWhole` to passage-by-passage `walk`.
- `splitFits`: surahs partly read although the whole surah costs no more than the task's minutes.
- `shortCut`: a short surah (lib/heart `SHORT_SURAHS`) partly read in a review task.
- `surah2pcs`: one surah in two or more pieces of one old task.
- `reversed`: of those, a later piece starts earlier in the surah.
- `1ayahPc`: pieces of a single ayah.
- `tails`: a review task stops inside a passage leaving 1 or 2 owned ayahs.
- `rescCut`: rescue takes only a prefix of its passage.
- `maxAge`: the most days any memorized old-review ayah went unreviewed.

| profile | min | pat | oMin | old<1m | pcs | pcsMax | allWhole% | walkMode% | splitFits | shortCut | surah2pcs | reversed | 1ayahPc | tails | rescCut | maxAge |
|-|-|-|-|-|-|-|-|-|-|-|-|-|-|-|-|-|
| amma | 20 | solid | 1.9 | **30/139** | 1 | 1 | 100 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 35 |
| amma | 20 | mixed | 4.3 | 2 | 1.36 | 4 | 89.5 | 0 | 17 | 23 | 0 | 0 | 2 | 13 | 9 | 33 |
| j29-30 | 10 | skips | 7.3 | 0 | 2.04 | 4 | 47.5 | 11.7 | 176 | 30 | 2 | 2 | 3 | 10 | 1 | 49 |
| j29-30 | 30 | mixed | 8.0 | 0 | 1.75 | 4 | 68.2 | 0 | 79 | 9 | 0 | 0 | 4 | 5 | 4 | 42 |
| five-nonconsec | 30 | solid | 8.3 | 2 | 1.02 | 3 | 29.8 | 1.7 | 3 | 3 | 0 | 0 | 1 | 1 | 0 | 38 |
| five-nonconsec | 30 | mixed | 19.4 | 0 | 2.48 | 4 | 8.3 | 1.7 | 59 | 7 | 57 | 9 | 7 | 14 | 0 | 44 |
| five-nonconsec | 20 | skips | 16.6 | 0 | 2.69 | 4 | 3.9 | 20.6 | 112 | 27 | 60 | 18 | 10 | 26 | 0 | 61 |
| whole | 30 | solid | 27.8 | 0 | 2.35 | 8 | 23.3 | **58** | 259 | 0 | 13 | 4 | 19 | 32 | 0 | 77 |
| whole | 45 | skips | 42.1 | 0 | 3.95 | 8 | 0 | **100** | 629 | 11 | 35 | 18 | 36 | 71 | 0 | 78 |
| whole | 60 | mixed | 53.3 | 0 | 3.51 | 7 | 4 | 27.3 | 455 | 2 | 44 | 14 | 5 | 18 | 0 | 62 |
| whole | 90 | solid | 47.6 | 0 | 1.2 | 5 | 79.3 | 9.3 | 99 | 0 | 2 | 2 | 1 | 7 | 0 | 56 |
| baqarah-half+amma | 10 | skips | 7.4 | 0 | 2.02 | 4 | 20 | 8.3 | 66 | **63** | 28 | 10 | 11 | 31 | 5 | 51 |
| gaps-in-surahs | 20 | solid | 3.6 | 7 | 1.02 | 3 | 10.6 | 2.5 | 6 | 0 | 1 | 0 | 0 | 2 | 0 | 39 |
| gaps-in-surahs | 10 | mixed | 6.5 | 0 | 1.87 | 4 | 3.3 | 6.1 | 10 | 0 | 61 | 22 | 24 | 42 | 10 | 40 |
| growing-from-amma | 20 | mixed | 4.8 | 6 | 2.12 | 4 | 31.4 | 14.4 | 347 | **123** | 4 | 3 | 40 | 60 | 40 | 61 |
| growing-from-amma | 45 | solid | 7.4 | 1 | 1.05 | 3 | 94.4 | 0 | 15 | 0 | 0 | 0 | 0 | 0 | 0 | 41 |
| growing-from-amma | 45 | mixed | 9.4 | 3 | 2.4 | 4 | 36.2 | 9.5 | 392 | 38 | 16 | 6 | 29 | 37 | 7 | 61 |
| growing-from-zero | 60 | mixed | 11.8 | 0 | 2.39 | 6 | 41 | 7.9 | 376 | 25 | 9 | 4 | 13 | 23 | 2 | 61 |

**Who splits surahs**: of the old tasks that touched a surah only partly, how many did it in the run, in pulled pieces only, or in both. Source: `splitByRun/Pull/Both` in `metrics.json`.

- **Juz-sized inventories, mixed**: almost all from pulled pieces. For example, growing-from-amma 45 mixed: run 78, pulled 381, both 2. amma 20 mixed: run 0, pulled 17.
- **Long-surah inventories, solid**: almost all from the run (for example five-nonconsec 30 solid: run 127, pulled 1). Those are mostly legitimate passage-boundary divisions of surahs longer than a day (Al-Baqarah, An-Nisa', Hud).

**Read across the table:**

1. **Solid runs are clean in shape.** There are no short-surah cuts, reversed pieces, one-ayah pieces or tails, and whole-surah tasks are at 94–100% on juz-sized inventories.
2. **Fragmentation appears as soon as ratings vary.** It comes from pulled pieces (overdue and repair-due), rescue and the passage-mode fallback, not from `walkWhole`'s run.
3. **The keep reciter's solid days have their own fragmentation.** Old review becomes scattered, under-a-minute days (§2 D6).
4. **Coverage is not lost in feasible configurations.** `maxAge` stays at or under 62 days (the settled cap is 60) everywhere except the infeasible whole-Quran-at-30/45 runs (77–96). The "skipped portions" are therefore re-ordered and fragmented, not dropped (see §4).

## 2. Confirmed defects

Each item gives its fixture under `fixtures/` (replayed by `zz-audit-shape-fixtures.test.ts`), the actual output (`replay.txt`), and the root cause with file and line.

### D1 CONFIRMED: pulled (overdue or repair-due) pieces cut short surahs at an ayah, including down to one or two ayahs

**Fixture `growing-from-amma_30_mixed_D73`** (budget 30). Actual output:
```
old: 7.73m «An-Nasr to Al-Ikhlas and An-Nas, then Al-Mulk» [run 5.17m 110:1-112:4,114:1-114:6,67:1-67:30] [overdue 2.28m 82:1-82:19] [overdue+cont 0.27m 85:1-85:2]
rescue: 2.78m 84:1-84:25
F1 Al-Buruj ayahs in today's review: 2 of 22; short surah: true
```
The next day (dump D074) has `RESC 85:3-85:22`. Al-Buruj, a one-passage short surah, is read as 2 ayahs in old review, then as the other 20 in a rescue task the next day.

**Fixture `..._D25`**: `[overdue+cont 3.32m 103:1-109:3]`, then D026 `[overdue 0.6m 109:4-110:3]`. Al-Kafirun is split 1–3 / 4–6.

**Counts (`shortCut`)**: 0 in every solid run. In mixed and skips runs: 3–63 on keep profiles and 25–128 on growing profiles.

There are also many other cuts of the same kind: `[overdue 0.1m 74:56]` (growing 45 mixed D145, one ayah, 6 seconds) and `[overdue+cont 0.33m 64:1]` (D229).

**Root cause**:

- The overdue loop builds each piece with `walk(byNumber, ayahsOf, joins, ids[0], room, true)` (plan.ts:2786-2787). `room` is `pullRoom - used`, whatever is left of PULL_SHARE.
- `walk` then takes `prefix(...)` of the first passage that does not fit (plan.ts:1912-1918).
- For a piece's first passage, `worth` is always true (`takes.length === 0`), so any prefix is taken, however small.
- Returned pieces do the same (plan.ts:2747). So does rescue: `prefix(ids, ..., oldLeft * PULL_SHARE, true)` (plan.ts:2600).
- No rule in the review path protects short surahs. The "a short surah is never cut" rule (SHORT_OVER_MAX, plan.ts:547-566) exists only in `nextPortion` for new work.
- `walkWhole` divides only at passages. That rule covers the run only (plan.ts:2073-2099), not pulled pieces.

### D2 CONFIRMED: one surah in two pieces of one day, later ayahs first, then continued over the following days

**Fixture `growing-from-amma_45_mixed_D132`**:
```
old: 11.06m «At-Tahrim and Al-Qalam» [run 6.52m 66:1-66:12,68:1-68:52] [overdue 2.63m 59:18-59:24] [overdue 1.17m 76:23-76:31] [overdue+cont 0.75m 59:1]
```
Al-Hashr 18–24 is read, then Al-Insan 23–31, then Al-Hashr 1. The history of surah 59 (`tools/hist.py`) then goes D133 `59:2-9`, D135 `59:11-17`, D141 `59:18-24`, D143 `59:1-3`, D144 `59:4-24`. That is one surah in **7 fragments over 12 days**, 59:4 read on two consecutive days, and 59:10 left out of D133's piece and D135's.

**Fixture `..._D229`**: `[overdue+cont 4.40m 64:13-65:4] [overdue+cont 0.33m 64:1]`. At-Taghabun is read 13 onward first, then ayah 1. D227 had read 64:11-12.

**Counts**: `surah2pcs` reaches 66 of 180 old days (gaps-in-surahs 20 skips) and `reversed` reaches 23. Both are 0 or near 0 in solid runs.

**Root cause**:

- Candidates are sorted by lateness, then by passage number (plan.ts:2742). Each candidate passage starts its own piece (plan.ts:2777-2806).
- The piece then reads on through *following* passages only (`walk(..., contiguous=true)`), never back to earlier owed passages of the same surah.
- `joinSegments` (plan.ts:2158-2180) merges only pieces where one ends exactly at the ayah before the next begins. Same-surah pieces separated by a gap, or listed in reverse, are never re-ordered or merged.
- `MAX_OVERDUE_PIECES` (3, plan.ts:638) does not bound late pieces (plan.ts:2780). Up to 8 pieces a day were observed (`pcsMax`, whole 30/45).

### D3 CONFIRMED: tails. A passage is read except its last one or two ayahs, which then wait days or weeks

**Fixture `j29-30_10_skips_D142`** (budget 10):
```
old: 9.94m «Al-Mulk 15 to Al-Qalam 51» [run+cont 5.04m 67:15-68:51] ... resume=68:52   (trace.whole=false)
```
The next day the saved walk is 68:52, but after D142's solid recitation the passage 68:34–52 reads as **settled** (interval 37, due 2027-04-24), so it rests. The probe prints: `walk 68:52 passage 499 ... tier settled int 37 ... age 68:52 21 age 68:51 1 ... stepped:[499]`. The run starts at Al-Haqqah instead, and Al-Qalam 52 is next read on D155, 33 days after its previous reading (D122).

**Counts**: `tails` reaches 81 (whole 30 skips) and 60 (growing 20 mixed); `rescCut` reaches 40.

**Root cause**:

- The run's passage-by-passage `walk` keeps a prefix whenever at least SPLIT_FROM (0.5) of the passage fits (plan.ts:1912-1919, SPLIT_FROM plan.ts:587). Nothing finishes a remainder that costs a few seconds.
- The resume point (`agenda.walk`) is then ignored as soon as the passage's tier, which comes from the average recorded strength (plan.ts:925-934, 949), changes because of the head that was just read.
- The walk honours where it stands only for eligible passages (plan.ts:1865-1872).

**Severity**: not a loss (the settled deadline is 60 days), but the continuation point stops meaning anything.

### D4 CONFIRMED: any late passage anywhere switches the whole day's run from whole surahs to passage-by-passage

`keepWhole = !tight && !old.some(p => ... ageOf(p) > deadlineOf(p))` (plan.ts:2570). One late passage in Juz 1 therefore makes the Juz 30 run cut surahs at ayahs (D3's mechanism).

**Evidence**:

- `walkMode%`: whole 30 solid 58%; whole 45 skips 100%; five-nonconsec 20 skips 20.6%; growing 45 skips 18.6%; j29-30 10 skips 11.7%.
- Example: baqarah-half+amma 10 skips, consecutive runs. D25 `84:1-84:5`, D27 `84:6-88:13`, D28 `88:14-92:11`, D29 `92:12-92:21`. Juz 30 is read as a stream that starts mid-surah every day.

The doc comment (plan.ts:2568-2569) says this is deliberate, so that "every minute goes where it is most needed". The cost to the shape is measured above. Whether lateness rises if `walkWhole` is kept is **not measured**: it needs a code change and `npm run test:long`.

### D5 CONFIRMED: keep reciters with mostly firm or settled material get scattered, tiny old-review days, and the order looks random

**Fixture `amma_20_solid_D22`**: `old: 7.33m «An-Nazi'at to An-Nasr, in parts» [run 79:1-79:46,83:1-83:36,88:1-88:26,100:1-100:11,105:1-105:5,110:1-110:3]`. That is six non-adjacent surahs in one day.

Days 42–59 of `dump_amma_20_solid.txt`, one to four non-adjacent surahs a day, each day 0.9–3.6 minutes on a 20-minute budget:
```
D042 «Al-'Adiyat, Al-Fil and An-Nasr» 1.7m      D051 «Al-A'la» 0.9m
D047 «Al-Kawthar and Al-Falaq, then At-Tariq»   D057 walk=90:1 → «Al-Qadr and At-Takathur» resume 80:1
D058 «'Abasa» resume 90:1                         D059 «Al-Balad» resume 107:1
```
Days 2–21 and 33–41 have no old review at all. `old<1m` counts 30–45 old tasks under a minute per 140 days (amma solid).

**Fixture `gaps-in-surahs_20_solid_D55`**: `old: 1.00m «Al-Baqarah 164–167»`. The day total is 1.00 of 20 minutes. Days 54–56 are Al-Baqarah 153–163 (1.7m), 164–167 (1.0m) and 168–176 (2.0m).

**Root cause** (three rules together):

1. **Separate due days.** Every passage gets its own due day, nudged by a fixed ±15% (INTERVAL_SPREAD, plan.ts:699-703; passageInterval plan.ts:1003; plan.ts:1656-1657). Firm and settled passages rest until that day (plan.ts:1677-1679).
2. **A short lap.** The lap rule takes a resting passage only if it is due before the walk comes back (plan.ts:2547-2549). The lap is short (3–5 days in these fixtures, `trace.lap`), because `lapDays` counts only non-resting minutes, or minutes due within a cycle, over a small `perDay` (plan.ts:2348-2359). The walk therefore degenerates into "what is due today".
3. **A small day limit.** The day's old minutes are the cycle's average share plus backlog (plan.ts:2538-2540). The allowance to finish a surah is capped at `dayAllowance` (plan.ts:2575), and the "divided at its passages" branch does not use the allowance at all (plan.ts:2073-2099). A keep reciter's unused budget is therefore never used to finish the surah in hand.

`walkWhole` groups only inside one surah (plan.ts:2012-2043). Neighbouring one-passage short surahs are never grouped.

**C3 shows the run does not grow with the budget.** For gaps-in-surahs D55, the run is `2:164-2:167 (1.0m)` at every budget from 5 to 90 minutes. For amma D24 it is the same 2.8 minutes from 9 to 90.

### D6 CONFIRMED: the recent (sabqi) task has holes inside a surah, even with every rating solid

Recent tasks covering a surah in two or more stretches while the gap is memorized:

- 114 of 364 days (growing-from-amma 45 solid);
- 155 of 364 days (growing-from-zero 60 solid);
- 4–112 days in the other growing runs.

Examples: `REC 58:1-58:6,58:14-59:5` (Al-Mujadila 7–13 missing), `REC 54:1-54:22,54:41-54:55,55:46-57:9`.

**Root cause**: young passages (14–30 days old) join the recent task only on their own due day (`p.young && isDueOn(p.dueDay, now)`, plan.ts:2486). Each young passage's due day comes from its own last review and its jittered `youngEvery` interval (plan.ts:1003, 1656-1657). Passages of one surah therefore come and go on different days.

### D7 CONFIRMED (cross-area, attendance): a set day with nothing planned counts as a missed day, and feeds back into the cycle

- The store builds attendance from log days only (store.tsx:793-795), and simulate mirrors it.
- A keep reciter whose material is all resting gets empty plans for weeks: amma solid has 34–43 empty days in 180.
- The share falls to the 0.2 floor (`attendance.txt`: `min share 0.20`).
- `scheduleOf` then finds the cycle for 1.4 active days a week (plan.ts:1653). On the `amma_20_solid_D24` fixture (`attendance 0.2`) the plan is **empty at budgets of 5 to 8 minutes** and 2.8 minutes at 9 or more. With the same state and `attendance` removed, it is 0.9 minutes at 5 and 8 (probe2 output).
- Measured long-run effect: small. Empty days 34 vs 31 and max age 36 vs 34 (amma at 10, with and without attendance). The rule is wrong in kind: the reciter missed nothing.

### D8 CONFIRMED (shape of the card; display not audited further): the old task's title names only the run

`title: run.takes.length || pieces.length === 1 ? pieces[0].title : ...` (plan.ts:2923). D132's card says «At-Tahrim and Al-Qalam» while the task also holds Al-Hashr 18–24, Al-Insan 23–31 and Al-Hashr 1. Today's card uses `placeParts(task.ranges)` ("and N more stretches", labels.ts:82), so the card itself is honest. The title stored in History and the log is the run's name alone.

## 3. Suspected, or observed without a root cause

- **S1 SUSPECTED. A passage read in part takes one tier from a mix of fresh and stale ayahs.** Passage tier and interval come from the average of all its ayahs' strengths (plan.ts:925-934), but `reviewedAt` comes from the oldest ayah (plan.ts:913, 935).
  - After a head is rated weak, the stale tail instantly becomes "late" under the repair deadline. `late_growing-from-amma_45_mixed.txt` D310: `72:11 over=46 tier=repair int=7 passageAges=[1×10, 60×9]`; the tail was within the settled cap the day before.
  - After a head is rated solid, the tail can be pushed back to the settled interval (D3).
  - So my `lateAyahDays45+` column overstates true lateness. Use `maxAge` instead.
- **S2 OBSERVED. Rapid repeats.** Ayahs recited in old review twice within 3 days: 300–1,370 per mixed run, 0 in solid. Most of this is repair cycling (repair interval 0.5×cycle; with cycle 7 that is 3–4 days and FRESH 1 day; plan.ts:681, 633). The whole-task rating of the simulator inflates it. `walkWhole` reading through recently recited ayahs inside an entered surah is by design (plan.ts:1943-1947). Not claimed as a defect.
- **S3 OBSERVED, not root-caused.** C3 on `j29-30_10_skips_D142`: at 5 minutes the run starts at 68:1 although `agenda.walk` is 67:15 (Al-Mulk 15–30 is not in the day). At 10 minutes or more it starts at 67:15.
- **S4 OBSERVED. Rescue is recited last of the day.** KIND_ORDER is old, recent, new, rescue (plan.ts:3461). It also splits a surah with old review across days (D1's Al-Buruj: old 85:1–2, then rescue 85:3–22 the next day).
- **NOT CONFIRMED. A systematic "beginning reviewed, end neglected" bias.** Per-surah first-half versus second-half old-review counts differ in both directions (`-- skew:` sections; for example whole 45 mixed Al-Baqarah first half 3.3, second half 8.2), driven by where repair landed. No end of a surah went unreviewed in a feasible run (`maxAge` at or under 62 days).

## 4. Continuity semantics (executed)

- **Stop part-way (stoppedTask, stopped.ts:199): CONFIRMED correct.** On fixture D132, stop after 66:7 gives `agenda.walk 66:8`, and tomorrow's run is `66:8-66:12,68:1-69:52`. A stop after a pulled piece leaves the walk at the planned resume (69:1). Pulled material not recited stays due under its own schedule.
- **Skipping old review: the position is kept.** Dump j29-30 10 skips D102 `SKIP old`, then D103 `walk=76:1`, the same position.
- **Budget change: the run begins where the walk stands (C3) on 3 of 4 fixtures at every budget.** The exception is S3. Only the length changes.
- **Not preserved: the continuation of a passage left with a tail (D3).** Its resume point is skipped when the passage's tier changes.
- **Not preserved in one sense: across a day with something late (D4).** The next day's run may start mid-surah because the previous day's passage-mode run cut there.

## 5. Recommendations (minimal, each tied to a defect; none applied)

1. **R1 (D1, D2). Make pulled pieces surah-aware, built the way `walkWhole` builds the run.** When a passage of surah S is pulled:
   - extend the piece over S's other owed passages, in reading order;
   - merge or sort same-surah pieces into mushaf order within the day;
   - never prefix-cut a short surah: take it whole (late material already has `lateRoom` / `spare`) or leave it whole for tomorrow.

   Acceptance: `shortCut`, `reversed` and `surah2pcs` = 0, while `maxAge` and the long suites' lateness stay at their current figures.
2. **R2 (D3). Tail rule.** In `walk` / `prefix` for review (run, pulls, rescue), when the remainder of a passage after the fit costs no more than `dayAllowance` (or about 3 lines), take it. Acceptance: `tails` = 0 and `rescCut` falls, with the per-day budget guarantee (walk.test) intact.
3. **R3 (D4). Narrow `keepWhole`.** Keep whole surahs on days with late material, and drop them only when overloaded (`tight`). Late passages are already paid by pulls and `lateRoom`. This needs `npm run test:long` as the gate: the comment at plan.ts:2568 claims lateness benefits, unmeasured here. Acceptance: `walkMode%` at or near 0 outside overloaded days, with no regression in the long suites.
4. **R4 (D5): DECISION FOR OWNER.** For resting material, should old review come round as a contiguous cycle (traditional manzil: a fixed portion a day in mushaf order) rather than per-passage due days? Minimal options, in increasing scope:
   - (a) compute the interval nudge per surah or per hizb instead of per passage, so neighbours come due together;
   - (b) let the run read on through resting passages within the lap while the day has room, and for a reciter with no new work let the budget, not the cycle share, bound the day;
   - (c) set a minimum old-review size (for example group until 3–5 minutes or a hizb end) and let small due sets wait, as the trifle rule already does at 0.1 minutes (plan.ts:640-663).

   Baselines to beat: `old<1m` 30–45 per 140 days; a mean of 1.7 ranges per old task on Juz 30.
5. **R5 (D6).** Give a surah's young passages one due phase (for example from the surah's oldest young review), so the recent task covers whole stretches. Acceptance: no recent task with a memorized gap inside a surah.
6. **R6 (D7).** Count a set day whose plan was empty as attended, or leave it out of the window, in `attendanceOf`'s input (store.tsx:793-795; mirror it in `testing-sim`).
7. **R7 (D8): minor.** An old task's stored title should name everything it holds (`titleOfRanges(ranges)`) when it has more than one piece.

## 6. Proposed permanent metrics and thresholds (from these baselines)

Run them over the profile × budget × pattern grid above, in a `describeLong` suite:

| metric | definition | baseline now | proposed threshold |
|-|-|-|-|
| shortCut | a review task reads part of a short surah | 0 solid; up to 128 mixed | 0, unless the short surah alone exceeds the day's old-review minutes |
| reversed / surah2pcs | one surah in two or more pieces of a task / later ayahs first | up to 23 / 66 | 0 / 0 |
| tails | a passage left with 2 or fewer owned ayahs (run, pulls, rescue) | up to 81 | 0 when the remainder costs no more than the allowance |
| 1ayahPc | single-ayah pieces | up to 40 | 0 unless that ayah is longer than the day's limit |
| splitFits | a surah partly read though it fits the task's minutes | 0 solid juz runs; up to 677 | 0 on juz-sized inventories; report on the whole Quran |
| walkMode% | days on passage-by-passage walk | up to 100 | 0 unless overloaded |
| recent holes | a recent task with a memorized gap inside a surah | up to 43% of days, solid | 0 |
| old<1m | old tasks under a minute | 30–45 per 140 days (amma solid) | owner's decision (R4) |
| maxAge | days since last review of any memorized old-review ayah | at or under 62 when feasible; 77–96 whole at 30/45 | at or under 60 + DEADLINE_SLACK_DAYS when not overloaded (holds today: keep it) |
| empty set days counted missed | attendance input | 34–43 in 180 days (amma solid) | 0 |

These belong beside `whole-surah.test.ts`, which already asserts its own whole-surah properties on three profiles. Its `watch` passes; my harness adds pulled pieces, rescue, recent and the keep profiles, which it does not inspect.

## 7. Not done or not seen

- The UI was not examined beyond `placeParts` (labels.ts:82).
- No device runs.
- No checks or assigned pieces, and no returned asides, were exercised.
- `npm run test:long` was not run: no engine change was made.
- Rating parts ("Which parts?") is not simulated. Mixed and skips figures are therefore upper bounds for pulled-piece activity.
