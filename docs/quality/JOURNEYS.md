# Hudhud critical journeys

The journeys every audit walks. Steps name real routes and components (see `docs/quality/APP_MAP.md` for every entry point). "Covered by" lists automated tests found by grep; there are no screen tests by design, so a covered journey is covered in its logic, never in its screens. Device verification is for the audit to record.

Personas:
- **New hafiz-to-be (N)**: first install, knows Juz 'Amma partly, 20-30 minutes a day.
- **Daily reciter (D)**: months in, several juz memorized, all four task kinds.
- **Returning reciter (R)**: away for days or weeks.
- **Reader (K)**: reading cover to cover beside hifz, or reading only.
- **Traveller (T)**: crosses time zones.
- **Signed-in reciter (S)**: account, backup, friends, groups, maybe a class.
- **Teacher (Te)** and **student (St)**.

---

### J01 First-run setup

- Persona: N.
- Steps: launch → `Onboarding` (`components/onboarding.tsx`, root renders it while not onboarded, `app/_layout.tsx:151`) → front (`ui/intro.tsx`, "Have an account?" `components/backup-sign-in.tsx`) → goal → goalJuz (if certain juz) → memorized (`MemorizedPicker`, `JuzPickGrid`) → strength (`HowWell`) → schedule (days, minutes) → building → summary (`PlanPreview`, optional "A finish date?" sheet `onboarding.tsx:517`) → Today. Reading-only branch: goal → khatmPace (`PacePicker`) → schedule.
- Data changed: `plan_settings`, `ayah_progress` (what is known), `schedule_history`, `khatm` (if a pace), `onboarded`, first `daily_plan`; `autoHeart` may mark Al-Fatihah and short surahs by heart at the first plan.
- Must be true: nothing asks for an account, reminders, reading (in the hifz flow) or by heart; a failed save saves nothing and can be retried; a restart shows the same plan; known short surahs leave daily review; Today shows a plan or an explained empty day (`nothingToday`).
- Covered by: `state/store.test.tsx` "setup and the first plan" (4 tests, incl. "setup with a khatm saves it in the same transaction", "a setup that cannot be saved saves nothing"); "by heart by itself: the short surahs known at setup leave daily review"; `lib/memorized.test.ts` ("the picker"); `lib/shown.test.ts` ("what a new reciter is shown", "You on the first day"); `lib/attendance.test.ts`. No test of the onboarding step flow itself.

### J02 Daily recitation: each task kind with each rating

- Persona: D.
- Steps: Today (`components/today.tsx`) → featured card Start (`startWord`, `today.tsx:1131`) or Up next row → task sheet → Start → `/recite?task=old|recent|new|rescue` → passage (`MushafPages`, player) → Begin (timer) or Done already → "How was your recitation?" (`RatingChoices`: Solid, Shaky, Forgot) → Continue (optionally "I stopped early." → stop point) → result sheet → moments (goal, level, streak, freeze) → at most 2 asks → back to Today, next task featured.
- Data changed: `ayah_progress` (strength, reviewedAt, memorizedAt; new lines only if not Forgot), `review_log` row with `undo`, `daily_plan` (task done, frozen), `agenda.walk` (old review resume), `pace` (timed only), freezes settlement, goals (`settleGoals`), by heart ended on Shaky/Forgot.
- Must be true: compute → commit → publish (a failed commit changes nothing); new lines rated Forgot stay not memorized and return tomorrow as a retry, never relearning; Shaky on firm material gives 0.89 (softened); Forgot sends to repair/relearn; Noor, streak and the summary ring move; extras never change "N of M done"; a recitation begun before midnight is credited to its day; edge swipe asks while the timer runs (`useTimerGuard`).
- Covered by: `state/store.test.tsx` "a recitation" (5 tests), "actions back to back", "rating parts of a recitation", "stopped early" (6), "begun before midnight and finished after"; `lib/recitation.test.ts`, `strength.test.ts`, `review-rules.test.ts`, `tiers.test.ts`, `rate-parts.test.ts`, `stopped.test.ts`, `walk.test.ts`, `rebuild.test.ts`, `plan.test.ts`, `moments.test.ts`, `asks.test.ts`, `pace.test.ts`. Rescue and relearn kinds are in `plan.test.ts`/`scheduling-audit.test.ts`; no single matrix test of kind × rating through the store.

### J03 Skip and undo

- Persona: D.
- Steps: Today featured ⋯ → "Skip for today" (`today.tsx:1124`) or task sheet → (last task of the day: "Skip everything?" sheet → Skip anyway / Keep it) → Today strip "<Kind> skipped · Undo" (`today.tsx:462`) or "Bring back" (`:1252`, `:1551`). Also from `/recite` ⋯ (`recite.tsx:363`, sheet `:641`). An extra's ⋯ says "Remove this extra".
- Data changed: agenda `skips` (today only), `daily_plan`.
- Must be true: skipped work stays in the count and is never done; a day whose last task was skipped is `settled` ("1 skipped"), never the finished card; undo restores the same task; a skip is forgotten the next day and the skipped work is first in line; a skipped kind is not rebuilt today; skipping an extra records no skip.
- Covered by: `state/store.test.tsx` "skip, \"Today only\" and frozen tasks" (7 tests incl. "skip, what it means for the day, undo, and a restart in between", "a skipped task is first in line the next day"), "skip then undo in one go", "skipping a pending extra removes it"; `lib/agenda.test.ts`; `lib/shown.test.ts` (daySummary).

### J04 Log a session

- Persona: D.
- Steps: Today "Log a session" (`today.tsx:1413`) or featured ⋯ "Mark as memorized/reviewed" (`/log-session?task=`), History +, Quran ⋯, Khatm "Log reading" (`?kind=read`), ayah sheet "Log a review" (`?start&end`) → `components/log-session.tsx` (kind, `RangePicker`, `RatingTiles`, optional minutes) → Log it → "Logged" sheet → back. Juz ⋯ "Reviewed today" / "Memorized today" is a separate sheet (`juz/[juz].tsx:662`).
- Data changed: `review_log` row (an `extra-N` logged task, or today's own task when it is exactly that), `ayah_progress`, khatm (reading), streak.
- Must be true: a logged day is a recited day (streak, History); a stretch with nothing of that kind is refused and nothing written; exactly today's task becomes that task done, not a copy; logged sessions never count as planned minutes; no pace sample.
- Covered by: `state/store.test.tsx` "\"Log a session\"" (5 tests); `lib/log-session.test.ts`; store "quick entry: recite now, read a stretch".

### J05 Recite now / Memorize now / Do more

- Persona: D.
- Steps: (a) Today "Memorize now" → sheet (today's new lines or the next lines) → `/recite`. (b) after the day is done: DoMore "Extra practice" (or "Start a session" on a rest/empty day) → choose → `/recite?task=extra-N`; also on the recite completion screen (`recite.tsx:347`). (c) Juz node "Recite now" (`juz/[juz].tsx:657`).
- Data changed: `daily_plan` (extra added), then as J02.
- Must be true: Do more is not offered while anything is pending; at most `MAX_EXTRAS`; an extra on a rest day counts for the streak; extras never change "N of M done" nor un-complete a finished plan ("Plan complete, 1 extra to do"); Recite now over today's new lines moves today's new task past it; a stretch with nothing of that kind is refused.
- Covered by: `state/store.test.tsx` "\"Do more\"" (5 tests), "quick entry: recite now, read a stretch" (3), "Recite now over the start of today's new lines"; `lib/extra.test.ts` (19).

### J06 Edit what is memorized after reciting

- Persona: D.
- Steps: (a) Your plan → What you've memorized (or Quran ⋯, You "Sections kept", juz button, Up next "Already know it") → `/memorized` → change juz/sections/how well → Apply → summary confirm (`applyAsk`) → saved; leaving with changes asks "Discard changes?" (`useUnsavedGuard`). (b) Quick fix in a juz: node → Solid/Shaky/Forgot/Not memorized → Undo line. (c) Mushaf ayah sheet "Mark as memorized" → "Marked memorized" alert with Undo.
- Data changed: `ayah_progress` rows only for ayahs a change names, `progress_edits` (undo), today's plan rebuilt with done tasks frozen, goals (`settleGoals`), by heart ended for edited ayahs.
- Must be true: a recitation done today stays done after the edit; lines logged then unmarked are never offered again today as new lines; a review recited today then unmarked is not relearned today; one transaction (failure changes nothing); quick-fix undo restores rows exactly.
- Covered by: `state/store.test.tsx` "editMemorized" (8 tests), "recite then edit progress in one go", "a quick fix and its undo: the rows exactly as they were"; `lib/memorized.test.ts`.

### J07 Delete a history entry

- Persona: D.
- Steps: You This week strip (or Weekly, Streak, task sheet "See in History") → `/history` → session row → session sheet → "Delete session" (`history.tsx:508`) → alert with `DELETION_WORDS[case]` → Delete (or "Not deleted" on failure).
- Data changed: replay of every later entry through `ayahAfter`; `review_log` row removed; walk, long ayah, goals, by heart, khatm, freezes, streak restored as `lib/rewind.ts` says; social day figures lowered on the next upload.
- Must be true: the result equals the history without the entry (progress, walk, plan); today's recitation deleted makes the task pending again; a freeze earned only through the deleted day is taken back; a goal met by it reopens; by heart ended by it returns; edits since are kept; older entries without undo stay in progress and the words say so; deleting restores through backup identically.
- Covered by: `state/store.test.tsx` "deleting an entry" (13 tests), "deleting an entry beside checks, parts and evidence" (3), "deleting a partial recitation…", "at every stop point and rating, recite then delete is never having recited"; `lib/rewind.test.ts` (property-tested); `lib/history.test.ts`; `state/signed-in.test.tsx` "a day goes up … again lower when its entry is deleted".

### J08 A missed day and a freeze

- Persona: R (one or two days).
- Steps: miss a set day → next launch/foreground → freezes settled (`settleFreezes`) → Today freeze notice sheet "Covered …" / "Your streak is safe." / "N of M freezes left" (`today.tsx:630`) → Streak screen shows "N of M freezes held" and the covered day.
- Data changed: `freezes`, `freeze_seen`.
- Must be true: a freeze covers the first missed day, the streak ends on the second without one; rest, lighter and travel-skipped days spend nothing; settlement is idempotent and the same nightly or in one go; a change of set days never rewrites a past miss; a freeze spent stays spent if the weekday later becomes a rest day.
- Covered by: `lib/freeze.test.ts` (43, property-tested); `state/store.test.tsx` "the same gap without a pause: a freeze covers the first missed day", "away in the background for days", "closed for days", "settling nightly and settling in one go", "a freeze spent on a day stays spent when that weekday becomes a rest day"; `lib/game.test.ts`.

### J09 Travel and time zones

- Persona: T.
- Steps: recite in one zone → fly east across a date (or west) → foreground (`useCameBack`, `resetDayCache`) → Today rebuilt for the new local day → Weekly and History mark a skipped date "Time zone change".
- Data changed: `travel_days`, phone-local `hudhud.clock`.
- Must be true: a date skipped by travel east is never missed, never recited, spends no freeze; a clock set back cannot credit a past day; DST days are whole days; a recitation across midnight is credited to the day it began; the date line works both ways.
- Covered by: `state/temporal.test.tsx` (6 describes: zone change, date line, DST, across midnight, clock set by hand); `lib/travel.test.ts` (16); `lib/timezone.test.ts`; `lib/clock.test.ts`; `lib/day-cache.test.ts`; `lib/midnight.test.ts`; `lib/temporal-calendar.test.ts`.

### J10 Lighter days

- Persona: D (ill or travelling).
- Steps: Today "Lighter days?" pill (`today.tsx:398`) or minutes sheet → Lighter days step, or Your plan → Lighter days → `LighterChoices` (length 1-21 days or open-ended) → Today becomes review only at about a third of the minutes; `LighterPill` shows it; end through the same sheet ("End" → `END_PAUSE_ASK`).
- Data changed: `pause`.
- Must be true: only `compose` reads it (no decay or due day frozen); a paused day with nothing recited passes the streak and spends no freeze; a recited paused day is a recited day; Weekly excuses it; start over clears it; "Today only" is taken back first.
- Covered by: `state/store.test.tsx` "lighter days" (5 tests); `lib/pause.test.ts`; `lib/week-report.test.ts`; `lib/game.test.ts` (Perfect week).

### J11 Goals set and met

- Persona: D.
- Steps: Your plan → Add a goal (or Goals, juz ⋯ "Set a goal", You "Set a goal", Today nothing-card) → `/goals` sheet: what → which → by when (live line) → saved → status on Goals, Your plan, You, Today's Goals row, Weekly → fix "Needs N min a day" → adopt minutes (with undo) → recite the material → GoalMoment on the result → "met".
- Data changed: `goals`, maybe `plan_settings.minutes`.
- Must be true: goals never thin review (budget, deadlines, floor unchanged); at most `MAX_GOALS` (10); a goal set after something is recited does not replan today; status is `planStatus().goals` at `startOfDay(now)` (a relaunch moves no estimate); met only by `settleGoals`, once, and stays met; words never say Behind/Late/Overdue.
- Covered by: `state/store.test.tsx` goals tests (4) and "an edit … that completes a goal marks it met", "the entry that met a goal: the goal is open again"; `lib/goals.test.ts`, `goals-plan.test.ts` (day by day), `goal-words.test.ts`, `terms.test.ts`, `device-findings.test.ts`.

### J12 Khatm reading in order and out of order

- Persona: K (beside hifz).
- Steps: Settings → Reading (or You banner, Today "Start a khatm") → `/khatm` → Start a khatm → pace sheet → Today shows reading → "Read today" / "Start reading" → `/read` (where to open, timer, "Open the mushaf") → Done → `StopPicker` "Where did you stop?" → KhatmMoment / moments. Out of order: juz ⋯ "Read today" (`juz/[juz].tsx:352`), ayah sheet "Read to here", `/log-session?kind=read` → the khatm fills that part. `/read?more=1` reads past today's portion. Discarding asks "Discard this reading?".
- Data changed: `khatm` (`read` ranges, position), `review_log` reading row with `ReadRecord` `r`; never `ayah_progress`.
- Must be true: reading never touches strength, walk, agenda or budget; the day counts for the streak; khatm % rounds down and is never 100 unless complete; a surah or juz read anywhere fills in that part; the session finalizes exactly once; active time counts in the foreground only; a reading that cannot be saved changes nothing; friends see position and count only.
- Covered by: `lib/khatm.test.ts` (42 incl. "reading out of order (owner, 2026-12-02)"); `lib/reading-session.test.ts` (25); `state/store.test.tsx` "reading beside hifz" (4), "read a stretch: into the khatm wherever it is, in any order"; `lib/pages.test.ts`; `integration/khatm.test.ts` (group khatm).

### J13 Mushaf reading and the player

- Persona: any.
- Steps: Quran tab → Continue / surah row / juz (reading-only) → `/mushaf` (swipe pages; tap for controls) → index (`/mushaf-index`) or search (`/mushaf-search`) → hold an ayah → `AyahSheet` (Play, Repeat, Save, Highlight, Translation/Tafsir → `/tafsir`, Copy, Share, primary hifz action) → player card → reciter (`/reciters`, modal) → speed → leave: `NowReciting` over the tab pill → Stop. Mushaf settings (`/mushaf-settings`): view, script, shading, downloads, clear recitations.
- Data changed: `hudhud.mushaf.page`, `hudhud.mushaf.prefs` (phone only), `mushaf_marks` (backed up), surah audio files. Reading here records nothing.
- Must be true: page numbers are `THE_PRINT`'s everywhere; only one native player is heard; Stop releases both files and a late play is dropped; a file that fails is `failed`; the basmala once per arrival; edge swipe is off (Back in header); interface sounds are silent while a recitation holds the session; marks are kept in the backup and cleared by start over.
- Covered by: `lib/ayah-player.test.ts` (25); `audio-reciters.test.ts`; `reciters.test.ts`; `qcf.test.ts`; `mushaf-hifz.test.ts`; `mushaf-place.test.ts`; `mushaf-search.test.ts`; `mushaf-shade.test.ts`; `marks.test.ts`; `state/store.test.tsx` "mushaf marks"; `lib/tafsir.test.ts`; `translations.test.ts`. Lock-screen controls and audio session need a device.

### J14 Weekly insights and Week ahead

- Persona: D.
- Steps: Today This week card → `/review` (prev/next weeks, consistency, figures, ratings, trend, retention now, goals) → a day → `/history?day=`; a kind → `/history?week&kind`. Today Week ahead → `/week` (bars, per-day lists, notes → `/plan` or `/goals`, a task → `/recite` today or `/juz` later).
- Data changed: none (read only).
- Must be true: every figure is `lib/week-report`'s from undo records, distinct, never sessions; unknown is shown as unknown, never zero; planned days never count today before something is recited; retention and goals only beside the current week, labelled as now; no duration shown; Hudhud's line never says a fall; Week ahead compares minutes without reading.
- Covered by: `lib/week-report.test.ts` (33), `week-words.test.ts`, `health.test.ts`, `forecast.test.ts`, `chart-scale.test.ts`, `state/store.test.tsx` "weekly insights read the log", "the schedule as it was".

### J15 Backup and restore, signed out vs signed in, partial restore

- Persona: S.
- Steps: signed out: nothing uploads; Account → Export (`ExportRow`). Sign in (Account; or "Have an account?" at the front) → backup decision (`decide()`): fresh phone restores by itself; a phone with progress and a different backup → "Which to keep?" sheet (`backup-sheets.tsx:183`); "Restore your progress?" (`:98`); damaged backup → partial sheet (`:156`, `PARTIAL_WORDS`) → restore part only on explicit answer → later "Replace" in Account backup row (`backup-row.tsx:131`). Sign out, another account signs in.
- Data changed: everything through `importAll` (one transaction); localStorage `hudhud.backup`; server backup row.
- Must be true: no merging; a phone never overwrites a backup it has not seen; a newer `v` or unreadable document is refused and nothing local touched; damaged is never taken whole nor restored in part by itself; phone-only keys never leave the phone; round trip identical; an interrupted restore leaves the phone as it was; two phones racing: one wins, the other is told.
- Covered by: `lib/backup.test.ts`, `backup-engine.test.ts`, `export.test.ts`, `state/backup-restore.test.tsx` (6 describes incl. partial and interrupted), `state/store.test.tsx` "export, start over, restore" (5), `integration/backup.test.ts` (first backup, fresh phone, conflict, two phones, sign-out), `supabase/tests/backup_test.sql`.

### J16 Friends and groups sharing

- Persona: S.
- Steps: Community tab (gate: sign in, sharing consent) → Friends: board, requests (Accept), Add (`/friend-add`, handle or code), invite link `/add/CODE` → friend page (`/friend`, ⋯ partner/remove/block/report) → `/friend-juz`; Leaderboard; Activity (reactions); Partner. Groups: New group / join code (`/group-new`), public groups (`/group-find`), `/group` board, shared goal, group khatm, announcements, settings. Sharing (`/sharing`): per audience bits, stop sharing.
- Data changed: server only (`profiles`, friendships, `share_settings`, `summaries`, `daily_activity` per device, groups); phone `hudhud.activity` ledger.
- Must be true: nothing depends on an account; hidden fields are absent, never zero; with every bit off only name, handle, avatar; boards are the viewer's calendar week/month; corrections and deletions lower a friend's day; no chat, no photos; text refused not masked; reactions/cheers from fixed lists; a server without a migration hides the section.
- Covered by: `lib/social/*.test.ts` (activity, community, decode, filter, hub, invite, ledger, partners, report, screens, summary, sync, uploader); `integration/friends.test.ts`, `groups.test.ts`, `sharing.test.ts`, `announcements.test.ts`, `khatm.test.ts`, `reports.test.ts`, `profiles.test.ts`, `contract.test.ts`; SQL `social_test`, `community_test`, `activity_test`, `activity_devices_test`, `partners_test`, `language_filter_test`; `state/signed-in.test.tsx`.

### J17 Classes: teacher assigns and checks, student consents

- Persona: Te and St.
- Steps: Te: Community → Classes → Start a class → `/class` → `/student` → `/assign` or `/check` → `/class-report` (share). St: Join a class (code) → `/class` (open assignments, mark done; checks with notes) → Today shows assigned work; a check card asks consent → applied (or automatically via Your plan switch).
- Data changed: server assignments and checks; phone `assigned` (local), `teacher_checks`, strengths of memorized ayahs.
- Must be true: no assignments ⇒ the plain plan; a check writes no log row, no Noor, no streak; never marks anything memorized; never moves an ayah the student recited on the check's day or later; applied only with consent; `mark_check_applied` sent only after commit; push never carries text, rating or a student's name.
- Covered by: `state/store.test.tsx` "teacher checks" (6); `lib/checks.test.ts`, `assigned.test.ts`, `assigned-plan.test.ts`, `lib/social/assignments.test.ts`, `report.test.ts`; `integration/classes.test.ts`; SQL `class_week_test`, `class_pause_test`, `push_test`; `state/signed-in.test.tsx` "a student with an open assignment and a new check".

### J18 Settings changed mid-day (minutes, days, order)

- Persona: D.
- Steps: Today minutes sheet / Your plan (`PlanPreview` stepper, Days, Order, What you're memorizing, Focus, What matters, Finish date) → back to Today.
- Data changed: `plan_settings`, `schedule_history` (days), `learn_order`.
- Must be true: with nothing recited today, today is replanned; after a recitation, sheets say "Applies from tomorrow." and today is unchanged; a change of days takes effect tomorrow and never alters past streaks; a change of print alone does not rebuild; adopting the needed minutes clears overloaded when nothing is late; a saved 'end' order nobody chose reads as 'juz'.
- Covered by: `state/store.test.tsx` "a settings change with nothing recited replans today; a change of print alone does not", "the schedule as it was" (5), "the order of new lines" (2), "a pending extra … is kept when a setting changes"; `lib/schedule.test.ts`, `order.test.ts`, `focus.test.ts`, `device-findings.test.ts`, `goals-plan.test.ts`.

### J19 Returning after a long absence

- Persona: R (weeks away).
- Steps: open the app (cold launch or foreground through `useCameBack`) → freezes settled before anything is shown → Today: one away line (`awayLine`, `today.tsx:264-266`), the plan with a longer cycle from attendance, possibly "Catching up" pill (`minutesPill`) when a late backlog keeps the plan overloaded → recite.
- Data changed: `freezes`, `daily_plan`; attendance share in memory only.
- Must be true: settling in one go equals settling nightly; missed days lengthen the cycle and never switch on the overloaded rotation; the walk always comes round; nothing scolds; status, needed minutes and projection never read attendance.
- Covered by: `state/store.test.tsx` "midnight and the foreground" (4); `lib/away.test.ts`; `attendance.test.ts`, `attendance-sim.test.ts`; `lib/foreground.test.ts`; `freeze.test.ts`; `scheduling-audit.test.ts`.

### J20 Reading-only reciter

- Persona: K (no hifz).
- Steps: onboarding reading-only flow → Today shows only the reading (reader / reader-start / reader-rest / reader-done states) → `/read` → You shows Khatms tile, no hifz rows; Quran tab juz rows open the mushaf; Settings "Your plan" shows days. Later: Your plan → "Add memorization" → `/memorized`.
- Data changed: `plan_settings.hifz = false`, `khatm`, reading log rows.
- Must be true: no hifz plan, pause or goals; a reader with memorized lines still gets no hifz task; Log a session and Memorize now hidden (`showsLogSession`, `showsMemorizeNow`); the streak counts reading days.
- Covered by: `state/store.test.tsx` "a reading-only reciter has no hifz plan, pause or goals", "a reader with memorized lines still gets no hifz task"; `lib/shown.test.ts`; `lib/khatm.test.ts`.

### J21 By heart and set aside

- Persona: D.
- Steps: by heart: motive note "Know short surahs by heart?" → `HeartSheet` → Mark by heart; or juz ⋯ "I know it by heart"; Your plan → By heart → `/by-heart` → back to review. Set aside: juz ⋯ "Set aside" (length) or Up next "Take a break" → You "Set aside" panel → Bring back.
- Data changed: `by_heart`, `set_aside`.
- Must be true: by heart leaves every review computation but still counts as kept; ends on any Shaky/Forgot or edit; yearly check; set aside for review leaves the walk; comes back by itself on its day; both saved.
- Covered by: `state/store.test.tsx` "set aside, goals and by heart" (by heart 3 tests, set aside 2); `lib/heart.test.ts`, `focus-heart.test.ts`, `agenda.test.ts`.

### J22 Learning order: Memorize next, Later, Up next

- Persona: D.
- Steps: Your plan → Up next → row menu (Memorize next, Move up/down, Back in order, Later, Take a break, Already know it); or juz ⋯; or mushaf ayah sheet "Memorize next" → "<Surah> is next".
- Data changed: `learn_order`, maybe `set_aside`.
- Must be true: replanned while nothing is recited; read back after restart; goals and assignments come before pins; review never reads the order.
- Covered by: `state/store.test.tsx` "the order of new lines: Memorize next, Later" (2); `lib/order.test.ts`.

### J23 Reminders and pushes

- Persona: D / S.
- Steps: Settings → Reminders sheet (on, time of day, streak reminder) or an ask after a recitation → a reminder tap opens Today; a push tap opens its screen (`routeOfPush`) unless a recitation, Lock in or reading is in front.
- Data changed: `plan_settings.reminders/timeOfDay`; push token on the server.
- Must be true: never on rest days; never asks for notification permission just to register a token; the token is asked once (no loop); push only for listed events, at most once.
- Covered by: `lib/reminders.test.ts` (24), `push.test.ts`, `push-register.test.ts`, `state/signed-in.test.tsx` "the push token is registered once", `integration/push.test.ts`, SQL `push_test`, `lib/nav-guard.test.ts`. Delivery needs a device.

### J24 Start over

- Persona: any.
- Steps: Settings → Start over → alert ("This clears all your progress, noor and awards…") → onboarding.
- Data changed: everything local (progress, log, settings, pause, schedule, marks).
- Must be true: start over forgets the schedule and the pause; marks cleared; setup again keeps the new days from today; the backup is not overwritten without `decide()`.
- Covered by: `state/store.test.tsx` "export, start over, restore", "start over clears the pause", "start over forgets the schedule", "bookmarks and highlights … cleared by start over".

---

## Coverage summary

| Journey | Store / lib tests | Integration / SQL | Screen-level |
|---|---|---|---|
| J01 setup | yes | — | none |
| J02 recitation | yes (no kind × rating matrix) | — | none |
| J03 skip/undo | yes | — | none |
| J04 log a session | yes | — | none |
| J05 recite now / do more | yes | — | none |
| J06 edit memorized | yes | — | none |
| J07 delete entry | yes (property) | signed-in ledger | none |
| J08 missed day / freeze | yes (property) | — | none |
| J09 travel | yes | — | none |
| J10 lighter days | yes | — | none |
| J11 goals | yes | — | none |
| J12 khatm | yes | group khatm | none |
| J13 mushaf / player | lib only | — | none |
| J14 weekly / week ahead | yes | — | none |
| J15 backup | yes | yes | none |
| J16 friends / groups | lib | yes | previews only |
| J17 classes | yes | yes | previews only |
| J18 settings mid-day | yes | — | none |
| J19 long absence | yes | — | none |
| J20 reading only | yes | — | none |
| J21 by heart / set aside | yes | — | none |
| J22 learning order | yes | — | none |
| J23 reminders / push | lib | yes | none (device) |
| J24 start over | yes | — | none |
