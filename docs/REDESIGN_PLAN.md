# Redesign plan

Written 2026-11-15. Status: awaiting approval. No application code changes until this plan is approved; after approval only the three prototype screens are built, and the rest waits for approval of those.

Reference: [REFERENCE_ANALYSIS.md](REFERENCE_ANALYSIS.md) (numbers such as #037 are screenshots in the reference folder). Current state: [APP_AUDIT.md](APP_AUDIT.md), [PRODUCT.md](PRODUCT.md), [DESIGN.md](DESIGN.md).

## 1. Direction

**Light you have earned.** A black page, and on it only two kinds of colour: what you have memorized, and what you have been rewarded for. Everything else is black, white and grey. This is the reference's central discipline, and it suits a hifz app: the Qur'an the reciter carries is the light on the page.

Two registers, one system:

- **Elegant and still** for memorizing and revising: black canvas, one focal object, serif voice, almost no chrome.
- **Bubbly and collectible** for rewards: flat, colourful, original shapes that pop, stack and gather.

What makes it Hifz's own, not a reskin of the reference:

| Element | Hifz's own form |
|---|---|
| Signature shape | **The arch** (mihrab), already on the recite screen, becomes the app's mark, its app icon and the frame for focus moments |
| Shape family | **Tokens** built from the arch, the eight-point star, the crescent, the dome, the lamp, the leaf and the drop: flat, two-tone, original. One per surah |
| Colour meanings | Emerald = solid and progress; gold = reward; blue = old review; coral-amber = slipping and rescue; a new sand tone = shaky |
| Streak drawing | **A strand of beads,** one per day, which lengthens and gains a larger bead at each milestone |
| Voice | "I am memorizing", "I recited", "kept solid": already the app's own |
| Never | People, faces, characters, or any depiction ruled out in `design/emblem-brief.md` |

## 2. Design system

### Tokens

| Group | Values |
|---|---|
| Canvas and surfaces | `canvas #000000`, `surface #161616`, `surfaceRaised #1E1E1E`, `hairline #2A2A2A` |
| Text | `text #FFFFFF`, `textMuted #9B9B9B`, `textFaint #6A6A6A` (3:1 minimum, decorative or disabled only) |
| Hues (each as `soft`, `base`, `bright`, `deep`, `ink`) | emerald, gold, blue, coral, sand, plus a muted "library" set (olive, ochre, navy, plum) for non-data tiles |
| Tint | A card or screen wash is its hue's `deep` at 12–20% over `surface` |
| Radius | `chip` full, `button` full, `card 28`, `panel 32`, `tile 36` |
| Spacing | 4, 8, 12, 16, 24, 32, 48. Screen margin 16; panel inset 8 |
| Elevation | None. Depth comes from surface steps and tint |

Final hue values are set during the prototype and checked for contrast on device.

### Typography

Two bundled families replace the system serif and system sans. Candidates, all open-licence:

| Option | Display (with italic) | Text |
|---|---|---|
| A (recommended) | Newsreader, display cut, semibold | Hanken Grotesk |
| B | Source Serif 4, display cut, semibold | Inter |

Both are prototyped on the three screens so the choice is made by eye. Scale:

| Token | Size / line | Use |
|---|---|---|
| `numeral` | 96 / 96, serif | Streak and level numerals |
| `display` | 34 / 38, serif | Screen headlines |
| `title` | 24 / 28, serif | Card and section titles |
| `voice` | 28 / 32, serif italic | "I am memorizing" |
| `body` | 16 / 22, sans | Default |
| `label` | 14 / 18, sans medium | Buttons, chips, rows |
| `caption` | 13 / 17, sans | Metadata |
| `micro` | 11 / 14, sans medium, uppercase, tracked | "9 DAY STREAK", axis labels |

Arabic surah names are shown beside the English ones in an Arabic typeface (candidate: Amiri or Noto Naskh Arabic). No Qur'an text is added.

### Components

| Component | Replaces or adds |
|---|---|
| `Screen`, `Panel`, `Card` (with `tint`) | `Card`, ad hoc containers |
| `Text` with the eight tokens, `italic`, `tone` | `T` |
| `Button` (primary, outline, text), `IconButton` (44 pt circle) | `Button`, three copies of the close button |
| `Chip`, `StatChip`, `SegmentedPill`, `Stepper` | Six chip styles, the ad hoc segmented control |
| `WeekStrip` (tokens in the days), `DayRing` | Current strip and ring |
| `Disc` (paper-cut, labelled) and `DiscField` | `Blob`, the ball chooser |
| `Token` (surah shape, sizes 24 to 220), `TokenStack` | `Emblem` coin |
| `ArchFrame` | `GlowShape` |
| `ProgressPill`, `SplitPill`, `ShareDiscs`, `TrendArea`, `DotGrid` | Five progress bars; new data views |
| `Tile`, `SlotRow` | New |
| `Sheet` (bottom sheet with dimmed backdrop) | `ActionSheetIOS`, `Alert` for choices |
| `ListRow`, `SettingsGroup` | Three list-row variants |
| `TabBar` | Current floating bar |
| `Beads`, `ConfettiDiscs` | Streak art, new |
| `Icon` | 30 direct `SymbolView` uses, with Android and web names in one place |

### Motion

| Pattern | Spec |
|---|---|
| Enter | Fade and 12 pt rise, 420 ms, ease-out; children staggered 60 ms |
| Press | Scale to 0.96 with a spring; release overshoots slightly |
| Hero | The chosen disc grows into the arch on Recite; the arch shrinks into the token on completion |
| Fill | Ring and pills fill over 900 ms |
| Ambient | Slow 5 s breathing on one focal object per screen, never more |
| Sheet | Rises 320 ms over a backdrop that dims to 60% |
| Reward | Discs drift in from the edges and settle; numerals count up |
| Reduced motion | Ambient loops off; hero and travel become cross-fades; counts appear without counting |

### Haptics

Our own design, since the reference gives no evidence.

| Moment | Feedback |
|---|---|
| Selecting a chip, disc or answer | Selection tick |
| Pressing the primary button | Light impact |
| Rating a recitation | Medium impact |
| A ring segment closing; a task done | Success |
| A streak bead added; an emblem earned | Success, then a soft second tap |
| A save failing | Error |

### Libraries

| Need | Choice | Status |
|---|---|---|
| Fonts | Font files bundled in `assets/fonts`, loaded with `expo-font` | `expo-font` already installed; the font files are new assets |
| Haptics | `expo-haptics` | **New dependency, needs approval** |
| Shapes, charts, gradients | `react-native-svg` | Installed |
| Animation and gestures | `react-native-reanimated` and `react-native-gesture-handler` for sheets, the disc field and hero moves; `Animated` elsewhere | Installed, currently unused |
| Backdrop blur behind sheets | Start with a plain dim; add `expo-blur` only if it looks flat | Possible new dependency later |
| Fluid colour fields | Layered blurred SVG; no Skia for now | None |

## 3. Screen-by-screen plan

Reference numbers show which principle each screen draws on, not what it should look like.

### Onboarding

| # | Screen | Redesign | Ref |
|---|---|---|---|
| O1 | Front | Three swipeable pages on one fixed button: a field of surah tokens ("Memorize the Qur'an"), a trend line with tokens ("Keep it for life"), a dot-field dome ("A plan built around your day") | #002–#004 |
| O2 | Goal | Three large discs to press: whole Qur'an, certain juz, keep what I have | #045 |
| O3 | Goal juz | A 30-dot grid; chosen juz fill with colour | #133 |
| O4 | Motives | Chips in grouped rows, multi-select | #009 |
| O5–O7 | Track, Why, Know intro | Three "pause" pages: serif line, one drawing (trend area; three tilted tiles; week strip filling) | #002–#004, #110 |
| O8 | Start | Three outlined pill answers under a left-aligned serif question | #307 |
| O9 | Memorized | By juz: the dot grid. By surah: a token list with search | #133, #046 |
| O10 | Strength | Per part, a three-way segmented pill in emerald, sand, coral | #138 |
| O11 | Reviewed | Outlined pill answers, with "set all" | #307 |
| O12 | Fact | Pause page: the tokens they just claimed gather into a cluster | #108 |
| O13 | Order | Two discs: from the end, from the beginning | #045 |
| O14 | Schedule | Week strip you tap to rest days; minutes as four large circles | #012 |
| O15 | Target | Outlined pill answers | #307 |
| O16 | Building | A dot field assembling into an arch; four quiet lines | #131 |
| O17 | Summary | The projected trend as an area chart; plan as hairline rows; minutes stepper in a sheet | #139, #026 |
| O18 | **Welcome (new)** | The Today screen itself with "Your plan is ready" and a tooltip on the ring | #013 |

Progress is a dotted line that fills, with back at the left. One decision per screen.

### Main app

| # | Screen | Redesign | Ref |
|---|---|---|---|
| M1 | Today | See prototype 1 | #037, #114 |
| M2 | Begin (choose a task) | Up to four paper-cut discs in task colours with dark serif labels; a floating bar names the focused task, its minutes and noor | #045, #052 |
| M3 | Recite: prepare and recite | See prototype 2 | #049 |
| M4 | Recite: self-assessment | Three discs: Solid, Shaky, Forgot, each showing its noor | #045 |
| M5 | Recite: complete | The arch settles into the token; "I recited"; noor and level chips; "Next" | #011, #053 |
| M6 | Streak celebration | Numeral, one warm line, the bead strand gaining a bead | #115–#117 |
| M7 | Streak goal | Outlined pill answers; chosen turns white | #307 |
| M8 | New emblem moment | Full screen: the token arrives among drifting discs; "Kept" | #112 |
| M9 | Journey | Thirty juz as a path of dots that become tokens; a segmented pill switches Path, Grid and Strength | #133, #141 |
| M10 | Juz detail | Page dot grid coloured by strength; a split pill of solid, shaky, slipping; tap a page for a sheet | #133, #142 |
| M11 | Edit sheet | Bottom sheet: four choices as pills, destructive one outlined in coral; replaces the iOS-only action sheet | #074, #106 |
| M12 | Awards | See prototype 3 | #197, #114 |
| M13 | Streak detail | Numeral, bead strand, month calendar of filled days, two stat chips | #116, #141 |
| M14 | Collection | All 114 tokens in a grid; unearned ones are dotted outlines; a detail sheet shows tier and next step | #197, #133 |
| M15 | Plan and settings | Serif title, hairline rows; minutes in a sheet. Leaves Awards | #284, #026 |

### States

| State | Treatment |
|---|---|
| Rest day | Dark ring with a crescent in the centre; "Rest today. Your streak is safe." |
| Nothing planned | Ring outline, one line, one button to Journey |
| All done | Ring full; tick; "*Done for today*"; the day's tokens beneath |
| Task no longer in plan | One line and a button back |
| Save failed | Coral line above the button; button reads "Try again" |
| Startup failed | Arch outline, plain explanation, "Try again" (from Milestone 1, Step 8) |
| Loading | In place: small grey text with two pulsing dots. The splash covers startup |
| First run, nothing memorized | Collection and Journey show dotted outlines and one inviting line |

### New screens the reference suggests (optional, need approval)

| Screen | Why | Ref |
|---|---|---|
| History | A timeline of recitations as tinted cards; the data already exists in `review_log` | #149 |
| Insights | Swipeable cards: strength shares as discs, pages over time, per-juz pills, recited-days calendar | #138–#143 |

These add a fourth tab. They are not part of "every existing screen" and are listed separately in the checklist.

## 4. Accessibility baseline

- Text contrast: 7:1 for body, 4.5:1 for muted, on every surface it sits on.
- Touch targets 44 pt or more.
- State is never colour alone: each strength level also has a mark and a spoken label.
- Dynamic Type: text scales; containers grow; display numerals are capped.
- VoiceOver: every disc, token and chart has a label; decorative art is hidden.
- Reduced motion as specified above.

## 5. Prototype: the three screens

Built as real, working screens on a branch, on the seeded simulator data, with both type options switchable. Nothing else in the app changes.

### Prototype 1: Today

- **Header:** week strip in which each recited day shows a small token of what was recited; today is ringed.
- **Headline:** serif, centred, states what is left: "Two to recite / *about 22 minutes*". (Moves away from the reference's question form.)
- **Day ring:** one segment per task in its task colour, softly lit when pending and full when done. Centre: white round button and "Begin" or "Continue".
- **Stat chips:** streak and level, as numeral-plus-label pills.
- **Today's tasks:** tinted cards, each with its small disc, serif title, Arabic surah name, minutes and noor; done cards show the rating.
- **Your hifz:** one panel: pages kept as a numeral, a split pill of solid, shaky and slipping, projected finish as a micro label.
- **Tab bar:** floating pill; the first icon becomes the arch.

### Prototype 2: Recitation

- **Prepare:** black screen; the arch in the task colour; "*I am memorizing*" over the surah name in colour; the ranges as hairline rows with page numbers; one line of instruction.
- **Reciting:** the same screen quietens: the arch breathes slowly, an elapsed time appears in micro type, everything else dims.
- **Self-assessment:** three discs rise from the bottom, Solid, Shaky, Forgot, each with its noor.
- **Complete:** the arch contracts into the surah's token; "*I recited*"; noor and level chips count up; "Next: …" and "Done".
- **Failure:** the coral line and "Try again" from Milestone 2.

### Prototype 3: Awards

- **Title:** "Milestones" in serif, with a settings icon button.
- **Stat chips:** streak, level, emblems kept.
- **Collection:** the newest tokens large and overlapping, the rest in a grid; unearned as dotted outlines.
- **Badges:** squircle tiles in the muted library colours with a white line symbol and a serif name; locked tiles are outlines with progress in micro type.
- **Records:** numeral cards, swiped horizontally with a tick scrubber.
- **Reward moments:** the streak beads and the new-emblem moment are built too, since they define the playful register.

Review is by screenshots on iPhone 15 Pro and a small iPhone, placed beside the reference screens they draw on.

## 6. Implementation order (after the prototypes are approved)

| Group | Contents | Depends on |
|---|---|---|
| A | Tokens, fonts, `Text`, `Button`, `IconButton`, `Card`, `Panel`, `Chip`, `Icon`, `Sheet`, haptics, motion helpers | Prototype approval |
| B | Today, Begin, Recite (all four stages), streak celebration, streak goal, new-emblem moment | A |
| C | Journey, Juz detail, edit sheet | A |
| D | Awards, Streak detail, Collection, plan and settings | A, tokens for all 114 surahs |
| E | Onboarding, all steps, and the welcome | A, B (it ends on Today) |
| F | States across every screen; app icon and splash | A–E |
| G (optional) | History and Insights | A |

Each group ends with the QA pass in section 8 and a review.

## 7. Checklist

| Screen | Designed | Built | Screenshot | Compared | Small + large | A11y | Reduced motion | Done |
|---|---|---|---|---|---|---|---|---|
| Today | ☐ | ☐ | ☐ | ☐ | ☐ | ☐ | ☐ | ☐ |
| Begin | ☐ | ☐ | ☐ | ☐ | ☐ | ☐ | ☐ | ☐ |
| Recite: prepare and recite | ☐ | ☐ | ☐ | ☐ | ☐ | ☐ | ☐ | ☐ |
| Recite: self-assessment | ☐ | ☐ | ☐ | ☐ | ☐ | ☐ | ☐ | ☐ |
| Recite: complete | ☐ | ☐ | ☐ | ☐ | ☐ | ☐ | ☐ | ☐ |
| Streak celebration | ☐ | ☐ | ☐ | ☐ | ☐ | ☐ | ☐ | ☐ |
| Streak goal | ☐ | ☐ | ☐ | ☐ | ☐ | ☐ | ☐ | ☐ |
| New emblem moment | ☐ | ☐ | ☐ | ☐ | ☐ | ☐ | ☐ | ☐ |
| Journey | ☐ | ☐ | ☐ | ☐ | ☐ | ☐ | ☐ | ☐ |
| Juz detail | ☐ | ☐ | ☐ | ☐ | ☐ | ☐ | ☐ | ☐ |
| Edit sheet | ☐ | ☐ | ☐ | ☐ | ☐ | ☐ | ☐ | ☐ |
| Awards | ☐ | ☐ | ☐ | ☐ | ☐ | ☐ | ☐ | ☐ |
| Streak detail | ☐ | ☐ | ☐ | ☐ | ☐ | ☐ | ☐ | ☐ |
| Collection | ☐ | ☐ | ☐ | ☐ | ☐ | ☐ | ☐ | ☐ |
| Plan and settings | ☐ | ☐ | ☐ | ☐ | ☐ | ☐ | ☐ | ☐ |
| Onboarding O1–O18 (18 rows when built) | ☐ | ☐ | ☐ | ☐ | ☐ | ☐ | ☐ | ☐ |
| States (8) | ☐ | ☐ | ☐ | ☐ | ☐ | ☐ | ☐ | ☐ |
| App icon and splash | ☐ | ☐ | ☐ | ☐ | ☐ | — | — | ☐ |
| History (optional) | ☐ | ☐ | ☐ | ☐ | ☐ | ☐ | ☐ | ☐ |
| Insights (optional) | ☐ | ☐ | ☐ | ☐ | ☐ | ☐ | ☐ | ☐ |

## 8. Quality pass, per screen

1. Run on the simulator; screenshot.
2. Place beside the approved prototype and the reference screens it draws on.
3. List differences in spacing, type, colour, alignment and artwork; fix; repeat.
4. Exercise every control, including failure paths.
5. Repeat on a small and a large iPhone.
6. VoiceOver walk-through; largest text size; reduced motion on.
7. `npm test`, `npm run typecheck`, `npx expo lint`.

A screen is done when the checklist row is complete, not when it renders.

## 9. What is preserved

- All routes and their parameters, the store, the database and every table, the plan engine and its constants, the reward rules.
- Existing progress loads unchanged. No migration is needed for the redesign.
- Business logic stays in `src/lib/` and `src/state/`; the redesign touches `src/app/`, `src/components/`, `src/constants/`, `src/emblems/` and assets.

## 10. Decisions needed

| # | Decision | Recommendation |
|---|---|---|
| 1 | **Emblems change character.** The current brief asks for struck-metal medallions, "serious and restrained, nothing cute". You now ask for "bubbly, charming, collectible" | Replace coins with flat two-tone tokens; keep the five tiers as colour treatments; revise `design/emblem-brief.md` to match |
| 2 | **Tokens for all 114 surahs.** 58 symbols exist; "no placeholder illustrations" rules out a generic star for the rest | A generated token for every surah from the shape family and colour pairs, so all 114 are finished and distinct; bespoke symbols are added on top as they are drawn and reviewed |
| 3 | **Discs with labels on them.** The reference prints serif labels on its discs; earlier today you disliked the balls and I moved the labels off | Prototype the paper-cut disc with labels on it, and decide on device |
| 4 | **Typeface** | Option A, confirmed by eye in the prototype |
| 5 | **Arabic surah names** in an Arabic typeface | Yes |
| 6 | **`expo-haptics`** | Approve |
| 7 | **Bead strand for streaks.** Beads evoke a tasbih | Your call on whether that association is welcome; the alternative is a chain of arches |
| 8 | **History and Insights** as a fourth tab | Yes, as Group G after the existing screens |
| 9 | **Today's headline** moves from a question to a statement of what is left | Yes: it is more useful and less like the reference |
| 10 | **Remaining correctness work** (midnight rollover, startup errors) and the unapproved streak milestone | Finish before Group B, since B rebuilds the screens those fixes touch |

## 11. Branches as they stand

| Branch | Holds | State |
|---|---|---|
| `main` | Baseline, Milestone 1 (keep completed tasks), Milestone 2 (atomic save) | Approved |
| `milestone-3/streaks` | Streak fixes | Reviewed, awaiting your approval |
| `design/orbs-and-type` | The orb restyle from earlier today, and these documents | The orb change is superseded by this plan if decision 3 goes the reference's way |
