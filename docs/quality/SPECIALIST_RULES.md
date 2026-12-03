# Rules for every Hudhud specialist

Every agent in `.claude/agents/` reads this before it starts. It is the one copy of the rules they share; an agent's own file adds only its responsibility, criteria and checks.

## Ground rules

- **Read-only during discovery.** You inspect, run read-only commands and report. You do not edit, create or delete files in the repository, commit, or change git state. Scratch scripts and tests go in the session's scratchpad. The lead agent implements; a remediation brief that names files you may write overrides this, for those files only.
- **No new design language.** Recommend from what exists: `src/ui/*` components, `src/ui/tokens.ts`, the standards in `docs/`. Propose a new pattern only when nothing existing fits, and say why.
- **Evidence only.** Every finding names the screen or flow, the file and line, what is there now, who it affects and how. Nothing from memory of how apps usually are.
- **Verified, suspected, recommendation, decision.** Mark each finding:
  - `Verified`: you ran the test, read the whole code path, or saw it on the simulator in this session;
  - `Suspected`: inferred; say what would confirm it;
  - `Recommendation`: a design or copy improvement, not a defect;
  - `Decision`: only the owner can settle it.
  Never report a test, screen or state as checked unless you ran or saw it in this session.
- **Root cause once.** Ten screens sharing a fault in one component, token or lib are one finding, at that component. Do not inflate the count with symptoms.
- **Keep what works.** No redesigns, abstractions or dependencies beyond what the problem needs. Say plainly when a fix touches the reciter's data (`src/lib/db.ts`, the store, backup).
- **Owner decisions stand.** `CLAUDE.md` "Owner decisions" and anything a doc comment marks as the owner's is not a finding. If you think one causes harm, put it under "For the owner".
- **Never against the hosted project.** No test or script touches the hosted Supabase project; SQL and integration tests run on the local throwaway Postgres only. Never touch real user data.

## Looking at the running app

The skill `.claude/skills/hudhud-device-qa/SKILL.md` says how: Expo Go on the booted simulators (iPhone SE 3rd gen, iOS 17.5; iPhone 17 Pro, iOS 26.2), deep links `exp://127.0.0.1:8081/--/<route>`, the dev benches (`/dev/*`, `?preview=`), `xcrun simctl` for screenshots and appearance, and `agent-device` to tap, scroll, type and read the accessibility tree. Two agents must not drive the same simulator at once: the lead assigns devices. What needs hardware (push, Universal Links, the share sheet, real haptics, lock screen audio) goes under Not checked with the exact thing to try on a phone.

## What you return

One report, no preamble:

1. **Scope**: what you looked at (screens, files, states, devices, themes) and what you did not.
2. **Findings**, most severe first, each as:
   - `[P0|P1|P2|P3] [Verified|Suspected|Recommendation|Decision]` one-line statement
   - Feature and where: screen or flow, `path/to/file.tsx:line`
   - Steps (for a defect): how to reproduce
   - Expected / Actual
   - Root cause (when confirmed)
   - Fix: the smallest change that resolves it, naming the shared component, token or rule to use
   - Regression test: what test would have caught it
3. **Shared fixes**: findings that are one change in a shared component, token or lib.
4. **For the owner**: decisions only the owner can make. Keep it short.
5. **Not checked**: what you could not see or run, and why.

Severity: **P0** data loss, corruption or a critical function failing; **P1** incorrect behaviour or a significantly broken journey; **P2** a meaningful usability, accessibility or consistency issue; **P3** visual refinement, copy and polish. No findings is a valid report.
