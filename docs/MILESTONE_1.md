# Milestone 1: progress is recorded once, completely, on the right day

Planned 2026-11-15. Status: Steps 0, 3 and 4 are done, with a reduced Step 1 (characterization tests for `buildPlan` only), on branch `milestone-1/keep-completed-tasks`, awaiting review. `tasksFromLog` from Step 3 is deferred to Step 8. Steps 5 and 6 (atomic recitation) are done on branch `milestone-2/atomic-recitation`, awaiting review. Step 2 (streaks) is done on branch `milestone-3/streaks`, awaiting review. Steps 7 (midnight), 8 (startup errors) and 9 are not started.

This milestone covers roadmap Phase 1 items 1.1 to 1.6, 1.8, 1.9 and 1.11 (see [ROADMAP.md](ROADMAP.md)). Issue numbers such as H1 refer to [APP_AUDIT.md](APP_AUDIT.md). Every finding below was re-read against the source for this plan.

## Constraints

- **Architecture stays.** The store remains the only writer. Screens never touch `db.ts`. Plan logic stays in `src/lib/plan.ts`. New logic goes into pure functions under `src/lib/` and the store calls them.
- **Stored data stays.** No schema change and no migration is needed for this milestone. `user_version` stays at 1. Existing `daily_plan`, `review_log`, `ayah_progress` and `settings` rows must load unchanged.
- **Plan thresholds are not touched.** They are domain decisions.
- **One new dev dependency set**, the test runner (Step 0). Nothing else is installed.

## The design in one paragraph

A recitation is handled in three stages: **compute** what changes (pure), **commit** it in one database transaction, then **publish** it to React state. A completed task is a frozen record of what was recited; a rebuild replaces only the tasks still pending. A recitation belongs to the day it began. Streaks are counted in calendar days, with one rest-day rule used everywhere.

---

# Part A: the six issues

## 1. Completed tasks reset and can earn noor twice (H1)

**Root cause.** `markRanges` and `markParts` call `ensurePlan(next, settings, time, true)` (`store.tsx:198`, `213`). With `rebuild = true`, `ensurePlan` discards the saved plan, calls `buildPlan`, which emits every task with `done: false`, and saves that over today's row (`store.tsx:129-131`). `updateSettings` has a guard for this (`store.tsx:312`); the two edit actions do not. `completeTask` only refuses a task whose `done` flag is set (`store.tsx:237`), so once the flags are gone the same kinds can be recited and logged again.

**Is carrying `done` across by task id correct? No.** Task ids are the four kinds (`old`, `recent`, `new`, `rescue`), and a rebuild after a recitation produces different content under the same id:

| Completed today | What a fresh `buildPlan` puts under that id | Why |
|---|---|---|
| `old` | The *next* most-due pages | The recited pages now have `reviewedAt = now`, so they drop to the back of the due queue (`plan.ts:359-361`) |
| `new` | The *next* portion | `nextPortion` skips ayahs that are now Memorized (`plan.ts:277-280`) |
| `rescue` | The next-weakest page, or the same page again if it was rated Forgot | Strength 0.3 is below `RESCUE_BELOW` (`plan.ts:415-417`) |
| `recent` | The same block, possibly larger | See overlap below |

Copying `done`, `rating` and `earned` onto the rebuilt task would show material the reciter never recited as done, with a rating they never gave, and would lose the record of what they did recite.

There is a second effect. A recitation changes which pending tasks the rebuild produces:

- Completing `new` sets `memorizedAt = now` on those ayahs, so their pages become "recent" (`plan.ts:176`, `190`). A pending `recent` task would grow to include what was memorized minutes ago, and a page already recited under `old` can reappear under `recent`.
- A page rated Forgot under `old` becomes an immediate `rescue` candidate.

**Proposed fix.** Add a pure function to `plan.ts`:

```ts
export function rebuildPlan(snapshot: Snapshot, settings: PlanSettings, now: number, previous: Task[]): Task[]
```

Rules:

1. **Completed tasks are frozen.** Every task in `previous` with `done: true` is returned unchanged (same title, ranges, rating, earned).
2. **A completed kind is not rebuilt.** No second `old`, `recent`, `new` or `rescue` is created on the same day.
3. **Pending tasks are rebuilt from the current snapshot**, so an edit is reflected.
4. **Nothing recited today is asked for again today.** Pages covered by a completed task's ranges are excluded from the pending `old`, `recent` and `rescue` candidates. A pending task left with no pages is dropped.
5. **Order is unchanged:** `old`, `recent`, `new`, `rescue`.
6. With no completed tasks in `previous`, the result equals `buildPlan(snapshot, settings, now)`.
7. On a rest day the result is the frozen tasks only.

Implement by moving the body of `buildPlan` into a private function that takes the kinds to skip and the pages to exclude; `buildPlan` calls it with neither. Budget allocation (`allocate`) is unchanged: it is computed from the full load, as in the morning.

In the store, `markRanges` and `markParts` call `rebuildPlan` with the current plan when the plan in memory is for today. The `updateSettings` guard stays as it is ("settings changes only replan today if nothing has been recited yet" is a documented rule).

Second line of defence, in Step 6: `completeTask` reads the plan from a ref and holds an in-flight lock, so a double tap cannot credit twice.

**Accepted consequences.**

- If the reciter marks ayahs from a completed `new` task as "Not memorized", no replacement `new` task appears today; it returns tomorrow.
- Noor already earned is never taken back by an edit.

**Files.** `src/lib/plan.ts`, `src/state/store.tsx`.

**Regression risks.**

- `buildPlan` output must be byte-identical for the same inputs. Onboarding's preview and the projection functions depend on it. Guard with a characterization test written before the refactor (Step 1).
- Minutes shown for a pending task after an exclusion must be recomputed from the pages that remain.

**Tests** (`plan.test.ts`).

- `rebuildPlan` with nothing done equals `buildPlan`.
- Each kind completed in turn: the frozen task is deep-equal to the input; no second task of that kind exists.
- Complete `new`, rebuild: pending `recent` does not contain the pages just memorized.
- Complete `old` with a Forgot rating applied to the snapshot, rebuild: no `rescue` for those pages.
- Complete `old`, then mark an unrelated juz memorized, rebuild: frozen `old` unchanged, pending tasks reflect the new juz.
- Mark the ranges of a pending task "Not memorized", rebuild: that task changes or disappears; completed ones are untouched.
- Rest day: only frozen tasks returned.
- Property check over several seeded snapshots: no ayah id appears in both a completed and a pending task; task ids are unique.

**Acceptance criteria.**

- After reciting any task, marking any page or whole juz on the Juz screen leaves that task shown as done on Today with its rating, the ring segment stays filled, and the task row stays disabled.
- Total noor is unchanged by any edit.
- A task that is done cannot be opened for rating again, whatever is edited.

---

## 2. A recitation is saved in three separate commits (H5, M3)

**Root cause.** `completeTask` runs `saveProgress`, `addLog`, `savePlan` one after another (`store.tsx:261-263`). `saveProgress` has its own transaction (`db.ts:75`); the other two are single statements. After them come two more independent writes: `holds` (`store.tsx:277` via `syncHolds`) and the tuned `plan_settings` (`store.tsx:293`). A failure or app kill between any two leaves a partial record. The worst case is progress and log saved but the plan not: the task shows as pending and can be credited again.

Related: the function reads `snapshot`, `plan`, `log` and `settings` from its React closure (`store.tsx:236-247`, `266`), not from a ref, so two calls before a re-render both see the old plan. The recite screen's `busy` flag (`recite.tsx:71-76`) is the only guard, and if `completeTask` rejects, `busy` is never cleared.

**Proposed fix.**

1. **Compute (pure).** New `src/lib/recitation.ts`:

   ```ts
   export function applyRecitation(input: {
     snapshot: Snapshot; task: Task; rating: Confidence;
     time: number; startedAt: number; day: string;
     settings: PlanSettings; log: LogRow[];
   }): {
     rows: ProgressRow[]; entry: LogRow; doneTask: Task;
     after: Snapshot; newEmblems: number[];
     tunedSettings: PlanSettings | null;
   }
   ```

   This is the existing logic of `store.tsx:239-260`, `266-274` and `284-291`, moved without behaviour change. `rowsFor` and `clamp` move with it.

2. **Commit (one transaction).** New function in `db.ts`:

   ```ts
   export async function saveRecitation(db, write: {
     rows: ProgressRow[]; entry: LogRow;
     plans: { day: string; json: string }[];
     settings?: { key: string; value: string }[];
   }): Promise<void>
   ```

   One `withExclusiveTransactionAsync`. Inside it: the progress upsert, the log insert, the plan upsert(s), and any settings upserts (`holds`, `plan_settings`). Reuse the `upsertProgress(txn, rows)` helper that already exists in `db.ts` (added with `saveOnboarding`). Do not call `saveProgress` inside another transaction.

3. **Publish.** Only after the transaction resolves: update the `latest` snapshot ref, the plan ref, then `setSnapshot`, `setLog`, `setPlan`, `setHolds`, `setSettings`, `setNow`. If the transaction rejects, nothing in memory changes and the error is rethrown.

4. **Guards in the store.** Add `latestPlan`, `latestLog` and `latestSettings` refs alongside the existing `latest` and `latestHolds`; `completeTask` reads only refs. Add an in-flight ref: a second `completeTask` call while one is running returns `null`.

5. **Recite screen.** Wrap the call in `try / finally` so `busy` always clears. On failure show a short message in place ("That did not save. Try again.") and leave the rating buttons active. Do not navigate away.

Holds reconciliation is computed before the commit from `reconcileHolds(after, latestHolds.current, time)` so its result joins the same transaction.

**Files.** `src/lib/recitation.ts` (new), `src/lib/db.ts`, `src/state/store.tsx`, `src/app/recite.tsx`.

**Regression risks.**

- `withExclusiveTransactionAsync` opens a separate connection; every statement inside must use the `txn` handle, never `db`. Using `db` inside would deadlock or write outside the transaction.
- `TaskResult` must keep the same values (`earned`, `levelBefore`, `levelAfter`, `streak`, `streakGrew`, `newEmblems`); the reward screen depends on all six.
- Pace tuning must still be skipped under 20 seconds and still clamp to 0.5–2.5.

**Tests.**

- `recitation.test.ts`: for each kind × rating, rows, strengths, `memorized_at`, noor and log entry match the current rules; review tasks skip ayahs that are not memorized; a `new` task marks every ayah Memorized; `newEmblems` lists a surah only when this recitation filled its last gap; tuning is null under 20 s and clamped otherwise.
- `db.test.ts`, against a real SQLite engine (see Step 0): `saveRecitation` writes all parts; when one statement fails (for example a log row that violates `NOT NULL`), **no** table has changed; `migrate` on an empty database creates the four tables and sets `user_version` to 1; `migrate` on a version-1 database is a no-op.

**Acceptance criteria.**

- A forced failure of any statement during a rating leaves progress, log, plan and settings exactly as before, the screen shows the failure message, and a retry succeeds and credits once.
- Tapping a rating twice quickly produces one log row.
- After a successful rating, killing and reopening the app shows the task done, the noor counted and the strength updated.

---

## 3. Startup and database errors (H2, M4)

**Root cause.**

- `SplashScreen.preventAutoHideAsync()` runs at module load (`_layout.tsx:13`) and the splash is hidden only when `ready` is true (`_layout.tsx:48-50`).
- The store's startup effect (`store.tsx:137-165`) has no `try / catch`. A rejected query, `JSON.parse(savedHolds)` (line 156) or `JSON.parse(saved)` in `ensurePlan` (line 130) rejects the async function, `setReady(true)` never runs, and the Gate renders `null` under a permanent splash.
- `SQLiteProvider` is used without `onError`. In the installed version (`expo-sqlite/build/hooks.js`), a failed open or a failed `onInit` (our `migrate`) is rethrown from the provider when no `onError` is given, and there is no error boundary above it.
- The foreground handler calls `ensurePlan` without awaiting or catching (`store.tsx:173`).
- `markRanges` is called without handling its promise (`juz/[juz].tsx:54`).

**Proposed fix.**

1. **Store.** Wrap the startup sequence in `try / catch`. Add `failure: Error | null` and `retry(): void` to the store value. On error set `failure` and leave `ready` false; `retry` clears it and reruns the sequence.
2. **Tolerant parsing.** A small `parseJson<T>(text, fallback)` helper in `src/lib/`:
   - Unreadable `holds`: fall back to `{}`. `reconcileHolds` then restarts tier clocks for solid surahs. Tier time is lost but nothing else; this is the only safe fallback.
   - Unreadable saved plan: do not build a blank plan, since that would reopen the duplicate-noor door. Build with `rebuildPlan`, passing completed tasks reconstructed from today's `review_log` rows (`kind`, `title`, `rating`, `noor` are all stored; ranges are left empty). Add a pure `tasksFromLog(rows)` for this.
3. **Database provider.** Pass `onError` to `SQLiteProvider` and keep the error in `RootLayout` state. Before coding, read `node_modules/expo-sqlite/build/hooks.js` to confirm what the provider renders after an error and how to make it retry (remounting with a changed `key` is the expected way).
4. **One error screen.** A `StartupError` component in `src/components/`, built from `T` and `Button`, shown for either failure. It hides the splash, says plainly that the app could not open the reciter's progress and that nothing has been deleted, offers "Try again", and shows the error message in caption text for support. It must not offer "Start over".
5. **Gate.** Hide the splash when `ready` or `failure` is set.
6. **Foreground handler and Juz screen.** Catch rejections. On the Juz screen show a plain alert that the change was not saved.

Out of scope: a React error boundary for render errors, and recovery from a corrupt database file. Both belong with backup and restore (roadmap 5.6).

**Files.** `src/state/store.tsx`, `src/app/_layout.tsx`, `src/components/startup-error.tsx` (new), `src/lib/json.ts` (new, or placed in an existing lib file), `src/lib/plan.ts` (`tasksFromLog`), `src/app/juz/[juz].tsx`.

**Regression risks.**

- The splash must still stay up during a normal load; hide it only on `ready` or failure.
- `retry` must not double-run the load if tapped twice.
- The store context type gains two fields; `src/garden/` is still typechecked and must keep compiling.

**Tests.**

- `parseJson`: valid, invalid, empty string, `null`.
- `tasksFromLog`: one completed task per kind logged today; ignores other days; a kind logged twice (old duplicate data) yields one task.
- `rebuildPlan` with tasks from `tasksFromLog`: those kinds are not rebuilt.
- Manual (below): forced failures of open, migrate and load.

**Acceptance criteria.**

- With any startup step forced to throw, the splash disappears within the normal load time and the error screen appears. "Try again" loads the app once the fault is removed.
- With the `holds` setting or today's `daily_plan` row replaced by invalid JSON, the app starts normally; tasks already logged today show as done.
- No unhandled promise rejection appears in the console in any of these cases.

---

## 4. Midnight (H6)

**Root cause.** The plan in memory has no day attached. It is refreshed only at startup, on return to the foreground (`store.tsx:168-176`) and after a mutation. Nothing happens at midnight while the app stays open. Then `completeTask` builds the log entry with `dayKey(time)` and saves the **in-memory** list under that key (`store.tsx:252-263`): yesterday's tasks are written as today's plan. `ensurePlan` afterwards finds a saved plan for today and never builds the real one.

A second problem appears as soon as rollover is added: the recite screen resolves its task from the live plan on every render (`recite.tsx:34`). If the plan changes while someone is reciting, the screen would switch to a different task with the same id, or to "This task is no longer in the plan".

**Rule.** A recitation belongs to the day it began. It is credited to that day's plan and logged under that day, even if the rating is tapped after midnight.

**Proposed fix.**

1. **The plan knows its day.** Keep a `planDay` ref in the store, set whenever `ensurePlan` sets the plan. Clear it in `startOver`.
2. **Roll over on time.** While the app is active, schedule a timer for the next local midnight, computed as `new Date(y, m, d + 1).getTime() - now` (not `now + 24h`). When it fires: `setNow`, `ensurePlan` for the new day, schedule the next one. Clear it on unmount and when the app leaves the foreground; the existing foreground handler covers the return.
3. **Credit by start day.** In `completeTask`, `day = dayKey(startedAt || time)`.
   - If `day` equals `planDay`: the normal path.
   - Otherwise load that day's saved plan from the database and find the task there. Credit it, mark it done in *that* day's row, log it under that day. In the same transaction save today's plan rebuilt with `rebuildPlan` from the new snapshot, so today does not ask for what was just recited.
   - If no plan is saved for `day`, or the task is missing or already done: make sure today's plan is current and return `null`. Nothing is written.
4. **Recite keeps its task.** Capture the task once when the screen opens (`useState(() => plan.find(...))`) and use the captured task for display and for the rating. "Next" continues to come from the live plan.
5. `savePlan` is never called with a day other than the one the task list was built for.

**Accepted consequences.**

- A recitation opened before midnight and rated after counts for the earlier day's streak and "noor in a day". The `at` timestamp and `last_reviewed_at` are the real time.
- A recite screen left open for days and then rated is credited to the day it was opened.

**Files.** `src/state/store.tsx`, `src/app/recite.tsx`, `src/lib/strength.ts` (a `nextMidnight(time)` helper beside `dayKey`).

**Regression risks.**

- Timer leaks or duplicate timers; one timer at most, cleared on cleanup.
- The reward screen's "Next" must not offer a task from the previous day.
- `Today` reads `now` for the headline and week strip; they must update at rollover.

**Tests.**

- `nextMidnight`: ordinary day; the 23-hour and 25-hour days of a clock change; last day of a month and of a year.
- `applyRecitation` with `startedAt` at 23:58 and `time` at 00:02: the entry's `day` is the start day; `at` is the real time.
- A pure `resolveRecitationDay` (or equivalent) covering the three branches in point 3.
- Manual (below): device clock changes.

**Acceptance criteria.**

- With the app open on Today across midnight, the plan, headline and week strip change to the new day within a few seconds, without restarting.
- A recitation opened at 23:58 and rated at 00:02 shows the same task throughout, is logged under the earlier day, and today's plan is fresh with nothing done.
- The `daily_plan` row for a day only ever contains tasks built for that day.
- Returning to the app after several days in the background shows today's plan.

---

## 5. Streak calculations (M1, M6)

**Root cause.** Two functions use two different rules.

- `streakFor` (`game.ts:23-35`) skips rest days and counts recited days, but walks back with `cursor -= DAY_MS`. On the day after clocks go forward, between 00:00 and 01:00, one 24-hour step from "now" lands two calendar days back, so the short day is never checked and a real recitation on it is missed.
- `longestStreak` (`game.ts:37-49`) is clock-safe (it anchors each day at noon) but requires calendar-consecutive days and knows nothing about rest days. It feeds the five streak badges (`game.ts:88-92`), the "Longest streak" record (`game.ts:113`), Awards (`awards.tsx:29`) and the Streak screen (`streak.tsx:26`). A reciter with any rest day can never run past six, and "longest" can be smaller than the current streak.
- `WeekStrip` uses the same 24-hour stepping (`streak-art.tsx:81`).

**Correction to the audit.** PRODUCT.md said the streak celebration could show without the streak growing. That is wrong: `streakGrew` is true on the first recitation of a day (`store.tsx:300`), and `streakFor` counts every recited day including a rest day, so the first recitation of any day always adds one. No change is needed there. PRODUCT.md and ROADMAP.md have been corrected.

**Proposed fix.**

1. In `strength.ts`, beside `dayKey`, add `shiftDay(key: string, days: number): string`, which moves a `YYYY-MM-DD` key by whole calendar days using a local-noon date and `setDate`.
2. `streakFor(days, now, active)`: walk back by `shiftDay` from today's key. Same rule as now: a recited day counts; an unrecited rest day is skipped; an unrecited active day ends the run, except today.
3. `longestStreak(days, active?)`: walk the sorted keys. Two recited days are in the same run when every calendar day strictly between them is a rest day. The run length is the number of recited days, as in `streakFor`. With `active` omitted the behaviour is as today (keeps `src/garden/` compiling).
4. Pass `settings.days` through `awardsFor` and `recordsFor` and at the two screen call sites.
5. `WeekStrip`: compute each day with `shiftDay`.

**Known limit.** Rest days are read from the current settings, so history is judged by today's schedule. Days cannot be changed after onboarding yet; when a settings screen arrives (roadmap 5.1) this needs revisiting.

**Files.** `src/lib/strength.ts`, `src/lib/game.ts`, `src/app/(tabs)/awards.tsx`, `src/app/streak.tsx`, `src/components/streak-art.tsx`.

**Regression risks.**

- Badge counts can only rise for existing users, never fall; verify with the invariant test.
- `streakFor` keeps its 4,000-step cap.
- Sunday-first indexing of `days` must match `Date.getDay()`.

**Tests** (`game.test.ts`, run in a time zone with clock changes).

| Case | Expected |
|---|---|
| No recitations | current 0, longest 0 |
| Seven consecutive days, all active | 7 and 7 |
| Mon–Fri recited for three weeks, Sat and Sun rest | current 15, longest 15 |
| Same, with one active day missed in week two | longest equals the larger side of the gap |
| Today not yet recited, yesterday recited | current is not zero |
| Today not recited, yesterday (active) not recited | current 0 |
| Recitation on a rest day | counts toward the run |
| "Now" at 00:30 on the day after clocks go forward, previous seven days recited | current 7 |
| Same around clocks going back | current 7 |
| Run crossing a month end and a year end | unbroken |
| Invariant over random histories | `longestStreak(days, active) >= streakFor(days, now, active)` |

**Acceptance criteria.**

- A reciter with rest days earns the 7-day badge after seven recited days with no missed active day.
- "Longest streak" is never smaller than the current streak, on Awards and on the Streak screen.
- The week strip shows the right days in a week containing a clock change.

---

## 6. Automated tests

**Current state.** No test runner, no tests, no CI.

**Approach.** Test the pure logic in `src/lib/` and `src/emblems/tiers.ts` directly. Keep the store thin enough that what is left in it is sequencing (compute, commit, publish), checked by review and the manual checklist. Do not add component or screen tests in this milestone.

**Setup (Step 0).**

- Follow the Expo unit-testing guide for SDK 58 (`https://docs.expo.dev/develop/unit-testing/`): `npx expo install jest-expo jest @types/jest --dev`, preset `jest-expo`. Per `AGENTS.md`, check the versioned docs before configuring.
- Confirm the `@/` alias resolves in tests; if not, add `moduleNameMapper: { '^@/(.*)$': '<rootDir>/src/$1' }`.
- Scripts: `"test": "TZ=America/New_York jest"` and `"typecheck": "tsc --noEmit"`. The fixed time zone makes clock-change tests deterministic. Add one test that asserts the zone is in effect, so a run without it fails loudly.
- Tests live beside the code as `*.test.ts`. They must not be placed under `src/app/` (routes only).
- **Database tests against real SQLite.** Node 22 ships `node:sqlite`. Write a small test-only adapter exposing the methods `db.ts` uses (`execAsync`, `runAsync` with both variadic and array parameters, `getFirstAsync`, `getAllAsync`, `withExclusiveTransactionAsync` as `BEGIN` / `COMMIT` / `ROLLBACK`). If Jest cannot resolve `node:sqlite`, spend no more than an hour on it; fall back to a hand-written fake that records statements and can be told to fail on the nth, and say so in the step report.

**Test fixtures.** A `src/lib/testing.ts` helper (test-only) that builds a `Snapshot` from a compact description, for example "juz 30 solid, reviewed 3 days ago; pages 1–5 weak", and a fixed `now`.

**Acceptance criteria.**

- `npm test` runs offline in under 30 seconds and passes.
- Every behaviour in sections 1 to 5 has at least one test that fails on the current code and passes after its step.
- `npm run typecheck` and `npx expo lint` pass with the test files included.

---

# Part B: implementation steps

Each step is one commit, leaves the app working, and ends with `npm test`, `npm run typecheck` and `npx expo lint` all passing. Steps 1 to 3 and 5 change no behaviour the reciter can see. Stop and report after each step.

| Step | Change | Files | Behaviour change | Done when |
|---|---|---|---|---|
| 0 | Test runner, scripts, time-zone guard, one smoke test (`dayKey`) | `package.json`, Jest config, one test | None | `npm test` passes |
| 1 | Characterization tests for current behaviour: `strength.ts`, `quran.ts`, `ranges.ts`, `tiers.ts`, and `buildPlan` over the fixture snapshots (ids unique and equal to kinds, order, rest day empty, snapshot of full output) | tests, `src/lib/testing.ts` | None | Tests pass on unmodified code |
| 2 | Streaks: `shiftDay`; rewrite `streakFor` and `longestStreak`; thread `active` through `awardsFor`, `recordsFor` and callers; `WeekStrip` | `strength.ts`, `game.ts`, `awards.tsx`, `streak.tsx`, `streak-art.tsx` | Streak numbers and badges | Section 5 tests pass |
| 3 | `rebuildPlan` and `tasksFromLog` in `plan.ts`, with `buildPlan` refactored onto the shared core. Not yet called | `plan.ts` | None | Section 1 tests pass; `buildPlan` snapshot from Step 1 unchanged |
| 4 | Store: `latestPlan` and `planDay` refs; `markRanges` and `markParts` use `rebuildPlan` | `store.tsx` | Fixes H1 | Section 1 acceptance, by hand |
| 5 | Extract `applyRecitation` to `src/lib/recitation.ts`; `completeTask` calls it. Same three writes as before | `recitation.ts`, `store.tsx` | None | Section 2 unit tests pass |
| 6 | `saveRecitation` in `db.ts`; database tests; `completeTask` becomes compute → commit → publish with refs and an in-flight lock; recite screen handles failure | `db.ts`, `store.tsx`, `recite.tsx` | Fixes H5, M3 | Section 2 acceptance |
| 7 | Midnight: `nextMidnight`, timer, credit by start day, recite captures its task | `strength.ts`, `store.tsx`, `recite.tsx` | Fixes H6 | Section 4 acceptance |
| 8 | Startup: `failure` and `retry` in the store, tolerant parsing with log-based recovery, `SQLiteProvider` `onError`, `StartupError` screen, splash handling, foreground and Juz catches | `store.tsx`, `_layout.tsx`, `startup-error.tsx`, `json.ts`, `juz/[juz].tsx` | Fixes H2, M4 | Section 3 acceptance |
| 9 | Documentation: update CLAUDE.md (test and typecheck commands; the compute, commit, publish sequence; frozen completed tasks; the day rule), mark fixed issues in APP_AUDIT.md | docs | None | Docs match the code |

**Why this order.** Tests come first so every later step is checked. Streaks are isolated and pure, a good first real change. `rebuildPlan` is written and tested before anything calls it. The recitation logic is moved (Step 5) before it is changed (Step 6), so a behaviour change is never mixed with a move. Midnight builds on the refs and the single transaction from Step 6. Startup handling is last because it touches the root layout and is the easiest to verify by hand once everything else is stable.

## Instructions for the implementer

- Read `CLAUDE.md`, `AGENTS.md` and this file first. Read each file you are about to change in full.
- One step per session or commit. Do not start the next step until the checks pass and the step is reported.
- Do not change any constant in `plan.ts` or `strength.ts`, any database table, or any visual styling beyond the two small messages named above (recite failure, startup error).
- Do not touch `src/garden/` except to keep it compiling.
- Use `T`, `Card` and `Button` for any new UI. No new colours.
- If a step turns out to need something this plan does not describe (a schema change, another dependency, a change to plan rules), stop and ask.

## Manual verification checklist (after Step 8, on an iOS simulator or device)

Use a development build with existing data; do not "Start over" first.

1. **Existing data loads.** Progress, noor, streak, emblems and today's plan are as before the milestone.
2. **Edit after reciting.** Recite one task. Open Journey → a juz → mark a page. Today still shows the task done; noor unchanged. Repeat with "Set the whole juz".
3. **Edit a pending task's pages.** Mark its pages "Not memorized". The pending task changes or disappears; done tasks do not.
4. **Double tap.** Tap a rating twice fast. One log entry, one noor award.
5. **Kill after rating.** Rate, force-quit at the reward screen, reopen. Task done, noor counted.
6. **Midnight, idle.** Set the device clock to 23:59, open Today, wait. The plan and week strip roll to the new day.
7. **Midnight, reciting.** Open a task at 23:58, rate at 00:01. Same task shown throughout; yesterday's streak day is filled; today's plan is fresh.
8. **Background across days.** Background the app, advance the clock two days, return. Today's plan shows.
9. **Startup failure.** Temporarily make `loadProgress` throw: error screen appears, splash gone. Remove the fault, "Try again" works. Repeat with `migrate` throwing.
10. **Rest-day streak.** With rest days set, check the current streak, "Longest streak" and the badge progress agree.

## Not in this milestone

Android fixes (H3, H4), the new-emblem link (M2), time-zone travel (M7), whether "Forgot" on new material should count as memorized, pruning old `daily_plan` rows, a render error boundary, and all design work. These stay where the roadmap has them.

## Decisions to confirm with approval

1. **Test runner:** adding `jest-expo`, `jest` and `@types/jest` as dev dependencies.
2. **Frozen completed tasks:** an edit never reopens or replaces a task completed today, and material recited today is not asked for again today.
3. **Day rule:** a recitation counts for the day it began.
4. **Rest days in "longest streak":** judged by the current schedule.
