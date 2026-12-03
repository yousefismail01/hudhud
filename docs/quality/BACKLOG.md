# Quality backlog

One row per root cause, from every audit (`.claude/skills/hudhud-audit`). Severity: P0 data loss or corruption, P1 wrong
behaviour or a broken journey, P2 usability / accessibility / consistency, P3 polish and copy. Kind: Defect (confirmed),
Suspected, Recommendation, Decision (the owner's). Status: open, fixed (commit), won't fix (why), decided.

Every fixed defect names the regression test that now guards it.

| Id | Feature | Sev | Kind | Finding | Fix | Regression test | Status |
|---|---|---|---|---|---|---|---|
| Q-001 | Schedule / streak | P1 | Defect | A set day turned off before reciting shows today as rest, then judges it missed tomorrow (streak breaks or a freeze is spent); History, freezes, attendance, away follow the history. `withDays` takes effect tomorrow while `daysShown` reads today from current settings. | Decision D1 picks the rule; then one rule in `withDays` and `daysShown` | store case: today made rest before reciting keeps the streak tomorrow | decided (D1) |
| Q-002 | Plan figures | P2 | Defect | Screens run the engine at their own instant/outlook: Weekly insights goals (raw now, no outlook) disagree with Goals/Today; Your plan `minimumMinutes` vs Today's needed minutes differ by time of day. | Weekly uses the store's goals; one exported day start for plan-preview, focus-picker, goals | guard: no `planStatus(` in screens; summarizePlan.minimumMinutes = planStatus.neededMinutes at day start | open |
| Q-003 | Today finished card | P2 | Defect | `dayFacts` "New ayahs" counts by task rating: 0 for a parts-rated task, forgotten ayahs as new in a logged stretch; weekReport counts per ayah. | Count per ayah as weekReport does | shown.test: parts-rated task equals weekReport | open |
| Q-004 | Friends | P2 | Decision | A friend's streak shows the last uploaded value forever and ranks on the Streak board. | D2 | decode/hub: 3-day-old summary has no ranked streak | decided (D2) |
| Q-005 | Social | P3 | Decision | New sections on a past day can change after an edit (`untouched` reads state now). | D3 | new-sections: edit after R never changes R | open (D3) |
| Q-006 | Streak screen | P3 | Defect | A date skipped by travel is called a rest day on Streak; History/Weekly say "Time zone change". | pass travel to streak.tsx | — (screen) | open |
| Q-007 | Friends | P3 | Defect | Friend's level `floor(noor/500)+1` duplicates `levelFor`. | use `levelFor` | decode test | open |
| Q-008 | Docs | P3 | Defect | METRICS §2.3/§3.2/C1/C2 still describe weekGlance/weekReflection; §3.4 says Streak is Sunday-first (code Monday-first); AUDIT #10/#17 contradict #29/#31; CLAUDE.md featured-card ⋯ words outdated. | update docs | — | open |
| Q-009 | Reading session | P3 | Suspected | A reading session in progress survives Start over and a restore and could be saved into another khatm. | clear it in startOver/restore | store case | open |
| Q-010 | Accessibility | P1 | Defect | Errors and results shown with live regions / role alert are never announced on iOS (sign-in, onboarding save, account, backup sheets, goals pace, memorized apply, focus). | `Notice` or `useAnnounce`; ratchet in ui-guard | ui-guard: liveRegion requires announce | open |
| Q-011 | Accessibility | P2 | Defect | VoiceOver labels carry U+2060/NBSP (Up next rows, memorized picker pages, juz dock); seen on device. | `spokenText` inside ListRow/Row/PressCard; picker; dock label | labels.test + source scan | open |
| Q-012 | Accessibility | P2 | Defect | Spoken counts without plural or unit ("1 minutes", "1 days", "7 above your minutes a day", "reading about 12 more"); "?." joins. | `counted(n, unit)` and `joinSpoken` in lib/labels | voice.test scan | open |
| Q-013 | Accessibility | P2 | Defect | Tab bar has tabs but no `tablist` container. | role on the bar | — | open |
| Q-014 | Accessibility | P2 | Defect | Empty Checkbox edge `faint` is 2.1–2.7:1 (< 3:1). | `muted` edge | — | open |
| Q-015 | Accessibility | P2 | Defect | Juz screen's Undo disappears after 6 s (timing, Reduce Motion). | keep until next action | — | open |
| Q-016 | Accessibility | P2 | Suspected | Recite result relies on role alert, nothing announced; Settings rows cut label and value to one line at large text. | useAnnounce; wrap above STACK_SCALE | device check | open |
| Q-017 | Copy | P2 | Recommendation | ~30 accessibility hints restate their row; hints inside labels. | remove / move to hint | — | open |
| Q-018 | Copy | P2 | Recommendation | Wordy layers: recite rating step (2 lines), Week ahead captions, Weekly retention explanation, plan-summary details restating rows, Today Week ahead caption, You khatm banner, khatm header, community lines (full list in the copy report). | apply the copywriter's before/after strings | voice/terms tests | open |
| Q-019 | Copy | P3 | Defect | "noor" lower case in 11 places; three error shapes; "Open in Mushaf"; "daily minutes"; "Schedule"; "Juz’"; "Discard changes?" drift; "Skip everything?" duplicated. | one sweep; terms/voice tests | terms.test, voice.test | open |
| Q-020 | Terminology | P2 | Decision | Retention says Strong/Developing/Needs attention; Why sheet and Week ahead say Solid/Shaky/Slipping. | D4 | terms.test | decided (D4) |
| Q-021 | Terminology | P2 | Decision | Awards screen is Achievements / Milestones / Badges; "milestone" also means a friend's feed item. | D5 | terms.test | decided (D5) |
| Q-022 | You tab | P2 | Decision | One figure three times as "Sections kept" and "sections memorized". | D7 | — | decided (D7) |
| Q-023 | Navigation | P2 | Decision | `/focus` (Lock in) cannot be reached in the app, yet Settings says pace learns only from it. | D10 | — | decided (D10) |
| Q-024 | Tests / gates | P1 | Defect | test:sql exited 0 on failure; releases did not run test:long. | fixed | — | fixed (e24ac27) |
| Q-025 | Tests | P1 | Defect | 12 store actions have no store case (retry, dismissPaceHint, dismissGuidance, setFocus, markParts, asideWarning, answerHeartSuggestion, markAsked, setAssigned, setReadingPace, setAppearance, setFeedback). | add cases | store.test.tsx | open |
| Q-026 | Tests | P2 | Defect | Two tests asserted nothing (push-register failing ask, store pace). | fixed | — | fixed (e24ac27) |
| Q-027 | Tests | P2 | Defect | No direct tests for overloaded shares (H1), attendance reaching the plan (M2), inputs never mutated. | unit tests | engine tests | open |
| Q-028 | Dev benches | P2 | Defect | `/dev/goals` and `/dev/recite` write the real store (bench spreads real actions). | stub every writer in benches | — | open |
| Q-029 | E2E | P2 | Defect | Flows need an onboarded device; open-project waits only for the tab bar. | accept onboarding or document precondition | e2e | open |
| Q-030 | Consistency | P2 | Recommendation | "This week" means three things (Today/Weekly planned days, You days active, Khatm reading days); You's strip opens History, its link Weekly. | align You with weekReport | — | open |
| Q-031 | Consistency | P2 | Recommendation | Logging a session: 9 entry points, 7 wordings, two code paths (juz screen's own sheet). | — (await consistency pass) | — | open |
| Q-032 | Consistency | P3 | Defect | Freezes "held" vs "left"; "Bring back" for skip and aside; "Take a break" for set aside; streak target three titles. | glossary | terms.test | open |
| Q-033 | Code | P3 | Recommendation | `ui/beads.tsx` unused; STACK_SCALE copied in three files; recite's own `unbroken`; focus.tsx re-implements useReducedMotion. | remove / share | — | open |
| Q-034 | Mushaf | P1 | Defect | "Mark as memorized" from the mushaf has no catch: a failed save is silent; success plays the recitation sound and puts Undo in a system alert (juz screen: feel.commit, inline Undo, error line). | same pattern as juz (shared result line A) | — | open |
| Q-035 | Logging | P2 | Defect | Logging has four confirmations, three wordings, two field sets (log-session sheet; juz rating sheet; juz Read today one tap; mushaf Read to here sound only, silent on failure). | one result line A, feel.error on every failure | — | open |
| Q-036 | Tasks | P2 | Defect | The same task row differs: Today Up next (KindTile, kind as title, opens the sheet) vs Week ahead (art, place as title, starts recite); rows print the stored title, so a plan saved before the rename shows "Al-Baqara" beside the sheet's "Al-Baqarah". | one TaskRow; names from ranges via labels.ts | — | open |
| Q-037 | Skip | P2 | Defect | Skipping from Recite gives no Undo or announcement, ignores failure, says "Skip for today" on an extra and a bare "Why this?"; "Skip everything?" sheet exists three times. | one skipFlow for Today and Recite | — | open |
| Q-038 | Undo | P2 | Recommendation | Undo after a change looks different in four places; Today's minutes "Use N min" has no Undo (Goals' has). | Notice with an Undo action (A) | — | open |
| Q-039 | Steppers | P2 | Recommendation | Six stepper implementations; "Use N min" in three button kinds and two labels. | one Stepper in ui/controls (B) | — | open |
| Q-040 | Progress | P2 | Recommendation | Progress and ProgressBar both used for goals; You and the Quran tab draw their own rings beside ProgressRing. | one bar, one ring (C) | — | open |
| Q-041 | Empty states | P2 | Recommendation | Hifz screens hand-build empty text (By heart, History, Learning order, Week, mushaf search, reciters) instead of EmptyState. | EmptyState | — | open |
| Q-042 | History sheet | P2 | Defect | History's session sheet is a second layout for a subject; Delete row shows a chevron but only alerts (no acts); a null deleteEntry is silent; Alert.alert instead of confirm(). | task sheet heading pattern; destructive implies acts (E); feel.error on null | — | open |
| Q-043 | Mushaf links | P3 | Defect | "Open in mushaf" marks the ayah from History and the player but not from the task sheet, Recite or the juz screen. | pass active everywhere | — | open |
| Q-044 | Headers | P3 | Recommendation | Khatm builds its own header and rows; You's pills are hand-built Pressables; page refs and Noor formatted per call site; 19 direct Alert.alert confirmations. | NavBar, ListRow, Button; pageLine helper; confirm() | — | open |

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
