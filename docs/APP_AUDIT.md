# App audit: current state

Audited 2026-11-15 against the working tree (no commits exist yet). Nothing was changed during the audit.

Each issue is marked **Verified** (the code was read line by line to confirm it) or **Reported** (found during the audit pass and not independently rechecked). Line numbers refer to the files as they were on the audit date.

Related documents: [PRODUCT.md](PRODUCT.md), [DESIGN.md](DESIGN.md), [ROADMAP.md](ROADMAP.md).

## Summary

Hifz is a fully offline Expo app of about 7,100 lines. All data lives in one local SQLite database. There is no backend, account, network call, analytics, notification, audio, or Quran text; the app holds only the structure of the Quran (surah, page and juz boundaries) and the reciter rates their own recitation.

The foundations are sound: a simple data model, a single-writer store, strict TypeScript, and clean lint and typecheck. The main risks are a handful of correctness bugs around progress and streaks, no error handling at startup, no tests, and Android being effectively unusable today.

## 1. Stack and versions

| Item | Value |
|---|---|
| Expo SDK | 58 (`expo ~58.0.25`) |
| React Native / React | 0.88.1 / 19.3.0 |
| TypeScript | 6.0.3, `strict: true` |
| Routing | Expo Router 58, typed routes, entry `expo-router/entry` |
| Storage | `expo-sqlite` 58, database file `hifz-app.db`, WAL mode |
| Graphics | `react-native-svg` 15.16 |
| Animation | React Native's built-in `Animated` API |
| Icons | `expo-symbols` (SF Symbols) |
| Experiments | `typedRoutes`, `reactCompiler` |
| Architecture | New Architecture (SDK default) |

**Packages actually imported in `src/`:** `react`, `react-native`, `expo-router`, `expo-sqlite`, `expo-splash-screen`, `expo-status-bar`, `expo-symbols`, `react-native-safe-area-context`, `react-native-svg`.

**Installed but never imported:** `@expo/ui`, `expo-constants`, `expo-device`, `expo-font`, `expo-glass-effect`, `expo-image`, `expo-linking`, `expo-localization` (also listed as a config plugin), `expo-web-browser`, `react-native-gesture-handler`, `react-native-reanimated`, `react-native-worklets`. Some of these are peer requirements of the router (`react-native-screens`, `expo-linking`, `expo-constants`) and should stay; the rest look like template leftovers. Which are safe to remove needs checking with `npx expo-doctor` before anything is uninstalled.

## 2. Repository and configuration

- **Git:** on `main` with no commits; every file is untracked.
- **`package.json` scripts:** `start`, `ios`, `android`, `web`, `lint`. `reset-project` points to `scripts/reset-project.js`, which does not exist. There is no `typecheck` or `test` script.
- **`app.json`:** name "Hifz", slug `hifz-app`, scheme `hifzapp`, portrait, `userInterfaceStyle: dark`, iOS bundle `com.hifzapp.ios`, Android package `com.hifzapp.android`. No permissions declared. `web.output` is `server` although there are no API routes.
- **App icon and splash are the Expo template.** `assets/expo.icon`, `assets/images/icon.png` and the Android adaptive icon are the Expo logo; `splash-icon.png` is the Expo logo on an emerald `#0A7D5E` background, which will flash before the black app.
- **`eas.json`:** `development` (dev client, internal), `preview` (internal), `production` (auto-increment). No store credentials configured.
- **`tsconfig.json`:** aliases `@/*` to `src/*`. The parked `src/garden/` is still typechecked.
- **ESLint:** `eslint-config-expo/flat`, no custom rules, no Prettier.
- **README.md and LICENSE** are the unmodified Expo template (the licence names Expo as copyright holder).
- **Unused template images:** `react-logo*.png`, `expo-badge*.png`, `expo-logo.png`, `logo-glow.png`, `tutorial-web.png`, `tabIcons/*`.
- **No** CI, pre-commit hooks, `.env` files, `babel.config.js` or `metro.config.js`.

## 3. Source map

```
src/                                  7,134 lines
├── app/                              routes only
│   ├── _layout.tsx              64   providers and the onboarding Gate
│   ├── (tabs)/_layout.tsx       92   floating pill tab bar
│   ├── (tabs)/index.tsx        139   Today
│   ├── (tabs)/journey.tsx      192   Journey (30-juz path)
│   ├── (tabs)/awards.tsx       187   Awards ("Milestones")
│   ├── juz/[juz].tsx           124   page grid for one juz
│   ├── collection.tsx          121   emblem collection
│   ├── streak.tsx              219   streak detail and calendar
│   ├── begin.tsx               136   pick-a-ball chooser
│   └── recite.tsx              285   recite, rate, reward
├── components/
│   ├── ui.tsx                  102   T, Card, Button
│   ├── motion.tsx              108   Rise, Pop, PressScale, Blob, HUES
│   ├── onboarding.tsx          657   17-step state machine
│   ├── onboarding-parts.tsx    323   onboarding building blocks and charts
│   ├── intro.tsx               167   welcome screen and illustrations
│   ├── plan-summary.tsx        163   plan card with minutes stepper
│   ├── daily-ring.tsx          139   segmented ring on Today
│   ├── streak-art.tsx          140   Flame, WeekStrip, Badge
│   ├── streak-celebration.tsx  135   streak count-up and goal picker
│   └── glow-shape.tsx           48   mihrab-arch glow
├── constants/theme.ts           42   palette, Serif, Spacing, TabInset
├── data/quran.ts               104   range lookups over quran-meta.json
├── emblems/
│   ├── glyphs.tsx              677   58 drawn symbols plus fallback star
│   ├── emblem.tsx              128   coin renderer and metal palette
│   └── tiers.ts                 78   hold tracking and tier rules
├── garden/                   1,116   parked; nothing imports it
├── hooks/                       15   use-theme, use-color-scheme
├── lib/
│   ├── plan.ts                 582   the plan engine
│   ├── db.ts                   143   schema and queries
│   ├── game.ts                 121   level, streak, awards, records
│   ├── snapshot.ts              76   in-memory read model
│   ├── strength.ts              63   decay model, dayKey
│   ├── ranges.ts                37   range arithmetic (onboarding only)
│   └── parts.ts                 34   onboarding answers to progress rows
└── state/store.tsx             377   the only writer
```

## 4. Data model

**Quran data** (`src/data/quran-meta.json`, 13.7 KB): 6,236 ayahs, 114 surahs (`n`, `ar`, `en`, `meaning`, `ayahs`, `start`), 604 page starts, 30 juz starts. Metadata only. Every ayah has a global id from 1 to 6236 and every lookup in `quran.ts` is a binary search or range check. The lookup functions do not check bounds.

**SQLite schema** (`src/lib/db.ts:26-64`, `user_version` 1, a single migration block):

| Table | Columns |
|---|---|
| `ayah_progress` | `ayah_id` PK, `state`, `strength`, `last_reviewed_at`, `memorized_at`, `updated_at` |
| `review_log` | `id` PK autoincrement, `day`, `kind`, `title`, `rating`, `noor`, `at`; index on `day` |
| `daily_plan` | `day` PK, `json` |
| `settings` | `key` PK, `value` |

Settings keys in use: `onboarded`, `plan_settings` (JSON), `holds` (JSON), `direction` (legacy fallback), `garden_seen` (parked code only).

Observations:
- `kind` and `rating` are free text with no constraints.
- `daily_plan` gains a row per day and is never pruned.
- The whole `review_log` is loaded into memory at startup.

**Snapshot** (`src/lib/snapshot.ts`): four typed arrays indexed by ayah id. `withRows()` copies all four and applies changes.

**Memory model** (`src/lib/strength.ts`): states NotStarted 0, Memorizing 1, Memorized 2. Recorded strength is 0.9 / 0.6 / 0.3 for solid / shaky / weak. Displayed strength decays with a half-life of `20 + 80 × strength` days. A solid review raises strength to `max(previous, 0.8) + 0.07`; any other rating resets it to that rating's value.

## 5. State management

`src/state/store.tsx` exposes `ready`, `onboarded`, `snapshot`, `now`, `settings`, `plan`, `log`, `holds`, and derived `noor`, `level`, `streak`.

| Action | Called from |
|---|---|
| `markRanges` | `juz/[juz].tsx:54` |
| `markParts`, `finishOnboarding` | `onboarding.tsx:219-220` |
| `completeTask` | `recite.tsx:73` |
| `updateSettings` | `recite.tsx:92`, plan card on Awards |
| `startOver` | `awards.tsx:34` |

**Plan settings** (`plan.ts:65-75`): `direction` (`end`), `goal` (`all` / `parts` / `keep`), `goalJuz`, `days` (seven booleans, Sunday first), `minutes` (30), `targetAt`, `motives`, `streakGoal`, `speed { review, fresh }`.

**Startup** (`store.tsx:137-165`): load progress, log and settings in parallel, build the snapshot, reconcile emblem holds, load or build today's plan, then set `ready`.

## 6. Plan engine

`src/lib/plan.ts` budgets everything in minutes.

1. `survey()` walks 604 pages once: strength, share memorized, lines to learn or relearn.
2. `allocate()` pays review first (the last 14 days daily, plus older material on a 7 to 30 day cycle), capped at half the budget while there is still material to learn. The remainder goes to new work, which halves when more than 30% of material is weak and pauses above 50%.
3. `buildPlan()` emits up to four tasks with stable ids `old`, `recent`, `new`, `rescue`.
4. `projectFinish()`, `summarizePlan()` and `projectCurve()` simulate forward week by week.

Key constants: 15 lines per page; 1.5 or 3 minutes per review page; 4 minutes per new line, 2 per relearned line; at most 45 new lines a day; rescue below 0.45 strength; base noor old 80, new 60, rescue 60, recent 40. A comment at `plan.ts:10-11` says the speeds and thresholds should be reviewed by a hifz teacher.

## 7. What does not exist

| Capability | Status |
|---|---|
| Backend or any network call | None |
| Accounts, authentication, profiles | None |
| Cloud sync, backup, export, import | None |
| Analytics, crash reporting | None |
| Notifications, reminders | None (not installed) |
| Audio playback or recording | None (not installed) |
| Quran text, translation, mushaf images | None |
| Over-the-air updates | None (`expo-updates` not installed) |
| Internationalisation, RTL | None (English strings inline) |
| Haptics | None (not installed) |

## 8. Testing and tooling

- `npx tsc --noEmit`: passes with no output.
- ESLint with the project config: 0 errors, 1 warning in a generated, git-ignored file. (`npx eslint .` was run rather than `npx expo lint`, to avoid writing a cache during a read-only audit.)
- No test files, test runner, CI, or hooks.
- No `TODO`, `FIXME`, `any`, or `@ts-ignore` in the source.

## 9. Technical issues

### High

| # | Issue | Evidence | Status |
|---|---|---|---|
| H1 | *(Fixed 2026-11-15 on branch `milestone-1/keep-completed-tasks`: `rebuildPlan` in `plan.ts`, wired into `markRanges` and `markParts`.)* **Editing progress resets today.** `markRanges` and `markParts` rebuild today's plan with every task undone. After reciting, marking any page on the Juz screen clears the day's completion and the same tasks can earn noor again. `updateSettings` has a guard for this; these do not. | `store.tsx:198`, `213`; guard at `312` | Verified |
| H2 | **Startup failure leaves the splash up forever.** The startup effect has no error handling, and it parses saved JSON (`holds`, the saved plan) without a guard. If anything throws, `ready` never becomes true and the Gate renders nothing. | `store.tsx:130`, `137-161`; `_layout.tsx:13`, `48-52` | Verified |
| H3 | **Juz screen throws on Android.** Page editing uses `ActionSheetIOS`. | `juz/[juz].tsx:4`, `44` | Verified |
| H4 | **Icons have no non-iOS fallback.** All 30 `SymbolView` uses pass a plain SF Symbol name with no `fallback` and no per-platform name, so the tab bar, close buttons, ring centre and row icons would render empty on Android and web. | 30 uses, 0 fallbacks (grep) | Verified in code; not run on a device |
| H5 | *(Fixed 2026-11-15 on branch `milestone-2/atomic-recitation`: `saveRecitation` in `db.ts` writes progress, log, plan and settings in one transaction.)* **Recitation is saved in three separate writes.** Progress, log entry and plan are written one after another without a shared transaction. A failure in between could credit progress without marking the task done. | `store.tsx:261-263` | Verified |
| H6 | **Stale plan across midnight.** The plan refreshes only at startup, on return to foreground, or after a mutation. If the app stays open past midnight, completing a task saves yesterday's task list under today's key, and today's real plan is then never built. | `store.tsx:168-176`, `252-263` | Verified |

### Medium

| # | Issue | Evidence | Status |
|---|---|---|---|
| M1 | *(Fixed 2026-11-15 on branch `milestone-3/streaks`.)* **Streak badges and "Longest streak" ignore rest days.** The current streak skips rest days; `longestStreak` counts calendar-consecutive days. A reciter with rest days can have a current streak larger than their "longest", and cannot earn the 7, 40, 100 or 365 day badges. | `game.ts:23-35` vs `37-49`, `88-92` | Verified |
| M2 | **New emblem opens the wrong surah.** Completing a surah from 2 to 57 shows a "New emblem" card; tapping it passes a surah that is not in the Collection list, which falls back to the first emblem. | `collection.tsx:22-28` | Verified |
| M3 | *(Fixed 2026-11-15 with H5: it now reads only refs and holds an in-flight guard.)* **`completeTask` reads React state, not the `latest` ref**, and takes `plan` from its closure, so the "back-to-back actions see fresh data" guarantee does not hold for it. | `store.tsx:236-247`, `266` | Verified |
| M4 | **Unhandled failures in screens.** If `completeTask` rejects, the recite screen stays busy. `markRanges` is called without handling its promise. Onboarding re-throws with no message. No error boundary exists. | `recite.tsx:71-76`, `juz/[juz].tsx:54`, `onboarding.tsx:218` | Reported |
| M5 | *(Fixed 2026-11-15: setup now saves progress, settings and the flag in one transaction, `db.ts` `saveOnboarding`.)* **`finishOnboarding` saves the `onboarded` flag before the plan is built.** A failure in between leaves the user onboarded with no plan. | `store.tsx:220-224` | Verified |
| M6 | *(Fixed 2026-11-15 on branch `milestone-3/streaks`: streaks step by calendar day.)* **Daylight-saving edge in the current streak.** `streakFor` steps back in fixed 24-hour units, so around a clock change a real day can be skipped. `longestStreak` anchors at noon and is safe. | `game.ts:25-32` | Reported |
| M7 | **Travelling across time zones** can repeat or skip a day, because `dayKey` uses device-local time for both the plan and the log. | `strength.ts` (`dayKey`) | Reported (inference) |
| M8 | **Web:** `Alert.alert` does nothing in `react-native-web`, so "Start over" has no effect; the tab bar inset is 0, so content scrolls under the bar. | `awards.tsx:31-35`, `theme.ts:42` | Reported |

### Low

| # | Issue | Evidence | Status |
|---|---|---|---|
| L1 | Strength thresholds 0.75 and 0.45 are repeated as literals in six files instead of one shared constant. | `strength.ts:39-40`, `tiers.ts:30-31`, `game.ts:72`, `plan.ts:95`, `192`, `journey.tsx:43`, `64` | Reported |
| L2 | `useTheme()` branches on colour scheme though both palettes are identical; `emblem.tsx:62-67` keeps a dead light-mode branch. | `hooks/use-theme.ts`, `emblem.tsx` | Reported |
| L3 | `recite.tsx:7` imports `KIND_HUE` from the route file `app/begin`, against the rule that `src/app/` holds only routes. | `recite.tsx:7` | Reported |
| L4 | Finish-date projection: in a week that finishes relearning, the leftover minutes are not spent on new lines, making the estimate slightly pessimistic. | `plan.ts:478-482` | Reported (inference) |
| L5 | `settings.motives` is collected in onboarding and never read. The glyph `hue` field is never read. `totals.pages` on Journey is computed and never shown. | `onboarding.tsx`, `glyphs.tsx:11-13`, `journey.tsx:55-67` | Reported |
| L6 | Surah name spellings differ between the data ("Al-Faatiha", "An-Naas") and hard-coded copy ("Al-Fatiha", "An-Nas", "Ya-Sin"). | `quran-meta.json`, `intro.tsx:14-22`, `onboarding.tsx:69-70` | Reported |
| L7 | Stale comments: `ui.tsx:16` gives type sizes that differ from the styles; `juz/[juz].tsx:31` says it is the only place page numbers are shown. | as listed | Reported |
| L8 | Performance: plan summary can run the weekly projection about 120 times per change, and every mutation copies the snapshot and re-summarises all 114 surahs, all on the JS thread. Likely fine on current iPhones; untested on low-end Android. | `plan.ts`, `plan-summary.tsx:40` | Reported (inference) |

### Found during Milestone 2 review (open)

| # | Issue | Evidence | Status |
|---|---|---|---|
| N1 | **No busy timeout on the database.** `withExclusiveTransactionAsync` runs on its own connection. A write on the main connection while a transaction is open fails at once with "database is locked" instead of waiting, and a save started while another write is open fails the same way. The reciter sees the retry message; nothing is corrupted. | `expo-sqlite` `SQLiteDatabase.ts` (`Transaction.createAsync`); reproduced with two connections on a WAL file | Verified by the reviewer |
| N2 | **A failed connection close after commit could double-credit.** expo-sqlite closes the transaction connection after `COMMIT`; if that close rejects, the save reports failure although the data is committed, and a retry writes a second log row. Rare. | `store.tsx` `completeTask` | Reasoned, not reproduced |
| N3 | **Emblem holds can be overwritten by a concurrent edit.** Holds are reconciled before the save and published after it; an edit that changes holds in that window is overwritten. Narrow, and affects tier timing only. | `store.tsx` `completeTask` | Reasoned, not reproduced |

## 10. Parked and leftover code

- **`src/garden/`** (5 files, 1,116 lines): a former Garden tab, parked on 2026-11-15. Functionally complete, imports only live modules, and nothing imports it. `garden/screen.tsx:71`, `84` reads and writes settings directly, bypassing the store.
- **Template leftovers:** README, LICENSE, app icons, splash image, unused images, the `reset-project` script entry, unused dependencies.

## 11. Where CLAUDE.md differs from the code

CLAUDE.md is accurate on the data model, migrations, snapshot, decay model, task ids, plan persistence, rewards, routing and the 58 drawn glyphs. Two statements do not hold:

1. "A mutation always … updates the `latest` ref … rebuilds and re-saves today's plan." `completeTask` reads React state and saves the plan with the task marked done rather than rebuilding (reasonable, but not as documented). `updateSettings` skips the emblem hold check.
2. The visual conventions say gold means reward. In code gold also means "new memorization" and "shaky" (see [DESIGN.md](DESIGN.md)).
