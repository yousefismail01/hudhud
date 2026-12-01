# Mushaf layouts

A layout is a table of the first ayah that begins on every printed page. The
app does not plan or name work by page (pages differ from print to print); a
layout only supplies an optional page reference, "page 22", shown small beside
a passage to help the reciter find it in their own book. The reciter chooses
which print the numbers come from, or none (`settings.mushaf`; Your plan →
Mushaf, and once under the first page reference a new reciter sees). The
registry is `src/data/mushafs.ts`; `scripts/build-mushafs.mjs` checks and
rebuilds the tables from the inputs recorded in `scripts/mushaf-sources/`.

The first Madinah table is also the hidden measure of length the plan costs
minutes with (lines per ayah, `AYAH_LINES`). That never follows the chosen
print: `mushafs.test.ts` builds plans under every print and they are identical.

Only Hafs 'an 'Asim numbering (6,236 ayahs) is supported.

## Rules

- **One rule for a page reference in every print:** an ayah is on the page it
  *begins* on; a stretch reads "page 22" or "pages 22–24", from the page its
  first ayah begins on to the page its last ayah begins on. In all three
  bundled prints every page ends with the end of an ayah, so this is exact.
  In a print whose ayahs run over a page, the last ayah's tail could be on the
  page after the one named.
- **An id is for good.** `settings.mushaf` stores the id. An id never changes
  its table; a corrected or different print gets a new id. An id that is no
  longer listed reads as no page numbers (`mushafOf`), never as another print.
  Nothing saved yet reads as the default, `madinah-15`.
- **Do not ship what is not checked.** A table goes in only with a stated
  licence that allows it and at least five anchors confirmed in an independent
  reference, listed here.

## Bundled

### `madinah-15`: Madinah mushaf, 1405 AH print, 15 lines, 604 pages

The King Fahd Complex's first print in Uthman Taha's hand. The default, and
what most apps and websites number by.

- **Table:** `pageStarts` in `quran-meta.json` (also the measure of length).
- **Source:** Tanzil Quran metadata 1.0, `quran-data.xml`
  <https://tanzil.net/res/text/metadata/quran-data.xml>, (C) 2008-2009
  Tanzil.info, licence **Creative Commons Attribution 3.0** (stated in the file).
  Attribution: page data from Tanzil.info.
- **Retrieved:** 16 November 2026, sha256 `8867c1d8…22c5c7a`.
- **Verified:**
  - `node scripts/build-mushafs.mjs madinah-15 quran-data.xml`: all 604 page
    starts identical to the bundled table.
  - fawazahmed0/quran-api `info.json` (Unlicense,
    <https://cdn.jsdelivr.net/gh/fawazahmed0/quran-api@1/info.json>, same day):
    all 604 page starts, the 30 juz starts and the 114 surah sizes agree.
  - DigitalKhatt's page text of the "Old Madinah" mushaf
    (`quran_text_old_madinah.ts`, see below; sha256 `08972d48c6c250fda4ce9c58a2f23be52c17b0cf097ac093a040e3c392b79f07`),
    an independent transcription of the printed lines:
    `node scripts/build-mushafs.mjs madinah-15 quran_text_old_madinah.ts`
    reports all 604 page starts identical.
  - quran-ios (Apache-2.0, <https://github.com/quran/quran-ios>, `Model/QuranKit/Sources/ReadingInfo/`, read 16 November 2026 for checking only): its `Madani1405` table agrees on all 604 page starts.
- **Anchors** (in `mushafs.test.ts`): Al-Fatiha page 1; Al-Baqara 2; Juz 2
  (2:142) 22; Aal-Imran 50; Al-Kahf on 293; Ya-Sin on 440; Al-Mulk 562; Juz 30
  (78:1) 582; At-Takwir at the top of 586; Al-Ikhlas to An-Nas on 604.

### `madinah-1421`: Madinah mushaf, 1421 AH print, 15 lines, 604 pages

The King Fahd Complex's second writing by Uthman Taha, printed from about
1421–1422 AH (2001) on. **It is not the same pagination as the 1405 print:**
25 of the 604 pages begin at a different ayah (pages 121–123, 145, 532–534,
565, 568, 570, 576, 584, 586, 588–590 and 592–600), by one to seven ayahs.
Every juz still begins on the same page. The plainest way to tell the two
apart: in the 1405 print At-Takwir, Al-Buruj, Al-Fajr, Ash-Shams, At-Tin and
Al-Qadr open at the top of pages 586, 590, 593, 595, 597 and 598; in the 1421
print they begin lower on the page. The picker says "At-Takwir begins
mid-page".

- **Table:** `mushaf-madinah-1421.json`, from
  `scripts/mushaf-sources/madinah-1421.csv`.
- **Source:** DigitalKhatt, `apps/site-angular/src/app/services/quran_text_madina.ts`
  in <https://github.com/DigitalKhatt/digitalkhatt-js> at commit
  `78372d7a1e211bbab677cc0304384f278f508657`: the Quran's text line by line and
  page by page as that print sets it. Licence **MIT**, "Copyright (c)
  2020–present DigitalKhatt contributors" (the repository's `LICENSE`).
  Only where each ayah begins was taken; none of the text is bundled.
- **Retrieved:** 16 November 2026, sha256
  `555b4bbb9052e60165988a8c39784871c2235adbe0c83c69f450c85ad1633997`.
- **Built:** `node scripts/build-mushafs.mjs madinah-1421 quran_text_madina.ts --write`
  (114 surah headings; every surah's ayah marks numbered 1..n with n the Hafs
  count; 6,236 ayahs placed; every page ends with an ayah).
- **Verified** against quran.com's word data (`v2_page`, the page of each word
  in the Complex's V2 glyph fonts, which follow this print; API read on 16
  November 2026 for checking only, nothing from it bundled): for each of the 25
  differing pages and 11 more (2, 22, 50, 124, 146, 293, 440, 535, 582, 601,
  604), the first word of the page's first ayah is on that page and the last
  word of the ayah before is on the page before: 36 of 36 agree. The same
  data's `v1_page` gives the 1405 print's breaks at those ayahs.
- **Anchors** (in `mushafs.test.ts`): Al-Fatiha 1; Al-Baqara 2; Juz 2 22;
  Aal-Imran 50; Al-Kahf on 293; Ya-Sin on 440; Al-Mulk 562; Juz 30 582; last
  page 604 from Al-Ikhlas; and where it parts from the 1405 print: page 121
  begins 5:78, 145 6:131, 532 55:19, 586 80:41, 592 87:11, 600 100:6.
  And in full against quran-ios (Apache-2.0, as above): its `Madani1440`
  table agrees on all 604 page starts.
- **Later prints:** quran-ios reads its 1421, 1439, 1440 and 1441 AH prints
  from that one table (`Reading.swift`), so this choice is offered for the
  newer prints together. Not checked against a 1441 copy page by page.

### `indopak-15`: Indo-Pak, 15 lines, printed pages 2–611

The South Asian 15-line "hafizi" print (Qudratullah, Taj Company and reprints):
20 pages to a juz, every page ending with an ayah. **The prints count the
title page as page 1**, so Al-Fatiha is page 2 and the last page 611. The table
has 610 pages and the layout numbers them from 2 (`makeLayout(…, 2)`).

- **Table:** `mushaf-indopak-15.json`, from
  `scripts/mushaf-sources/indopak-15.csv` (its page 1 is printed page 2).
- **Source:** DigitalKhatt, `apps/site-angular/src/app/services/quran_text_indopak_15.ts`
  in <https://github.com/DigitalKhatt/digitalkhatt-js> at commit
  `78372d7a1e211bbab677cc0304384f278f508657`. Licence **MIT**, as above. Only
  where each ayah begins was taken.
- **Retrieved:** 16 November 2026, sha256
  `35310a914f08379e370592d5d28ecae6224bba570cda1e97bab093d23f4cd3df`.
- **Built:** `node scripts/build-mushafs.mjs indopak-15 quran_text_indopak_15.ts --write`
  (same checks; Al-Fatiha, which this text numbers with the basmala unnumbered,
  is all on the first page).
- **Verified** against scans of printed copies on archive.org, the printed page
  number and the opening words read from the page images (16 November 2026):
  - A: Qudratullah Company, Lahore
    <https://archive.org/details/AlQuran15LinesQudratUllahCompany> (scan ends
    at 607): Al-Fatiha 2; Al-Baqara 3; Juz 2 at the top of 23; Al-Kahf at the
    top of 294, the page ending at 18:11; Ya-Sin on 441, the page ending at
    36:9; Juz 30 at the top of 587; 607 holds the end of Al-'Adiyat, Al-Qari'a
    and At-Takathur.
  - B: <https://archive.org/details/QuranMajeed-15Lines-PakistaniPrint>:
    Al-Kahf 294; Ya-Sin 441; Juz 30 587; last page 611.
  - C: <https://archive.org/details/QuranEMajeed15Lines> (the same plates as
    <https://archive.org/details/QuranMajeed-15Lines-SaudiPrint>): Al-Fatiha 2;
    Al-Baqara 3; Juz 2 23; Juz 3 43; Aal-Imran 51; Al-Kahf 294, page 295
    opening at 18:12; Ya-Sin 441, page 442 opening at 36:10; Al-Mulk 563; Juz
    30 587; Al-Falaq and An-Nas on 611.
  - D: Emdadia Library, Bangladesh, with a printed index
    <https://archive.org/details/nurani-hafizi-quran-sharif-15-lines-pdf>:
    Al-Fatiha 2; Al-Baqara 3; Aal-Imran 51; Al-Kahf 294; Ya-Sin 441; Ar-Rahman
    532; Al-Mulk 563 (its index misprints 562); Juz 30 587; last page 611.

  - quran-ios (Apache-2.0, as above): its `IndoPak` table has 611 entries,
    the first a page before the text; the other 610 agree with this table on
    every page start.

  Every anchor read agrees with the table plus one. No printed copy numbered
  1–610 was found (that count is the digital table without the title page), so
  none is offered.
- **Anchors** (in `mushafs.test.ts`): the above.
- **Not checked:** Darussalam's and the King Fahd Complex's 15-line Nastaleeq
  prints, and 15-line copies sold as 612, 616 or 620 pages (seen in listings,
  not in page images; extra pages may be front matter). A reciter whose last
  page is not 611 should choose "No page numbers".

### `none`: No page numbers

No data: no page references are shown.

## One print for now (owner, 2026-12-01)

Every page number in the app is `THE_PRINT`'s (`src/data/mushafs.ts`): the Madinah mushaf's 1441 AH print, the one
the reader draws (QPC V4). Its page breaks are the `madinah-1421` table above (QPC V4's page starts equal it on all
604 pages; quran-ios reads its 1421–1441 prints from one table), so the id stays `madinah-1421`: an id keeps its
table. Before this, Today, Recite and the juz path used the print chosen in Your plan; with the default
(`madinah-15`) 56 ayahs got a different page from the reader's. The other prints stay defined for when a choice
returns; `settings.mushaf` is kept and read tolerantly but chooses nothing, and Your plan no longer offers it.

## The mushaf (text, not page numbers)

Recite and the reader (`/mushaf`) draw the Madinah mushaf with the King Fahd Complex's **QPC V4** page fonts
(`src/lib/qcf.ts`, `src/ui/mushaf-page.tsx`). Separate from the page-number tables above and from
`settings.mushaf`.

- **Layout** `src/data/mushaf-qcf.json`, built by `python3 scripts/build-qcf.py` (`--check`) from QUL's two V4
  tables alone: `scripts/mushaf-sources/qpc-v4-15-lines.db` (layout) and `qpc-v4-words.db` (each word's glyphs).
  Checked: all 83,668 words once, in order; every ayah in order; each page's first ayah equals the
  `madinah-1421` table above; 114 titles; every glyph in its page's font (widths measured with the plain fonts).
  Pages 1–2 are drawn with every line centred (QUL justifies one line of page 2).
- **Fonts** (woff2, not bundled, downloaded in the background once the reader opens, kept in Documents per
  style, `src/lib/qcf-fonts.ts`): tajweed colour (OpenType-SVG, light and dark sets, Quran Foundation's CDN,
  ~100 KB a page) or plain (Quran.com's CDN, ~25 KB a page, drawn in the text colour; Recite always uses plain
  so it can fade around a task). A page not yet on the phone reads from the bundled Uthmani text (Tanzil).
- QUL's surah-name colour font (`images/surah_names.woff2`, `QCF_FullSurah_HD_COLOR`) is not used yet.
- **Themes**: QUL's "Ayah themes" (`scripts/mushaf-sources/ayah-themes.db`, every row twice in the download), built by `scripts/build-themes.py` into `src/data/ayah-themes.json` (1,049 themes, 6,200 ayahs). Every other theme is shaded as one soft block (`lib/mushaf-shade.ts`, `ui/mushaf-page.tsx`). Shading by hifz state was tried and dropped (owner, 2026-11-30: cluttered); an ayah's hifz is in its sheet (`lib/mushaf-hifz.ts`).
- **Licence**: KFGQPC publishes no licence for the QPC fonts or their layout; QUL's licence tabs say none is
  available. The owner decided on 2026-11-30 to use them with credit to KFGQPC, Quran.com and QUL
  (Credits, About). Written permission was recommended; record it here if it comes.

## Same pagination, no new table

Sizes and bindings of one print (pocket, large, colour-coded tajweed reprints
of the same plates) share its table: the picker goes by pages and lines, not
by size.

## Looked for and left out (16 November 2026)

| Layout | Where it exists | Why it is not bundled |
| --- | --- | --- |
| Indo-Pak 16 lines, 548 pages (Taj Company) | QUL layout 11; Quran Foundation API mushaf 7; Waqar144/quran_memorization_helper | QUL's licence tab says "We don't have copyright information for this resource". Quran Foundation's developer terms (updated 11 October 2026): the storage exception "does not itself authorize distributing a prepackaged database or build-time bundle of QF Content". **Candidate:** <https://github.com/Waqar144/quran_memorization_helper> is MIT ("Copyright (c) 2023 Waqar Ahmed") and holds `lib/quran_data/sixteen_line_indopak_layout.dart` (548 pages, line by line; its 15-line tables agree with ours on every page). Not bundled: where its layout came from is not stated, it was corrected by hand, 448 of its 548 pages begin mid-ayah, and no anchors were checked against a printed copy. **Unverified.** |
| Indo-Pak 13 lines, 847 pages (Taj) / 849 (Qudratullah) | QUL layouts 313 and 236; the same repository, `thirteen_line_indopak_layout.dart` (847 pages) | As above: QUL states no licence; the MIT candidate is of unstated origin, 692 of its 847 pages begin mid-ayah, no anchors checked. **Unverified.** Nothing licensed for the 849-page print. |
| Indo-Pak 15 lines numbered 1–610; KFGQPC Nastaleeq 15 lines | QUL layouts 12 and 8 | Same breaks as `indopak-15` by QUL's page counts, but no printed copy numbered that way was confirmed. |
| Turkish "Ayet Berkenar", 604 pages | Diyanet | No licensed table: Diyanet's open-source Quran site says its content is not shared with third parties for bulk transfer or republication; acikkuran-api is CC BY-NC-SA. And "the same as the Madinah print" cannot be assumed: the two Madinah prints themselves differ on 25 pages. Unverified, not offered. |
| Shamarly, 522 pages; Indonesian standard (Kemenag) | GPL or unlicensed repositories only | No usable licence found. |
| Mushaf Qatar; Indo-Pak 9 lines | QUL layouts 570 and 571 | No copyright information on QUL. |

Copies of the QUL tables in other GitHub repositories (quranwise, hafiz13,
Rafeeq and others) trace back to QUL and carry no licence of their own, so
they do not help. The QUL repository itself is MIT, but it holds the
application code, not the layout tables. quran_android's page data is under
its authors' terms ("typically" CC BY-NC-ND), not usable. quran-meta (MIT)
carries only the 604-page Madinah table.

DigitalKhatt is the exception because the page texts sit in its own MIT
repository under its own copyright line. It is sponsored by Tarteel, so its
Indo-Pak text may share an origin with QUL's; the licence relied on is the one
its repository states. If a publisher or QUL states a licence for another
table, it can be added with the script (a CSV of `page,surah,ayah`, or a page
text) and one entry in `MUSHAFS` and `sources.json`.

## Not supported

Other riwayat (Warsh, Qalun, Duri…) count and divide ayahs differently, so their
pages cannot be described with Hafs ayah ids. They need their own numbering,
not just a layout.

## Adding a print

1. Get a `page,surah,ayah` table or a page text under a licence that allows
   bundling; record its URL (pinned), licence, sha256 and date in
   `scripts/mushaf-sources/sources.json`.
2. `node scripts/build-mushafs.mjs <id> <source> --write`, then
   `node scripts/build-mushafs.mjs --check`.
3. Confirm at least five anchors in an independent reference; find out what
   number the print puts on its first page of text.
4. Add the entry to `MUSHAFS` (name, "N pages · L lines · …", script, layout
   with its first page) and the anchors to `mushafs.test.ts`; add the credit to
   `site/credits.html` and About.
