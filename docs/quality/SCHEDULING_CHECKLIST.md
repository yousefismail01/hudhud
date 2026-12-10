# Scheduling change checklist

For any change touching memorization, review, rescue, retention, goals, set days or schedule changes, completion, persistence of plans and agendas, or a figure derived from them. The contracts are `docs/SCHEDULING_CONTRACTS.md`; the defect record is `docs/quality/engine-audit/CLOSURE.md`. Tick each line with the real output, or say why it does not apply.

## Before writing code

- [ ] The module's doc comment read (`plan.ts`, `rebuild.ts`, `completion.ts`, `coverage.ts`, `order.ts`, `goals.ts`, `assigned.ts`, `pause.ts`, `checks.ts`, `health.ts`, `rewind.ts`, …) and the contract it touches named.
- [ ] Which invariants (Q, S, C, P, X) the change could move, listed.
- [ ] An owner decision it would cross (CLAUDE.md "Owner decisions", PLAN §11) asked about first, never reinterpreted.

## The change

- [ ] Ranges built through `lib/coverage` (masks before joining); titles from coverage, never parsed.
- [ ] Rebuilds go through `rebuildDay` (basis plan less today's holdouts, ayah-exact); no `done` copied onto a fresh task by id; no new rescue beyond the basis.
- [ ] Completions go through `resolveCompletion` with the shown task's fingerprint; every refusal has a reason.
- [ ] Engine readers take `planningView` (noon); dates via `shiftDay` / `dueDayOf`; past days judged by the set days then (`daysSet`).
- [ ] One rule per figure: `minutesNeeded`, `overloadedOf`, `planStatus().goals`, `attentionOf`, `juzCounts` / `overview()`; no screen works one out again.
- [ ] Any new state an entry moves is kept in its undo and handled by `lib/rewind` (deletion = never recited); a new agenda or settings key has a tolerant reader and, if phone-only, `isLocalKey`.
- [ ] Snapshots, agendas and plans copied, never mutated.

## Tests (fast)

- [ ] `npm run typecheck`, `npx expo lint`, `npm test` green.
- [ ] A regression test for the behaviour; a store action gets a case in `src/state/store.test.tsx`.
- [ ] A pinned defect this fixes: its pin now fails, so it is made a plain `test` and its `CLOSURE.md` row closed with test, change and verification. `ENGINE_DEFECTS_PLAIN=1` used to read any pin's failure. No pin weakened.
- [ ] A mutation spot check: the fix switched off makes the new test fail (recorded in `CLOSURE.md` for an audit defect).

## Tests (expensive: every engine change)

- [ ] `npm run test:long` green (year-long simulations, load and shape bounds, the state machine at 250 seeds × 40 steps). A broken measured bound is a regression, not a calibration to loosen.
- [ ] `npm run test:shape` green (about a minute): the audit's full shape grid (83 profile × budget × pattern runs) and the 25 load journeys with the baselines' fixtures and seeds (`src/lib/shape-load.test.ts`, metrics in `src/lib/testing-metrics.ts`). It asserts load.md §6's G1–G10, G14, G15 and writes `shape-load.md` / `.json` to `SHAPE_LOAD_OUT` (default `$TMPDIR/hudhud-shape-load`, never the repo). For a change to review shape, compare that table with `docs/quality/engine-audit/baseline-*.md` and the last `results-current.md`, and update `results-current.md` with the before → after.
- [ ] A change that moves cycles or intervals: lateness also on a fixed yardstick (each day against the deadline the unchanged engine sets for the same state, paired by seed) and the ages at read per tier, beside the ensemble gate; its own deadlines alone flatter a longer cycle (contracts §8b, E42a).
- [ ] `npm run bench` within `PERF_BUDGETS`; a new function a screen or the store calls on render has a bench.
- [ ] `perf-identity` passes, or the re-record (`WRITE_IDENTITY=1`) moves only the keys the stated behaviour change explains, each named in the commit.
- [ ] For a store change, the state machine chased longer on the touched actions (`HUNT_SEEDS=400 HUNT_STEPS=40 npm test -- src/state/engine-machine.test.tsx`).

## On the device

- [ ] Today, the task sheet, Recite, Week ahead and History agree on the same work (named, shown, played, recited, credited, logged: X4), seen on the simulator (`.claude/skills/hudhud-device-qa`); what was not seen is said.

## Record

- [ ] `docs/SCHEDULING_CONTRACTS.md` updated when a contract or an open item changes; CLAUDE.md when an invariant or owner decision does.
