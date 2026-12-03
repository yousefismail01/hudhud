---
name: hudhud-audit
description: Run a Hudhud quality audit end to end, from a single feature to the whole app: map what is in scope, dispatch the independent specialist agents, consolidate one deduplicated backlog, remediate in verified batches, and record coverage. Use for any audit, pre-release validation, or "review everything about X" request in this repository.
---

# Running a Hudhud audit

The lead (the main agent) owns scope, device assignment, consolidation and every fix. Specialists discover; they never edit production code during discovery.

## 1. Scope and map

- Read `docs/quality/APP_MAP.md` (routes, sheets, settings, the "same thing in many places" table, metrics) and `docs/quality/JOURNEYS.md`. If the change added a route, sheet, setting, metric or journey, update them first.
- Pick the rows of the coverage matrix (end of APP_MAP.md) in scope.

## 2. Dispatch (one message, parallel)

| Agent | Owns | Device |
|---|---|---|
| `qa-engineer` | functional behaviour, journeys, persistence, restarts, races | drives one simulator |
| `data-integrity-auditor` | every figure and rule, source to screen; invariant tests | none (code, tests) |
| `ux-consistency-specialist` | same action/concept/pattern everywhere; component drift | read-only looks |
| `ios-product-designer` | visual craft and HIG fit, light/dark, sizes, motion | the other simulator |
| `ux-copywriter` | every string; information disclosure (Remove/Shorten/Merge/Replace/Move/Keep) | none |
| `accessibility-auditor` | VoiceOver, Dynamic Type, contrast, targets, Reduce Motion | accessibility tree via agent-device when free |
| `usability-reviewer` | personas, needless steps, duplicated entry points | read-only looks |
| `regression-engineer` | what the suites protect, gaps, e2e flows; runs everything | runs suites |
| `architecture-reviewer` | code structure of larger diffs (optional) | none |

Each brief names the scope, what is already known or ruled out (link the backlog), the files to read, and the device it may drive. Two agents never drive one simulator.

## 3. Consolidate

Into `docs/quality/BACKLOG.md`, one row per root cause (symptoms merged), with: id (`Q-###`), feature, severity (P0 data loss or corruption, P1 wrong behaviour or broken journey, P2 usability/accessibility/consistency, P3 polish and copy), kind (Defect confirmed / Suspected / Recommendation / Decision), evidence, steps, expected, actual, root cause, fix, files, regression test, status. Owner decisions in `CLAUDE.md` are not findings. Conflicting recommendations: the standards in `docs/` decide; where silent, the lead decides and writes why.

## 4. Remediate in batches

Order: correctness and data integrity, interaction consistency, usability, content, accessibility, visual polish. For each functional fix: reproduce, root cause, a failing test first where feasible, fix, run the relevant suites, verify the journey on the simulator (`.claude/skills/hudhud-device-qa`), check related features. For UI and copy: screenshot before and after. One commit per coherent batch, the backlog ids in the message. Never weaken an assertion, skip a test or re-record a baseline to pass.

## 5. Record

Update the backlog status and the coverage matrix (Inspected / Tested / Verified on device), and the release checklist (`docs/quality/RELEASE_CHECKLIST.md`) if a new gate is needed. Report: coverage actually achieved, confirmed findings, fixed, tests added and run, journeys verified on the simulator, remaining defects, blocked verification, owner decisions, what needs a physical device or a human.
