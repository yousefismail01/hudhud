# Hudhud component standards

Build screens from `src/ui/*`. Look here before writing a component: if one of these fits, use it, and extend it with a variant rather than copying it. Values and tokens are in `DESIGN_SYSTEM.md`.

## The library

| Need | Component | Where |
|---|---|---|
| Text | `Txt` (variants) | `ui/type` |
| Primary, secondary, tertiary, destructive action | `Button` kinds `primary` / `go`, `outline`, `text`, `destructive` (`accent`, `reading` for those contexts) | `ui/core` |
| Icon-only action | `IconButton`; in a header `HeaderButton` | `ui/core` |
| Pushed screen's bar | `NavBar`; a modal's `ModalHeader` | `ui/core`, `ui/header` |
| A social page with its states | `Page`, `Loaded`, `Say` | `ui/social` |
| Rows of settings or links, rows of tasks | `GroupedList` + `ListRow` (`leading` for a tinted icon tile, `expanded` for a row that folds what follows); settings pages too (grouped, with headers) | `ui/list` |
| Rows of people | `Group` + `Row` / `PersonRow`; in a virtualized list `GroupCell` | `ui/social` |
| Tabs of one screen | `SegmentedControl` | `ui/controls` |
| One of a few answers | `Chips`, `Cell`, `PillRow`, `Tile` | `ui/social`, `ui/controls`, `ui/core` |
| A value set in steps (minutes, a date, an ayah, a time) | `Stepper` (one adjustable control to VoiceOver); "Use N min" is `adoptLabel`, always an outline button | `ui/controls`, `lib/goal-words` |
| Switch | `SwitchRow` | `ui/rows` |
| Text entry | `TextField`, `OutlinedField`, `SearchField`, `Checkbox` | `ui/fields` |
| Section heading with a link | `SectionHeader` | `ui/stats` |
| Figures and progress | `StatTile`, `ProgressBar` (the one bar), `ProgressRing` (the one ring), `WeekStrip`, `LessonBar` | `ui/stats`, `ui/data` |
| Days ahead as bars of minutes | `WeekChart`, `WeekLegend` | `ui/week-chart` |
| Calendar days | `DayMark`, `CalendarLegend` | `ui/calendar` |
| Bottom sheet | `Sheet` + `Choice` | `ui/sheet` |
| Confirmation, menu | `confirm`, `actionMenu`, `reportMenu` (native) | `ui/confirm`, `ui/action-menu` |
| Empty, error, loading, notice | `EmptyState`, `ErrorState`, `Skeleton`, `Notice`, `announce` | `ui/states` |
| Avatars and groups | `Avatar`, `AvatarStack`, `GroupMark` | `ui/avatar`, `ui/social` |
| Leaderboards | `BoardPicker`, `BoardEntry`, `Podium` | `ui/board` |
| Partners, the feed | `PartnerCard`, `PartnerWeek`, `FeedRow` | `ui/partner`, `ui/activity` |
| Hudhud | `BirdStage` + `Bird` | `ui/bird` |
| Bundled pictures | `Picture` (never React Native's `Image`) | `ui/picture` |
| The owner's art | `Art`, `KindArt`, `Scene`, `Emblem`, `MedalArt`, `PathNode` | `ui/art`, `ui/catalogue-art` |

## Rules for every component

**States.** An interactive component has default, pressed, disabled and, where they apply, selected and busy states. Pressed is visible at once (a lip pressing in, a face darkening, or `opacity.pressed`). A busy action cannot be started twice.

**Touch.** At least 44 × 44 pt. A row is at least 48 pt tall and grows with its text.

**Accessibility.**
- A choice is `accessibilityRole="button"` with `accessibilityState={{ selected }}`. No radio or checkbox roles on iOS.
- A label says what the control is; a hint says what it does when that is not obvious. A value that changes is announced (`announce`).
- A row that opens a screen shows a chevron. A row that opens only a menu shows ⋯. A row that does nothing shows neither.
- Something that looks pressable must act.

**Buttons.**
- One primary per screen or sheet. Secondary actions are `outline`; tertiary are `text`.
- Destructive actions use the `destructive` kind and either ask first (`confirm`) or offer Undo. Reversible actions do not ask.
- Labels are one to three words and say what happens: "Save", "Start review", "Add a friend".

**Sheets.** Always `Sheet`. One sheet whose content steps, rather than a sheet opened from a sheet. A sheet with a text field takes `keyboard`. Prefer a screen or an inline control when the choice is not light (the owner prefers fewer sheets).

**Lists.** More than about 30 rows, or a list whose length the user controls, is virtualized (`FlatList` / `SectionList` with `GroupCell`).

**States of data.** Every screen that reads something handles loading (a `Skeleton` in the content's shape, never a full-screen spinner), empty (why, and the next step), failure (what happened, and Try again), offline, and a refresh that fails while content is showing (keep the content, say so in one line). `Loaded` does this for social reads.

**Nothing without data.** A card, row or figure appears only when there is data behind it; rules for Today and You live in `src/lib/shown.ts`. Never a zero dressed as a statistic, a placeholder interaction or made-up content.

**Hudhud.** At most once per screen, large, never over what is being read to recite, never still unless Reduce Motion is on. He marks moments (a welcome, encouragement, a milestone, an empty state), not settings or data entry.

## Adding or changing a component

1. Check this table and `src/ui/`. Extend before adding.
2. Tokens only; both themes; all states.
3. If a screen needs a one-off, ask whether it is really one-off. Two uses make it shared.
4. Add it to this table.
