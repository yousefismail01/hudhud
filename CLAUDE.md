# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

Hudhud (formerly "Hifz"; the folder, slug and URL scheme keep the old name; bundle ids are `com.hudhudapp.*`) is an Expo / React Native app that plans and tracks Quran memorization. `AGENTS.md` holds the Expo-specific rules (verify APIs against the versioned docs, never hand-edit `ios/`/`android/`, dev builds for native modules) — read it too.

## Commands

```bash
npx expo install <pkg>   # ALWAYS instead of npm/yarn add — resolves SDK-compatible versions
npx expo start           # dev server (npm run ios / android / web for a target)
npx expo lint            # lint
npm run typecheck        # tsc --noEmit
npm test                 # Jest (jest-expo), pinned to TZ=America/New_York so date tests are deterministic
npx expo-doctor          # diagnose dependency/config issues
npx eas-cli@latest build --profile development|preview|production
```

Run lint, typecheck and tests before declaring a task done. Tests cover the pure logic in `src/lib/` and live beside it as `*.test.ts` (never under `src/app/`, which is routes only); `src/lib/testing.ts` builds fixture snapshots. There are no component or screen tests.

## Core data model

Everything hangs off one idea: **every ayah has a global id from 1 to 6236**, and surahs, pages and juz are all *contiguous ranges* of those ids (`src/data/quran.ts`, backed by `quran-meta.json`: 114 surah starts, 604 page starts, 30 juz starts). So every lookup is a binary search or a range check, and work is passed around as `AyahRange[]` (`{ start, end }`, inclusive).

Progress lives in two parallel forms:

- **SQLite** (`src/lib/db.ts`) is the durable store — `ayah_progress`, `review_log`, `daily_plan`, `settings`. Schema changes go through `migrate()` using `PRAGMA user_version`: append a new `if (version < N)` block, never edit an existing one.
- **`Snapshot`** (`src/lib/snapshot.ts`) is the in-memory read model: four typed arrays indexed by ayah id (`state`, `strength`, `reviewedAt`, `memorizedAt`), index 0 unused. It is immutable — `withRows()` copies and applies `ProgressRow[]`. Plan building and every progress view scan these arrays, so keep them cheap.

`src/lib/strength.ts` defines the memory model: `strength` (0–1) is what was recorded at the last review; what the UI shows is `effectiveStrength()`, which decays exponentially with a half-life of 20 + 80·s days up to s = 0.9 (92 days), then rising steeply to 240 days at 1.0 so settled material holds through its long interval. `strengthAfter(previous, rating, gapDays)` decides how a recitation moves it: solid climbs to 0.9 and no higher when reviews are close together; above that it must be *earned by spacing* — a solid recitation at least `FIRM_GAP_DAYS` (5) calendar days after the last review lifts a page held at 0.9 to `FIRM_STRENGTH` (0.95), and one at least `SETTLED_GAP_DAYS` (14) after the last, on a firm page, lifts it to 1. A solid review never lowers what was earned; shaky or forgotten resets it. So the daily recent block cannot make a page firm, and a page leaves it as standard. Never compare raw `strength` — always decay it against `now`.

## The store is the only writer

`src/state/store.tsx` (`StoreProvider` / `useStore`) owns all mutation. Screens never touch `db.ts` directly. A mutation always: writes rows to SQLite → rebuilds the snapshot via `withRows` → updates the `latest` ref (so back-to-back actions see fresh data before React re-renders) → reconciles emblem holds → rebuilds and re-saves today's plan.

Completing a recitation is the strict form of this, in three stages: **compute** (`applyRecitation` in `src/lib/recitation.ts`, pure), **commit** (`saveRecitation` in `db.ts`: progress, log, plan and settings in one transaction), then **publish** to refs and React state. If the commit fails, nothing in memory has changed. Inside any `withExclusiveTransactionAsync` callback use only the `txn` handle: it is a separate connection, and a write on `db` there fails with "database is locked". Actions read `latest*` refs, not React state, so back-to-back calls never see stale data.

`now` is stored in the store rather than read at render time, so decay is stable within a render pass; it refreshes on mutations and when the app returns to the foreground.

## The plan engine

`src/lib/plan.ts` is the heart of the app and the file most likely to need care. It costs everything in **minutes** against the reciter's daily budget:

1. `survey()` walks all 604 pages once, producing per-page strength, share memorized, and the lines still to learn or relearn.
2. `allocate()` pays review first — the recent block (last 14 days) every day, plus a slice of older material sized so everything comes round at its own interval — then gives what's left to new memorization. New work halves or pauses when too much of the existing material needs repair.
   - **Tiers.** The base is a 7–30 day `cycle`; each older page's interval is the cycle × `TIER_FACTOR`: *repair* (effective strength < 0.65) 0.5, *standard* 1, *firm* (recorded strength ≥ 0.93: held solid after 5+ days away) 2, *settled* (recorded ≥ 0.99: and again after 14+ days) 4, capped at 60 days (40 for firm, so it is still solid when it comes due). Each page's interval is then nudged by a fixed ±15% from its page number (`pageInterval`), so pages reviewed together do not all come due on one day, and rounded to whole days. Repair goes by decayed strength; firm/settled by the raw recorded strength. A page contributes `minutes × cycle / interval` to the cycle's load, so settled material frees minutes for new work. Firm and settled pages *rest* — old review never takes them before they are due; repair and standard pages may come early to spread the load.
   - **Due is a calendar day.** A page reviewed on day D with interval n is due from the first minute of `shiftDay(D, n)` (`dueDayOf` / `isDueOn`); never add days in milliseconds. Old review is ordered by calendar days since review over interval.
   - **Old review flexes.** When pages already due add up to more than the day's usual old-review share, old review may take more, up to the review cap (`REVIEW_SHARE` of the day while learning, all of it otherwise). New work gets what review actually left today (`newMinutesAfter`, still halved or paused on weak share), so a day with nothing old due gives its time to new work.
   - `scheduleOf()` is the one place tiers, intervals and due times are worked out; `compose()` and the exported `pageOutlook()` both use it, so what the UI says comes back on a date is what the plan does. Keep it that way.
3. `buildPlan()` emits up to four `Task`s with ids `old`, `recent`, `new`, `rescue`. Task ids are stable per day and are what `/recite?task=<id>` resolves against.
4. `projectFinish()` / `summarizePlan()` / `projectCurve()` simulate the plan forward a week at a time for the onboarding summary and finish-date estimate. They are deliberately conservative: weak pages are assumed repaired by their review, but nothing is assumed to become firm or settled — only material already firm or settled today is costed lighter. A test checks the projection is never more than a week earlier than a real day-by-day run.
5. `src/lib/forecast.ts` is the read-only look ahead for `/week`: `forecast()` returns today's plan as given, then each later day as `buildPlan` at local noon (stepped with `shiftDay`) after assuming every pending task of the day before was recited one step better than its material holds now — forgotten to shaky, shaky to solid, solid stays solid (`expectedRating`, then `applyRecitation`, so the strength and spacing rules are not duplicated). `weakSpots()` and `restingWell()` group weak and firm/settled material into page runs within a surah. It costs one survey per day, so screens memoise it rather than run it per render.

Today's plan is **persisted** in `daily_plan` keyed by local day (`dayKey()`), so completion state survives restarts. `ensurePlan(..., rebuild = true)` forces a fresh build after progress or settings change; settings changes only replan today if nothing has been recited yet.

A completed task is a **frozen record** of what was recited. When progress is edited mid-day, the store rebuilds through `rebuildPlan()`, which keeps completed tasks exactly as they were, never builds a second task of a completed kind, and leaves pages already recited today out of the pending tasks. Never copy `done` onto a freshly built task by id: ids are just the four kinds, and a rebuild puts different pages under the same id.

The speed constants (page/line minutes) are documented starting assumptions, self-tuned per reciter via `settings.speed` from how long recitations actually take. Treat the thresholds as domain decisions, not arbitrary numbers — the comments explain the intent.

## Rewards layer

- **Noor and level** (`src/lib/game.ts`): noor is the sum of `review_log.noor`; level is noor / 500. Rating a recitation `solid`/`shaky`/`weak` scales the task's base noor.
- **Streak**: consecutive active days with a recitation; rest days (weekdays switched off in `settings.days`) skip rather than break it, and today counts as not-yet-lost. Always compute it through `streakFor` / `longestStreak` / `awardsFor` / `recordsFor` in `game.ts`, passing the store's `frozenDays`, or use the store's `streak` / `bestStreak`.
- **Streak freezes** (`src/lib/freeze.ts`): one is earned each time the streak of *recited* days reaches a multiple of 7 (`FREEZE_EVERY`), at most 2 held (`MAX_FREEZES`; a multiple reached at the cap is not banked). Spending is automatic: a missed active day, while a streak is going and a freeze is held, is frozen — the streak passes over it like a rest day but it never counts (not toward the streak, the next freeze, days recited or History). Missed days are covered oldest first, but a freeze is only used up if the streak survives the gap: when the streak ends on an uncovered missed day, the freezes on the covered days just before it (rest days aside) are given back (never above the cap) and those days stop being frozen; nothing is spent after a break. `settleFreezes()` settles day by day from the saved `through` cursor; each day depends only on what came before, so it is idempotent and settling nightly equals one catch-up pass (property-tested). Today is settled only once recited. A recitation counts for the day it began only if that is today or yesterday (`resolveRecitationDay`); one credited to an already-settled yesterday goes through `settleRecitation()`, which replays from the saved `base` checkpoint (the state two days back) so the result equals reciting on time (property-tested). The store settles at launch, on return to the foreground and at midnight through one queue (start over joins it, so nothing from before a wipe writes after it), and a recitation settles inside the same `saveRecitation` transaction (`freezes` field). State lives in the `freezes` setting (JSON, unreadable → no freezes), the last spent day shown to the reciter in `freeze_seen`. The first settlement starts from today: no freeze is granted or spent for history from before freezes existed.
- **Emblems** (`src/emblems/`): one medallion per surah, earned by memorizing it fully. Tier is *time held solid* (Seed → Bronze 7d → Silver 30d → Gold 90d → Radiant 365d), tracked in the `holds` setting by `reconcileHolds()`. `glyphs.tsx` holds the hand-drawn SVG symbols (48-unit box, centred on origin, tinted through the `Ink` tokens so any symbol can be struck in any metal); 58 of 114 are drawn — `design/emblem-brief.md` is the designer brief and lists what is outstanding. **No depiction of people, Prophets or angels** in any symbol.

## Screens and routing

Expo Router with typed routes; routes are `src/app/` only — everything else stays outside it. `app/_layout.tsx` wires `SQLiteProvider` → `StoreProvider` → a `Gate` that renders `<Onboarding />` until the reciter has been set up, otherwise the `Stack`. The structure follows the Brilliant reference (`docs/REFERENCE_BRILLIANT.md`, which also has the route map): three tabs in a floating pill with labels — `(tabs)/index` (**Today**: today's tasks as a swipeable carousel, one page per task, with a next-item card and a coloured Start), `journey` (**Quran**: the 30 juz in sections of six, catalogue style), `you` (**You**: level, noor, streak and rows to History, Weekly review, The week ahead, Streak, Milestones, Collection, Friends, Settings). `history`, `friends` and `awards` are stack routes reached from You. `juz/[juz]` is the path: surah banners, one platform node per page (`PathNode`, state from `src/ui/nodes.ts`), Hudhud on the current node, a bottom card for the selected page.

Reciting is the reference's lesson flow in `recite`: a lesson bar (this recitation's track plus a dot per other task today), the passage step (hero art, title, passages as key-cap chips, similar verses, Lock in), then "How did it go?" with the three ratings as tiles and a pale-until-chosen Check, a result sheet rising tinted by the rating, the completion screen (podium), the streak moment, the freeze-earned moment, and the streak-goal question. Today's Start goes to `field` when a task has several pieces, else straight to `recite`; the grid button beside Start opens `begin`. `focus` (Lock in) is the dark variant.

`src/components/onboarding.tsx` is a single long step machine (`Step` union) that collects goal, what is already known, schedule and target, previews the projected plan, then calls `finishOnboarding()`.

## Visual conventions

The app is **light only** — `Appearance.setColorScheme('light')` at startup, `userInterfaceStyle: light`, and `Colors.light`/`Colors.dark` in `src/constants/theme.ts` are the same light palette. Lock in (`focus.tsx`) is the one dark screen: the same components on `color.night`, with their `night` props. Tokens are in `src/ui/tokens.ts`; one typeface, Hanken Grotesk (`face` in `src/ui/type.tsx`), bold for headings. Build with `src/ui/*`, not raw RN and not the retired `components/ui.tsx`: `Txt`, `Button` (primary near-black / go in the task's colour / outline / text), `Lipped` (the chunky press: a face on a darker lip that presses down), `Tile` (option tile with a gradient when chosen), `Card`, `PressCard`, `KeyChip`, `NavBar`, `IconButton`, `Wash`, `Progress`/`LessonBar`, `StreakPill`, `PagerDots`, `Sheet`/`Choice`. Colour carries meaning and is tuned to the owner's art: emerald/teal = solid and progress, gold = new and reward, blue = old review, coral = slipping or forgot, sand = shaky; each hue has `base` (fills), `solid` + `ink` (button face and label), `deep` (lip), `wash` and `text` (readable on white). Icons are SF Symbols via `expo-symbols`.

Artwork is the owner's and sits behind named components so supplied files replace drawings in one place: `Art`/`KindArt`/`StreakMark`/`FinishArt` (`src/ui/art.tsx`, `assets/art/`), `PathNode` (`src/ui/path-node.tsx`, `assets/path/`), and Hudhud (`src/ui/hudhud.tsx`, `assets/mascot/`). Hudhud appears **once per screen at most**: wrap each screen in `BirdStage` and place him with `Bird` (`src/ui/bird.tsx`); a sheet takes him from the page with a higher `priority`. Keep him large where he appears and never over what the reciter reads to recite. No people, Prophets or angels in any artwork, and no Quranic text as decoration around the bird. Respect Reduce Motion (`useReducedMotion` in `components/motion.tsx`).

`src/garden/` is parked — a former Garden tab kept out of `src/app/` so it is not a route. Don't wire it up unless asked.
