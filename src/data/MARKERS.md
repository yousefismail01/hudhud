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
- **Juz and quarter starts can fall mid-page** in the Madinah print, and four
  juz starts differ by about an ayah from the top of the page the print begins
  that juz on. This data follows Tanzil and quran.com, and the ayah ids never
  change (owner, 2026-12-03, D-J). "Juz N" in a title means the Tanzil range.

  | Juz | Tanzil start (this data) | Madinah print's page top |
  | --- | --- | --- |
  | 4 | 3:93 | page 62 begins at 3:92 |
  | 7 | 5:82 | the page begins at 5:83 |
  | 11 | 9:93 | the page begins at 9:94 |
  | 26 | 46:1 | page 502 begins at 45:33 |

  Found by the scheduling audit (docs/quality/engine-audit/ranges.md §1).
- **Sajda:** the list carries no school; 22:77 is disputed, and Tanzil's own
  "obligatory/recommended" flags were not kept because they follow one school.
- Not reviewed by a scholar for this app; nothing here was added or corrected by hand.

## Surah names

`quran-meta.json` is the one source of the surahs' metadata (read through
`surahs` in `quran.ts`; search through `surah-names.ts`), with the juz and page
starts. It is built whole by `node scripts/build-surah-meta.mjs` (`--check`
writes nothing and fails if the file differs) from two recorded files in
`scripts/surah-info-sources/`:

- `tanzil-quran-data.xml`: the Tanzil metadata above (same sha256). Ayah
  counts and starts, the Arabic name (`name`), the meaning (`ename`), the
  transliteration (`tname`), juz and page starts.
- `quran-metadata-surah-name.json`: QUL's surah names (qul.tarteel.ai). The
  English name shown, `en` = `name_simple` (owner, 2026-12-02). Its ayah
  counts and Arabic names agree with Tanzil's on all 114 (checked by the build).

Fields: `en` (shown), `ar` (shown), `meaning`, `alt` (Tanzil's transliteration
where it is not `en`: the names shown until 2026-12-02, found by search, never
shown). Search aliases are folded from `en` and `alt`, never kept by hand.
`quran-consistency.test.ts` checks the structure and the names.

### Four Arabic names (checked 2026-12-02)

Tanzil, QUL (`name_arabic`) and quran.com API v4 (`/chapters`, `name_arabic`)
write four names alike, and the app writes them otherwise (`AR_SPELLING` in the
build script). Only the hamza's seat differs, so Arabic search, which folds it,
finds both.

| Surah | App (`ar`) | Tanzil / QUL / quran.com | Evidence |
| --- | --- | --- | --- |
| 14 | إبراهيم | ابراهيم | A proper name's initial hamza is written (hamzat qat'); the Quran writes إِبْرَٰهِيمُ (14:35). Arabic Wikipedia: "سورة إبراهيم". |
| 76 | الإنسان | الانسان | إنسان begins with a hamzat qat'; the Quran writes ٱلْإِنسَـٰنِ (76:1). Arabic Wikipedia: "سورة الإنسان". |
| 82 | الانفطار | الإنفطار | A form VII verbal noun (انفعال) begins with a hamzat wasl, not written; the verb in 82:1 is ٱنفَطَرَتْ, with the wasla. Arabic Wikipedia: "سورة الانفطار" (its "سورة الإنفطار" redirects there). |
| 84 | الانشقاق | الإنشقاق | The same rule; 84:1 ٱنشَقَّتْ. Arabic Wikipedia: "سورة الانشقاق". |

Sources read 2026-12-02: <https://tanzil.net/res/text/metadata/quran-data.xml>
and `quran-data.js` beside it; <https://api.quran.com/api/v4/chapters>;
fawazahmed0/quran-api `info.json` (vocalised, with a bare alif and kasra
throughout: اِبْرَاهِيْمَ, الْاِنْفِطَارِ, الاِنْشِقَاقِ, so no hamza on 82 and 84; 76
under its other name, الدَّهْرِ); the Arabic
Wikipedia page titles. Tanzil, QUL and quran.com are not independent of each
other. The page title artwork is drawn from QUL's surah-name font by surah
number (`surah-name-glyphs.json`), not from `ar`; `ar` is drawn as text in the
app's Arabic face, so a spelling here never changes a page glyph. Not reviewed
by a scholar for this app.
