# Arabic faces

| Role | Face | File | Licence |
| --- | --- | --- | --- |
| Surah titles in `SurahHeader` (`ARABIC_TITLE`) | Amiri Bold 1.002 | `Amiri_700Bold.ttf` | SIL OFL 1.1, no Reserved Font Name (`OFL.txt`) |
| Running Arabic: `SurahName`, `Txt variant="arabic"` (`ARABIC`) | Amiri Regular 1.002 | `Amiri_400Regular.ttf` | SIL OFL 1.1, no Reserved Font Name (`OFL.txt`) |

Source: https://github.com/aliftype/amiri via Google Fonts (`ofl/amiri`), as
shipped in `@expo-google-fonts/amiri` 0.4.1. Amiri is a revival of the Bulaq
Press naskh, the type of the 1924 Cairo mushaf, so it is the closest openly
licensed match to the lettering of a printed Quran.

Both files are subsets made with fontTools 4.61:

    python3 -m fontTools.subset Amiri-Regular.ttf --output-file=Amiri_400Regular.ttf \
      --unicodes="U+0020-007E,U+00A0,U+00AB,U+00B7,U+00BB,U+0600-06FF,U+200C-200F,U+2010-2027,U+25CC,U+FD3E-FD3F" \
      --layout-features='*' --name-IDs='*' --name-languages='*' --notdef-outline

(and the same for Bold). That keeps every ligature, mark position and
contextual form for the Arabic block and cuts the two files from 825 KB to
533 KB. To use letters outside U+0600-06FF (Urdu, Persian extensions, Quranic
annotation signs from the extended blocks), re-subset from the originals.

## Considered and not used

- **Amiri Quran**, **Scheherazade New** (SIL), **Noto Naskh Arabic**: all OFL and
  well made; Scheherazade and Noto are plainer than Amiri for titles, and
  Amiri Quran draws the same letters as Amiri with Quranic-text metrics.
- **Katibeh** (OFL, naskh with thuluth touches): weaker presence at title size.
- **Aref Ruqaa**, **Rakkas** (OFL): ruqaa/display styles, not a mushaf hand.
- **Layla Thuluth** (OFL, 2017): the only openly licensed thuluth found; it has
  no GPOS table (marks cannot be placed) and its letterforms are thin and
  crude at title size.
- **KFGQPC Uthmanic Script Hafs** and the KFGQPC surah-name fonts: the licence
  text says the font "may not be reproduced, modified without the express
  written approval" of the King Fahd Complex, and other copies describe it as
  non-commercial; redistribution inside an app is not clearly allowed.
- **QUL / Tarteel surah-name ligature fonts** (v1-v4): the resource page states
  "We don't have copyright information for this resource".
