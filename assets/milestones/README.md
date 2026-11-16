# Milestone medals

From the owner's "Artwork Gaps Kit", 384 px (shown at 76 and 112 pt), transparent. No numbers or words in the art: the title is set in type. Mapped in `src/ui/badges.tsx`.

| Asset | Award id (`awardsFor` in `src/lib/game.ts`) |
| --- | --- |
| `badge_streak_7.png` | `streak7` |
| `badge_streak_30.png` | `streak40` (drawn as the 30-day medal; the app's middle rung is 40 days) |
| `badge_streak_100.png` | `streak100` |
| `badge_perfect_week.png` | `week` (Perfect week: every active day of a calendar week recited) |
| `badge_first_surah.png` | `surah1` (First surah: one surah memorized in full) |
| `badge_first_juz.png` | `juz1` |
| `badge_khatm.png` | `khatm` (Whole Quran) |
| `badge_surah_generic.png` | Collection and the Milestones shelf: the medal for a surah whose emblem is not drawn yet (`SurahMedal`), with the tier's shield at its foot once earned |

An earned medal is shown full; one still waiting is faded. Awards without a drawing keep the gold disc with an SF Symbol: `streak3`, `streak365`, `first`, `juz5`, `solid1`, `rescue1`, `solid50`.
