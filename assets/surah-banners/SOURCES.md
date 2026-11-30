# Surah name artwork

`surah-names.ttf` is built by `scripts/build-surah-names.py` from QUL's surah-name font
"QCF_FullSurah_HD_COLOR" (Quranic Universal Library, qul.tarteel.ai), kept as
`scripts/mushaf-sources/qul-surah-names.woff2`: the 114 names only, the colour layer dropped (outlines drawn
in the text colour), the line box set to the ink. Used by `src/ui/surah-name-art.tsx`.

It replaces "Surah name header font" (Naveed Ahmad and Muath Ahmed Ibn-Hassan, QUL, CC BY 4.0), which had no
Al-Fatiha. Previous notes on that font:

# Surah name header artwork

| File | Size | SHA-256 |
| --- | --- | --- |
| `header-surah-name.ttf` | 239,972 bytes | `bd182b9c1510fbb75502d994acc23c3df6efc5271a893c22f88b845e6ca44220` |

Fetched 2026-11-16, unmodified.

- **Resource page:** https://qul.tarteel.ai/resources/font/surah-name-header-font
  ("Surah name header font", Quranic Universal Library by Tarteel)
- **File URL:** https://static-cdn.tarteel.ai/qul/fonts/header/surah-name/header-surah-name.ttf
  (the URL given on the resource page's Docs tab)
- **Companion SVGs (not bundled):** https://qul.tarteel.ai/resources/font/surah-name-header-svg,
  `https://static-cdn.tarteel.ai/qul/fonts/svg/header-surah-svg/surah-NNN.svg`, the
  same shapes; each carries the comment
  `header-surah-name | Naveed Ahmad, Muath Ahmed Ibn-Hassan | QUL https://qul.tarteel.ai | CC BY 4.0`.

## Licence, as stated in the file

From the font's `name` table:

- Copyright (ID 0): "Copyright (c) QUL. Designed by Naveed Ahmad, Muath Ahmed Ibn-Hassan. Licensed under CC BY 4.0."
- Designer (ID 9): "Naveed Ahmad, Muath Ahmed Ibn-Hassan"
- Licence (ID 13): "This font is licensed under the Creative Commons Attribution 4.0 International License (CC BY 4.0)."
- Licence URL (ID 14): https://creativecommons.org/licenses/by/4.0/
- Description (ID 10): "Surah name titles (سورة الفاتحة … سورة الناس) for Quran page headers."

CC BY 4.0 allows copying, redistribution and adaptation, commercial use
included, provided attribution is given, the licence is linked, and changes are
indicated.

## Attribution (show in the app's credits)

> Surah name artwork: "Surah name header font" by Naveed Ahmad and Muath Ahmed
> Ibn-Hassan, Quranic Universal Library (qul.tarteel.ai), licensed under CC BY 4.0
> (creativecommons.org/licenses/by/4.0). Recoloured.

Keep "Recoloured" as long as the app tints the glyphs; drop it if they are
ever drawn in the font's own black only. Subsetting the file would also be a
change to name.

## Coverage

113 glyphs: surah n at U+E000 + n for surahs 2–114 (U+E002–U+E072), also
reachable by the ligatures `surah002` / `surah-002`. **There is no glyph for
Al-Fatiha** (no U+E001, no unmapped glyph, no `surah001` ligature, and no
`surah-001.svg` on the CDN, checked 2026-11-16), although the description
names it. The app sets surah 1 in Amiri instead.

## Open question

QUL's resource page for this font (and for the SVG set) says, under Licence,
"We don't have copyright information for this resource", which does not agree
with the CC BY 4.0 statement inside the file. QUL's footer "Terms of use"
links to Tarteel's general terms (tarteel.ai/terms), which restrict copying
"Service Content" except as expressly permitted. And the letterforms, compared
by overlaying renders, look the same as KFGQPC HAFS Uthmanic Script, whose
licence forbids reproduction or modification without the King Fahd Complex's
written approval; if the outlines were taken from that font, QUL could not
license them under CC BY. None of this is settled. The owner chose on
2026-11-16 to proceed on the licence the file itself states. Confirming it
with QUL (an issue at github.com/TarteelAI/quranic-universal-library) would
close the question.

Not bundled, by decision: `QCF_SurahHeader_COLOR-Regular.ttf` (the framed
banner; its own metadata says "King Fahad Complex, All rights reserved" and
"NOT FOR SALE … PRINTING AND PUBLISHING NOT PERMITTED WITHOUT PRIOR
PERMISSION"), and QUL's surah name fonts v1, v2 and v4, which state no licence.
