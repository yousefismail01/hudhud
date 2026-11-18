# CLAUDE.md

Guidance for working in this repository. Read `AGENTS.md` too (Expo rules: verify APIs against the versioned docs, never hand-edit `ios/`/`android/`, dev builds for native modules).

**Hudhud** (formerly "Hifz") is an Expo / React Native app that plans and tracks Quran memorization (hifz), with reading (khatm) beside it, optional accounts (Supabase: backup, friends, groups, classes) and a rewards layer. Slug, URL scheme and package are `hudhud`, bundle ids `com.hudhudapp.*`; only the working folder and the SQLite file `hifz-app.db` keep the old name (renaming the file would orphan local data).

Many modules open with a doc comment that **is the design** (`memory-model.ts`, `order.ts`, `goals.ts`, `assigned.ts`, `pause.ts`, `checks.ts`, `pooled.ts`, `sheet-gate.ts`, `router.ts`, `perf-suite.ts` and others). Read it before changing the module; constants' values and their reasons live in the code, not here. Product and design background: `docs/PRODUCT.md`, `docs/DESIGN.md`, `docs/REFERENCE_BRILLIANT.md` (the visual reference and route map), `docs/APP_STORE.md`.

## Commands

```bash
npx expo install <pkg>   # ALWAYS instead of npm/yarn add (SDK-compatible versions)
npx expo start           # dev server (npm run ios / android / web)
npx expo lint            # lint
npm run typecheck        # tsc --noEmit
npm test                 # Jest (jest-expo), TZ=America/New_York so date tests are deterministic
npm run test:long        # + long plan simulations and the memory-model gate (LONG=1); run before committing engine changes
npm run bench            # perf-suite on Node against PERF_BUDGETS, plus the store bench; not in npm test
npm run test:sql         # SQL attack tests on a throwaway local Postgres
npm run test:integration # client code against the real SQL through a local PostgREST (needs postgresql@16 + postgrest)
npx expo-doctor
npx eas-cli@latest build --profile development|preview|production
npm run release:ios      # TestFlight: checks, bumps version (patch; -- minor|major), commits + tags, builds, submits
npm run version:bump     # only raise the version (app.json, package.json, package-lock.json)
```

- Run lint, typecheck and tests before declaring a task done.
- **Versions**: the build number is EAS's (remote, auto-increment). `expo.version` is raised only by `scripts/bump-version.mjs`, which `release:ios` runs. Never build for TestFlight by hand without raising it.
- **Tests**: pure logic in `src/lib/`, tests beside it as `*.test.ts` (never under `src/app/`). Fixtures: `src/lib/testing.ts` (snapshots), `testing-sim.ts` (`simulate`: the plan day by day as the store runs it; `describeLong` keeps long runs out of `npm test`), `testing-memory.ts`. The store has its own tests, `src/state/store.test.tsx`, over a real in-memory SQLite (`src/state/testing-store.tsx`: `mountStore`, fake timers, `AppState` by hand, `restart()`): **add a case there with any new store action.** No screen or component tests.
- **Performance**: `src/lib/perf-suite.ts` lists benches over `perf-fixtures.ts`; `npm run bench` holds them to `PERF_BUDGETS` (about 16 ms on a phone for interaction work, 50 ms for opening a screen; `OVER_TARGET` names exceptions); `/dev/perf` times the same on Hermes. Add a bench for any new function a screen or the store calls on a render. `src/lib/perf-identity.test.ts` fingerprints every engine answer over 67 reciters: a speed-up must never change a plan. Re-record (`WRITE_IDENTITY=1`) **only for a deliberate change of behaviour**.

## Architecture map

| Where | What |
|---|---|
| `src/app/` | Expo Router routes only (typed routes). `_layout.tsx`: `SQLiteProvider` → `StoreProvider` → `Gate` (Onboarding until set up, else the Stack). Tabs: Today (`index`, re-exports `components/today.tsx`), Quran (`journey`), Community, You. `src/app/dev/` benches are dev-only and blocked from release bundles by `metro.config.js`. |
| `src/data/quran.ts`, `mushafs.ts` | Ayah ids 1–6236 (Hafs); surahs, juz, hizb, quarters, ruku' (556 passages), manzils, pages as contiguous id ranges. Tanzil data (CC BY 3.0): `src/data/MARKERS.md`, `MUSHAFS.md`, rebuilt by `scripts/build-markers.mjs` / `build-mushafs.mjs`. |
| `src/lib/db.ts` | SQLite: `ayah_progress`, `review_log` (`seq`, `undo`), `daily_plan`, `settings`, `progress_edits`. `migrate()`. |
| `src/lib/snapshot.ts` | Immutable read model: typed arrays per ayah (`state`, `strength`, `reviewedAt`, `memorizedAt`; `recall`, `heart`). `withRows()` copies. |
| `src/lib/strength.ts` | Memory model: `effectiveStrength()` decay, `strengthAfter()` (firm/settled earned by spacing), the day cache (`dayKey`, `shiftDay`, `calendarDaysBetween`). |
| `src/lib/plan.ts` | The engine: `survey`, `allocate`, `walk`, `compose`, `scheduleOf`, `buildPlan`, `rebuildPlan`, `explainPlan`, `planStatus`, `minutesNeeded`, `projectFinish`/`summarizePlan`, `passageOutlook`, `upNext`, the floor. |
| `src/lib/` engine satellites | `agenda.ts` (skips, asides, Today only, `settleAgenda`), `recitation.ts` (`applyRecitation`, `ayahAfter`), `order.ts` (learning order), `goals.ts`, `assigned.ts`, `heart.ts` (by heart), `focus.ts`, `motives.ts`, `guidance.ts`, `extra.ts` (Do more), `log-session.ts`, `rewind.ts` (deleting entries), `pause.ts` (lighter days), `attendance.ts`, `selfcheck.ts`, `forecast.ts`, `why.ts`, `pace.ts`, `memory-model.ts`, `checks.ts`, `rate-parts.ts`, `memorized.ts`, `away.ts`. |
| `src/lib/labels.ts` | Every name of a range: `labelOf`, `titleOfRanges`, `spanTitle`. `outline.ts`: a juz as hizb → quarters → passages. |
| `src/lib/khatm.ts` | Reading cover to cover, beside hifz. |
| `src/lib/game.ts`, `freeze.ts` | Noor, level, streak, awards; streak freezes. `src/emblems/`: one medallion per surah. |
| `src/lib/shown.ts` | What Today and You may show (`showsWeeklyReview`, `showsTomorrow`, `nothingToday`, …). |
| `src/lib/backup.ts`, `backup-engine.ts`, `backup-api.ts` | Backup document, the `decide()` rule, the uploader. |
| `src/lib/social/` | `api.ts` (every operation, resolves a `Result`, never throws), `decode.ts`, `summary.ts`, `types.ts`, `sync.ts`/`uploader.ts`, `filter.ts`, `invite.ts`, `board.ts`, `glance.ts`, `report.ts`, `words.ts`, `fixtures.ts`. |
| `src/lib/` other | `reminders.ts`, `push.ts`, `account.ts` + `account-api.ts`, `crash-report.ts` / `crash-reporter.ts`, `pooled.ts`, `export.ts`, `asks.ts`, `router.ts`, `foreground.ts`, `sheet-gate.ts`, `appearance.ts`, `feedback.ts`, `queue.ts`. |
| `src/state/` | `store.tsx` (the only writer), `account.tsx`, `backup.tsx`, `social.tsx`, `social-screen.tsx`, `push.tsx`, `reminders.tsx`, `pooled.tsx`, `teacher-checks.ts`. |
| `src/ui/` | Design system: `tokens.ts`, `type.tsx`, `core.tsx` (`feel`), `sheet.tsx`, `rows.tsx`, `art.tsx`, `bird.tsx`/`hudhud.tsx`, `avatar.tsx`, `tab-bar.tsx`, `task-look.ts`, `why-sheet.tsx`, `share-card.tsx`, `sound.ts`. |
| `src/components/` | Screen-sized pieces: `today.tsx` (+ `today-fixtures.ts`), `onboarding.tsx`, `asks.tsx`, `memorized-picker.tsx`, `log-session.tsx`, backup UI, `invite.tsx`, `came-back.ts`, `export-data.tsx`. |
| `supabase/` | `migrations/`, `tests/` (SQL attacks, `run.sh`, `integration.sh`, README), `functions/` (Edge Functions), `templates/` (auth emails, pasted by hand). |
| `integration/` | Jest suite against real SQL + PostgREST (`contract.test.ts`, `harness.ts`). |
| `site/` | hudhudhifz.com static pages (reset, join/add, rules, privacy, credits), `vercel.json`, `.well-known/apple-app-site-association`. |
| `scripts/` | data builders, `build-sounds.py`, `bump-version.mjs`, `release-ios.sh`. |

## Invariants

### Data and the store

- **Ayah ids are the model.** Everything is `AyahRange[]` (`{ start, end }`, inclusive); lookups are binary searches or range checks. The unit of work is the **passage** (a ruku', always inside one surah).
- **Migrations**: schema changes go through `migrate()` with `PRAGMA user_version`: append a new `if (version < N)` block, **never edit an existing one**. New plan/agenda state goes in a JSON `settings` key with a tolerant `read*` (malformed → dropped/default), not a schema change.
- **Snapshots, agendas, settings, plans, task lists and engine results are never mutated in place.** The engine memoises by input identity (`plan.ts` `remembered`, WeakMaps keyed by the snapshot; `forecast.ts`) and several callers share one result object. Copy with `withRows` / replace objects.
- **Never compare raw `strength`**: always decay it against `now` (`effectiveStrength`, or `strengthNow` on screens, which shows by-heart material solid). Exception by design: firm/settled tiers read the recorded strength.
- **Due is a calendar day**: `shiftDay` / `dueDayOf` / `isDueOn`; never add days in milliseconds. The day cache is exact for one time zone: the store calls `resetDayCache` on return from background and at midnight; tests that change zone call it too.
- **The store is the only writer.** `src/state/store.tsx` owns every mutation; screens never touch `db.ts`; other providers (account, backup, social, pooled, teacher checks) read the store and write only through its actions. A mutation: write SQLite → `withRows` → update the `latest*` refs → reconcile emblem holds → rebuild and save today's plan.
- **Compute → commit → publish.** A recitation (and every action of its kind: `logSession`, `logRead`, `applyCheck`, deletion, restore) is computed purely (`applyRecitation`), committed in one transaction (`saveRecitation` / `saveDeletion` / `importAll`), then published. A failed commit leaves memory unchanged.
- **Inside `withExclusiveTransactionAsync` use only the `txn` handle**: `db` is another connection and fails with "database is locked".
- **Actions read `latest*` refs, never React state.**
- **One `planQueue`** (`serialQueue`, `lib/queue.ts`) runs every action that changes the plan or agenda (recitations, skips, asides, edits, settings, goals, order, assignments, checks, pauses, restore, start over, and the plan at launch, foreground and midnight). Jobs read refs inside the job; **inside a job call `planNow`, never the queued `ensurePlan`**.
- `now` lives in the store (stable within a render), refreshed on mutations and on a real return to the foreground. **Only a real return from the background refreshes**: use `useCameBack` (`components/came-back.ts`, `lib/foreground.ts` `cameBack`), never a raw `AppState` 'active' (system sheets and alerts fire it too).
- **Saved plans and agendas are read with `readPlan` / `readAgenda`**, which drop malformed fields: damaged storage never stops a plan.
- **A completed task is a frozen record.** `rebuildPlan` keeps done tasks exactly, never builds a second task of a completed kind, leaves passages touched today out of pending tasks, does not rebuild a kind skipped today, keeps extras. **Never copy `done` onto a freshly built task by id.** `isStalePlan()` catches page-engine plans. Settings changes replan today only while nothing is recited.
- Task ids: `old`, `recent`, `new`, `rescue` (one a day each, `/recite?task=<id>`), and `extra-N` (`nextExtraId`) for Do more / logged / chosen sessions. Relearning is the `new` id with `relearn: true`: **there is no fifth task kind**, and reading is never a `Task`.
- **`settings.speed` is derived, never set by hand**: `speedOf()` of the pace model (`lib/pace.ts`, `pace` setting); only a timed recitation adds a sample (out-of-range samples dropped, not clamped); `updateSettings` always re-derives it. Reading pace is separate and never in `settings.speed`.
- **Counts**: kept is counted in sections (passages kept in full), each once (`juzCounts()` counts a passage in the juz it begins in; the 30 add up to `overview().sections`). `overview().pages` is 15-line units: never label one as the other. **No screen counts again**: use `juzCounts` / `overview()`.
- **Names go through `lib/labels.ts`.** A bare surah name means all of it; one stretch is named once (`titleOfRanges`, `spanTitle`; `split.test.ts` scans for breaks). A page number never goes in a title, subtitle or place: `pageRef` is separate. The mushaf setting never changes what is scheduled, and a change of print alone never rebuilds today's plan. A print is added only with a licensed table and five independently checked anchors (`MUSHAFS.md`); a mushaf id keeps its table for good, and an unknown id reads as no page numbers, never another print. An ayah is on the page it begins on.
- **The log**: one `review_log` row per recitation; relearning is logged `'relearn'` (`logKindOf`), read back through `kindOfLog` (which counts it as new; `'read'` is null). Streak, freezes and `awayOf` derive recited days from the log whatever the kind (reading counts).
- **Streak** only through `streakFor` / `longestStreak` / `awardsFor` / `recordsFor` with the store's `frozenDays` (or `streak` / `bestStreak`). Freezes (`lib/freeze.ts`): `settleFreezes` is idempotent and path-independent, `settleRecitation` replays from the `base` checkpoint, both property-tested; keep them so. Settlement runs on one queue that start over joins. Paused (lighter) days are passed over like rest days: never spent on, never earned by; calendars ask `pausedDays` first.
- **Deleting an entry** (`lib/rewind.ts`, property-tested): every change to progress keeps what it replaced (`review_log.undo`, `progress_edits`); deleting replays every later entry through `ayahAfter` (the one per-ayah rule `applyRecitation` uses) so the result equals the history without it, then restores walk, long ayah, goals, by heart, khatm and freezes only as the doc comment says. The alert's words are `DELETION_WORDS[deletionCase]`: never promise what is not done. Any new state an entry moves must be kept in its undo and handled here.
- **Edits of what is memorized** (`lib/memorized.ts`): an ayah known before and still in the mask gets no row unless a change names it; nothing is saved until Apply (`editMemorized`). Quick fixes go through `markRanges` with Undo (`undoEdit(seq)`).
- **Teacher checks** (`lib/checks.ts`) move only memorized ayahs' strengths, never one the student recited on the check's day or later, write no log row (owner's decision: a check is not the student's recitation), apply only with consent, and `mark_check_applied` is sent only after the store's commit.
- **Assignments** (`lib/assigned.ts`): the social layer reads, the store's `setAssigned` writes. No assignments ⇒ the plan is exactly the plain one. The `assigned` key is the phone's own (`isLocalKey`): never in the backup or export. Done is never sent by the store.
- **Reading (khatm)** sits beside hifz: never writes `ayah_progress`, never touches strength, the walk, the agenda or the budget; the plan engine never sees it. `settings.hifz === false` is a reading-only reciter (absent = true; the engine never reads it).

### The plan engine (`src/lib/plan.ts`)

The heart of the app. It costs everything in minutes (per 15 Madinah lines, `AYAH_LINES`) against the daily budget: survey → allocate (review first: recent block, then older material at its interval; new work gets what is left, halved/paused on high repair share above `SLOW_FROM_PAGES`) → the walk (old review in mushaf order from the stored `agenda.walk`) → compose. Rules to keep:

- **`scheduleOf()` is the one place** tiers, intervals, due days and by-heart checks are worked out; `compose()` and `passageOutlook()` both use it, so what the UI says comes back on a date is what the plan does.
- **`learningOrder()` is the one sequence new lines are learned in** (relearning first in mushaf order → dated goals and assigned memorization → "Memorize next" pins → begun surahs → direction → "Later"; `lib/order.ts` doc comment). `nextPortion`, `goalNeeds`, `upNext`, Do more, the forecast and the projection all walk it. Readers are handed `orderKeyOf(settings)`, **never `settings.direction` alone**. Default direction is `'juz'` (Juz 'Amma first, then each juz from the start); `settings.ammaFrom` says where Juz 'Amma begins; `migrateDirection` reads a saved `'end'` as `'juz'` unless `orderChosen`. Review never reads the order.
- **`minutesNeeded()` is the one "minutes a day needed" figure**, shared by `planStatus().neededMinutes` and `summarizePlan().neededMinutes` / `.minimumMinutes`; never compute another. It is never below what keeps what is memorized (`keepFigure`), so adopting it clears `overloaded` and asks no more (property-tested in `device-findings.test.ts`, `goals-plan.test.ts`).
- **`planLevers()` is the one set of levers** for focus and motives, read by allocate, review cap, intervals and projection alike. Balanced (and no motives) is exactly the plain plan. Moving the dial always goes through `withFocus()` (records `cycleFrom`; a shorter cycle eases down). No motive moves an interval, deadline or `keepMinutes`.
- **The floor** (no focus, motive, Today only or lighter day removes it): (a) lines memorized in the last `FLOOR_RECENT_DAYS` are always reviewed; (b) forgotten lines are relearned or tried again before further new ones; (c) due repair never waits for new work (`REPAIR_FLOOR`).
- **The budget**: a day's planned minutes exceed the budget by at most max(`DAY_OVER_MINUTES`, `DAY_OVER_SHARE`), except one indivisible long ayah (`walk.test.ts`, 180 days, budgets 5–60). Review never exceeds the budget; rescue is paid from older review. Review ranges name memorized ayahs only.
- **Deadlines** (`deadlineDays`) are what the walk is built to meet (the lap rule, pulling forward, catch-up). Past-deadline material is paid first, up to the whole budget, out of new work; when it does not fit, new work and relearning are held (`holdsNew` / `holdsRelearn`). Pulled pieces, rescue, by-heart checks and assigned review each take at most `PULL_SHARE` of older review, never from late material's minutes. No passage is in two pieces in a day; merging adjacent pieces (`joinSegments`) never adds a piece.
- **The walk's position is stored** (`agenda.walk`, moved to the task's `resume` inside `saveRecitation`), not derived.
- **Not-memorized ayahs' `reviewedAt` means "last tried"** (new lines rated Forgot stay `NotStarted`, retried with `retry: true`); nothing else reads it that way.
- **A short surah is never cut** unless it cannot fit (`SHORT_SURAHS`, `short-surah.test.ts`). An ayah too long for a day is one continuing task (`Task.part`), memorized only on its last part, the parts in `agenda.longAyah`.
- **By heart** (`lib/heart.ts`) is in the review mask (out of every review computation), still counts as kept everywhere, is not an aside, is never suggested back; the plan never reads `snapshot.heart`. It ends on any Shaky/Forgot or edit; its yearly check is never floor material.
- **Goals never thin review**: budget, deadlines, catch-up and the floor are untouched (asserted beside the same reciter without goals). `MAX_GOALS` (10) is the owner's number. Goals are marked met only by `settleGoals` (recitation or edit), never by a replan. Goal names come from `goalTitle`, never free text.
- **Lighter days** (`lib/pause.ts`): only `compose` reads the pause; nothing is frozen (decay, due days, `scheduleOf`, `planStatus`, the projection ignore it).
- **Projection** (`projectFinish` / `summarizePlan`) is deliberately conservative; its first week is today's split exactly; it is never more than a week earlier than a day-by-day run (tested). `Outlook`/attendance change estimates only; `buildPlan` still plans every active day in full. `NO_OUTLOOK` must give exactly the old answers. `finishWindow` is costly: only Your plan, the focus picker, setup's summary and goals ask (memoised), never Today.
- **The forecast** (`forecast.ts`) reuses `settleAgenda` + `buildPlan` + `applyRecitation`: never duplicate rules there. Screens memoise it.
- **The memory model** (`lib/memory-model.ts`) is built but gated: `LEARNED_IN_PLAN` is false because the gate (`memory-eval.test.ts`) failed. Change the model only with the gate. A recall multiplier of 1 must give identical answers. Evidence comes from the log's undo data.
- **Pooled ratings** (`lib/pooled.ts`) are collected, not used: `USE_POOLED_PRIORS` is false until its doc comment's gate and the owner's yes. Nothing in plan, pace, store or agenda reads it (tested).
- `explainPlan()` / `whyOf()` read the same plan with a trace; `short` ≤ 4 words, `summary` ≤ 12.
- Run `npm run test:long` before committing engine changes; long comparisons are calibrated as their comments say.

### UI

- **Routes are `src/app/` only.** Import `router` from `'@/lib/router'` (double-tap guard), never from `expo-router` (ESLint enforces).
- **Build with `src/ui/*`**, not raw RN: `Txt`, `Button`, `Lipped`, `Tile`, `Card`, `PressCard`, `KeyChip`, `NavBar`, `IconButton`, `Wash`, `Progress`/`LessonBar`, `Sheet`/`Choice`, `rows.tsx`. Settings pages are `rows.tsx` lists; a row with no `onPress` shows no chevron.
- **Sheets**: always `Sheet`. A sheet asked to open while another closes waits (`lib/sheet-gate.ts`: iOS refuses a second modal and RN never retries); still prefer one sheet whose content steps over opening a sheet from a sheet. A sheet with a text field takes `keyboard`.
- **Themes**: every token in `src/ui/tokens.ts` is a `[light, dark]` pair. **Never write a hex or `rgba` in a screen**: add a pair to `tokens.ts` (dark value designed for the dark canvas; `text` 4.5:1 on `canvas` and `raised`; a colour that must not change gets equal values). **Colours read in JavaScript** (svg fills/strokes/stops, Animated interpolation, string alpha) **use `usePalette()` or `resolve(token, useScheme())`**, never `color.*` (DynamicColorIOS). Text on the owner's art uses `color.onArt`. Lock in (`focus.tsx`) is dark in both themes (`color.night*`). A fixed Light/Dark choice reloads the app (`reloadAppAsync`) by design. Appearance is read synchronously before any stylesheet (`startAppearance`).
- Colour carries meaning: emerald/teal solid and progress, gold new and reward, blue old review, coral slipping/forgot (and relearning: never gold "New"), sand shaky, violet reading. One typeface, Hanken Grotesk. Icons are SF Symbols.
- **Accessibility**: every choice (tiles, pills, cells, rating tiles) is `accessibilityRole="button"` with `accessibilityState={{ selected }}` (no radio/checkbox roles on iOS). Decorative symbols and images take `accessible={false}`. A pressable that looks like a card must act.
- **Hudhud appears once per screen at most**: `BirdStage` + `Bird` (`src/ui/bird.tsx`); a sheet takes him with a higher `priority`. Keep him large, never over what is read to recite. **Never inside a view with a static `scale` transform** (size the parent). Reactions through `useBirdEvent` / `useBirdQuiet` / `useBird().gesture`; motion on the native driver, stopped out of focus or in background. `/dev/bird` is the bench.
- **Reduce Motion** (`useReducedMotion`, `components/motion.tsx`): no flights, hops, bobbing or breathing loops, and **nothing advances by itself** anywhere.
- **Art**: the owner's, behind named components (`Art`, `KindArt`, `StreakMark`, `FinishArt`, `Wordmark`, `Avatar`, `MedalArt`, `PathNode`, `Emblem`) so files replace drawings in one place. **No people, Prophets or angels in any artwork or symbol; no Quranic text as decoration.** Emblem name/number are text beside the art, never in it.
- **Bundled images go through `Picture`** (`src/ui/picture.tsx`, expo-image: decoded at the drawn size, no memory cache), never React Native's `Image`, which decodes a bundled PNG at full size. Files resized for size live as originals in `assets-src/` and are written to `assets/` by `scripts/build-image-sizes.py` (at most 3x the largest drawn size; edit its table when a picture is drawn larger). Findings in `docs/CRASH_HUNT.md`.
- **Nothing is shown without data behind it**: any new card, row or insight on Today or You gets a rule in `src/lib/shown.ts` (pure, tested); screens ask it. An empty non-rest day explains itself (`nothingToday`).
- **Today is a swipeable carousel** (`components/today.tsx`), one page per task (pending first, then reading, skipped, done; the podium page first once the day is done, with Do more, Week ahead and tomorrow's line; rest, empty and reader pages as before). Top row: settings, the lighter/minutes pill, **the day line** (`dayLine` in `lib/shown.ts`: "4 tasks · 42 min · 1 done", the count dropped when a pill shares the row), the streak. Under it **a chip per page** (`chipWord`: kind icon, "Old 11m", checked once done, the one in view highlighted, tap jumps, scrolls sideways; buttons with `selected`). Each page: the kind, a few words of why (`useShortWhy`) and its marks, its art; **a sliver of the next page's art peeks** at the right edge (pages are `PEEK_SHARE` narrower than the screen; the next page's art is drawn toward its left edge while it is next, `Peeking`). Under the carousel Hudhud with **the one line** beside him (`focusLine`: away → slipping review → goal → a surah being finished → the juz nearest complete; a task line goes to its page; counts as one of `MAX_NOTES`, `saidGoal`; an Undo after a skip takes its place), the card (what it covers: title · page reference, minutes, noor; Start, Not today, Why?; the row opens the task's sheet with "Done it already?"), and the quiet row (Memorize now, Log a session) on every page. **After a recitation** Today lands on the next pending page and the finished task's chip plays a check once Today is in view (none with Reduce Motion).
- **Today's layout is one rule**: the first screen is exactly status bar to `tabPillTop` less `PILL_CLEAR`; the top row, chips, card and quiet row are measured; of the room left (less `PLAIN_WORDS`) Hudhud takes `BIRD_ROOM` (at most `BIRD_SHARE` of the width), a page's words what they need, and its art the rest up to `ART_SHARE` (not drawn below `ART_MIN`). **Never add a height threshold or per-device multiplier**: change the shares. Extra text takes room from the art, never pushes the card under the pill. `/dev/today?state=…&page=N&done=<id>` shows every state (`done` plays a chip's check); add a state when Today gains one, and check smallest and largest phone, light and dark.
- The tab pill: `SLOT` sized to fit a 375-pt phone; Liquid Glass where available, the solid pill otherwise, same size so `tabPillTop` is one figure (NativeTabs deliberately not used).
- **Feedback**: screens ask `feel` (`src/ui/core.tsx`) for one named piece of feedback, never `sound.ts` directly. Moving around is felt, not heard (owner's choice); sounds are for the recitation, errors and rewards. Nothing sounds by itself while a recitation timer runs. Sounds are original (`scripts/build-sounds.py`): no music, voices or anything that could pass for recitation; ambient session, never ducks other audio.
- **Copy**: titles 1–4 words, one short supporting line, buttons 1–3 words; reasons behind Why? or ⓘ. Words for engine states live in pure libs (`goal-words.ts`, `estimate-words.ts`, `social/words.ts`, …), tested.
- Share cards (`ui/share-card.tsx`): one design, fixed colours, the thing shared and the wordmark only: no handle, no totals beyond it, no Quranic text, no people, a group's name only when public; never automatic.
- Setup asks only what the first plan needs; everything else is a default in Settings or asked later through `lib/asks.ts` (at most `MAX_ASKS` a day; a reciter with no `asks` row reads as already asked). Nothing in setup asks for an account, reminders, reading or by heart.

### Server, accounts and privacy

- **Nothing depends on an account.** Signed out (or Supabase not configured: `lib/supabase.ts` is `null` without the env keys) nothing is uploaded and the app is exactly as it was. The client refuses a secret/service-role key.
- **Database changes go in new files** under `supabase/migrations/`, each with RLS on; never edit an applied migration (`20261116140000_private_progress.sql` replaces the social views/functions of the first file: change those there or newer). New social tables reference `profiles(id) on delete cascade` so `delete_my_account()` removes everything. Each migration gets attacks in `supabase/tests/`.
- **Change SQL and client together**: `types.ts` / `summary.ts` with the social SQL, handle rules with `profiles.sql`, `MAX_BACKUP_BYTES` and `backup-api.ts` with the backup SQL, `pooled.ts` with its SQL, `REPORT_REASONS` with `report_reason_ok`, `BLOCKED_TERMS` with the filter's seed list, invite code shapes with the SQL checks (tests read the SQL). A new operation in `api.ts` must be listed in `integration/contract.test.ts`.
- **`friends_view` / `group_view` are patched in place** (photo line; `group_view`'s teacher pause line). A later migration that rewrites either view from an older copy must keep those lines (tests fail otherwise). Write new server calls that the app may reach before the owner applies the migration to treat `PGRST202` as `unsupported` (as `putPause`).
- **Never run tests or scripts against the hosted project**: SQL tests and integration run on a throwaway local Postgres. `admin()` in the harness is for setting scenes, never for an assertion.
- **Privacy by audience**: other people's data is read only through definer functions applying the owner's `SHOW` bits; a hidden field is absent, never zero; with every bit off an audience sees name, handle, avatar only. Teachers see their students in full (the one exception, said in the UI: `TEACHERS_SEE`). Never send ratings, weak spots, the log, titles or times finer than a day in the social summary. Sharing is on by default (owner's choice), but a turned-off choice (`sharing_off` metadata) is never undone.
- **No photos**: the app has no profile photos (removed 2026-11-18); everyone shows their chosen avatar (`Avatar`: art or initial). The server's photo storage (`…170000_profile_photos.sql`, `social_sees_photo`, the `photo` field on cards) is legacy and empty: every stored photo was deleted and uploads are refused (`20261118100000_remove_photos.sql`); `readCard` ignores the field and nothing uploads or loads a photo. Don't add a photo back without the owner.
- **No chat**: members never write to each other (only staff announcements); a test asserts no such function exists. Text is **refused, never masked** by the language filter; the server is the authority.
- **Push** only for the listed events, never leaderboards, progress, streaks or marketing; in a class never the text, a rating or a student's name; allowed checked when queued and again when claimed; at most once. The app never asks for notification permission to register a push token.
- **Edge Functions**: logic in `_shared/*.ts`, pure, everything injected, covered by the app's TS/lint/Jest; entry files are wiring only. Secrets from the function environment only. Account deletion never waits on Apple revocation beyond its timeout and always deletes.
- **New email addresses are confirmed by a code, never a link**; the only link is the password reset, on our own domain (owner's decision after spam filtering). Auth calls resolve an `AuthResult` and never throw.
- **Flight recorder** (`lib/flight.ts`, `lib/flight-recorder.ts`, imported first by the root layout): every 10 s it keeps the screen, JS heap, request count and bytes sent, iOS memory warnings and timer lateness in the key-value store; at launch the previous session is shown in About. It exists because iOS ends the app for memory without a crash report. Nothing is sent; request paths and routes are kept with ids replaced (`cleanPath`).
- **Crash reporting** (EAS Observe): `CRASH_REPORTING` is the one switch; never in `__DEV__`/Jest; `recordError` (`error-log.ts`) is the only sender; text through `scrubText`, routes through `scrubRoute`, router params filtered by `FILTERED_ROUTE_PARAMS` (a test keeps it complete: add any new param the app reads). Never send account id, email, name, handle, progress, plan, anything typed, console logs, screenshots or replay; never call `Observe`/`AppMetrics` from a screen or add a user id or attribute.
- **Pooled ratings** are anonymous by construction: opt-in, sent signed out through their own anon client with a yearly random install key, queued outside the progress database; never add an account, time, title or id to a record.
- **If anything sent off the phone changes, change `docs/APP_STORE.md` (App Privacy) and the site's privacy page with it.**
- **Backup** (`lib/backup.ts`, `backup-engine.ts`): one rule, `decide()`. **No merging, ever**: last writer wins per whole backup, a phone never overwrites a backup it has not seen, and a phone with something to lose is asked. Every `settings` key travels except `isLocalKey` ones (add phone-only keys there). `readBackup` validates everything; **a newer `v` is refused whole and nothing local is touched**; raise `BACKUP_VERSION` for a format change and keep reading older versions. The round trip snapshot → `importAll` → `exportAll` → snapshot is property-tested and must stay identical. The database is read/written for backup only via `exportAll` / `importAll` through the store (`exportData`, `restoreFrom`); export uses the same reader. What the phone remembers about backups lives in localStorage (`hudhud.backup`), never the progress database.
- Not in the backup: announcements, assignments, the pooled queue, appearance.

### Process

- Never commit `node_modules` (or a `node_modules` symlink).
- Release only through `npm run release:ios` (it refuses uncommitted changes, runs checks, bumps and tags).
- Engine changes: `npm run test:long`. Perf-sensitive changes: `npm run bench`; keep `perf-identity` passing.
- Dev previews (`?preview=…`, `/dev/*`) never touch the network or real data; add a state for any new screen state (`/dev/today`, `/dev/recite`, social `?preview=`, `/account?preview=`).
- Test every state on the smallest and largest iPhone, light and dark; say what was not seen.

## Owner decisions (not obvious from code)

- The visual reference is the Brilliant iOS app (`docs/REFERENCE_BRILLIANT.md`); in-app copy is short and plain.
- Review before new work; the plan is conservative. Balanced is the default focus. Setup asks the minimum.
- Default learning order: Juz 'Amma first (from An-Naas), then each juz from the start.
- Resets use a link on hudhudhifz.com; sign-up uses a code.
- Sharing on by default; no chat; no profile photos (removed; the server's photo storage is legacy); teacher checks apply only with the student's consent and are not recitations.
- Backups restore by themselves when the phone has nothing to lose; never merge.
- `MAX_GOALS` is 10; no review goal, no reading goal, no Hijri presets.
- The learned forgetting curve and pooled priors stay off until their gates pass.
- Navigation is felt, not heard. Hudhud is never still (except under Reduce Motion / quiet).
- Words that are Quranic or everyday vocabulary are deliberately not in the blocked list.
- `src/garden/` was removed; the link-based friends are gone (old `profile`/`friends` settings are unread).

## Gotchas

- **Worktrees**: other agents work in `.claude/worktrees/*`; ESLint ignores `.claude/*`, so lint run from the main checkout never covers a worktree (run it inside the worktree). A worktree has no `node_modules`; if you link the main checkout's, never commit it, and remember it is shared: another session can change it under you (a native build broke that way, `docs/CRASH_HUNT.md`).
- **`npx expo lint` caches in `.expo/cache/eslint`**: after a merge it can report parse errors in a file that is fine (plain `npx eslint .` and `tsc` are clean). Delete `.expo/cache/eslint` and lint again.
- **Metro**: release bundles (`NODE_ENV=production`) leave out `src/app/dev`; anything only a dev bench imports must live where only it imports it.
- **Typed routes**: `.expo/types/router.d.ts` is generated by the dev server, not by `tsc`. After adding a route, `tsc` reports `"/new-route" is not assignable…` until `CI=1 npx expo start` has run once (a few seconds) to regenerate it. A fresh worktree has no `.expo/types`: copy it from the main checkout.
- **Expo Go** does not own the `hudhud` scheme, has no push or Universal Links, and signs in with Apple as `host.exp.Exponent`; crash reporting is never loaded there.
- **iOS Simulator**: the share sheet is not opened (share cards, export, class report), push is off.
- Hermes is slower than Node: perf budgets come from the measured factor in `perf-suite.ts`.
- The integration suite's `scene.share()` backdates sharing a week because of the server/phone day boundary; GoTrue, Storage bytes and Edge Functions cannot run locally (`supabase/tests/README.md`).
