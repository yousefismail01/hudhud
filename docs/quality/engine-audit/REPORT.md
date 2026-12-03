# Scheduling engine correction: engineering report

Branch `redesign/reference`, commits `d5bf2f5` to `a6224c6` (after `75ffa0f`), 2026-12-03. Sources: `CLOSURE.md` (the status of every defect, attempts, measured regressions, mutations), `PLAN.md` revision 4 (designs §7, invariants §8, owner decisions §11, reviews §12), `docs/SCHEDULING_CONTRACTS.md`, the commits themselves, `baseline-shape.md` and `baseline-load.md`. Figures marked "run for this report" were measured on HEAD `a6224c6` on 2026-12-03; everything else is quoted from the sources. This report does not claim the engine is free of defects: nine items remain open, partly fixed or unresolved (§14).

## 1. Implemented changes by phase

| Phase | Commits | What changed | Closes |
|---|---|---|---|
| Plan | `d5bf2f5` | Revision 4 of the plan after the third adversarial review: basis plan with its agenda, fingerprinted completion, real planning day, bounded due phases, weak stretches as their own obligation, per-phase gates | (design) |
| 0 | `2c06e03`, merged `5120656`, `9c05e9e` | Baseline suite: E1–E35 pinned as `test.failing` (`engine-defects.test.ts`, `state/engine-defects.test.tsx`), generators (`testing-gen.ts`), engine invariants, the store state machine (`state/engine-machine.test.tsx`); U1–U5 settled. 1,944 lines of tests, no behaviour change | U1–U5 dispositions |
| 1 | `a66b647`, `4187385` | `lib/coverage.ts` canonical covers; playback of exactly the shown stretches (`queueOf`, `playStretches`, `heardStretches`); old titles from coverage (`oldTitle`/`runTitle`, `stopped.ts`); `mainTitle` from structure; juz-marker differences documented. Review fixes: old review heard in reading order, scrubber never between stretches, overlaps recited once | E2, E17, E18, E26, D-I, D-J |
| 2 | `af330cb` | Completion bound to the shown task (`lib/completion` fingerprint `Task.fp`, data generation, refusal reasons); plan and walk recovered from the log (`recoveryOf`, `walkFromLog`); undo skip under Today only; stale extras re-checked; an undone skip no longer replans on relaunch | E1, E22, E23, E31, E33, E35, U1, U5 |
| 3 | `7ef41a1`, `d1a79fc` | One planning instant a day (noon, `planningView`); future-dated records read as the planning day, `unknownAge`; empty set days attended; corrected-clock window; Phase 2 review fixes | E3, E19, E20 |
| 4 | `fcdd046`, `8288157`, `41a46a9`, `4205f23` | Rebuild = the day's basis plan (`lib/rewind` `dayBasis`) less what today holds out, ayah by ayah (`lib/rebuild` `rebuildDay`); hard limit on rebuilt days (`fitLimit`); Do more holds out today; no new lines past a long ayah's part recited today; settings replan rule (D-G); FRESH_SHARE rounding restated. Review fixes: corrected-clock excuse narrowed, trim order, today's set days at every rebuild, deletion rebuilds on the basis | E4, E5, E6, E7, E16, E28, E29, E30, E34, D-C, D-D, D-G |
| 5 | `70761a1`, `9c0f765`, `57f8b45` | One surah's pieces in mushaf order (`inSurahOrder`); a whole short surah read whole or another day (`shortRoom`, `shortOver`); young passages of one surah share one due phase | E9, E10, E14 |
| 5 (from the device check) | `06b8fb7`, `8a8593c` | A done task is never credited again and Recite never opens on one; the task sheet names every stretch of a review (`everyStretch`) | C3, D-I |
| 6 | `dec8137`, `9cd79de` | Long ayah: a part rated Forgot repeats; graduation at the worst of every part's rating (`longAyahRatings`); deleting a part in progress leaves the unbroken run of parts the other entries justify | E32 (partly) |
| 7 | `88f69d3` | One Needs attention rule (`lib/health` `attentionIn`/`attentionOf`) read by Week ahead, You, the Quran tab, Weekly insights; no hifz in a reading-only forecast | E24, E25, D-F |
| 8 | `df99874` | `docs/SCHEDULING_CONTRACTS.md`, `.claude/skills/hudhud-scheduling-audit`, the review checklist, CLAUDE.md pointers, fast and long suites | (system) |
| Closure records | `1866f8f`, `a856db5`, `22cec3e`, `a6224c6` | Reverted attempts and their measured regressions for E12, E11 (twice), E8/U4 | — |

## 2. Defect closure matrix

| Id | Sev | Status | Commit / test, or measured reason when open |
|---|---|---|---|
| E1 | P1 | Fixed | `af330cb`; `state/completion.test`, engine-defects E1, U1 |
| E2 | P1 | Fixed | `a66b647`, `4187385`; `audio-reciters.test` (queue); seen on device |
| E3 | P1 | Fixed | `7ef41a1`; engine-defects E3 (60-day run), `planning-view.test` |
| E4 | P1 | Fixed | `fcdd046`; `rebuild.test`, machine 400 × 40 |
| E5 | P1 | Fixed | `fcdd046`; `rebuild.test` (seeds 1–400) |
| E6 | P1 | Fixed | `fcdd046`; `walk.test` never steps over |
| E7 | P2 | Fixed | `8288157`; `extra.test`, engine-defects E7 |
| E8 | P1 | Open | Tier from the weak stretch flips the pin, but U4 stays failing and three existing assertions break (needed minutes 83 vs 82; a reason `overdue` vs `walk`; E11 shape day 56). Needs the stretch as its own piece in `compose` |
| E9 | P2 | Fixed | `9c0f765`; engine-defects E9 (30 min, 80 days) |
| E10 | P2 | Fixed | `70761a1`; engine-defects E10 (45 min, 140 days) |
| E11 | P2 | Open | The fixture pin passes since `57f8b45` (changed history); no tail rule is in the engine. Attempt 5: all-juz year-long steady lateness 6.65 days against a bound of 5 |
| E12 | P2 | Open | Whole-surah walking on every non-overloaded day broke the late-first guarantees; the conditional form raised erratic 5-juz lateness from 8.5 to 15.2 days and broke four real-reciter runs |
| E13 | P2 | Open | Not attempted (due phase per surah, D-A) |
| E14 | P2 | Fixed | `57f8b45`; engine-defects E14 |
| E15 | P2 | Open | Fragment growth 1.76× (run for this report: 4.17 stretches per task in month 12 vs 2.37 in month 2) against a bound of 1.25× |
| E16 | P3 | Fixed (rule restated) | `8288157`; removing the rounding broke on-time runs and 9 fixtures |
| E17 | P2 | Fixed | `a66b647`; `titles.test` Q2 (400 inventories, 12 sims) |
| E18 | P3 | Fixed | `a66b647`; `task-look.test` |
| E19 | P2 | Fixed | `7ef41a1`; engine-defects E19 ×2 |
| E20 | P3 | Fixed | `7ef41a1`; `attendance.test` |
| E21 | P2 | Open | Not attempted (settling needs a Solid 14 days apart; firm intervals are shorter) |
| E22 | P2 | Fixed | `af330cb`; engine-defects E22 |
| E23 | P2 | Fixed | `af330cb`; engine-defects E23 |
| E24 | P2 | Fixed | `88f69d3`; engine-defects E24, `forecast.test` X1 |
| E25 | P2 | Fixed | `88f69d3`; `health.test` X3, engine-defects E25 (device check pending) |
| E26 | P3 | Fixed | `a66b647`; `coverage.test` bitset model |
| E27 | P1 | Open | Three fixes each rescued Forgot material sooner but broke lateness bounds (erratic 15 juz at 30 min: 23.5 → 33.6 days; two goal runs) |
| E28 | P1 | Fixed | `8288157`; engine-defects E28 |
| E29 | P1 | Fixed | `8288157`; engine-defects E29, machine OVER_LIMIT |
| E30 | P2 | Fixed | `fcdd046`; `rebuild.test` (a skip keeps rescue) |
| E31 | P2 | Fixed | `af330cb`; engine-defects E31 |
| E32 | P2 | Partly fixed | `dec8137`, `9cd79de`; the recitation rules and deletion while in progress are fixed; deleting a part of a graduated ayah does not un-graduate it |
| E33 | P3 | Fixed | `af330cb`; machine STALE_EXTRA |
| E34 | P2 | Fixed | `fcdd046`; engine-defects E34 ×2 |
| E35 | P2 | Fixed | `af330cb`; engine-defects E35, machine restart check |
| E36 | P2 | Unresolved | Pinned as U2; see §10 and §14 |
| U1 | — | Confirmed → E1 | |
| U2 | — | Confirmed → E36 | |
| U3 | — | Disproven | plain test in engine-invariants |
| U4 | — | Confirmed, open with E8 | |
| U5 | — | No separate race | its effect was E1's mechanism |

Totals: 36 defects. 26 fixed (one by restating the rule), 1 partly fixed, 8 open, 1 unresolved.

## 3. Before and after: scheduling examples

Only examples that a test, pin or CLOSURE row evidences.

- **Playback (E2).** Al-Mulk 1–3 relearning, Al-Qari'ah 1–4 tried, 60 min: the new task is `[67:1-3, 101:1-11, 1:1-3]`, 17 ayahs. Before, Play recited 1:1 through 101:11: 6,168 ayahs, each three times. After, the queue is exactly the 17 ayahs, in recitation order (`audio-reciters.test`; seen on the device).
- **Old titles (E17).** Before, an old review with pulled pieces was titled by the walk's run alone: 1,077 of about 3,900 fuzzed days had several pieces and only the first piece's title. When the run wrapped, Today's card showed "Ad-Dukhan / then Al-Ahzab 1–50" and never named the pulled material (57 days). After, the title names exactly the coverage. The card stays short and the task sheet lists every stretch (`8a8593c`). A title parser checked against a bitset holds this over 400 inventories and 12 simulations.
- **New lines named as relearning (E18).** `mainTitle` used to cut at the last ", then "; it is now built from the task's structure.
- **Rebuild during the day (E4, E5, E6, E30, E34).** Before, a rebuild held out whole passages touched today. As a result:
- the rest of a passage disappeared;
- the walk could step over unreviewed ayahs;
- rescue lost its precedence once old review was recited;
- a skipped kind's minutes counted as spent;
- a rebuild after old review could add a rescue the morning plan did not have.

After, a rebuild is the basis plan less exactly the ayahs held out. All six pins are plain tests, and the state machine runs 400 seeds × 40 steps.
- **Hard limit on a rebuilt day (E29).** Fixture A (20 min): old review 6.0 min plus new lines 15.0 min. Recite the new lines, then an edit adds juz 29 as memorized. Before, the rebuilt old review was 11.6 min ("An-Naba to An-Nasr, in parts") and the day totalled 26.6 min against a limit of 23. After, `fitLimit` trims the walk's run from its end, then rescue, and the day stays within 23 min (engine-defects E29, machine OVER_LIMIT 300 × 40).
- **Short surahs (E9).** Before, at 30 min over 80 days:
- Al-Kafirun was read as 3 of 6 ayahs on days 25–26;
- 'Abasa as 28 of 42 and 14 of 42 on days 35–36;
- Al-'Adiyat as 8 of 11 on day 36;
- Al-Buruj as 2 of 22 and 20 of 22 on days 73–74.

After, each is read whole or on another day. In perf-identity case #8 (1 juz, 20 min) the overdue piece used to end at ayah 6155, inside Al-'Adiyat (6147–6157); it now ends before the surah, and Al-'Adiyat waits.
- **Piece order (E10).** At 45 min, day 132 of 140, Al-Hashr 5127 was read after 5150. In the baseline, Al-Hashr went through 7 fragments over 12 days (days 133–144): 59:4 was read on two days in a row, and 59:10 was left out twice. After, one surah's pieces in a day are read in mushaf order.
- **Young passages (E14).** Al-Mulk's two young passages, reviewed a day apart, now come due on the same day.
- **Do more (E7).** Do more's review no longer repeats what was recited today (`extra.test`).
- **Reading-only reciter (E24).** Week ahead built hifz tasks for `hifz === false`; it now builds none.

## 4. Simulation and coverage comparisons

Measured for this report: `npm run test:long` (§7) passed. It holds:
- the year-long and 180-day simulations;
- the load and shape bounds: S5/S11 hard limit, S6 every eligible ayah within 90 days and S7 maximum gap ≤ 67 days at feasible budgets;
- the state machine at 250 seeds × 40 steps.

No lateness, coverage or gap bound was loosened in any phase. Every attempt that would have needed a looser bound was reverted (E8, E11, E12, E27; §14).

Not re-measured:
- the per-profile tables of `baseline-shape.md`: pieces per day, whole-surah share, short-surah cuts and tails over 82 rows of profile × budget × pattern;
- `baseline-load.md`: 25 journeys, with coverage at 30 and 90 days, maximum gap, late ayah-days, and ranges per old task from month 1 to month 12.

Their harness is kept as `.txt` copies in `fixtures/shape` and `fixtures/load`, outside the suite, and was not rerun. Changes in shape are evidenced only by the pins and the perf-identity diffs quoted in §3 and §6.

## 5. Fragmentation and continuity

- **E15, fragment growth** (S9, bound 1.25×). Before Phase 5 the audit measured about 1.7–2× (`load.md`; in `baseline-load.md`, ranges per old task went from 2.1 to 4.3 in J2 and from 2.5 to 4.5 in J4). Run for this report (5 juz at 30 min, mixed): month 12 has 4.17 stretches per old-review task against 2.37 in month 2, a ratio of 1.76. That equals the measurement made after E9, E10 and E14. It is still above the bound, and the pin stays.
- **Fixed:** E9 (short surahs whole or another day), E10 (one surah in mushaf order within a day), E14 (young passages of a surah share a due phase).
- **Open:** E11 (a short tail of a passage left for another day), E12 (one late passage turns off whole-surah walking) and E13 (neighbouring passages keep their own due days, so a surah's strengthening days may not be read together). These are the remaining sources of the growth.

## 6. Retention and workload

- **Retention.** There is now one Needs attention rule (D-F): repair tier or past the deadline, never by heart, with "Developing" kept apart. The four screens that show weakness agree (`health.test` X3, four cases). Future-dated reviews are due today, never fresh (E3). A long ayah now graduates at the worst of its parts' ratings, and a part rated Forgot repeats (E32). Still open:
- E8/U4: a weak stretch is hidden by the passage mean, and a recited head can make the tail look late.
- E21: settled is rarely reachable.
- E27: at about 5 min, just-forgotten material can wait for rescue.
- **Workload.** Fresh days were already within the hard limit; rebuilt days now are too (E29; trim order fixed in `4205f23`). A skipped kind spends nothing (E30). There is no rescue beyond the basis (E34). Do more no longer repeats today (E7). FRESH_SHARE's rounding is the documented rule (E16). `minutesNeeded`, `overloadedOf` and `planLevers` are unchanged.
- **Plan answers that moved on purpose.** perf-identity was re-recorded only for stated changes:
- E19: exactly the 43 of 67 cases built at 13:00 or 14:00;
- E7: `extraChoices`, 58 lines;
- E9: 19 keys;
- E10: 10 forecast keys;
- E14: 39 keys (outlook and trace due days; `buildPlan` unchanged);
- E25: `weakSpots`, 61 of 67 cases.

E24 and E32 moved no key.

## 7. Regression test results (run for this report, HEAD `a6224c6`, 2026-12-03)

| Suite | Result |
|---|---|
| `npm test` | 157 suites passed, 2 skipped (159); 2,729 tests passed, 310 skipped (3,039) |
| `npm run test:long` | 159 of 159 suites passed; 3,281 of 3,281 tests passed |
| `npm run bench` | 2 of 2 suites passed; 54 of 54 tests passed |
| `LONG=1 ENGINE_DEFECTS_PLAIN=1 npx jest src/lib/engine-defects.test.ts -t E15` | 1 failed, 28 skipped. The pin was run plainly, so its failure is expected: 4.172 received against ≤ 2.958 (1.25 × 2.367) |

Earlier phase gates, from CLOSURE:
- test:long: 3,267 tests (Phase 5); 3,271–3,272 (Phases 5 and 6); 3,279 (Phase 7); 3,281 (Phase 6 deletion, alongside npm test at 2,729 passed and 310 skipped).
- bench: 54 benches green at every gate.
- State machine: 200 × 40 per phase, and 400 × 40 for Phase 4.

## 8. Mutation results

Every mutation was killed.

| Phase | Mutation | Failing test |
|---|---|---|
| 1 | old title rule restored (`pieces[0].title`) | titles.test Q2 |
| 2 | `resolveCompletion` credits the live task | state/completion E1 |
| 3 | `planningView` returns `now` unchanged | engine-defects E19, planning-view |
| 4 | `rebuildDay` ignores the basis | engine-defects E4–E34 group (2 of 6) |
| 5 | `inSurahOrder` not applied | engine-defects E10 |
| 5 | short-surah rule in `walk` off | engine-defects E9 |
| 5 | young due day not moved to the surah's earliest | engine-defects E14 |
| 6 | last part's rating used alone | engine-defects E32 (D-K) |
| 6 | a Forgot part advances the record | engine-defects E32, E32 (D-K) |
| 6 | deletion in progress keeps the re-chained count | engine-defects E32 (D-K, deletion) ×2 |

## 9. Performance

`npm run bench`, run for this report: all 54 benches pass their budgets.

- **`rebuildPlan` (action).** Medians are 0.04 / 0.10 / 0.52 / 0.87 / 0.96 ms for beginner / 1 juz / 10 juz / 25 juz / 30 juz over 2 years. The worst is 1.0 ms against a 4 ms budget. This bench times the engine's `rebuildPlan`. The store's daytime rebuild now replays the day's basis (`dayBasis`) and builds twice: the store bench shows `skipTask` at 10 juz as 20 ms in total, with `buildPlan` 2 × 2.0 ms (the basis plan and the rebuild). The sources record no pre-Phase-4 value for that store step, so no before/after is given.
- **Still over their phone target**, all listed `OVER_TARGET` exceptions and inside their Node budgets:
- `planStatus`: 12.9 / 20 ms;
- `summarizePlan`: 13.2 / 20 ms;
- `forecast 8 (Today)`: 10.3 / 15 ms;
- `finishWindow (3 days in 5)`: 24.8 / 35 ms.
- `passageOutlook` takes 1.0 / 2 ms. In Phase 7, `weakSpots` was 1.5 / 3 ms once only listed passages were measured.
- No Hermes timing (`/dev/perf`) was run for this report.

## 10. Migration and backup compatibility

- **No schema change.** No `migrate()` block and no SQL migration were added.
- **One new stored field: `Task.fp`** (the shown task's fingerprint), inside the saved plan JSON. It is optional and read tolerantly: a done record without it (from before fingerprints) resolves as `already` and is never credited twice. `readPlan` drops malformed fields as before.
- **Long-ayah ratings** add no field. They are read from the log's existing undo data (`l`, `p.r`). Legacy Forgot entries that advanced the record are passed over.
- **Recovery** (E22, E23) reads existing undo records; nothing new is written for it.
- **The backup format is unchanged** (`BACKUP_VERSION` not raised), and the round-trip property tests pass.
- **E36, unresolved.** With the clock set back two days, the two later days' saved plans fill the backup's newest two slots, so today's plan is left out. The impact is limited: only after a set-back clock does a same-day restore rebuild today's plan without its done marks. Progress and the log are intact, and nothing is lost. Neither fix was taken:
- keeping a week of plans changes the documented two-plan contract and 11 backup tests;
- choosing plans by the clock breaks the backup hash's independence of when the backup is taken.

## 11. Independent review findings and resolutions

- **Plan revision 2** (adv-plan.md, hunt.md): 19 plan problems and six defects, resolved in revision 2.
- **Plan revision 3**: 29 problems (4 critical, 14 major, 11 minor), none rejected, all resolved in revision 4 (`d5bf2f5`). The four critical problems:
- the basis rolled back progress but not the agenda (309 of 400 seeds differed);
- the per-kind split was undefined;
- S3 failed on every stopped old review;
- the floor would have held a future planning day for up to 7 days.
- **Phase 1 review** (`4187385`):
- old review is heard in its reading order;
- the scrubber never lands between stretches;
- overlapping stretches are recited once.
- **Phase 2 review** (fixes in `7ef41a1`):
- an extra is never credited twice;
- a recited task is no longer skipped;
- extra ids are unique on the floor day;
- trimmed extras drop `then` and `relearn`;
- `already` is checked before stale.
- **Phase 3 review** (fixes in `fcdd046`):
- the first future-record rule (read as 60 days old) made the day overloaded; it was replaced by "due today, not late";
- the corrected-clock rule excuses only a real day recited on;
- days emptied by skips stay counted;
- one excused set serves the plan and the estimates.
- **Phase 4 review** (`4205f23`):
- the corrected-clock excuse applies only while a set-back is seen, in the last look's zone and within its window, so no day is excused by moving west;
- trim order is the walk's end first, then rescue, never late, check or assigned pieces;
- today's set days apply at every rebuild (D-G);
- a deletion rebuilds on the day's basis.
- **Device check** (`06b8fb7`): Recite came back on the saved task, and a second Save recorded it twice. Fixed: a done task is never credited again, and Recite never opens on one.
- **Phases 5–7** were gated by the suites, the mutations and the perf-identity diffs recorded in CLOSURE. No separate review report is recorded for them.

## 12. Simulator verification

iPhone 16e only.

| Checked | Result |
|---|---|
| E2 playback of exactly the shown stretches | verified |
| E17 titles, E18 new-lines naming | verified |
| Stop early, rebuilds during the day, restart | verified |
| Task sheet coverage | gap found (the sheet did not list every stretch); fixed in `8a8593c` |
| Recite reset | seen once; it was a development reload, not a defect |
| Double credit after returning to Recite | found; fixed in `06b8fb7` |

Not verified on a device:
- the smallest and largest phones;
- large text;
- Recite's refusal lines;
- clock changes and midnight;
- Phases 5–7: short surahs, piece order, young phases, long-ayah ratings, and the attention rule on screens.

CLOSURE still marks E25 "device check pending".

## 13. Remaining limitations

- The feasibility-dependent bounds (S6, S7, S9) hold only at budgets at or above `neededMinutes`. Below it, the app says overloaded and the measured LONG regression bounds apply.
- S9 (fragment growth) and S13 (rescue at every budget) are not met (E15, E27).
- The basis plan falls back to the passage-level rule when a recitation of the day has no undo record (older rows, a partial restore).
- The shape and load baselines were not re-measured after the correction (§4).
- `docs/SCHEDULING_CONTRACTS.md` §6 was updated with this report: deletion while a long ayah is in progress is to the design; deletion after graduation is still open.
- Device coverage is one phone (§12).

## 14. Unresolved defects: the tradeoff each faces and what would unblock it

| Id | Tradeoff | Owner decision that would unblock it |
|---|---|---|
| E8 (U4) | Taking the tier from the weak stretch changes whole-passage scheduling and breaks the needed-minutes, reason and shape assertions. U4's softened head sits above the repair line, so U4 still fails | Approve the construction change of PLAN §7.9: the weak stretch scheduled as its own piece in `compose` (rescue or repair on the stretch, the rest at its own tier), accepting its effect on the needed-minutes figure |
| E11 | A tail rule finishes the passage but raises the all-juz year-long steady lateness to 6.65 days (bound 5) | Whether the steady-lateness bound may move to about 7 days to finish passages, or the tail is instead solved by construction (E13's due phases) |
| E12 | Keeping whole-surah walking with late material either drops late-first or roughly doubles erratic lateness (8.5 → 15.2 days) | Whether a lateness bound may move for whole-surah review, or a construction redesign is wanted (a whole-surah walk that pays late pieces first) |
| E13 | Not attempted. A due phase per surah moves the due days of every passage and needs the bounded target day of PLAN §7.4 | Confirm D-A's bound (how early a passage may come back to join its surah) so it can be built and measured |
| E15 | A consequence of E11–E13, with no direct fix | Follows the E11–E13 decisions; or accept a measured bound (now 1.76×) in place of 1.25× |
| E21 | Not attempted. Settling needs a Solid 14 days apart, while firm intervals are shorter | Whether settling may be earned over the firm interval actually scheduled, accepting longer intervals for more material |
| E27 | Rescuing just-forgotten material at about 5 min breaks lateness (erratic 15 juz at 30 min: 23.5 → 33.6 days; two goal runs) | Whether S13 may give way to lateness at the smallest budgets, or it waits for E8's weak-stretch obligation |
| E32 (graduated deletion) | Un-graduating needs the final entry's progress event dropped from the replay and its undo rewritten, so later deletions and backup round trips stay exact | None needed (D-K is decided). It is engineering work on `rewind` with its property tests |
| E36 | Keeping more plans changes the backup contract; choosing plans by the clock breaks the backup hash's time independence | Whether the backup may keep a week of plans (a format change with its tests), given the impact is limited to a same-day restore after a set-back clock |
