# Hudhud UX journey audit (2026-12-01)

How the screens **connect**: twelve end-to-end journeys, the taps and decisions each takes, and the friction between screens. Screen-level findings already in `docs/UI_AUDIT.md` (touch targets, roles, tokens, clipping, the P0s) are not repeated; where a journey runs into one, it is referenced as "UI_AUDIT".

## How this was done

- **Traced in code**, on branch `redesign/reference` at `b0292f7`: routes in `src/app`, Today (`src/components/today.tsx`), onboarding (`src/components/onboarding.tsx`), the recitation (`src/app/recite.tsx`), the store's actions (`src/state/store.tsx`) and every `router.push / replace / navigate / back` in the app (all of them were listed and followed).
- **Not seen on a device or simulator.** Nothing was tapped; tap counts are counted from the code's buttons and steps, assuming defaults and no optional detours. Animation, timing, the feel of transitions, VoiceOver and real data were not checked (see the last section).
- Severity as in `UI_AUDIT.md`: **P0** critical, **P1** major usability or consistency, **P2** refinement, **P3** optional.
- Owner decisions in `CLAUDE.md` were respected. Where a finding pulls against one, it says so ("**Owner tension**") instead of recommending against it.

## Summary

The core loop is short and well joined: a beginner reaches Today in **6 taps**, a task runs Today → Recite → rating → back with the next task replacing the finished one so Back always lands on Today (`recite.tsx:258`), and every engine state on Today has a rule in `shown.ts`. The friction is at the seams:

1. **Two celebrations for every task** (result sheet, then a full completion screen, then streak / level / freeze moments, each with its own Continue): 3–5 taps after the rating before the next task. (P1)
2. **A running timer is lost silently on Close** in Recite and Read, while Lock in asks first. (P1)
3. **Coming back after days away says only "Welcome back! Review first"**: the absence's facts the engine already has (days, new work held, the streak) are not said, and lighter days, the obvious help, are three levels deep. (P1)
4. **"Goal" means four things** on one screen, and **what you know has six names** across five entry points. (P1)
5. **A reading-only reciter who turns memorization on is told to "Mark what you know on the Quran tab"** and left there: no route to the editor. (P1)
6. A full hafiz needs **~38 taps** in setup (30 juz tiles one by one); there is no "All 30". (P1)

## Journeys

Notation: **T** = taps to finish the journey with defaults; screens in `code`.

### 1. First-time onboarding (launch → Today)

**Path** (`_layout.tsx` Gate → `onboarding.tsx` flow, lines 195–207):
`front` Start (1) → `goal` choose one of four (2) → Continue (3) → [`goalJuz` for "Memorize certain juz": juz tiles + Continue] → `memorized` "Nothing yet" (4) → [`strength` when something is known] → `schedule` Continue with defaults (5) → `building` (no tap) → `summary` "Commit to my plan" (6) → Today.

| Reciter | T | Decisions |
|---|---|---|
| Beginner, whole Quran | **6** | goal; (days, minutes accepted as defaults) |
| Certain juz | 7 + juz taps | goal; which juz |
| Hafiz, "Keep what I know" | **~38** (30 juz tiles + 2 ratings + 6) | goal; 30 juz; strength; last reviewed |
| Reading only | 6 (+ pace) | goal; pace; days |

**Friction**

- **P1 — No "all 30 juz" for a hafiz.** The picker's top level (`memorized-picker.tsx:197–242`) is By juz / By surah tiles and a Custom range link; Select all exists only inside one juz (line 414). The most experienced reciter does the longest setup. Custom range (1:1 to 114:6) is the only shortcut and is a link, not a choice.
- **P2 — The goal question has no preselected answer** (`onboarding.tsx:283–295`, Continue disabled until `goalChosen`). Fine for intent; noted because it is one of the 6 taps.
- **P2 — Rating words differ between setup and the recitation**: setup's "How well do you hold it?" offers **Strong / Shaky / Forgotten** (`memorized-picker.tsx:37–39`); every recitation offers **Solid / Shaky / Forgot** (`rating-tiles.tsx:13–15`). Same colours, same meaning, different words.
- **P2 — The summary's finish date** is a text button ("Adjust" / "Set a date" / "Change date", `onboarding.tsx:460`) opening a sheet titled "A finish date?"; in Your plan the same setting is the row "Finish date" with a sheet of year choices (`plan.tsx:218`). Two names, two looks.
- **P3 — Android back** walks the flow and skips `building` (`onboarding.tsx:215–231`); good. iOS has the on-screen arrow only (not seen).
- Already in UI_AUDIT: `building` advances by itself under Reduce Motion.

### 2. Establishing what is memorized

**Setup**: journey 1's `memorized` and `strength` steps.

**Later, "What you've memorized"** (`memorized.tsx`, two steps `pick` → `hold`, Apply asks natively with a summary, line 96). Entry points, each with its own name:

| From | Label | Code |
|---|---|---|
| Your plan | "What you’ve memorized" (value "N sections") | `plan.tsx:108` |
| Quran tab ⋯ | "Edit memorized" | `journey.tsx:94` |
| Juz path | "Edit this juz" | `juz/[juz].tsx:482` |
| Up next | "Check what you know" | `up-next.tsx:108`, `:71` |
| Today, empty day | "Add what you know" | `today.tsx:1202` |
| Onboarding | "What have you memorized?" | `onboarding.tsx:325` |

T from Today: gear (1) → Your plan (2) → What you’ve memorized (3) → picks → Continue → Apply → confirm = **6 + picks**. From the Quran tab: ⋯ → Edit memorized = 2 + picks + 3.

**Friction**

- **P1 — Reading-only → memorizing is a dead end.** Your plan's "Memorization: Off" opens a sheet "Add memorization — Mark what you know on the Quran tab." whose choices only set the goal and close (`plan.tsx:189–193`). Nothing opens the editor; the reciter must find the Quran tab, then ⋯, then "Edit memorized".
- **P2 — Six names for one place** (table above). The juz path and Up next open it pre-scrolled (`memorized.tsx:46`), which is good; the names should still be one.
- **P2 — Two-step editor with Continue then Apply then a native confirm**: three commits for one change. The confirm carries the summary (useful), so Continue could become the summary step's own button rather than a third gate.
- **P2 — "sections"** is the unit on Your plan's row ("12 sections") and in goals ("10 more sections"), but the picker says juz / surah / quarters / "Choose sections" and Recite says "Back to the passage" (`recite.tsx:345`). See terminology.

### 3. Creating and adjusting the plan

**Path**: Today gear (1) → Settings → Your plan (2) (also You gear → Settings → Your plan; Week "Manage plan", `week.tsx:225`; Today empty day "Change your plan"; motive notes). On Your plan (`plan.tsx`): minutes inline in `PlanPreview` (line 96); Days, Goal, Order, Finish date, Focus, Lighter days, What matters, Streak goal each open their own sheet (lines 142–249); What you’ve memorized, Up next, Goals, By heart push screens.

T to change minutes: **2 + 1**; days: 2 + sheet (toggle, Done) = **5**; finish date: 2 + 2 = **4**.

**Friction**

- **P1 — Four "goals" on one screen**: "Goal" (Memorize the Quran / certain juz / keep, line 103), "Goals" and "Add a goal" (dated goals, 127–128), "Streak goal" (136); a fifth on groups. A reciter cannot tell from the words that "Goal" decides the plan and "Goals" add deadlines.
- **P2 — Your plan is reached only through Settings** (two taps from Today or You), though it is the app's most consequential screen; Settings' row shows only the minutes (`settings.tsx:87`).
- **P2 — Owner tension: fewer sheets.** Your plan opens up to nine different sheets. Each is a light choice (fits DESIGN_STANDARDS §9), but the owner dislikes sheet overuse. Days, Finish date and Streak goal are small enough to be inline segmented rows; flagged, not recommended against the owner.
- **P3 — `when` message** ("From tomorrow" etc.) on most sheets is good feedback; the Streak goal sheet lacks it (line 229).

### 4. The first daily session (Today → task → recite → rate → back)

**Path** (`today.tsx:113` → `recite.tsx`):
Today card Start (1) → Recite `read` step: Begin (timer, 2) → Done (3) → `rate`: tile (4) → Check (5) → [`parts` on Shaky/Forgot over several stretches: picks + Save / All of it] → **result sheet** Continue (6) (`recite.tsx:480–487`, 661) → **completion screen** Continue (7) (`:300–310`) → [goal moment] → [level moment] → **streak moment** (first recitation of the day, 8) → [freeze moment] → [an ask, `lib/asks`] → next task (`router.replace`) or Today (`router.back`).

T: **8** for the day's first task (timer on), **6** for later ones, **7** with "Time my recitations" off on the first (Begin becomes Done, `recite.tsx:534–537`).

**Friction**

- **P1 — Two completion confirmations per task.** The result sheet ("Solid! +12 noor · Holding well.") and then the completion screen ("Recitation complete! +12 noor") say the same thing; both are Continue. With moments, 3–5 taps separate the rating from the next task. DESIGN_STANDARDS §17 (celebrate real progress) is met by one; §2 Efficiency is not met by two. Keep the full screen for the day's last task and for goal / level moments.
- **P1 — Close loses a running timer without asking.** At the `read` step Close is `router.back()` (`recite.tsx:345–346`); Read is the same (`read.tsx:185–186`). Lock in guards the same situation with `usePreventRemove` (`focus.tsx:197–198`). Swipe-back is off on both (`_layout.tsx:188–189`) so only the button loses it, but it loses it silently.
- **P2 — The rating is submitted with "Check"** (`recite.tsx:563`). It is a confirm, not a check; DESIGN_STANDARDS §7 asks for labels that say what happens ("Save", "Done").
- **P2 — "Done for now" vs "Continue"** on the result sheet (line 660) both lead to the completion screen; only the destination after it differs. The choice is made before the reciter has seen what comes next.
- **P2 — Timer words differ by place**: Recite "Begin" (`:535`), Read "Start" (`read.tsx:354`); Recite honours the "Time my recitations" setting, Read ignores it and offers "Skip timer" each time (`read.tsx:356`). The setting's name says "recitations", so reading is arguably outside it, but the two flows teach different habits.
- **P3 — The timer's note** after an untimed recitation (`showsTimerNote`) is shown once and remembered (`markTimerNoted`); good.

### 5. Memorizing new ayat

**Path**: Today "New ayahs" card Start (1) → Recite `read` step with Mushaf / Meaning control (`recite.tsx:376–392`), Listen (plays each ayah 3 times, `LISTEN_TIMES`, line 324), hold an ayah for its sheet; then either Begin → Done → rate (journey 4) or **Lock in** (`:542–546`, `router.replace` to `/focus`) → Begin → repetitions (sheet: −/+, Done) → Finish → `router.replace` back to Recite at the rating (`focus.tsx:229, 266`). From elsewhere: "Memorize now" in the quiet row (`ui/memorize-now.tsx:40`), Do more, Up next, a juz path's Start (`juz/[juz].tsx:282, 627`).

T: 6–8 as journey 4; with Lock in **~9 + repetitions**.

**Friction**

- **P2 — Lock in replaces Recite in the stack**, then replaces itself with Recite (`focus.tsx:229`): correct for Back, but a reciter who leaves Lock in early returns to a fresh Recite whose Meaning / scroll position are reset (state lives in the replaced screen). Not seen; inferred from `replace`.
- **P2 — The repetitions count is a sheet** opened from inside Lock in (`focus.tsx:324`). Owner tension (fewer sheets): a −/+ stepper inline on the start view would do.
- **P2 — The new work is named four ways**: card "New ayahs" (`task-look.ts:21`), chip / insights "New lines" (`shown.ts:144`), "Memorize now", onboarding "Memorize the Quran". Relearning is "Relearn" on the card (`task-look.ts:26`) and "Relearning" in `shown.ts:176`.
- **P3 — Forgot on new lines** says "Not yet. Back tomorrow to learn." (`recite.tsx:63`): clear and kind.

### 6. Reviewing recent memorization

Same path as journey 4 from the "Recent review" card. T: 6–8.

- **P2 — The result's "Back again soon" / "Back sooner"** (`recite.tsx:58–60`) gives no day, though `scheduleOf` / `passageOutlook` know it and the juz path shows it. The reciter who rated Shaky learns when it returns only by opening the juz path.
- **P3 — Young material** (memorized 7–30 days ago) appears in Recent review every 3 days by the owner's rule; nothing in Recent's card or Why says why a passage reappeared. `whyOf` covers it behind ⋯ → Why this? (2 taps). Fine as designed.

### 7. Reviewing older memorization (the walk), Shaky and Forgot

**Path**: Today "Old review" card → as journey 4. Shaky / Forgot over several stretches opens the `parts` step ("All of it" or pick the parts, then Save, `recite.tsx:555–559`). After Forgot, the passage comes back sooner (repair / rescue the next days, by the engine), "Noted. Back sooner. It gets easier."

T: 6–8, +1–3 for parts.

- **P1 — What Forgot changed is not said.** The engine's next steps (relearning first, rescue tomorrow, new work possibly held) are visible only as tomorrow's plan. One line on the result ("Back on Thursday, before new lines") would close the loop. Copy rule: one short line, so it fits the owner's style.
- **P2 — Back from the `parts` step** reads "Back to the rating", from `rate` "Back to the passage" (`recite.tsx:345`): the top-left button changes meaning by step (Close vs Back). Useful, but the icon should change with it (not seen).
- **P2 — "Skip everything?"** (`recite.tsx:601`) says "Nothing recited today counts as a missed day": the word "missed" is the one UI_AUDIT P2 asks to retire (§17, no shame).

### 8. Reading the Quran

**Path**: Quran tab (`journey.tsx`): Show Surah / Juz / Saved / Marked → a surah row opens `/mushaf` (1 tap); **a juz row opens the juz path when memorizing, the mushaf when reading only** (`journey.tsx:77`); Continue reading opens the last page (`:150`). In the reader (`mushaf.tsx`): the title pill opens `/mushaf-index` (`:390`), **"Menu" (list icon) leaves to the Quran tab** (`:382`, `router.navigate('/journey')`), gear → Mushaf settings (`:410`), magnifier → Search (`:445`); hold an ayah → ayah sheet (tafsir, play, log, recite today's task, `:557–584`); player bar plays from the page to the end of the Quran (`:440`); reciter from the player (`player-card.tsx:44`) or Mushaf settings (`mushaf-settings.tsx:89`).

T: open a surah **2** (tab + row); search to a result **4** (tab, row, magnifier, result + typing).

- **P2 — Two index buttons, two destinations.** The title pill opens the in-reader index; "Menu" leaves the reader for the Quran tab, which is also an index. Same intent, different places, and "Menu" is not a menu.
- **P2 — Index and search results `replace` into a new reader** (`mushaf-index.tsx:43`, `mushaf-search.tsx:94`): the stack becomes reader → reader → …; with swipe-back off (`_layout.tsx:193`) the reciter leaves through "Menu". Each jump stacks another reader (memory: CRASH_HUNT). Prefer setting the page on the existing reader (`router.navigate` with params / `dismissTo`).
- **P2 — The juz row behaves differently by mode** (above); the same tap in the same list opens a plan view or the mushaf.
- **P2 — Mushaf settings are reachable only from the reader's gear**; app Settings has no row for them (`settings.tsx:84–109`). Reciter, translation and theme are therefore undiscoverable from Settings.
- **P3 — Reading in the mushaf records nothing** (by design). Not a problem in itself; see journey 9.

### 9. Starting and completing a khatm

**Start**: Today's reader / empty page "Start a khatm" (`today.tsx:1234, 1253`), Settings "Reading" (`settings.tsx:88`), You "Begin a khatm" (`you.tsx:198`) → `/khatm` → "Start a Khatm" (`khatm.tsx:118`) → pace sheet → **"Start a Khatm" again** (`:85`). T **3**.

**Daily portion**: Today reading page Start (1) → `/read`: Start timer (2) → Done (3) → stop tile "At …" (4) → Save (5) → moments (streak etc., +1–3) → back. "I stopped earlier / I read further" open a picker sheet (`read.tsx:266–272, 378`). Completion: `KhatmMoment` (`read.tsx:156`).

- **P1 — Reading in the mushaf is not reading for the khatm.** Khatm's header and Read both offer "Open the mushaf" (`khatm.tsx:70`, `read.tsx:191`); pages turned there record nothing, and the reciter must return to Read and say where they stopped. Nothing in the reader says so, and the khatm's "Where you are" row opens the reader too (`khatm.tsx:213`). Either a "Log where I stopped" action in the reader while a khatm runs, or one line in the reader's khatm context.
- **P2 — One action, four labels**: "Start a khatm", "Start a Khatm", "Begin a khatm", "Read it through" (onboarding), and the Settings row is "Reading". Capitalisation of Khatm varies.
- **P2 — The pace sheet's button repeats the screen's button** ("Start a Khatm" twice). The second should say what it does with the chosen pace ("Start at 1 juz a day").
- **P3 — Read's stop step names the end of today's portion "At <ref>"**: good, one tap in the common case.

### 10. Coming back after several days

**What happens** (`lib/away.ts`, `today.tsx:261–328`, `shown.ts:381`): after ≥3 active days without a recitation (`AWAY_MISSED_DAYS`), Today's first page greets "Welcome back!" or "Welcome back! Review first"; the focus line "Welcome back · review first" can lead to the review task. The plan itself puts late review first and may hold new work (`newHeld`). The streak has ended unless freezes covered it.

T to start: **1** (the card's Start), which is right.

- **P1 — The facts are computed but not said.** `Away` carries `days`, `missedDays`, `pausedDays`, `newHeld` (`away.ts:25–36`); Today uses only `reviewFirst`. The reciter is not told that new lines are paused until review catches up, nor for how long, nor what happened to the streak (they find out on the streak pill). DESIGN_STANDARDS §17 asks to welcome back without guilt: a plain fact line ("New lines resume once review is caught up") is not guilt.
- **P1 — Lighter days are three levels away exactly when they help most.** Starting them: Today gear → Your plan → Lighter days (`plan.tsx:133`); Today shows the Lighter pill only once a pause is active (`today.tsx:361`). The overloaded pill offers minutes, not lighter days (`:364–375`).
- **P2 — The overloaded pill and the welcome can show together** with two different asks (more minutes vs review first). Order them: after an absence, the welcome wins and the minutes ask waits a day.
- Not verified: how a long absence (e.g. 30 days) looks with many late passages; `/dev/today?away=…` exists for it.

### 11. Adjusting goals and deadlines

**Add**: Your plan "Add a goal" (or Goals screen "Add a goal", You goal pill → `/goals`, a juz path's goal button `juz/[juz].tsx:329`, Today's focus line → a goal) → one sheet that steps: what (A surah / A juz / An amount, `goals.tsx:160–162`) → pick → date with "− 1 week / + 1 week" (`:175–179`) → save. T from Today: gear, Your plan, Add a goal, kind, item, date taps, save = **~7 + date taps**.

**Change**: Goals → a goal → sheet: Move the date / Remove goal (confirm, `:298–329`).

- **P2 — The date is set only a week at a time** (`goals.tsx:175–179`; `repeat` allows holding). A goal a year out is ~50 presses or a long hold; offer a few presets ("3 months", "6 months", "1 year") beside the stepper. (No Hijri presets: owner's decision, kept.)
- **P2 — "Goal" vs "Goals"** (journey 3).
- **P3 — Goals live under Your plan and on You** (the goal pill): two homes, both push the same `/goals`; acceptable.

### 12. Notifications and preferences

**Where things live**:

| Preference | Place | T from Today |
|---|---|---|
| Reminders (on, time, streak reminder, test) | Settings → sheet (`reminders-sheet.tsx`) | 2 + |
| Appearance (reloads the app by design) | Settings → sheet | 2 + 1 |
| Sounds, Haptics | Settings switches | 2 |
| Time my recitations | Settings switch | 2 |
| Your pace | Settings → sheet | 2 + |
| Mushaf: theme, translation, reciter, speed | Reader gear only | Quran tab, row, gear = 3 |
| Lighter days, minutes, days | Your plan | 3 |

- **P2 — Two settings homes with no bridge** (journey 8). Settings has no "Mushaf" row; Mushaf settings has no link back.
- **P2 — Reminders are never offered** in setup (owner's decision: setup asks no reminders) and only offered later through `lib/asks.ts`; denied permission shows "Open Settings" (`reminders-sheet.tsx:64–69`), good. UI_AUDIT already notes `asks.tsx:141` swallows a denial.
- **P3 — "Time my recitations"** is a global switch whose effect (Begin vs Done) is invisible until the next recitation; one caption ("Begin starts a timer") would explain it.

## Cross-journey issues

### Terminology: every user-facing name for one concept

| Concept | Names in the app | Where |
|---|---|---|
| A ruku' (the unit of work) | section(s), passage, stretch (code), "Choose sections", quarters, pages | `plan.tsx:108`, `goals.tsx:162, 251`, `friend.tsx:95` "Sections kept", `recite.tsx:345` "the passage", `memorized-picker.tsx:107` |
| What is memorized | What you’ve memorized, Edit memorized, Edit this juz, Check what you know, Add what you know, Kept / "kept" | journey 2 table; You / friend "kept" |
| New work | New ayahs, New lines, New, Memorize now, Memorize | `task-look.ts:21`, `shown.ts:144`, `memorize-now.tsx` |
| Relearning | Relearn, Relearning | `task-look.ts:26`, `shown.ts:176` |
| Review kinds | Recent review, Old review (colour token "blue", indigo), Rescue, "Back early" | `task-look.ts:22–24, 105` |
| Ratings | Solid / Shaky / Forgot (recite); Strong / Shaky / Forgotten (setup); result titles Solid! / Kept. / Noted. / Not yet. | `rating-tiles.tsx:13–15`, `memorized-picker.tsx:37–39`, `recite.tsx:57–63` |
| Reward points | noor (lowercase, result sheets), Noor, Total Noor | `recite.tsx:652`, `you.tsx:122, 132`, `history.tsx:218` |
| Goal | Goal (plan aim), Goals (dated), Add a goal, Streak goal, group goal | `plan.tsx:103–136`, `group-settings.tsx` |
| Khatm | Reading, khatm, Khatm, Start a khatm / Start a Khatm / Begin a khatm, Read it through | journey 9 |
| Timer start | Begin (recite, Lock in), Start (read) | `recite.tsx:535`, `focus.tsx:321`, `read.tsx:354` |
| Lighter days | Lighter days, Lighter day, "New paused", Halved | `lighter-sheet.tsx`, `task-look.ts:108–109` |
| Not recited on a planned day | "missed" (skip sheet), neutral word in calendars (`shown.ts:146–148`) | `recite.tsx:601` |
| Index | Index (title pill), Menu, Quran tab | `mushaf.tsx:382–390` |

### Navigation model

- **Good**: Recite replaces itself with the next task, so Back always lands on Today (`recite.tsx:258`); Lock in returns by `replace`; tasks deep-link by id (`/recite?task=`); dangerous exits from Lock in are guarded.
- **Inconsistent**: only Lock in guards a running session (journey 4); the reader stacks itself on index and search (journey 8); Your plan sits under Settings while the plan's minutes nag sits on Today; mushaf settings have no Settings row; `router.navigate('/you')` from Today's "See set aside" (`today.tsx:1206`) lands on a tab without saying where set-aside material is on it.
- **Modals**: reciters, surah info and tafsir are modal (`_layout.tsx:196–199`); everything else pushes. Consistent with "complex flows on screens, light choices in sheets".

### Feedback gaps

- Shaky / Forgot never say when the passage returns (journeys 6–7).
- An absence's consequences are computed but not shown (journey 10).
- Reading in the mushaf during a khatm gives no hint it is not recorded (journey 9).
- Applying a "What you've memorized" edit: confirmed natively; afterwards Today replans, but nothing on Today says the plan changed (not verified on device).

## Recommendations (prioritised, each with acceptance criteria)

| # | Sev | Recommendation | Acceptance criteria |
|---|---|---|---|
| 1 | P1 | One completion per task: fold the result sheet into the completion screen, or skip the completion screen for any task that is not the day's last and meets no goal / level. | From rating a non-last task to the next task's screen: **≤ 2 taps** (Check, Continue). The day's last task still gets its full screen. Noor is shown **once** per task. |
| 2 | P1 | Guard a running timer in Recite and Read like Lock in. | Close, Android back, or any exit while the timer is running or paused with time > 0 **asks once** ("Stop and lose 3 min?" / Keep going). Exits at 0 s never ask. Store test or component check for both screens. |
| 3 | P1 | Say what an absence changed. | After ≥ 3 missed active days, Today's first page shows **one line** naming the change (review first; new lines held until caught up; streak ended or kept by freezes) and **one primary action** (Start the first review). Uses `Away` fields only; no "missed"; added to `/dev/today` with a 7-day and a 30-day state. |
| 4 | P1 | Offer lighter days where they help. | When `away` or `overloaded` holds, the pill's sheet (or the welcome's ⋯) offers "Lighter days" in **≤ 2 taps from Today**. Owner check: fewer sheets — reuse the existing minutes sheet, not a new one. |
| 5 | P1 | One name per concept. | A glossary in `docs/DESIGN.md` names each row of the terminology table once; a test (like `split.test.ts`) scans `src/app`, `src/components`, `src/ui` for the retired names (e.g. "Strong", "Forgotten" as ratings, "Begin a khatm", lowercase "noor" in titles). Ratings read Solid / Shaky / Forgot everywhere. |
| 6 | P1 | Rename the plan's aim. | Your plan has **at most one row whose label contains "goal"** for dated goals; the aim becomes e.g. "Aim" or "What you're working toward" (owner wording). Streak goal → "Streak target". |
| 7 | P1 | Route reading-only → memorizing into the editor. | Choosing a goal in "Add memorization" opens What you've memorized directly; **≤ 3 taps** from Your plan to the picker; the sheet line no longer points elsewhere. |
| 8 | P1 | "All 30" in the picker for a hafiz. | Setup reaches Today with the whole Quran known in **≤ 10 taps** (Start, Keep, Continue, All, Continue, All of it Strong, review, Continue, Continue, Commit). Undo available after All, as for Clear all. |
| 9 | P1 | Tell khatm readers the mushaf does not record. | While a khatm is running and the reader is opened from Khatm or Read, the reader offers **"Log where I stopped"** (opens Read's stop step at the current page) or states it in one line. Reading pages without logging never moves the khatm (unchanged). |
| 10 | P2 | Say when a Shaky / Forgot passage returns. | The result line names a day from `scheduleOf` ("Back Thursday") for review ratings; no date appears that differs from the juz path's outlook (shared function, tested). |
| 11 | P2 | Rename "Check" on the rating step. | The rating's confirm reads "Save" (or "Done"); no other button in the recitation reads "Check". |
| 12 | P2 | One index from the reader; no stacked readers. | The reader has one index affordance; index / search results set the page on the existing reader; after 10 searches the stack depth is unchanged (assert in a dev bench). |
| 13 | P2 | A Mushaf row in Settings. | Settings lists "Mushaf" opening the same screen as the reader gear; **every** preference is reachable from Settings in ≤ 3 taps. |
| 14 | P2 | Faster goal dates. | A goal one year out takes **≤ 3 taps** after choosing the item (presets beside the stepper). |
| 15 | P2 | One timer vocabulary. | Recite, Lock in and Read all start the timer with the same word; "Time my recitations" either covers Read or Settings says it does not. |
| 16 | P2 | Fewer sheets on Your plan (owner tension). | Only if the owner agrees: Days and Finish date become inline rows; sheet count on Your plan ≤ 5. |
| 17 | P2 | Retire "missed" from the skip sheet. | The skip confirmation uses the same neutral word as calendars (`shown.ts`); no user-facing "missed". |
| 18 | P3 | Every destructive action offers Undo or confirmation. | Already true for Start over, goal removal, entry deletion, skip (Undo); keep it a checklist item: a grep for `danger` / `tone="danger"` rows each maps to an Alert or Undo. |

## What could not be verified

- **Nothing was tapped or seen running.** Tap counts, transitions, the feel of moments and sheets, scroll positions after `replace`, and whether a back arrow's icon changes with its label are inferred from code. The simulator (iPhone 17 Pro, Expo Go) was not used; no screenshots were taken. Small and large phones, light and dark, Dynamic Type and VoiceOver were not checked for any journey.
- Real-data journeys: long absences (30+ days), a full hafiz's setup timing, goals near deadlines, a khatm's completion moment, teacher checks and assignments (need an account) were not run.
- Lock in's repetitions interaction (tap-to-count or automatic) was read only at the level of its buttons.
- Social journeys (friends, groups, classes) were out of scope.
- Another agent is editing engine files concurrently; line numbers are as of `b0292f7` plus the working tree at the time of reading.

## Fixed (2026-12-01)

| # | What changed | Where |
|---|---|---|
| 1 | One completion step: the result sheet is the task's confirmation; the completion screen only for the day's last task (noor then said there, not on the sheet); goal / level / streak / freeze moments only when they happened. Rating → next task: Save, Continue (**2 taps**). | `lib/moments.ts` (+ test), `app/recite.tsx` |
| 2 | A timer holding time asks before any exit ("Stop and lose 3 min?" / Keep going); 0 s or after saving never asks. | `components/timer-guard.ts`, `lib/clock.ts` `holdsTime` / `leaveTimerWords` (+ test), `recite.tsx`, `read.tsx` |
| 3 | The welcome back says what changed ("Welcome back! Review first, then new lines. New streak today.") from `Away` only; no "missed". `/dev/today?away=week` and `away=month`. The card's Start stays the one primary action. | `lib/away.ts` `awayLine` (+ `away.test.ts`), `today.tsx`, `today-fixtures.ts`, `dev/today.tsx` |
| 4 | Lighter days from Today: a "Lighter days?" pill after an absence (1 tap), and a Lighter days button in the minutes sheet when overloaded (2 taps). The minutes pill waits while the welcome shows (P2 #162). | `today.tsx` |
| 5 | One name per concept: ratings Solid / Shaky / Forgot everywhere (setup, editor, juz path, edit summaries); every entry to the editor reads "What you’ve memorized"; Your plan's "Goal" → "Aim", "Streak goal" → "Streak target" (streak screen, celebration); "Start a khatm" only; "N sections slipping". Glossary in `docs/DESIGN.md`; `lib/terms.test.ts` scans for retired names. | `memorized-picker.tsx`, `lib/memorized.ts`, `juz/[juz].tsx`, `plan.tsx`, `streak.tsx`, `streak-celebration.tsx`, `up-next.tsx`, `journey.tsx`, `today.tsx`, `khatm.tsx`, `you.tsx`, `lib/shown.ts` |
| 7 | "Add memorization" goes straight on to What you’ve memorized (Your plan → row → choice: 2 taps). | `plan.tsx` |
| 8 | "All 30 juz" at the top of the juz grid, with Undo, in setup and the editor. | `memorized-picker.tsx`, `onboarding.tsx`, `memorized.tsx` |
| 11 | The rating's confirm reads "Save". | `recite.tsx` |
| 17 | The skip-everything sheet no longer says "missed". | `recite.tsx` |

Seen on iPhone 17 Pro, dark: `/dev/today?state=plan&away=month`, `/dev/recite?state=note`. Not seen: smallest phone, light mode, the timer alert, the lighter sheet opening from the pill, the All 30 button, Android back.

Fixed later the same day: 13 (a Mushaf row in Settings) and 15 (Read's timer starts with "Begin"); 14 was already met by the goal sheet's presets, and 9 by the reader's own "log reading".

Fixed after 1.0.15: 10 (below Solid, the result line names the day from the plan's outlook, "Back around Thursday."; nothing is promised for what is due now: `lib/shown.ts` `returnLine`) and 12's stacking (the index and search hand the place to the open reader and go back: `lib/mushaf-place.ts` `choosePlace` / `takePlace`; seen on the iPhone SE with a timed choice, page 50 to 400, one reader). The reader still has two index buttons.

Still open: 6's aim wording is a placeholder for the owner ("Aim"); the second index button (12), 16, the new-work and relearning names (journey 5), "Done for now" vs Continue (P2), Read's timer words (15).
