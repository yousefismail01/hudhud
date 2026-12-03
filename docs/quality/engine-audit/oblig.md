# Obligations, classification, precedence and overlap (brief §3, §5–8, §28)

Investigator: oblig. Code at `666390b`. Planning only: no file under `src/` was changed. Temporary tests (in my worktree only, never committed) and the generator are copied to `scratchpad/engine-audit/oblig/`:

- `zz-audit-oblig-gen.ts`: seeded generator (mulberry32) of valid inventories (1 to 12 blocks: whole juz, whole or partial surahs biased to Juz 30; strengths 0.3 to 1; reviewed 0 to 70 days ago; 35% learned 0 to 35 days ago; sometimes relearning (state Memorizing) and retry (NotStarted with a try)), settings (5 to 120 min, focus, direction, goal, random set days with today on, speeds) and agendas (dated goal, assigned review and memorization, a review aside, a stored walk position).
- `zz-audit-oblig-overlap.test.ts`: property checks (fresh build; recite each task in turn and rebuild; Do more after the day).
- `zz-audit-oblig-multiday.test.ts`: `simulate` over 80 seeds x 45 days with the four patterns, plus a rebuild after every skip.
- `zz-audit-oblig-fixtures.test.ts`: one executable fixture per confirmed finding (F1 to F6, F2c).
- `zz-audit-oblig-debug.test.ts`: prints a seed's plans step by step (`SEEDS=… MODE=rebuild|extra`).

Run from a worktree with `node_modules` linked: `npx jest src/lib/zz-audit-oblig-fixtures.test.ts`. All outputs quoted below are real outputs of those runs.

---

## 1. Lifecycle map, with the authoritative source at each stage

| Stage | Authoritative source | Notes |
|---|---|---|
| Quran data | `src/data/quran.ts` (ayah ids, `passageRange`, `passageOfAyah`, `AYAH_LINES`) | The passage (ruku') is the unit of scheduling; ayah is the unit of state. |
| Memorized coverage, retention state | `Snapshot` typed arrays (`state`, `strength`, `reviewedAt`, `memorizedAt`) built from `ayah_progress` (`lib/snapshot.ts`) | Per ayah. The only persisted retention state. |
| What is held out today | `masksOf(agenda, now)` → `buildMasks` (plan.ts:473): review mask = by heart items + review asides that hold; memorize mask = memorize asides; goal mask; goals order; later | Memoised per agenda object and day. |
| Survey (per passage aggregate) | `surveyOf` (plan.ts:528) | Per passage: mean effective strength of memorized ayahs (masked ones left out), mean recorded strength, **oldest** `reviewedAt`, newest `memorizedAt` → `recent` (<14 d), `young` (14–29 d), `softened`, minutes, share. Plus `freshLines`, `relearnLines`. |
| Classification (tier) | `tierOf` (plan.ts:610) | recent → repair (effective < 0.65) → settled (recorded ≥ 0.99) → firm (≥ 0.93) → standard. Young is a flag on an old tier. Derived every time; nothing persisted. |
| Interval, due day | `scheduleOf` (plan.ts:1646) → `passageInterval` / `softenedInterval`, `dueDayOf`; recent: next active day after last review | The one place (CLAUDE.md invariant). By-heart checks: `checkDayOf` (lib/heart). |
| Workload split | `loadOf` + `allocate` (plan.ts:1208, 1255) → cycle, `oldMinutes`, `reviewMinutes`, `slowed`, `overloaded`, levers | Attendance lengthens the cycle (plan.ts:1652–1653). |
| Obligation selection and assignment construction | `compose` (plan.ts:2399–3122), in this fixed order: recent (2482) → first-pass walk `reach` (2577) → late/repair minutes `extra` (2588) → rescue (2592) → by-heart checks (2615) → assigned review (2642) → returned + overdue pulled pieces (2684–2800) → second-pass run (2830, + late-reach extension) → trifle rule (2894) → old task assembly (`joinSegments`, folding an adjacent rescue) → new / relearn / retry / long ayah (2989) → recent task (3083) → rescue task (3104) | Kind order of output: `KIND_ORDER` old, recent, new, rescue (plan.ts:3461). |
| The day's plan with completed work | `rebuildPlan` → `planWithTrace` (plan.ts:3544): frozen = done non-extras; extras kept verbatim; `compose(…, frozen, agenda, trace, extras)` | `closed` = frozen + today's skips (2410); `skip` kinds = closed kinds + done non-logged non-chosen extras + Today only + lighter (2416); `exclude` = **whole passages** touched by closed tasks and by all extras, done or pending (2427); `spent*` from closed minutes (2429–2431). |
| Extras | `lib/extra.ts`: review = `reviewOf(buildPlan(snapshot, activeOn(settings, today), now, open))` (extra.ts:95), i.e. a **fresh build that knows nothing of today's done tasks**; new = `sessionNew` → `compose(…, session=true)` with `withHeld` + `withRecitedToday` | `addExtra` appends with `extra: true`. "Recite now" (`log-session.ts` `sessionTask`) adds `chosen: true` and the store rebuilds around it (store.tsx:1904). |
| Recitation | `applyRecitation` (recitation.ts:130) → store commit; `withRecitation` (forecast.ts:91) moves `agenda.walk` to the task's `resume`, long ayah, by heart | |
| When today's plan is rebuilt | **Not** after an ordinary recitation: `nextPlan = donePlan` (store.tsx:1262–1265). Rebuilt after: a logged session (1265), edits of what is memorized (1414), any `commitAgenda` without a plan (1848: unskip 2047, Today only 2061/2074, set aside 2105, bring back 2118, by heart 2127, pause 2245/2259), Recite now (1904), goals/order while nothing is done (2142), and at launch when the saved plan is stale, unreadable or `replan` (805–815). A skip filters the plan without rebuilding (2030); removing a pending extra filters without rebuilding (2025). | This split is what turns the rebuild findings below into visible, event-dependent behaviour. |

Duplicated / independent interpretations found in this area:

- **Two builders for review "now"**: `rebuildPlan` (knows today's done tasks: `exclude`, `spent*`) and the extras' fresh `buildPlan` (knows only the snapshot and `agenda.walk`). They disagree about what is owed today (F1).
- **Two exclusion granularities**: `buildPlan` clips at the ayah (recent vs new in a passage being learned, plan.ts:3083–3085; `blocked` ids within compose); `rebuildPlan` excludes at the **passage** (`passagesTouched`, plan.ts:2233, 2427). F2, F2b, F2c, F5 all come from this.
- **Two freshness rules**: `ayahsOf` skips ayahs recited within `floor(interval × FRESH_SHARE)` days (plan.ts:2443–2445); `allOf` (walkWhole, plan.ts:2455) reads recited-lately ayahs inside a surah it entered, by design. F1, F6.

## 2. Obligation model as it is

Nothing persists as an obligation. Every obligation is re-derived each build from the snapshot plus a small stored agenda (`walk`, skips, asides, returned, long ayah, by heart, goals, assigned, pause, order). The only persisted "progress through obligations" is `agenda.walk` (moved only by reciting an old review) and `agenda.longAyah`.

| Source | Coverage | Classification / eligibility (code) | Priority / funding | Due condition | Completion requirement | Relation to others | Deferral | Expiry |
|---|---|---|---|---|---|---|---|---|
| Recent block | memorized ayahs of passages with newest `memorizedAt` < 14 d, not excluded | `p.recent` (survey); `recent` task | First claim on `budget − spentReview` (2487); floor lines (≤ 3 d) first when it cannot all fit; stalest first | Every active day | Recite the task; strength via `applyRecitation` | Clipped against new lines at ayah level in a fresh build (3083); passage-excluded on rebuild | Prefix cut (`prefix`, break): the rest waits for tomorrow, nothing stored | Becomes young at day 14 |
| Young | passages 14–29 d | `p.young && isDueOn(dueDay)`; read in the recent task | After recent, average share `youngDay`, yields when `room − ahead` is short unless at its own deadline (`youngLate`) | `youngEvery` (3; New first 6) via `scheduleOf` | as recent | Never walk, rescue or pulled | Squeezed out, comes next day | Joins old at day 30 |
| Old: walk run | passages not recent/young/excluded, not resting unless due before lap end (`eligible`, 2564) from `agenda.walk` | standard / repair / firm / settled | `baseLeft` = min(cycle's older minutes or backlog up to `reviewCap`, free) (2538–2540) | Due day for resting tiers; others whenever the walk reaches them | Recite the old task; `walk` ← `resume` | Ends before pieces taken today (`taken`) so they join | Not reached → waits for the walk; stepped-over passages are passed by `resume` | Late past `deadlineDays` → paid first |
| Late material | `ageOf > deadlineOf` | any old tier | `extra` minutes, up to the whole free day, out of new work (2588); also `spare` for late passages that did not fit | Past deadline | as old | Holds new work (`held`, 2887) when not all fit | Next day, still late | None |
| Due repair (floor c) | repair tier and due | `floorDue` (2584) under New first or ramp | Paid first like late (`repairOwed`) | Due day | as old | | | |
| Rescue | weakest passage with strength < 0.45 not in first-pass reach (2594) | from `old` | ≤ PULL_SHARE of `oldLeft` (overloaded: 1/8) | Strength below 0.45 | A separate task or folded into old when adjacent | Blocks its ids for the rest of compose | Partial: rest next time | Strength rises |
| By-heart check | `checkIds` of due items | review mask removes them from survey | ≤ PULL_SHARE of older review (never late minutes) | `checkDayOf` | Folded as `check` piece of old | | Stays due | Item ends on Shaky/edit |
| Assigned review | ayahs of an assigned range not recited since it was set (`reviewWaits`) | not recent/young/excluded/inReach/rescue | Same share as checks; **none at all** on a day whose late material does not fit (2643) | Assignment open | `assigned` piece of old | Ignores FRESH_SHARE (teacher asked after) | Next day | Assignment closed on server |
| Returned (aside back early) | `agenda.returned` weak/overdue | | First of pulled pieces | Came back | piece | | | |
| Overdue / pulled | due repair, softened due, passages the walk would reach late within 14 d of deadline | `candidates` (2735–2756) | `pullRoom` share; past-deadline unlimited by count, others ≤ 3 pieces | | piece | No passage in two pieces (`pulledPassages`) | | |
| New lines | `wantedFor` over `learningOrder` (order.ts), less memorize mask, held lines, recited today | NotStarted in goal | What review leaves (`newMinutesAfter`), halved/paused on repair share, 0 when `held` | Active day, learning | Last part memorizes | Clipped against recent | Next day continues | Goal met |
| Relearn / retry | Memorizing ayahs; NotStarted with a try | `load.relearning` → relearning first (floor b) | as new, relearn pace; `then` tail of new lines | | | Same `new` id (no fifth kind) | | |
| Extras (Do more, logged, chosen) | review: fresh build's old or rescue; new: `sessionNew` | `extra: true` | Beyond the budget | Asked for | Credited as its kind | Excludes passages from pending; done non-logged non-chosen extra closes its kind | Removed: plan filtered, not rebuilt | Day end |
| Reading (khatm) | `lib/khatm` | Not a `Task`; never in compose | Separate | | | None (engine never sees it) | | |

## 3. Precedence matrix as the code behaves

Read "row A vs column B" as "when A and B compete for the same ayahs or the same minutes today, who wins" (fresh build). `—` means they cannot meet (disjoint by construction).

| | recent | young | old run | late | rescue | check | assigned | pulled/overdue | new/relearn |
|---|---|---|---|---|---|---|---|---|---|
| **recent** | | recent first (`youngLast` when short) | disjoint (tier) | recent funded first; late takes free day after | disjoint | disjoint | disjoint (`p.recent` skipped, 2652) | disjoint | recent first; same passage clipped at ayah (3083) |
| **old run** | | — | | late passages in reach finished with `lateRoom`; late out of reach pre-empt via `extra` | rescue chosen from outside first-pass reach and funded **before** the second-pass run (run gets `afterRescue`) | check before run | assigned before run, but never inReach | pieces before run; run stops before a taken passage | review first: new gets what is left |
| **rescue** | loses to recent minutes | | see left | rescue gets ≤ PULL_SHARE of `oldLeft`, which includes `extra` | | before checks | before assigned | before pieces | rescue before new |
| **assigned** | | | | **suppressed entirely** while late material does not fit (2643) | after rescue | after checks | | before pulled overdue (`seen`) | — |
| **new/relearn** | | | | `held` = 0 new while late is left out | | | | | relearn before new (floor b); dated goals/assigned memorization/pins first in order |

**On rebuild (after some task is done) the matrix changes**, because closed minutes are subtracted before recent (`room = budget − spentReview`, 2487) and closed passages are excluded whole:

- a recited (or skipped) **new** task beats **recent** and **old/late** in the same passage (F2, F2b, F2c);
- a recited **rescue** beats **recent** (F4);
- a recited **old** beats **rescue**, whose minutes then go to **new** (F3): in the fresh build rescue outranks new.
- a pending **chosen extra** beats the **old run** for its whole passage (F5).

## 4. Overlap hunt: results

Detection is on canonical per-ayah coverage across tasks (and within a task), never on ids or titles.

| Check | Scenarios | Result |
|---|---|---|
| Fresh build: any ayah in two tasks; review of an unmemorized ayah; new of a memorized ayah; reversed/invalid range; self-overlap | 300 seeds | **0** findings |
| Recite each task in turn (plan order on even seeds, reversed on odd), rebuild after each; pending ∩ pending, pending ∩ done, same checks | 298 day plans, ≈ 900 rebuilds | **0** overlaps. But kinds lost / shrunk (below) |
| Multi-day `simulate`, 80 seeds x 45 days, patterns solid/mixed/skips/partial, plus `rebuildPlan` after every skip; same checks, plus skipped material reappearing the same day | 2956 plan days | **0** overlaps, **0** skipped material back the same day |
| Do more after the day (up to 6 rounds, review then new) | 631 extras offered | **Overlap with work recited today: 11 cases in 8 seeds** (old*+extra 13 ayahs typical; extra*+extra) — F1 |
| Old ayahs asked again the next day after actually being recited | same multi-day run | 1336 of 100 321 old-ayah slots (1.3%); of these ≈ 450 were ayahs of yesterday's pulled pieces — F6 |

Kinds lost or shrunk on rebuild (300 seeds; counts are seeds):

```
LOST   rescue lost after old: 16   recent lost after new: 2   new lost after recent: 2
       new lost after old: 1       old lost after rescue: 1   rescue lost after recent: 2
       new lost after rescue: 1    old lost after new: 2
SHRUNK rescue shrank after old: 17 recent shrank after rescue: 15  old shrank after rescue: 10
       recent shrank after old: 10 old shrank after new: 5         recent shrank after new: 2
       old shrank after recent: 3
```

Some shrinkage is legitimate (the done task's planned minutes are spent; strengths changed perLine). The confirmed defects are those where an obligation of higher precedence loses its place, or where material that was never recited loses today's slot and, for the walk, its lap.

## 5. Confirmed findings

### F1 CONFIRMED. "Do more" review asks again for ayahs recited in today's old review
Fixture: `F1` (generator seeds 9 and 2). Output:
```
F1 seed 9 built: old*:4745-4746,4764-4776,5975-5993 | new*:5968-5974
   walk after: 4747; extra: extra-1:4747-4778; recited today and asked again: 13 ayahs 4764-4776
F1 seed 2 built: old*:4090-4158,4227-4239 | recent*:1649-1802 | new*:1597-1602
   walk after: 4159; extra: extra-1:218-259,4159-4264; recited today and asked again: 13 ayahs 4227-4239
```
Mechanism: today's old task read the run plus an overdue piece **ahead of the walk in the same surah** (At-Tur 29–41 / 4764–4776). `withRecitation` moves the walk to the run's `resume` (4747), behind the piece. The extra is a fresh `buildPlan` (extra.ts:95) with no knowledge of today's done tasks; its run enters At-Tur and `walkWhole` reads the surah through with `allOf` (plan.ts:2455), which by design ignores FRESH_SHARE. (`ayahsOf` alone would have dropped them: `fresh = floor(interval × 0.5) ≥ 1` for every interval ≥ 2, and they were recited 0 days ago.) Also seen: extra-2 re-reading one ayah of extra-1's assigned piece (seed 27).
Impact: the reciter is asked to re-read 13 ayahs recited an hour ago and they are credited twice (log row, noor, `reviewedAt` stamp). Contradicts CLAUDE.md "passages touched today are left out of pending tasks" in spirit (extras bypass `rebuildPlan`).

### F2 CONFIRMED. A rebuild after the new lines drops recent review of the same passage
Fixture `F2` (explicit: Al-'Alaq 14–19 memorized 10 days ago, 1–13 not, 60 min, direction `end`):
```
F2 passage of 6107: 538 {"start":6107,"end":6125}
F2 built: recent:6120-6125 | new:6107-6119,6231-6236
F2 after new recited + rebuild: new*:6107-6119,6231-6236
```
Mechanism: `exclude = passagesTouched([...closed, ...extras])` (plan.ts:2427) removes the **whole** passage 538 from every pending kind, though the done new task touched only ayahs 1–13 and recent owned 14–19. This is exactly the loss the fresh build's ayah clip was written to prevent (comment at plan.ts:3083–3085: "Leaving the whole passage out left a slow learner's earlier ayahs in it unreviewed for as long as the passage took to learn"). It reappears whenever anything rebuilds the plan after the new task is recited (store list in §1).

### F2b CONFIRMED. Same mechanism drops late old review (66 days unreviewed)
Fixture `F2b` (seed 261):
```
F2b built: old:6154-6156 | recent:4608-4612,6080-6090 | new:6177-6179,6147-6152
F2b rebuilt: recent:4608-4612,6080-6090 | new*:6177-6179,6147-6152
F2b passages: old 6154 in 542, new 6147 in 542; 6154 reviewed 66 days ago
```
Al-'Adiyat 8–10 is past its deadline (paid-first material), yet it leaves today's plan because the new lines Al-'Adiyat 1–6 share passage 542.

### F2c CONFIRMED. Skipping the new lines, then any rebuild, removes the recent task altogether
Fixture `F2c`:
```
F2c built recent:6120-6125 | new:6107-6119,6231-6236
    after skip (store keeps): recent:6120-6125
    after any later rebuild:
```
Nothing was recited. `closed` includes today's skips (plan.ts:2410), so a skipped task's passages are excluded whole. The store keeps the plan after the skip (store.tsx:2030), so the recent task disappears only when a later unrelated event rebuilds (set aside, by heart, pause, Recite now, Today only, unskip of another kind, an edit, a relaunch with `replan`). Event-dependent plan.

### F3 CONFIRMED (symptom), mechanism SUSPECTED. After the old review, a rebuild drops rescue and gives its minutes to new work
Fixture `F3` (seeds 76, 30):
```
F3 seed 76 built: old:6169-6176,6226-6226 | recent:… | new:5592-5594 | rescue:5782-5800
   rebuilt: old*:6169-6176,6226-6226 | recent:… | new:5592-5596
   old limit before 4.44 (old minutes 2.01), rescue minutes 2.04
F3 seed 30 built: old:1803-1803 | recent:1-10 | rescue:1818-1818
   rebuilt: old*:1803-1803 | recent:1-10
```
In seed 76 the rebuilt plan's new task grows from Al-Insan 1–3 to 1–5: precedence rescue > new (fresh build) is inverted. Seen in 16/298 seeds; in seed 76 rescue reappears after recent is also recited (flip-flop: `debug` output). Suspected mechanism (from code, not instrumented): `oldDay = max(split.oldMinutes, min(backlog, room))` (2538) where `backlog` no longer contains the passages just recited (excluded, and no longer due), and then `baseLeft = oldDay − spentOld` (2540) subtracts those same minutes again; `oldLeft` falls to about 0 and rescue (funded from `oldLeft`, 2600) is not built, while `newMinutesAfter` sees less review. Rescue's material is weak (strength 0.3 to 0.45); it is not lost for good (tomorrow it is still slipping) but today's slot depends on whether something rebuilt the plan.

### F4 CONFIRMED. After rescue is recited, a rebuild cuts recent and creates an old task that was not in the plan
Fixture `F4` (seed 11, 15 min):
```
F4 15 min: built recent:3341-3380 | rescue:4603-4603
   rebuilt old:5299-5299,6137-6137 | recent:3341-3379 | rescue*:4603-4603
F4 3380 learned 5 days ago
```
Recent's room on rebuild is `budget − spentReview` (2487), and `spentReview` includes the recited rescue: recent (daily, first claim in the fresh build) gives up Al-'Ankabut 40 to a task kind of lower precedence, and the freed run minutes produce a new 2-ayah old task (two unrelated ayahs, titled "Al-Bayyinah 7" though it also reads 5299). 15/298 seeds show recent shrinking after rescue.

### F5 CONFIRMED. A pending "Recite now" of 3 ayahs takes the whole passage out of the walk; removed, the walk passes 14 ayahs unreviewed
Fixture `F5` (explicit: Al-Mulk and Al-Qalam standard, reviewed 25 days ago, walk at Al-Mulk 1, 30 min, goal keep):
```
F5 Al-Mulk passages: 496..497; {"start":5242,"end":5255}
F5 built: old:5242-5323
F5 with chosen pending: old:5256-5323 | extra-1:5242-5244
F5 walk now 5324 (Al-Mulk starts 5242); ayahs of Al-Mulk's first passage left unreviewed: 14
```
The store rebuilds around a chosen stretch (store.tsx:1904); `exclude` includes pending extras (2427), so passage 496 (14 ayahs) leaves the old run although only 3 were chosen. `walk` steps over refused passages (plan.ts:1886–1890) and `resume` goes past them. Removing the extra filters the plan without rebuilding (store.tsx:2025), so the old task still steps over 496; reciting it moves `agenda.walk` to 5324. Passage 496 has missed this lap; only the deadline machinery (overdue pull within 14 days of its deadline) brings it back. This is the clearest "silently lose eligible material" case in my area (brief §11, §16): the walk position, the one persisted cursor, advances over material that was never recited. The same stepping-over follows F2c (a skipped new task's passage) and a skipped rescue.

### F6 CONFIRMED (doc/code mismatch). FRESH_SHARE rounds to "same day only" for intervals of 2 to 3 days
Multi-day example (seed 16, solid pattern):
```
yesterday overdue piece 4035-4037; today overdue piece 3997-4058
outlook {"passage":395,"range":{"start":4035,"end":4058},"tier":"repair","intervalDays":3,"dueDay":"2026-10-26"} recorded 0.87
```
`fresh = Math.floor(3 × 0.5) = 1`, and the test is `calendarDaysBetween(...) < fresh` (plan.ts:2443–2445): an ayah recited yesterday (1 day) is not held back. FRESH_SHARE's doc (plan.ts:629–632) says "recited within this share of its passage's interval is not asked for again", i.e. within 1.5 days. Partly-recited repair passages (average strength keeps them repair, interval 3) re-read yesterday's ayahs. Measured: ≈ 450 of 100 321 old-ayah slots over 80 x 45 days were yesterday's pulled-piece ayahs; total actually-recited-yesterday re-asks 1336 (1.3%), most from Forgot-rated material (str 0.30), which is plausibly intended rescue.

## 6. Suspected (not proven)

- S1. **Rebuild double-subtraction** (F3 mechanism above): `backlog` and `spentOld` both remove the recited passages. Needs instrumentation (trace `oldDay`, `baseLeft` on rebuild) to confirm.
- S2. **Old task title names only the run** (`title: run.takes.length || pieces.length === 1 ? pieces[0].title : …`): extra-1 in seed 27 is titled "Al-Isra 7–40" while it reads Al-Isra 7–40, 2100–2214 and Al-Furqan 21 (33 min). F4's "Al-Bayyinah 7" also reads 5299. Brief §29 "display matches ranges" belongs to the naming investigator; flagged here because pieces are where pulled obligations hide.
- S3. **Fragmentation generated by pulled pieces inside the walk's own surah**: F1 seed 9's old task reads At-Tur 10–11 (run, `continues`) and At-Tur 29–41 (overdue) with At-Tur 12–28 left for the next run, which then re-reads 29–41 (F1/F6). The run stopped where the piece was taken (`taken`) rather than reading through. Owner's "fragmented review" observation is consistent with this; quantification belongs to the continuity investigator.
- S4. **Assigned review starves during a backlog**: assigned pieces are skipped entirely on any day where late material does not fit (2643). Intended ("late review comes first"), but no expiry or visible state; a long backlog leaves a teacher's assignment unplanned for its whole due window. Not measured.
- S5. **Rescue can repeat daily** for Forgot-rated material (fresh window 1 day at interval 3): likely intended (weak material close together), but undocumented as such.

## 7. Recommendations (only what the evidence supports)

R1. **One exclusion rule at ayah level for rebuilds.** Replace `exclude = passagesTouched([...closed, ...extras])` with an ayah mask of what was *recited* today (done tasks, done extras), and treat skipped tasks and pending extras separately:
 - recited today → held out at ayah level (the `blocked` mechanism compose already has), never the whole passage (fixes F2, F2b);
 - skipped → only the skipped task's own ayahs leave today (fixes F2c);
 - pending chosen/extra → its ayahs leave pending tasks, but the walk must **not step over** the rest of the passage, and must not advance `resume` past ayahs it did not read (fixes F5). Simplest form: a passage refused only because of a pending extra or a skip ends the run (`taken`-like) instead of being stepped over, so `resume` stays before it.

R2. **Make rebuild funding order-independent.** On rebuild, subtract closed minutes from the kind that was planned to pay for them, not from recent first: recent room = `budget − spentRecent − (old/rescue closed beyond what their own allocation covered)`. Equivalently: recompute the fresh day's split once (the plan's own `split` for today, which does not depend on what is done) and give each kind its fresh-build minutes minus its own spent minutes. Fixes F3, F4 and the flip-flop. Verify S1 first with a trace.

R3. **Extras built through the same path as the day.** Build "Do more" review with `compose(snapshot, …, frozen = today's done tasks, extras)` (as `rebuildPlan` does) with the old kind un-closed, instead of a blank `buildPlan`, so today's recited ayahs are held out (fixes F1). If the owner wants surah coherence to win (re-read the overdue piece with its surah), say so on the card; that is a DECISION FOR OWNER, not a silent duplicate.

R4. **FRESH_SHARE as days, rounding to the doc.** `fresh = Math.ceil(interval × FRESH_SHARE)` or compare `days < interval × FRESH_SHARE` (fixes F6). Engine change: needs `npm run test:long` and a deliberate `perf-identity` re-record.

R5. **Rebuild consistency invariant as a test.** The store does not rebuild after a plain recitation but does after many unrelated events; whatever the rebuild produces must equal what the reciter would have had. Add a property: for any plan P and any done subset D, `rebuildPlan(after(D), P with D done)` keeps every pending task's ayahs that are not in D's recited ayahs, unless the minutes truly ran out after paying higher-precedence kinds (define with R2).

R6. Not recommended (no evidence of need): a persistent obligation ledger. Every loss found here is a reconciliation rule inside `compose`/`rebuildPlan` (passage-level exclusion, funding order, extras path, a rounding), fixable in place; the one persisted cursor (`agenda.walk`) is sound as long as it never steps over material refused for a same-day reason (R1).

## 8. DECISIONS FOR OWNER

- D1. Same-day extra review: hold out what was recited today (R3), or re-read it for surah coherence (current walkWhole intent)?
- D2. After the new lines are recited or skipped, should the recent review of the rest of that passage stay today? (Code comment at plan.ts:3083 implies yes; rebuild says no.)
- D3. Rescue vs new on a rebuild day: should recited old review ever free rescue's minutes for new lines? (Fresh build says rescue first.)
- D4. Assigned review during a backlog: suppressed entirely (current) or a minimum share?

## 9. Invariants, enforcement points, tests

| Invariant | Enforcement point | Status | Test |
|---|---|---|---|
| I1 No ayah in two tasks of one day's plan (pending and done, extras included) | `compose` `blocked`, recent clip, `exclude`; extras: none | Holds for plan tasks (0 in 300 + 2956 days); **broken for extras** (F1) | overlap property incl. `addExtra` |
| I2 Review ranges name memorized ayahs only; new ranges unmemorized only | `ayahsOf`, `allOf`, `wantedFor` | Holds (0 findings) | same property |
| I3 Nothing recited today is pending again today | `exclude`, `withRecitedToday` | Holds for rebuild; broken for extras (F1) | |
| I4 A rebuild never drops material that was neither recited nor out of minutes after higher-precedence kinds | `rebuildPlan` | **Broken** (F2, F2b, F2c, F3, F4, F5) | R5 property (recite / skip / extra / edit / settings) |
| I5 The walk never advances over an eligible passage it did not read for a same-day reason (skip, pending extra) | `walk` stepping, `resume` | **Broken** (F5) | fixture F5 as a regression test |
| I6 Precedence is the same in a fresh build and in any rebuild | `compose` funding (`spent*`, `room`) | **Broken** (F3, F4) | order-permutation property: recite tasks in every order, compare pending sets |
| I7 FRESH_SHARE holds back ayahs recited within the stated share of the interval | `ayahsOf` | **Broken by rounding** (F6) | unit test at intervals 2, 3, 4 |
| I8 Skipped material does not return the same day | `closed`/`skip` | Holds (0 in multi-day) | multi-day skip rebuild |

What was not done: goals/assigned memorization overlap with relearning was exercised only through random agendas (no finding); by-heart checks were not generated (no `byHeart` items in the generator); edits (`editMemorized`, `markRanges`) and settings changes mid-day were not simulated (only rebuilds after recitations and skips); "Today only" and lighter days were not generated. Rebuild findings were found with `rebuildPlan` directly; the store's trigger list is from reading `store.tsx`, not from running the store tests.
