# Design: current system and recommendations

Part 1 records the design system as built on 2026-11-15. Part 2 is recommendations; nothing in it has been implemented. Proposed values are starting points to test on a device, not final.

Related: [APP_AUDIT.md](APP_AUDIT.md), [PRODUCT.md](PRODUCT.md), [ROADMAP.md](ROADMAP.md).

---

# Part 1: the system as built

## Identity

The app is dark only. Its idea is a black canvas lit by coloured objects: glowing balls, a mihrab arch, a flame, struck-metal coins. Chrome is almost colourless. Titles are set in a serif with italic phrases used as a voice ("I recited / *Al-Mulk, solid*").

What is already distinctive and worth protecting:

- Choosing a task by tapping a glowing ball that swells to fill the screen.
- The winding 30-juz path.
- The segmented daily ring.
- The emblem coins and their metal tiers.
- The serif-and-italic voice and the plain, warm copy.

## Colour

### Theme palette (`src/constants/theme.ts:8-28`)

| Token | Hex | Role |
|---|---|---|
| `background` | `#000000` | Canvas |
| `card` | `#161618` | Cards, tab bar, close buttons |
| `fill` | `#1F1F22` | Tracks, tinted buttons, inactive nodes |
| `line` | `#2C2C2F` | Hairlines; also used as disabled text |
| `text` | `#F5F5F7` | Primary text |
| `textSecondary` | `#9A9AA2` | Muted text, captions |
| `accent` | `#34D3A6` | Emerald: progress, done, selected |
| `accentBright` | `#8FF0D2` | Ring gradient only |
| `accentSoft` | `#0F3329` | Stepper buttons |
| `onAccent` | `#03241B` | Text on emerald |
| `gold` | `#E8C66A` | Reward |
| `goldSoft` | `#3A2F12` | Tier chip background |
| `flame` | `#F0CF7A` | Streak |
| `warn` | `#FFB454` | Amber: slipping |
| `warnSoft` | `#3B2A10` | Warning card |
| `shaky` | `#1D7A62` | "Shaky" pages in the juz grid |
| `pill` / `onPill` | `#FFFFFF` / `#000000` | The one white action on a screen |

`Colors.light` and `Colors.dark` are the same palette by design.

### Colour outside the theme

- **`HUES`** (`motion.tsx:60-65`): emerald, gold, blue and amber, each with light, mid and deep stops, used by blobs and onboarding.
- **`METALS`** (`emblem.tsx:22-43`): five tiers × eight tokens for the coins. A legitimate art palette.
- **Streak art** (`streak-art.tsx`): its own flame and badge gradients.
- **Dark ink on colour**: `#0A1A14`, `#06281F`, `#3B2600`, `#2B1B00`, each hard-coded where used.

### Problems

- **About seven golds**: `#E8C66A`, `#F0CF7A`, `#F2C94C`, `#E8B84A`, `#F2A93B`, `#D9AA3F`, `#EFD084`.
- **Meaning drifts.** The convention is emerald = progress, gold = reward, amber = slipping, blue = old review. In code:
  - Task kinds (`begin.tsx:14`): old blue, recent emerald, **new gold**, rescue amber.
  - Ratings (`recite.tsx:26`): solid emerald, **shaky gold**, weak amber.
  - Juz grid (`juz/[juz].tsx:28`): **shaky dark green**.
  - Onboarding choice colours are decorative.
- **Cold neutrals.** Pure black with blue-leaning greys reads as stock iOS dark. Warmth comes only from the glowing objects and the copy.
- **Cards barely separate** from the canvas: 1.16:1.

## Typography

No fonts are bundled. Titles use `ui-serif` on iOS (New York) and the generic `serif` elsewhere; everything else is the system face.

### The `T` scale (`ui.tsx:79-84`)

| Type | Family | Size / line | Weight |
|---|---|---|---|
| `largeTitle` | serif | 32 / 38 | 500 |
| `title` | serif | 23 / 29 | 500 |
| `headline` | system | 17 / 22 | 600 |
| `body` | system | 15 / 20 | 400 |
| `caption` | system | 13 / 18 | 400, muted |

### Sizes used outside the scale

| Size | Where |
|---|---|
| 104, 88 | Streak numerals (`streak-celebration.tsx:126`, `streak.tsx:198`) |
| 40 | Welcome headline (`intro.tsx:164`) |
| 34 | Onboarding headline, streak message, awards hero (three separate styles) |
| 30, 28, 26, 24 | Streak, Begin, Recite and Awards display lines |
| 19, 17, 16, 12 | Ball labels, back links, button labels, ball captions |

Sixteen sizes are in use against five tokens. `T` is used everywhere, but about twenty call sites override its size or family.

**Arabic** appears only as surah names in one onboarding list, in the system font at body size with no direction set.

## Spacing, radius, surfaces

- **Spacing tokens** (`theme.ts:39`): 2, 4, 8, 12, 16, 24, 32. Mostly followed. Off-scale values in use: 6 (six times), 10, 14, 18, 5, 3. The 2 token is never used.
- **Screen padding** is 16 on tabs and 24 in onboarding and the reward view. Vertical rhythm is 24 on Today, 12 on Awards, 16 on Streak.
- **Radius** has no tokens: about 22 distinct values. Container radii alone: 12, 14, 20, 22, 24, 26, 28, 32.
- **Surfaces**: about nine card looks and six chip styles. The only shadow in the app is on the tab bar: black on black, iOS only, effectively invisible.

## Components

### Shared primitives

| Component | Notes |
|---|---|
| `T` | Five types, `bold`, theme colour key |
| `Card` | Card colour, radius 26, padding 16. No variants |
| `Button` | Filled (white), tinted, plain; regular 54 high, small 44; disabled and busy states. No icon slot, no destructive variant |
| `Rise` | Fade and rise on mount, 520 ms, ease-out cubic, 18 px |
| `Pop` | Spring scale from 0 |
| `PressScale` | Scales to 0.95 on press |
| `Blob` | Gradient ball that drifts and breathes |

### Written more than once

| Pattern | Copies |
|---|---|
| Close button (36 px circle) | 3: Begin, Recite, Streak |
| Back link | 2 identical (Collection, Juz) and a different one in onboarding |
| Progress bar | 5, with heights of 6 or 8 and four different fills |
| Screen header (large title + caption) | 4 |
| Stat card (value + caption) | 2 |
| Divided list row | 3, with different heights |
| Chip or pill | 6 styles |
| Selected state | 4 treatments |
| Ring | 2, with different geometry |

### Press feedback

Of 30 pressable controls outside the primitives, 6 use `PressScale`; the other 24 show nothing when pressed.

## Motion

- **Library:** React Native `Animated`. Reanimated is installed and unused.
- **Entrances:** `Rise` (about 40 uses, staggered 80 to 800 ms) and `Pop` for one hero per screen.
- **Ambient loops:** blobs, the arch, the ring centre, the flame, two onboarding illustrations (2.2 to 2.6 s; flame 0.9 s).
- **Signature transitions:** the ball swelling into Recite; the streak count-up; the level bar fill.
- **Uneven:** onboarding, Begin, Recite and Streak are rich. Journey, Juz and Collection have no entrance motion and no press feedback. Today has the ring but no entrances.
- **No reduced-motion handling**, with six animations that loop forever.
- **No haptics.**
- Durations and easings are not tokens.

## Iconography and emblems

- **Icons:** SF Symbols through `expo-symbols`, 30 uses, none with a fallback for Android or web.
- **Questionable choices:** the Today tab is a plus sign; the tab bar has no visible labels.
- **Emblems:** 58 glyphs drawn on a 48-unit box and tinted through five `Ink` tokens, struck onto a coin whose metal shows the tier. Stroke widths range from 1.5 to 8, against the brief's "same line weight". The 56 undrawn surahs fall back to a generic star. Locked emblems are grey on grey at 1.38:1.
- **App icon and splash** are the Expo template.

## Accessibility

**Done well:** tab, radio and checkbox roles with state; `Button` exposes disabled and busy; the ring announces progress; badges are grouped and labelled.

**Contrast failures**

| Pair | Ratio | Where |
|---|---|---|
| White on emerald | 1.91 | Page numbers on solid cells, `juz/[juz].tsx:83` |
| White on amber | 1.76 | Page numbers on weak cells |
| `line` as text on card | 1.30 | Future and rest days in the calendar, disabled chevrons |
| Locked emblem | 1.38 | Collection |
| Light on deep gold / amber | 3.0 / 3.3 | Onboarding "why" cards |

Main text pairs pass comfortably (text on background 19.3, muted on card 6.5, emerald on card 9.5).

**Other gaps**

- **Touch targets under 44 pt:** close buttons (36), segmented control (34), streak pill (34), month arrows (about 37), weekday circles (42).
- **State shown by colour alone:** page strength in the juz grid, the slipping dot on Journey, rest days in the week strip, dimmed emblems.
- **Large text:** many fixed heights (pills, rating buttons, calendar cells, circles, the big numerals) will clip when the system text size is raised.
- **Screen readers:** decorative blobs, flames and badges are not hidden; the welcome screen reads out a list of surah names.

## Platform

| Platform | State |
|---|---|
| iOS | The design target; works as intended |
| iPad | Not configured; would run scaled |
| Android | Icons have no fallback; the juz page editor throws; the serif falls back to the generic face, likely without a medium weight |
| Web | As Android, plus "Start over" does nothing and content scrolls under the tab bar |

---

# Part 2: recommendations

## Direction

**Lamplight on a dark page.** Keep the dark canvas and the glowing objects, and warm everything around them: the neutrals, the type, the surfaces. The feeling to aim for is reading by a lamp before dawn: quiet, close, unhurried. That gives "warm" and "distinctive" without becoming cute, which also resolves the tension between the playful onboarding blobs and the emblem brief's "serious and restrained": the objects glow, the chrome stays calm, and nothing is cartoonish.

Three principles follow:

1. **Light means something.** Glow and saturated colour are reserved for the reciter's progress and rewards. Chrome never glows.
2. **One colour, one meaning,** on every screen.
3. **Every touch answers.** Anything pressable responds visibly, and the important moments respond physically.

## 1. One colour system

Merge `HUES` and the theme into one source, with each family defined once as a ramp (soft background, base, bright, deep, ink-on-colour).

| Family | Meaning, everywhere | Replaces |
|---|---|---|
| Emerald | Progress; solid | `accent*`, `HUES.emerald` |
| Gold | Reward only: noor, level, emblems, badges | Seven golds become one ramp |
| Flame | Streak only | Streak art gradients, `flame` |
| Amber | Slipping; weak; rescue | `warn*`, `HUES.amber` |
| Blue | Old review | `HUES.blue` |

Two meanings currently borrow gold and need their own answer:

- **Shaky** should be one colour on every screen. Recommended: a muted sand tone, clearly between emerald and amber, replacing both the gold in Recite and the dark green in the juz grid.
- **New memorization** should not be gold, since gold is reward. Recommended: emerald-bright (new growth), with recent review as the standard emerald.

Add the ink-on-colour tones to the theme so no screen hard-codes them.

## 2. Warmer neutrals

Shift the grey ramp from blue-black to brown-black, and lift surfaces enough to read as surfaces. Candidate values to test:

| Token | Now | Candidate |
|---|---|---|
| `background` | `#000000` | `#0B0A08` |
| `card` | `#161618` | `#1C1A17` |
| `fill` | `#1F1F22` | `#27241F` |
| `line` | `#2C2C2F` | `#38342E` |
| `text` | `#F5F5F7` | `#F6F2EA` |
| `textSecondary` | `#9A9AA2` | `#A69F94` |

Rules to hold whatever the final values:

- Card against background at 1.3:1 or better, or a hairline border on cards.
- Body text at 7:1 or better; muted text at 4.5:1 or better on every surface it sits on.
- A separate `textDisabled` token that meets 3:1, so `line` stops being used as text.
- The emblem metals and the emerald must be rechecked against the new canvas.

## 3. A complete type scale

Give every size in use a name, so no screen sets a raw size.

| Token | Size / line | Family | Use |
|---|---|---|---|
| `numeral` | 96 / 100 | serif 600 | Streak counts |
| `display` | 40 / 46 | serif 500 | Welcome, celebration headlines |
| `largeTitle` | 32 / 38 | serif 500 | Screen titles, onboarding questions |
| `title2` | 28 / 34 | serif 500 | Begin and Recite lines |
| `title` | 23 / 29 | serif 500 | Section titles |
| `headline` | 17 / 22 | system 600 | Row titles, back labels |
| `body` | 15 / 20 | system 400 | Default |
| `caption` | 13 / 18 | system 400 | Muted detail |
| `micro` | 12 / 16 | system 500 | Labels on coloured objects |

Add an `italic` flag to `T` for the serif voice. This maps sixteen sizes to nine.

**Two font decisions for you** (both add assets or a dependency):

- **Bundle a serif** so titles look the same on Android as on iOS. Without it, Android falls back to a generic serif.
- **Choose an Arabic typeface** for surah names now, and for Quran text if that is ever added. Arabic surah names beside the English ones, on Today, Recite, Journey and Collection, would do more for the app's character than any other single change.

## 4. Radius, spacing and elevation tokens

- **Radius:** `small` 6 (tracks, tags), `cell` 12, `option` 20, `card` 26, `full` (pills, circles). Five values in place of about 22.
- **Spacing:** keep the scale, add 6 or remove its uses, and drop the unused 2. One screen padding (16) and one section gap (24) for all tab and stack screens; onboarding may keep 24.
- **Elevation:** no shadows on a dark canvas. Use surface steps (`background`, `card`, `fill`) and hairlines. Remove the invisible tab bar shadow.

## 5. Motion tokens

| Token | Value | Use |
|---|---|---|
| `enter` | 520 ms, ease-out cubic | `Rise` |
| `step` | 320 ms | Onboarding slides, state changes |
| `fill` | 900 to 1100 ms | Ring, bars |
| `ambient` | 2600 ms half-cycle | Breathing objects |
| `press` | spring, 0.95 | `PressScale` |

- Respect the system's reduced-motion setting: stop ambient loops and replace travel with a fade.
- Give Today, Journey, Juz and Collection the same entrance rhythm as the flows.
- Add haptics at four moments: rating, ring segment complete, streak lit, emblem earned. (Needs `expo-haptics`.)

## 6. Shared components to extract

In priority order, each replacing the copies listed in Part 1:

1. `IconButton` (close, back, month arrows), 44 pt minimum target, press feedback.
2. `BackLink`.
3. `ProgressBar` (one height, a `tone` prop, optional animation).
4. `Chip` (tone, optional icon), replacing six pill styles.
5. `ScreenHeader` (title, caption, optional leading control).
6. `ListRow` and a divided list `Card` variant.
7. `StatCard`.
8. `SelectableOption` with one selected treatment.
9. `SegmentedControl` and `Stepper`.
10. `Button`: add an icon slot and a destructive variant; use it for the rating buttons.

Also: every remaining bare `Pressable` moves to `PressScale` or gains pressed styling.

## 7. Icons and brand

- Give every icon an Android and web equivalent using the per-platform name form that `expo-symbols` already supports, wrapped in one `Icon` component so the mapping lives in one place.
- Replace the Today tab's plus sign, and consider visible labels under the tab icons.
- Design a real app icon and splash. The mihrab arch already used on the Recite screen is the natural mark. Match the splash background to the canvas so there is no colour flash.

## 8. Accessibility baseline

- Fix the contrast failures: dark ink on emerald and amber cells, a real disabled-text token, a lighter locked emblem.
- All touch targets 44 pt or more.
- Never colour alone: add a mark or label for shaky, weak, slipping, rest day and fading, and include the state in the accessibility label.
- Replace fixed heights with minimum heights and cap scaling on the display numerals.
- Hide decorative art from screen readers.

## 9. Emblems

- Fix one stroke weight (or a small set) across all glyphs, as the brief asks.
- Show the 56 undrawn surahs in the Collection as locked placeholders so the set reads as 114, and fix the tier clock and celebration for them.
- Commission or draw the outstanding 56 against `design/emblem-brief.md`, with review by someone knowledgeable before release.

## What not to change

- Dark only.
- The glowing-object language, the ball chooser, the path, the ring, the coins.
- The serif voice and the copy tone.
- `T`, `Card`, `Button`, `Rise`, `Pop`, `PressScale` as the primitives; they are extended, not replaced.

## Glossary: one name per concept (2026-12-01)

The current glossary, with the voice rules, is in `docs/CONTENT_STYLE_GUIDE.md`; this table is the record of what was retired.

What the reciter reads, one word each (`docs/UX_JOURNEY_AUDIT.md`, terminology table). `src/lib/terms.test.ts` keeps the retired names out of `src/app`, `src/components` and `src/ui`.

| Concept | Name | Retired |
|---|---|---|
| A ruku', the unit of work | section | passage (on screens) |
| What is memorized, and its editor | What you’ve memorized | Edit memorized, Edit this juz, Check what you know, Add what you know |
| Ratings (recitation, setup, the editor, the juz path) | Solid / Shaky / Forgot | Strong, Forgotten |
| What the plan works toward (Your plan) | Aim | Goal |
| A dated goal | Goal(s), Add a goal | |
| The streak's number of days | Streak target | Streak goal |
| Starting a khatm | Start a khatm | Begin a khatm, Start a Khatm |
| The rating's confirm | Save | Check |
| Reward points | Noor (capitalised in titles and amounts) | |
