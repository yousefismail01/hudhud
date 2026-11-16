# Hifz Onboarding Tiles and Plan Illustration

19 transparent PNGs, each **1254 × 1254 pixels**, sharing the original Hudhud-inspired flat layered 2.5D look and upper-left lighting. All assets contain no in-image text; add dynamic labels in React Native.

## Goals (3)
- `goal_whole_quran.png` — a full mushaf book
- `goal_certain_juz.png` — three juz volumes, center highlighted
- `goal_keep_memorized.png` — protected memorization book

## Motives (7)
- `motive_build_habit.png` — repeat calendar
- `motive_stop_forgetting.png` — memory pages tied securely
- `motive_finish_by_date.png` — calendar and finish marker
- `motive_keep_up_teacher.png` — feedback dialogue
- `motive_spiritual_connection.png` — crescent-and-star form
- `motive_prepare_ramadan.png` — moon and lantern
- `motive_recite_confidently.png` — microphone with sound arcs

**Product alignment note:** PRODUCT.md confirms the app has seven motive options, but does not list all seven. `keep_up_teacher` is mentioned by name. The other three extra motive concepts (spiritual connection, Ramadan, confident recitation) are provisional until matched to the exact app labels. Preserve the existing actual answers and map assets accordingly.

## Starting point (4)
- `start_just_starting.png` — one of four books emphasized
- `start_some.png` — two of four books emphasized
- `start_most.png` — three of four books emphasized
- `start_all.png` — all four books emphasized

## Time of day (4)
- `time_morning.png` — sunrise
- `time_afternoon.png` — high sun
- `time_evening.png` — sunset
- `time_night.png` — crescent and star

## Building your plan (1)
- `building_plan.png` — larger Journey-themed onboarding hero

## Integration

Use React Native `Image` with `resizeMode="contain"` for tile icons. Use a uniform image box across selectable answers so different silhouettes align. The plan illustration can occupy a larger view. Name to asset mapping must use static `require()` calls in Expo; do not interpolate file paths dynamically. For accessibility, expose option names using the surrounding button's `accessibilityLabel` and don't rely on color alone to identify the chosen answer.

## Added from the owner's "Artwork Gaps Kit" (512 px tiles, 768 px primer)

Mapped in `src/ui/onboarding-art.tsx`.

| Asset | Used |
| --- | --- |
| `order_from_beginning.png`, `order_from_end.png` | The order question (`orderArt.start` / `.end`), replacing the drawn stand-ins |
| `time_after_fajr.png`, `time_midday.png`, `time_evening_moon.png`, `time_another.png` | `timeArt.fajr` / `.midday` / `.evening` / `.another`, for the time-of-day question (not wired yet). The kit's `time_evening.png` is saved as `time_evening_moon.png` so the older `time_evening.png` above stays as it was |
| `reminders_primer.png` | `remindersArt`, Hudhud holding a bell, for the reminders page (not wired yet). Hudhud is in the picture: that page shows no other bird |

The "Read it through" goal tile uses `assets/art/reading_hero.png`.
