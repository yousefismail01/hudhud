# Reference: Brilliant iOS (Oct 2026)

The owner's brief: "change everything to be like this". The reference is 132 screenshots in
the owner's folder `Brilliant iOS Oct 2026` (1180×2676, 3 px per point; on the old machine until it is copied to this one). Closeness is judged by eye,
screen against screen. We match the design language — layout, type, controls, shapes, colour logic,
the chunky lit-from-above artwork — never its artwork, branding, copy or mascot. Brilliant's green tutor
creature has no equivalent here: where it appears we use our own abstract, faceless mark (an
eight-point star) — since replaced by the owner's Hudhud kit.

Tone: one light design language everywhere; the deep-focus memorization moment (Lock in, `focus.tsx`)
is a dark variant of the same components on a deep canvas, like the reference's purple screen (#58);
streaks, completion, awards and the collection are the playful, colourful end. The helper character is
Hudhud, the owner's hoopoe (`src/ui/hudhud.tsx`), in the role the reference gives its tutor.

## Tokens (as built, `src/ui/tokens.ts`)

| Token | Value | Measured from |
|---|---|---|
| Canvas | `#FFFFFF`; settings-like pages `#F4F2F7` | #4, #116 |
| Text | `#121014`; muted `#6B6870` (5.3:1) | #4 (headings `#000`) |
| Typeface | Hanken Grotesk 400/500/600/700 (OFL), one face throughout, bold headings, slight negative tracking | rendered beside #111's "Foundational Math": closest of Hanken, Instrument Sans, Schibsted, Geist, Inter |
| Primary button | face `#363436`, lip `#050206`, 48 pt face + 4 pt lip, full pill, 16 pt side margin, white 17 pt bold label | #89 (face 144 px, lip 12 px, x 48) |
| Go button | the subject's colour: face `solid`, lip `deep` | #65 purple `#9C64F9`/`#672DC9` |
| Disabled button | `#F1F0F2`, label `#BAB8BD`, no lip, sunk by the lip height | #4, #36 |
| Outline | 2 pt `#E6E4E9`, cards have a 4 pt bottom edge | #65 card, #64 level card |
| Option tile | borderless `#F2F2F4`→`#F9F9FA`, radius 18, selected = diagonal wash to the hue's bright | #4/#5, #13 |
| Progress | 8 pt rounded track `#E7E7E9`, green `#2ECB5A` fill with a lighter top line; segments 5 pt apart | #8, #29 |
| Streak pill | `#FAFAFA` fill, 2 pt outline, bold count + bolt, 44 pt tall | #65 |
| Tab pill | white, 2 pt `#E9E7EC` edge, soft shadow, icon over 11 pt label, selected capsule `#F0EEF3` | #65 (selected `#F3ECFB`) |
| Result sheet | mint wash (correct), sand (shaky), coral wash (forgot) | #33, #32, #81 |

Hue ramps keep the app's fixed meanings — emerald = solid/progress, gold = new/reward, blue = old review,
coral = slipping/forgot, sand = shaky — retuned to the reference's saturation on white. Each ramp has a
vivid `base` for fills and art, a `solid` button face whose label passes 3:1 at 17 pt bold (gold and sand
take dark ink), a `deep` lip, a pale `wash`, and `text` for coloured words at 4.5:1 on white.
Brilliant's lime streak bolt becomes our gold (reward).

## Component inventory (built in `src/ui/`)

- `Lipped` — the chunky press primitive: a face on a darker lip; the face presses down onto the lip.
- `Button` (primary / go / outline / text, night variant), `IconButton` (bare glyph, or ringed), `Card`,
  `Panel`, `PressCard`, `Tile`, `StatChip`, `Wash` (gradient fill) — `core.tsx`.
- `Progress`, `StreakPill`, `PagerDots`, rings and week dots — `data.tsx`.
- Art — `art.tsx`: `Bolt`, `Mark`, `Platform` (path node), `Beam`, `FinishArt`, `KindArt` (mushaf on a rehal,
  lantern, stack of mushafs, prayer beads), `Sparkle`.

## Screen mapping

| Hifz | Reference screenshots | Notes |
|---|---|---|
| Onboarding (`components/onboarding.tsx`) | 3–20, 24, 25, 27, 56–57 | back chevron + segmented progress, question beside the mark, 2×2 tiles, pale Continue until chosen, centred interstitial lines, "Building your plan" loader (#24, #72) |
| Today (`(tabs)/index`) | 107, 64, 69 | a summary of the day: the next item's illustration, Hudhud on the edge of one card listing every item (art, kind, what it covers, minutes or a check), coloured Start for the next, quiet Memorize now / Log a session; a row opens its task in a sheet like the path's popover; streak pill top right; tab pill |
| Memorization / revision start (`begin`, `field`) | 64, 69, 29 | the chosen task as a lesson intro: illustration, bold title, body, Continue |
| Recitation (`recite`) | 29–38, 48, 52, 81, 84 | X, segmented progress, passage, ratings as tiles, result sheet rising tinted by rating, quit sheet (#84) |
| Completion | 39, 82, 103 | platform + beam art, "Recited!", total noor card(s), Continue |
| Streak moment / Streak (`streak`) | 40, 55, 104, 108–110 | huge numeral + bolt, week row of bolt circles, streak card, goal rows (#56–57) |
| Lock in (`focus`) | 58 (dark canvas), 29 | dark variant of the same components |
| Journey (`(tabs)/journey`) | 64, 68–71, 74, 83, 87, 106 | juz as LEVEL banners, platform nodes coloured by strength, bottom card with the selected node |
| Juz (`juz/[juz]`) | 111–113, 26 | catalogue-style list: header with art, rows with illustration + thin progress line |
| Week (`week`), History, weekly review (`review`) | 108, 116, 26 | progress tracking: outlined cards, week rows of circles, plain list rows |
| Awards, Collection | 105, 114–115, 63 | profile/league-style header, badge cards, emblem grid (emblem artwork untouched) |
| Community (`(tabs)/community`), friend, group, class | 105, 115 | everything social in one tab: friends as a leaderboard (your row in mint), groups and classes; a group's board and its khatm; detail pages are stack routes |
| Settings (`settings`), Your plan (`plan`), About (`about`), Legal (`legal`) | 116 | plain rows (`ui/rows.tsx`): line icons, grey values, chevrons, switches, hairlines; the plan's rows one level down in Your plan, each a sheet; quiet grey Log out, Legal, Start over and the version at the foot |
| Account (`account`) | 117, 121–124, 21–23, 130 | signed in: key-value rows, each a sheet (name, handle, avatar, email, password, export, delete with a confirming sheet); signed out: the sign-in panel |
| Startup error | 84 | Hudhud comforting, "Could not open", one line, Try again, Details |
| Level-up moment | 39, 63 | supplied badge |

## Route map (old → new)

| Screen | Before | Now |
|---|---|---|
| Today | tab 1 | tab **Today** (one scrolling list since 2026-12-02; the carousel before) |
| Journey | tab 4 (grid/path of juz) | tab **Quran** (catalogue of juz in sections of six) |
| Juz | pushed from Journey | pushed from Quran; now the path of page nodes |
| History | tab 2 | pushed from **You** (`/history`, same URL) |
| Friends | tab 3 | tab **Community** (`/community`): friends, leaderboards, groups, classes. `/friends` redirects there |
| Awards (Milestones) | tab 5 | pushed from **You** (`/awards`, same URL) |
| You | — | new tab: level, noor, streak, and rows to History, Weekly review, The week ahead, Streak, Milestones, Collection, Settings |
| Your plan | rows inside Settings | `/plan`, pushed from Settings (days, goal, order, finish date, focus, what matters, streak goal, mushaf, by heart, and the plan card with its minutes) |
| About, Legal | — | new: `/about`, `/legal`, pushed from Settings; Help and Report a problem leave the app (site page, mail) |
| Account | pushed from You | `/account`, from You and from Settings |
| Streak, Collection, Week, Weekly review, Settings, Lock in, Recite, Field, Begin, Friend | stack routes | unchanged routes; reached from You, Today and the flows |

Four tabs in the pill, in this order: **Today**, **Quran**, **Community**, **You** (the reference has three; the slot is 82 pt so four fit a 375-pt phone).

Every deep link that worked before still resolves: the moved tabs kept their paths.

## Hudhud placement

One Hudhud per screen, enforced by `BirdStage` (`src/ui/bird.tsx`): every `Bird` asks the screen's stage for the
single slot; the highest priority wins and the rest keep their space empty.

| Screen | Where | Mood |
|---|---|---|
| Onboarding front | in the framed hero, 44% of the width, flies in | `wave` |
| Greeting | centred, half the width | `wave` |
| Onboarding questions | beside the question, 30% of the width | `thinking` |
| Onboarding interstitials | standing on the chart card (38%), above the reasons (36%), centred (50%), inside the ring | `encourage`, `guide`, `proud` |
| Building your plan | beside the plan art | `thinking` |
| Plan summary | in the header wash | `proud` |
| Today | standing on the card's top edge, 30% of the width, greets once a day, tappable | `restingMood`; `sleep` as the hero on a rest day |
| Today, day finished | on the podium | `celebrate` |
| Recite, passage step | beside the bottom buttons, 24% | `reading`, quiet while reciting |
| Recite, rating step | centred above the question, 36%; not rendered once the sheet rises | `listening` → `guide` |
| Result sheet | rises with the sheet, 32% | director `solid` / `shaky` / `forgot` |
| Completion | standing on the podium | `celebrate` |
| Streak moment | beside the bolt, outside the popping art (`Pop` scales its children, so a Bird inside it would be measured mid-scale); seen landing correctly after the podium | `celebrate`, `proud` from 7 |
| Freeze earned | beside the shield | `proud` |
| Streak goal | above the question | `guide` |
| Startup error | centred | `comfort` |
| Lock in intro | the kit's lantern pose | `lantern` (none during the session) |
| Juz path | standing on the current node | `guide` |
| Streak screen | in the share card's corner | `celebrate`, `proud` from 7 |
| You | in the level card, 150 pt | `idle`, `proud` from 7 days |

## Tracker

"Done" means seen rendered on the iPhone 15 simulator with its interactions tried, and a side-by-side saved.

| Screen | Status | Reference | Side-by-side | Still different |
|---|---|---|---|---|
| Foundation (tokens, type, lipped controls, tab pill, light mode) | done | 4, 5, 65, 89 | — | — |
| Today (carousel) | done: seen on the iPhone 15, with relearning (+ then new lines), a long ayah (day 1 of 2), catching up / new waits / overdue flags, an absence (welcome back, review first) and an overloaded plan (minutes sheet), all from database states | 65–67, 41 | `b-home.jpg` | the Why? sheet stands in for the reference's tutor sheet (#41) |
| Recite: passage + rating | done: one- and several-section tasks, Lock in from recite and back, seen | 29, 52, 33 | `b-recite.jpg` | sections are chips under mushaf-style surah headings; Not today and Why? on the passage step |
| Result sheet + completion | done | 33, 39 | `b-result.jpg` | — |
| Streak moment | done (Hudhud outside the popping art so the stage can place him) | 40 | `b-result.jpg` | — |
| Freeze earned / covered-day notice | done: both seen on the device from real database states (6-day streak + recitation; frozen Wednesday) | 104 | `b-streak.jpg` | — |
| Streak goal | done: seen on the device (goal unset in the database) | 56, 57 | `b-streak.jpg` | — |
| Quran (catalogue) | done | 111–113 | `b-quran.jpg` | sections are juz ranges, not subjects |
| Juz (path) | done | 64, 68–71 | `b-juz.jpg` | header shows a node, not a course illustration; no soft wash behind the dock |
| You | done | 114, 115 | `b-you.jpg` | no league/leaderboard (Friends holds that) |
| Streak screen | done, share sheet not seen: on the iPhone 15 simulator (Expo Go) tapping share shows no sheet within 4 minutes and the app stops answering the accessibility tree; the same happens with a text-only `Share.share` (capture bypassed), so it is the simulator's share sheet, not the image capture. Needs a real device | 108, 109 | `b-streak.jpg` | — |
| Lock in (dark) | done: intro uses the kit's lantern pose; the session finishes back into the rating | 58 | `b-result.jpg` | — |
| Settings | done: rows for days, goal (with juz), order, finish date, streak goal, mushaf, each a sheet; "Applies from tomorrow" once recited. Seen end to end: days (tomorrow became a rest day in the Week ahead, today unchanged), order (Wednesday's new work moved to An-Nahl), mushaf (page references gone from Today at once), streak goal; goal and finish date only through the plan card's figures | 116 | `b-settings.jpg` | Start over is a grey row after a divider, like the reference's Log out |
| Onboarding (every step) | done: rebuilt and walked on the iPhone 15 from the front page to the plan summary, back several steps, part-of-juz section picker | 2–5, 8, 13, 24, 26, 27, 57 | `b-onboarding.jpg`, `b-onboarding-2.jpg` | goal/motives/start/order are the 2×2 grid on the supplied art; juz, days and minutes are small pale cells; target and mushaf are the #57 pill rows; strength/review are pale segmented cards; summary is the #26 header + path rows. Interstitial art is still the chart/ring, not supplied art |
| History | done: rebuilt from nothing, seen on the iPhone 15 with seeded history (month, week, all; day and week deep links; filters; entry sheet) | 39, 76, 108, 26 | `b-history.jpg` | no minutes per week (the log does not record duration), so the chart counts recitations; the entry sheet cannot list passages for page-era rows (the log stores a title only) |
| Weekly review | done: one recap screen (no auto-advancing story), seen with seeded history | 39, 108 | `b-review.jpg` | — |
| Week ahead | done: seen on the iPhone 15 | 76, 26 | `b-week.jpg` | the per-task short why shows on today only (future tasks have no engine reason yet) |
| Community (friends, groups, classes, group khatm) | done: the tab, a friend, a group with its khatm board, a class as teacher and student seen on the iPhone 15 Plus from preview fixtures (`?preview=`); not seen signed in | 105, 115 | — | the old link-based Friends screen and `friend.tsx` landing are replaced |
| Milestones, Collection | done: seen; every surah shown (drawn emblem or a plain tier-coloured medallion with its number) | 114, 111 | `b-awards.jpg` | medal art for badges is drawn (SF symbol in a gold disc) |
| Begin, Field | removed: every task starts in Recite from the Today carousel or the Juz path | — | — | — |
| Startup error | rebuilt, not seen on the device (it needs the database to fail to open) | 84 | — | — |
| Level-up moment | done: supplied badge, seen on the device after a recitation crossed a level | 39, 63 | `b-streak.jpg` | — |

### UX findings (docs/UX_FINDINGS.md), screen items

| # | Status |
|---|---|
| 1, 2, 66 counts disagree | fixed: sections everywhere (Quran, Juz, You); Friends shows the update's size as juz |
| 4 two birds | fixed: the rating bird is not rendered once the sheet rises |
| 6 start pre-selected | fixed: nothing chosen until tapped; Continue pale |
| 7 new lines never shown | fixed: "Open your mushaf at …, page N" on the passage step |
| 8, 17 ball picker, inert chip | fixed: Begin/Field removed; every chip opens its juz |
| 9 order after "Set up my days" | fixed: the button reads Continue |
| 10 rating subtitle | fixed: removed |
| 11, 12, 15, 26, 28, 63, 64 | engine or lib wording: with the engine agent. 11: Forgot on new lines now says "Not yet. Back tomorrow to learn." / "Good effort!"; 63: Today shows "Relearn", one label |
| 13 "sections" unexplained | partly: "section (ruku')" introduced once in the onboarding picker |
| 14 recite progress label | not changed |
| 16 ∞ | fixed: Week / Month / All |
| 18 three streak icons | mostly: the owner's streak mark everywhere a streak is shown, You's row included; the Streak goal row in Settings is a bolt SF Symbol like its neighbours, and the badge medals are drawn flames |
| 19, 23 Qur'an, six-day strip | fixed by the new front page |
| 20 plan in Milestones | fixed: only in Settings |
| 22 "1 days" | fixed |
| 24 Settings rows, "reminders" | fixed |
| 25 no skip on goal prompt | fixed: "Not now" |
| 29 onboarding roles | fixed: every choice is a button with the selected trait (iOS has no radio/checkbox trait: those roles reached VoiceOver as plain elements); seen as `button … [selected]` in the device's accessibility tree |
| 30 decorative icons announced | fixed: every SF Symbol in app, ui and components is hidden from VoiceOver (four more found in the sweep) |
| 31 six of seven days | fixed |
| 61 Dynamic Type on recite | fixed for the main screens at the largest size: Today's art gives up room so Start stays clear of the tab pill; You's stat tiles; Recite fits |
| 65 Not today celebration | fixed: no finished page while anything is skipped; "Skipped" with Undo in place |
| 67 Collection hides surahs | fixed |
| 68 green Back link | fixed |
| 69 Friends explains twice | fixed |
| 9 (prompt) weekly review pace | fixed: no auto-advance |
| 32, 33 one Forgot / coming back | Today says why where it happens (flags and Why?), and the welcome back reads `status.away` ("Welcome back! Review first") |
| 70 Reduce Motion | checked with Reduce Motion on in the simulator's Settings: Hudhud does not fly, hop or bob (frames compared); the breathing rings and confetti now respect it too |

## Artwork

Supplied by the owner and in use: Hudhud kit (`assets/mascot/`), path nodes (`assets/path/`), work heroes,
completion podium, streak marks, streak card background, freeze shield and level-up badge (`assets/art/`).

Still drawn by me, behind named components, and better supplied:
- Onboarding tile art for the motives "Fix my weak spots" and "Go at a pace I can keep", and the two order answers ("From the end", "From the beginning"): drawn stand-ins in `ui/onboarding-art.tsx` (`DRAWN`).
- The onboarding interstitial charts (`TrackChart`, `Ring`).
- Juz section icons on the Quran tab (currently path-node sprites).
- Milestone badges and the flame (`components/streak-art.tsx`), and league shields for Friends.
- Empty-state scenes (rest day uses Hudhud asleep).
- App icon and splash (the splash is the existing mark recoloured on white).
- The streak-goal beads (`Beads` in `ui/shapes.tsx`).

## Screenshot inventory

One row per screenshot. "Lip button" = full-width pill with a darker strip along the bottom.

| # | Screen | What it shows (component / state / interaction) |
|---|---|---|
| 1 | Splash | White canvas, black "Brilliant" wordmark centred. No other UI. |
| 2 | Welcome | Warm off-white canvas (#F6F4F3). Rounded hero video card (tutor plus a math overlay with mascot), serif two-line headline, grey body text. Green full-width "learner" pill, white "parent/teacher" pill, underlined Sign-in link. |
| 3 | Mascot intro | Back chevron only. Green-to-lime blob mascot "Koji" centred, two-line bold greeting. Dark charcoal Continue lip button, enabled. |
| 4 | Onboarding question (motivation) | Onboarding bar on its first sliver. Mascot plus question row. 2x2 grid of tall soft-grey gradient tiles with 3D icons. Nothing selected; Continue disabled (flat light grey, grey text). |
| 5 | Onboarding question (motivation), selected | Same as 4. "Professional growth" tile selected with a white-to-mint/teal diagonal gradient. Other tiles' labels dim to grey. Continue turns dark and enabled. |
| 6 | Onboarding: voice picker | Title plus subtitle, no mascot row. Two tall tiles (Melodic/Deep), mascot peeking over the Deep tile. "Voice on" toggle on (mint). Continue disabled. |
| 7 | Onboarding: voice picker, selected | Melodic tile selected with teal gradient and the mascot moved inside it; Deep tile is plain. Continue enabled. |
| 8 | Onboarding value prop | Speaker icon appears in the onboarding bar. Bold centred heading. Mascot overlapping an equation fill-in card with dashed blanks and a tray of number chips. Continue enabled. |
| 9 | Onboarding value prop | "Let's get started." Coordinate grid with glowing green crosshair lines, A/B point markers, large mascot. Continue. |
| 10 | Onboarding: age input | Mascot row with an info icon. Empty outlined text field (placeholder). Continue disabled. |
| 11 | Onboarding: age input, filled | "25" entered in the field; Continue enabled (dark). |
| 12 | Onboarding: subject choice | Mascot plus question with subtitle. Two tiles (Math with a blue 3D star, CS with a purple knot). Neither selected; Continue disabled. |
| 13 | Onboarding: subject choice, selected | CS tile selected with a white-to-lavender/violet gradient (bottom-right #BF98FF). Mascot now smiling, Math label dimmed. Continue enabled. |
| 14 | Onboarding social proof | Stacked photo cards (expert portrait with caption), mascot plus small-caps "experts from", greyed university logos. Continue. |
| 15 | Onboarding: programming level | Second bar segment starts. 2x2 tiles, each with a code snippet (purple/blue syntax) plus a title and two grey lines. None selected; Continue disabled. |
| 16 | Onboarding: programming level, selected | Beginner tile selected with the lavender gradient; other tiles' text greyed. Continue enabled. |
| 17 | Onboarding value prop | Bold heading over a network-graph illustration (pastel dots and lines, mascot in the centre). Continue. |
| 18 | Onboarding: time of day | 2x2 tiles with 3D sun/moon icons (morning, afternoon, nightly, another time). None selected; Continue disabled. |
| 19 | Onboarding: time of day, selected | "Nightly ritual" selected with a pink-to-violet gradient; others greyed. Second segment further along. Continue enabled. |
| 20 | Notification priming | Mascot perched on a mock iOS notification card ("about to level up"). Heading plus grey body. Dark "Allow notifications" lip button and white outlined "No thanks" lip button. |
| 21 | Sign-up | No progress bar. Heading. Outlined Google and Apple pills, "OR" divider, focused email field (thick dark border) with a "?" icon. Dark Sign up button, terms text, Sign-in link. |
| 22 | Sign-up form, partial | Email filled. Password and first/last name fields empty, Cloudflare "Success!" widget. Sign up disabled (light grey). |
| 23 | Sign-up form, complete | All fields filled (masked password, names). Sign up enabled (dark). |
| 24 | Loading | Lavender 3D grid tile with the mascot, bold "Creating your learning plan..." centred on white. |
| 25 | Learning plan reveal | Third bar segment starts; no back chevron. Small-caps eyebrow plus bold text. Rounded preview card (dark navy code puzzle) with the mascot peeking over its top edge. Continue. |
| 26 | Learning plan / course list | Lavender wash header with 3D icon, eyebrow, title, subtitle. Dark "START HERE" tag on a purple-gradient first course row; four more course rows faded/locked, joined by thin connector lines. "Start learning" button. |
| 27 | Motivational interstitial | Mascot centred with a bold two-line message. Continue (dark lip). |
| 28 | Transition animation | Blank white screen; mascot at the bottom rising on a soft lavender vertical light trail. |
| 29 | Lesson intro card | Lesson bar (green sliver). Phone-map illustration with "drive forward" chips, big bold lesson title, body text. Mascot avatar bottom-left beside a dark Continue lip button. |
| 30 | Lesson exercise: block programming | Instruction text. Card with "1 left" header, "Mission" tag, and an isometric map with a truck. Numbered program slots filled with outlined chips (blue text, grey bottom lip). Chip tray, "Start over". Mascot plus dark Check. |
| 31 | Lesson exercise: block programming | Same as 30 pixel-for-pixel except the mascot's animation frame (eye/pose). Check enabled. |
| 32 | Result sheet: incorrect (retry) | Bigger city map, 3 filled slots plus a dashed empty 4th. Pale-yellow bottom sheet: bold "Not quite.", tan "Get help" pill, mascot, yellow "Try again" lip button. |
| 33 | Result sheet: correct | Map card header turns into a mint "Deliveries complete!" banner; program lines get green checkboxes; Run pill. Mint sheet: "Correct!", green "+15 XP", grey "Why?" pill, green Continue lip button. |
| 34 | Lesson recap | Lesson bar full. Body text with bold keywords; card illustrating while/if code plus a node grid. Mascot plus Continue. |
| 35 | Skill check interstitial | Purple 3D check badge overlapping the mascot, bold "Skill check" label, centred on white. |
| 36 | Lesson exercise: drag to reorder | Progress shows only 3 dots (first grey). Bold-led instruction. Dark navy grid puzzle (robot, purple gem). 3 numbered command chips. No mascot; Check disabled. |
| 37 | Lesson exercise: drag to reorder | Chips reordered (middle chip moved). Check now enabled (dark). |
| 38 | Result sheet: correct | First progress dot turns green. Robot path drawn on the grid; checked command lines; Run pill. Mint sheet with confetti icon, "Correct! +15 XP", flag icon, full-width green Continue. |
| 39 | Lesson complete | Mascot above a glowing purple platform disc. Bold "Lesson complete!". Two stat cards: "155 TOTAL XP" with a green sparkle, and a lavender-tinted "3/3 SCORE". Continue. |
| 40 | Streak started | Yellow-to-lime gradient background, big 3D lightning bolt with the mascot, huge "1", bold title. Week row: Th filled lime with a bolt, F/S empty circles. Continue. |
| 41 | AI tutor chat sheet | Exercise dimmed above. Mascot at the top of a mint-gradient sheet with grabber and expand icon. Explanation text, two outlined reply buttons, "How can I help?" input with mic. |
| 42 | AI tutor chat, typing | Sheet raised. User typing in the input (teal send button) with the iOS keyboard open. Speaker and flag pills at top right. |
| 43 | AI tutor chat, thread | User message as a right-aligned grey bubble. Earlier reply buttons faded. New AI reply plus two new outlined option buttons; input at the bottom. |
| 44 | AI tutor sheet collapsed | Exercise visible again with teal outlines on the chips. Mascot plus a floating green "Continue" pill above the peeking sheet. |
| 45 | AI tutor voice mode | Floating Continue pill. Sheet message plus a voice input bar: X, green/blue waveform ticks, teal send arrow. |
| 46 | AI tutor thinking | Same layout; input shows a spinner "Thinking" and a stop button. Mascot smiling. |
| 47 | AI tutor reply | Response text in the sheet; input back to "How can I help?" with a stop square. Mascot overlaps the Run pill. |
| 48 | Lesson exercise: pick a table, correct | Algebra lesson. Two table tiles; the left is selected with a teal outline and a check badge. Mint sheet "Correct! +15 XP" with a grey "Why?" lip button and green Continue. |
| 49 | Bug-report tool (third-party) | Grey "New ticket" form: round back button, blue X, Ticket Type dropdown, empty Description, Email. Lavender Submit disabled. |
| 50 | Bug-report tool, filled | Type changed to suggestion and description typed; Submit enabled (saturated indigo). |
| 51 | Bug-report attachment sheet | Form dimmed. White bottom sheet "Add attachment" with four icon rows (screenshot, record, gallery, browse). |
| 52 | Lesson exercise: multiple choice, correct | Bar-model diagram (purple/blue/peach segments). 2x2 answer tiles; x=4 tile has a green outline, mint fill and check badge. Correct sheet; red recording dot overlay. |
| 53 | Bug-report tool with attachment | Screenshot thumbnail attached (with X) beside a "+" button. Submit enabled. |
| 54 | Bug-report confirmation | Exercise behind; white rounded sheet "Done. Your ticket was sent." with the vendor credit. |
| 55 | Streak toast over correct sheet | White card dropping from the top: big "1" with a lime bolt, message, two streak-charge slots. Correct sheet beneath with Continue in a lighter (pressed/dimmed) green. |
| 56 | Streak goal picker | Mascot, heading, grey subtitle. Three light-grey pill rows (streak length plus praise word on the right). None selected; "Commit to my goal" disabled. |
| 57 | Streak goal picker, selected | 3-day row selected with a white-to-violet left-to-right gradient; other rows' text greyed. Commit button enabled (dark). |
| 58 | Premium promo video | Deep purple radial background, "Brilliant Premium" wordmark, huge glowing mascot, black caption boxes. Speaker icon and loading ring at the top. |
| 59 | Paywall: comparison | Warm peach-to-white gradient, serif headline with purple "Premium". Benefits table: Free column with grey X icons; Premium column with a rainbow gradient border and orange check circles. Outlined "Remind me later" plus dark "Learn more". |
| 60 | Paywall: trial timeline | X close. Serif headline. Three steps (Today / In 5 days / In 7 days) on a gradient vertical line with icon nodes. Pastel bottom wash; dark "Start my free week". |
| 61 | Paywall: plan picker | 3D key icon, serif headline. Individual plan card selected (rainbow gradient border, "MOST POPULAR" purple tag, mascot peeking). Family card has a plain grey outline. Fine print; Start button. |
| 62 | Paywall: purchasing | Same screen dimmed grey with a black rounded HUD (spinner, "Completing purchase..."). Start button disabled. |
| 63 | Trial unlocked celebration | Burst of 3D items (bolt, key, gems, a "+45 XP" chip) from a glowing ring. Serif title, personalised grey subtitle. Continue. |
| 64 | Course path | Chevron-down, course icon, streak pill "1" with a lime bolt. Purple-outlined "LEVEL 1" header card. Purple 3D platform discs: done node with a check, current node with the mascot. Popover card with purple Start lip button. |
| 65 | Home carousel (card 1) | Streak pill. Course title with purple "LEVEL 1", big 3D illustration, page dots. Bottom card: mascot "Keep it going!", completed lesson row with check, purple "Continue course". Floating tab pill (Home selected grey capsule / Courses / You). |
| 66 | Home carousel (card 2) | Streak pill shows 3. Course with blue LEVEL 1 and a 3D magnifier illustration. Card lists Warm Up (mascot node) and Heights (locked grey). Blue Start lip button. Tab pill. |
| 67 | Home carousel (card 3) | Orange "RECOMMENDED" tag, orange LEVEL 1, 3D notebook-chart illustration. Card with an orange-ringed node and an orange Start button with a diagonal stripe sheen. Tab pill. |
| 68 | Course detail (orange theme) | Streak pill with a grey (not-yet-earned-today) bolt. Course icon, title, description, lesson/exercise counts. Orange-outlined LEVEL 1 card. Orange node with the mascot, a locked dumbbell node, and a collapse chevron button. |
| 69 | Course detail (purple), practice popover | Streak 4. Purple level card. Popover on a completed node: purple "Practice" lip button plus a circular restart icon button. |
| 70 | Course path, scrolled | Sticky purple Level 1 header. Node with the mascot, grey "Level Review" badge node. Level 2 header card at the bottom with an up-chevron; popover "Level Review" with a grey "Jump here" button. |
| 71 | Course path, locked level | Level 2 header now grey and sticky at the top. Locked grey node. Level 3 header. Popover "Level Review" with grey explainer and "Jump ahead" disabled. |
| 72 | Loading | White screen; pink-violet 3D blob with diamond sparkles, grey "Building personalized practice". |
| 73 | Lesson exercise: reorder | Practice mode: dots only, and the lightning icon is an unlit grey outline. Navy grid puzzle, 3 command chips. Check disabled. |
| 74 | Course detail (orange), jump popover | Streak 2. Course header with counts, orange level card. Orange-ringed "Reading Bar Charts" node; popover with a light-grey "Jump here" lip button over a peach wash. |
| 75 | Lesson intro card | Lesson bar empty. Mini colour bar chart with chunky monospace state labels, big bold title, body text. Dark Continue. |
| 76 | Lesson exercise: tap a bar | Pastel bar chart (yellow/pink/lilac/slate outlined bars). Nothing selected; "Start over" greyed; Check disabled. |
| 77 | Lesson exercise: tap a bar, selected | CT bar filled saturated yellow (selection = fill colour). "Start over" active; Check enabled. |
| 78 | Result sheet: correct | Selected bar keeps its yellow with a green check badge; other bars fade to grey outlines. Mint correct sheet with Why? plus Continue. |
| 79 | Lesson exercise: select two bars | Near the end of the lesson (bar full, 2 green dots, 1 grey). Sales chart, pastel bars, none selected. Check disabled. |
| 80 | Lesson exercise: two bars selected | Latte (purple) and Espresso (navy) bars filled saturated. Check enabled. |
| 81 | Result sheet: incorrect (final) | Red X badges on the chosen bars, others greyed; last dot turns dark grey. Light-grey sheet: red target icon, "Incorrect", flag. Small dark "Why?" plus large grey "Finish" lip button. |
| 82 | Lesson complete (orange) | Mascot over a glowing orange platform disc. "Lesson Complete!", "TOTAL XP 165" with a green sparkle. Continue. |
| 83 | Course path (orange) | Streak 3. First node now orange with a check. Current node with the mascot. Popover with an orange Start lip button. |
| 84 | Quit confirmation sheet | Lesson intro dimmed. White sheet: "Are you sure?", warning text, dark "Keep learning" lip button, red text "Quit". |
| 85 | Lesson explanation step | Outlier bar chart (navy spike) with bold keyword text. Mascot plus Continue in a lighter grey (just-appeared/pressed state). |
| 86 | Lesson explanation step, tutor tooltip | Same as 85. Small "Tutor help coming soon" chip above the mascot, which has a stopwatch badge; Continue at normal dark. |
| 87 | Course detail (blue), practice popover | Functions course header with counts, blue level card. Completed blue node. Popover with blue "Practice" lip button plus restart circle over a blue wash. |
| 88 | Lesson intro card | Bar empty. Big title, body with inline math, two bar models (lilac y-segments, peach x, blue constant). Continue. |
| 89 | Interactive stepper | Bar models filled with values on a grey track. Page dots 1/3. Back arrow square disabled (light grey); forward arrow black square lip button. Continue. |
| 90 | Interactive stepper, step 2 | Values updated; dots 2/3; both arrow buttons enabled (black). |
| 91 | Lesson exercise: pick a table | Two table tiles with light grey outlines. Nothing selected; "Start over" greyed; Check disabled. |
| 92 | Lesson exercise: pick a table, selected | Left tile selected: blue outline (#6691F0) plus pale-blue fill. "Start over" active; Check enabled. |
| 93 | Lesson exercise: numeric input | Equation, table with "?" in the last row, empty rounded input box after "y =". Check disabled. |
| 94 | Numeric input with math keypad | Input focused (blue border) showing 5. Custom math keypad sheet: operators row, digit row, undo/redo, arrow keys, delete, "Done". |
| 95 | Numeric input, filled | Keypad dismissed; input shows 5 with a grey border. Check enabled. |
| 96 | Result sheet: correct | Input box turns green-outlined with a check badge. Mint correct sheet with Why? plus Continue. |
| 97 | Lesson exercise: tap to answer | Table plus question. Three left-aligned outlined lip buttons (black 2px border, bottom lip) as answers; no Check button. |
| 98 | Interactive scroll table | Black-header table with a vertical slider (black thumb at top) to scroll through solutions. Continue. |
| 99 | Interactive scroll table, scrolled | Slider thumb mid-track; table shows large values. Continue. |
| 100 | Lesson exercise: dual sliders | Second dot is current (grey ring). Equation, two bar models, x slider (peach thumb) and y slider (purple thumb) with black value tags. Check disabled. |
| 101 | Lesson exercise: dual sliders, adjusted | x=3, y=2 tags; bars resize to match. Check enabled. |
| 102 | Result sheet: correct | Slider thumbs turn grey (locked); second dot green. Mint correct sheet with Why? plus Continue. |
| 103 | Lesson complete (blue) | Mascot over a glowing blue platform disc. "Lesson Complete!", TOTAL XP 175. Continue. |
| 104 | Streak charge earned | 3D black battery with a glowing lime bolt. Bold title, grey subtitle. Continue. |
| 105 | Leagues welcome | Orange 3D shield badge, title, "6 days left". Leaderboard rows: gold/silver/bronze rank chips, coloured initial avatars, XP right-aligned; user's row highlighted mint; outer rows faded. Outlined "What are leagues?" plus dark Continue. |
| 106 | Course path (blue) | Streak 2. Blue level card. Done blue node, current node with the mascot. Popover with blue Start lip button. |
| 107 | Home carousel | Course card: Warm up row checked (lavender check), Repeating Patterns current (mascot node), purple Start. Tab pill with Home selected. |
| 108 | Streak sheet | Home dimmed. White sheet: huge "2" plus lime bolt, two charge icons, share button. Weekday row: M and T filled lime circles with bolts, W/Th/F outlined grey. Grey stats card (Max streak / Lessons complete). |
| 109 | Share streak | Dimmed. Lime share card (mascot with bolts, giant "2", "day learning streak"). Bottom sheet "Share your streak": Messages (green), Save Image, More circular buttons. |
| 110 | Share streak, saved | Same as 109 plus a mint "Saved successfully" toast with a check at the top. |
| 111 | Course catalogue (Math) | Horizontal category tabs: rounded icon squares with labels; Math selected with a blue outline and blue underline bar. Category header with 3D icon. Course rows (illustration, name, thin progress) joined by connectors. Tab pill with Courses selected. |
| 112 | Course catalogue (CS) | CS tab selected: purple outline and underline, lavender header wash. Programming course rows. Tab pill. |
| 113 | Course catalogue (Science) | Science tab selected: yellow outline and underline, cream wash. Science course rows; one shows a progress dot. Tab pill. |
| 114 | Profile: leagues locked | Grey avatar circle, name, settings hexagon icon. Card: locked bronze/gold/silver 3D padlock badges, bold title, grey copy, grey "150 of 175 XP earned" progress pill. Tab pill with You selected. |
| 115 | Profile: league unlocked | Blue avatar. Card with an orange Hydrogen shield (next tier locked grey), league name, "6 days left". Leaderboard with the user's row in mint. Tab pill with You selected. |
| 116 | Settings | X plus centred title. Icon list rows with chevrons (Account, Premium, Notifications...), green iOS toggles for Sounds/Haptics. Divider, secondary rows, grey Log out/Legal, version text. |
| 117 | Account settings | Back plus title. Key-value rows with grey values and chevrons (Name, Age, Email, Password), then Export / Deactivate rows. |
| 118 | Change password | Three labelled empty fields (red asterisks), pale-yellow info callout. "Change password" button disabled (light grey). |
| 119 | Change password, enabled | Same fields (masked/empty); button enabled, solid black (flat, no visible lip). |
| 120 | Change password, success | Fields cleared; mint toast with a check "Password successfully changed" replaces the button. |
| 121 | Deactivate account | Reason checklist with square checkboxes, all unchecked. |
| 122 | Deactivate account, reasons checked | Three reasons checked (black ticks). Divider, then two radio options (temporary / permanent), neither selected. |
| 123 | Deactivate account, permanent | "Permanently delete" radio selected (black dot); Current password field and grey explanatory text appear. |
| 124 | Deactivate account, scrolled | Bottom of form: password field, blue reset link, yellow callout about the subscription, coral-red "Delete" button. |
| 125 | Logged-out welcome | Huge serif "Learn by doing" typographic illustration with code chips and dotted lines. Grey tagline. Green Continue lip button, text "Sign in". |
| 126 | Premium settings | Back plus title. Current plan details (grey dates), Manage Subscription row. Bold "Help" heading; outlined card with folder illustration and outlined "Browse help pages" pill. |
| 127 | Notification settings | Sections (Streaks, Leagues, Learning Reminders, News) with Mobile/Email column labels; black filled checkboxes, all checked. |
| 128 | Notification settings, saving | All checkboxes greyed out (disabled while saving); one shows a spinner in place of its checkbox. |
| 129 | Notification settings, saved | Checkboxes black again; Leagues Alerts Mobile now unchecked (empty rounded square). |
| 130 | Sign in | Centred title. Apple/Google side-by-side outlined lip pills, OR divider, empty Email/Password fields. Sign in disabled. Forgot-password link; Sign-up link at the bottom. |
| 131 | Sign in, filled | Email filled. Sign in enabled (dark lip button). |
| 132 | iOS widgets | Grey home-screen background with two rounded widgets: lavender "Thinking in Code / Warm Up" with a 3D node, and lime-gradient streak "2" with a bolt. |

## Recurring components (measured)

All values below were measured with Pillow `getpixel` at 1180 px wide.

- **Canvas**: pure white `#FFFFFF` almost everywhere. The welcome screen (#2) uses warm off-white `#F6F4F3`. Settings and the bug-report forms use light grey.
- **Primary text**: true black `#000000` for headings (sampled on #4). Body copy is near-black (~`#282828`). Unselected tile labels dim to ~`#6C6C6C`.
- **Primary lip button (dark)**: full width with 60 px side margins (x 60–1120, 1060 px wide). Face is 144 px tall, `#383838`–`#3A3A3A`. Lip is a 12 px near-black strip (`#010101`) under the face, so the button is ~156 px tall overall. Fully rounded (radius ≈ half the height; the corner reaches x=60 about 70 px down). Bottom edge sits at y≈2405 on a 2676 screen.
- **Disabled button**: flat `#F3F3F3`, label `#BFBFBF`, no lip. The face starts 12 px lower, so it sits where a pressed button would.
- **Coloured lip buttons**: each has a face plus a ~8–12 px darker lip.
  - Green Continue: face `#3FD265` / `#32CF5C`, lip `#16B242`.
  - Yellow Try again: face `#F7C83A`, lip `#B78900`.
  - Purple Start: face `#9F63FF`, lip `#692ECB`.
  - Orange Start: face `#FF8F25`, lip `#CE5E00`.
  - Blue Start: face `#4471FC`, lip `#123ACC`.
  - Grey Finish: face `#D4D2D5`, lip `#BAB7BA`.
- **Onboarding progress bar**: 3 segments, each ~295 px wide, ~20 px tall, fully rounded, 12–14 px gaps (x 135–430, 442–737, 751–1047, y≈257–277). Fill green `#2DCE56`, track `#E7E7E7`. Back chevron on the left; speaker icon on the right from #8 on.
- **Lesson progress bar**: X close, then one track (x≈195–818, ~624 px). Green `#2CCD56` fill on a `#E4EAE8` track. Three ~36 px dots (`#F2F2F2`, which turn green when passed or dark grey when failed). Lightning bolt is ~`#BBCE05` (lime) when lit, a grey outline in practice mode.
- **Onboarding option tiles**:
  - Size: ~512 x 683 px in the 2x2 grid, x from 60, ~37 px gaps, corner radius ≈ 32 px.
  - Fill: a soft gradient (`#F3F3F3` to `#F9F9F9`) with no visible outline.
  - Selected: diagonal gradient from near-white at the top-left to a tint at the bottom-right. Teal/mint ends at `#A7DED8` (top-right `#EBF0FE`). Lavender ends at `#BF98FF` (centre `#EAD6FF`, top-right `#F9E9FC`).
  - Unselected labels grey out once anything is selected.
- **Streak-goal pills (#57)**: the selected row is a horizontal gradient from `#F3F3F5` (left) through `#E5D4F7` to `#DDC1FF` (right). Unselected rows are flat `#F3F3F3`.
- **Answer tiles in lessons**: unselected have a ~6 px `#F1F1F1` outline on white. Selected/correct have a 4–6 px green `#15B541` outline, `#F4FCF7` fill and a green check badge at the top-right corner. Blue selection: `#6691F0` outline, `#EDF6FF` fill. Teal correct-table selection: `#5AB59F` outline, `#E6F8F4` fill.
- **Code/command chips**: white with a 5 px `#E8E8E8` border and an 11 px `#E8E8E8` bottom lip (chunky key look). Label is blue `#476CFB`.
- **Result sheets**: rise from y≈2045 with rounded top corners and the mascot at the left.
  - Correct: mint `#D3F2DC` to `#D7F6E0`.
  - Not quite: pale yellow `#FCE69E`, with a `#EFD993` "Get help" pill.
  - Incorrect: light grey `#E9E7EA`, with a dark `#302D31` Why? button.
- **Streak pill (top right of home/path)**: ~200 x 124 px (x 922–1122, y 183–306), white/`#FAFAFA` fill, 5 px `#E5E5E5` outline. Number in black, lime bolt `#D6ED2F` (grey bolt when today isn't done yet).
- **Floating tab pill**: ~820 px wide (x≈180–1000), ~165–235 px tall, white fill, thin `#E7E7E7` edge and soft shadow. Three icon-over-label items. The selected item is a grey capsule `#EFEFEF`, ~282 px wide.
- **Leaderboard**: the user's row is highlighted mint `#D8F7E1`. Rank chips are gold/silver/bronze rounded squares. Avatars are saturated coloured initial circles.
- **Path nodes**: 3D platform discs tinted per course (purple, orange or blue; grey when locked). Done nodes show a check, the current node carries the mascot, and labels sit to the right of each node. The level header is a white card with a 2px coloured outline plus a thicker bottom lip in the course colour. Popover cards are white rounded cards with a coloured lip Start button (or grey "Jump here" / disabled "Jump ahead").
- **Mascot ("Koji")**: green-to-lime blob with a white rounded-square face and a black square eye. It appears beside the question in onboarding, bottom-left beside Check/Continue in lessons, and on top of the current path node.

### Still to do

- Share sheet for the streak image: not seen (see the Streak screen row); needs a real device.
- Startup error: rebuilt but not seen on the device.
- History cannot show "Relearn" for past recitations: the engine logs relearning as kind `new` (`applyRecitation`), and the screen already reads a logged `relearn` kind as relearning.
- Findings 13 (sections unexplained beyond onboarding), 14 (recite progress label) and 15 (badge names, `lib/game.ts`) are unchanged.
- Kept longer than the copy rule: the front page headline "Memorize the Quran, and keep it for life" (the reference's welcome has a two-line headline), the Start over confirm ("This clears all your progress, noor and awards. It cannot be undone.": a destructive confirm), and the Friends share message (it is a message the reciter sends, not a screen).
