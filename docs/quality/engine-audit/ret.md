# Retention, completion, determinism, temporal (brief §17–§20)

Investigator: retention/completion. Base: 666390b, worktree `agent-a85fd77d580bf9495`. No production file was changed.
Fixtures (copied here, also in the worktree, never committed) are in `engine-audit/ret/`:

| Fixture | What | Output |
|---|---|---|
| `zz-audit-ret-trajectory.test.ts` | retention trajectories through `simulate` (the real engine, day by day) + pure ladder | `trajectories.txt` |
| `zz-audit-ret-settle.test.ts` | how long all-Solid material stays firm before it can settle, 3 inventories, 365 days | `settle.txt` |
| `zz-audit-ret-mixed.test.ts` | passages whose ayahs hold different recorded strengths | `mixed.txt` |
| `zz-audit-ret-props.test.ts` | credit-coverage and determinism properties over 4 scenarios × 120 simulated days | `props.txt` |
| `zz-audit-ret-clock.test.ts` | a recitation stamped by a clock set forward | `clock.txt` |
| `zz-audit-ret-store.test.tsx` | the real store (SQLite, fake timers, restart): completion after a rebuild, unrelated settings, repeats, skip/undo, delete/replay, spring-forward DST, missed days | `store-probes.txt` |

Run: `OUT=<file> npm test -- <path>` (TZ=America/New_York).

---

## 1. Retention model as it is

### 1.1 Mechanics (code)

- **Per ayah**: `state`, recorded `strength` (0–1), `reviewedAt`, `memorizedAt` (`snapshot.ts`).
- **Rating → strength** `strengthAfter` (`src/lib/strength.ts:104-111`): memoryless except for the firm/settled rungs.
  - Forgot → 0.3, Shaky → 0.6, except Shaky on recorded ≥ 0.95 → 0.89 (softened, M4).
  - Solid → `min(0.9, max(prev, 0.8) + 0.07)`; spaced ≥ 5 days from ≥ 0.89 → 0.95 (firm); spaced ≥ 14 days from ≥ 0.95 → 1.0 (settled); never lowers.
  - New lines: first Solid 0.9, Shaky 0.6; Forgot on new lines stays NotStarted (`recitation.ts:80-86`).
- **Decay** `effectiveStrength` (`strength.ts:49-53`): `s · 0.5^(days/halfLife(s))`, half-life 20 + 80·s up to 0.9 (92 d), rising to 240 d at 1.0. A fixed formula; the learned model is gated off (`LEARNED_IN_PLAN` false).
- **Intervals are not derived from decay.** `scheduleOf` (`plan.ts:1646-1682`): a passage's tier comes from the passage's *average* effective strength (repair < 0.65) and *average* recorded strength (firm ≥ 0.93, settled ≥ 0.99) (`plan.ts:925-934`, `tierOf`); its interval is `cycle × TIER_FACTOR` (repair 0.5, standard 1, firm 2, settled 4; `plan.ts:681`), the cycle being chosen by the budget (7–30 days plain), ±15 % jitter per passage, caps 40 (firm) / 60. Softened (any ayah at 0.89) and tier standard → 0.8 × standard (`plan.ts:1656`). Due = calendar day of the passage's *oldest* review + interval.
- **Rescue** picks the weakest passage by average effective strength < 0.45 (`plan.ts:2593-2596`).

### 1.2 Trajectories (real engine; Juz 28–30 at 0.9, 30 min, keep only, cycle 7; passage 523 = Al-Mulk 1–14)

From `trajectories.txt` (columns: day, calendar gap since last recitation of the passage, tier and interval at that day, recorded and effective strength of its first ayah *before* the rating, rating given).

| Sequence | Observed |
|---|---|
| All Solid | d2 standard 7d → d15 firm (0.95) 13d → gaps 10,14 → d62 settled (1.0) 26d, then every 21–25 d, effective at review 0.93–0.94 |
| Forgot once, then Solid | d2 Forgot 0.3 → d3 repair 3d → **one Solid gives 0.87 standard** → 0.9 → firm at d33 → settled at d58: Forgot to settled in 8 weeks |
| Repeated Shaky | repair 3d interval for 240 days, recorded 0.600 every time, effective 0.58 at each review: no progression and no escalation |
| Repeated Forgot | repair/rescue every 1–4 days for 120 days at 0.3; the material stays *Memorized* (never relearning) |
| Alternating Solid/Shaky | oscillates repair 3d ↔ standard 7d indefinitely (0.6 ↔ 0.87); never firm after the first slip |
| Solid ×3 then Shaky then Solid | firm → Shaky softened 0.89 standard 6d → Solid at gap 13 → firm again; then **firm for 87 days and 7 Solid reviews (gaps 6–13) before one gap of 17 lets it settle** |
| Away 90 days | firm 0.95, effective 0.628 after 99 days (repair) → **one Solid → settled (1.0), interval 26**: promotion reads the recorded, not the decayed, strength |
| Settled, one Shaky | 0.89 standard 6d → Solid gap 6 → firm → firm for ~95 days (gaps 9–14) → settled at d125 |

Pure ladder: half-lives 0.3: 44 d, 0.6: 68 d, 0.9: 92 d, 0.95: 166 d, 1.0: 240 d. 0.9 material at 30 days (the plain plan's longest standard interval) is 0.718, below `confidenceOf`'s 0.75 "solid" line; at 43 days it crosses repair (0.65). 0.6 never sits above repair (0.582 after 3 days).

### 1.3 Assessment and limits

- Intervals are a **budget-driven rotation with tier multipliers**, not a forgetting-curve schedule; the decay formula only decides tiers and rescue. Its half-lives are stated assumptions (strength.ts:27-33), never measured (memory-model gate failed). Any "retention" figure the UI derives from `effectiveStrength` is notional precision (two to three decimals of a formula). No interval here should be claimed optimal.
- Ratings are **memoryless** apart from the rungs: no lapse count, no ease. Consequences: (a) Forgot → one Solid → 0.87 (a 0.57 jump), firm five days later; (b) repeated Shaky/Forgot never escalates (to relearning, or to a smaller unit) and never decays the interval further; (c) alternating ratings oscillate. These are model properties, not code bugs: **DECISION FOR OWNER** whether a lapse history should shape intervals (it would need the memory-model gate or a simple lapse counter in the undo-backed log).
- **Grouped ranges**: one rating applies to every ayah of the task (`applyRecitation`, `recitation.ts:150,160-165`); "Which parts?" (`rate-parts.ts`) lets the reciter name passages, offered only for Shaky/Forgot on tasks of more than one passage. An old review can be a whole juz (fixture C2b: "Juz 29, 22 sections"): one Forgot sets 431 ayahs to 0.3 unless the reciter picks parts. This is the session rating projected onto every ayah, i.e. per-ayah precision the data does not have. RECOMMENDATION: keep per-ayah storage but treat a whole-task rating on a multi-passage review as the passage-level evidence it is (e.g. prompt Which parts? before saving a Forgot on > N passages, or cap a whole-task Forgot to Shaky when no part is named). DECISION FOR OWNER.
- **Partial completion**: verified clean in the pure layer (see §2.2): no ayah outside the recited prefix is credited.

---

## 2. Completion contract as it is

`completeTask(taskId, rating, startedAt, seconds, parts, upTo)` (`store.tsx:1371-1392`) → plan queue → `recite` (`store.tsx:1195-1360`):
1. Ignore if another completion is in flight (`completing` ref).
2. Resolve the day (`resolveRecitationDay`: the day begun if today or yesterday, floored by `floorDay`), load that day's plan.
3. **Find the task by id in the plan as it is now** (`store.tsx:1221`), trim by `upTo` with `stoppedTask` against progress now (`:1223`). Not found / not a stop point / done → **return null, write nothing** (`:1224-1230`).
4. Compute (`applyRecitation`, pure), commit in one transaction (`saveRecitation`: rows, log + undo, plans, settings, freezes), publish; on failure restore the early-published plan ref and rethrow.

Existing store tests already cover: commit failure leaves memory and DB unchanged (store.test 228, 255, 1168), double tap (331), begun before midnight (290, temporal 233), stop points at every point and delete = never recited (1598–1712), deletion replay (2011–2377), skip/undo (344, 406), rebuild keeps done tasks (489). I did not re-test those.

### 2.1 What my store probes showed (`store-probes.txt`)

| Probe | Result |
|---|---|
| C3 sequential double completion; again after restart; out of order (new before old) | first credited, second null, after restart null, 1 log row: idempotent by `done` |
| C3b complete a skipped task | null (skip removes it from the plan, `agenda.ts:314-327`); after Undo the task is identical and completes |
| C4 recite old, delete the entry, recite again | plan after delete deep-equals the first plan; walk `review_walk` back to null, then 5148 again: replay exact |
| C1 **rebuild during the recitation** | **defect, below** |

### 2.2 Credit coverage properties (pure, `props.txt`)

Over 4 scenarios × 120 days (mixed 1–30 @30 mixed, 20–30 @20 with skips, 26–30 @45 learning, 15–30 @10 partial):
- P1 old review `ranges` == union of `pieces`: 0 mismatches.
- P2 `applyRecitation` writes only the task's own ayahs, review only memorized ayahs: 0 violations.
- P2b every non-final stop point (4,894 checked) credits only the recited prefix: 0 violations.

So **within one task object, only recited coverage is credited and the rest stays due**. The defect is in which task object the store uses.

---

## 3. Confirmed defects

### D1 (CONFIRMED, high) Completion is matched by task id against the plan as rebuilt meanwhile, not the task the reciter saw
- Recite freezes the task when opened (`src/app/recite.tsx:118`, `useState(() => plan.find(...))`) and sends only `task.id` and the stop ayah (`recite.tsx:294`). The store looks the id up in the *current* plan (`store.tsx:1221-1223`).
- Anything that rebuilds today's pending tasks while Recite is open changes what is credited: an auto-applied teacher check (`teacher-checks.ts:85-95` → `applyCheck` → `rebuildPlan`, `store.tsx` applyCheck), a class assignment sync (`social.tsx:312` → `setAssigned` → `commitOrder` → `rebuildPlan`, `store.tsx:2142`), and any settings or agenda action reaching `commitAgenda` (`store.tsx:1844-1858`).
- Fixture C1 (`zz-audit-ret-store.test.tsx`, Juz 28–30, 20 min): shown old review `5105-5147, 5225-5304, 5411-5416`; a check on its first passage at 09:00 rebuilds it to `5148-5184, 5272-5410`. Then:
  - Done with the shown task's first stop (`upTo=5110`): **result null, nothing credited, no log row**; Recite answers null with `router.back()` and no message (`recite.tsx:305-308`). The recitation is lost silently.
  - Done for the whole task: **176 ayahs credited, 143 of them never shown (5148–5410), 96 shown ayahs not credited**; the walk moves to the rebuilt task's resume. False review credit pushes 143 ayahs' due days out by an interval without a recitation; the 96 recited stay due (repeated work).
- Proposed contract: a completion names the coverage recited, not an id. Pass the task object (or its ranges/pieces and a hash) from Recite; the store credits that object when it is still pending-compatible (same id, not done, same day), else refuses with an explicit message. Never return null to a screen without a stated reason. Test: C1 as a regression (rebuild between open and Done; credited set ⊆ shown set; stop point of the shown task honoured or explicitly refused).

### D2 (CONFIRMED, medium) A plan rebuilt later the same day differs from the morning's, and unrelated preferences trigger such rebuilds
- The engine reads the exact instant (`effectiveStrength` in ms, `strength.ts:51`; tiers, per-line cost at 0.75, rescue at 0.45, repair at 0.65 all on decayed strength). The same inputs at noon and at 23:00 give different old/rescue tasks on **34/120, 38/120 and 33/120 days** in three of four scenarios (`props.txt`, P4b; e.g. `old:670-688,704-712,2375-2402,2464-2472` → `old:670-688,704-712,1039-1058`). At the same instant a rebuild is exact (P4a 0 diffs) and builds are deterministic (P3 0 diffs, cache reset and snapshot copied).
- `updateSettings` replans today whenever nothing is done (`store.tsx:1712`), including changes the engine never reads: reminders and time of day (`components/reminders-sheet.tsx:46`, `components/asks.tsx:98`) and the streak goal (`app/streak.tsx:149`, `asks.tsx:82`). Fixture C2: plan at 07:00 `old:5673-5829,5968-6098,6131-6131`; turning reminders on at 22:00 gives `…,6107-6109`. (Appearance and feedback do not touch the plan: C2b, same object, saved plan equal, restart deep-equal by content.)
- Other same-day rebuilds read the new instant too: skip/undo, asides, goals, order, assignments, checks, edits (`commitAgenda`, `planNow(..., true)`).
- Proposed contract: today's plan is a function of (progress, settings the engine reads, agenda, **day**): every build and rebuild for day D evaluates at one canonical instant (the day's start, as `planStatus` already does via `dayStart`, or the plan's first build time saved beside it). And: a settings change that only touches keys the engine does not read does not replan. Tests: P4b with rebuild at 23:00 must equal the morning; store test C2. Check perf-identity impact (it would re-record by design: DECISION FOR OWNER, since plans change).

### D3 (CONFIRMED, medium) Passage averaging hides weak ayahs from repair, rescue and the softened rule
- Tier and rescue use the passage *average* (`plan.ts:925-934`, `2593-2596`); the softened interval applies only when the averaged tier is standard (`plan.ts:1656`).
- Fixture `mixed.txt` (passage 523, cycle 7): half Shaky (0.6) + half settled → **standard 7 d** (each Shaky half alone would be repair 3 d); half softened + half settled → **firm 13 d** (softened ignored); 20 juz @30 min, **a third rated Forgot yesterday (0.3) + rest settled → standard, interval 20 d**, no rescue (avg 0.755 > 0.45).
- Reachable whenever a passage's ayahs are recited apart: the walk dividing a passage (`SPLIT_FROM`), rescue then the walk continuing it (`FRESH_SHARE`), a teacher check on any sub-range (`CheckInput.range`), Log a session on any range. The trajectory fixture shows passage 523 being taken in pieces on different days (recorded strength of its first ayah differs from the passage's tier on d28/d31).
- RECOMMENDATION: tier/rescue from the weakest memorized *stretch* rather than the mean (e.g. repair if any ayah's effective strength < 0.65 weighted by lines ≥ some share; softened if any; rescue on the minimum), or keep the mean but bring the weak stretch alone forward as a piece. Test: the `mixed.txt` cases as assertions (weak share ⇒ interval ≤ repair interval for that stretch).

### D4 (CONFIRMED, low–medium) Firm cannot settle on schedule when its interval is under 14 days
- `SETTLED_GAP_DAYS = 14` (`strength.ts:72`) but a firm interval is 2 × cycle ± 15 % (12–16 days at cycle 7) and the lap rule takes resting firm passages *before* they are due. Promotion then happens only when the walk is late.
- `settle.txt` (all Solid, 365 days): 3 juz @30 (cycle 7): 32 of 81 firm passages have intervals < 14; firm for median 49 days, p90 96, before settling; **239 firm Solid reviews with gap < 14 that could not promote**. 10 juz @30: median 26, p90 50, 291 such reviews. 20 juz @45: median 16, 193. Nothing stays firm forever, but punctuality delays graduation and doubles the review frequency of well-held material, mostly for reciters with few juz or ample time.
- RECOMMENDATION: settle on a Solid spaced at least `min(SETTLED_GAP_DAYS, the passage's firm interval − 1)` days (pass the interval, or the passage's due day, to the rule), or define the gap relative to the interval. Engine change: `npm run test:long` and perf-identity re-record. DECISION FOR OWNER (it changes plans).

### D5 (CONFIRMED in code and pure fixture, low frequency) A recitation stamped by a wrong clock starves material
- `recite` stamps `time = Date.now()` (`store.tsx:1207`) into `last_reviewed_at`; nothing bounds it. `floorDay` (lib/travel) protects which *day* is credited, not the timestamp.
- `clock.txt`: old review recited with the clock a year ahead → Juz 29 recorded 0.95 firm (gap 375 days counted as spacing), due 2027-11-29, **absent from the plan from day +1 to day +400** after the clock is corrected; no decay meanwhile (`effectiveStrength` clamps negative days). A clock set back gives a negative gap: `strengthAfter(0.95,'solid',-20)` stays 0.95, harmless, but `reviewedAt` moves backwards.
- RECOMMENDATION: when the store writes progress, clamp `time` to `max(previous reviewedAt, …)` and, on a detected clock correction (lib/travel already detects "set back beyond a week"), re-stamp future `last_reviewed_at` to now (an edit with undo). Test: store-level clock forward → recite → set back → plan contains the material by its normal interval.

---

## 4. Suspected / to verify

- S1 The foreground's `settleAgenda` may set `replan` (an aside must come back early, judged on `now`), rebuilding today's pending tasks at an arbitrary instant: same D1/D2 exposure while Recite is open. Code path `store.tsx:777-805`; not exercised.
- S2 Repeated Forgot on memorized material never becomes relearning (Memorizing) unless the reciter marks it; it stays in repair/rescue with 1–4 day intervals indefinitely (trajectory "repeated forgot"). Whether that is intended: DECISION FOR OWNER.
- S3 One Solid after a long absence promotes recorded firm material to settled even when its effective strength was in repair (trajectory "away 90 days"). Consistent with "holding after days away shows it is kept"; DECISION FOR OWNER whether promotion should require the decayed strength to be at least standard.
- S4 30-day standard intervals let 0.9 material reach 0.718 (below the 0.75 "solid" display line) by design of the plain plan's longest cycle; screens that show `confidenceOf` will call on-schedule material "shaky" at its due day. Owner of figures should confirm.

## 5. Determinism findings

- Builds: deterministic for identical inputs (P3: 0/480 days differ with the day cache reset and the snapshot copied). No `Date.now`, `new Date()` or `Math.random` in the pure engine files (grep of plan, agenda, order, goals, recitation, stopped, rewind, strength, heart, forecast, extra, assigned, pause, attendance).
- Sorts: every comparator in `plan.ts` (1740, 1801, 2491, 2596, 2621, 2742) ends with a passage-number tie-break; `order.ts:227` ends with rank; `assigned.ts:87` total; goals' met-day sorts rely on stable sort over stored order (deterministic, ties keep input order). `plan.ts:2742` computes `Infinity - Infinity` (NaN) for two `returned` candidates and falls through to the passage tie-break correctly.
- Restart: the saved plan is read back equal by content (C2b, T2). `readPlan` reorders object keys, so identity/`JSON.stringify` comparisons across a restart differ while content is equal: any test or cache comparing serialized plans must canonicalize.
- Instability source: D2 (instant-dependent rebuilds). Float accumulation: minutes are summed in a fixed order with `EPS`; no instance found of an order-dependent sum.

## 6. Temporal findings

- Read first: `temporal.test.tsx` (zone changes, date line, fall-back DST, recitation across midnight, clock by hand) and `travel.test.ts`. Added only what they lack:
  - T1 spring forward (2027-03-14, New York): midnight builds the 14th once; a foreground at 03:01 keeps the plan; a recitation begun 01:58 and saved 03:01 is credited to the 14th; next midnight builds the 15th; streak 2. No defect.
  - T2 ten days away: plans saved only for the last day before and the return day (none for the days away), the return plan is stable across a restart. No defect.
- Set-day changes before/after reciting are covered by store.test 1854/1887; not repeated.
- D5 (clock forward) is the temporal defect found. `isDueOn`/`dueDayOf`/`calendarDaysBetween` are calendar-day based and DST-safe; `effectiveStrength` uses milliseconds (an hour's difference on DST days is immaterial).

## 7. Proposed contracts and invariants (each with its test)

| # | Invariant | Enforcement point | Test |
|---|---|---|---|
| I1 | Credit ⊆ coverage recited: the ayahs written by a completion are a subset of the task the reciter was shown (cut by its stop point) | `completeTask` receives the shown task (or its coverage hash) | C1 regression in store.test; P2/P2b kept as property tests |
| I2 | A completion is never silently dropped: a refusal names its reason to the screen | `recite` return type; Recite shows it | C1 with a stale stop point |
| I3 | Plan for day D is independent of the hour it is (re)built | engine called with a canonical instant for D | P4b as a property (rebuild at 00:01, 12:00, 23:59 equal) |
| I4 | Settings the engine does not read never replan | `updateSettings` compares engine-read keys | C2 regression |
| I5 | A weak stretch inside a passage is scheduled at least as soon as the same stretch alone would be | `surveyOf`/`tierOf`/rescue | `mixed.txt` cases as assertions |
| I6 | All-Solid material reviewed on schedule reaches settled within a bounded number of firm reviews (e.g. ≤ 2) | `strengthAfter` gap rule | `settle.txt` as an assertion |
| I7 | `last_reviewed_at` never exceeds now by more than the clock tolerance; a corrected clock re-stamps | store write + travel detection | clock-forward store test |
| I8 | Idempotency: a task completes at most once per day across taps, restarts and reloads | `done` check (holds today) | C3 (already true; keep) |
| I9 | Recite then delete equals never recited (progress, walk, plan) | rewind | store.test 1682, C4 (already true; keep) |

Not verified: anything on a device; long-suite effects of the recommendations (`npm run test:long` not run, nothing was changed); perf-identity impact of D2/D4 fixes.
