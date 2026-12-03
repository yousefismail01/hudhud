# Adversarial hunt: engine via the real store (at 666390b)

Worktree `agent-a484e02f0190ca624`, reset to 666390b. No file under `src/` was edited. The temporary tests are not committed. Copies of the tests, the outputs and the run logs are in `engine-audit/hunt/`.

## What was generated

**`zz-hunt-fuzz.test.tsx`** (copied to `hunt/`): seeded xorshift random sequences through `mountStore`, using the real store actions over the real SQLite.
- **Setups (7):**
  - Juz 30 solid at 20 min.
  - Juz 30 plus 67–69 shaky at 30 min.
  - Juz 30 weak at 10 min.
  - Juz 29–30 at 45 min.
  - A long ayah: 2:1–281 memorized, Al-Baqarah pinned, 5 min.
  - Overloaded: juz 1–10 shaky and juz 26–30 solid, 30 min.
  - Relearning: 78 and 80 marked Memorizing.
- **Actions (about 40):**
  - Recitation and skips: complete (any rating, `upTo`), skip, undoSkip.
  - Plan levers: setAside/bringBack, Today only on and off, startPause/endPause, markByHeart/reviewAgain, addGoal (surah or juz, 1–60 days)/updateGoal/removeGoal, setAssigned (memorize or review, with or without a due day)/clear, setFocus, minutes, motives, pinNext.
  - Teacher checks: applyCheck on random stretches and on ranges of today's pending tasks.
  - Edits: markRanges (random, far, and on pending task ranges, to any state), undoEdit, deleteEntry of today's latest row.
  - Extras: doMore new and review, reciteNow, logSession.
  - Days, launches and data: nextDay (advanceTo), restart, exportData then restoreFrom, startOver followed by onboarding.
- **Checked after every step:**
  - No ayah in two pending tasks, nor pending beside done the same day.
  - No unmemorized ayah in review, and no memorized ayah in new work.
  - No by-heart ayah in review outside a check piece.
  - Set-aside material out of its kind unless returned early.
  - No new work on a lighter day, and Today only honoured.
  - A kind skipped today is not rebuilt.
  - Duplicate task ids.
  - The budget hard limit (max(3, 10%) over the highest minutes set that day, the long ayah exempt).
  - completeTask of a pending task never resolves null.
  - Optionally (`HUNT_RESTART=1`), restart after every action gives an identical plan.
- **Volume:** seeds 1–300, 1000–1199 (restart check), 2000–2299 (autoHeart on), 3000–3419, 5000–5499 and 8000–8299 (restart, restore and startOver). That is about **2,320 sequences and 85,000 actions**.

**`zz-hunt-focus.test.tsx`**: 16 hand-shrunk fixtures (A–N); their output is in `hunt/focus-output.txt`.

## New CONFIRMED defects (not E1–E26)

### H1 (P1). Do more / Memorize now during a long ayah overwrites its progress and learns out of order
Fixture J: 5 or 10 min a day, 2:1–281 memorized, Al-Baqarah pinned.
- **Day 0:** `new` is "Al-Baqarah 282, day 1 of 6", recited Solid, so `longAyah={289,6,1}`. Do more new then offers "Al-Baqarah 283, day 1 of 3" (extra-1); reciting it gives `longAyah={290,3,1}`.
- **Day 1:** the plan gives "Al-Baqarah 283, day 2 of 2", and 283 is memorized before 282.
- **Day 2:** "Al-Baqarah 282, day 1 of 7". The day already spent on 282 is lost.

Fixture I reproduces it with minutes raised after part 1. At exactly 5 min from setup, Do more returns null (fixture D).

**Root cause:**
- In a session, the learn mask holds out everything recited today (`withRecitedToday`, plan.ts:2996).
- So `wanted(agenda.longAyah.ayah)` is false and `going` is null (plan.ts:2999). `nextPortion` then starts the next long ayah.
- recitation.ts:190 writes the new `longAyah` over the one in progress. The agenda holds a single slot.

### H2 (P1). Rebuilds ignore new work already done when sizing review, breaking the budget's hard limit
- **Fixture A** (20 min): old 6.0 plus new 15.0. Recite new, then an edit adds juz 29 memorized. The rebuilt old review is 11.6 min ("An-Naba to An-Nasr, in parts"), so the day totals **26.6 against a limit of 23**.
- **Fuzz seed 5160** (30 min): the done new is 32.5, and undoSkip rescue builds old 28.0 plus rescue 1.8, a **total of 62.2 against a limit of 33**.
- **Seed 167** (60 min): undoSkip old after new is done gives old 56.4 plus new 17.1, a total of 73.5 against 66.
- **Seed 115:** a minutes change made after a recitation (correctly not applied) is picked up by the next unrelated rebuild (a logSession), and old grows from 21.2 to 59.3.

**Root cause:** `free = budget - spentReview - recentTaken` (plan.ts:2539) and `room = reviewCap - recentTaken - spentRecent` (plan.ts:2536) never subtract the minutes of done or closed **new** tasks. On a fresh build new work only gets what is left, so the pair is bounded. Related to E5's spent-minutes accounting, but this is a distinct path, a cap violation rather than an inversion.

### H3 (P2). Skipping old review shrinks the pending rescue to one ayah on any later rebuild
Fixture N: juz 1–10 shaky, juz 26–30 solid, 30 min.
- **Start:** old 25.6 and rescue "Al-Baqarah 229–231" (236–238).
- **Skip old, then an assignment sync:** rescue becomes "Al-Baqarah 229" (236 only). An edit elsewhere gives the same result.
- **Fixture M:** recite the rescue, skip old, then delete the rescue's entry. The rescue comes back with 1 of its 3 ayahs, although deleting should leave the task pending again as it was.

Two ayahs rated weak are silently dropped from the day.

**Root cause:** the skipped old's minutes count as spent older review (`spentOld`, plan.ts:2431), so `baseLeft` (plan.ts:2540) is about 0. Rescue is sized as `oldLeft × PULL_SHARE` with the one-ayah minimum (plan.ts:2600).

### H4 (P2). Undo skip of review under "Only new today" makes it vanish and turns its minutes into new work
Fixture L, on the same setup:
1. Recite the rescue, skip old, then delete the rescue entry. This gives new 3.0 plus rescue 0.5.
2. Set `setTodayOnly('new')`. Now `skipped=old,rescue`.
3. `undoSkip('old')` returns true. Old is in neither the plan nor `skippedToday`, `only` stays 'new', and **new grows from 3.0 to 29.1 min** (Al-Ma'idah 112–117).

This persists across a restart. The day's count loses the old task, and review minutes are spent on relearning.

**Root cause:** store.tsx:2044 recognises a kind dropped by Today only via `only.kinds`, which holds only the kinds pending when it was set. Old had been skipped by hand before, so `unskip` runs. Then compose's `only === 'new'` still excludes old (plan.ts:2422), and `ONLY_DROPS` (agenda.ts:342) is not consulted.

### H5 (P2, needs an owner decision). A long ayah ignores the rating on every part but the last, where Forgot restarts the whole ayah
Fixtures F and H:
- **Parts 1 to n−1:** Forgot on a part still advances to the next day ("day 2 of 12" rated Forgot is followed by "day 3 of 12").
- **Last part:** Forgot clears `longAyah` and leaves the ayah NotStarted, so it starts over at "day 1 of 3". Two full cycles were observed for 2:283.

For 2:282 that is 12 more days.

**Root cause:** recitation.ts:160–163 (`inPart` writes no rows whatever the rating) and recitation.ts:190 (the last part sets `longAyah` to null even when the ayah stays NotStarted). No doc comment states this rule, and the only test (recitation.test.ts:294) covers ordinary new lines.

### H6 (P3). Extras are never re-validated when progress changes
A pending extra keeps its ranges after an edit, a teacher check, an undo or a deletion. This showed up in 9 of every 10 sequences that edited an extra's ayahs, and fired from about 25 different actions.

Fixture B:
1. Recite now review An-Naba, then mark An-Naba Not started.
2. The review extra "An-Naba" stays pending **beside a new task "An-Naba 1–8"**, so the same ayahs are in two pending tasks.
3. Reciting the extra logs "An-Naba, old, solid, **80 noor**", but the ayahs stay NotStarted (nothing credited).

The reverse case also happens: a new extra over ayahs later marked memorized. Doing Do more new while an extra is stale can return overlapping extras (seeds 237 and 284).

**Root cause:** `rebuildPlan` keeps extras exactly (by design, extra.ts:20–27), and nothing re-checks them against the snapshot. Mostly user-induced, so P3. The 80 noor plus a History row for nothing is the visible part.

## SUSPECTED
- **S1. A teacher check rated Forgot over today's pending old review re-sizes the walk past the cap.** Seed 240: 60 min, done new 60 plus old 6.0. A weak check on 5673–5758 rebuilt old at 8.1, total 68.1 against 66. This is probably H2 again (the done new is not subtracted), not separately shrunk.
- **S2. reciteNow review accepts by-heart material** (39 sequences in the autoHeart run) and puts it in an ordinary review extra. The user chose it, and a Shaky then ends by heart. Probably intended; noted only.

## Areas that held (no violation in about 2,320 sequences)
- **Restart:** after every action across 200 sequences, the restarted plan was identical.
- **Today's plan, structurally:** no duplicate task ids, no kind skipped today rebuilt, no new work on a lighter day.
- **Ayah states:** the plan's own tasks never put an unmemorized ayah in review or a memorized ayah in new work.
- **Asides:** set-aside material stayed out (returned early excepted).
- **autoHeart:** on launch it never put by-heart ayahs into ordinary review.
- **Goals:** add, move and remove mid-day, met by an edit, past-day refusals, juz and surah goals on partly memorized material.
- **Assignments:** appearing and disappearing mid-day.
- **Focus and motives:** changes mid-day.
- **Relearning:** after Forgot then an edit (setup 7).
- **Recovery actions:** restoreFrom an earlier export mid-day, startOver followed by onboarding, deleteEntry, undoEdit.
- **completeTask:** never resolved null for a pending task.

The walk-cursor and "obligations versus a fresh build" invariants were not instrumented separately; E4–E6 already cover them.
