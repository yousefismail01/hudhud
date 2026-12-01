# Scheduling audit

An audit of how Hudhud plans memorization, recent review and older review, and how the plan holds up across reciters. Written 2026-12-01 against `redesign/reference` (b0292f7). No engine or app code was changed; one long simulation suite was added (`src/lib/scheduling-audit.test.ts`, section 6).

Three kinds of claim are kept apart throughout:

- **(T) Traditional practice**: the sabaq / sabqi / manzil structure as commonly taught in hifz circles: a daily new lesson; the last weeks' lessons recited often; the rest of what is memorized recited in a rotation (a manzil) so that the whole comes round regularly. Practice varies by teacher; nothing here depends on a particular school.
- **(S) Broadly accepted learning science**: spaced practice retains better than massed practice (the spacing effect); actively recalling material strengthens memory more than re-reading (retrieval practice / testing effect); forgetting is fast at first and slows, and each successful spaced retrieval slows it further. No precise rates are claimed here: published curves vary widely with material, learner and measure.
- **(P) This product's assumptions**: every constant below (half-lives, intervals, minutes per line, thresholds). None is "scientifically correct" or incorrect; they are design choices. Where the code gives a reason it is quoted; where it gives none, that is said.

## 1. The algorithm as built

### Units

Length is lines of the Madinah print (`AYAH_LINES`, `src/data/quran.ts:178`); cost is minutes per 15 lines; the unit of work is the passage (ruku', 556 of them). `overview()` (`src/lib/overview.ts:6-21`) reports ayahs, juz *by length*, `pages` (15-line units) and `sections` (passages kept in full); `juzCounts` counts a passage in the juz it begins in. These are distinct quantities with distinct names; no screen re-counts (CLAUDE.md invariant).

### Memory model (`src/lib/strength.ts`)

| Rule | Where | Value | Rationale in code |
|---|---|---|---|
| Rating → strength | `CONFIDENCE_STRENGTH` :20 | solid 0.9, shaky 0.6, Forgot 0.3 | none given |
| Decay | `effectiveStrength` :47 | `s · 0.5^(days / halfLife(s))` | "Stronger material decays more slowly" (:6) |
| Half-life | `halfLifeDays` :38 | 20 + 80·s up to 92 d at 0.9; linear to 240 d at 1.0 | "a settled page (1.0) left for 60 days is still 0.84, solid" (:31) |
| Solid climb | `strengthAfter` :84 | max(prev, 0.8)+0.07, capped 0.9 | "reciting it daily … shows only that it is fresh" (:67) |
| Firm / settled | :74-77 | solid after ≥ 5 d gap → 0.95; after ≥ 14 d on firm → 1.0 | "holding a page after days away is what shows it is really kept" (:66) |
| Shaky / Forgot | :85 | resets to 0.6 / 0.3 whatever was earned | none given |
| Display bands | `confidenceOf` :52 | solid ≥ 0.75, shaky ≥ 0.45 | none given |

The (S) direction is honoured: spacing is rewarded (strength above 0.9 is earned only with gaps), and decay slows as strength rises. The numbers are (P). The learned forgetting curve (`memory-model.ts`) is gated off (`LEARNED_IN_PLAN` false; its gate failed), so every reciter decays by the same formula; only minutes per line are personalised (`lib/pace.ts`, via `settings.speed`).

### The plan (`src/lib/plan.ts`)

Pipeline: `settleAgenda` (`agenda.ts`) → `survey` (cost every passage) → `allocate` (review first, new work gets the rest) → the walk (older review in mushaf order from the stored `agenda.walk`) → `compose` (tasks `old`, `recent`, `new`, `rescue`; relearning is `new` with `relearn: true`). `scheduleOf` is the one place tiers, intervals and due days are worked out.

| Concept | Constant (plan.ts line) | Value | Rationale in code |
|---|---|---|---|
| Review cost | `STRONG_PAGE_MINUTES` / `SHAKY_PAGE_MINUTES` :403-404 | 1.5 / 3 min per 15 lines; strong from 0.75 (:409) | "Starting assumptions only: each reciter's own pace … scales them" (:400) |
| New / relearn cost | `NEW_LINE_MINUTES` / `RELEARN_LINE_MINUTES` :406-407 | 4 / 2 min per line | none beyond the above |
| Sabqi (T) | `RECENT_DAYS` :412 | memorized ≤ 14 days ago: daily | none given for 14 |
| Young material | `YOUNG_DAYS` :423, `YOUNG_EVERY` | 14-30 days: every 3 days (New first: 6) | "as a teacher's sabqi keeps the last weeks close" (owner's decision 2026-11-30, :413-422) |
| Manzil cycle (T) | `BALANCED_CYCLE_MIN/MAX` `focus.ts:43-44`, review share :46 | 7-30 days, chosen so review aims within half the day | :425-429 |
| Tier intervals | `TIER_FACTOR` :623 | repair 0.5×, standard 1×, firm 2×, settled 4× the cycle | "lets a juz known for years … rest while newer material gets the attention" (:616-622) |
| Tier thresholds | `FIRM_FROM` / `SETTLED_FROM` :624-625 | recorded strength 0.93 / 0.99 | sit between `strengthAfter`'s rungs |
| Caps | `MAX_INTERVAL_DAYS` :627, `FIRM_MAX_DAYS` :633 | 60 / 40 days | firm: "40 days still leaves it solid, 0.76; 60 days would let it drift to shaky" (checked: correct) |
| Spread | `INTERVAL_SPREAD` :639 | ±15 % by passage number | avoids passages coming due together |
| Late | `DEADLINE_SLACK_DAYS` :584 | interval + 7 days | "for rest days and the walk's day-to-day unevenness" |
| Repair / rescue | `REPAIR_BELOW` :492, `RESCUE_BELOW` :507 | 0.65 / 0.45 effective | none given |
| New slowed | `HALVE_NEW_ABOVE` / `PAUSE_NEW_ABOVE` :493-494, `SLOW_FROM_PAGES` :503 | repair share > 30 % halves, > 50 % pauses; only from 10 pages memorized | beginner reasoning quoted at :495-502 |
| Budget guarantee | `DAY_OVER_MINUTES` / `DAY_OVER_SHARE` :552-553 | max(3 min, 10 %) over, except one indivisible ayah | — |
| Pull share | `PULL_SHARE` :572 | rescue / pulled pieces ≤ 50 % of older review | "so after an absence … the walk still moves on" |
| Lap | `LAP_MARGIN` :594, `LAP_MAX_DAYS` :606 | estimate × 1.25, 1-60 days | "so a slow week does not leave it short" |
| The floor | `FLOOR_RECENT_DAYS` :455, `REPAIR_FLOOR` :456 | last 3 days' lines always reviewed; forgotten before new; due repair never waits | :434-454 |
| New portion | `MAX_NEW_LINES` :504, `NEW_END_UNDER/OVER` :517-518 | ≤ 45 lines; ends on a ruku' end within 70-110 % | :509-516 |

`minutesNeeded()` is the single "minutes a day needed" figure (`planStatus` and `summarizePlan` share it; with no target date it is the minutes to keep everything memorized within its deadlines); `overloaded` means the budget cannot keep it "even at the longest cycle" (`plan.ts:2718`).

## 2. Simulations

**Set-up.** `run()` in `src/lib/scheduling-audit.test.ts` drives `simulate` (`src/lib/testing-sim.ts`: `settleAgenda` → `buildPlan` → `applyRecitation` → `withRecitation`, as the store does) with `DEFAULT_SETTINGS` (whole Quran, Balanced, every weekday, no target) and the budget varied. Starting progress: nothing; Juz 30; Juz 26-30; Juz 16-30; all 30 juz, each juz by `mixedStart` (strength 1 / 0.95 / 0.9 / 0.7 by a fixed draw, last reviewed 0-45 days ago). Retention: *solid* 90/8/2 % solid/shaky/Forgot on review, new lines never Forgot; *mixed* 70/20/10, new Forgot 5 %; *forgets* 50/25/25, new Forgot 15 %. Attendance: daily; one missed day a week; 7-day and 21-day gaps from day 30; erratic (35 % of days missed by a fixed draw). The plan is always recited in full on attended days. Settings say every day; the missed days are not configured as rest days.

**Measures.** *Planned*: sum of `Task.minutes`. *Over*: days over budget + allowance (none, in any run) and the largest excess. *Split*: share of planned minutes by kind. *Gap*: the most calendar days any memorized ayah had gone unreviewed, over the whole run and from day 120 (365-day runs) or 60 (90-day runs), after the starting backlog. *Late*: passages whose due day is more than 7 days past (an approximation of "past deadline"; firm/settled due days are their caps). *Recover*: days after returning until the late count is back to its pre-gap maximum. *No-new*: attended days without a `new` task while the goal is unmet, and the longest run of them. *Needed*: `planStatus().neededMinutes` on day 0 and the last week; *OL*: `overloaded`.

### 2a. Level × budget, mixed ratings, daily, 365 days

| Start | Min | Avg planned | Max over | New/Recent/Old/Rescue % | Gap (steady) | Late steady avg / max | New lines | No-new days (run) | Needed d0 → end | OL d0/end |
|---|---|---|---|---|---|---|---|---|---|---|
| nothing | 10 | 9.4 | 2.8 | 49/33/16/2 | 55 | 0.4 / 6 | 415 | 66 (9) | 35 → 30 | –/– |
| nothing | 20 | 19.5 | 2.9 | 52/31/15/2 | 60 | 0.3 / 9 | 973 | 5 (1) | 35 → 30 | –/– |
| nothing | 30 | 29.0 | 3.0 | 52/30/17/1 | 60 | 0.6 / 12 | 1386 | 7 (2) | 35 → 11 | –/– |
| nothing | 60 | 58.2 | 6.0 | 53/29/17/1 | 59 | 0.7 / 15 | 2804 | 13 (4) | 0 → 29 | –/– |
| nothing | 90 | 87.2 | 8.9 | 53/30/16/1 | 60 | 1.0 / 32 | 4211 | 11 (1) | 0 → 39 | –/– |
| Juz 30 | 10 | 8.8 | 1.6 | 37/31/30/2 | 61 | 0.4 / 5 | 299 | 128 (15) | 30 → 30 | –/– |
| Juz 30 | 30 | 29.0 | 3.0 | 49/28/22/1 | 59 | 0.7 / 14 | 1304 | 3 (1) | 1 → 12 | –/– |
| Juz 30 | 90 | 87.9 | 8.4 | 51/28/19/1 | 61 | 0.7 / 12 | 4119 | 3 (2) | 1 → 40 | –/– |
| 5 juz | 10 | 8.8 | 1.0 | 5/5/82/8 | 73 | 2.4 / 19 | 83 | 329 (87) | 30 → 30 | –/– |
| 5 juz | 20 | 18.8 | 2.6 | 29/20/46/5 | 61 | 0.6 / 4 | 543 | 79 (7) | 30 → 30 | –/– |
| 5 juz | 30 | 29.5 | 3.0 | 39/23/35/2 | 61 | 0.9 / 18 | 1070 | 30 (8) | 7 → 15 | –/– |
| 5 juz | 60 | 61.0 | 6.0 | 47/26/25/2 | 61 | 1.2 / 26 | 2609 | 12 (5) | 7 → 39 | –/– |
| 5 juz | 90 | 90.9 | 9.0 | 48/27/23/2 | 63 | 0.9 / 34 | 4015 | 7 (4) | 7 → 44 | –/– |
| 15 juz | 10 | 9.6 | 0 | 0/0/82/18 | **163** | **180 / 206** | 0 | 365 (365) | 30 → 33 | OL/OL |
| 15 juz | 20 | 19.4 | 0 | 0/0/90/10 | 81 | 23 / 57 | 0 | 365 (365) | 30 → 30 | –/OL |
| 15 juz | 30 | 28.8 | 2.7 | 9/7/80/5 | 60 | 1.8 / 9 | 319 | 210 (36) | 20 → 20 | –/– |
| 15 juz | 60 | 59.8 | 6.0 | 32/18/46/4 | 60 | 1.4 / 8 | 1759 | 23 (5) | 20 → 43 | –/– |
| 15 juz | 90 | 90.0 | 8.9 | 39/22/37/2 | 61 | 1.4 / 11 | 3209 | 11 (4) | 20 → 47 | –/– |
| 30 juz | 10 | 9.6 | 0 | 0/0/69/31 | **359** | **458 / 480** | – | – | 46 → 91 | OL/OL |
| 30 juz | 20 | 19.4 | 0 | 0/0/86/14 | **171** | **317 / 360** | – | – | 46 → 67 | OL/OL |
| 30 juz | 30 | 29.4 | 0 | 0/0/92/8 | **110** | **168 / 247** | – | – | 46 → 48 | OL/OL |
| 30 juz | 60 | 58.9 | 0 | 0/0/96/4 | 60 | 2.2 / 37 | – | – | 46 → 33 | –/– |
| 30 juz | 90 | 87.3 | 0 | 0/0/98/2 | 56 | 2.8 / 54 | – | – | 46 → 40 | –/– |

(Juz 30 at 20 and 60 minutes behave like their neighbours; full rows are in the JSON the suite writes with `SCHED_OUT`.) Over 556 passages, a late count of 168-458 means a third to four-fifths of the Quran is past its deadline every day.

### 2b. Retention × attendance, 30 minutes, 90 days (gaps from day 30)

| Start | Retention | Attendance | Active | New/Rec/Old/Res % | Gap (all) | Late max / steady avg | New lines | No-new run | Recover (days) |
|---|---|---|---|---|---|---|---|---|---|
| 5 juz | solid | daily | 90 | 48/23/28/1 | 57 | 58 / 4.9 | 324 | 8 | – |
| 5 juz | solid | gap 21 | 69 | 46/15/37/1 | 52 | 84 / 0.8 | 240 | 8 | 3 |
| 5 juz | solid | erratic | 52 | 43/13/42/2 | 57 | 58 / 18.7 | 168 | 8 | – |
| 5 juz | mixed | daily | 90 | 42/22/35/2 | 58 | 58 / 0.7 | 283 | 8 | – |
| 5 juz | mixed | weekly miss | 77 | 41/18/39/2 | 62 | 58 / 1.5 | 237 | 8 | – |
| 5 juz | mixed | gap 7 | 83 | 40/19/39/2 | 52 | 58 / 0.8 | 247 | 8 | 0 |
| 5 juz | mixed | gap 21 | 69 | 37/15/45/3 | 60 | 60 / 0.4 | 187 | 8 | 1 |
| 5 juz | mixed | erratic | 52 | 26/8/64/2 | 61 | 58 / 10.2 | 100 | 9 | – |
| 5 juz | forgets | daily | 90 | 34/20/38/8 | 61 | 58 / 1.1 | 207 | 8 | – |
| 5 juz | forgets | gap 21 | 69 | 31/13/49/7 | 59 | 71 / 0.3 | 150 | 8 | 3 |
| 5 juz | forgets | erratic | 52 | 16/7/69/9 | 53 | 58 / 5.8 | 66 | 11 | – |
| 15 juz | solid | daily | 90 | 31/15/52/2 | 61 | 14 / 0.5 | 207 | 16 | – |
| 15 juz | solid | weekly miss | 77 | 24/9/63/3 | 64 | 23 / 4 | 138 | 17 | – |
| 15 juz | solid | gap 7 | 83 | 26/13/58/3 | 61 | 18 / 1.0 | 162 | 16 | 3 |
| 15 juz | solid | gap 21 | 69 | 23/7/66/4 | 76 | 69 / 9.4 | 122 | 16 | 15 |
| 15 juz | solid | erratic | 52 | 10/2/84/3 | 75 | 80 / 38.9 | 40 | 28 | – |
| 15 juz | mixed | daily | 90 | 7/4/85/4 | 61 | 17 / 3.8 | 80 | 20 | – |
| 15 juz | mixed | weekly miss | 77 | 8/4/83/5 | 62 | 22 / 2.6 | 60 | 25 | – |
| 15 juz | mixed | gap 7 | 83 | 6/3/86/4 | 62 | 16 / 3.1 | 66 | 27 | 0 |
| 15 juz | mixed | gap 21 | 69 | 10/4/81/5 | 81 | 106 / 28.3 | 62 | 25 | **24** |
| 15 juz | mixed | erratic | 52 | 0/0/95/5 | 83 | 85 / 42.6 | 0 | **52 (all)** | – |
| 15 juz | forgets | daily | 90 | 1/1/87/10 | 67 | 33 / 19.2 | 10 | 66 | – |
| 15 juz | forgets | gap 7 | 83 | 2/1/88/10 | 71 | 45 / 23.1 | 10 | 59 | 28 |
| 15 juz | forgets | gap 21 | 69 | 2/1/87/10 | 89 | 147 / 57.6 | 10 | 45 | **33** |
| 15 juz | forgets | erratic | 52 | 0/0/91/9 | 87 | 130 / 99.2 | 0 | 52 (all) | – |

### 2c. The first 30 days at 20 minutes

| Start | Avg planned | New/Rec/Old/Res % | New lines | Late at day 30 |
|---|---|---|---|---|
| nothing | 20.2 | 74/26/0/0 | 112 | 0 |
| Juz 30 | 20.1 | 53/22/23/2 | 80 | 0 |
| 5 juz | 18.7 | 27/8/60/6 | 43 | 0 |
| 15 juz | 19.2 | 0/0/91/9 | 0 | 77 |
| 30 juz | 19.3 | 0/0/93/7 | – | 213 |

### What held everywhere

- **The budget guarantee**: 0 days over budget plus allowance in all 65 runs (23,000+ simulated days); the largest excess was 3 min at ≤ 30 min budgets and 9 min at 90 (the 10 % rule). Days are rarely under-filled (average planned 88-101 % of the budget).
- **No starvation when the budget suffices**: whenever the budget is at least the day-0 "needed" figure, every memorized ayah came round within 63 days after the starting backlog (cap 60 + spread/slack) and late passages averaged under 3. The suite asserts this.
- **Sabaq / sabqi / manzil proportions** for a reciter with room to learn: about half new, 28-33 % recent, 15-25 % older review (T-consistent: the recent lessons are recited most).
- **New work halts and resumes**: with frequent Forgot ratings at 15 juz, new work nearly stops (10 lines in 90 days; repair share above `PAUSE_NEW_ABOVE`) and review absorbs the time; with a 21-day gap new work resumes as late material clears.

## 3. Findings

### High

**H1. With too little time for what is memorized, a large share of the Quran is permanently late and the oldest material goes far longer than any interval.** Whole Quran at 30 min: 168 of 556 passages late on an average day, longest unreviewed 110 days; at 20 min 317 late, 171 days; at 10 min 458 late, 359 days (§2a). 15 juz at 10 min: 180 late, 163 days. `overloaded` is raised (correctly) and review takes the whole day, but nothing changes in *how* the shortfall is distributed. The rotation is also about twice as slow as a plain round-robin would be at the same minutes: 604 pages at 1.5-3 min/page is a 30-60 day lap at 30 min, yet the longest gap is 110 days. Likely cause (inferred, not traced line by line): rescue and repair (the 0.5× interval tier) take 8-31 % of the time and keep returning to the weakest passages, while strong material decays into repair in turn. Under (S), spaced retrieval of everything at a longer interval generally beats repeated work on a subset; under (T), a manzil that cannot be finished is usually lengthened (a longer rotation) rather than abandoned piecewise.
*Recommendation*: when `overloaded`, switch the walk to an explicit round-robin lap over all memorized material sized to the budget (the lap the minutes allow, beyond `MAX_INTERVAL_DAYS`), cap rescue/repair to a smaller share (e.g. a quarter of older review), and say on screen how long the rotation now is. This changes plans: owner's decision, `perf-identity` re-recording, `test:long`.

### Medium

**M1. "Needed" and "overloaded" disagree.** 15 juz at 20 min: day 0 says 30 min needed but `overloaded` is false; within the year it is flagged, the plan has done no new work all year (365 no-new days) and averages 23 late passages. 5 juz at 10 min: 30 needed, never overloaded, yet the steady-state gap reached 73 days (past the 60-day cap plus 7 days' slack) and new work was absent for runs of 87 days. `overloaded` asks whether the budget fails "even at the longest cycle" (`plan.ts:2718`), `neededMinutes` asks for deadlines at the plan's cycle; between the two a reciter is neither warned nor progressing. *Recommendation*: flag a third state ("keeping only": budget below `neededMinutes` and no new work possible) in `planStatus`/`lib/shown.ts`. Wording only; no plan changes.

**M2. Attendance is not fed back into the cycle.** The engine plans as if every set day is recited (by design: `Outlook`/attendance change estimates only, CLAUDE.md). With 35 % of days missed but not set as rest days, 15 juz / 30 min goes from 3.8 late passages a day (daily) to 42.6 (erratic), longest gap 61 → 83 days, and new work stops entirely (§2b). *Recommendation*: when recent attendance is well under the set days, either ask (via `lib/asks.ts`) to change the days, or size the lap from observed active days. The second changes plans (owner + `perf-identity`).

**M3. Recovery after a 3-week gap is slow at larger hifz.** 15 juz / 30 min, 21 days away: late passages peak at 106 (mixed) / 147 (often forgets) and take 24 / 33 days to fall back to the pre-gap level; 5 juz recovers in 1-3 days. `PULL_SHARE` (50 % of older review) and the floor are working as written; the time is the arithmetic of a 30-min budget. *Recommendation*: on return from a long absence, show the expected catch-up time (`awayOf` already knows the gap) and offer a temporary higher budget; no plan change needed for the message.

**M4. A single non-solid rating erases earned stability.** `strengthAfter` (`strength.ts:85`) returns 0.6 or 0.3 for shaky/Forgot whatever came before: a settled page (1.0, interval 4× cycle, up to 60 days) rated shaky once becomes repair (0.5× cycle) and must climb back through 0.87 → 0.9 → firm (≥ 5-day gap) → settled (≥ 14-day gap). No rationale is given in the code. Under (S), a lapse on well-established material usually costs less relearning than first learning; under (T) a slip in an old juz is corrected and the juz stays in the manzil. Contributes to H1's repair churn. *Recommendation*: let a shaky rating on firm/settled material drop one tier (e.g. to 0.9) rather than to 0.6. Plan-changing; it should go through the memory-model gate (`memory-eval.test.ts`) with the owner.

### Low

**L1. Standard material is "shaky" on screen while on schedule.** A 0.9 passage at the 30-day cycle is 0.72 effective (`0.9·0.5^(30/92)`) on its due day, under the 0.75 "solid" band, and 0.68 at the 7-day slack; repair starts only at 0.65 (day 43). Internally consistent (deadline 37 < repair day 43), but the reciter sees amber on material the plan considers fine. *Recommendation*: show tiers against due day, or align `confidenceOf` with `REPAIR_BELOW`. Display only.

**L2. Reviewing 15 known lines in 1.5 minutes is a fast assumption.** It is the starting cost until timed recitations teach the pace model; untimed reciters keep it, so `neededMinutes` and the lap may be optimistic for them. The code says these are "starting assumptions only" (`plan.ts:400`). *Recommendation*: consider seeding the review speed from the first few timed recitations more aggressively, or using a more conservative default; plan-changing.

**L3. A review rated Forgot never becomes relearning.** Relearning (`relearn: true`, state Memorizing) arises only from hand-marked forgotten material (`recitation.ts:81-82`); a passage rated Forgot stays Memorized at 0.3 and goes to rescue. In every simulated run relearned lines were 0 while rescue took 1-31 % of time. Two paths for the same thing (a forgotten passage) with different costs (`RELEARN_LINE_MINUTES` 2/line vs review at 3/15 lines) and different screens. Not a bug; worth deciding deliberately.

**L4. "Recent" is reviewed daily for 14 days whatever the budget.** At 10 min a beginner's recent block is a third of the day (33 %), and there were 66 days without new work in the first year (longest run 9). This is (T)-consistent and the floor intends it; at 10 min the cost may feel high. Owner's call.

**Checked and consistent** (no finding): `minutesNeeded` is the only needed figure; firm cap comment numbers (0.76 at 40 days, 0.69 at 60) are exact; `halfLifeDays` matches its comment (92 at 0.9, 0.84 at 60 days for 1.0); `SLOW_FROM_PAGES` 10 × 15 lines is half a ~302-line juz as stated; `overview().juz` is by length (`LINES_PER_JUZ` = total / 30, `plan.ts:3518`), not by juz boundaries, and is labelled so; the budget guarantee held exactly.

## 4. Limitations and unrealistic assumptions

- **Simulated ratings are coin flips**, independent of the memory model's decay: a "mixed" reciter rates 10 % of tasks Forgot whether the material was reviewed yesterday or two months ago. Real ratings correlate with gap and strength, which would make H1 milder for strong material and worse for weak. `pattern: 'expected'` (forecast) or `testing-memory.ts`'s simulated reciters would be the next step.
- **Every task is recited whole** on attended days; partial days, skips and asides are covered by `agenda.test.ts` but not in this matrix.
- **Starting progress** is `mixedStart` (whole juz, hand-marked, 0-45 days since review). Partial ranges from the memorization editor, long ayahs (`agenda.longAyah`), goals, assignments, pauses (lighter days), focus and motives were **not** varied here; they have their own long suites (§6).
- **Not evaluated**: projection accuracy (`projectFinish`/`finishWindow`) against these runs; `device-findings.test.ts` already holds it to within a week of a day-by-day run. The learned memory model (gated off). Pooled priors (unused).
- **"Late"** is approximated as due day + 7 < today from `passageOutlook`; the engine's own `behind` (`planStatus`) may differ slightly for firm/settled passages.
- **Constants are (P) throughout**: half-lives 20-240 days, the 0.9/0.6/0.3 rating strengths, 14-day recent block, 30-day young window, 7-30 day cycle, 60/40-day caps, 4 min per new line, 1.5/3 min per page. Only the young window is documented as an owner's decision after research; the rest give engineering reasons (consistency between rules) but no empirical source. None has been fitted to reciters' data (the memory-model gate exists for that and has not passed).

## 5. Recommended improvements (priority order)

| # | Change | Changes plans? |
|---|---|---|
| 1 | Overloaded mode: explicit round-robin lap over everything memorized sized to the budget, smaller rescue/repair share, rotation length shown (H1) | Yes: owner, `perf-identity` re-record, `test:long` |
| 2 | "Keeping only" status when budget < needed and no new work (M1) | No (status/words; add a `shown.ts` rule and test) |
| 3 | Return-from-absence message with expected catch-up days and an offer to raise minutes for a while (M3) | No |
| 4 | Ask to change set days when attendance is well below them (M2) | No (an ask); sizing the lap from attendance would |
| 5 | Softer lapse rule for firm/settled material (M4) | Yes, through the memory-model gate |
| 6 | Display bands aligned with schedule (L1) | No |
| 7 | Review-speed default / faster pace learning (L2) | Yes |
| 8 | Decide whether a Forgot review should enter relearning (L3) | Yes |

## 6. Automated tests

**Existing** (long, `describeLong`): budget guarantee over 180 days and budgets 5-60, the reviewer's cases over a year, motives and focus keep every guarantee (`walk.test.ts`); skips and asides over 180 days (`agenda.test.ts`); needed-minutes fixed point and summary vs week (`device-findings.test.ts`); goals and assignments over long runs (`goals-plan.test.ts`, `assigned-plan.test.ts`); by-heart checks over 400 days (`heart.test.ts`); real reciters over months (`reciters.test.ts`); short surahs and split scans; the memory-model gate (`memory-eval.test.ts`). Plus `perf-identity.test.ts` fingerprinting 67 reciters.

**Gaps** before this audit: no suite varied memorized amount × budget together over a year; none measured the longest unreviewed gap or the late count in steady state; none covered irregular attendance not configured as rest days, or recovery time after a gap.

**Added**: `src/lib/scheduling-audit.test.ts` (`describeLong`, about 12 s). 65 runs (§2). It asserts (1) the budget guarantee on every day; (2) where the budget is at least the day-0 needed figure, the steady-state longest gap ≤ 60 + `DEADLINE_SLACK_DAYS` days and late passages average < 5; (3) after a 7- or 21-day gap the late count returns to its pre-gap level within 45 days (a regression bound; measured 0-33). `SCHED_OUT=<file>` writes every row as JSON.

Results on 2026-12-01: `npm test` 2076 passed (220 skipped, unchanged); `npm run test:long` 2296 passed, 120 suites; `npx expo lint` 0 warnings; `npm run typecheck` clean.

## Changes 2026-12-01: M4

Owner's decision: Shaky on material whose recorded strength had reached firm (≥ `FIRM_STRENGTH`) now gives 0.9 (standard tier, back sooner, above `REPAIR_BELOW`), not 0.6 (`strengthAfter`). Shaky below firm and Forgot are unchanged. By heart still ends on any Shaky: the recitation names what it rated below Solid (`Recitation.belowSolid`, `CheckOutcome.belowSolid`) and `withRecitation` ends by heart over it; deleting an entry restores by heart only if no later entry rated it below Solid. The memory-model gate (`memory-eval.test.ts`) still passes. Long-suite effect (mixed ratings, 20% Shaky at random): with too few minutes lateness falls (all-Quran at 30 min: late average 167 → 116; the 46-minute hafiz in `reciters.test.ts`: worst late 21 → 8 days, days late while overloaded 58 → 11); with enough minutes demoted passages wait for the walk's lap instead of rescue, so more come late (all-Quran at 60 min: late average 2.2 → 5.3, most 37 → 79), and the hafiz at the needed minutes is 4–6 days late on 4 days the plan does not call overloaded. Four long tests fail on this (see the handback); not yet resolved.

**Follow-up (same day): "back soon" mechanism, in progress.** A Shaky on firm material now records `SOFTENED_STRENGTH` (0.89, lib/strength: a value no Solid gives, so the plan can tell it from a climb to 0.9; the next spaced Solid makes it firm again). The survey flags such a passage (`softened`); `scheduleOf` gives it `softenedInterval` (repair's interval, at least `FIRM_GAP_DAYS`, at most its standard one), `compose` pulls it forward once due as it does due repair, and `loadOf` costs it at repair's interval. It stays standard: no rescue, no repair share. Long tests: walk "new, three juz, order end", goals-plan and the all-Quran 60-minute audit run now pass. Still failing: the hafiz at the needed 46 minutes (late 4-6 days on days 219-222), plus marginal ones (15 juz 30-min recovery 46 vs ≤ 45 days; ten juz at 30 three late days; two motives runs 4 vs ≤ 3 days late). The hafiz case is structural: with 20% Shaky the run is overloaded (needed 47-61) from about day 171 to 216 both before and after M4; before M4 it stayed overloaded throughout (needed 54-74, worst late 21 days) so every late day was forgiven, while with M4 the needed figure falls back to 46 on days 219-222 with the backlog still being paid. Passing it needs either a looser test or `overloaded` counting late backlog (an engine decision for the owner).

## Changes 2026-12-01: M1 and M4 final

Owner's decisions, same day.

**M1: one overloaded rule.** `planStatus().overloaded` and `summarizePlan().overloaded` now both come from `overloadedOf` (lib/plan): true when the budget cannot keep what is memorized at the longest cycle (as before), **or** is below `minutesNeeded()` (so "needs N minutes" is never said beside "not overloaded": 15 juz at 20 min is now flagged from day 0), **or** memorized material is past its deadline (`behind`, the engine's `deadlineDays`): a late backlog still being paid. The needed figure is unchanged and never below `keepFigure`, so adopting it with nothing late clears the flag; a backlog alone keeps it until paid, with `neededMinutes` then at or under the budget. Tests that adopt the figure (`device-findings`, `goals-plan`, `estimate`, the hafiz in `reciters`) now expect `overloaded === behind > 0` there; the fixed-point check skips reciters flagged for a backlog alone (they are asked for no minutes). Follow-up for the UI: Today's pill reads "Needs N min" whenever `overloaded`, so during a backlog alone it can name the current budget or less; it should then say the backlog instead (not changed here).

**M4: the softened mechanism, tuned.** A softened passage now comes back at `SOFTENED_SHARE` (0.8) of its standard interval (about 24 days on the 30-day cycle; at least `FIRM_GAP_DAYS`, at most the standard interval) instead of repair's interval, and `loadOf` costs it exactly at that interval (its minutes weighted 1/0.8 in the standard tier). Shares tried over the long suites: 0.5 (repair's interval, the in-progress version) and 0.7 / 0.75 / 0.85 each left one to five comparisons a day over; 0.8 holds all of them, a narrow optimum. `runTitle` now names a wrapped run whose parts meet as one stretch ("Al-Asr to Al-Fil", not "Al-Humaza to Al-Fil, then Al-Asr"), a case the new timing surfaced in `split.test.ts`.

| Long test (limit unchanged) | Before (in progress) | After |
|---|---|---|
| Hafiz at the needed 46 min (`reciters`) | late 4-6 days on days 219-222, not flagged | no problems; every late day flagged (39 days), worst 14 |
| 15 juz, 30 min, back from 21 days (`scheduling-audit`, ≤ 45) | 46 days | worst 30 (often forgets); mixed 22 |
| Ten juz at 30 min, a year (`reciters`) | 3 late days | late at most 3 days (tolerance), no problems |
| Ten juz at 30, "steady" (both orders, `walk`, ≤ 3) | 4 | 3 |
| Three juz at 10, "New first", order juz (`walk`, ≤ 3) | 3 (failed at 0.75: 4) | 2 |
| All-Quran mixed, a year (`scheduling-audit`) | — | late average 30 min 125, 60 min 4.1 |

Results: `npm test` 2078 passed (220 skipped); `npm run test:long` 2298 passed, 120 suites; `npx expo lint` 0 warnings; `npm run typecheck` clean; `npm run bench` within budgets. `perf-identity` re-recorded (`WRITE_IDENTITY=1`) for these deliberate changes (M4's strengths, the softened interval, the title).

## Changes 2026-12-01: H1

Owner's decision. When `allocate` calls the day overloaded (older review needs more than the budget), `compose` now (1) sizes the walk's lap to the older-review minutes there actually are (before, it used the cycle's `oldMinutes`, which the budget cannot pay, so the lap was estimated short) and lets it run past `LAP_MAX_DAYS` up to `LAP_MAX_OVERLOADED` (400), so resting material the walk passes is taken as it goes; (2) lets rescue, by-heart checks, assigned review and pulled pieces (due repair, late material) share at most `OVERLOADED_PULL_SHARE` (a quarter) of older review between them, rescue alone `OVERLOADED_RESCUE_SHARE` (an eighth, still at least one ayah). Before, each took up to half of what was left, leaving the walk as little as a quarter of the day. Minutes found for late material beyond older review (`extra`) are unchanged. With enough minutes nothing changes (every non-overloaded row is identical). Tried: each share a quarter (no combined cap): all 30 juz at 10 min 310 days; a combined quarter with rescue sharing it fully: 251 (rescue took 22 % of the day); the eighth for rescue gave the best numbers on every low-budget row.

Mixed ratings, daily, a year (§2a's runs; gap = steady longest unreviewed, from day 120; late = passages > 7 days past due, steady average / most; split New/Recent/Old/Rescue %):

| Start | Min | Gap before → after | Late avg before → after | Late max before → after | Split before → after | New lines before → after |
|---|---|---|---|---|---|---|
| 15 juz | 10 | 166 → **102** | 177 → 147 | 198 → 175 | 0/0/84/16 → 0/0/92/8 | 0 → 0 |
| 15 juz | 20 | 68 → 67 | 4.4 → 3.8 | 26 → 23 | 3/2/86/9 → 3/3/85/9 | 80 → 93 |
| 15 juz | 30 | 62 → 62 | 1.3 → 1.3 | 8 → 8 | unchanged | 478 → 478 |
| 15 juz | 60 | 62 → 62 | 1.6 → 1.6 | 15 → 15 | unchanged | 1944 → 1944 |
| 30 juz | 10 | 354 → **240** | 448 → 450 | 470 → 469 | 0/0/69/31 → 0/0/90/10 | – |
| 30 juz | 20 | 163 → **113** | 306 → 256 | 339 → 319 | 0/0/87/13 → 0/0/90/10 | – |
| 30 juz | 30 | 99 → **62** | 125 → 107 | 208 → 156 | 0/0/93/7 → 0/0/92/8 | – |
| 30 juz | 60 | 58 → 58 | 4.1 → 4.1 | 83 → 83 | unchanged | – |

At 10 and 20 minutes for the whole Quran a lap cannot fit inside a 60-day interval, so most passages stay "late" by this measure whatever the order; the longest gap is the figure that moves (now about 1.7 × a plain rotation at 10 min, 1.4 × at 30, from 2.5 × and 2.1 ×). One overloaded row is worse: 5 juz at 10 min, gap 62 → 69, late average 0.9 → 1.5 (most 4 → 15): with rescue capped lower, weak passages wait longer for the walk. The 2b retention × attendance runs (30 min) pass unchanged in their bounds.

`scheduling-audit.test.ts` now asserts the low-budget gap (`LOW_BUDGET_GAP`): 15 juz at 10 min ≤ 108; 30 juz at 10 / 20 / 30 min ≤ 252 / 119 / 66, the measured 102 / 240 / 113 / 62 plus about 5 %.

Results: `npm test` 2078 passed (220 skipped); `npm run test:long` all passed but `perf-identity` (24 fingerprints, this deliberate change), re-recorded with `WRITE_IDENTITY=1`, then 69/69; `npx expo lint` 0 warnings; `npm run typecheck` clean; `npm run bench` within budgets.

## Changes 2026-12-01: M2

Owner's decision. Attendance now reaches the day's plan, one way only: as the store plans the day it sets `Agenda.attendance` to lib/attendance's `share` (the last 28 days' share of set days recited, rest and lighter days left out, blended towards 1 while there is little history, at least 0.2; in memory only, never saved), and `scheduleOf` finds the cycle for active days × that share (`allocate`'s `recitedDays`, the argument the projection already used). With fewer days really recited the cycle lengthens, so intervals and due days are ones the reciter can meet, the day's older review is larger and new work gets what is left. Whether the day is overloaded (H1's rotation, rescue capped at an eighth) is still asked of the set days: letting missed days switch it on left the weakest material later (15 juz that often forgets, erratic: 93.8 late). Tried and dropped: scaling older review by 1/share in `compose` (double counts the cycle), and lengthening the walk's lap by the share (15 juz mixed erratic 36.7 → 51). `passageOutlook`, `explainPlan` and `cycleOn` read the same share, so what the screens say comes back on a date is what the plan does; `planStatus`, `minutesNeeded` and the projection do not. No share, or 1, is exactly the plain plan: every daily row in §2a/§2b is identical and `perf-identity` passes unchanged (its agendas carry no share). `simulate` sets the share as the store does.

30 min, 90 days, steady late average from day 60 (most in brackets), before → after:

| Start, retention | Weekly miss (6 of 7) | Erratic (35 % missed) | New lines, erratic |
|---|---|---|---|
| 5 juz, solid | 4.7 → 5.3 | 24.8 (45) → **7.6** (16) | 167 → 171 |
| 5 juz, mixed | 1.5 → 1.2 | 9.7 (24) → **1.4** (9) | 127 → 148 |
| 5 juz, often forgets | 1.7 → 0.8 | 5.4 (13) → **1.2** (8) | 76 → 91 |
| 15 juz, solid | 4.0 → 1.0 | 38.9 (80) → **4.6** (17) | 40 → 43 |
| 15 juz, mixed | 2.6 → 4.0 | 36.7 (59) → **21.4** (41) | 0 → 0 |
| 15 juz, often forgets | 31.3 → 23.9 | 76.0 (100) → 81.5 (118) | 0 → 0 |

15 juz mixed, erratic, a year: late average 8.5 → 7.2, new lines 142 → 133, longest steady gap 72 → 74. (The audit's 42.6 for this run was before M4/H1; on 2026-12-01 before this change it measured 36.7.) 15 juz at 30 minutes on two days in three is about 20 minutes a day, where §2a's daily run also leaves 14.5 late at day 90; the 15 juz that often forgets is past what those minutes keep, and is a little worse. `scheduling-audit.test.ts` asserts the erratic late average (`ERRATIC_LATE`): the measured figures plus about 10 %.

**Today's pill.** Since M1 `overloaded` can be true for a late backlog alone with the minutes already at or over `neededMinutes`; the pill then read "Needs N min" for N ≤ the current minutes. It now comes from `minutesPill` (lib/shown, tested): "Needs N min" only while N is over the day's minutes, otherwise "Catching up", whose minutes sheet says "Your minutes are enough. Late review is being caught up."
