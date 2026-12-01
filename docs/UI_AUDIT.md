# Hudhud UI/UX audit (2026-12-01)

Every route, sheet and shared component, judged against [DESIGN_STANDARDS.md](DESIGN_STANDARDS.md). No screen was redesigned for this audit: it records what is there, what to fix first, and the shared design-system work that should come before any redesign.

## How this was done

- **Rendered**: 40 routes opened by deep link and screenshotted on an iPhone 17 Pro (dark) and 10 key routes on an iPhone SE 3rd gen (light), in Expo Go against the dev server. Contact sheets: [ui-audit/](ui-audit/) (`pro-01-10.jpg` … `pro-31-40.jpg`, `se-light.jpg`).
- **Source**: every screen and shared component read in three passes (core and Quran screens; You, rewards, settings and onboarding; social screens and the design system), each problem cited to a file and line.
- **Checked by hand**: the page-number finding (P0-2) was measured over all 6,236 ayahs.

**Not visually verified**, and why:

- **Anything behind a tap or a gesture.** The simulator could be navigated only by link, with no taps, drags or typing. That rules out sheets (the ayah sheet, sections, pace, reminders and the rest), menus, drag behaviour, undo, the discard prompts, and the onboarding steps after the first.
- **Screens that need an account or server data.** Group, class, student, friend, check, assign, the class report and invites were seen only signed out, or through `community?preview=` states.
- **Large Dynamic Type, VoiceOver and Reduce Motion.** No screen was run with them. The findings for these are from the code.
- **Contrast.** Not measured with a tool. The findings are from token values and the screenshots.
- **The Expo Go gear button** in the screenshots is the dev menu, not the app.

## Severity

- **P0**: critical functionality, content accuracy, or accessibility.
- **P1**: major usability or consistency problem.
- **P2**: visual refinement or interaction improvement.
- **P3**: optional enhancement.

---

## 1. Screen inventory and scores

Scores are heuristic, out of 10. They weigh hierarchy, consistency, density, efficiency, accessibility and states. "Seen" means the screen was rendered (Pro dark, SE light, or both).

### Daily work

| Screen | Route / files | Seen | Score | Rationale |
|---|---|---|---|---|
| Today | `(tabs)/index.tsx` → `components/today.tsx` | Pro | 8 | Clear primary action, strong art and Hudhud, Reduce Motion handled. Chips are 34 pt tall; titles shrink to fit rather than wrap. |
| Recite | `recite.tsx` | Pro (empty state) | 8 | Focused, with one primary action. Its Mushaf/Meaning switch is a third segmented control at ~31 pt. Its timer footer is copied in Read. |
| Read (khatm portion) | `read.tsx` | Pro | 7 | Clear. Uses a forbidden `radiogroup` role. Its timer and result sheet duplicate Recite's. |
| Lock in | `focus.tsx` | Pro (empty state) | 8 | Has an end guard and VoiceOver announcements. |
| Log a session | `log-session.tsx`, `components/log-session.tsx` | No | 7 | The chosen row says "Chosen" but has no `accessibilityState`. |
| Up next | `up-next.tsx` | Pro | 7 | Plain list, native menus. "Nothing to learn" offers no next step. |
| Week ahead | `week.tsx` | Pro | 7 | Clear chart. Bar values sit in fixed 15-pt boxes and will clip at large text. |
| Your plan | `plan.tsx` | Pro, SE | 7 | A long but orderly `rows.tsx` list. Goal rows repeat the Goals row. |
| Goals | `goals.tsx` | Pro | 7 | Uses a forbidden `radio` role. Faded juz cells carry meaning by look alone. 114 rows are not virtualized. |
| By heart | `by-heart.tsx` | Pro | 7 | One card per surah where a grouped list fits. "Review again" acts at once with no undo. |
| What you've memorized | `memorized.tsx`, `components/memorized-picker.tsx` | Pro, SE (light, dark) | 6 | Matches the new spec. Has screen-local Continue, checkbox, search and bars. Closing the pick step drops edits without asking. A reading-only user sees an empty screen. |

### Quran

| Screen | Route / files | Seen | Score | Rationale |
|---|---|---|---|---|
| Quran tab | `(tabs)/journey.tsx` | Pro, SE | 7 | Clear list. Its rows differ from the mushaf index's (no Arabic name). Its title is smaller than You's. |
| Juz path | `juz/[juz].tsx` | Pro | 7 | Expressive. `paddingBottom: 280` is a guess at the dock's height. Node labels are fixed at 150 pt wide. |
| Mushaf | `mushaf.tsx`, `ui/mushaf-page.tsx` | Pro, SE | 6 | Beautiful and Quran-first. In page view VoiceOver cannot reach an ayah's actions. The page strip is 604 separate focus stops. Hidden controls stay in the accessibility tree. |
| Translation view | `ui/translation-page.tsx` | Earlier session | 7 | Shares its rows with Meaning. The surah frame's tap has no role or label. |
| Mushaf index | `mushaf-index.tsx` | Pro | 8 | Clean and memoised. Its local `Rule` duplicates `rows.tsx`. |
| Mushaf search | `mushaf-search.tsx` | Pro | 6 | Blank until you type, with no hint of what can be searched. A result does not mark the found ayah. |
| Mushaf settings | `mushaf-settings.tsx` | Pro, SE | 6 | Groups are clear, but `Group`, `Item`, `Pills` and `Toggle` re-create `rows.tsx` and `Segmented`. The Speed pills clip on the SE ("0.7…", "1.2…"). The pills are 36 pt tall. |
| Reciters | `reciters.tsx` | Pro | 6 | Search shows only in Edit mode. Reordering is drag-only, so VoiceOver cannot move a pin. Custom modal header. |
| Surah introduction | `surah-info.tsx` | Pro | 7 | Readable. The modal header is pasted in three files. |
| Tafsir | `tafsir.tsx`, `ui/tafsir-text.tsx` | Pro | 7 | Ayah numbers run into the text: "(23)And they said". A load failure reads as "No tafsir for this ayah". |
| Ayah sheet | `ui/ayah-sheet.tsx` | Earlier session | 7 | Dense but ordered. Tabs ~37 pt, swatches 40 pt. Caps itself at 68% of the height instead of expanding. |
| Player | `ui/player-card.tsx` | Earlier session | 8 | Adjustable track with good accessibility. "Needs a connection" offers no retry. |
| Meaning | `ui/task-meaning.tsx` | Earlier session | 8 | Same layout as the reader. |

### Reading (khatm)

| Screen | Route / files | Seen | Score | Rationale |
|---|---|---|---|---|
| Khatm | `khatm.tsx` | Pro (active), SE (empty) | 6 | Matches the mock. Its own header buttons, `Lavender` button, week strip and `Stat` duplicate shared pieces. Progress is gold where reading's colour is violet. Its menu uses `Alert` where the app uses `actionMenu`. |

### You and rewards

| Screen | Route / files | Seen | Score | Rationale |
|---|---|---|---|---|
| You | `(tabs)/you.tsx` | Pro, SE | 6 | Matches the mock, but states facts twice (streak, level ×4) and has two destinations in one card. On the SE the labels shrink to tiny type and lines truncate. 37 raw values. |
| Milestones | `awards.tsx` | Pro | 7 | Good. The Level tile opens History, which is surprising. |
| Collection | `collection.tsx` | Pro | 6 | Tapping an emblem low in the grid changes a header that is off screen. The tier legend is never read by VoiceOver. |
| Streak | `streak.tsx` | Pro, SE | 6 | The legend's spoken text contradicts its art. The share card is built inline, not through `share-card.tsx`. The month control is a tiny target. |
| History | `history.tsx` | Pro, SE | 6 | Works out "Open Juz N" by regex over the title. "Missed" with an unlit flame is shaming wording (§17). Its own calendar. |
| Weekly insights | `review.tsx` | Pro, SE | 6 | Day buttons are read as ISO dates ("2026-12-01"). Health chips are ~27 pt tall. Shows "Ayahs learned" to reading-only users. |

### Settings and account

| Screen | Route / files | Seen | Score | Rationale |
|---|---|---|---|---|
| Settings | `settings.tsx` | Pro, SE | 8 | Compact grouped list. "Start over" is quiet, not destructive. |
| Account | `account.tsx` | Pro (signed out) | 7 | Two input styles on one screen. A full-screen spinner while loading, with no timeout or offline message. |
| Delete account | `account-delete.tsx` | No | 8 | Safe and clear. A third copy of the text field. |
| Sharing | `sharing.tsx` | Pro (signed out) | 8 | Simple gate. |
| About / Legal | `about.tsx`, `legal.tsx` | Pro | 7 | Credits Tanzil twice. Legal repeats About's links. Shows the last error (useful). |
| Not found | `+not-found.tsx` | Pro | 8 | Goes home. |

### Onboarding and asks

| Screen | Route / files | Seen | Score | Rationale |
|---|---|---|---|---|
| Onboarding | `components/onboarding.tsx`, `onboarding-parts.tsx`, `plan-preview.tsx`, `plan-summary.tsx` | No (needs a fresh install) | 7 | Guided and expressive. Uses forbidden radio roles. The "Building" step advances by itself even under Reduce Motion. App-wide controls live in an onboarding file. |
| Asks (Today) | `components/asks.tsx` | No | 6 | Permission denial and save failures are swallowed with no feedback. |

### Social

| Screen | Route / files | Seen | Score | Rationale |
|---|---|---|---|---|
| Community | `(tabs)/community.tsx` | Pro (signed out, empty, error, offline previews) | 7 | States are complete. The error banner is shown twice on one screen. Its title is a smaller variant than You's. |
| Friend | `friend.tsx` | No | 8 | Its confirmation is lost when the screen closes. |
| Add a friend | `friend-add.tsx` | No | 7 | Uses `Segments` where New group uses `Chips` for the same either/or choice. |
| Friend's juz | `friend-juz.tsx` | No | 6 | A removed friend reads as "Their place isn't shared". No title. |
| Group | `group.tsx` | Pro (signed out) | 7 | Share stays on while joining is closed. The layout shifts as a tag loads late. |
| New / join group | `group-new.tsx` | Pro (signed out) | 7 | The title and heading say the same thing. |
| Find a group | `group-find.tsx` | Pro (signed out) | 7 | A hand-built search. The member count is a bare number. |
| Group settings | `group-settings.tsx` | No | 5 | Re-saving a goal resets its deadline and progress. Delete is not destructive-styled. Edits are lost on Back. |
| Class | `class.tsx` | No | 7 | Rows show a chevron but open a delete-only menu. One failed request blanks the whole page. |
| Class report | `class-report.tsx` | No | 7 | A teacher with no week yet sees "Teachers only". A failure is shown in emerald. |
| Student | `student.tsx` | No | 7 | The same chevron and menu mismatch as Class. |
| Assign | `assign.tsx` | No | 6 | Every student is a chip, so a large class becomes a wall of chips. |
| Record a check | `check.tsx` | No | 8 | Uses shared `Tile`. |
| Announce / announcements | `announce.tsx`, `announcements.tsx` | Pro (signed out) | 7–8 | Cards look pressable but are not. |
| Invites | `join/[code].tsx`, `add/[code].tsx` → `components/invite.tsx` | No | 8 | Every stage covered. `CodeLine` re-implements `CodeCard`. |

### Shared sheets and components

| Component | File | Score | Note |
|---|---|---|---|
| Sheet | `ui/sheet.tsx` | 8 | One structure for every sheet. Expanding is opt-in and used once. |
| Backup row and sheets | `backup-*.tsx` | 8 | States are thorough. An offline restore failure has no Retry. |
| Reminders | `reminders-sheet.tsx` | 7 | Its own `SwitchRow`. A denied permission returns silently. |
| Heart / lighter / do-more / memorize-now | `ui/*.tsx` | 6 | Promises with no `catch`: failures are invisible. |
| Why | `ui/why-sheet.tsx` | 7 | A fixed 110-pt label width squeezes at large text. |
| Moments | `ui/moments.tsx` | 6 | Week dots read as "S", "T" (ambiguous). Fixed layout with no scroll, so it can overflow on an SE at large text. |
| Streak goal | `streak-celebration.tsx` | 7 | Fixed 56-pt rows. A radio role. |
| Pooled, export, focus picker, sign-in, email auth | various | 7–8 | Email auth's Terms/Privacy links are hard to reach with VoiceOver. |
| Dev benches | `src/app/dev/*` | n/a | Excluded from release; not scored. |

---

## 2. Problems by severity

### P0: fix before the next release

1. **Fixed 2026-12-01** (each page lists its ayahs as VoiceOver actions that open the ayah sheet; hidden controls leave the VoiceOver order; the strip is one adjustable control; not yet tried with VoiceOver on a device). As found: **VoiceOver cannot reach an ayah's actions in the mushaf's page view.**
   - **Where:** `ui/mushaf-page.tsx` (~274–275).
   - **Problem:** a page is one label, and holding an ayah has no accessibility action. So the ayah sheet, tafsir, save, highlight and play-from-ayah are unreachable for blind users in the main reading view.
   - **Fix:** add `accessibilityActions` per page (choose an ayah), or send VoiceOver users to the translation view, where each ayah is an element.
2. **Resolved the same day (owner: one print, the 1441).** Every page number is now `THE_PRINT`'s, the reader's own; `mushafs.test.ts` checks all 6,236 ayahs agree, and Your plan no longer offers a print. As found: **Page numbers disagree between the reader and the rest of the app.** Measured, not inferred.
   - **What:** the reader, Quran tab, index and search use QPC V4 pages (`qcfPageOf`, the Madinah 1421 print). Today, Recite and the juz path dock use the print chosen in Your plan (`pageRefOf(mushafOf(settings.mushaf))`).
   - **How often:** with the default print ("Madinah mushaf", 15-line), **56 ayahs** get a different page number than the reader shows. With IndoPak, 5,911 do.
   - **Effect:** a task can say "page 22" and open the reader on 23.
   - **Fix:** decide with the owner which print page numbers mean. Then either say which print each number belongs to, or derive both from one print. Until then, the reader's own pages should not be described with another print's number.
3. **Fixed 2026-12-01** (a saved goal keeps its deadline and start unless a new deadline or kind is chosen; not exercised against a server). As found: **Re-saving a group goal silently moves its deadline and resets its progress.**
   - **Where:** `group-settings.tsx` (88, 111–112).
   - **Problem:** `goalDays` starts at 90 and ignores `group.goalDate`, and saving resets `from` to today.
   - **Status:** found by reading the code; not reproduced, since it needs an account.
   - **Fix:** start from the saved goal, and keep `from` unless the kind changes.

### P1: major usability and consistency

**Accessibility**
- **Forbidden roles** (CLAUDE.md: no radio or checkbox roles on iOS):
  - `read.tsx:260` radiogroup; `goals.tsx:230` radio; `memorized-picker.tsx` `PillRow role="checkbox"`
  - `onboarding.tsx:404/408`, `onboarding-parts.tsx:133/300`, `streak-celebration.tsx:47`, khatm-pace, rating-tiles
- **Mushaf page strip:** 604 separate VoiceOver stops (30 pt wide each). Make it one `adjustable` element.
- **Mushaf hidden controls:** they fade to opacity 0 but stay in the accessibility tree. Hide them with `accessibilityElementsHidden` while hidden.
- **Reciters:** pins reorder only by dragging. Add move up / move down actions.
- **Unclear spoken labels:**
  - `review.tsx:118` reads days as ISO dates.
  - `moments.tsx:89` reads week dots as initials ("S", "T").
  - `streak.tsx:480` legend says "a tick" but shows a mark.
  - `collection.tsx:116` has a label that is never read.
- **Results never announced:** social action results (`Say`, role "alert") and `useAct` never call `announceForAccessibility`.
- **Touch targets under 44 pt:**
  - Today chips 34; mushaf-settings pills and buttons 36; ayah tabs ~37
  - Recite view tabs ~31; review health chips ~27; the You goal pill ~29
  - Shared `Button small` 43, social `Chips` 42, 40-pt close circles
- **Clipping and shrinking at small widths and large text:**
  - On the SE, Mushaf settings Speed shows "0.7…", "1.2…", and You's labels shrink to unreadable size.
  - `week.tsx` fixed-height values; juz/friend-juz 150-pt node labels; `moments.tsx` fixed layout; why-sheet 110-pt label.

**Correctness and states**
- **Tafsir formatting:** ayah numbers run into the text ("(23)And they said", `tafsir-text.tsx`). It is the Quran's commentary, so it should read cleanly. A load error also shows as "No tafsir for this ayah".
- **Failures with no feedback:**
  - heart-sheet, do-more, memorize-now and lighter-sheet have no `catch`; a partial failure leaves state half-changed with no message.
  - `asks.tsx:141` and `reminders-sheet.tsx:48` swallow a denied permission.
- **Wrong messages:**
  - `friend-juz.tsx:71`: a removed friend reads as "Their place isn't shared".
  - `class-report.tsx:62`: a teacher with no week yet sees "Teachers only".
- **Rows that promise navigation:** in `class.tsx` and `student.tsx`, the chevrons open a delete-only menu.
- **Whole-page failure:** `useClass`, where one failed request blanks the page.
- **Building step:** onboarding's "Building" step advances by itself under Reduce Motion (`onboarding-parts.tsx:333`).
- **Edits lost without asking:**
  - What you've memorized, at the pick step.
  - Group settings, on Back.
- **Reading-only user:** the memorized editor shows nothing but a nav bar.
- **History:** "Open Juz N" is worked out by regex over the title (`history.tsx:62`).

**Consistency**
- **Tab headings:** You uses `display` 30; Quran and Community use `title` 22.
- **Four primary-button looks:**
  - `Button` (48 pt, below the 52–56 standard)
  - khatm `Lavender`, the memorized `Continue`, the sheet `Apply` (screen-local, no loading or disabled states)
- **Five search fields, four text fields, three switch rows, two segmented controls** (plus `Chips` and `PillRow` doing the same job). See §6.
- **Duplicate settings components:** mushaf-settings `Group`/`Item`/`Pills`/`Toggle` duplicate `rows.tsx` and `Segmented`.
- **Reading colour:** khatm progress is gold, but reading's colour is violet.
- **Inline share card:** `streak.tsx:171` builds its own share card outside `share-card.tsx` (one-design rule), and it includes Hudhud.
- **Mixed-theme borders:** with the app's appearance set opposite to the phone's, borders that mount after launch draw in the other theme's colour. Seen on You and in cards app-wide.
- **No pressed state on social rows:** `Lipped` with `depth={0}` (`ui/social.tsx:224`).
- **Not destructive-styled:** Delete group/class, Turn off sharing and Start over all use outline or quiet styling. There is no destructive button kind.

### P2: visual refinement (selected; full lists are in the per-screen notes above)

**Repeated facts**
- On You: the streak appears twice, and the level is stated four ways.
- Review repeats You's level.
- ~~New group's title and heading say the same thing.~~ Fixed: the heading is "Give it a name".

**Raw values instead of tokens**
- In app code: 168 inline `fontSize`, 109 inline `borderRadius` and 112 literal font-family strings. The top files are you, memorized-picker, khatm, social and history.
- The type scale is effectively unused: `title` alone is overridden to 17, 19, 22, 24, 30 and 34.

**Duplicate pieces with different looks**
- Week strips: You, Streak, Moments, Review, Khatm.
- Month calendars: Streak and History, each with different art and rest marks.
- Stat tiles: four versions.

**Smaller states and labels**
- ~~Mushaf search has no empty-state hint, and a result does not mark the found ayah.~~ Fixed (hint, `active` mark, an Arabic-only note while the translation is not ready).
- ~~"Try again" has no busy state.~~ Fixed: `ErrorState` and Account's profile retry are busy while they run.
- ~~A Copy that closes the sheet with only a haptic.~~ Fixed: the ayah sheet's Copy reads Copied (and announces it) before closing.
- "Older" instead of loading more automatically. **Fixed 2026-12-01.**
- ~~Cards that look pressable but are not: announcements and khatm cells.~~ Checked: both are plain `Card`/`View` now.

**Text and wording**
- `faint` text used for meaningful initials, which is likely below 4.5:1.
- The You khatm line at opacity 0.8 on violet. **Fixed 2026-12-01.**
- "Missed" wording with an unlit flame (§17: no shame). Use neutral wording such as "No recitation" in one shared place.

### P3: optional

- Brand colours (Google, Apple) and `motion.tsx` `HUES` should become fixed token pairs. **Fixed 2026-12-01** (brand; `HUES` is art data, left).
- About credits Tanzil twice, and Legal repeats About's links. **Fixed 2026-12-01** (Legal redirects to About).
- ~~One sheet (week ⓘ) exists for a single sentence.~~ Fixed: one inline line at the foot.
- ~~Up next "Nothing to learn" could offer a next step.~~ Fixed: "Check what you know" opens Memorized.

---

## 3. Recommended improvements by area

- **Mushaf:**
  - Accessibility actions for ayahs.
  - One adjustable strip, with hidden controls hidden from VoiceOver.
  - Page numbers tied to one print.
  - Search: a hint before typing, and mark the landed ayah.
  - Mushaf settings rebuilt on `rows.tsx` and a shared segmented control.
- **You:**
  - One destination per card.
  - Drop the duplicate facts.
  - Let the layout reflow rather than shrink text (two-line labels, flexible rows).
  - Tokens for every size.
- **Khatm:**
  - Shared header buttons and the primary button.
  - Reading violet for progress.
  - The shared week strip.
  - `actionMenu` for ⋯.
- **History, Streak, Review, Moments:**
  - One `WeekStrip` and one `MonthCalendar`, with the same art, marks and legend.
  - Spoken dates as words.
  - Neutral wording for a day without a recitation.
- **Social:**
  - Announce results.
  - Show results near the action (or as a toast).
  - Section-level failure instead of whole-page.
  - A destructive button kind.
  - Fix the goal re-save.
- **Onboarding:**
  - Move the shared controls out of `onboarding-parts.tsx`.
  - No auto-advance under Reduce Motion.
  - Replace radio roles with buttons and `selected`.
- **Every async sheet action:** catch, say what failed, and leave state consistent.

## 4. Relevant files

Most of the problems sit in a few files: `src/app/(tabs)/you.tsx`, `src/app/khatm.tsx`, `src/components/memorized-picker.tsx`, `src/app/mushaf-settings.tsx`, `src/ui/mushaf-page.tsx`, `src/app/mushaf.tsx`, `src/ui/social.tsx`, `src/app/group-settings.tsx`, `src/app/history.tsx`, `src/app/streak.tsx`, `src/app/review.tsx` and `src/components/onboarding-parts.tsx`.

Fixing the design system mostly touches `src/ui/tokens.ts`, `src/ui/type.tsx`, `src/ui/core.tsx`, `src/ui/rows.tsx`, `src/ui/sheet.tsx` and `src/ui/data.tsx`.

## 5. Shared components to consolidate

| New or extended shared component | Replaces |
|---|---|
| `Button` kinds: `accent` (light teal), `reading` (lavender), `destructive`; height 52 | khatm `Lavender`, memorized `Continue`, sheet `Apply`, outline-as-delete in group-settings / sharing-panel / settings |
| `IconButton` round header variant; `ModalHeader` | juz `RoundButton`, today `round`, khatm `Round`, the reciters / surah-info / tafsir close circles |
| `SegmentedControl` (one, tablist semantics) | `Segmented` (onboarding-parts), `Segments` (social), `Chips`/`PillRow` used as either/or, mushaf-settings `Pills`, recite view tabs, ayah-sheet `Tabs` |
| `SearchField` | mushaf-search, reciters, memorized-picker, group-find `Field` + Button, mushaf |
| `TextField` | account `Field`, email-auth `Field`, account-delete input, account `NewPassword`, social `Field`, memorized range `Field` |
| `SwitchRow` (with `hint`, `disabled`) | reminders-sheet and social copies |
| `Checkbox` (on / partial / off, no checkbox role) | memorized-picker `Box`; future selection lists |
| `WeekStrip`, `MonthCalendar` + `Legend` | You, Khatm, Streak, Moments, Review, History |
| `StatTile` | You `Stat`, History `StatTile`, Review `Tile`, Awards tiles, Khatm `Stat` |
| `ProgressBar` (one, with a size) | `Progress`, today `dayBar`, memorized `bar` / `miniBar`, khatm bar |
| `SectionHeader` (title + "View all ›") | You `Heading`, Awards / Collection `sectionHead` |
| `GroupedList` / `ListRow` | mushaf-settings `Group`/`Item`, khatm `Row`, journey / index rows, by-heart cards, goals rows |
| `EmptyState`, `ErrorState` (with retry), `Loading`, `Toast` | `Empty` / `Problem` / `Loading` / `Say` (social-only today); screen spinners elsewhere |
| `StickyFooter` | social `Page` footer, memorized footer, sheet Apply |
| `TimerBar`, `ResultSheet` | recite and read copies |
| Move to `src/ui/` | `Segmented`, `Cell`, `PillRow` and `FadingScroll`, now in `components/onboarding-parts.tsx` but used app-wide |

## 6. Missing design tokens

| Kind | Now | Missing |
|---|---|---|
| Spacing | 4, 8, 12, 16, 24, 32, 48 | **2** (`xxs`; `gap: 2` used ~34 times), **20**, **40**, **64**. `space.m + 2`-style arithmetic should go. |
| Radius | tile 18, card 28, panel 36, full | **12–14** (controls, small tiles), **16**, **20** (cards; 20 is used 14 times), **24–28** (sheets); `radius.card` is unused where 28 is written literally |
| Type | display 30, title 22, voice 18, body 16, label 16, caption 14, micro 13 (uppercase) | a **page heading 24–28** (or retune `display`/`title` to the §4 scale), a **card heading 17–18 bold** (the 37 overrides of `fontSize: 17` + bold), a **small caption 12**, a **button label 16** (buttons are 17), a **stat value**; weight helpers (`face.*`) instead of font-family strings; the tab label is 11 pt (§4 minimum is 12) |
| Semantic colour | hues and neutrals | **success / warning / error** aliases (emerald / sand / coral by role), **selected**, **focus**, **pressed overlay**; brand pairs (Google, Apple); `motion.tsx` `HUES` |
| Motion | enter 420, step 320, fill 900, breathe 5000 | **sheet in/out** (200/150), **fade** (180–220), **press spring**; easing tokens. There are 15 literal durations in code. |
| Size | none | **icon sizes** (17 distinct values from 8 to 34 in use), **control heights** 44 / 48 / 52 / 56, **minTouch 44**, **border widths** 1 / 1.5 / 2 |
| Elevation | none | 2–3 **shadow levels** (7 shadow uses each pick their own) |
| Opacity | none | **pressed opacity** (0.5, 0.6 and 0.7 are all in use), disabled opacity |

## 7. Accessibility violations (consolidated)

| # | Violation | Where | Severity |
|---|---|---|---|
| 1 | Ayah actions unreachable with VoiceOver in page view | `ui/mushaf-page.tsx` | P0 |
| 2 | Radio / checkbox roles (project rule) | read, goals, memorized-picker, onboarding, onboarding-parts, streak-celebration, khatm-pace, rating-tiles | P1 |
| 3 | 604-stop page strip; hidden controls still focusable | `mushaf.tsx` | P1 |
| 4 | Drag-only reordering | `reciters.tsx` | P1 |
| 5 | Touch targets under 44 pt | today chips, mushaf-settings, ayah-sheet tabs and swatches, recite tabs, review chips, You goal pill, `Button small`, social `Chips`, close circles | P1 |
| 6 | Misleading or unclear spoken labels | review (ISO dates), moments (initials), streak (legend), collection (never read) | P1 |
| 7 | Results not announced | social `Say` / `useAct`; most sheets' failures | P1 |
| 8 | Clipping or shrinking at large text and on small phones | You, mushaf-settings (seen on SE), week, juz / friend-juz labels, moments, why-sheet, streak-celebration, Today titles | P1 |
| 9 | Likely low contrast | `faint` initials (streak, review); You khatm line at 0.8 opacity | P2 |
| 10 | State by look alone | goals faded cells; plan-preview warn colour | P2 |
| 11 | Missing `accessibilityState` | log-session chosen row | P2 |
| 12 | Surah-frame tap without role or label | mushaf-page:117, translation-page:120 | P2 |

What is already good: almost every pressable has a role and a label (only 2 of 136 lack a role); Reduce Motion is respected in most places; the player track is adjustable; Lock in announces its state.

## 8. Prioritized remediation plan

The order puts shared design-system work before screen redesigns, so each screen is fixed once.

### Phase 0: release blockers (1–2 days)

1. Mushaf page view: VoiceOver actions for ayahs (P0-1). Hide the hidden controls from VoiceOver, and make the strip one adjustable element.
2. Page numbers: owner decision on the print, then derive Today / Recite / dock page numbers so they agree with the reader (P0-2). Add a test asserting agreement.
3. Group goal re-save fix, with an integration test (P0-3).
4. Mixed-theme border colours (app setting ≠ phone setting). **Partly fixed 2026-12-01**: shared components (Button, IconButton, Card, Panel, PressCard, KeyChip, StatChip, sheet Choice, Glass) take their border from `useLines()` (tokens.ts); the ~103 borders written in screen styles still need it, done with Phase 1's shared components.

### Phase 1: the design system (2–3 days; no visible redesign)

1. **Tokens:** the missing spacing, radius, type, semantic-colour, motion, size, elevation and opacity tokens from §6. Retune the type scale to §4 (page heading, card heading, button 16, tab label 12).
2. **Shared components:** the components in §5, in this order:
   1. `Button` kinds and a 52-pt height
   2. `IconButton` header variant and `ModalHeader`
   3. `SegmentedControl`, `SearchField`, `TextField`, `Checkbox`, `SwitchRow`
   4. `StatTile`, `ProgressBar`, `WeekStrip`, `MonthCalendar`
   5. `SectionHeader`, `GroupedList` / `ListRow`
   6. `EmptyState` / `ErrorState` / `Toast` / `StickyFooter`
3. **Move** the onboarding-parts controls into `src/ui/`.
4. **Rules and lint:**
   - A lint rule (or a test, like `split.test.ts`) that flags literal `fontSize`, `borderRadius` and font-family strings in `src/app` and `src/components`.
   - A test that no `radio`/`checkbox` role is used.

**Done 2026-12-01:** tokens (`space.xxs/ml/wide/huge` = 2/20/40/64; `radius.control/field/soft/round/sheet` = 12/14/16/20/28; `Txt` variants `heading` 26, `card` 17 bold, `small` 12, existing sizes unchanged; `face.*` for weights; `status` success/warning/error; `opacity`; `motion.sheetIn/sheetOut/fade`; `icon`; `control` heights and `minTouch`; `stroke`). `Button` kinds `accent`, `reading`, `destructive`; `HeaderButton`; `ui/controls.tsx` (`Segmented`, `Cell`, `PillRow`, `FadingScroll`, `Tick`, moved from onboarding-parts, imports updated); `ui/fields.tsx` (`SearchField`, `TextField`, `Checkbox`); `ui/stats.tsx` (`SectionHeader`, `StatTile`, `ProgressBar`, `WeekStrip`). Migrated: memorized-picker (search, fields, checkboxes, bars, Apply / Add range), memorized (Continue), khatm (Round, Lavender, Stat, week), You (gear, Stat, Heading, week), with `useLines()` borders there. No radio / radiogroup / checkbox role left; `src/lib/ui-guard.test.ts` ratchets literal `fontSize` / `borderRadius` / font-family strings per file and forbids those roles. Left for Phase 2: the type-scale retune (button 16, tab label 12), elevation tokens, `ModalHeader`, one `SegmentedControl` (tab semantics) over `Segments` / `Pills` / view tabs, `SwitchRow`, `MonthCalendar`, `GroupedList` / `ListRow`, `EmptyState` / `ErrorState` / `Toast` / `StickyFooter`, `TextField` in account / email-auth / social, `SearchField` in mushaf-search / reciters / group-find, `StatTile` in history / review / awards, `ProgressBar` for today's `dayBar`, the other round header buttons (juz, today, reciters, surah-info, tafsir), the destructive kind in group-settings / sharing-panel / settings, and the ~100 screen borders outside the migrated screens.

### Phase 2: migrate screens onto the system (3–5 days, highest traffic first)

1. Today, You, the mushaf and its settings, Recite / Read, Khatm, What you've memorized.
2. History, Streak, Review, Moments (one calendar, one week strip, neutral wording).
3. Settings, Account (one text field), the async sheets (catch and tell; announce).
4. Social (announce results, section-level failures, destructive kinds, chevrons that navigate).

Each migration screen goes through §20's workflow: before and after screenshots on the SE and a Pro Max, light and dark, and large Dynamic Type.

**Phase 2 done 2026-12-01 (both parts; typecheck, lint and 2,018 tests pass):**
- **New shared pieces:**
  - `ui/header` `ModalHeader`; `ui/controls` `SegmentedControl` (tablist; `Segmented` wraps it)
  - `ui/list` `GroupedList`/`ListRow`; `rows` `SwitchRow` `hint`/`disabled`
  - `ui/states` `EmptyState`, `ErrorState`, `Notice`, `announce`; `ui/calendar` `DayMark`/`CalendarLegend`
  - `shown` `NO_RECITATION`, `daySpoken`
- **Migrated:** the daily, Quran, reading and memorization screens and mushaf settings onto these and tokens. The modal screens use `ModalHeader`.
- **Audit items fixed:**
  - **Social:** results announced, pressed rows, ⋯ for menu-only rows, destructive buttons, friend-juz and class-report wording.
  - **Failures:** the four quiet sheets now say when they fail.
  - **Wording and labels:** "No recitation" everywhere; review and moments speak days as words; the streak legend matches its art; the collection legend is read and its header shown.
  - **Small fixes:** Tanzil credited once; khatm progress in violet; Speed no longer clipped on a 375-pt phone; You lines wrap rather than truncate.
  - **Tafsir:** a load error is told from "no tafsir", and ayah-number spacing is mostly fixed.
- **Guard ratchet:** in src/app and src/components, fontSize literals went 97 → 50, borderRadius 59 → 18, font-family strings 54 → 3 (26 files still listed).
- **Seen:** You, mushaf settings, memorized, history, settings and tafsir on the SE (light); Quran, khatm, streak and the community error preview on the 17 Pro (dark). Nothing was tried with VoiceOver or large text, or behind taps.
- **Phase 2 close-out (2026-12-01):** `ui/fields` `OutlinedField` (label, hint, `@` prefix, trailing control, semibold) now draws the account, sign-in, delete-account and social fields; `StatTile` `layout="tinted"` (tone, unit, large, lipped, children) draws the Weekly insights, History and Awards figures; social `Segments`, group-new's Private/Public and class-report's sort are `SegmentedControl`; every stylesheet border on `color.*`/`hue.*` in src/app, src/components and src/ui moved to `useLines()` (which gained `rule`), except the tokens it does not carry; Community says one error when both its reads fail; tafsir numbers are spaced from quotes, brackets and stops on either side; the class page (`useClass(…, partial)`) shows its other sections when assignments or checks fail, with an error in that section only (report and student pages still fail whole). Guard total 71 → 65.
- **Left:**
  - **Week strips:** review, streak and moments keep their own strips: each day is a pressable with art (lit / freeze / unlit) and its own states, which `WeekStrip` does not draw; sharing needs a `renderDay` slot.
  - **Borders not in `useLines()`:** `dotRing`, `dotAhead`, `medalOff*`, `surface`, `raised`, `faint`, `muted`, `ledge` borders (streak, moments, awards medals, filters, juz-grid, social stack) and inline ones (khatm-moment, dev benches).
  - **Small items:** the You stat labels still small on an SE; Moments' scroll at large text; class-report's three sort labels shrink to fit on a 375-pt phone (not seen).

### Phase 3: refinement (ongoing)

- The P2 list.
- Duplicate facts removed.
- Skeletons where structure is known.
- Mushaf search hints and landing marks.
- Neutral missed-day wording everywhere.
- Tafsir ayah-number spacing.

**Phase 3 done 2026-12-01 (typecheck, lint and 2,076 tests pass):**
- **Phase 2 leftovers:**
  - `WeekStrip` takes `renderDay` / `slotOf` / `keyOf` / `style` / `dayStyle`. Weekly insights, Streak and the streak moment draw their own days through it, with the same art, labels and taps.
  - `useLines()` now also carries `muted`, `faint`, `surface`, `raised`, `dotRing`, `dotAhead`, `medalOffLine` and `lockedRing`. No stylesheet border on `color.*`/`hue.*` is left outside the dev benches (filters, moments, social stack, juz-grid, awards medals, streak, emblem, memorized-picker, khatm-moment).
  - You's stat tiles stack the icon over the figure on a phone narrower than 400 pt or at large text, with labels on up to two lines rather than shrunk.
  - The moments scroll at large text, with the button kept at the foot.
  - class.tsx is back to the repo's hand formatting; only the section-failure changes differ from HEAD.
- **Duplicate facts:**
  - You's level card shows the bar and one line (the into/needed and % row is gone).
  - The Achievements tile says Best streak instead of repeating the stat.
  - Weekly insights no longer repeats You's level card.
- **Contrast:** `src/lib/contrast.test.ts` computes WCAG ratios from `palettes`, in light and dark:
  - `text`/`muted` on canvas, raised and surface; each hue's `text` on canvas, raised and its own wash; `onArt` on the bright faces.
  - Every pair passes, so no token changed. The lowest are light coral.text on its wash (4.62), emerald.text on its wash (4.89) and muted on surface (5.02).
  - The test also keeps `faint` off words, except five checked files: week initials and future day numbers, each spoken whole, and the "not available" dashes.
- **Skeletons:** `ui/states` `Skeleton` breathes gently and stands still under Reduce Motion. It replaces the spinners on Account, tafsir text and the social `Loading`.
- **Large text (AX5) on the SE:** checked Today, You, Settings, Your plan, Khatm, Memorized, History and Mushaf settings.
  - Fixed: Today's quiet row was cut by the tab pill, so it is now one line through `Button` `maxScale`. You's "Your Quran journey" link overlapped its heading, so `SectionHeader` wraps. Memorized's "1 of 30 juz complete" was clipped, so that row wraps.
  - The other screens were fine.
- **VoiceOver:** `docs/VOICEOVER_CHECKLIST.md`, 14 steps for the owner on a device.
- **Left:**
  - On Today at AX5, Hudhud sits close to the slipping line.
  - You's Sign in subtitle truncates at AX5.
  - Not seen: large text on the Pro Max, dark mode, the moments and the skeletons running.
  - Review's and streak's literal font sizes; the rest of the P2 list; mushaf search hints and landing marks.

**Phase 3 finished 2026-12-01 (typecheck, lint and 2,076 tests pass):**
- Today at AX5: Hudhud's line keeps a gap that is a share of his size (`CHEER_GAP`) and grows at most 1.3× with text size (`CHEER_SCALE`; `Txt` now honours a passed `maxFontSizeMultiplier`). No per-device threshold.
- You's Sign in subtitle wraps (up to three lines) instead of truncating.
- Review and Streak take sizes from `Txt` variants and `radius.full`; only the streak card's 110-pt numeral is left (deliberate). Ratchet lowered.
- Mushaf search: hint, landing mark, Arabic-only note. Ayah sheet Copy says Copied. Account retry busy. Week ⓘ inline. Up next next step. Group find says "12 members". New group heading no longer repeats the title. Settings' Start over was already destructive.
- Seen: SE light at AX5 (Today, You), SE normal (search hint), 17 Pro dark (Today, You).
- **Still open:** the mushaf's "Marked memorized" Undo is still an Alert (an inline Undo needs a bar in the reader: design call); "Missed days? Try fewer minutes" in `ui/motive-notes.tsx` (the last "Missed": a wording call). Not seen: the search landing mark on device.

- **Polish (2026-12-01):** announcements load older pages by themselves as the list's end nears (`Page` `onNearEnd`, one read at a time, a spinner while it loads; the "Older" button is gone); the You khatm line is `color.text` with no opacity; Google/Apple colours are `brand` in `tokens.ts` (equal light/dark pairs) and `sign-in.tsx` reads them; `motion.tsx` `HUES` left as is: gradient stops of the `Blob` orb (art data), and `Blob` is used nowhere; Privacy/Terms live in About only: Settings' Legal row is gone and `/legal` redirects to About. AX5 on the 17 Pro Max (dark): Today, You, Settings, Khatm, Memorized fit; the You goal title wrapped to two lines instead of truncating.
### Phase 4: optional

- The P3 list.
- Contrast measured with a tool on every token pair.
- A VoiceOver walkthrough of each main flow on a device.

## App-wide pass (2026-12-01, evening)

Built on the two audits above; the standards it produced are `DESIGN_SYSTEM.md`, `COMPONENT_STANDARDS.md`, `UX_GUIDELINES.md`, `CONTENT_STYLE_GUIDE.md` and `QA_CHECKLIST.md`.

- **Voice:** every exclamation mark, "Let's…" line and "journey" removed; about 30 middle dots that joined clauses or a label and its count rewritten; `micro` (list section titles) is sentence case; forced capitals removed (backup sheets, You's kicker). `src/lib/voice.test.ts` keeps it so.
- **Errors:** `ErrorState` says "Couldn't load this" with one way on, no longer the catch-all twice.
- **Zeros:** Weekly insights shows no tiles for an empty week; Milestones shows only records that exist.
- **Screens:** the khatm start says what a khatm does (three facts, not three slogans) under one name; Account's line follows its heading; By heart dates no longer wrap; You's "Keep going" filler is gone; Today's card sets the page reference apart by weight; Find a group shows a group's whole name with its size beneath; Settings has a Mushaf row (journey 13); Read's timer starts with "Begin" like Recite and Lock in (journey 15).
- **Large text (accessibility-large on an SE):** Today's card, the partner week and board rows no longer clip.
- **Seen:** 42 screens on an SE in light mode as contact sheets; 12 of them again at accessibility-large text; Settings, Community, the partner screen and Activity in dark on a 17 Pro.
- **Not seen:** VoiceOver, Reduce Motion, right to left, a real device, anything behind a tap (sheets, the recitation's steps, moments in motion), dark mode for most screens.
- **Left open:** one index from the reader without stacking readers (journey 12: needs a tap-tested change to how the reader takes a new page); the return day after Shaky or Forgot (journey 10); fewer sheets on Your plan (16, owner's call); Today's reading card still joins title and page with a dot.
