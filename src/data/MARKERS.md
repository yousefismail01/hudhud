# Quran markers

`quran-markers.json` holds the Quran's own divisions as global ayah ids
(1 = Al-Fatiha 1, 6236 = An-Nas 6), Hafs 'an 'Asim numbering. No Quran text.
Juz starts live beside the surahs in `quran-meta.json`.

| Marker | Count | Key |
| --- | --- | --- |
| Juz | 30 | `quran-meta.json` `juzStarts` |
| Hizb | 60 | every 4th quarter (derived, not stored) |
| Quarter (rub' al-hizb) | 240 | `quarterStarts` |
| Ruku' (the app's passages) | 556 | `rukuStarts` |
| Manzil | 7 | `manzilStarts` |
| Sajda | 15 | `sajdas` |

3.9 KB added to the bundle.

## Source

- **Tanzil Quran metadata 1.0**, `quran-data.xml`
  <https://tanzil.net/res/text/metadata/quran-data.xml>
- **Copyright and licence:** (C) 2008-2009 Tanzil.info, **Creative Commons
  Attribution 3.0** (stated in the file's root element, `license="cc-by"`).
- **Attribution:** "Quran metadata from Tanzil.info". This file is the
  attribution in the source tree; the app's credits should carry the same line.
- **Retrieved:** 16 November 2026, sha256 `8867c1d8…22c5c7a`.
- **Built by:** `node scripts/build-markers.mjs quran-data.xml [info.json]`.
  The script checks every reference exists, every list strictly increases and
  starts at Al-Fatiha 1, the counts above, that every 8th quarter is a juz start
  (and the juz match `quran-meta.json`), that every surah begins a ruku', and
  that every manzil begins a surah.

## Cross-checks (16 November 2026)

- **fawazahmed0/quran-api `info.json`** (public domain), every quarter, ruku',
  manzil, sajda and juz start: identical. It may itself derive from Tanzil, so
  it is not fully independent.
- **quran.com API v4** (per-verse `juz_number`, `hizb_number`,
  `rub_el_hizb_number`, `ruku_number`, `manzil_number`, `sajdah_number`, all
  6,236 verses; read for checking only, nothing bundled from it):
  - juz, hizb and manzil: identical.
  - quarters: 239 of 240 identical. One quarter (Hizb 27, second quarter: quarter 106) starts
    at 15:50 here and at 15:49 on quran.com.
  - ruku': 558 on quran.com against 556 here. quran.com has two extra ruku'
    (starting 28:83 and 31:31), and places two starts one ayah apart (26:52
    against 26:53, 26:69 against 26:70). The other 552 starts agree.
  - sajda: quran.com lists 14 and leaves out 22:77 (the second prostration of
    Al-Hajj, which the Hanafi school does not count). Tanzil lists 15.

## What to know before trusting it

- **Ruku' divisions differ slightly between prints and sources.** The
  differences above are of that kind. A reciter whose print marks ع one ayah
  away will see the app's passage start one ayah from their mark, rarely.
- **Juz and quarter starts can fall mid-page** in the Madinah print (for
  example juz 4 begins at 3:93, part way down page 62). Some prints mark juz 4
  at 3:92; this data follows Tanzil and quran.com.
- **Sajda:** the list carries no school; 22:77 is disputed, and Tanzil's own
  "obligatory/recommended" flags were not kept because they follow one school.
- Not reviewed by a scholar for this app; nothing here was added or corrected by hand.
