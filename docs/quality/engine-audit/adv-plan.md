# Adversarial review of docs/quality/engine-audit/PLAN.md

I reviewed the plan at commit 666390b, in worktree agent-a99af375de9f5d5ce. The fixtures are in `scratchpad/engine-audit/adv-plan/`; to rerun one, copy it into `src/lib/` together with the `fixtures/oblig/zz-audit-oblig-gen.ts.txt` generator, saved as `src/lib/zz-audit-oblig-gen.ts`.

Labels: **CONFIRMED** means a fixture reproduced it, or for a logical contradiction, an exact line reference proves it. **SUSPECTED** means it comes from reasoning only.

---

## A. Defects that are misdiagnosed or that change a documented rule

### A1. CONFIRMED: E5 (F3) has a different main cause from the one PLAN gives
**Challenges:** §3 E5, and §6.3's funding fix.

PLAN puts the cause at `plan.ts:2487` (recent's room) and suspects a double subtraction at `2538/2540`. Neither is the main cause of F3.

**Fixture:** `zz-adv-e5.test.ts`, seeds 1–400 of the oblig generator. Each run recites the old task, then rebuilds.

```
plans with old+rescue: 125; rescue gone after old recited: 51; of those, fresh day had late material: 50
seed 26 120min late=true oldLeft=119.17 oldTask=111.90 rescue=5.40
  fresh   old … | recent … | rescue:5.40m:2849-2852
  rebuilt old* … | recent … | new:7.20m:5713-5714      ← rescue's minutes went to new lines
```

**Mechanism (from the code):**
- On a late day, the minutes for late material are `extra` (`plan.ts:2588`). They are granted only when `!skip.has('old')`.
- Once old review is recited, `old` is a closed kind, so `extra` becomes 0.
- But `spentOld` (`2431`) still holds the late minutes the old task spent.
- So `baseLeft = min(oldDay − spentOld, free)` (`2540`) goes to 0.
- Then `oldLeft` is 0, and rescue needs `oldLeft > EPS` (`2597`), so it disappears.

**The suspected double subtraction is real, but it is a second, smaller cause.** In the backlog branch:
- `backlog` (`2535`) is summed over `old`, which already leaves out the passages touched today.
- `oldDay − spentOld` then removes them again.
- The lines `2538/2540` cited in PLAN do not double-subtract in the min branch: `min(a − x, b − x)` takes `x` once.

The 51/125 rate here differs from PLAN's 16/298. The generator and its filter differ; the mechanism is the same.

**Change to the plan:**
- Correct E5's root cause to: `extra` gated on the old kind still being open (`2588`), plus `spentOld` counting the late minutes it paid. The backlog double count is secondary.
- The Phase 3 funding rule must keep late-material minutes and rescue's share separate, so that closing old does not zero them.
- Add the case "old recited on a day with late material: rescue kept" as a named S10 test.

### A2. CONFIRMED: E4/E6's fix overturns an invariant written in CLAUDE.md, and only part of it goes to the owner
**Challenges:** §6.3, §11 D-D, and §5 ("changes none of them unless listed in §11").

CLAUDE.md, under Invariants → "A completed task is a frozen record", says that `rebuildPlan` "leaves passages touched today out of pending tasks". Passage-level exclusion (`plan.ts:2427`) is therefore a documented rule, not an accident.

D-D asks only about recent review after new lines. §6.3 applies ayah-level holdout to every kind, plus skips, asides and extras.

**Change:** make D-D a general decision, "ayah-level holdout for all kinds", list the CLAUDE.md line that changes, and get the owner's sign-off before Phase 3.

### A3. CONFIRMED (contradiction in the plan): S3 cannot be met as written
**Challenges:** §8 S3 and §10 ("Rebuild ≡ fresh").

S3 says: "A rebuild never drops an obligation that a fresh build at the same instant (holding out only what was recited) would schedule."

That cannot hold, for two reasons:
- A fresh build with the recited ayahs held out still builds the closed kinds. After the old review is recited, it would build the next stretch of the walk. `compose` refuses to rebuild a closed kind (`plan.ts:2414–2422`), and CLAUDE.md requires that.
- A fresh build spends the whole budget again. A rebuild has only the minutes that are left.

A property written literally from S3 either fails on every day, or gets weakened later.

**Change:** restate S3 as: "for each kind neither completed nor skipped today, the rebuild's pending coverage ⊇ (the fresh build's coverage for that kind − today's recited ayahs), within that kind's funded minutes". The funded minutes also need a definition; see A4.

### A4. SUSPECTED (gap in the spec): "the fresh-build allocation" is not defined on a rebuild
**Challenges:** §6.3, the "funded from its fresh-build allocation" rule.

`scheduleOf`/`allocate` read the snapshot, and the snapshot changes after a recitation:
- A rescued passage leaves `weakShare` (`split.slowed` can go from halved to none).
- Recited passages leave `backlog`.

So "the fresh build's split" is one thing taken from the morning's snapshot and another taken from the current one. PLAN says no new state is persisted, so the morning split can only come from the saved plan (task minutes) or from replaying the undo.

**Change:** pick one source. The simplest is each kind's minutes in the previous plan, kept by kind. For a kind absent in the morning, the current split. Write S10 against that source.

### A5. CONFIRMED (by code): the plan contradicts itself on intentional repetition
§7.2 allows "the recent floor on top of a new task's last ayahs" in the same day. §8 S2 forbids any ayah being both pending and done the same day.

**Change:** S2 should exempt only named rules, and §7.2 should list them. Otherwise one of the two gets quietly weakened during implementation.

---

## B. Recommended changes that break another guarantee

### B1. CONFIRMED (by code): ayah-level holdout does not reach the whole-surah walk
`allOf` (`plan.ts:2455–2464`) reads every memorized ayah of a passage and ignores FRESH_SHARE. It switches to `ayahsOf` only if an ayah is in `blocked`.

`FRESH_SHARE` holds nothing out when the interval is 1 (`floor(1 × 0.5) = 0`, `2443`).

So a holdout written in `ayahsOf`, or one that leans on FRESH_SHARE, still lets `walkWhole` re-read ayahs recited today. That is the same mechanism as E7's 11 re-asked ayahs, which come from `allOf`.

**Change:** Phase 3 puts today's recited ayahs into `blocked`, or into a mask that both `ayahsOf` and `allOf` honour. Its S2 property must run with `keepWhole` true, meaning days with nothing late.

### B2. SUSPECTED: ayah-level holdout can turn the tail of a stopped old review into a same-day rescue fragment
Today, a partial old review closes the old kind and its passage is excluded. Under the new rule the unrecited tail becomes eligible again.

The only open kind that can take it is rescue, which reads the passage mean (`2594–2596`) with `atLeastOne`. So a slipping passage stopped halfway comes back that day as a 1–3 ayah rescue task. That is a classification flip (old → rescue) and exactly the kind of tail Phase 4 sets out to remove.

**Change:** add a rule: a passage partly recited today in a closed kind stays out of the other review kinds until tomorrow. Or rescue skips passages touched today. Add the test "stop the old review halfway in a slipping passage, rebuild: no rescue on that passage".

### B3. CONFIRMED (by code): "Do more goes through `rebuildPlan`" cannot work
Do more is offered only once nothing is pending (`extra.ts:89`), so old and recent are already closed. `rebuildPlan` never builds a second task of a closed kind, so it would offer nothing.

`compose` already has the right tool: its `extras` argument, which today excludes passages without closing kinds (`2416–2422, 2427`).

**Change:** build Do more as `compose` with an open agenda, today's done tasks passed as held-out coverage (ayah level, per B1), and no closed kinds. Do not use `rebuildPlan`.

### B4. CONFIRMED (fixture plus code): "whole or tomorrow" and S8 run into PULL_SHARE and REPAIR_FLOOR
**Challenges:** §6.4, D-B, S8, and Phase 4.

S8's exception is "unless the surah alone exceeds the day's review room". But rescue and pulled pieces are capped at PULL_SHARE of older review (`plan.ts:593, 2600, 2743`), which is half that room or less (a quarter or an eighth when overloaded). That cap is a CLAUDE.md rule.

A short surah larger than its cap but smaller than the room has two outcomes:
- It is taken whole, which breaks PULL_SHARE.
- It waits for "tomorrow". Tomorrow has the same budget and the same cap, so it waits indefinitely, until the walk reaches it.

**Fixture:** `zz-adv-rescue-short.test.ts` (Juz 29–30, with one weak surah):
- At 8 minutes, today's rescue already uses all of half the older review: Al-Fajr 1–30 takes 3.78 of about 7.6 minutes.
- At 5 minutes it does not happen at all.
- Any extra limit on rescue starves the weakest material first.

D-B ("split only past its deadline") applies the same wait to every repair passage longer than its cap. In balanced focus, `repairFloor` is off (`2477`), so a repair piece deferred while new lines go ahead is "due repair waiting for new work". That is the floor's rule (c).

**Changes:**
- Limit D-B and S8 to SHORT_SURAHS.
- State which wins, PULL_SHARE or wholeness, and route the excess through the existing SHORT_OVER_MAX / SHORT_FLOOR rule.
- Long passages keep prefix-plus-continuation, as E11's tail rule does.
- G4's lateness gate must include budgets of 5–10 minutes.

### B5. SUSPECTED: the construction rules can each spend the same day allowance
Several Phase 4 rules may run past the budget by up to `dayAllowance`:
- "finish a tail ≤ allowance";
- "short surah whole";
- `walkWhole`'s `Math.min(dayAllowance, over)` (`2575`).

If each one checks the allowance separately, a day can exceed G1.

**Change:** one shared allowance counter per day. Make the G1 property in `walk.test` run with all Phase 4 rules on.

### B6. CONFIRMED (by code): D-A option (b) works against E21 and the Phase 6 settling fix
- Settling needs a Solid at least `SETTLED_GAP_DAYS` (14) after the last review (`strength.ts:109`).
- E21's own cause is "the walk takes firm passages early".
- Option (b) has the run read on through resting passages whenever the day has room, and bounds a reciter with no new work by the budget rather than the cycle share.

So firm material gets read more often, and fewer firm passages ever reach settled. Option (b) also raises every strengthening-only reciter's daily load from the cycle share to the whole budget. That is a sustainability change the owner should see as a number.

D-A has no phase in §13.

**Change:**
- Give D-A a phase after Phase 6.
- Simulate (b) for 365 days and report the firm → settled median and the daily minutes before and after.
- Offer the owner (b) with the lap still capping resting passages, so they are read only when due within the lap.

### B7. CONFIRMED (by code): `dayStart` has to reach every engine reader, and noon is the better instant
**Challenges:** §6.5 and Phase 5.

The forecast already plans future days at `noonOf(day)` (`forecast.ts:183–186`), and Do more does the same (`extra.ts:73`).

If the store plans at `dayStart` while the Why sheet (`why-sheet.tsx:25,54`), `passageOutlook` (Recite, Weekly insights, Mushaf, Juz), `explainPlan`, `sessionNew` and `addExtra` keep the store's `now`:
- `whyOf` would explain a different plan from the one shown, which breaks the CLAUDE.md rule that `whyOf` reads the same plan;
- tomorrow's forecast (noon) would differ from tomorrow's real plan (`dayStart`) by 12 hours of decay.

A further constraint: today's recitations are stamped after `dayStart`. `effectiveStrength` clamps negative gaps (`strength.ts:51`), so that is safe today. But any future-stamp detection for E3 must compare against the wall clock, never against the engine's instant.

**Change:**
- Use `noonOf(dayKey(now))` as the one instant, the same as the forecast.
- List every caller in Phase 5, as found by grepping for `explainPlan`, `whyOf`, `passageOutlook`, `sessionNew` and `addExtra`.
- Add the metamorphic test "forecast day 1 equals tomorrow's real plan".

### B8. SUSPECTED: the clock guard as specified cannot be enforced, and has no undo path
**Challenges:** §6.2, C5, and E3.

Offline, nothing can tell at write time that the clock is ahead. "Cap at the trusted clock" only works once the clock has been corrected. ret.md's version raises two further problems:
- It re-stamps future `last_reviewed_at` "to now". That records a review today with no evidence, which brief §34 rules out.
- Its other clamp, `max(previous reviewedAt, …)`, works in the opposite direction.

The plan says nothing about future-dated `review_log` times and day credit (streak, Weekly insights) for a clock set forward. `floorDay` covers only a clock set back.

Travel itself does not conflict, since stamps are UTC milliseconds.

**Change:**
- Make the guard read-side: the engine treats `reviewedAt > wall now` as unknown or stale (due now), and writes nothing.
- Leave log and day credit for a forward clock as an owner DECISION.
- Test the order: forward clock, recite, correct the clock, then delete the entry, so that rewind does not bring the future stamp back.

### B9. SUSPECTED: completion bound to the shown task needs the day and a data generation
- The store already credits the day a recitation began (`store.tsx:1210–1219`, `resolveRecitationDay`). §7.4's `completeTask(shown, …)` signature leaves the day out.
- A restore or Start over between showing and saving would credit a stale shown task onto restored data, and move `agenda.walk` to a stale `resume`.

**Change:** the contract takes `(day, shown, …)`. It refuses when the data generation changed (restore, Start over, or `importAll`) or when the shown task's day is no longer that day's plan. Add a store case: Recite open across midnight, and Recite open during a restore.

---

## C. Foundations I tried and could not break

### C1. CONFIRMED holds: S2 and by-heart exclusion under the features left out of the original search
**Fixture:** `zz-adv-overlap.test.ts`. 300 seeds for each of six variants, with up to 6 recitations each and a rebuild after every one. The variants:
- by heart (161 days with items);
- a lighter day;
- Only new today (72 days);
- Only review today (72 days);
- the old review stopped halfway (185 cut tasks);
- skip, then recite.

Result: **no findings**. There was no overlap, no review of an unmemorized ayah, and no by-heart ayah outside a check piece.

Not exercised: by-heart checks never came due (0 check pieces), and neither teacher checks nor edits mid-day were in the sequences. Both are still open (Phase 0).

---

## D. An observation that bears on §5 and §7.2

### D1. CONFIRMED: FRESH_SHARE stops rescue of Forgot material for days at small budgets
**Fixture:** `zz-adv-rescue5.test.ts`. Al-Balad recorded at 0.3 (effective 0.29, repair), recited 3 days ago, inside Juz 29–30.

```
5 min: repair interval 10 → no rescue (old: Al-Mulk + 3 "overdue" pieces of 0.89 material)
6 min: interval 8 → no rescue
7 min: interval 7 → rescue Al-Balad 1–20
```

`ayahsOf` drops every ayah recited within `floor(interval × 0.5)` days (`2443–2447`), and rescue reads through `ayahsOf` (`2599`).

So the weakest passage, at Forgot level, is neither rescued nor walked, while standard material is pulled ahead of it.

This contradicts §5's "lapses need sooner return" and the precedence of rescue (3) over old review in §7.2.

**Change:** add it to E8/E16 (Phase 6). Exempt rescue and repair from FRESH_SHARE beyond one day. Re-run D1 as a test.

---

## E. Tests, thresholds, ordering and complexity

### E1. Shape targets need definitions, or they are impossible
These targets cannot be met as worded:
- **Recent holes = 0:** holes are legitimate at unmemorized gaps, asides, by heart and FRESH_SHARE.
- **`surah2pcs` = 0:** recent and old legitimately meet in one surah.
- **`1ayahPc` = 0:** one memorized ayah is a legitimate single-ayah piece.

**Change:** define each metric over eligible, not-recently-recited, memorized coverage only, within one task.

### E2. Thresholds that no baseline supports
- S9's 1.25× has no baseline behind it.
- S7's "60 + 7" has no baseline behind it either.

§9 says thresholds come from baselines, so set each one from Phase 0's measurements, or label it a DECISION.

### E3. Phase ordering
- Phase 5 (one instant) should come before Phases 3–4. Otherwise S3/S10 and the shape metrics are measured on plans that change with the hour, and perf-identity is re-recorded four times instead of three.
- D-A needs a phase, after Phase 6 (see B6).

### E4. Complexity
`lib/coverage.ts` is justified: eight copies, and joiners that disagree. A new `RecitationOrder` type is not needed. `stopped.ts:45 rangesInOrder(task)` already gives each piece in recitation order; Recite can hand that to the player for E2.

### E5. Missing scenarios to add to Phase 0
1. A late day with the old review recited first, then rescue (A1).
2. The old review stopped halfway in a slipping passage, then a rebuild (B2).
3. `keepWhole` days with something recited today in an interval-1 passage (B1).
4. A weak short surah at 5–10 minutes (B4, D1).
5. Recite open across midnight, and during a restore (B9).
6. Forward clock, then recite, then a deletion (B8).
7. Forecast day 1 equal to the real next day (B7).
8. By-heart checks that come due inside the rebuild sequences.
9. A teacher check auto-applied while Recite is open.
