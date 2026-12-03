# Metrics

The one definition of every figure a reciter sees: what it counts, where it comes from, and where two
figures that read as the same thing are worked out differently. Owner-approved, 2026-12-02.

**How to read this.** `file:line` references were read on 2026-12-02 before the remediation landed; line
numbers may have shifted, and the function names are the stable reference. Final status of each conflict:
§5; time, days and weeks: §6; the remediation record: `AUDIT.md`. Anything not checked in code is marked
**Unverified**.

**When a figure changes, change this file with it.** A new figure on Today or You also needs its rule in
`lib/shown.ts` (CLAUDE.md, UI invariants).

---

## 1. Sources

| Source | What it holds | Written by |
|---|---|---|
| `ayah_progress` → `Snapshot` (`lib/snapshot.ts`) | per ayah: `state` (NotStarted 0, Memorizing 1, Memorized 2), `strength` (recorded), `reviewedAt`, `memorizedAt`, `heart`, `recall` | recitations (`applyRecitation` → `ayahAfter`, `lib/recitation.ts:76`), edits (`lib/memorized.ts:196-241`), quick marks (`store.tsx` `markRanges`, :935), setup (`lib/parts.ts:88`), teacher checks (`lib/checks.ts`), deletion (`lib/rewind.ts:382`), restore (`importAll`) |
| `review_log` (`LogRow`) | one row per session: `day` (the phone's day key at the time), `kind` (`old`, `recent`, `new`, `relearn`, `rescue`, `read`), `rating` (`solid`/`shaky`/`weak`; `read` for reading), `noor`, `at`, `title`, `seq`, `undo` (JSON: `p` the recitation with `b` priors, `g` ranges, `q` per-range ratings; `k` a reading's from/to) | the store only; deletion removes the row |
| `settings` | `days` (active weekdays, **Sunday = index 0**), `minutes`, `streakGoal`, `goal`, `hifz`, … | the store |
| `agenda` | `walk`, `goals`, `pause` (lighter-day periods), asides, … | the store |
| Freeze state (`lib/freeze.ts`) | `frozen` days a streak freeze covered | `settleFreezes` / `settleRecitation` |
| Store-derived sets (`store.tsx:1080-1088`) | `noor` = sum of every log row's Noor; `days` = set of log days; `pausedDays` = lighter days **with nothing recited**; `frozenDays` = freezes ∪ `pausedDays`; `streak`, `bestStreak` | `useMemo` in the store |

**`memorizedAt` (verified):** set to the recitation time only by `ayahAfter` when an ayah not Memorized
becomes Memorized (`lib/recitation.ts:91`): a first memorization **and a relearning** (Memorizing →
Memorized). It is set to **0** by setup (`lib/parts.ts:88`), quick marks (`store.tsx:946`), and ayahs added
in "What you've memorized" (`lib/memorized.ts:221`); an edit that only changes confidence keeps it
(`:238`); an edit to forgotten or removed sets 0 (`:207`, `:238`). Teacher checks do not touch it. Deletion
restores the prior value. A backup restore carries the stored value as it was. So the task's premise that
edits and imports *set* `memorizedAt` to the edit time is not what the code does; the real ways it diverges
from "memorized by a recitation in this period" are listed in §4.

**Day key and week:** see §6, Time and days.

---

## 2. Today (`src/components/today.tsx`)

### 2.1 Day summary: "N of M done", "X min left", the ring
- **Calculation:** `dayRows` + `daySummary` (`lib/shown.ts` ~566-609), called at `today.tsx:266-267`.
- **Rows:** every task in today's plan (done or pending), each skipped task, and the reading when the khatm
  has a portion today or it is read (`dayRows`). A reading rest day is not a row.
- **Count:** the plan's own tasks only; extras (`extra-N`: Extra practice, a logged session) never change
  "N of M" (they are said as "1 extra to do"/"1 extra done"). On a day with only extras, the extras are the
  day. Skipped tasks are in M and never in N.
- **Minutes left:** pending rows' minutes, at least 1 while anything is pending. **Ring:** done minutes /
  all minutes (by count when no minutes are known); 1 only when `complete`.
- **States:** `ahead`, `begun`, `complete` (everything recited), `settled` (nothing pending, something
  skipped: "1 skipped", never "Plan complete"). Null on a rest or empty day.
- **Planned minutes** (final, owner 2026-12-02; see C9): estimates from the plan, never recorded durations.
  `DaySummary.planned` = **total planned minutes**: the plan's own tasks and the reading portion, done and
  pending, never skipped, never an extra or a logged session (a day of extras only plans 0).
  `DaySummary.hifzPlanned` = the same without the reading. `plannedMinutes(plan, reading)` (`lib/shown`) splits
  them: `memorization` (new and relearning), `review` (old, recent), `rescue`, `reading`, `hifz` (the three hifz
  kinds), `total` (hifz + reading); each task once by id, so a task drawn in two places is never counted twice.
- **Planned workload** ("36 of 45 min"): `plannedMinutes(plan).hifz`, compared with `settings.minutes`
  (the budget never holds reading). On a day with a reading portion the row says "Planned workload, without
  reading".
- **Edge:** long-ayah parts are one task each day. A day before the first session behaves as any day.

### 2.2 Finished card facts: "New ayahs", "Sections reviewed", "+Noor"
- **Calculation:** `dayFacts(done, noorToday)` (`lib/shown.ts` ~627-646), `today.tsx:413`.
- **New ayahs:** ayahs in done `new` tasks' ranges rated Solid or Shaky (Forgot excluded), a long ayah only on
  its last part; for relearning, only the `then` (new lines it went on into). **Relearned ayahs are not
  counted as new.** Counts ranges, not state changes: an ayah already memorized inside a new task's range
  would be counted (not expected from the engine; **Unverified** for logged sessions).
- **Sections reviewed:** distinct passages touched by done review tasks (old, recent, rescue) and relearning
  minus its `then`.
- **Noor today:** sum of today's log rows' Noor, reading included (`today.tsx:201`).

### 2.3 "This week" glance: Days `d/p`, Solid `%`, New ayahs
- **Calculation:** `weekGlance(log, snapshot, today, settings.days, pausedDays, began, freezeDays)`
  (`lib/shown.ts:506-539`), `today.tsx:277`, drawn at `:558-560`. Shown when `showsWeeklyReview`.
- **Days:** distinct log days (any kind, reading included) from the week's Monday to today.
- **Planned:** active weekdays from Monday to today, less lighter days, less frozen days not recited, less
  today until something is recited, less days before `beganOn(log)` not recited. Displayed planned is
  `max(planned, days)` (`:538`).
- **Solid %:** Solid rows / rated rows this week (reading excluded; one per session, not per ayah).
- **New ayahs:** ayahs now `Memorized` whose `memorizedAt` ≥ local midnight of the week's Monday (`:537`).
  Includes relearned ayahs and anything restored from a backup with a time in the week; excludes ayahs marked
  in setup or by hand (memorizedAt 0); an ayah memorized this week and later edited to forgotten or removed
  drops out. See C1.

### 2.4 Streak capsule
- `streak` from the store: `streakFor(days, now, settings.days, frozenDays)` (`lib/game.ts:27-46`,
  `store.tsx:1087`). Counts recited days (any kind, reading included) back from today, or from yesterday when
  today has nothing yet; rest weekdays, freeze days and lighter days with nothing recited are passed over
  without counting. `lit` = recited today.

### 2.5 Other figures on Today
- **Minutes pill:** `minutesPill(status, settings.minutes)`: "Needs N min" from `planStatus().neededMinutes`
  (`minutesNeeded`, the one figure), or "Catching up".
- **Review advice:** "N sections need review" from `status.behind` (`reviewAdvice`, `lib/shown` ~422).
- **Hudhud's line:** "N ayahs left of <surah>" (`companionOfNew`: ayahs of the surah not Memorized, today's
  included); `surahToFinish`, `nearestJuz` (sections left by `juzCounts`).
- **Khatm row:** `khatmPercent(khatm)% read` (`lib/khatm`). See C7.
- **Week ahead:** forecast minutes per day (`forecast`, `ui/week-chart`), reading as the Week screen counts
  it (`readingAhead`). **Unverified** in detail.
- **Freeze notice:** "`freezes` of `maxFreezes` freezes left" (`today.tsx:615`).

---

## 3. Other screens

### 3.1 You (`src/app/(tabs)/you.tsx`)
| Figure | Calculation | Notes |
|---|---|---|
| Level N, "X Noor until Level N+1", bar | `levelFor(noor)` (`lib/game.ts:10`): `floor(noor/500)+1`, `noor % 500` | `noor` = all log rows, reading included (`store.tsx:1080`) |
| Day streak | `streak` (§2.4) | |
| Total Noor | `noor` | |
| Sections kept | `overview(snapshot, now).sections` (`lib/overview.ts:31-54`): passages with every ayah Memorized | by heart counts as kept |
| Khatms (reading-only) | `khatm.completed` | |
| Memorization ring, "N sections memorized" | same `sections` / `TOTAL_PASSAGES` (556) (`you.tsx:150-158`) | labelled "memorized" here, "kept" in the tile (C10) |
| Goal bar | `goal.count.kept / count.total` (`goalCount`) | |
| This week: strip, "N days active this week" | `thisWeek(log, today)` (`lib/shown.ts:52`): Monday-first, recited = any log row | no planned denominator (C2) |
| Khatm banner "N% read · M done" | `khatmPercent(khatm)` (`lib/khatm`) | C7 |
| Best streak | `bestStreak` = `longestStreak(days, settings.days, frozenDays)` (`store.tsx:1088`) | |

### 3.2 Weekly insights (`src/app/review.tsx`, `lib/week-report.ts`, `lib/health.ts`)
Week = `periodOf('week', day)`; rows read with their undo by the store's `weekEntries` (`review.tsx:128`).
- **Days `x of y`** (`consistencyWords`, `week-report.ts` ~280): recited days (any kind) of planned days.
  Planned (`weekReport`, ~133-155): active weekday (by `weekdayOf`), not lighter, up to today, today only
  once recited, not before `began` unless recited; frozen days not recited are excused (~152, as read).
  Headline shows `min(recited, planned)` and "You also recited on N more".
- **Day states:** recited, ahead, today, before, lighter, rest, freeze, missed (in that precedence).
- **Sessions:** log rows in the week, every kind.
- **Noor:** sum of the rows' Noor.
- **Ayahs memorized / relearned** (`newAyahs`, `relearnedAyahs`): from each `new`/`relearn` row's undo,
  replaying `ayahAfter` on its priors: NotStarted → Memorized is "memorized", Memorizing → Memorized is
  "relearned"; each ayah once. **A `new`/`relearn` row without `undo.p` makes both figures `null` ("unknown")**.
  Edits and setup never count (they write no log row).
- **Sections reviewed:** distinct passages of old/recent/rescue rows (from `undo.p.g` ranges, else the rows
  written); any review row without undo → `null`.
- **Page equivalents read:** reading volume, `lib/pages`: each reading row's lines (its record's ranges
  merged, so one session counts a line once; else an older khatm reading's from/to) / 15, sessions added (the
  same pages read twice count twice), to a tenth; missing record → `null`. Said "page equivalents read".
- **Ratings:** Solid/Shaky/Forgot counts, one per rated row.
- **Finished surahs:** surahs with an ayah memorized/relearned this week and all of them Memorized now.
- **Trend** (`weekTrend`, `averageBefore`): the same figures per week; average of up to 4 complete earlier
  weeks, null with fewer than 2 or any unknown.
- **Retention now** (`retentionNow`, `health.ts:59-79`): memorized passages from `passageOutlook` grouped
  Strong (firm/settled or by heart), Developing, Needs attention (repair tier, or late by `isLate`); a surah
  takes its weakest section. Labelled as now, never as the week's.
- **Insight** (`weekInsight`, ~338): one line from the figures above.
- `weekReflection` (`health.ts:95`) reads `WeekGlance`; **no screen calls it** (grep, 2026-12-02).

### 3.3 History (`src/app/history.tsx`)
- Period `periodOf(span, anchor)` (week Monday-first as read, month, all); `rowsIn` (`history.tsx:117`).
- **Days active** = distinct log days in the period (`:124`); **Sessions** = rows (`:267`); **Noor earned** =
  sum (`:125`). Always the whole period, not the filtered list.
- **Calendar states** (`stateOf`, `:179-189`): recited, future, before (before first log day), frozen (not
  lighter), lighter, rest, open (today), missed. Precedence differs from Weekly's (frozen before rest here,
  rest before freeze there; C5).

### 3.4 Streak (`src/app/streak.tsx`)
- Big figure `streak`; **Longest streak** `bestStreak`; **"N days recited in <month>"** = recited days in the
  calendar month (`:124`); **Freezes** "`freezes` of `maxFreezes` held"; **target** "N days to go" =
  `streakGoal − streak`, "kept" `min(streak, goal)`. Week strip and month grid are Sunday-first (C6).
- Share text "N day streak on Hudhud" (`:157`).

### 3.5 Awards and records (`src/app/awards.tsx`, `lib/game.ts`)
- `awardsFor(snapshot, log, now, settings.days, frozenDays)`: streak awards from `longestStreak`; **Perfect
  week** `hasPerfectWeek` (Monday–Sunday as read; frozen days do **not** fill a week); **First recitation**
  `log.length ≥ 1` (reading counts); **First surah / juz / Five juz / Whole Quran** by
  `summarize(range).memorized === total` over the **juz's ayah range** (`game.ts:133-144`); **Solid juz**
  complete and mean `strengthNow` ≥ 0.75; **First rescue** rows of kind `rescue`; **50 solid** rows rated
  Solid.
- `recordsFor`: Longest streak; Most Noor in a day; Busiest day (rows); **Days recited** (distinct log
  days, all time).
- Setup and edits count toward surah/juz awards (they set state); reading counts toward streak awards.

### 3.6 Your plan (`src/app/plan.tsx`)
- "What you've memorized: N sections" = `overview().sections` (`:76,111`). Finish estimate: `PlanPreview`
  (`summarizePlan`/`finishWindow`); attendance line from `attendanceOf(log days, settings.days, now,
  pausedDays)` (`:81`). **Unverified:** `attendanceOf` excludes frozen days.

### 3.7 Goals (`src/app/goals.tsx`, `lib/goals.ts`, `lib/goal-words.ts`)
- "N of M sections" and bars: `goalCount` (`goals.ts:229-245`): juz goals by `juzCounts` passages (each
  section in the juz it begins in); surah/range goals by passages beginning inside; amount goals by units
  gained since `base`. Capped at `total − 1` until `goalMet` (every ayah of the range memorized).
- Status, landing, days left: `planStatus().goals` only.

### 3.8 Khatm (`src/app/khatm.tsx`, `lib/khatm.ts`)
- A khatm is what has been read of it, in any order (`read`, owner 2026-12-02; `readOf`: a khatm saved before is
  everything before `position`). `position` ("Next to read") is the first ayah not yet read.
- "N% complete" `khatmPercent(khatm)`; share = `khatmShareOf(k)` = lines read / all lines, at full precision (the bar
  and `khatmOutlook().share` read the same figure).
- "N of 604 pages" = `khatmPagesRead(readOf(k))` (`lib/pages`): printed pages of `THE_PRINT` every ayah of which is
  read. A page half read is not counted. 604 = `PRINT_PAGES`.
- **Juz' read** = juz every ayah of which is read; **Days active** = distinct days of `read` rows since `k.started`;
  **Days left** = calendar days to the projected finish, which counts unread ayahs only.
- Friends see the khatm's position and count only (`khatmPosition`): reading out of order ahead of it is not
  reflected there.
- "N of 7 days" this week: `thisWeek(read rows)` (`khatm.tsx:50,224`), Monday-first.
- Reading in the mushaf records nothing, so reading outside a khatm never appears in any figure.

### 3.9 Quran tab, juz and surah views
- Juz rows: `juzCounts(snapshot, juz).passages` (`journey.tsx:77`); surah rings: `surahCounts`
  (`journey.tsx:54`); juz screen "N of M sections kept" (`juz/[juz].tsx:476`). The 30 juz add up to
  `overview().sections` (`outline.ts:101-115`). Juz complete = `juzComplete` (all its counted passages kept,
  `outline.ts:135`).
- Emblems: earned when `summarize(surahRange).memorized === total` (`emblems/tiers.ts:41,56`).

### 3.10 Social summary and boards
- Sent (`buildSummary`, `lib/social/summary.ts:164-187`): `juzKept` (= `juzCounts` passages kept per juz),
  passage map, `streak`, `bestStreak` (max with streak), `noor`, today's status and minutes (`todayOf`,
  `:148-162`), khatm position/count, last active day.
- Daily activity (`buildActivity`, `:271-287`): Noor (reading included), **sectionsNew** =
  `newSectionsByDay` (`lib/new-sections.ts`): each section counted once, on the one day it was first wholly
  memorized by new-lines sessions (relearning, edits, imports, restores and retries never count; C11); `readLines` recovered from reading Noor.
- A day's figures (2026-12-02, `20261202100000_activity_devices.sql`): each phone keeps its own row per day
  with a revision; the day friends see is the phone whose data for it changed most recently (never arrival
  order). A deletion or correction lowers it, up to 45 days back; it rises only on the last two or three days
  (`social_day_ok`). Replays and stale revisions are refused. The phone sends every day of the last 35 that
  differs from what the server acknowledged (`lib/social/ledger.ts`). Older apps: a legacy row per day that
  never beats a current phone.
- Boards: **this week** is Monday to Sunday and **this month** the calendar month, each the one holding the
  viewer's local today (the phone passes it to `friends_view_on` / `group_view_on`; the server believes it within
  a day of its own date, else uses its own). Every participant's figures are their own local day keys counted
  over those dates: a friend ahead of the viewer's zone counts later days of the same period, never the next
  period's. Streak is unchanged. Teachers' `days_7` / `days_30` / `minutes_7` and the class week stay rolling
  windows (`lib/social/report.ts`).

### 3.11 Share cards
- Streak card: `streak` (`streak.tsx:157`). **Unverified:** the other share cards' figures
  (`ui/share-card.tsx` shows the thing shared and the wordmark only, per CLAUDE.md).

---

## 4. `memorizedAt` read as "memorized in a period"

| Place | Window | Effect of what sets `memorizedAt` |
|---|---|---|
| (was) `weekGlance` (Today's New ayahs) | now from the week's session records (`lib/week-report`) | none now; see C1 |
| friends' "Sections this month" (`lib/new-sections.ts`) | reads session records, not `memorizedAt` | none; see C11 |
| `lib/plan.ts:1745`, `:2238` (recent / floor) | `RECENT_DAYS`, `FLOOR_RECENT_DAYS` | engine, not a displayed count; relearning makes material recent again (by design) |
| `lib/order.ts:213` | last time a surah was worked on | engine |
| `lib/log-session.ts:103` | recent check for a logged session | engine |
| `lib/heart.ts:224,287` | `=== 0` (known before the app) / Fatiha settled | rule, not a count |
| `lib/snapshot.ts:101` `summarize().newest` | none (no screen reads `.newest`, grep) | none |

---

## 5. Conflicts: final status

Status words as in `AUDIT.md`: **Verified** (implemented, tests named), **Device** (awaiting a device),
**Owner** (an owner decision), **Defect** (unresolved).

| # | Conflict | Status | Final definition | Tests |
|---|---|---|---|---|
| C1 | Today's "New ayahs" vs Weekly's "Ayahs memorized" | Verified | Both from the week's session records (`lib/week-report`): ayahs first memorized by new-lines sessions; relearned said apart; edits, setup and restores never new. | `week-report.test.ts` |
| C2 | Weekly day counts: three denominators | Verified | A planned day is an active day of the schedule in force that day, not lighter, not frozen-unrecited. Today shows recited of planned, never above it; Weekly adds "N more" for unplanned recited days. | `week-report.test.ts`, `shown.test.ts` |
| C3 | Week boundaries | Verified | Monday to Sunday everywhere, `lib/calendar` (§6). | `calendar.test.ts`, `temporal-calendar.test.ts` |
| C4 | Frozen and lighter days vs Perfect week | Verified | `hasPerfectWeek`: Monday to Sunday; frozen, lighter, rest and travel-skipped days excused; every eligible day recited, at least one; decided only once the week has ended (2026-12-02); computed, never stored, so never granted twice. | `game.test.ts` |
| C5 | Day-state precedence | Verified | One schedule (`DaysSet`) and one week; recited, frozen, lighter, rest, missed and "Not tracked" drawn apart. | `history.test.ts`, `week-report.test.ts` |
| C6 | History's week grid after the Monday change | Verified | Grids built by `lib/calendar`. | `calendar.test.ts`, `history.test.ts` |
| C7 | Khatm percentage rounding | Verified | `khatmPercent` (`lib/khatm`): `khatmShareOf` at full precision, `sharePercent` rounds down, never 100 unless complete. Today, You, Khatm, the Quran tab. | `khatm.test.ts` |
| C8 | Juz complete: two rules | Verified, Owner | Awards and the Quran tab: `juzMemorized` (`lib/game`) = `juzComplete` (sections beginning in the juz, kept in full). Goals' juz: every ayah of the juz range (a goal names ayahs; owner). | `game.test.ts`, `goals.test.ts` |
| C9 | Planned minutes; friends' "Done today" | Verified | `plannedMinutes` (`lib/shown`): memorization, review, rescue, reading, hifz, total. `DaySummary.planned` is the total with reading; `hifzPlanned` and Planned workload exclude it and say "without reading" beside a reading portion. Extras and logged sessions are never planned. Social `todayOf` derives from `dayRows` / `daySummary`: skipped work is never done. | `shown.test.ts`, `summary.test.ts` |
| C10 | "Pages" | Verified | `lib/pages`: page equivalents (lines / 15, a repeat counted again; volume, Weekly says "page equivalents"); pages touched and completed of `THE_PRINT` (coverage); `khatmPagesRead` ("N of 604 pages" = pages completed). `overview().pages` goes through it. "Sections kept" vs "sections memorized" wording: per the glossary. | `pages.test.ts` |
| C11 | Friends' "Sections this month" | Verified | `lib/new-sections`: a section counts once, the day it was first wholly memorized by new-lines sessions. Server (2026-12-02): the day's figures are the most recently changed phone's (`20261202100000_activity_devices.sql`), so deletions and corrections reach friends and stale uploads are refused; the board sums the viewer's calendar month (§3.10). | `new-sections.test.ts`, `summary.test.ts`, `activity_devices_test.sql`, integration |
| C12 | Noor and reading | Verified (no conflict) | Every Noor and day count includes reading, except Khatm's own (reading only). | none needed |
| C13 | Rows without undo | Owner (by design) | Weekly's figures for a week holding such a row are "unknown", never zero. Readings keep `ReadRecord` `r` from now on. | `week-report.test.ts` |

---

## 6. Time and days

- **Day key.** Every period figure uses `dayKey` of the phone's local calendar. Log rows keep the day key they
  were written with; a change of time zone never moves them. A recitation's day is its start, read in the
  zone at the moment it is saved. Pinned by `src/state/temporal.test.tsx`.
- **Week.** Monday to Sunday, by calendar keys (`lib/calendar.ts`), through DST, month and year ends.
  `settings.days` stays Sunday-indexed (index 0 = Sunday): index it by `weekdayOf(day)`, never by column.
- **Schedule history** (`lib/schedule.ts`, `schedule_history` setting, in the backup). Each change of set days
  takes effect tomorrow; today and the past keep theirs. `daysOn(history, day)` is the days in force that day;
  `DaysSet` (an array or a function of the day) is what streak, freezes, awards, records, Perfect week, away,
  attendance and motives take; `daysAsSet` builds it; `restOn` asks it. The store exposes
  `daysSet`. Days before the first recorded schedule: the earliest known schedule for streak and freezes,
  "Not tracked" (never planned, never missed) in Weekly and History.
- **Today reads the current days** (regression audit, 2026-12-02). A change made today is in the history from
  tomorrow, but today's plan and rest card follow `settings.days` at once; so every figure about today (Today's
  This week, History's calendar, Weekly insights, Streak's strip and grid, the social `todayOf`) reads
  `settings.days` for today and ahead, and the history for past days only (`daysShown`). Streaks and freezes
  judge past days alone, so they are unaffected.
- **Planned day.** Active in the schedule in force that day, not lighter, not frozen-unrecited.
- **DST.** A DST day is planned once. Reminders keep their old instants until rescheduled (launch,
  foreground, midnight); 02:30 on a spring-forward day fires at 03:30.
- **Travel (owner, 2026-12-02).** A date skipped by travel east (`lib/travel.ts`: the UTC offset moved east by
  3 hours or more between two looks at the clock, the date never seen by the app and not lived whole in either zone (still that date in the
  old zone at the new look, already begun in the new zone at the earlier look), nothing recited, one per 24 hours of shift, at most 2 in 30 days) is excused: not missed, not recited, not an
  ordinary rest day, no freeze spent; Weekly and History mark it "Time zone change". Crossing westward repeats a
  date: one plan, one row a day, nothing credited twice; the streak shows lower until the day comes again. The
  clock set forward in the same zone excuses nothing; set back (the instant behind the latest one seen by more
  than an hour, under a week), a recitation is credited no earlier than the day the phone had reached.
- **Goal estimate.** The store's cached status reads `startOfDay(now)`, so a relaunch gives the same estimate.
- **Server windows.** Boards use the viewer's calendar week and month (§3.10); only teachers' figures and the
  class week are rolling.
