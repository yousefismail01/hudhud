# Mushaf layouts

A layout is a table of the first ayah of every printed page. The app does not
plan or name work by page (pages differ from print to print); a layout only
supplies an optional page reference, "page 22", shown small beside a passage
to help the reciter find it in their own book. The reciter chooses which print
the numbers come from, or none (`settings.mushaf`). The registry is
`src/data/mushafs.ts`; `scripts/build-mushafs.mjs` checks or rebuilds a table.
The Madinah table is also the hidden measure of length the plan costs minutes
with (lines per ayah). Only Hafs 'an 'Asim numbering is supported.

## Bundled

### `madinah-15`: Madinah mushaf, 15 lines, 604 pages

- **Table:** `pageStarts` in `quran-meta.json` (already bundled before layouts
  became a setting, so this adds no bytes).
- **Source:** Tanzil Quran metadata 1.0, `quran-data.xml`
  <https://tanzil.net/res/text/metadata/quran-data.xml>, (C) 2008-2009
  Tanzil.info, licence **Creative Commons Attribution 3.0** (stated in the file).
  Attribution: page data from Tanzil.info.
- **Retrieved:** 16 November 2026, sha256 `8867c1d8…22c5c7a`.
- **Verified:** `node scripts/build-mushafs.mjs madinah-15 quran-data.xml`
  reports all 604 page starts identical to the bundled table. Independently
  cross-checked against fawazahmed0/quran-api `info.json` (public domain,
  Unlicense, <https://cdn.jsdelivr.net/gh/fawazahmed0/quran-api@1/info.json>,
  same day): all 604 page starts, the 30 juz starts and the 114 surah sizes
  agree with both.

### `none`: Another print

No data: no page references are shown.

## Looked for and left out (16 November 2026)

| Layout | Where it exists | Why it is not bundled |
| --- | --- | --- |
| IndoPak 15 lines, 610 pages (Qudratullah; KFGQPC Nastaleeq) | Tarteel QUL, mushaf layouts 12 and 8 | QUL's licence tab for each says "We don't have copyright information for this resource"; downloads need an account. No usable licence. |
| IndoPak 16 lines, 548 pages (Taj Company) | QUL layout 11; Quran Foundation API mushaf 7 | QUL: no copyright information. Quran Foundation's developer terms do not authorise "distributing a prepackaged database or build-time bundle of QF Content". |
| IndoPak 13 lines, 847 / 849 pages (Taj; Qudratullah) | QUL layouts 313 and 236 | No copyright information on QUL. |

Copies of the QUL tables in other GitHub repositories trace back to QUL and
carry no licence of their own, so they do not help. The QUL repository itself is
MIT, but it holds the application code, not the layout tables. If a publisher
or QUL states a licence for a table, it can be added with the script above
(CSV of `page,surah,ayah`) and one entry in `MUSHAFS`.

## Not supported

Other riwayat (Warsh, Qalun, Duri…) count and divide ayahs differently, so their
pages cannot be described with Hafs ayah ids. They need their own numbering,
not just a layout.
