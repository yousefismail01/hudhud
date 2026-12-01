# Hudhud design system

The single source of truth for how Hudhud looks. The values live in code (`src/ui/tokens.ts`, `src/ui/type.tsx`, `src/ui/core.tsx`); this page says what exists and when to use it. The owner's principles are in `DESIGN_STANDARDS.md`; component rules are in `COMPONENT_STANDARDS.md`; words are in `CONTENT_STYLE_GUIDE.md`.

A screen never writes a colour, a font size, a radius or a font family. If a token is missing, add it to the system first. `src/lib/ui-guard.test.ts` ratchets literal sizes per file: a new file starts at zero.

## Colour

Every token in `tokens.ts` is a `[light, dark]` pair. The dark value is designed for the dark canvas, not inverted.

| Role | Token | Notes |
|---|---|---|
| Page background | `color.canvas` | |
| Raised surface (cards, lists) | `color.raised` | One level above the canvas. No surface sits on another raised surface. |
| Quiet fill (chips, pressed rows) | `color.surface` | |
| Text | `color.text`, `color.muted`, `color.faint` | `text` holds 4.5:1 on `canvas` and `raised`. `faint` is for chevrons and decoration, never for words. |
| Meaning | `hue.emerald` solid, progress, recent review; `hue.gold` new and reward; `hue.blue` (indigo) old review; `hue.coral` slipping, forgot, relearning, errors; `hue.sand` shaky, warnings; `hue.violet` reading | One accent per screen. A hue carries meaning; it is never decoration. |
| Status | `status.success`, `status.warning`, `status.error` | Names for the hues above. |
| The viewer's own row | `color.you` | |
| Text on the owner's art | `color.onArt` | |

- Colours read in JavaScript (SVG fills, Animated interpolation) use `usePalette()` or `resolve(token, useScheme())`, never `color.*`.
- Border colours come from `useLines()`: iOS resolves a dynamic border colour against the phone's appearance, not the app's.
- Status is never colour alone: a word, a symbol or a shape says it too.

## Type

One typeface, Hanken Grotesk. Sizes come from `Txt` variants, weights from `face` (`regular`, `medium`, `semibold`, `bold`).

| Variant | Size / line | Use |
|---|---|---|
| `numeral` | 96 / 100 | One large figure (a streak). Does not scale. |
| `display` | 30 / 36 | A screen's hero heading. At most one per screen. |
| `heading` | 26 / 32 | Page heading. |
| `title` | 22 / 28 | Section heading on a long page; a sheet's title. |
| `card` | 17 / 22 bold | A card's or a row group's heading. |
| `body` | 16 / 23 | Sentences. |
| `label` | 16 / 21 | Rows, buttons, controls. |
| `caption` | 14 / 19 | Supporting lines and metadata (muted by default). |
| `small` | 12 / 16 | The smallest legible text; use sparingly. |
| `micro` | 13 / 16 semibold | A list section's heading. Sentence case: nothing is forced to uppercase. |
| `arabic` | | Arabic names in running text. Quranic text is drawn only by the mushaf's own fonts. |

Text scales with Dynamic Type up to 1.6× (1.3× for `display`). Layouts must wrap rather than clip at the largest size.

## Space, size and shape

| Token | Values |
|---|---|
| `space` | 2, 4, 8, 12, 16, 20, 24, 32, 40, 48, 64 (`xxs` to `huge`) |
| `margin` | `screen` 16, `panel` 12 |
| `radius` | `control` 12, `field` 14, `soft` 16, `tile` 18, `round` 20, `sheet` / `card` 28, `panel` 36, `full` |
| `control` | `minTouch` 44, `small` 44, `field` 48, `button` 52, `primary` 56 |
| `icon` | 13, 16, 18, 20, 24 (`xs` to `xl`) |
| `stroke` | `hair` 1, `chosen` 1.5, `strong` 2 |
| `opacity` | `pressed` 0.5, `pressedFace` 0.7, `disabled` 0.4 |

- Related items sit 8–12 apart, components 12–16, sections 24–32.
- Every touch target is at least 44 × 44 pt, by size or by `hitSlop`.
- Icons are SF Symbols, `semibold` beside labels. A decorative symbol takes `accessible={false}`.
- Depth is a thin outline and a 3-pt lip under chunky controls (`lip`, `outline`). No drop shadows, glows or gradients for decoration.

## Motion and feedback

| Token | ms | Use |
|---|---|---|
| `motion.fade` | 200 | Content appearing or changing. |
| `motion.sheetIn` / `sheetOut` | 200 / 150 | Sheets. |
| `motion.step` | 320 | A step forward in a flow. |
| `motion.enter` | 420 | A screen's entrance, a celebration arriving. |
| `motion.fill` | 900 | A progress bar filling. |
| `motion.breathe` | 5000 | Slow loops (a skeleton, Hudhud at rest). |

- Motion says what changed. Nothing bounces for its own sake, and nothing delays an action.
- Under Reduce Motion: no flights, hops or loops, and nothing advances by itself.
- Feedback goes through `feel` (`src/ui/core.tsx`), one name per event: `select` (a choice, a row), `press`, `commit` (a primary action), `toggle`, `success`, `error`, `rated`, and the reward events (`task`, `day`, `streak`). Moving around is felt, not heard. Sounds are for the recitation, errors and rewards.

## Surfaces and layout

- Grouped lists (`GroupedList`, `Group`) for rows of the same kind. A card only for content that is genuinely one distinct thing.
- No card inside a card. No pill, badge or icon that says nothing.
- One primary action per screen or sheet. It is the only filled button in view.
- Content keeps clear of the tab pill (`TabInset`) and the safe areas.
- Light and dark are both designed. Check the smallest and the largest iPhone in each.
