# Quality backlog

One row per root cause, from every audit (`.claude/skills/hudhud-audit`). Severity: P0 data loss or corruption, P1 wrong
behaviour or a broken journey, P2 usability / accessibility / consistency, P3 polish and copy. Kind: Defect (confirmed),
Suspected, Recommendation, Decision (the owner's). Status: open, fixed (commit), won't fix (why), decided.

Every fixed defect names the regression test that now guards it.

| Id | Feature | Sev | Kind | Finding | Fix | Regression test | Status |
|---|---|---|---|---|---|---|---|
| Q-001 | Schedule / streak | P1 | Defect | A set day turned off before reciting shows today as rest, then judges it missed tomorrow (streak breaks or a freeze is spent); History, freezes, attendance, away follow the history. `withDays` takes effect tomorrow while `daysShown` reads today from current settings. | Decision D1 picks the rule; then one rule in `withDays` and `daysShown` | store case: today made rest before reciting keeps the streak tomorrow | fixed (00bda27) |
| Q-002 | Plan figures | P2 | Defect | Screens run the engine at their own instant/outlook: Weekly insights goals (raw now, no outlook) disagree with Goals/Today; Your plan `minimumMinutes` vs Today's needed minutes differ by time of day. | Weekly uses the store's goals; one exported day start for plan-preview, focus-picker, goals | guard: no `planStatus(` in screens; summarizePlan.minimumMinutes = planStatus.neededMinutes at day start | fixed (00bda27) |
| Q-003 | Today finished card | P2 | Defect | `dayFacts` "New ayahs" counts by task rating: 0 for a parts-rated task, forgotten ayahs as new in a logged stretch; weekReport counts per ayah. | Count per ayah as weekReport does | shown.test: parts-rated task equals weekReport | fixed (00bda27) |
| Q-004 | Friends | P2 | Decision | A friend's streak shows the last uploaded value forever and ranks on the Streak board. | D2 | decode/hub: 3-day-old summary has no ranked streak | fixed (a8c36e3) |
| Q-005 | Social | P3 | Decision | New sections on a past day can change after an edit (`untouched` reads state now). | D3 | new-sections: edit after R never changes R | open (D3) |
| Q-006 | Streak screen | P3 | Defect | A date skipped by travel is called a rest day on Streak; History/Weekly say "Time zone change". | pass travel to streak.tsx | — (screen) | fixed (118543d) |
| Q-007 | Friends | P3 | Defect | Friend's level `floor(noor/500)+1` duplicates `levelFor`. | use `levelFor` | decode test | fixed (a8c36e3) |
| Q-008 | Docs | P3 | Defect | METRICS §2.3/§3.2/C1/C2 still describe weekGlance/weekReflection; §3.4 says Streak is Sunday-first (code Monday-first); AUDIT #10/#17 contradict #29/#31; CLAUDE.md featured-card ⋯ words outdated. | update docs | — | fixed (096026c) |
| Q-009 | Reading session | P3 | Suspected | A reading session in progress survives Start over and a restore and could be saved into another khatm. | clear it in startOver/restore | store case | open |
| Q-010 | Accessibility | P1 | Defect | Errors and results shown with live regions / role alert are never announced on iOS (sign-in, onboarding save, account, backup sheets, goals pace, memorized apply, focus). | `Notice` or `useAnnounce`; ratchet in ui-guard | ui-guard: liveRegion requires announce | fixed (4c7d268) |
| Q-011 | Accessibility | P2 | Defect | VoiceOver labels carry U+2060/NBSP (Up next rows, memorized picker pages, juz dock); seen on device. | `spokenText` inside ListRow/Row/PressCard; picker; dock label | labels.test + source scan | fixed (8764423) |
| Q-012 | Accessibility | P2 | Defect | Spoken counts without plural or unit ("1 minutes", "1 days", "7 above your minutes a day", "reading about 12 more"); "?." joins. | `counted(n, unit)` and `joinSpoken` in lib/labels | voice.test scan | fixed (8764423 (partial: social report.ts)) |
| Q-013 | Accessibility | P2 | Defect | Tab bar has tabs but no `tablist` container. | role on the bar | — | fixed (0bc9541) |
| Q-014 | Accessibility | P2 | Defect | Empty Checkbox edge `faint` is 2.1–2.7:1 (< 3:1). | `muted` edge | — | fixed (0bc9541) |
| Q-015 | Accessibility | P2 | Defect | Juz screen's Undo disappears after 6 s (timing, Reduce Motion). | keep until next action | — | fixed (8764423) |
| Q-016 | Accessibility | P2 | Suspected | Recite result relies on role alert, nothing announced; Settings rows cut label and value to one line at large text. | useAnnounce; wrap above STACK_SCALE | device check | fixed (4c7d268, 0bc9541) |
| Q-017 | Copy | P2 | Recommendation | ~30 accessibility hints restate their row; hints inside labels. | remove / move to hint | — | fixed (1b57939) |
| Q-018 | Copy | P2 | Recommendation | Wordy layers: recite rating step (2 lines), Week ahead captions, Weekly retention explanation, plan-summary details restating rows, Today Week ahead caption, You khatm banner, khatm header, community lines (full list in the copy report). | apply the copywriter's before/after strings | voice/terms tests | fixed (118543d) |
| Q-019 | Copy | P3 | Defect | "noor" lower case in 11 places; three error shapes; "Open in Mushaf"; "daily minutes"; "Schedule"; "Juz’"; "Discard changes?" drift; "Skip everything?" duplicated. | one sweep; terms/voice tests | terms.test, voice.test | fixed (118543d) |
| Q-020 | Terminology | P2 | Decision | Retention says Strong/Developing/Needs attention; Why sheet and Week ahead say Solid/Shaky/Slipping. | D4 | terms.test | fixed (118543d (D4)) |
| Q-021 | Terminology | P2 | Decision | Awards screen is Achievements / Milestones / Badges; "milestone" also means a friend's feed item. | D5 | terms.test | fixed (118543d (D5)) |
| Q-022 | You tab | P2 | Decision | One figure three times as "Sections kept" and "sections memorized". | D7 | — | fixed (118543d (D7)) |
| Q-023 | Navigation | P2 | Decision | `/focus` (Lock in) cannot be reached in the app, yet Settings says pace learns only from it. | D10 | — | fixed (e8fc622 (D10)) |
| Q-024 | Tests / gates | P1 | Defect | test:sql exited 0 on failure; releases did not run test:long. | fixed | — | fixed (e24ac27) |
| Q-025 | Tests | P1 | Defect | 12 store actions have no store case (retry, dismissPaceHint, dismissGuidance, setFocus, markParts, asideWarning, answerHeartSuggestion, markAsked, setAssigned, setReadingPace, setAppearance, setFeedback). | add cases | store.test.tsx | fixed (eead631) |
| Q-026 | Tests | P2 | Defect | Two tests asserted nothing (push-register failing ask, store pace). | fixed | — | fixed (e24ac27) |
| Q-027 | Tests | P2 | Defect | No direct tests for overloaded shares (H1), attendance reaching the plan (M2), inputs never mutated. | unit tests | engine tests | fixed (10fe239) |
| Q-028 | Dev benches | P2 | Defect | `/dev/goals` and `/dev/recite` write the real store (bench spreads real actions). | stub every writer in benches | — | fixed (0bfcbd4) |
| Q-029 | E2E | P2 | Defect | Flows need an onboarded device; open-project waits only for the tab bar. | accept onboarding or document precondition | e2e | fixed (603ddcb) |
| Q-030 | Consistency | P2 | Recommendation | "This week" means three things (Today/Weekly planned days, You days active, Khatm reading days); You's strip opens History, its link Weekly. | align You with weekReport | — | open |
| Q-031 | Consistency | P2 | Recommendation | Logging a session: 9 entry points, 7 wordings, two code paths (juz screen's own sheet). | — (await consistency pass) | — | open |
| Q-032 | Consistency | P3 | Defect | Freezes "held" vs "left"; "Bring back" for skip and aside; "Take a break" for set aside; streak target three titles. | glossary | terms.test | fixed (118543d) |
| Q-033 | Code | P3 | Recommendation | `ui/beads.tsx` unused; STACK_SCALE copied in three files; recite's own `unbroken`; focus.tsx re-implements useReducedMotion. | remove / share | — | open |
| Q-034 | Mushaf | P1 | Defect | "Mark as memorized" from the mushaf has no catch: a failed save is silent; success plays the recitation sound and puts Undo in a system alert (juz screen: feel.commit, inline Undo, error line). | same pattern as juz (shared result line A) | — | fixed (276eb16) |
| Q-035 | Logging | P2 | Defect | Logging has four confirmations, three wordings, two field sets (log-session sheet; juz rating sheet; juz Read today one tap; mushaf Read to here sound only, silent on failure). | one result line A, feel.error on every failure | — | open |
| Q-036 | Tasks | P2 | Defect | The same task row differs: Today Up next (KindTile, kind as title, opens the sheet) vs Week ahead (art, place as title, starts recite); rows print the stored title, so a plan saved before the rename shows "Al-Baqara" beside the sheet's "Al-Baqarah". | one TaskRow; names from ranges via labels.ts | — | fixed (473a39c) |
| Q-037 | Skip | P2 | Defect | Skipping from Recite gives no Undo or announcement, ignores failure, says "Skip for today" on an extra and a bare "Why this?"; "Skip everything?" sheet exists three times. | one skipFlow for Today and Recite | — | fixed (473a39c) |
| Q-038 | Undo | P2 | Recommendation | Undo after a change looks different in four places; Today's minutes "Use N min" has no Undo (Goals' has). | Notice with an Undo action (A) | — | fixed (473a39c) |
| Q-039 | Steppers | P2 | Recommendation | Six stepper implementations; "Use N min" in three button kinds and two labels. | one Stepper in ui/controls (B) | — | open |
| Q-040 | Progress | P2 | Recommendation | Progress and ProgressBar both used for goals; You and the Quran tab draw their own rings beside ProgressRing. | one bar, one ring (C) | — | open |
| Q-041 | Empty states | P2 | Recommendation | Hifz screens hand-build empty text (By heart, History, Learning order, Week, mushaf search, reciters) instead of EmptyState. | EmptyState | — | open |
| Q-042 | History sheet | P2 | Defect | History's session sheet is a second layout for a subject; Delete row shows a chevron but only alerts (no acts); a null deleteEntry is silent; Alert.alert instead of confirm(). | task sheet heading pattern; destructive implies acts (E); feel.error on null | — | fixed (6a16230 (sheet layout not reworked)) |
| Q-043 | Mushaf links | P3 | Defect | "Open in mushaf" marks the ayah from History and the player but not from the task sheet, Recite or the juz screen. | pass active everywhere | — | fixed (0745b03) |
| Q-044 | Headers | P3 | Recommendation | Khatm builds its own header and rows; You's pills are hand-built Pressables; page refs and Noor formatted per call site; 19 direct Alert.alert confirmations. | NavBar, ListRow, Button; pageLine helper; confirm() | — | open |
| Q-045 | Setup / minutes | P1 | Defect | Setup's summary hides the shortfall (PlanPreview path mode drops row details) and Today opens with a coral "Needs 35 min"; its sheet says "keeps everything" when the shortfall is new work; the reason vanishes once something is recited. | one PlanPreview row source with detail for setup, Your plan and the minutes sheet; minutesPill words follow plan-summary's reason | shown.test: one sentence for both | fixed (d4b18c5) |
| Q-046 | First recitation | P2 | Recommendation | Five screens after a first-day Save (result, Done for today, streak, two asks); "complete" said four times. | fold Done for today into the result when it is the last task; no asks on the first recited day | asks.test | open |
| Q-047 | Week ahead page | P2 | Defect | Raised surfaces vanished in light mode (no hairline). | fixed | — | fixed (ec243ba, audit/fix-data) |
| Q-048 | Recite | P2 | Defect | On the SE the rating step hides Forgot under the footer (112-pt Hudhud, kicker, title, subtitle); at large text only Solid shows; an empty placeholder under the result sheet. | Hudhud by a share of height with a cap or dropped at compact/large; collapse placeholder | — | fixed (6fc442d) |
| Q-049 | You | P2 | Defect | Cards inside cards (Your Quran, Achievements), eight bordered cards, an eyebrow over Level. | inner fills off; Badges as a grouped list; no eyebrow | — | fixed (c35c572 (Badges not a grouped list)) |
| Q-050 | Lists | P2 | Recommendation | Settings, Your plan, Account use flat ui/rows (no groups; values cut mid-word on the SE: "39 sectio…"); others use GroupedList. Your plan is 12–13 flat rows with near-duplicate labels. | move to GroupedList with headers; retire rows.tsx; hide learning rows when nothing is left | — | open |
| Q-051 | Tab roots | P2 | Defect | Tab titles differ (display on Today/You, title on Quran/Community); Settings button bare vs ringed. | one tab-root header | — | open |
| Q-052 | Community | P2 | Defect | Several filled primary buttons at once (Apply plus Accept on each request). | Accept as outline/small | — | open |
| Q-053 | Mushaf | P2 | Recommendation | First open stacks four floating layers over the page; the ayah sheet covers the held ayah. | hint once, never over text; keep the held ayah in view | — | open |
| Q-054 | Setup picker | P2 | Recommendation | Each short surah takes 4 actions; a juz cannot be ticked whole; the keyboard covers Continue after the sheet; per-part rating names "Juz 1, part". | whole toggle on rows; dismiss keyboard; titleOfRanges labels | — | open |
| Q-055 | Hudhud line | P2 | Defect | First-day line "16 sections from Juz 1 complete" for a student who marked only Al-Fatihah; points away from the learning order. | say it only when few are left, prefer the juz in the order | shown.test | open |
| Q-056 | Hafiz | P2 | Suspected | Marking all 30 juz Solid "this week" gives a week of 2–3 min beside "Needs 32 min" and "some will slip". | a staggered "revised on a cycle" answer, or say when old review starts; confirm the cliff | engine test | open |
| Q-057 | Weak spots | P2 | Recommendation | Weak material is reachable only from Week ahead's foot, Weekly insights and juz paths. | slipping/shaky count on Quran tab juz rows; Needs attention on You | — | open |
| Q-058 | Minutes sheet | P2 | Recommendation | Changing minutes shows no consequence; "Use 32 min" pushes back up; reading not mentioned. | PlanPreview rows under the stepper; secondary Use when lowered | — | open |
| Q-059 | Visual polish | P3 | Recommendation | Milestones records tinted indigo; Juz Hizb label drawn as a lipped button; Why step has three exits and Back at the foot; Week ahead card title and section header same size, over-budget line coral (warning colour is sand); History lacks week chevrons and a legend mark; ayah sheet tabs a third style; You khatm banner arrow; small icons at large text. | per item | — | open |
| Q-060 | Memorized editor | P3 | Defect | "Review" button means "check my changes" on What you've memorized. | "Apply" | — | fixed (118543d) |
| Q-061 | Extras | P1 | Defect | Do more and Memorize now offered lines just rated Forgot as "More new lines" (session path skipped withRecitedToday). | apply it on the session path | store case | fixed (3203537) |
| Q-062 | Khatm / days | P2 | Defect | After a recitation, turning today off removes today's reading at once though the sheet says "Applies from tomorrow" (khatm reads current settings.days). | judge today's reading by daysOn(schedule, today) after a recitation | store case | fixed (80d576c) |
| Q-063 | Khatm | P2 | Defect | Khatm screen says "3% complete" while the bar tells VoiceOver "4%"; Progress rounds 99.5% up to 100. | Progress takes a spoken percent; pass khatmPercent | unit test | fixed (2b1cca4) |
| Q-064 | Your plan | P2 | Defect | The minutes stepper changes minutes after a recitation without "Applies from tomorrow" (other sheets say it). | show the line when recitedToday | — | fixed (a0bd1a1) |
| Q-065 | Recite | P3 | Suspected | A very fast double tap on Save can skip the result sheet. | ignore presses during the sheet's rise | — | open |
| Q-067 | Today | P2 | Suspected | The featured card's ⋯ "More" does not open when tapped at its frame centre (where VoiceOver activates); a tap on the glyph does. | make the whole hit area the button | e2e today-skip-undo by label | fixed (a78444f (not confirmed on device)) |
| Q-068 | Mushaf | P1 | Defect | After a light/dark switch the reader drew Quran text in the other theme's colour (dark on dark); cold start fine. | page cells keyed by font style | e2e: switch appearance with the reader open | fixed, not confirmed on device |
| Q-069 | Goals | P2 | Suspected | The goal sheet shows one needed-minutes figure (the whole Quran's) whatever the goal's date. | goal-specific need, or say what it is | goals-plan test | open |
| Q-070 | Today | P2 | Suspected | Finished card "Tomorrow: about 25 min" (hifz only) beside Week ahead "about 54 min" (with reading), unlabelled. | one convention, or "without reading" | shown.test | open |
| Q-071 | Copy | P3 | Defect | Your plan "Order" sits above "Learning order"; Streak strip "kept"; History "Juz 30, Reading, read"; "Sections memorized" capitalised in one tile. | glossary pass | terms.test | open |
| Q-066 | Misc | P3 | Defect | Log a session surah matches under the keyboard; a task sheet "Pages 582–604" for 13 ayahs across two surahs; khatm row subtitle names a quarter for a whole juz; History "Juz 30, Reading, read"; picker row selection not spoken. | per item | — | open |

## Owner decisions (2026-12-02)

- **D1** A change of set days made before anything is recited today applies to today everywhere (screen, streak, history); after a recitation it takes effect tomorrow.
- **D2** A friend's streak shows only when their phone uploaded yesterday or today; otherwise no streak and off the Streak board (never shown as 0).
- **D3** Not asked yet (low impact): an edit can complete a past session's section in "Sections this month"; kept as the documented approximation until decided.
- **D4** How material is held: Solid / Developing / Needs attention everywhere.
- **D5** Your own awards are Badges (tile, screen, section); "milestone" stays a friend's feed item.
- **D6** The learning-order screen is "Learning order" everywhere; "Up next" is only Today's upcoming assignments.
- **D7** A fully memorized section is "memorized" (not "kept") everywhere; You shows the figure once.
- **D8** Ayahs outside the task in Recite use the accessible muted colour, still clearly apart from the assigned ayahs without relying on colour alone.
- **D9** Hudhud is out of VoiceOver's way where he is decorative; where he says something meaningful it is still announced or labelled, with no repeated stops.
- **D10** Lock in (`/focus`) is retired: the screen, its links and the Settings line go; pace keeps learning from timed recitations.
- No new tooltips, hints or explanatory copy unless genuinely necessary (owner).
