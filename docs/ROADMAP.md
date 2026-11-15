# Roadmap: prioritized improvements

Proposed on 2026-11-15. Nothing here has been started. Each phase is meant to be approved separately.

Background: [APP_AUDIT.md](APP_AUDIT.md) (issue numbers such as H1 refer to it), [PRODUCT.md](PRODUCT.md), [DESIGN.md](DESIGN.md).

## Ground rules

- **Data is preserved.** Any schema change is a new `if (version < N)` block in `migrate()`; existing blocks are never edited. No change may require "Start over".
- **Architecture is preserved.** The store stays the only writer; routes stay in `src/app/`; the plan engine keeps its shape.
- **No new dependency without approval.** Items that need one are marked. Installs use `npx expo install`.
- **Every phase ends with** lint and typecheck passing and a run-through on a device.

Sizes: **S** under half a day, **M** up to two days, **L** more than two days.

## Open decisions

The roadmap assumes the first option in each row. Changing an answer moves items between phases.

| Decision | Assumed | Effect if different |
|---|---|---|
| Launch platforms | iOS first; Android before public release; web not a target | If Android is a launch target, Phase 3 moves ahead of Phase 2. If web matters, add M8 fixes |
| Quran text in the app | Not assumed; a Phase 6 decision | If yes, it becomes the largest item and shapes the Recite screen design in Phase 4 |
| Visual direction | Dark only, warmed neutrals ("lamplight", see DESIGN.md) | A different direction changes Phase 2 token values, not its structure |
| "Forgot" on new material | Keep current behaviour (marked memorized, low strength) until you decide | If it should return as new, a plan-engine change joins Phase 1 |
| Test runner | Add one for the pure logic | If no, Phase 1 relies on manual checks only |
| Garden | Stays parked | If revived, it needs the Phase 2 tokens first |
| Unused dependencies | Remove after checking with `expo-doctor` | If kept, no effect beyond install size |

## Phase 0: baseline (S)

Goal: a clean, recoverable starting point before any behaviour changes.

| Item | Files | Size |
|---|---|---|
| First git commit of the current tree | — | S |
| Replace the template README with a real one | `README.md` | S |
| Replace the template licence with your own choice | `LICENSE` | S, needs your decision |
| Remove the broken `reset-project` script entry; add a `typecheck` script | `package.json` | S |
| Correct CLAUDE.md where it differs from the code | `CLAUDE.md` | S |
| Delete unused template images | `assets/images/` | S |
| Remove unused packages after `npx expo-doctor` confirms which are safe | `package.json` | S, needs approval |

## Phase 1: correctness (M to L)

Goal: progress is never lost, double-counted or wrongly rewarded.

Items 1.1 to 1.6, 1.8, 1.9 and 1.11 are planned in detail in [MILESTONE_1.md](MILESTONE_1.md). That plan replaces the one-line fix for 1.1 below: completed tasks are kept as they were recited, and only pending tasks are rebuilt.

| # | Item | Fixes | Files | Size |
|---|---|---|---|---|
| 1.1 | Keep today's completed tasks when progress is edited: carry `done`, `rating` and `earned` across the rebuild | H1 | `store.tsx` | S |
| 1.2 | Handle startup failure: guard the JSON parses, catch errors, show a plain error screen with a retry, and always hide the splash | H2 | `store.tsx`, `app/_layout.tsx` | M |
| 1.3 | Save a recitation in one transaction | H5 | `db.ts`, `store.tsx` | S |
| 1.4 | Roll the plan over at midnight while the app is open, and never save a plan under a day it was not built for | H6 | `store.tsx` | S |
| 1.5 | Make longest streak and the streak badges follow the same rest-day rule as the current streak | M1 | `game.ts` | S |
| 1.6 | Make `completeTask` read the `latest` ref | M3 | `store.tsx` | S |
| 1.7 | Fix the new-emblem link for surahs without art | M2 | `collection.tsx`, `recite.tsx` | S |
| 1.8 | Handle failed saves on Recite, Juz and onboarding with a message and a way to retry | M4, M5 | `recite.tsx`, `juz/[juz].tsx`, `onboarding.tsx`, `store.tsx` | M |
| 1.9 | Step the streak by calendar day, not by 24 hours | M6 | `game.ts` | S |
| 1.10 | One shared definition of the solid and slipping thresholds | L1 | `strength.ts` and five users | S |
| 1.11 | Unit tests for `plan.ts`, `strength.ts`, `game.ts`, `tiers.ts`, `ranges.ts`, `quran.ts`, starting with the bugs above | — | new test files | M, needs a dependency |
| 1.12 | Small product fixes: emblem card no longer skips the celebration; ring wording when only a rescue remains; Journey "current" respects a "Certain juz" goal | PRODUCT 4 to 7 | `store.tsx`, `recite.tsx`, `daily-ring.tsx`, `journey.tsx` | M |

## Phase 2: design foundation (L)

Goal: one system, so later screen work is consistent by default. No screen should look different in kind after this phase, only more coherent.

| # | Item | Files | Size |
|---|---|---|---|
| 2.1 | Single colour source: merge `HUES` into the theme as ramps; one gold; ink-on-colour and disabled-text tokens | `theme.ts`, `motion.tsx`, all users | M |
| 2.2 | Fix colour meanings: one shaky colour, new memorization off gold | `begin.tsx`, `recite.tsx`, `juz/[juz].tsx` | S, needs your eye |
| 2.3 | Warm the neutral ramp and recheck contrast | `theme.ts`, `emblem.tsx` | S, needs your eye |
| 2.4 | Complete the type scale in `T`; remove raw sizes from screens | `ui.tsx`, about 20 call sites | M |
| 2.5 | Radius and motion tokens; replace literal values | `theme.ts`, `motion.tsx`, all users | M |
| 2.6 | Extract shared components: `IconButton`, `BackLink`, `ProgressBar`, `Chip`, `ScreenHeader`, `ListRow`, `StatCard`, `SelectableOption`, `SegmentedControl`, `Stepper`; extend `Button` | `components/`, all screens | L |
| 2.7 | Press feedback on every pressable | all screens | S |
| 2.8 | Accessibility baseline: contrast fixes, 44 pt targets, non-colour state marks, minimum heights for large text, decorative art hidden | all screens | M |
| 2.9 | Respect reduced motion | `motion.tsx`, looping components | S |
| 2.10 | Remove the dead light-mode branches and simplify `useTheme` | `hooks/`, `emblem.tsx` | S |

Optional, each needing a dependency or asset decision: a bundled serif for cross-platform titles; an Arabic typeface for surah names; haptics.

## Phase 3: platform parity (M)

Goal: Android works. Assumed to land before public release; move earlier if Android is a launch target.

| # | Item | Fixes | Files | Size |
|---|---|---|---|---|
| 3.1 | One `Icon` component mapping each SF Symbol to an Android and web equivalent | H4 | new component, 13 files | M |
| 3.2 | Replace the iOS action sheet with an in-app sheet that works everywhere | H3 | `juz/[juz].tsx` | M |
| 3.3 | Handle Android's back button in onboarding | — | `onboarding.tsx` | S |
| 3.4 | Android adaptive icon, safe-area and edge-to-edge check on a device | — | `app.json`, screens | S |
| 3.5 | Performance check of plan building on a low-end Android phone | L8 | `plan.ts` if needed | S to M |

## Phase 4: screen polish (L)

Goal: every screen at the standard of the best ones.

| # | Item | Files | Size |
|---|---|---|---|
| 4.1 | App icon and splash, built on the arch mark | `assets/`, `app.json` | M, needs artwork |
| 4.2 | Tab bar: a better Today icon, and a decision on visible labels | `(tabs)/_layout.tsx` | S |
| 4.3 | Today: entrance motion, total noor and level in view | `(tabs)/index.tsx` | M |
| 4.4 | Journey, Juz, Collection: entrance motion, press feedback, legible state | three screens | M |
| 4.5 | Recite: visible noor on the rating buttons, a clearer start to the timed recitation | `recite.tsx` | M |
| 4.6 | Awards: rename to match the tab, separate settings from rewards | `(tabs)/awards.tsx` | S |
| 4.7 | Collection shows all 114, with undrawn surahs as locked placeholders | `collection.tsx`, `emblem.tsx` | S |
| 4.8 | Arabic surah names alongside English where surahs are named | several screens | M, needs the font decision |
| 4.9 | Consistent surah name spelling and one English spelling convention | data and copy | S |
| 4.10 | Empty, loading and error states for every screen | all screens | M |

## Phase 5: product gaps (L)

Goal: what a reciter will ask for in the first weeks.

| # | Item | Notes | Size |
|---|---|---|---|
| 5.1 | Settings screen: days, minutes, goal, order, target date, streak goal | Uses the existing `updateSettings`; no schema change | M |
| 5.2 | Explain noor and levels, and how the plan adapts to pace | Copy and one screen | S |
| 5.3 | Recitation history | `review_log` already holds it | M |
| 5.4 | Undo the last rating | Needs the previous strengths kept for the last task | M |
| 5.5 | Edit progress by surah as well as by page | Reuses onboarding's surah picker | M |
| 5.6 | Backup and restore to a file | Needs file and sharing modules | M, needs dependencies |
| 5.7 | Daily reminder | Needs a notifications module and permission | M, needs a dependency |
| 5.8 | Optional recitation on rest days, and "do more" after finishing | Plan-engine decision | M, needs your decision |
| 5.9 | Use, or stop collecting, the onboarding motives | — | S |

## Phase 6: larger bets (decide one at a time)

| Item | What it involves |
|---|---|
| Quran text or mushaf view on Recite | A text source and licence, an Arabic Quran typeface, page layout, review for accuracy. The largest single item |
| Audio | A recitation source and licence, download and storage |
| The 56 outstanding emblems, and a redraw of the 58 placeholders | Artwork against `design/emblem-brief.md`, with knowledgeable review |
| Arabic interface and right-to-left layout | Moving all copy out of the screens into a strings layer first |
| Review of plan speeds and thresholds by a hifz teacher | Already called for in `plan.ts:10-11` |
| Accounts and sync | A backend; changes the app from offline-only |
| The Garden | Revive, redesign on the new tokens, or delete |

## Suggested order

Phase 0 → Phase 1 → Phase 2 → Phase 3 → Phase 4 → Phase 5, with Phase 6 items chosen individually.

Phase 1 comes before design work because two of its bugs (H1, H2) can lose or corrupt a reciter's record, and because the tests it adds make the later, wider changes safer. Phase 2 comes before screen polish so that polish is done once, with the final tokens and components.
