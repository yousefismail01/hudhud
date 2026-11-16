# Hifz · Catalogue & Profile Illustrations

20 original, individually separated PNG assets. Every image is 1254 × 1254 px with transparent background, flat layered 2.5D geometry, and highlights from the upper left.

## Juz catalogue (6 colourways)

- `juz_teal.png`
- `juz_gold.png`
- `juz_coral.png`
- `juz_lavender.png`
- `juz_emerald.png`
- `juz_sand.png`

The blank central cream inset is intentional. Reuse each of these icons for the 30 Juz, and overlay the correct Juz number as native React Native text. For example, assign one of the six colourways with `(juzNumber - 1) % 6` and set the number with a centered `Text` component in the same visual container. This gives you 30 numbered variants without baking text into the bitmaps.

## Profile sections (6 icons)

- `section_history.png`
- `section_friends.png`
- `section_awards.png`
- `section_collection.png`
- `section_settings.png`
- `section_week_ahead.png`

## Friends leaderboard (5 shields)

- `league_seed.png`
- `league_bronze.png`
- `league_silver.png`
- `league_gold.png`
- `league_radiant.png`

The tier names are illustrative suggestions. Map these to your app's actual leaderboard ranks and progression rules.

## Empty states (3 illustrations)

- `empty_no_friends.png`
- `empty_no_recitation.png`
- `empty_rest_day.png`

## App integration notes

These are display assets; apply tap targets, accessibility labels, status descriptions, and interactive badges as native React Native components. For smaller section icons, prefer `Image` with `resizeMode="contain"` inside a consistent square layout. Keep code-rendered labels outside the PNGs for localization and accessibility.
