# Reference analysis: How We Feel (iOS)

Written 2026-11-15. This records what the reference actually does, so the Hifz redesign adapts its principles and not its artwork. The plan that follows from it is [REDESIGN_PLAN.md](REDESIGN_PLAN.md).

## Sources

- **Local screenshots (source of truth):** the owner's folder `How We Feel iOS Nov 2026` (on the old machine until it is copied to this one), 323 PNGs at 1180 × 2676, a Mobbin export. All 323 were reviewed. Numbers such as **#037** below are the file numbers in that folder.
- **Mobbin:** the same app, searched through the Mobbin connector for cross-checking. Nothing was found there that is not in the local set.
- The screenshots are not copied into this repository. They are another company's artwork; this project references them by number only.

## What the screenshots cannot tell us

These are gaps. Nothing below about them is asserted; where the plan needs them, it says "our own decision".

| Missing | Why it matters |
|---|---|
| **Motion.** No video. Transitions, timing and easing are not visible | Section 8 and 9 of the brief (transitions, microinteractions) cannot be read from stills. A few can be inferred from before/after pairs; they are marked *inferred* |
| **Haptics.** The only evidence is one "Haptic Feedback" toggle (#237) | Haptic patterns will be designed for Hifz, not copied |
| **Error states.** None in the set | Hifz error states will be designed from the app's own tone |
| **Loading states.** Only four: a spinner (#168, #264), "One moment please…" (#131), "Generating takeaways…" (#085) | Enough to see the principle (quiet, in place), not a system |
| **Dynamic Type, VoiceOver, reduced motion** | Accessibility behaviour is ours to define |
| **Small and large iPhones, iPad** | One device size only |
| **Two app versions are mixed.** Some screens have a floating pill tab bar with four icons (#037); others a labelled bar "Check in / Tools / Friends / Analyze" (#160) | We adapt the floating pill, which Hifz already uses |
| **Font names** | The typefaces are not identified in any screenshot. They are described by character below |

## 1. Layout and composition

- **One idea per screen.** Each screen has a single focal object (a ring, a shape, a number, a chart) with a serif headline, and very little else. Home (#037) is a week strip, a two-line question, one ring, one small chip.
- **Black canvas, content in "sheets".** The background is pure black. Secondary content sits in large rounded panels that nearly fill the width, with about 8 pt of black showing at the sides (#039, #138, #149).
- **Headlines are centred on hero screens and left-aligned on reading and question screens.** Compare #037 (centred) with #109 and #299 (left).
- **The primary action is pinned to the bottom**, full width, the same white pill on every screen (#008, #026, #108).
- **Vertical rhythm is generous and uneven on purpose:** large gaps around the focal object, tight grouping inside a cluster (label + value).
- **Edge-to-edge fields for choosing.** The emotion grid (#006, #052) bleeds off all four sides and pans; a floating bar at the bottom explains the current choice.

## 2. Typography

Two families and one treatment carry almost everything.

| Role | Character | Where |
|---|---|---|
| Display serif | High-contrast, slightly condensed, semibold, tight leading and tracking | Every headline: "How are you feeling this evening?" (#038), "Tools" (#197), card titles |
| Display serif italic | The same face in italic, used as a *voice*: "*I'm feeling*" above a coloured word | #053, #039, #241 ("*Inhale*") |
| Grotesk sans | Neutral, medium weight, slightly wide | Body, buttons, chips, list rows |
| Grotesk, uppercase, tracked | Small labels and metadata | "9 DAY STREAK" (#038), "COMPLETE SETUP" (#041), "LOW ENERGY — PLEASANT (6)" (#149), axis labels |
| Display numerals | Very large serif numerals as graphics | Streak counts 2, 3, 10 (#115–#117), lesson numbers (#258), "5" (#237) |

Observed habits:

- **Colour inside a headline.** One or two words take the colour of their subject: "proud & good" in yellow and green (#053), "*annoyed*" in red italic (#111).
- **Two-step emphasis in body text:** white for the statement, grey for the follow-on line (#040: "Ask if this feeling is serving you." / "To shift your focus, try this tool.").
- **Serif on coloured objects is dark, not white** (labels on the blobs, #045, #052).
- **About five sizes do the work:** a display size (about 34 pt), a card title (about 22 pt), body (about 15–16 pt), caption (about 13 pt), micro label (about 11 pt, uppercase). Sizes are estimates from 3× screenshots.

## 3. Colour and backgrounds

- **Canvas:** `#000000`. **Raised surfaces:** about `#181818` (tab bar, #037) to `#1E1E1E`.
- **Four signature hues,** each a soft vertical gradient, sampled from #045: red `#FE4C42`, yellow `#FFD04C`, blue `#789FFF`, green `#4CE39B`. Every piece of data in the app is one of these four.
- **Colour is information.** A check-in's colour follows it everywhere: the shape, the headline word, the week-strip dot, the card tint, the chart segment (#053 → #038 → #149 → #138).
- **Tinted cards.** A card takes a faint wash of its subject's colour, strongest at one edge: sampled `#1E1D14` for a yellow entry (#149). The wash is barely there; it reads as light falling on the card.
- **Screen-level washes for special modes:** a whole screen can take a dark tint of one hue: gold-brown for a summary (#085), deep green for a quote (#246), purple for a tool (#201), navy for breathing (#236).
- **Muted "library" palette** for the tools grid: olive `#394228`, ochre `#C89B44`, navy `#142C4F`, plum `#703955` (#197). Deliberately duller than the four signature hues, so content tiles never compete with data.
- **Rare full-colour moments:** the weekly review opens on a fluid, blurred field of all four hues with a thin diagonal line (#132, #137). Used once a week, so it stays special.

## 4. Spacing, radius, alignment

- **Screen margin:** about 16 pt for controls and text; panels inset about 8 pt.
- **Radii are large and few:** panels about 32 pt; cards about 28 pt; tiles are squircles of about 36 pt (#197); buttons, chips and the tab bar are full pills.
- **Buttons:** primary 56 pt high, full width, white with black text. Secondary is the same shape with a 1 pt grey outline and no fill (#090, #137). Tertiary is plain text ("Skip", "Leave", #026, #109).
- **Icon buttons:** 44 pt dark circles with a thin outline, top corners (#049: back and filters).
- **Chips:** 32–36 pt pills on a dark fill; selected chips take the subject's colour as a tint with coloured text (#010).
- **Hairlines, not boxes,** separate rows in lists and settings (#026, #284).

## 5. Components

| Component | Seen in | Notes |
|---|---|---|
| Week strip | #037, #038 | Seven circles under day initials; a filled day shows that day's shape, not a tick |
| Ring with centre action | #037, #038, #291 | Thick ring; fills with the colours of the day's entries; white "+" button and label in the centre; small streak chip beneath |
| Quadrant blobs | #005, #045 | Four overlapping discs, each drawn as two offset discs of the same hue so it looks cut from paper; serif label on top |
| Bubble field | #006, #052 | A pannable grid of discs; the focused one grows and takes a distinct shape; a floating bar gives its meaning and a round "next" arrow |
| Shape token | #008, #049, #053, #133 | Each emotion has its own flat, two-tone organic shape. Two emotions overlap as two shapes. The token appears at hero size, then tiny in strips, cards and calendars |
| Entry card | #149, #039 | Coloured title words, grey metadata, the token at the right, a tint of the entry's colour |
| Segmented pill | #138 | "W · M · ∞" with a lighter pill behind the selection; a matching pill steps through months |
| Insight card + scrubber | #138–#145 | One chart per card, swiped horizontally; a row of small ticks beneath shows position |
| Stat chips | #114, #160 | A large serif number beside a two-line grey label, in a dark pill: "4 unique feelings", "2 day streak" |
| Category tile | #197 | Squircle, muted colour, faint line pattern, serif title centred, count beneath |
| Saved-slots row | #197 | A horizontal row of dotted-outline squares with "+" that fill with what the user saves |
| Bottom sheet | #027, #074, #069 | Slides over a dimmed screen; title, a native wheel or large numeral, one white button; "×" top right |
| Question screen | #109, #111, #307 | Dotted progress line with "Leave"; serif question top-left; five outlined pill answers stacked at the bottom; the chosen one turns white |
| Settings list | #284, #300 | Serif title, hairline rows with a thin icon and an arrow, grouped under small grey headings |
| Tab bar | #037 | Floating dark pill, four thin-line icons, a lighter pill behind the current one; the first icon is a "+" drawn in the four hues |

## 6. Shapes, illustration, icons

- **Shape vocabulary.** Dozens of organic shapes, all built from circles, arches and rounded blocks, flat with a soft gradient: a shield, a clover, a half-dome, a notched disc, a cross (#008, #053, #133). They are the app's identity more than its logo is.
- **Dot fields.** Point clouds form spheres, rings and figures (#004, #040, #190, #234). They are quiet, monochrome or single-hue, and suggest breath and attention.
- **Line illustrations.** Single-weight white line drawings on a coloured field for tools and explanations (#201, #214, #276), sometimes with a solid yellow accent (#032).
- **Confetti of discs** for thanks and completion: flat circles of several sizes drifting in from the edges (#112, #313).
- **Interlocking rings** for streaks, one per day, in gradient strokes (#115–#117).
- **Icons** are thin, single-weight line icons; none are filled.
- **Not adaptable to Hifz:** the human point-cloud body (#017, #039), characters with faces and legs (#044, #273), and photographs of people (#125, #258). Hifz does not depict people; see the plan.

## 7. Progress and data

- **The ring is the day.** It fills as check-ins are made, in their colours (#037 → #038).
- **Proportion as overlapping discs** sized by share and labelled with a percentage (#138).
- **Pill bars** split into coloured segments by category (#142, #143); empty rows keep a dark pill so the grid stays even.
- **Area chart** with thin stacked gradients over a hairline grid (#139).
- **Calendar of tokens:** a month or week grid where each filled day shows its shape (#133, #141).
- **Score bars** with the number inside the coloured part (#148, #154).
- **Counts are typographic:** a big serif number, never a gauge.

## 8. Transitions (inferred from sequences)

- **Hero continuity.** The chosen disc in the bubble field (#052) becomes the large shape on the next screen (#053), and that shape becomes the small token in the header after scrolling (#095) and in the week strip (#038). The object carries the user from screen to screen.
- **Sheets rise over a dimmed, still-visible screen** (#073 → #074).
- **Step sequences auto-advance with a play/pause control and a segmented progress pill** (#133–#137, #277–#279).
- **Text builds in two beats:** headline first, then the supporting line (#002–#004 read as a three-page intro with the same button fixed).

## 9. Microinteractions (visible evidence only)

- A selected chip takes colour immediately (#009 → #010).
- The floating explainer bar changes text and its arrow button turns white when a choice is valid (#006 → #007, #051 → #052).
- Answer pills invert to white when chosen (#307 → #308).
- A "Continue" button is grey until the input is valid (#311 → #312).
- Tooltips are small white speech bubbles with a tail (#013: "Swipe down to complete set-up").
- A count badge sits on the attachment button (#049: "1").

## 10. Haptics

Not observable. One toggle exists for breathing exercises (#237). Hifz's haptic patterns are specified in the plan as our own design.

## 11. Onboarding progression

1. **Three-page intro** (#002–#004), each a full-bleed visual with one centred line and the same button.
2. **Do the real thing first** (#005–#008): the first check-in happens before any setup question.
3. **Celebrate it** (#011: "First check-in complete", ring with a tick).
4. **Then set up** (#012: reminders as four large circles; #026: reminder times).
5. **"You're all set"** on the real home screen, with a tooltip for the next gesture (#013).
6. **Later, optional cards** on home offer more setup one at a time: "Build your habit with a widget", "Get richer insights" (#041, #042), each with "Ask later".

The principle: value before questions, and never more than one decision per screen.

## 12. Empty, loading, success, completion

| State | Example | Treatment |
|---|---|---|
| Empty day | #297 | The ring is there but dark; the question still invites |
| Empty list | #164 | One round "+" with a line of grey text under it |
| Empty slot | #197 | Dotted outline with "+" |
| Empty insight | #130 | A tick and "Insights will show in your weekly review" in the card that will hold them |
| Loading | #131, #085 | A line of small grey text, in place, with a pulsing pair of dots |
| Success | #011, #244 | A tick replaces the "+"; one italic word ("*Well done*") |
| Completion | #112, #137, #223 | A new full-screen composition with a serif line, then one button |
| Streak moment | #115–#117 | A large numeral, a short warm line, a drawing that grows with the count |
| Caught up | #044 | An illustration and two short lines: "You're all caught up / Be kind to yourself today" |

## How it makes ordinary actions feel delightful

1. **Choosing is touching an object.** You never pick from a list when you could press a coloured thing.
2. **Your choice becomes a possession.** The shape you chose stays with the entry forever and shows up small wherever that entry appears.
3. **Colour means something, always the same thing.**
4. **Every finish gets a moment,** scaled to its size: a tick for a step, a full screen for a week.
5. **Restraint makes the colour land.** Almost everything is black, white and grey; colour is spent only on the user's own data and on rewards.
6. **The copy is short and kind.**

## Principles to adapt

1. One focal object per screen, on black.
2. A display serif with an italic voice, a neutral grotesk, and tracked uppercase micro labels.
3. A small fixed set of meaning-bearing hues; everything else neutral.
4. A family of original flat shapes that represent the user's own items and travel with them.
5. Tinted cards and screen washes instead of borders and shadows.
6. One primary button, always the same, always at the bottom.
7. Data shown as discs, pills, tokens and numerals, never as dashboard widgets.
8. Value before setup; one decision per screen.
9. A reward moment for every completion, sized to the achievement.

## What must not be carried over

- Any How We Feel shape, illustration, icon, photograph, logo or sentence.
- The exact four hues as a set. Hifz keeps its own colour meanings (emerald, gold, blue, amber) and tunes them.
- Depictions of people, faces or anthropomorphic characters.
- The emotion vocabulary and the "I'm feeling" phrasing. Hifz already has its own equivalent ("I am memorizing", "I recited").

## An honest observation about the current app

The existing Hifz app is already built on this reference's structure, closely:

| How We Feel | Hifz today |
|---|---|
| Week strip, "How are you feeling this afternoon?", ring with "+" and "Check in", streak chip (#037) | Week strip, "What will you recite this afternoon?", ring with "+" and "Begin", streak pill |
| Four coloured blobs, "Tap the color…" (#045) | Four coloured balls, "What will you recite right now?" |
| Shape + "*I'm feeling* proud" (#049) | Arch + "*I am memorizing* Al-Mulk 1–5" |
| Floating pill tab bar with "+" (#037) | Floating pill tab bar with "+" |

So the gap is not layout. It is craft and completeness: the typefaces, the flat paper-cut rendering of shapes, the shape tokens that travel with data, the tinted cards, the data views, the reward moments, the sheets and the consistency. Two consequences:

1. **The Today screen is closer to the reference than "inspired by" should be.** The redesign should make it more Hifz's own, not more similar. The plan proposes how.
2. **Two things I changed earlier today ran against this reference.** I softened the balls into haloed orbs and moved their labels underneath; the reference uses flat paper-cut discs with dark serif labels on them. What read as "weird" was most likely the glossy 3D rendering and the system serif, not the idea. The prototype will settle it on a real device.
