# XF: persistence, concurrency, cross-feature consistency, migration, performance (brief §21, §22, §34, §35)

Base: worktree at `666390b`. Nothing under `src/` was edited. Two temporary test files were written and run, never committed. Copies are in `scratchpad/engine-audit/xf/`:
- `zz-audit-xf-forecast.test.ts` (pure lib: forecast, Week ahead, classification)
- `zz-audit-xf-store.test.tsx` (the real store over in-memory SQLite, `testing-store.tsx`)
- Raw outputs: `xf/store-run1.txt`, `xf/store-run2.txt`, `xf/lib-run.txt`, `xf/bench.txt`

Labels: CONFIRMED (seen in a fixture's output or read in code) / SUSPECTED / RECOMMENDATION / DECISION FOR OWNER.

---

## 1. Persisted scheduling state: what is authoritative, what is derived

SQLite `hifz-app.db` (`src/lib/db.ts` `migrate()`, `user_version` 2):

| Store | What | Authoritative or derived | Who writes it | Redundant with |
|---|---|---|---|---|
| `ayah_progress` | state, strength, last_reviewed_at, memorized_at per ayah | **Authoritative** (the retention state) | store only: `saveRecitation`, `saveEdit`, `saveDeletion`, `saveOnboarding`, `importAll` | Rebuildable in principle from log undo `p` plus `progress_edits`, but only for rows written after undo existed. In practice authoritative. |
| `review_log` (+`seq`, `undo` JSON) | one row per recitation or reading; undo has `p` (rows replaced, ratings), `t` task id, `w` walk before/after, `l` long ayah, `m` goals met, `h` by heart ended, `k`/`r` reading | **Authoritative** history | `saveRecitation`, `saveDeletion` (rewrites later undos) | `undo.w[1]` of the newest old-review row is a second copy of `agenda.walk` (see P1) |
| `progress_edits` | edits and teacher checks with what they replaced | Authoritative (edit history) | `saveEdit`, `saveRecitation` (checks), `saveDeletion` | none |
| `daily_plan(day, json)` | Task[] per day | **Mixed.** Done tasks are frozen records, authoritative for "what today held and how it went". Pending tasks are a cache of `rebuildPlan`, kept so the day is stable | `planNow`, `saveRecitation`, `saveDay`, `commitAgenda`, `saveDeletion` | Done tasks are also in `review_log` (title, kind, rating, noor) but **without ranges** (see P2/P3). Never pruned locally (only `wipe`/`importAll` delete): one row per day forever (small). Backups carry the newest 2 (`backup.ts:44 PLAN_DAYS`). |
| `settings` key `plan_settings` | PlanSettings | Authoritative, except `speed` (derived from `pace` on every read and update) | `updateSettings`, `saveOnboarding`, recitation (`tunedSettings`) | `speed` duplicates `pace` by design |
| `review_walk` | `agenda.walk`, the old-review cursor | **Authoritative** and stored on purpose (`agenda.ts:7-12`) | `saveRecitation` (agenda rows), `saveDeletion` | `undo.w` in the log (not used for recovery) |
| `skips` | today's skipped tasks, skip days per kind, "Today only" | Authoritative for the day; cleared by `settleAgenda` | `saveDay` | none |
| `set_aside` | asides and returns | Authoritative | `saveDay` | none |
| `long_ayah` | `{ayah, parts, done}` | Authoritative cursor | `saveRecitation` | `undo.l` |
| `by_heart`, `goals`, `pause`, `assigned` (phone only), `learn_order` | agenda parts | Authoritative | store through `agendaRows` | none (goals `met` is also derivable but deliberately stored) |
| `pace` | timed samples | Authoritative; `settings.speed` derived from it | recitation | none |
| `schedule_history` | set days as they were | Authoritative (forward-effective) | `updateSettings`, setup | none |
| `travel_days`, `freezes`, `freeze_seen`, `holds`, `khatm`, `estimates`, `asks`, `motive_hints`, `memory_log` (legacy) | other plan-adjacent state | Authoritative (freezes are replayable: `settleFreezes` is idempotent) | store | freezes are re-derivable from log + schedule (property-tested) |
| `Agenda.attendance` | share of set days recited | **Derived, in memory only** (store.tsx ~795) | `planNow` | never saved; recomputed every plan |

Phone-only key-value store (never in SQLite backup): `hudhud.clock` (clock floor), `hudhud.activity`, `hudhud.backup`, `hudhud.reading.session`, mushaf prefs.

Redundant state that could disagree:
- **Saved plan vs rebuilt plan.** A readable saved plan for today is used as it is (`store.tsx:805`), unless something came back today (`replan`) or it is a stale page-engine plan (`isStalePlan`). Pending tasks are therefore a cache that is only rebuilt by actions. That is deliberate (a stable day). XF-C1 and XF-C2 show the store's next-day plan equal to the forecast's.
- **`agenda.walk` vs log `undo.w`.** They agree after every write (one transaction). Only `agenda.walk` is ever read, so damaged walk JSON loses the cursor even though the log still holds it (P1).
- **Done tasks vs log rows.** They agree after every write. The log row lacks ranges, so rebuilding a done task from the log (`tasksFromLog`) loses its coverage (P2/P3).

## 2. Races and recovery (store tests): results

All of these ran in `zz-audit-xf-store.test.tsx` over the real provider and SQLite. They add to the existing `store.test.tsx` cases (two recitations on one render, skip+recite, skip+undo, recite+edit, recite+Do more, midnight+foreground, recitation during foreground, export/start over/restore), which already pass.

| Id | Scenario | Result |
|---|---|---|
| XF-R1 | `completeTask('old')` + `updateSettings(minutes 30→60)` in one `Promise.all`, both orders | **CONFIRMED OK.** One old task, done. Walk = task.resume. Settings saved. Saved plan equals memory. No rebuild after the recitation. |
| XF-R2 | Recitation begun 23:50 on day 0, midnight job already ran and built day 1 (same walk), recitation lands 00:10 | **CONFIRMED OK.** Credited to day 0 (day 0's old done). Walk 4631 = resume. Day 1's old task rebuilt from the new walk: "Al-Ahqaf to Qaf" before, "Qaf to Al-Waqi'ah" after, so no overlap and nothing done twice. |
| XF-R3 | `deleteEntry(old review)` + `completeTask('new')` in one go | **CONFIRMED OK.** `exact`. Walk back to its value before the recitation (null). Old pending again with the same ranges. New done. Saved plan equals memory. |
| XF-R5 | Settings change (minutes 30→10) when only a logged extra (new lines) is done today | **CONFIRMED: today is not replanned.** The 25-minute new task stays under a 10-minute budget until tomorrow. `store.tsx:1712` and `:1734` test `latestPlan.current.every(t => !t.done)`, which counts extras and logged sessions. CLAUDE.md says "Settings changes replan today only while nothing is recited", so this is the documented rule applied literally. **DECISION FOR OWNER:** should an extra or logged session (outside the plan's own count, by `daySummary`) block a same-day replan? |
| XF-P1 | `review_walk` damaged (`{oops`), restart on the same day | Plan unchanged, because the saved plan is readable. In memory `walk` is null. |
| XF-P1b | Damaged walk and no saved plan for the next day | Same start here (5076), because the oldest-reviewed passage happened to be the walk's position. |
| XF-P1c | Damaged walk after a logged review stamped the walk's next ayahs (5076–5135) | **CONFIRMED divergence.** Intact walk: "Al-Hashr to At-Taghabun" [5127–5217]. Damaged: "Al-Hashr 10 to At-Talaq 12" [5136–5229], which starts mid-passage and is not what the cursor said. The cursor is lost even though `review_log.undo.w[1]` still holds 5076. Impact is low: it needs damaged storage. |
| XF-P2 | Today's `daily_plan` JSON unreadable after old + new recited, restart | **CONFIRMED.** Rebuilt via `tasksFromLog` (`store.tsx:814`, `plan.ts:3424`). The done old task comes back with **`ranges: []`, `minutes: 0`** (before: [4511–4630], 23.25 min). There is no duplicate. |
| XF-P3/P3b | Logged new-lines session (Al-Fatihah 1–7, an extra), then today's plan unreadable, restart | **CONFIRMED, 3 effects.** (a) The logged extra becomes the main `new` task, done and rangeless, because `tasksFromLog` gives the first row of a kind the kind's id. (b) **Today's real new task (Al-Mulk 1–5, 25 min) is gone for the day** ("never builds a second task of a completed kind"). (c) Al-Fatihah, memorized minutes earlier, is **offered again today as a pending `recent` task**, because the frozen task has no ranges and `passagesTouched` misses it. This breaks "leaves passages touched today out of pending tasks". Impact: damaged-plan recovery only. Severity low to medium: the recovery path built for exactly this case produces a wrong day. |
| XF-P4 | Backup on day 0 (after the old review), restored on day 4 onto a fresh phone | **CONFIRMED OK.** Walk 4613 kept. Day 4 plan identical to the first phone's own day 4 plan. |

Not reproduced or not run: kill mid-transaction (covered by `failNext` tests in `store.test.tsx`); multi-device last-writer (`decide()` has its own suite); a time-zone jump during a queued job (`temporal.test.tsx` covers zones).

## 3. Cross-feature consistency

Where schedule figures come from (code read):

| Screen | Source | Independent recomputation? |
|---|---|---|
| Today summary and rows | `dayRows`/`daySummary`/`plannedMinutes` over `store.plan` (`shown.ts:577-660`) | No: reads the plan |
| Up next (Today) | `store.plan` pending order | No |
| Week ahead (Today card and page) | `forecast()` → `weekLoad`/`stackOf`/`hifzMinutesOf` (`week-words.ts`) | Days 1..N re-plan with `buildPlan` (same engine), with a separate wrapper (see F3) |
| Recite | task by id from `store.plan` (`recite.tsx`); `stoppedTask` | No |
| Mushaf | `taskOfAyah`/`tasksOnPage` over `store.plan`, `passageOutlook` (`mushaf-hifz.ts`) | No |
| Quran tab juz rows, You "Needs attention" | `weakSectionsByJuz` (mean `strengthNow` < 0.75 per passage) | **Yes: its own threshold** (K1) |
| Week ahead "Needs attention" | `weakSpots` (same < 0.75 rule) | **Yes** (K1) |
| Weekly insights retention | `retentionNow(passageOutlook)`: repair tier (< 0.65) or late | Plan's own tiers |
| Goals | `planStatus().goals` | No |
| Learning order | `upNext` (same `learningOrder`) | No (tested equal to the new task's start) |
| History / Weekly figures | `week-report` from log undo | No plan involvement |

Results:
- **XF-F1 CONFIRMED OK.** Forecast day 0 is the plan object itself. `hifzMinutesOf(day0)` = `plannedMinutes(plan).hifz` = 28.67 = the sum of task minutes.
- **XF-F2 CONFIRMED OK.** Forecast never mutates its inputs. Deep-frozen plan, settings and agenda (walk set) ran a 14-day forecast with no throw, and the snapshot's typed arrays were unchanged after it.
- **XF-C1/C2 CONFIRMED OK.** Forecast tomorrow equals the store's actual tomorrow after reciting today at the forecast's assumed ratings. This held both with every day recited and after 9 missed days (attendance 0.357): identical titles, ranges and minutes.
- **XF-F3 CONFIRMED (engine) / SUSPECTED (reach).** For a reading-only reciter (`settings.hifz === false`) with memorized ayahs, `forecast()` gives days 1–6 old-review tasks: e.g. 11-17 "old:Al-Mulk to Al-Qalam" 29 min, and `weekLoad.average` 18 min. The store strips hifz tasks for such a reciter (`store.tsx:817`), but `forecast.ts:186` calls `buildPlan` with no such filter. `app/week.tsx:116` (`WeekChart days={days}`) and `:130` (`DayDetail`) draw those tasks with no `hifz` guard, while the overview line on the same page says reading only. Today hides its week card for `!hifz` (`today.tsx:241,637`). The page is reached from `/week` pushes in `today.tsx` and `motive-notes.tsx`. Whether a reading-only reciter can reach it was not established, but the page has a reading-only branch, so it is meant to be seen by one. Fix: filter in `forecastDays` as `planNow` does, or have Week ahead pass `[]` hifz days.
- **XF-K1 CONFIRMED: one label, two rules.** Al-Mulk recorded at 0.70 and reviewed yesterday (effective 0.69):
  - Plan tier: `standard` for both passages. The plan schedules nothing for it today.
  - `weakSpots`: Al-Mulk "shaky". Week ahead lists it under **"Needs attention"** (`week.tsx:138`).
  - `weakSectionsByJuz`: juz 29 has 2 weak sections, so the Quran tab marks them and You shows **"Needs attention"** (`you.tsx:200`).
  - `retentionNow`: Al-Mulk **"Developing"**, 0 slipping. Weekly insights uses `HEALTH_WORD.attention = 'Needs attention'` only for repair (< 0.65) or late material.

  So between 0.65 and 0.75 the same section is "Needs attention" on Week ahead, You and the Quran tab, and "Developing" on Weekly insights. The plan does not treat it as weak either. **DECISION FOR OWNER:** pick one rule (the plan's repair tier or late, as `health.ts` does, matches the owner's 2026-12-02 "Solid / Developing / Needs attention"), and make `weakSpots`/`weakSectionsByJuz` read `passageOutlook` tiers.
- Names and ranges for one task across Today, Recite and the mushaf: **consistent by construction.** All three read the same `Task` object from `store.plan` (code read: `mushaf-hifz.ts:12-20`, recite by id). There is no second title computation.
- Minor inconsistency (code read): `plannedMinutes` excludes `extra || logged` and dedupes ids. `hifzMinutesOf`/`stackOf` exclude only `extra`. Logged sessions also carry `extra`, so the totals agree today, but the two definitions could drift. RECOMMENDATION: one helper.

## 4. Migration and compatibility constraints (for a cursor, ledger or queue design)

- **Schema:** `migrate()` with append-only `if (version < N)` blocks (`db.ts:30-83`). New plan or agenda state belongs in a JSON `settings` key with a tolerant `read*`, not in a schema change (CLAUDE.md). A ledger with many rows per passage would strain that rule. A compact JSON per passage (556 entries) fits a settings key: about 10–30 KB.
- **Backups:** every `settings` key travels except `isLocalKey` (`backup.ts:90`), so a new key is backed up and restored with no backup code change. `readBackup` refuses `v > BACKUP_VERSION` (3), so raising the version locks older apps out of newer backups. Keep the version unless the format changes; a new settings key does not need a raise. Restoring an older backup gives the new key absent, so the reader must default it without fabricating review (brief §34: never mark reviewed without evidence). A safe default for a cursor or ledger is to derive it as now (oldest-reviewed for the walk) or from the log `undo`.
- **Damaged backups:** `partial` restores set saved plans aside when progress is lost (`backup.ts:576`). A ledger built on progress should be set aside or recomputed the same way, and added to `lossLines`.
- **Atomicity:** every write that moves a cursor must be in the same transaction as progress and log (`saveRecitation`/`saveDeletion` take `settings` rows: `agendaRows` already does this for the walk). Deletion (`rewind.ts`) must restore any new cursor; the walk pattern (`undo.w`) is the model, so record before/after in the undo.
- **Legacy paths:** `readPlan` drops malformed tasks (an unreadable plan falls back to `tasksFromLog`, which loses ranges: P2/P3). `isStalePlan` rebuilds page-engine plans keeping done tasks. `migrateDirection`; `memory_log` legacy evidence. A new design should keep the saved plan's done tasks as the frozen record and carry ranges into any log-derived recovery.
- `daily_plan` is never pruned locally (only `wipe`/`importAll`). Backups take the newest 2 by day string (`backup.ts:163`). SUSPECTED: a plan saved for a future day (clock set forward, then back) would be one of the 2 newest and could push out today's. Not tested.

## 5. Performance baseline (`npm run bench`, Node, median ms; full output in `xf/bench.txt`)

| Bench | beginner | 1 juz | 10 juz | 25 juz | 30 juz, 2y | budget |
|---|---|---|---|---|---|---|
| buildPlan | 0.06 | 0.19 | 0.59 | 1.08 | 1.25 | 4 |
| rebuildPlan | 0.03 | 0.09 | 0.51 | 0.87 | 0.97 | 4 |
| explainPlan | 0.12 | 0.43 | 0.90 | 1.89 | 2.08 | 4 |
| forecast 2 | 0.10 | 0.65 | 0.68 | 1.33 | 1.69 | 5 |
| forecast 7 (Week) | 0.75 | 1.89 | 3.23 | 8.94 | 9.79 | 15 |
| forecast 8 (Today) | 0.91 | 2.25 | 4.05 | 9.87 | 10.8 | 15 (over target) |
| planStatus | 8.26 | 8.26 | 13.0 | 0.68 | 0.65 | 20 (over target) |
| summarizePlan | 8.00 | 8.09 | 13.1 | 0.73 | 0.72 | 20 (over target) |
| finishWindow (3 in 5) | 27.0 | 27.8 | 23.9 | 6.83 | 0.18 | 35 (over target) |
| passageOutlook | 0.02 | 0.09 | 0.39 | 0.82 | 0.96 | 2 |
| restingWell | 0.03 | 0.29 | 1.20 | 2.40 | 2.70 | 5 |
| applyRecitation | 0.01 | 0.15 | 0.06 | 0.07 | 0.24 | 1 |
| settleFreezes (a year) | 0.56 | 0.72 | 3.23 | 3.27 | 3.32 | 5 |
| reconcileHolds | 0.01 | 0.20 | 0.97 | 1.67 | 1.74 | 3 |

Store steps (10 juz): launch 76 ms (planStatus 19.4, reconcileHolds 2×3.3), completeTask 23 ms (planStatus 14.5), next-day midnight 18 ms (buildPlan 6×5.9 = the forecast's days). At 30 juz with a 2-year log: launch 51, completeTask 10.

Hotspots: `planStatus`/`summarizePlan` for learners far from the end (a 60-year weekly projection searched several times; worst at 10 juz, cheap at full Quran). It runs once per store change, on every action, and is the largest share of each action's cost. `forecast` scales with inventory: about 1.2 ms per planned day at 30 juz. Memoisation is by input identity (`plan.ts` `remembered`/WeakMaps keyed by snapshot; `forecastMemo` keyed by snapshot plus settings, now, plan and agenda identity), and invalidation is correct by construction because inputs are immutable. Any action replaces the snapshot or agenda and drops every memo. No repeated recomputation beyond that was found: `forecast 2 after 8 (warm)` = 0.00, `whyOf (warm)` = 0.00. RECOMMENDATION: a cursor or ledger design must keep the engine pure on immutable inputs so these memos stay valid, and its per-day cost must stay inside `buildPlan`'s 4 ms budget, since the forecast multiplies it by 7–8.

## 6. Recommendations (ordered)

1. RECOMMENDATION (low cost, fixes P2/P3): make `tasksFromLog` rebuild a done task's ranges from the log row's `undo` (`p` rows/`g`, `t` task id), so recovery keeps coverage and the "touched today" exclusion. Map a logged or extra row to an `extra-N` id via `undo.t` instead of "first row of a kind". Add a store test: damaged plan after logged session keeps today's `new` task and offers nothing recited today.
2. RECOMMENDATION (fixes P1): when `review_walk` is unreadable, recover the cursor from the newest log row with `undo.w`, before falling back to oldest-reviewed. Optionally assert in a test that `agenda.walk === last undo.w[1]` after any sequence of recite and delete.
3. RECOMMENDATION (fixes F3): apply the `hifz === false` filter inside `forecastDays` (one place), so Week ahead never draws hifz work for a reader.
4. DECISION FOR OWNER (K1): one "Needs attention" rule. Suggested: `passageOutlook` tier repair or late (as `health.ts`), read by `weakSpots`/`weakSectionsByJuz`. Then You, the Quran tab, Week ahead and Weekly insights agree.
5. DECISION FOR OWNER (R5): whether an extra or logged session done today should stop a settings change from replanning the plan's own pending tasks.
6. RECOMMENDATION: a single `planMinutesOf(tasks)` helper shared by `plannedMinutes` and `hifzMinutesOf`.
7. For any new persistent scheduling state: a settings JSON key with a tolerant reader; written in the same transaction as progress; before/after kept in `undo` and restored by `rewind`; derived (not fabricated) when absent from older backups; added to `partial`-restore losses; no `BACKUP_VERSION` raise unless the wire format changes.
