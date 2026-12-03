---
name: hudhud-scheduling-audit
description: Rerun the Hudhud scheduling engine audit: map the engine and its persisted state, hunt defects with the seeded generators, the store state machine and the pinned defects, check every contract in docs/SCHEDULING_CONTRACTS.md, keep the closure matrix, review the findings adversarially, check on the device, and report only what was run. Use for any audit of memorization, review, rescue, retention, goals, set days, completion, persistence or derived figures, or before a release with engine changes.
---

# Rerunning the scheduling audit

The lead (the main agent) sets the scope, runs the suites, weighs findings and decides. Investigators are read-only on `src/`; they may write fixtures and scratch tests in the scratchpad. The record lives in `docs/quality/engine-audit/` (`PLAN.md` designs §7, invariants §8, verification §9, owner decisions §11; `CLOSURE.md` one row per defect). The contracts are `docs/SCHEDULING_CONTRACTS.md`; the per-change checklist `docs/quality/SCHEDULING_CHECKLIST.md`.

## 1. Scope and baseline

1. Read `docs/SCHEDULING_CONTRACTS.md`, `CLOSURE.md`, and the doc comments of `plan.ts`, `rebuild.ts`, `completion.ts`, `coverage.ts`, `rewind.ts`, `agenda.ts`, `extra.ts`, `health.ts`, `forecast.ts`, `travel.ts`, `recitation.ts`, `order.ts`, `goals.ts`, `assigned.ts`, `pause.ts`. `git log` since the last audit commit: what changed in the engine.
2. Record the baseline at HEAD, with real output: `npm run typecheck`, `npm test`, `npm run test:long`, `npm run bench`. Note the count of passing tests and every pin still `test.failing`. A suite not run is "not run", never "passing".
3. State the scope: the investigation areas below that the change set touches, or all of them for a full audit.

## 2. Investigation areas (one investigator each, in parallel)

Each gets the scope, what is already known (the open CLOSURE rows, so they are not rediscovered as new), the files to read and the generators to use. Report format per finding: id, area, CONFIRMED or SUSPECTED, file:line of the root cause, a reproducing fixture (seed or explicit snapshot), the reciter's impact, severity P1–P3, a proposed regression test.

| Area | Questions | Earlier report |
|---|---|---|
| Ranges and names | Coverage valid and canonical (Q1); titles name exactly the coverage (Q2); playback = coverage (Q3) | `ranges.md` |
| Obligations | Precedence, satisfaction and holdouts fresh and rebuilt (S2, S3, S10, S14); Do more (D-C); assigned (S15) | `oblig.md` |
| Shape | Whole short surahs, mushaf order, tails, due phases, fragment growth (S8, S9) | `shape.md` |
| Load | Coverage within 90 days, max gap, lateness, budgets 5–90, overloaded (S5–S7, S11) | `load.md` |
| Retention and clock | Tiers, settling, rescue at small budgets, planning instant, future-dated records, set-back clocks (S1, S13, C5) | `ret.md` |
| Cross-feature and persistence | Forecast, health, reading-only, backup, recovery from the log, restart (X1–X4, P1–P3) | `xf.md` |
| Adversarial hunt | The state machine and the fuzzer on many seeds; long ayah; completion races (S12, C1–C4) | `hunt.md` |

## 3. Tools

- **Generators** (`src/lib/testing-gen.ts`, test-only): `genCase(seed)` gives a snapshot, settings and agenda ready for `buildPlan`; `genInventory(r)` the memorized shapes of PLAN §9 (single ayahs, partial surahs, gaps, juz crossings, nearly all, a long-ayah surah); `genSettings(r)` budgets, focus, direction, goals, set days; `auditScenario(seed)` reproduces the seeds named in the earlier reports. Write property tests in the scratchpad that import them; a confirmed one moves into the repo as a regression test.
- **The state machine** (`src/state/engine-machine.test.tsx`): the real store over SQLite, random actions with restarts, invariants after every step. `HUNT_SEEDS=400 HUNT_STEPS=40 npm test -- src/state/engine-machine.test.tsx`; `HUNT_FIRST=<seed> HUNT_SEEDS=1` to chase one. `npm run test:long` runs 250 × 40.
- **Simulation**: `simulate` (`src/lib/testing-sim.ts`) runs the plan day by day as the store does; `describeLong` keeps year-long runs out of `npm test`.
- **The pins**: `src/lib/engine-defects.test.ts`, `src/state/engine-defects.test.tsx`. `ENGINE_DEFECTS_PLAIN=1 npm test -- <file>` turns every pin into a plain test so its failure can be read. A pin that now passes plainly means its defect is fixed (or its history changed): check which before closing it.
- **Identity**: `src/lib/perf-identity.test.ts` fingerprints every engine answer over 67 reciters; a diff shows exactly which answers a change moves.

## 4. Closure matrix

- Every confirmed defect gets a `CLOSURE.md` row: id, severity, root cause, fixture, phase, expected behaviour, regression test, changes, verification, status (Open, Pinned, Fixed, Unresolved with impact; suspicions Confirmed → Exx, Disproven, Outside supported behaviour).
- A new defect is pinned first (`pinned(...)`, the behaviour after the fix) before any fix.
- A fix closes a row only with its pin made a plain test, `npm test`, `test:long`, `bench` and `perf-identity` green (a re-record names the moved keys and why), and a **mutation spot check**: the fix switched off makes the test fail, recorded in the mutation table.
- A fix that breaks a measured bound (lateness, coverage, budget) is not landed: record the attempt and the measured regression in the row, keep the diff in the scratchpad.

## 5. Adversarial review

Before any fix lands and again on the finished diff, an independent reviewer (`qa-engineer`, `data-integrity-auditor`, `architecture-reviewer` for larger diffs) gets the code and the diff, not the conclusion, and tries to break the claim: other budgets, set-day patterns, restarts, clock changes, deletion after the fix, long ayahs, Today only, lighter days. Their findings are weighed against the contracts and PLAN §11; disagreements are settled by the owner's decisions, else by the lead with the reason written down.

## 6. Device check

Follow `.claude/skills/hudhud-device-qa`: for each fixed defect with a visible effect, see Today, the task sheet, Recite (what is played), Week ahead and History agree (X4), on the smallest and largest iPhone, light and dark. Rows whose logic is tested but not seen stay "device check pending".

## 7. Reporting rules

- **CONFIRMED** only with a reproduction that was run (a failing test, a seed, a fixture) and its output. **SUSPECTED** for everything else, with what would settle it.
- **Never invent results**: a test is passed only if it was run in this audit; a screen is seen only if it was looked at; counts and measurements are copied from output, not estimated.
- Say what was not run or not seen, and why.
- Update `docs/SCHEDULING_CONTRACTS.md` §9 (open items and what each means for a reciter) and CLAUDE.md when a contract, invariant or owner decision changes. Owner decisions are asked for, never assumed.
