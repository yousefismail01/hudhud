# Hudhud application map

The inventory every audit agent works from. Built from the code on branch `redesign/reference` (2026-12-02), by grep and reading, not from the running app. Line numbers drift: re-grep before citing one in a finding. Companion: `docs/quality/JOURNEYS.md`.

Sources read: `CLAUDE.md`, `docs/PRODUCT.md`, `docs/METRICS.md`, `src/app/**`, `src/components/**`, `src/ui/**`, the libs named below. Where `docs/METRICS.md` and the code disagree, the code is what is written here (differences are listed in section 9).

Counts: 71 route files (56 user route files incl. 4 tabs, the Today re-export, 2 redirects and the auth callback; 12 dev benches; 3 layouts), 56 `<Sheet>` instances (in 29 files), 16 direct `Alert.alert` calls, 25 `confirm()` and 4 `tell()` call sites, 19 `actionMenu` (⋯) menus plus 5 `reportMenu`, 3 guards (2 timer, 1 unsaved), 31 settings rows (about 40 individual preferences), 27 multi-location concepts, 28 figure rows.

---

## 1. Routes

Presentation comes from `src/app/_layout.tsx:182-212` (`Stack`, `headerShown: false`; anything not listed uses the default push from the right) and `src/app/(tabs)/_layout.tsx` (JS tabs with the custom `FloatingBar`, `ui/tab-bar.tsx`; labels Today, Quran, Community, You). Before setup the root renders `Onboarding` instead of the stack (`_layout.tsx:151-158`), except `/dev/*` in development. Entry points are every `router.push/replace/navigate`, `href` and `screen.open` found by grep (file:line). "Push" = a tapped notification (`lib/push.ts:40-54` `routeOfPush`, opened by `state/push.tsx:126`, never over `/recite`, `/focus`, `/read`: `lib/push.ts:57`). "Reminder" = a reminder tap (`state/reminders.tsx:160`, opens Today).

### 1.1 Tabs

| Route | File | Purpose | Presented | Entry points | Params |
|---|---|---|---|---|---|
| `/` (Today) | `(tabs)/index.tsx` → `components/today.tsx` | The day's plan as one scrolling list (summary, featured card, Up next, done/skipped, notes, Week ahead, This week, rows, quiet actions) | tab | tab bar; `+not-found.tsx`; `legal`→about only; reminder tap; `social-gate.tsx:13` fallback `replace('/')`; dev layout redirect | none (dev: `/dev/today?state=`) |
| `/journey` (Quran) | `(tabs)/journey.tsx` | Mushaf home: Continue, Surah/Juz contents, saved and marked ayahs; ⋯ = What you've memorized, Log a session | tab | tab bar; `you.tsx:149-150` (View progress, Your Quran card); `by-heart.tsx:50` (Open Quran); `mushaf.tsx:459` (back when no history) | none |
| `/community` | `(tabs)/community.tsx` | Friends, Groups, Classes under one segmented control; gate when signed out or sharing off | tab | tab bar; `group-settings.tsx:162` (after delete); push (friend request, ids missing) | `show=friends\|groups\|classes`; dev `preview=` |
| `/you` | `(tabs)/you.tsx` | Account, level, Day streak / Total Noor / Sections kept tiles, Your Quran ring, goal, This week strip, khatm banner, achievements, Set aside | tab | tab bar; `account-delete.tsx:46`; `today.tsx:1636` (See set aside) | none |

### 1.2 Stack screens (user-facing)

| Route | File | Purpose | Presented | Entry points | Params |
|---|---|---|---|---|---|
| `/recite` | `recite.tsx` | Recite one task: passage, player, Begin (timer) / Done already, rating, result sheet, moments, asks | push, `animation: fade`; edge swipe guarded by `useTimerGuard` (`recite.tsx:161`) | `today.tsx:114,1229,1259,1672,1676` (start / DoMore), featured card Start (`today.tsx:1131`), task sheet Start (`today.tsx:~1560`); `memorize-now.tsx:41`; `juz/[juz].tsx:284,629` (Recite now); `mushaf.tsx:510` (Today pill Start), `:642` (ayah sheet Start today's task); `week.tsx:252`; `recite.tsx:303` (next task, replace); `focus.tsx:232,269` (replace); `store.tsx:320` | `task` (required), `started`, `reps`, `active` (from Lock in) |
| `/focus` (Lock in) | `focus.tsx` | Distraction-free repetitions counter for one task, then to the rating | push (default) | **none found in the app** (only `push.ts:57` and `reminders.tsx:158` know the path). Orphaned route | `task`, `from` |
| `/read` | `read.tsx` | Read today's khatm portion (or more): where to open, timer, where they stopped; never rated | push, `fade`; `useTimerGuard` (`read.tsx:106`) | `today.tsx:491,529` (`more=1`),`1183` (Start reading),`1677` (Read today); `khatm.tsx:203`; `week.tsx:272` | `more=1` |
| `/log-session` | `log-session.tsx` → `components/log-session.tsx` | Record something recited or read away from the app | push | `today.tsx:1130` (⋯ Mark as …), `:1413` (Log a session), `:1595` (task sheet); `history.tsx:212` (+); `khatm.tsx:220` (Log reading, `kind=read`); `mushaf.tsx:666` (ayah sheet Log a review); `journey.tsx:112` (⋯) | `task`, `kind=review\|new\|read`, `start`, `end` |
| `/juz/[juz]` | `juz/[juz].tsx` | A juz as a path of sections: state of each, quick edits with Undo, log/read today, Recite now, set aside, by heart, goals | push | `journey.tsx:91`; `goals.tsx:326`; `history.tsx:500`; `review.tsx:311,507`; `week.tsx:150,167,253`; `today.tsx:332` | `juz` (1-30), `sheet` |
| `/memorized` | `memorized.tsx` (+ `components/memorized-picker.tsx`) | Setup's picker on what is known now; nothing saved until Apply; unsaved guard | push (NavBar `close`) | `plan.tsx:112,203`; `up-next.tsx:71` (Already know it), `:108`; `juz/[juz].tsx:294` (Edit in full), `:484`; `journey.tsx:111` (⋯); `you.tsx:139` (Sections kept tile); `today.tsx:1632` (nothing-today action) | `juz`, `surah` |
| `/plan` (Your plan) | `plan.tsx` | Plan preview with minutes and finish; Days, What you're memorizing, Add memorization, What you've memorized, Order, Up next, Finish date, Goals, Focus, Lighter days, What matters, Streak target, By heart, Apply checks automatically | push | `settings.tsx:87`; `today.tsx:588,1633`; `week.tsx:279,330`; `khatm.tsx:223`; `memorized.tsx:129`; `motive-notes.tsx:89` | none |
| `/goals` | `goals.tsx` | Goals list; one stepping sheet to add, fix, move, remove; adopt minutes with undo | push | `plan.tsx:127,131,132`; `review.tsx:360,363`; `week.tsx:295`; `you.tsx:180`; `today.tsx:331,592,1634`; `juz/[juz].tsx:331`; `motive-notes.tsx:104` | `id`, `add`, `unit`, `n` |
| `/up-next` | `up-next.tsx` | Next stretches of new work in learning order, each with a native menu (Memorize next, Later, Take a break, Already know it) | push | `plan.tsx:115`; `why-sheet.tsx:116` | none |
| `/by-heart` | `by-heart.tsx` | Stretches known by heart with next yearly check; back to review | push (NavBar `close`) | `plan.tsx:141` (only when something is by heart) | none |
| `/khatm` | `khatm.tsx` | Before: what a khatm is, Start (pace sheet). During: progress, Continue reading, Log reading, plan rows; ⋯ Change pace / Stop | push | `settings.tsx:88` (Reading); `you.tsx:141,209`; `today.tsx:601,1158,1181,1230`; `week.tsx:272` | none |
| `/history` | `history.tsx` | Period calendar and figures, search and filters over sessions, session sheet with Delete | push | `you.tsx:193`; `awards.tsx:62` (Level tile); `review.tsx:197,271`; `week.tsx:251`; `streak.tsx:137`; `today.tsx:1618` (See in History) | `day`, `week`, `entry`, `kind`, `q`, `sheet` |
| `/review` (Weekly insights) | `review.tsx` | One week: consistency, figures, ratings, trend, retention now, goals | push | `you.tsx:192` (See insights); `today.tsx:1365` (This week card); `history.tsx:349` | dev `preview`, `below` |
| `/week` (Week ahead) | `week.tsx` | Planning page: 7-day forecast bars, per-day lists, months chart, notes | push | `today.tsx:333,1278`; `motive-notes.tsx:161` | none |
| `/streak` | `streak.tsx` | Streak count, freezes held, month of recited days, record, target sheet, share | push | `today.tsx:333,622` (streak capsule); `you.tsx:136,231`; `awards.tsx:50`; `juz/[juz].tsx:459` (StreakPill) | none |
| `/awards` (Milestones) | `awards.tsx` | Streak and Level tiles, records, badge grid (sheet per badge), emblem shelf | push | `you.tsx:137,229,232` | none |
| `/collection` | `collection.tsx` | Emblem catalogue | push | `awards.tsx:101`; `you.tsx:233` | `surah` |
| `/settings` | `settings.tsx` | Account, Sharing, Your plan, Reading, Mushaf, Reminders, Appearance, Sounds, Haptics, Time my recitations, Your pace, Help improve, About, Help, Report a problem, Start over | push | `you.tsx:81` (gear); `today.tsx:625` (gear) | none |
| `/account` | `account.tsx` | Sign in (Apple, Google, email); name, handle, avatar, password, backup row, export, log out, delete | push | `settings.tsx:84`; `you.tsx:86`; `social-gate.tsx:34`; `invite.tsx:177`; `auth/callback.tsx:10` | dev `preview` |
| `/account-delete` | `account-delete.tsx` | What goes, alternatives, type DELETE, final alert | push | `account.tsx:230` | dev `preview` |
| `/sharing` | `sharing.tsx` (+ `components/sharing-panel.tsx`) | What each audience sees; stop sharing | push | `settings.tsx:86` (only if accounts configured); `community.tsx:149`; `group-find.tsx:130`; `leaderboard.tsx:68`; `community-friends.tsx:115`; `invite.tsx:247,291` | dev `preview` |
| `/about` | `about.tsx` | Name, version, site pages, credits, last session's flight record | push | `settings.tsx:105`; `legal.tsx:5` (redirect) | none |
| `/mushaf` | `mushaf.tsx` | 604 pages, or ayah views (Arabic / translation); controls, ayah sheet, player, today's task pill | push, `fade`, `gestureEnabled: false` (swipe turns pages) | `journey.tsx:37,169`; `history.tsx:490`; `juz/[juz].tsx:713`; `khatm.tsx:70,213`; `read.tsx:208`; `recite.tsx:369` (⋯ Open in mushaf); `today.tsx:1578` (task sheet); `player-card.tsx:166`; `mushaf-index.tsx:47` and `mushaf-search.tsx:95` (replace) | `page`, `ayah`, `active`, `mode=translation` |
| `/mushaf-index` | `mushaf-index.tsx` | 114 surahs / 30 juz with start page; replaces itself with the reader | `slide_from_bottom`, 220 ms | `mushaf.tsx:468` | `page` |
| `/mushaf-search` | `mushaf-search.tsx` | Reference, surah name, Arabic or translation words | `slide_from_bottom` | `mushaf.tsx:530` | none |
| `/mushaf-settings` | `mushaf-settings.tsx` | Script, shading, translation/tafsir (fixed), reciter, speed, view, theme, downloads, clear recitations | push | `mushaf.tsx:488`; `settings.tsx:90` | none |
| `/reciters` | `reciters.tsx` | Pinned and all reciters, offline marks, edit/pin/reorder | `presentation: 'modal'` | `player-card.tsx:42,124`; `mushaf-settings.tsx:89` | `surah` |
| `/surah-info` | `surah-info.tsx` | Surah introduction (Maududi via QUL) | modal | `mushaf.tsx:306` (hold a title); `task-meaning.tsx:72` | `surah` |
| `/tafsir` | `tafsir.tsx` | Ibn Kathir for an ayah | modal | `mushaf.tsx:672`; `recite.tsx:186` | `ayah` |
| `/friends` | `friends.tsx` | All friends, requests, sent, blocked; search | push | `community-friends.tsx:61,93` | dev `preview` |
| `/friend` | `friend.tsx` | A friend's (or group member's) page, 30-juz grid; ⋯ partner, remove, block, report | push | `community-friends.tsx:94,109,208`; `friends.tsx:125`; `leaderboard.tsx:59,97`; `activity.tsx:64`; `group.tsx:136`; `class.tsx:341`; push (`friend`) | `id`, `group` |
| `/friend-juz` | `friend-juz.tsx` | A friend's juz as a path (progress only) | push | `friend.tsx:137`; `student.tsx:155` | `id`, `juz`, `group` |
| `/friend-add` | `friend-add.tsx` | Add by handle or code; your code | push | `community.tsx:150`; `friends.tsx:50,71`; `partner.tsx:271`; `community-friends.tsx:45`; `invite.tsx:155` | dev `preview` |
| `/leaderboard` | `leaderboard.tsx` | Friends' board in full (podium, places) | push | `community-friends.tsx:100` | `board` |
| `/activity` | `activity.tsx` | Two weeks of milestones from you and friends, reactions | push | `community-friends.tsx:205` | dev `preview` |
| `/partner` | `partner.tsx` | A partnership (shared week, aims, cheers; ⋯ End) or choose a friend to invite | push | `community-friends.tsx:183,190,192` | `id` |
| `/group` | `group.tsx` | Group board, shared goal, invite code, group khatm; ⋯ settings/leave/report | push | `community.tsx:244`; `group-find.tsx:81,110`; push (`khatm_juz`) | `id` |
| `/group-find` | `group-find.tsx` | Browse/search public groups, join | push | `community.tsx:250,255` | dev `preview` |
| `/group-new` | `group-new.tsx` | Start or join a group or class | push | `community.tsx:151,199,223`; `invite.tsx:154` | `kind`, `mode` |
| `/group-settings` | `group-settings.tsx` | Name/look, board measure, shared goal, joining, roles, bans, hand over, delete | push | `group.tsx:54,121`; `class.tsx:56` | `id` |
| `/announcements` | `announcements.tsx` | A group's/class's announcements; tap for menu | push | `components/announcements.tsx:39`; push (`announcement`) | `id` |
| `/announce` | `announce.tsx` | Admin posts an announcement | push | `announcements.tsx:99,110`; `components/announcements.tsx:41,64` | `id` |
| `/class` | `class.tsx` | Teacher: students at a glance, assignments; student: open assignments, checks | push | `community.tsx:217`; `group-new.tsx:52,110`; push (`assignment`, `check`) | `id` |
| `/class-report` | `class-report.tsx` | Teacher's week: each student beside last week; share | push | `class.tsx:158` | `id` |
| `/student` | `student.tsx` | One student as teachers see them | push | `class.tsx:167`; `class-report.tsx:131` | `id`, `class` |
| `/assign` | `assign.tsx` | Teacher sets work | push | `class.tsx:196`; `student.tsx:138` | `class`, `student` |
| `/check` | `check.tsx` | Teacher records a check | push | `student.tsx:137` | `class`, `student` |
| `/join/[code]` | `join/[code].tsx` → `InviteScreen` | Group/class invite link, asks before joining | `slide_from_bottom` | Universal Link / `hudhud://join/…`; `InviteCatcher`/`PendingInvite` (`_layout.tsx:156,168`) | `code` |
| `/add/[code]` | `add/[code].tsx` → `InviteScreen` | Friend invite link | `slide_from_bottom` | Universal Link / `hudhud://add/…` | `code` |
| `/auth/callback` | `auth/callback.tsx` | Browser sign-in return; redirects to `/account` | push | OS (OAuth) | none |
| `/legal` | `legal.tsx` | Redirect to `/about` | redirect | old links | none |
| `+not-found` | `+not-found.tsx` | Unknown link opens Today | redirect | any bad link | none |

### 1.3 Dev benches (`src/app/dev/`, development only; release bundles exclude them, `dev/_layout.tsx` redirects to `/` when not `__DEV__`)

| Route | Shows |
|---|---|
| `/dev/today?state=…&expand=…&below=1` | Today in every state (`components/today-fixtures.ts`, ~60 states) |
| `/dev/recite` | Recite steps over a fixture |
| `/dev/up-next` | Up next and Your plan over the owner's account |
| `/dev/goals` | A reciter with dated goals |
| `/dev/entries` | Delete entry, edit memorized, log a session screens |
| `/dev/moments?show=level\|freeze\|goal\|khatm\|done\|day` | Celebration moments |
| `/dev/cards` | Every share card |
| `/dev/backup` | Backup UI gallery |
| `/dev/invite` | Invite screens before setup |
| `/dev/bird` | Hudhud's motion |
| `/dev/arabic` | Arabic typography gallery |
| `/dev/perf` | Perf suite on Hermes |

Screen previews (no network): `?preview=` on `community`, `friends`, `friend`, `friend-add`, `friend-juz`, `leaderboard`, `activity`, `partner`, `group`, `group-find`, `group-new`, `group-settings`, `announcements`, `announce`, `class`, `class-report`, `student`, `assign`, `check`, `sharing`, `account`, `account-delete`, `join`, `add`, `review`.

---

## 2. Sheets, alerts, dialogs, menus

All bottom sheets are `ui/sheet.tsx` `Sheet` (dismiss: pull down, flick, tap the scrim, or its own buttons; `CloseButton` when `scroll`). Alerts are system `Alert.alert` (dismiss: a button, or tap outside where `cancelable`). Menus are `ui/action-menu.ts` `actionMenu` (iOS action sheet with Cancel; Android alert pages). Confirmations are `ui/confirm.ts` `confirm()` (Cancel + one confirming button), notices `tell()` (OK).

### 2.1 Sheets (56)

| File:line | Title / purpose | Opened by | Dismissed by |
|---|---|---|---|
| `components/today.tsx:630` | Freeze notice ("Covered …", "Your streak is safe", "N of M freezes left") | automatically when a freeze was spent and not yet seen | close → `markFreezeSeen` |
| `components/today.tsx:650` | Minutes a day / Lighter days (one sheet, two steps) | minutes pill beside the date (`today.tsx:183`) | close; steps back |
| `components/today.tsx:1134` | Skip everything? (featured card, last task) | ⋯ Skip for today when skipping would miss the day | Keep it / Skip anyway / pull |
| `components/today.tsx:1470-1610` | Task detail (`TaskDetailBody`, kicker + `scroll`), steps: task → skip (`:1488` Skip everything?) → why (`:1503`) | tap an Up next row or the featured card body (`onOpen`) | `CloseButton`, pull |
| `components/today.tsx:648-649,685` | `FocusSheet`, `HeartSheet`, `LighterSheet`, `WhySheet` (`:647`) mounted on Today | focus note, by-heart note, Lighter days? pill, marks / ⋯ Why | close |
| `ui/why-sheet.tsx:41` | Why this review / memorization / relearning / rescue? | Today marks and ⋯, recite ⋯ (`recite.tsx:612`) | close |
| `ui/focus-picker.tsx:120` | Focus ("What matters more right now?" / "Applies from tomorrow.") | `plan.tsx` Focus row; Today focus note | close |
| `ui/lighter-sheet.tsx:28` / `:60` | Lighter days (running: end it; not running: choose length) | `plan.tsx:137`; Today `LighterPill` (`lighter-sheet.tsx:126`) and "Lighter days?" pill (`today.tsx:398`) | close; End → `confirm(END_PAUSE_ASK)` |
| `ui/heart-sheet.tsx:65` | Recite these by heart? | motive note "Know short surahs by heart?" (`motive-notes.tsx:110`) | Mark by heart / close |
| `ui/memorize-now.tsx:51` | Memorize now (today's new lines / the next lines) | Today quiet action "Memorize now" (`today.tsx:1414`) | choose → `/recite`; close |
| `ui/do-more.tsx:47` | Start a session / Extra practice | `DoMore` buttons (Today finished/rest/empty cards, recite completion) | choose → `/recite`; close |
| `ui/today-only.tsx:48` | Just for today (only new / only review) | Today note | close |
| `ui/stop-picker.tsx:59` | Where did you stop? | `/read` after reading | choose; close |
| `ui/ayah-sheet.tsx:87` | An ayah: primary (Start today's task / Memorize next / Log a review / Mark as memorized / Read to here), Play, Repeat, Save, Highlight, Translation/Tafsir/Context, Copy, Share | hold an ayah in `/mushaf` or `/recite` | close |
| `recite.tsx:641` | Skip everything? | ⋯ Skip for today on the day's last task | Keep it / Skip anyway |
| `focus.tsx:327` | Repetitions | Lock in | choose |
| `goals.tsx:451` | One stepping sheet: New goal → which → by when; a goal → Move / Remove / fix | Add a goal, a goal row, `?add=`/`?id=` | close |
| `plan.tsx:146,169,196,209,232,243,250,257` | Days; What you're memorizing; Add memorization; Order; Finish date; Streak target; What matters; About this estimate | the rows of Your plan | close |
| `settings.tsx:117,130,148` | Appearance; Your pace (reset); Write to us (no mail app) | Settings rows | close |
| `components/reminders-sheet.tsx:63` | Reminders | Settings → Reminders | close |
| `components/pooled-sheet.tsx:41` | Help improve Hudhud | Settings row | close |
| `streak.tsx:488` | Your streak target | Streak screen | choose / No target |
| `awards.tsx:120` | A badge: what earns it / progress | tap a badge | close |
| `khatm.tsx:78` | How fast? / Pace | Start a khatm; ⋯ Change pace | close |
| `history.tsx:435` | Filter sessions | filter button | close |
| `history.tsx:476` | A session: facts, Open in Mushaf, its juz, Delete session | tap a session; `?entry=`/`?sheet=` | close |
| `juz/[juz].tsx:650` | Set a section's state (Solid / Shaky / Forgot / Not memorized) | tap a node / menu | close |
| `juz/[juz].tsx:662` | Reviewed today / Memorized today (rating) | ⋯ Reviewed today / Memorized today | close |
| `juz/[juz].tsx:668` | Know … by heart? / Review … again? | ⋯ I know it by heart / Review it again | close |
| `juz/[juz].tsx:688` | Set aside … (length) | ⋯ Set aside; node's Set aside button | close |
| `account.tsx:286,361,419,493` | Name; Handle; Avatar; New password (`keyboard`) | account rows | close (blocked while busy) |
| `group-find.tsx:121` | A public group: description, size, Join | tap a group | close |
| `components/group-khatm.tsx:190,203` | Give Juz N to …; Start a khatm (finish by) | group khatm cells / Start | close |
| `components/memorized-picker.tsx:539,709` | A juz's sections / how well; Custom memorized range (`keyboard`) | picker | close (unsaved → Discard changes? alert `:528`) |
| `components/onboarding.tsx:517` | A finish date? | onboarding summary | close |
| `components/backup-sheets.tsx:98,156,183` | Restore your progress?; partial restore (`PARTIAL_WORDS`); Which to keep? | `BackupPrompts` (root, `_layout`) on a backup decision | Later / answer |
| `components/log-session.tsx:172` | Logged (title · +N noor, streak) | after Log it | Done |

### 2.2 Alerts and confirmations

| File:line | Title | Kind | When |
|---|---|---|---|
| `settings.tsx:46` | Start over | Alert, destructive | Settings → Start over |
| `settings.tsx:72` | Reset pace? | Alert | Your pace sheet |
| `focus.tsx:202` | End this session? | Alert | leave Lock in |
| `history.tsx:165` / `:176` | `DELETE_TITLE` + `DELETION_WORDS[case]` / Not deleted | Alert | Delete session |
| `read.tsx:235` | Discard this reading? | Alert | close /read mid-reading |
| `mushaf.tsx:659` | Marked memorized (Undo / OK) | Alert | ayah sheet Mark as memorized |
| `mushaf.tsx:649` | "<Surah> is next" | tell | ayah sheet Memorize next |
| `mushaf-settings.tsx:54,57` | Still downloading / Clear recitations? | Alert | Clear recitations |
| `account-delete.tsx:107` | Delete account? | Alert | final step |
| `account.tsx:531` | `LOG_OUT_ASK` | confirm | Log out |
| `components/pooled-sheet.tsx:25` | Delete what you sent? | Alert | Help improve sheet |
| `components/memorized-picker.tsx:528` | Discard changes? ("…is not applied.") | Alert | leave picker sheet with changes |
| `memorized.tsx:92` (`useUnsavedGuard`, `lib/memorized.ts:271` DISCARD "…is not saved.") / `:101` `applyAsk` / `:108` NOT_SAVED | Discard changes? / apply summary / Not saved | confirm / tell | leave, Apply |
| `components/backup-row.tsx:131,138` | `REPLACE_WORDS` / failed | Alert | Replace backup |
| `components/timer-guard.ts:24` | `leaveTimerWords` + screen message | Alert | leave `/recite` (`recite.tsx:161`) or `/read` (`read.tsx:106`) with the timer running |
| `ui/lighter-sheet.tsx:49,95` | `END_PAUSE_ASK` / Not saved | confirm / Alert | end lighter days / failure |
| `up-next.tsx:40,44` | Not saved | tell | menu action failed |
| `khatm.tsx:56` | Stop this khatm? | confirm | ⋯ Stop |
| `ui/social.tsx:465` | `ASK.newCode` | confirm | New code |
| `components/sharing-panel.tsx:89` | `ASK.stopSharing` | confirm | Stop sharing |
| `friend.tsx:65,67`; `group.tsx:56`; `class.tsx:58,128`; `announcements.tsx:79`; `group-settings.tsx:140-158`; `partner.tsx:64`; `student.tsx:92`; `components/group-khatm.tsx:120-136` | Remove friend, Block, Leave, Delete assignment, Delete announcement, Role, Hand over, Remove (and ban), Unban, Delete group, End partnership, Delete check, Hand back, Reopen, Share out, End khatm | confirm (words in `lib/social/words.ts` `ASK`) | from the ⋯ menus below |

### 2.3 ⋯ and action menus (`actionMenu`)

| File:line | Items | Opened from |
|---|---|---|
| `components/today.tsx:1123` | Skip for today / Remove this extra; `whyTitle(task)`; Mark as memorized / relearned / reviewed (→ `/log-session?task=`) | featured card ⋯ |
| `components/today.tsx:1181` | Your khatm | reading featured card ⋯ |
| `recite.tsx:362` | Skip for today; Why this?; Open in mushaf | recite header ⋯ |
| `(tabs)/journey.tsx:107` | What you've memorized; Log a session | Quran tab ⋯ |
| `juz/[juz].tsx:348` | Reviewed today; Memorized today; Read today; Back in order / Memorize next / Later; Set a goal / See its goal; I know it by heart / Review it again; Set aside; Edit in full | a section or surah in a juz |
| `up-next.tsx:54` | Memorize next; Move up; Move down; Back in order; Later; Take a break; Already know it | an Up next row |
| `up-next.tsx:74` | Break lengths (second menu) | Take a break |
| `up-next.tsx:85` | Back in order; Memorize next | a "Later" row |
| `khatm.tsx:54` | Change pace; Stop this khatm | khatm ⋯ |
| `friend.tsx:53` | Invite as partner; Remove friend; Block; Report | friend ⋯ |
| `group.tsx:50`, `class.tsx:52` | Settings; Leave; Report | group / class ⋯ |
| `class.tsx:124`, `student.tsx:86` | Delete assignment / check | an assignment / check |
| `announcements.tsx:74` | Delete; Report | an announcement |
| `group-settings.tsx:129` | Role / hand over / remove / ban | a member |
| `partner.tsx:63` | End partnership | partner ⋯ |
| `components/group-khatm.tsx:116,132` | Juz actions; Share out the open juz / End this khatm | group khatm |
| `reportMenu` (`ui/action-menu.ts`) | Report reasons (`REPORT_CHOICES`) | `friend.tsx:69`, `group.tsx:58`, `class.tsx:60`, `group-find.tsx:72`, `announcements.tsx:89` |

Task detail sheet secondary actions (`today.tsx:1540-1600`, a grouped list, not a menu): See in History, Bring back (after skip), Start, Open in mushaf, Why this…?, Mark as …, Skip for today / Remove this extra.

---

## 3. Interactive shared components

Usage = files importing the module outside `src/app/dev` (by grep of `from '@/<module>'`).

| Component(s) | File | Used by | Main screens |
|---|---|---|---|
| `Button`, `Lipped`, `Tile`, `Card`, `PressCard`, `NavBar`, `IconButton`, `HeaderButton`, `Wash`, `Panel` | `ui/core.tsx` | 118 | everywhere |
| `Txt` | `ui/type.tsx` | 116 | everywhere |
| `Sheet`, `Choice` | `ui/sheet.tsx` | 30 | Today, plan, goals, juz, account, settings |
| `Page`, `Loading`, `Problem`, `Empty`, `Row`, `PersonRow`, `Chips`, `Field`, `CodeCard`, `Figures`, … | `ui/social.tsx` | 34 | all Community screens |
| `Rise`, `Pop`, `PressScale` | `components/motion.tsx` | 32 | moments, sheet, states |
| `EmptyState`, `ErrorState`, `Notice`, `Skeleton` | `ui/states.tsx` | 23 | Today, social, memorize-now, do-more |
| `SegmentedControl`, `Cell`, `PillRow`, `FadingScroll`, `Tick` | `ui/controls.tsx` | 20 | goals, review, recite, mushaf-index, friend-add |
| `SocialGate` | `components/social-gate.tsx` | 20 | every social stack screen |
| `Art`, `KindArt`, `StreakMark`, `Bolt`, `FinishArt`, `Wordmark` | `ui/art.tsx` | 19 | streak, Today, moments |
| `BirdStage`, `Bird` | `ui/bird.tsx` | 21 | Today, recite, review, focus, account |
| `Avatar` | `ui/avatar.tsx` | 13 | friend, partner, board, account |
| `Progress`, `LessonBar`, `StreakPill` | `ui/data.tsx` | 12 | recite, read, khatm, awards, Today, juz |
| `GroupedList`, `ListRow`, `PlainTile`, `KindTile` | `ui/list.tsx` | 11 | Today, task-detail, review, history, week, by-heart, mushaf-settings |
| `Row`, `SwitchRow`, `RowList`, `Footnote` | `ui/rows.tsx` | 11 | settings, plan, account, up-next, about |
| `SectionHeader`, `StatTile`, `ProgressBar`, `ProgressRing`, `Figure`, `WeekStrip` | `ui/stats.tsx` | 11 | you, awards, review, history, khatm, week |
| `Picture` | `ui/picture.tsx` | 10 | art components |
| `SearchField`, `TextField`, `Checkbox` | `ui/fields.tsx` | 9 | history, friends, mushaf-search, reciters, account |
| `PathNode` | `ui/path-node.tsx` | 6 | juz, friend-juz, plan-preview |
| `JuzBadge`, `SectionIcon`, `Shield` | `ui/catalogue-art.tsx` | 6 | you, journey, juz, history |
| `ModalHeader`, `CloseButton` | `ui/header.tsx` | 4 | sheet, reciters, surah-info, tafsir |
| `ShareCard`, `ShareCardButton` | `ui/share-card.tsx` | 4 | awards, moments, group-khatm |
| `AuthPanel` | `ui/email-auth.tsx` | 3 | account, backup sign-in, account offer |
| `DayMark`, `CalendarLegend` | `ui/calendar.tsx` | 3 | Today, review, history |
| `BoardPicker`, `Podium` | `ui/board.tsx` | 3 | leaderboard, group, community |
| `PlayerCard`, `PlayerBar`, `NowReciting` | `ui/player-card.tsx` | 3 | mushaf, recite, tab bar |
| `RatingTiles` | `ui/rating-tiles.tsx` | 3 | juz, log-session, rating-choice |
| `RatingChoices` | `ui/rating-choice.tsx` | 1 | recite |
| `RangePicker` | `components/range-picker.tsx` | 3 | log-session, assign, check |
| `GroupKhatm` | `components/group-khatm.tsx` | 2 | group, class |
| `AyahSheet` | `ui/ayah-sheet.tsx` | 2 | mushaf, recite |
| `MushafPage(s)` | `ui/mushaf-page.tsx` | 2 | mushaf, recite |
| `TranslationPage` | `ui/translation-page.tsx` | 2 | mushaf, task-meaning |
| `WhySheet`, `WhyFacts` | `ui/why-sheet.tsx` | 2 | Today, recite |
| `DoMore` | `ui/do-more.tsx` | 2 | Today, recite |
| `FocusPicker`, `FocusSheet` | `ui/focus-picker.tsx` | 2 | plan, Today |
| `LighterSheet`, `LighterChoices`, `LighterPill` | `ui/lighter-sheet.tsx` | 2 | plan, Today |
| `HeartSheet` | `ui/heart-sheet.tsx` | 2 | Today, motive-notes |
| `WeekChart` | `ui/week-chart.tsx` | 2 | Today, week |
| `PacePicker` | `ui/khatm-pace.tsx` | 2 | khatm, onboarding |
| `PlanPreview` | `components/plan-preview.tsx` | 2 | plan, onboarding |
| `MemorizedPicker`, `JuzPickGrid`, `HowWell` | `components/memorized-picker.tsx` | 2 | memorized, onboarding |
| `SharingPanel` | `components/sharing-panel.tsx` | 2 | sharing, social gate |
| `ExportRow` | `components/export-data.tsx` | 2 | account, account-delete |
| `AskFlow` | `components/asks.tsx` | 2 | recite, read |
| `StreakMoment`, `GoalMoment`, `FreezeMoment`, `LevelUpMoment` | `ui/moments.tsx` | 2 | recite, read |
| `TaskDetailBody` | `ui/task-detail.tsx` | 1 | Today |
| `MemorizeNow` | `ui/memorize-now.tsx` | 1 | Today |
| `MotiveNotes` | `ui/motive-notes.tsx` | 1 | Today |
| `TodayOnlyLine` | `ui/today-only.tsx` | 1 | Today |
| `StopPicker` | `ui/stop-picker.tsx` | 1 | read |
| `CompletionMoment` | `ui/completion.tsx` | 1 | recite |
| `KhatmMoment` | `ui/khatm-moment.tsx` | 1 | read |
| `WeekTrend` | `ui/trend.tsx` | 1 | review |
| `TaskMeaning` | `ui/task-meaning.tsx` | 1 | recite |
| `LogSession` | `components/log-session.tsx` | 1 | log-session |
| `RemindersSheet`, `PooledSheet` | `components/*` | 1 each | settings |
| `BackupRow`, `BackupPrompts` | `components/backup-row.tsx`, `backup-sheets.tsx` | 1 / 2 | account / root layout |
| `FloatingBar` | `ui/tab-bar.tsx` | 1 | tabs layout |
| `Beads` | `ui/beads.tsx` | **0** | unused |

---

## 4. Settings and preferences

"Backed up" = travels in the backup (`lib/backup.ts:90` `isLocalKey`: only `appearance`, `assigned`, `dev_*`, `backup_*` stay; localStorage keys never travel). Store writes go through `updateSettings` or the named action.

| Setting | Storage | Changed where | Read where | Backed up |
|---|---|---|---|---|
| Minutes a day (`minutes`) | `plan_settings` | onboarding schedule step; Today minutes sheet steppers and "use N" (`today.tsx:666-673`); Your plan `PlanPreview` stepper (`plan-preview.tsx:50`); Goals fix "adopt minutes" with undo (`goals.tsx:118-132`) | engine budget; Today pill/workload; week, review ("Your plan is N min a day"), settings value | yes |
| Days (`days`) | `plan_settings` + `schedule_history` (forward-effective) | onboarding; Your plan → Days (`plan.tsx:146`) | engine; streak/freezes via `daysSet`; reminders; week | yes |
| What you're memorizing (`goal`, `goalJuz`) | `plan_settings` | onboarding goal/goalJuz; Your plan sheet (`plan.tsx:169`) | engine, order | yes |
| Hifz on/off (`hifz`) | `plan_settings` | onboarding (reading-only flow); Your plan → Add memorization (`plan.tsx:196`) | store (empty plan), most screens hide hifz rows | yes |
| Order (`direction`, `orderChosen`, `ammaFrom`) | `plan_settings` | Your plan → Order (`plan.tsx:209`) | `learningOrder` | yes |
| Memorize next / Later pins | `learn_order` | Up next menu (`up-next.tsx:54,85`); juz menu (`juz/[juz].tsx:353-355`); mushaf ayah sheet Memorize next (`mushaf.tsx:644`) | `learningOrder` | yes |
| Finish date (`targetAt`) | `plan_settings` | onboarding "A finish date?"; Your plan → Finish date (`plan.tsx:232`); PlanPreview Remove date (`plan-preview.tsx:111`) | status, needed minutes | yes |
| Focus (`focus`, `cycleFrom`) | `plan_settings` | Focus sheet from Your plan (`plan.tsx:134`) and Today focus note (`today.tsx:559`); guidance note (`motive-notes.tsx:138`) | `planLevers` | yes |
| What matters (`motives`) | `plan_settings` | onboarding; Your plan (`plan.tsx:250`) | `planLevers`, motive notes | yes |
| Streak target (`streakGoal`) | `plan_settings` | Your plan "Streak target" (`plan.tsx:243`); Streak "Your streak target" (`streak.tsx:139,488`); asks streak goal (`asks.tsx:75`) | streak screen | yes |
| Reminders + time of day | `plan_settings.reminders/timeOfDay` | Settings → Reminders sheet (`reminders-sheet.tsx:46`); asks (`asks.tsx:91`) | `state/reminders.tsx` | yes (scheduling is per phone) |
| Lighter days | `pause` | Your plan (`plan.tsx:137`); Today "Lighter days?" pill (`today.tsx:398`), `LighterPill` (`:396`), minutes sheet step (`:681`) | `compose`, streak/freezes | yes |
| Today only (only new / only review) | skips in agenda | Today note (`ui/today-only.tsx`) | agenda | yes |
| Goals | `goals` | Goals screen; juz screen ⋯ Set a goal and button (`juz/[juz].tsx:331,486`) | `planStatus().goals` | yes |
| Set aside | `set_aside` | juz ⋯ / node button (`juz/[juz].tsx:301,644`); Up next Take a break (`up-next.tsx:79`); Bring back on You (`you.tsx:249`) and juz (`juz/[juz].tsx:642`) | agenda masks | yes |
| By heart | `by_heart` | juz ⋯ and node (`juz/[juz].tsx:637,668`); HeartSheet (`ui/heart-sheet.tsx`); Today suggestion (`today.tsx:573`); By heart screen (back to review); auto at plan | heart mask | yes |
| Khatm and pace | `khatm` | onboarding pace; Khatm Start / Change pace / Stop (`khatm.tsx:54-85`) | khatm, Today, You | yes |
| Apply teacher checks automatically | `teacher_checks` | Your plan switch (`plan.tsx:142`); teacher-check card | store | yes |
| Sounds, Haptics, Time my recitations | `feedback` | Settings switches (`settings.tsx:96-99`) | `feel`, recite Begin | yes |
| Pace (reset) | `pace` | Settings → Your pace → Reset (`settings.tsx:72`) | `speedOf` | yes |
| Appearance | `appearance` | Settings sheet (`settings.tsx:117`); Mushaf settings Display (`mushaf-settings.tsx:136`) | `lib/appearance` | **no** (local key) |
| Reader view (page / Arabic / translation), script, shading, reciter, pinned reciters, speed, text size | localStorage `hudhud.mushaf.prefs` (`lib/mushaf-place.ts:113`) | Mushaf settings; mushaf controls and pinch (`mushaf.tsx:347-362`); Reciters (`reciters.tsx:66,73`); player card speed | mushaf, recite, player | **no** |
| Last mushaf page | localStorage `hudhud.mushaf.page` | reading in mushaf | Quran tab Continue | **no** |
| Bookmarks, highlights | `mushaf_marks` | ayah sheet Save / Highlight | Quran tab lists, pages | yes |
| Recitations kept on phone | files (`lib/surah-audio`) | Mushaf settings Clear | player | no |
| Help improve Hudhud (pooled) | `hudhud.pooled` + server | Settings sheet | `lib/pooled` | no |
| Sharing (per audience bits, feed, off) | server `share_settings` | Sharing (`sharing-panel.tsx`), consent gate | server views | server-side |
| Account: name, handle, avatar, password | server `profiles` / auth | Account sheets (`account.tsx:286-493`) | social | server-side |
| Backup choice (restore, replace, partial) | localStorage `hudhud.backup` + server | backup sheets, Account backup row | `decide()` | n/a |
| Derived, never set by hand | `speed` (pace), `schedule_history`, `freezes`, `travel_days`, `review_walk`, `skips`, `long_ayah`, `asks`, `estimates`, `motive_hints` | store | engine, streak | yes |
| Phone-only | `assigned`, `hudhud.activity`, `hudhud.clock`, `hudhud.reading.session` | store / social | | no |

---

## 5. Same thing, many places (feature entry points)

The most important table. Every location found, with the words used there.

| Concept | Locations (file:line, words) | Notes |
|---|---|---|
| Start / recite a task | Today featured card button `startWord(task)` (`today.tsx:1131`); task sheet Start (`today.tsx:~1560`); Up next row → sheet; mushaf glass pill "Today: … / Start" (`mushaf.tsx:500-515`); ayah sheet "Start today's task" (`ayah-sheet.tsx:126`); Week ahead today's task row (`week.tsx:252`); next task after a result (`recite.tsx:303`) | 6 entries |
| Log a session (record done away from the app) | Today quiet action "Log a session" (`today.tsx:1413`); featured ⋯ "Mark as memorized / relearned / reviewed" (`today.tsx:1126`); task sheet same words (`today.tsx:1589`); History header + "Log a session" (`history.tsx:212`); Quran tab ⋯ "Log a session" (`journey.tsx:109`); Khatm "Log reading" (`khatm.tsx:218`); ayah sheet "Log a review" (`ayah-sheet.tsx:130`); juz ⋯ "Reviewed today" / "Memorized today" / "Read today" (`juz/[juz].tsx:350-352`, a separate sheet, not `/log-session`); recite "Done already" (`recite.tsx:579`, untimed rating) | 9 entries, 7 wordings, two code paths (`/log-session` vs juz's own sheet `:662`) |
| Recite now / Memorize now / Do more | "Memorize now" (`memorize-now.tsx:50`, Today `:1414`); DoMore "Start a session" / "Extra practice" (`do-more.tsx:24`; Today `:1229,1259,1672,1676`; recite completion `:347`); juz "Recite now" (`juz/[juz].tsx:657`); Khatm "Read more" (`khatm.tsx:203`), Today reading done "Read more" (`today.tsx:527`) | Three names for adding work |
| Skip a task | Today featured ⋯ "Skip for today" (`today.tsx:1124`); task sheet (`:1600`); recite ⋯ (`recite.tsx:363`); "Skip everything?" sheets in two copies (`today.tsx:1420` const, `recite.tsx:641` literal) | CLAUDE.md calls it "Not today" |
| Undo a skip | Today strip "Undo" (`today.tsx:462`); "Bring back" on the all-skipped card (`today.tsx:1252`) and task sheet (`:1551`) | "Bring back" also means un-set-aside |
| Delete an entry | History session sheet "Delete session" (`history.tsx:508`), VoiceOver action (`:397`), alert `DELETE_TITLE` (`:165`) | one place only (good) |
| Edit what is memorized | `/memorized` from: Your plan row (`plan.tsx:112`), Add memorization (`:203`), Up next (`up-next.tsx:108`, "Already know it" `:62`), juz button "What you've memorized" (`juz/[juz].tsx:484`) and ⋯ "Edit in full" (`:359`), Quran ⋯ (`journey.tsx:108`), You "Sections kept" tile (`you.tsx:139`), Today nothing-card action (`today.tsx:1632`). Quick edits without `/memorized`: juz node states (`juz/[juz].tsx:650`), ayah sheet "Mark as memorized" (`mushaf.tsx:651-660`) | 8 entries to the editor, 2 quick-edit paths |
| Open the mushaf | Quran tab "Continue" / "Open the mushaf" (`journey.tsx:179`), surah row (`:37`); recite ⋯ "Open in mushaf" (`recite.tsx:365`); task sheet "Open in mushaf" (`today.tsx:1572`); History sheet "Open in Mushaf" (`history.tsx:487`); Khatm header "Open the mushaf" (`khatm.tsx:70`) and "where you are" (`:213`); read "Open the mushaf" (`read.tsx:256,295`); juz (`juz/[juz].tsx:713`); player card (`player-card.tsx:166`); By heart empty "Open Quran" (`by-heart.tsx:50`, goes to tab) | capitalisation differs |
| Open a juz | Quran tab juz row (`journey.tsx:91`); goals (`goals.tsx:326`); History sheet (`history.tsx:500`); Weekly "View material" and surah rows (`review.tsx:311,507`); Week ahead (`week.tsx:150,167,253`); Today line target (`today.tsx:332`) | |
| Set / see goals | You goal card "View" / "Set a goal" (`you.tsx:180-182`); Your plan goal rows, "Goals", "Add a goal" (`plan.tsx:127-132`); Today "Goals" row (`today.tsx:592`) and nothing-card "Set a goal" (`:1634`) and Hudhud line (`:331`); Weekly Goals section and "All goals" (`review.tsx:349-363`); Week ahead note (`week.tsx:295`); juz ⋯ "Set a goal" / "See its goal" (`juz/[juz].tsx:356`) and button "Goal by …" (`:486`); motive note (`motive-notes.tsx:104`) | 10 entries |
| Change minutes | Today minutes pill → "Minutes a day" sheet (`today.tsx:650`); Your plan preview stepper (`plan-preview.tsx:50`); Goals fix button (`goals.tsx:317`); onboarding; motive note "N min a day meets your finish date" (`motive-notes.tsx:84`, opens `/plan`); Week ahead note (`week.tsx:279`, opens `/plan`) | 4 places that change it |
| Lighter days | Your plan row (`plan.tsx:137`); Today "Lighter days?" pill (`today.tsx:398`); Today `LighterPill` when running (`:396`); minutes sheet "Lighter days" step (`:681`) | |
| Start / see the khatm | Settings "Reading" (`settings.tsx:88`); You banner "Your khatm" / "Start a khatm" / "Continue" (`you.tsx:209-220`) and Khatms tile (`:141`); Today row "Your khatm" (`today.tsx:598`), card "Start a khatm" (`:1158,1230`), "Start reading" (`:1183`), "Read today" (`:1677`), ⋯ "Your khatm" (`:1181`); Week ahead reading row (`week.tsx:272`); Khatm "Continue reading" / "Read more" (`khatm.tsx:203`); juz ⋯ "Read today" (`juz/[juz].tsx:352`); ayah sheet "Read to here" (`ayah-sheet.tsx:134`) | 5 different start words |
| Weekly insights | You "See insights" (`you.tsx:192`); Today This week card (`today.tsx:1365`); History row "Weekly insights" (`history.tsx:349`) | You's strip itself opens History (`you.tsx:193`) |
| Week ahead | Today section (`today.tsx:1278`); Hudhud line (`today.tsx:333`); motive note (`motive-notes.tsx:161`) | |
| History | You This week strip (`you.tsx:193`); Awards Level tile (`awards.tsx:62`); Weekly per kind and per day (`review.tsx:197,271`); Week ahead done task (`week.tsx:251`); Streak (`streak.tsx:137`); task sheet "See in History" (`today.tsx:1542`) | |
| Streak | Today capsule (`today.tsx:622`); You tile "Day streak" (`you.tsx:136`) and award "Best streak" (`:231`); Awards tile (`awards.tsx:48`); juz NavBar `StreakPill` (`juz/[juz].tsx:459`) | |
| Streak target | Your plan "Streak target" (`plan.tsx:243`); Streak "Your streak target" (`streak.tsx:488`); asks `StreakGoal` (`streak-celebration.tsx`) | three titles |
| Freezes | Today capsule (accessibility only, `data.tsx:62` "freezes held"); Today notice "N of M freezes left" (`today.tsx:634`); Streak "N of M freezes held" (`streak.tsx:308`); FreezeMoment "Streak freeze earned" (`moments.tsx:211`) | held vs left |
| Noor / level | You "Level N", "N Noor until Level N+1", "Total Noor" (`you.tsx:123-137`); Awards Level tile (`awards.tsx:58-63`); History "Noor earned" (`history.tsx:278,480`) and "+N Noor" rows; recite result "+N Noor" (`recite.tsx:698`); read "+N noor" (`read.tsx:364`); juz note "+N noor" (`juz/[juz].tsx:243,263`); Logged sheet "+N noor" (`log-session.tsx:172`); Today card "N Noor" (`today.tsx:967`); khatm moment "noor earned" (`khatm-moment.tsx:63`); board "Noor this week" | capital N vs lower n |
| By heart | Your plan "By heart" row (`plan.tsx:141`, only when non-empty); juz ⋯ "I know it by heart" / "Review it again" (`juz/[juz].tsx:357`) and node (`:637`); HeartSheet "Mark by heart" (`heart-sheet.tsx:73`); Today suggestion "By heart" (`today.tsx:573`); motive note "Know short surahs by heart?" (`motive-notes.tsx:110`); By heart screen | no entry from You or Quran tab |
| Set aside / take a break | juz ⋯ "Set aside" (`juz/[juz].tsx:358`), node button (`:644`); Up next "Take a break" (`up-next.tsx:61`); You "Set aside" panel + "Bring back" (`you.tsx:239-249`); Today nothing-card "See set aside" (`today.tsx:1636`); memorized summary "N set aside" (`memorized.tsx:135`) | two names for one store action (`setAside`) |
| Memorize next / Later | Up next menu (`up-next.tsx:58-60`); juz ⋯ (`juz/[juz].tsx:353-355`); ayah sheet "Memorize next" (`ayah-sheet.tsx:128`) | |
| Why this? | Today ⋯ `whyTitle(task)` ("Why this review?" etc., `today.tsx:1125`); task sheet (`:1583`); marks under the button (`:1116`); recite ⋯ literal "Why this?" (`recite.tsx:364`) | two wordings |
| Friends' figures | Community board (`community-friends.tsx`), Leaderboard (`leaderboard.tsx`), Group board (`group.tsx`), friend page Figures "Level / Sections kept / Juz complete" (`friend.tsx:101-104`), partner week (`ui/partner.tsx`), activity feed | boards: `BOARD_TITLE` (`lib/social/board.ts:9`) |
| Report a problem / help | Settings "Help", "Report a problem" (`settings.tsx:67-68`), "Write to us" sheet (`:148`) | |
| Appearance | Settings sheet (`settings.tsx:117`); Mushaf settings Display (`mushaf-settings.tsx:136`) | |

---

## 6. States per main screen

Legend: E empty, L loading, X error/offline, D disabled, S success/confirmation. "Gate" = `SocialGate` (`components/social-gate.tsx`): off ("Friends are coming"), out ("Recite with friends", Sign in), loading, offline/error, consent.

| Screen | Present (component / words) | Missing or unclear in code |
|---|---|---|
| Today | rest, nothing-today (`nothingToday` variants: aside, held, parts, start), finished, finished-more, all-skipped, settled, reading-only (start/rest/done), lighter, lighter-nothing, freeze notice; Skeleton for Week ahead and This week (`today.tsx:1338`); announce on changes (5) | no ErrorState: a plan that fails to build or a skip that fails is silent except `ok` checks |
| Recite | missing task (`if (!task)`), timer guard, "That did not save. Try again.", result sheet by rating, moments, offline audio | no explicit loading for mushaf fonts beyond the page component |
| Read | "No khatm going", timer guard, Discard this reading?, "That did not save. Try again.", stop picker, KhatmMoment | |
| Lock in (`/focus`) | missing task, End this session? | unreachable |
| Log a session | Logged sheet; disabled Log it until ready | no failure message seen in `components/log-session.tsx` beyond busy |
| Quran tab | EmptyState for saved/marked (1) | Continue when no last page: "Open the mushaf" |
| Juz | quick-edit Undo line, problems in sheets (`problem`), disabled while busy (7), announce | no empty (a juz always has sections) |
| Mushaf | controls hidden/shown, hold hint, fonts downloading (page component) | no ErrorState in the screen for a font download failure (check `ui/mushaf-page.tsx`) |
| Mushaf search | before typing (what can be searched), "Nothing found." | |
| Reciters | "No reciter by that name", downloading marks | |
| Your plan | "No finish date", "No target", "Applies from tomorrow." once recited | no failure message on `updateSettings` |
| Goals | empty ("Set a goal" / "All goals met"), full (Add disabled at `MAX_GOALS`), "Not saved. Try again.", adopt-minutes undo | |
| Up next | "Nothing to learn", "Not saved" | |
| By heart | "Nothing by heart yet." + Open Quran, "Not saved. Try again." | |
| What you've memorized | "No changes", apply summary, Not saved, unsaved guard | |
| History | "No sessions yet", "No sessions this day", "No sessions match these filters / “q”", "Not deleted" | |
| Weekly insights | first week ("Your weeks are compared here from your second week."), unknown figures (null), Notice (1), prev/next disabled at ends | |
| Week ahead | "Nothing planned", "Nothing planned this week.", "No reading planned", rest/lighter days | |
| Streak | no streak, "No target", "Not saved. Try again." | |
| Awards | earned vs progress in the badge sheet | no empty state for records (by design: only what happened) |
| Khatm | before / during / finished | no error message for pace change |
| You | `showsYouStats`, `showsWeekPanel`, `showsGoalsRow` hide parts | |
| Settings | conditional rows (Sharing when accounts configured, pace when kinds exist, pooled when configured) | |
| Account | busy states (8), disabled (4), auth errors from `AuthResult` | |
| Community and every social screen | Gate + EmptyState/Problem/Loading per `ui/social.tsx`; previews for full/empty/loading/offline/error | |
| Onboarding | building step, disabled Next | |

---

## 7. Figures and where they are shown

| Figure | Computed by | Shown (file:line, words) | Flags |
|---|---|---|---|
| Streak | `streakFor` (`lib/game.ts:31`) in store (`store.tsx:1174`) | Today capsule (`today.tsx:622`); You "Day streak" (`you.tsx:136`); Awards "Day streak" (`awards.tsx:48`); Streak big figure "day streak" (`streak.tsx:203`); juz `StreakPill` (`juz/[juz].tsx:459`); StreakMoment; Logged sheet "N-day streak" (`log-session.tsx:175`); backup facts "N-day streak" (`backup-sheets.tsx:34`); share "N day streak on Hudhud" (`streak.tsx:160`) | also computed for results at `store.tsx:1334,1552` (same function) |
| Best streak | `longestStreak` (store `:1175`; also `game.ts:161,215` for awards/records) | You "Best streak" (`you.tsx:231`, `bestStreakWord`); Streak "Longest streak"; Awards records | |
| Freezes held / max | `lib/freeze.ts` via store | Streak "N of M freezes held" (`streak.tsx:308`); Today notice "N of M freezes left" (`today.tsx:634`); capsule a11y "N freezes held" | two verbs |
| Noor (total) | `log.reduce(noor)` (`store.tsx:1165`; again at `:1223,1536`) | You "Total Noor"; boards | summed three times in store (same formula) |
| Noor per session/day/period | log rows | History "Noor earned" (`history.tsx:278`); rows "+N Noor"; recite "+N Noor"; read/juz/log "+N noor"; Today finished "+Noor" | casing |
| Level | `levelFor(noor)` (`lib/game.ts`) | You "Level N", "N Noor until Level N+1"; Awards Level tile (opens History); LevelUpMoment; friend page "Level" | |
| Sections kept | `overview().sections` (`lib/overview.ts`) | You tile "Sections kept" (`you.tsx:139`) and ring "N sections memorized" (`you.tsx:158`); Your plan "What you've memorized: N sections" (`plan.tsx:112`); backup facts; friend "Sections kept" (server `sectionsKept`) | same figure called kept and memorized on one screen |
| Sections per juz / surah | `juzCounts` (`journey.tsx:78`, `juz/[juz].tsx:137`); `surahCounts` (`lib/outline`) | Quran tab rings; juz "N of M sections kept" | |
| Retention groups | `retentionNow` (`lib/health.ts:58`) over `passageOutlook` | Weekly "Retention now" (`review.tsx:165,489`) | counts every section with a memorized ayah, not `overview()` sections (said in code comment `review.tsx:489`): a third section count |
| Known ayahs | `overview().ayahs` | Today (`today.tsx:228`, companion lines) | |
| Ayahs memorized this week / new ayahs | `weekReport` (`lib/week-report.ts:150`) | Weekly "Ayahs memorized"; Today This week "N new ayahs" (`today.tsx:1353`) | one source (C1) |
| Days this week | Today and Weekly: `weekReport` planned/recited; You: `thisWeek(log)` "N days active this week" (`shown.ts:52`, `you.tsx:193`); Khatm: `thisWeek(read rows)` "N of 7 days" (`khatm.tsx:50`); History "Days active" (period) | **three definitions** of a week's days (planned-of vs any-row vs reading-only) |
| Sessions | History (`history.tsx:267`), Weekly | | |
| Ratings / Solid share | `qualitySummary` (`lib/week-report`) | Weekly, Today This week | |
| Page equivalents read | `lib/pages` via `weekReport` | Weekly "page equivalents read" (`review.tsx:107`) | |
| Khatm % | `khatmPercent` (`lib/khatm`) | Khatm "N% complete" (`khatm.tsx:181`); You "N% read · M done" (`you.tsx:216`); Today khatm row (`today.tsx:217`) | "complete" vs "read" |
| Khatm pages / juz / days | `khatmPagesRead`, `khatmOutlook` | Khatm screen | |
| Khatms completed | `khatm.completed` | You tile "Khatm(s)" (reading-only) | |
| Day summary (N of M done, X min left, ring) | `dayRows` + `daySummary` (`lib/shown.ts:538,549`) | Today summary (`today.tsx:274`); social `todayOf` (`lib/social/summary.ts:173`) | |
| Planned workload | `plannedMinutes(plan).hifz` (`lib/shown.ts:606`) | Today "36 of 45 min", "N min above your M min a day" (`today.tsx:803,847`) | |
| Minutes needed | `minutesNeeded` via `planStatus` / `summarizePlan` (`lib/plan.ts:3263`) | Today pill (`minutesPill`) and minutes sheet "About N keeps everything / meets your date" (`today.tsx:652`); Goals "Needs N min a day" (`goals.tsx:397`); motive note (`motive-notes.tsx:84`); PlanPreview "About N min a day reaches the end." (`plan-summary.tsx:69`) | one function (good) |
| Average forecast minutes | `forecast` | Week ahead "About N min a day" (`week.tsx:106`); Today Week ahead (`today.tsx:1310`) | |
| Finish date / window | `summarizePlan`, `finishWindow` | Your plan preview; focus picker (`focus-picker.tsx:52`); onboarding summary; goals windows (`goals.tsx:55`) | |
| Goal counts and status | `goalCount`, `planStatus().goals` | Goals; Your plan rows (`planGoalValue`); You goal bar; Today Goals row (`goalsRowDetail`); Weekly Goals | |
| Lighter minutes | store `lighterMinutes` | Lighter sheet "About N min a day. Review only." | |
| Community: streak, noor this week, sections this month, days this week | server views (`friends_view_on`, `group_view_on`); phone sends `buildSummary`/`buildActivity` (`lib/social/summary.ts`) | boards (`BOARD_TITLE`), leaderboard, group | "Sections this month" = new sections, "Sections kept" = total |
| Friend's juz map, sections kept, juz complete, level | summary | friend, friend-juz | |
| Teacher figures (days 7/30, minutes 7, sections new) | `lib/social/report.ts` | class, class-report, student | rolling windows, unlike boards |

---

## 8. Business rules and data dependencies

| Rule module (`src/lib/`) | Rule | Screens and modules that depend on it |
|---|---|---|
| `plan.ts` | engine: build/rebuild, status, needed minutes, projection, upNext, outlook, Why | Today, recite, goals, plan, up-next, week, review, juz, mushaf, by-heart, onboarding, plan-preview, focus-picker, do-more, memorize-now, why-sheet |
| `agenda.ts` | skips, asides, Today only, `settleAgenda` | store, up-next, juz |
| `recitation.ts` | `applyRecitation`, `ayahAfter` | store (and rewind, forecast) |
| `order.ts` | learning order | store, plan, Today |
| `goals.ts`, `goal-words.ts` | goal counts, words | goals, plan, Today, review, week, juz, you, journey, recite, motive-notes |
| `heart.ts` | by heart | store, juz, heart-sheet |
| `focus.ts`, `motives.ts`, `guidance.ts` | levers | store, plan, focus-picker, motive-notes, asks |
| `pause.ts` | lighter days | store, plan, lighter-sheet |
| `extra.ts`, `today-only` | Do more, Today only | store, do-more, today-only |
| `log-session.ts` | logged sessions | store, log-session |
| `rewind.ts` | deleting entries | store, history |
| `memorized.ts` | edits | memorized, onboarding |
| `checks.ts`, `assigned.ts` | teacher checks, assignments | store, class, teacher-check, social |
| `khatm.ts`, `reading-session.ts`, `pages.ts` | reading | store, khatm, read, Today, you, week, history, settings, journey, onboarding |
| `game.ts`, `freeze.ts` | streak, level, awards, freezes | store, awards (all streak displays via store) |
| `schedule.ts`, `calendar.ts`, `travel.ts` | days as they were, weeks, time zones | store, history, review, Today, plan, onboarding |
| `week-report.ts`, `health.ts` | weekly figures, retention | review, history, Today, calendar |
| `shown.ts` | what Today/You may show | Today, you, review, history, week, khatm, journey, by-heart, recite, moments |
| `forecast.ts` | week ahead | Today, week, week-chart, motive-notes |
| `overview.ts`, `outline.ts`, `labels.ts` | counts and names | you, plan, Today, journey, juz, friend-juz; labels nearly everywhere |
| `backup.ts`, `backup-engine.ts` | backup document and `decide()` | store, `state/backup.tsx`, backup sheets/row |
| `mushaf-hifz.ts`, `mushaf-place.ts`, `marks.ts` | reader | mushaf, recite, journey, reciters, mushaf-settings, ayah-sheet, player-card |
| `reminders.ts`, `asks.ts` | reminders, asks | settings, reminders-sheet, asks, recite, read |
| `social/*` | everything social | Community and all social screens |

Cross-feature dependencies:

- Reading ↔ streak, freezes, Noor, level, awards: any log row (reading included) is a recited day (`streakFor` over log days). Reading never touches hifz progress or the plan.
- Travel (`travel_days`) ↔ streak and freezes: a skipped date is passed over (`setWithTravel`), and Weekly/History mark it "Time zone change".
- Days change (`schedule_history`) ↔ streak, freezes, Weekly planned days, Perfect week, attendance: effective tomorrow.
- Lighter days ↔ streak/freezes (passed over), Today (a third of the minutes, review only), Weekly (excused).
- Edits of what is memorized / quick fixes ↔ today's plan (rebuilt, done tasks frozen), goals (`settleGoals`), by heart (ended), awards (surah/juz counts move), sections kept.
- Deleting an entry ↔ progress, walk, long ayah, goals, by heart, khatm, freezes, streak, Weekly figures, social day figures (lowered up to 45 days back).
- Settings (minutes, days, order, goal) ↔ today's plan only while nothing is recited ("Applies from tomorrow.").
- Teacher checks ↔ strengths of memorized ayahs and today's pending tasks; no log row, no streak.
- Assignments ↔ learning order and review pulls; never in backup.
- Backup ↔ every settings key except local ones, the log with undo, progress, marks, khatm; restore replaces everything (`importAll`).
- Social summary ↔ overview, juzCounts, streak, noor, khatm position, `daySummary`; activity ↔ `newSectionsByDay`.
- Attendance (missed days) ↔ cycle length of today's plan only (`Agenda.attendance`).

---

## 9. Differences between docs and code noticed while mapping

- `docs/METRICS.md` §2.3 describes `weekGlance(...)` (`lib/shown.ts:506-539`) for Today's This week; no `weekGlance` exists now. Today uses `weekReport` (`today.tsx:299`). `CLAUDE.md` (Weekly insights paragraph) also names `weekGlance`.
- `CLAUDE.md` says the featured card's ⋯ holds "Not today, Why this?, Done it already?"; the code says "Skip for today", `whyTitle(task)`, "Mark as memorized/relearned/reviewed" (`today.tsx:1123-1127`).
- `docs/METRICS.md` §3.4 says the Streak week strip and month grid are Sunday-first (C6); `streak.tsx:83,124` now say Monday-first.
- `/focus` (Lock in) is described as reachable ("the pace learns only from Lock in", `settings.tsx:98`) but no navigation to it exists.

---

## Coverage matrix

Tested = automated tests found by grep that exercise the route's logic (there are no screen tests by design: `CLAUDE.md`). Inspected and Verified on device are for the audit to fill.

| Route / area | Inspected | Tested (automated) | Verified on device |
|---|---|---|---|
| Onboarding (setup) | — | `state/store.test.tsx` "setup and the first plan"; `lib/memorized.test.ts`; `lib/attendance.test.ts` | — |
| Today (`/`) | — | `lib/shown.test.ts`, `lib/agenda.test.ts`, `lib/extra.test.ts`, `lib/today-only.test.ts`, `lib/forecast.test.ts`, `lib/week-report.test.ts`, `lib/ux-findings.test.ts`, store skip/Do more/lighter | — |
| Recite (`/recite`) | — | `lib/recitation.test.ts`, `strength.test.ts`, `review-rules.test.ts`, `tiers.test.ts`, `rate-parts.test.ts`, `stopped.test.ts`, `moments.test.ts`, `asks.test.ts`, store "a recitation", "stopped early", "rating parts" | — |
| Lock in (`/focus`) | — | none (`lib/pace.test.ts` for pace samples) | — |
| Read (`/read`) | — | `lib/khatm.test.ts`, `reading-session.test.ts`, store "reading beside hifz" | — |
| Log a session | — | `lib/log-session.test.ts`, store "Log a session" | — |
| Juz (`/juz/[juz]`) | — | `lib/outline.test.ts`, `overview.test.ts`, store "quick entry", "set aside, goals and by heart", quick fix undo | — |
| What you've memorized | — | `lib/memorized.test.ts`, store "editMemorized" | — |
| Your plan | — | `lib/plan.test.ts`, `focus.test.ts`, `motives.test.ts`, `pause.test.ts`, `schedule.test.ts`, `order.test.ts`, `estimate*.test.ts`, store settings/schedule/order | — |
| Goals | — | `lib/goals.test.ts`, `goals-plan.test.ts`, `goal-words.test.ts`, store goals | — |
| Up next | — | `lib/order.test.ts`, store "Memorize next, Later" | — |
| By heart | — | `lib/heart.test.ts`, `focus-heart.test.ts`, store by heart | — |
| Khatm | — | `lib/khatm.test.ts` (incl. out of order), store "read a stretch … any order" | — |
| History | — | `lib/history.test.ts`, `history-search.test.ts`, `rewind.test.ts`, store "deleting an entry" | — |
| Weekly insights | — | `lib/week-report.test.ts`, `week-words.test.ts`, `health.test.ts`, store "weekly insights read the log" | — |
| Week ahead | — | `lib/forecast.test.ts`, `chart-scale.test.ts` | — |
| Streak / freezes | — | `lib/game.test.ts`, `freeze.test.ts`, `travel.test.ts`, `state/temporal.test.tsx`, store lighter/midnight/schedule | — |
| Awards / collection | — | `lib/game.test.ts`, `lib/tiers.test.ts` | — |
| You | — | `lib/shown.test.ts` ("You on the first day") | — |
| Settings | — | `lib/feedback.test.ts`, `appearance.test.ts`, `reminders.test.ts`, `pace.test.ts`, store start over | — |
| Account / delete | — | `lib/account.test.ts`, `integration/profiles.test.ts`, `server-functions.test.ts` | — |
| Backup / restore | — | `lib/backup.test.ts`, `backup-engine.test.ts`, `state/backup-restore.test.tsx`, `state/signed-in.test.tsx`, `integration/backup.test.ts`, `supabase/tests/backup_test.sql` | — |
| Mushaf, index, search, settings | — | `lib/qcf.test.ts`, `mushaf-hifz.test.ts`, `mushaf-search.test.ts`, `mushaf-place.test.ts`, `mushaf-shade.test.ts`, `marks.test.ts`, store "mushaf marks" | — |
| Player, reciters | — | `lib/ayah-player.test.ts`, `audio-reciters.test.ts`, `reciters.test.ts` | — |
| Surah info, tafsir, translation | — | `lib/tafsir.test.ts`, `translations.test.ts`, `translation-files.test.ts` | — |
| Community, friends, leaderboard, activity | — | `lib/social/*.test.ts`, `integration/friends.test.ts`, `sharing.test.ts`, SQL `social_test`, `activity_test`, `activity_devices_test` | — |
| Partner | — | `lib/social/partners.test.ts`, SQL `partners_test` | — |
| Groups, group khatm, announcements | — | `integration/groups.test.ts`, `khatm.test.ts`, `announcements.test.ts`, SQL `community_test`, `group_khatm_test` | — |
| Classes, assign, check, student, report | — | `integration/classes.test.ts`, `lib/checks.test.ts`, `lib/social/assignments.test.ts`, `report.test.ts`, store "teacher checks", SQL `class_week_test`, `class_pause_test` | — |
| Invites (`/join`, `/add`) | — | `lib/social/invite.test.ts` | — |
| Push and reminders | — | `lib/push.test.ts`, `push-register.test.ts`, `reminders.test.ts`, `integration/push.test.ts`, SQL `push_test` | — |
| Navigation guard, sheets | — | `lib/nav-guard.test.ts`, `sheet-gate.test.ts`, `menu.test.ts` | — |
| Words and design guards | — | `lib/voice.test.ts`, `terms.test.ts`, `ui-guard.test.ts`, `contrast.test.ts` | — |
