# Mutashabihat data

`mutashabihat.json` lists verses that closely resemble verses elsewhere in the
Quran, the places where a reciter is most likely to slip from one passage into
another. It holds references only, no Quran text.

## Source

- **Dataset:** Quran Mutashabihat Data, by Waqar Ahmed (GitHub user Waqar144)
  <https://github.com/Waqar144/Quran_Mutashabihat_Data>
- **Version used:** commit `7b259fc73669701695df1e9902215972255a18ee` (14 November 2026)
- **Retrieved:** 15 November 2026
- **Licence:** CC0 1.0 Universal (public domain dedication). No attribution is
  required; the author asks that use of the data be mentioned, which this file does.
- **Stated basis (from the upstream README):** "based on the work of Qari Idrees
  Al Asim (late) and my own experience of reciting and memorizing Quran." The
  author says it is deliberately **not exhaustive**: it collects the
  resemblances that most often confuse huffaz, and leaves out similarities a
  hafiz is unlikely to trip on.

## How it is built

`node scripts/build-mutashabihat.mjs <checkout of the repository above>`

The script reads the upstream hand-written lists (`txts/1.txt` to `txts/30.txt`,
one per juz, in `surah:ayah` form), converts each reference to the app's
global ayah id with the same `quran-meta.json` that `src/data/quran.ts` uses,
and rejects any reference that does not exist or any multi-ayah passage that is
not consecutive. It then compares the result with upstream's own build
(`mutashabiha_data.json`, 0-based ids) and refuses to write if a single
relation differs. At this commit the two agree exactly.

Format: `{ "<first id of a passage>": [[lastId, ...counterparts]] }`, where a
counterpart is a global id or `[first, last]` for a passage of several ayahs.

At this commit: 2,453 stated relations from 1,260 source passages, 1,428
distinct pairs, touching 1,555 of the 6,236 ayahs. 56 relations involve
passages of more than one ayah.

## What to know before trusting it

- **One-sided entries.** Upstream lists each resemblance under the juz of the
  verse it starts from, and fills in the reverse direction only partly: 403 of
  the 2,453 relations are stated in one direction only (for example 2:3 lists
  8:3, but 8:3 has no line of its own). Resemblance is mutual, so
  `src/lib/similar.ts` reads every pair both ways. No pair is added that the
  source does not state in at least one direction.
- **One malformed line.** `txts/5.txt` line 16 reads `4:95|9:20|61:11`. The
  upstream parser keeps `4:95|9:20` and drops `61:11`; this build does the same,
  so 4:95 is not linked to 61:11.
- **Context flags dropped.** Upstream marks some entries "show the next (or
  previous) ayah for context". The app shows no text, so the flag is not kept.
- **Not reviewed by a scholar for this app.** The pairs are exactly as upstream
  states them; nothing was added, inferred or corrected here.
