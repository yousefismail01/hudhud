# Engine audit: ranges, Quran data, inventories (brief §4, §5 range parts, §24, §29 Quranic, §30 reference model)

Investigator: ranges. Worktree at 666390b. Nothing under `src/` was edited. Temporary tests `src/lib/zz-audit-ranges-*.test.ts` (not committed), copied to `engine-audit/ranges/` with `run-output.txt`. Rerun with `npm test -- src/lib/zz-audit-ranges-` after copying them into `src/lib/` (27 tests, about 2 s, all pass: each one records the current behaviour, so a confirmed defect's assertion *fails once it is fixed*).

## 1. Scope and method

- **Dataset integrity.** Checked against reference values typed in independently: the 114 Hafs surah counts, the 30 juz starts (Tanzil), the 15 sajdas. Every division is checked for partition (contiguous, disjoint, covers 1..6236), and its `*OfAyah` binary search is checked at every ayah (`zz-audit-ranges-data.test.ts`).
- **Reference model** (`zz-audit-ranges-props.test.ts`). A `Uint8Array` coverage over 1..6236, plus a parser that reads a title the way a reader would (surah names, "a–b", bare numbers inherit the previous stretch's surah, "X to Y", "Juz N", "Hizb N", "Hizb N, second quarter", "and N more", "in parts"). Mulberry32-seeded generators give 1–6 ranges per case: whole surah/juz/hizb/quarter/passage, partial surah, single ayah, adjacent and overlapping, across a surah boundary, runs of short surahs. 3000 cases per property.
- **Plans** (`zz-audit-ranges-plan.test.ts`). 1500 random inventories across all 114 surahs: empty, one ayah, whole surahs, whole juz, the whole Quran with holes, scattered passages, Al-Baqarah with holes, Juz 29–30 plus a random stretch, and 5–40 scattered stretches. Each uses mixed strength (0.3–1), ages (0–90 days), about 8% relearning, about 4% tried-and-forgotten, budgets 5–120 min, orders juz/end/start and goals all/keep. Each goes through `buildPlan`, and 60 of them through `simulate` for 40 days (patterns mixed/skips/partial/solid; 2400 planned days). Checks: valid ids, no reversed ranges, review names only memorized ayahs, new work names only unmemorized ones, no ayah twice in a task or across a day's tasks, pieces equal the task's ranges, joins sit inside their piece, `then` sits inside the task, and the words claim no ayah outside the ranges and omit none.
- **Confirmed defects** have hand-built fixtures (`zz-audit-ranges-fixtures.test.ts`).

## 2. Map of range representations and operations

**Representation.** `AyahRange = { start, end }`, inclusive global ids (`src/data/quran.ts:32`). Nothing validates it: neither the type nor any constructor enforces `1 <= start <= end <= 6236`. Masks are `Uint8Array(TOTAL_AYAHS + 2)` (agenda.ts:209, goals.ts:371, memorized.ts:126, ranges.ts:4). Snapshots are typed arrays per ayah (`snapshot.ts:9-26`).

**Quran data** (`src/data/quran.ts`):
- Every division comes from a `starts[]` table: `rangeFromStarts` :57 and `findContaining` :63 (binary search).
- Surahs have their own search, `surahOfAyah` :95, and `surahRange` :82 reads `surahs[n-1]`.
- `hizbRange` :133 is computed from the quarter starts.
- `AYAH_LINES` :180 is built from the **1405** Madinah page table.
- `juzPages` :116 also uses the 1405 table.

**Prints** (`src/data/mushafs.ts`). `makeLayout` :41 holds a `Uint16Array` per ayah. `MADINAH` (1405) is at :55. `THE_PRINT = 'madinah-1421'` :85 is the print for every page reference.

**Operations, and where each is implemented:**

| Operation | Implementations (file:line) | Semantics differ? |
|---|---|---|
| Normalize/union (sort, join overlapping + adjacent) | `labels.ts:119 mergeRanges`; `pages.ts:38 coverOf` | `coverOf` clamps to 1..6236, floors, drops reversed/NaN. `mergeRanges` passes reversed and out-of-range ranges through unchanged (`[{10,5}]` → `[{10,5}]`, `[{0,3}]` → `[{0,3}]`). Same result on valid input (3000/3000). |
| ids → ranges (sorted/deduped) | `plan.ts:1800 rangesOf` (sorts, dedups) | |
| ids → ranges (in given order, no sort) | `plan.ts:2116 rangesInOrder`; `stopped.ts:50 idsOf` + `:64 keepRanges`; `log-session.ts:75 pick` | Order kept on purpose (wrapped walk). |
| ids → ranges, surah-split | `plan.ts:1494-1497` (new-work portion: never joins across a surah) | |
| mask → ranges | `memorized.ts:107 knownByJuz`, `:131 runs`; `app/memorized.tsx:29 within`; `heart.ts:237 memorizedRanges`; `checks.ts:125`; `recitation.ts:171` (belowSolid; assumes `rows` ascending); `plan.ts:3514` (upNext) | Eight hand copies of the same loop. |
| Subtract | `khatm.ts:141 rangesWithout` | Matches the model 3000/3000. |
| Intersect/clip | `parts.ts:37 clip`, `parts.ts:53 pageRangesWithin`; `mainRanges` (`ui/task-look.ts:92`: overlap filter, not an intersection) | |
| Contains | `qcf.ts:104 inRanges` (linear); range checks inline across many screens | |
| Measure (count) | `labels.ts:255 ayahsCount` (sums lengths: counts overlaps twice); `ranges.ts:10 measureRanges` (distinct, bitset); `pages.ts:53 linesIn` (volume), `:73 sessionPageEquivalents` (distinct) | `measureRanges().pages` and `pageEquivalents` are the same quantity, implemented twice. |
| Pages touched/completed | `pages.ts:90/104` (THE_PRINT); `labels.ts:215 pageRefOf` (own run building); `qcf.ts:~95` (page list from min/max) | |
| Naming | `labels.ts`: `describeRange` :39, `titleOf` :62, `placeParts` :82, `titleOfRanges` :139, `spanTitle` :163, `labelOf` :237. `plan.ts`: `portionTitle` :1517, `thenTail` :1553, `runTitle` :2135. `ui/task-look.ts`: `mainTitle` :50, `shortTitle` :61 | `portionTitle` names one ayah set differently from `titleOf`: "Al-Fatihah to Al-Baqarah 3" vs `describeRange`'s "Al-Fatihah 1 to Al-Baqarah 3". Learning order backward gives "An-Nas to Al-Kafirun". |
| Joining adjacent review pieces | `plan.ts:2158 joinSegments`; `plan.ts:2195` (joins) | |

**Task range conventions differ by kind.** The fuzz counted them:
- `old.ranges` is `mergeRanges` of the pieces (plan.ts:2910): sorted and merged. The pieces themselves are in reading order (wrapped).
- `recent` and `rescue` use `rangesOf` (:3087, :3105): sorted and merged.
- `new` is in learning order, not mushaf order (143 of 1500 day-0 plans: `[114:1-6, 113:1-5, …]`, `[76:23-31, 27:1-4]`). It is split at surah boundaries, so adjacent ranges are left unmerged (72 plans: `[1:1-7, 2:1-3]`). Relearning and its `then` are concatenated, not merged (:3060).

So "task.ranges" has no single invariant beyond "valid, disjoint". Each consumer re-sorts or merges as it needs, for example recite.tsx:360.

## 3. Dataset integrity: results

All CONFIRMED by `zz-audit-ranges-data.test.ts`:
- 114 surahs: ayah counts equal the standard Hafs list, total 6236, and `start` is consistent.
- 30 juz start at the Tanzil places.
- 240 quarters and 60 hizb: each juz is 8 quarters, each hizb 4.
- 556 passages: each lies inside one surah, and every surah begins a passage.
- 7 manzils begin at surahs 1, 5, 10, 17, 26, 37, 50.
- The 15 sajdas match.
- 604 pages in the 1405 table, strictly increasing, so every page holds an ayah that begins on it.
- `AYAH_LINES` sums to 9060 lines.
- The 1421 and Indo-Pak tables are strictly increasing, and each layout partitions its pages.
- Every `*OfAyah` agrees with its `*Range` at every one of the 6236 ayahs.

Observations (not defects):
- **The juz data (Tanzil) differs from the Madinah print's page tops for juz 4, 7, 11 and 26.** Juz 4 begins at 3:93 in the data but page 62 begins at 3:92. Juz 7: 5:82 vs 5:83. Juz 11: 9:93 vs 9:94. Juz 26: 46:1 vs page 502 beginning at 45:33. `MARKERS.md:55-57` documents the Tanzil/quran.com choice for juz 4 only. "Juz 4" (titleOf) therefore names a stretch one ayah off what the reciter's own print marks. **DECISION FOR OWNER**: keep the Tanzil boundaries, or document all four.
- **The binary searches clamp silently out of range.** `pageOfAyah(0)`, `(-5)`, `(NaN)` and `(1.5)` all give 1; `pageOfAyah(6237)` gives 604, and the other `*OfAyah` behave the same. `juzRange(31)` → `{end: 6236}` (no start); `juzRange(0)` → `{end: 0}`; `surahRange(115)` throws. No production caller was seen passing such values. The fuzz found no invalid id in any plan. RECOMMENDATION: assert in tests rather than guard in hot paths.
- `AYAH_LINES` and `juzPages` use the 1405 table while every page shown is 1421 (deliberate: MUSHAFS.md). `history.tsx:464` maps a legacy `{page}` from `placeOfTitle` through the 1405 `pageRange`: legacy titles only.

## 4. Range operations vs the reference model (3000 seeded cases each)

| Property | Result |
|---|---|
| `mergeRanges` = model (sorted, disjoint, non-adjacent, same coverage; input not mutated) | Pass 3000/3000 |
| `coverOf` = model | Pass |
| `rangesWithout` = model subtraction | Pass |
| `titleOfRanges` names exactly the ayahs (any order, overlaps); when "and N more", claims nothing extra | Pass. 0 failures, 1340 inexact by design |
| `placeParts` name + line under name exactly (or a prefix with "N more stretches"); `whole` iff one run | Pass |
| `spanTitle` on canonical input: exact; when "in parts", the ends and whole-surah words are right | Pass |
| `pagesTouchedList`, `pagesCompletedList`, `pageRefOf` name exactly the pages touched / completed in THE_PRINT | Pass |
| `labelOf().title === titleOfRanges` | Pass |
| `ayahsCount` on raw input | **513/3000 wrong**: overlaps counted twice (e.g. 210 said, 209 distinct). Exact on canonical input. |
| `spanTitle` on raw (unsorted/overlapping) input | **9/3000 wrong**: reversed titles ("Al-Ma'idah 82–81", "Al-Ma'un to Quraysh"), extra ayahs claimed, ayahs omitted. |

Both of the last two rows are **latent**: every production caller found passes canonical input. `spanTitle` is reached only via `runTitle` with per-piece reading-order ranges, and the plan fuzz found 0 wrong piece titles. `ayahsCount` is called with disjoint ranges (log-session merges via `pick`; plan.ts:3065 combines a disjoint portion and its `then`). Fixture S1: `spanTitle([18:1-3, 18:2, 18:5-8]) = "Al-Kahf 1–8"` although 18:4 is not given. The cause is labels.ts:167: `count` sums the overlaps, and labels.ts:165-166 takes the first and last elements as the ends. SUSPECTED risk only; RECOMMENDATION: normalize inside, or assert the precondition.

## 5. Plans from random inventories

Over 1500 day-0 plans and 2400 simulated days these were **never** seen:
- an invalid id, or a reversed or empty range;
- a review task naming an unmemorized ayah;
- a new task naming a memorized ayah;
- an ayah twice within a task, or in two tasks of one day;
- pieces that differ from the task's ranges, or an ayah in two pieces;
- a join outside its piece, or `then` outside its task;
- an old piece's title claiming or omitting an ayah;
- a recent or rescue title wrong.

This is evidence, not proof: random inventories with 40 days of the pattern-rated simulation, no asides, goals, by heart or assignments.

What was seen is in §6 (G, H, F1) and the representation notes in §2.

## 6. Confirmed defects (fixtures in `zz-audit-ranges-fixtures.test.ts`, output in `ranges/run-output.txt`)

### F2. Recite's "Play these ayahs" plays everything between the task's first and last stretch. CONFIRMED (high user impact)

Code:
- `src/app/recite.tsx:360`: `stretches = [...mergeRanges(mainRanges(task)), ...mergeRanges(task.then?.ranges ?? [])].sort(...)`.
- `:366`: `play(stretches[0].start, stretches[stretches.length - 1].end, task.kind === 'new' ? LISTEN_TIMES : 1)`.
- `:630` is the same: `play(held, stretches[last].end)`.
- `lib/ayah-player.ts:499` `play(from, to)` recites every id from `from` through `to`.

Fixture: Al-Mulk 1–3 relearning, Al-Qari'ah 1–4 tried, order 'start', 60 min. The new task is `[67:1-3, 101:1-11, 1:1-3]` (17 ayahs). The button calls `play(1:1, 101:11, 3)`: **6168 ayahs, each 3 times**.

The same happens with any old review that has pulled pieces or a wrapped run, and with any non-contiguous new portion (143 of 1500 random day-0 new tasks were out of mushaf order, which always spans a gap). Unassigned, unmemorized or set-aside material is played as if it were the task.

Fix: play the stretches in order, one after another (a queue of ranges in the order recited), never one span from min to max. That needs `ayah-player` to accept `AyahRange[]`.

### F3. An old review task's `title` names only the walk's run when pieces were pulled forward. CONFIRMED

Code:
- `plan.ts:2923`: `title: run.takes.length || pieces.length === 1 ? pieces[0].title : titleOfRanges(ranges)`.
- The same rule is duplicated in `stopped.ts:183`.

The title is written to `review_log.title` (`recitation.ts:167`) and shown as the History row and its sheet (`history.tsx:398`, `:466`). History's Open in Mushaf parses it (`history.tsx:463` `placeOfTitle`). It is also shown as Recite's header (`recite.tsx:416` `mainTitle(task)`).

Fuzz: in 1077 planned days (of about 3900) an old review had more than one piece and a title equal to the first piece's.

Fixture: Al-Ahzab and Ad-Dukhan memorized, Al-Ahzab 59–73 late, walk at Ad-Dukhan. The title is "Ad-Dukhan, then Al-Ahzab 1–50" but the ranges are `[33:1-50, 33:59-73, 44:1-59]`. **Al-Ahzab 59–73 is recited and credited but never named in History or Recite's header.**

Not a credit error: the undo data and the weekly figures use the ranges.

Fix: name the whole task. Either the run's title plus the pulled pieces ("…, and Al-Ahzab 59–73"), or `placeParts`/`titleOfRanges` of the ranges, with the reading order kept. **DECISION FOR OWNER** on the wording. Note the historical rows already saved keep the old titles.

### F4. Today's card and task sheet drop the pulled pieces whenever the run wraps. CONFIRMED

Code: `components/today.tsx:1131-1133` (featured card) and `:1550-1552` (task sheet). When `mainTitle(task)` contains ", then ", the card takes its name and line from the title instead of `placeParts(ranges)`. With F3 that title is the run alone.

Fixture (same as F3): the card says "Ad-Dukhan" / "then Al-Ahzab 1–50", with no "and 1 more stretch". Fuzz: 57 planned days had a wrapped run plus pulled pieces, so the card never named the pulled material. Without a wrap the card uses `placeParts(ranges)` and is correct ("and N more stretches").

Fix: falls out of F3. Or derive both lines from the pieces.

### F1. `mainTitle` cuts at the LAST ", then ", so new lines are named as relearning. CONFIRMED (low–medium)

Code: `ui/task-look.ts:50-54` (`lastIndexOf(', then ')`). The new-lines title (`portionTitle`, plan.ts:1517-1534) itself joins groups with ", then " when they lie apart.

Fixture (as F2): the title is "Al-Mulk 1–3, then Al-Qari'ah, then Al-Fatihah 1–3", `then.title` is "Al-Qari'ah, then Al-Fatihah 1–3", and `mainTitle` gives **"Al-Mulk 1–3, then Al-Qari'ah"**. The relearning is only 67:1-3. Recite's header (`recite.tsx:416`) shows "Relearn · Al-Mulk 1–3, then Al-Qari'ah", while the gold line says "Then new: Al-Qari'ah, then Al-Fatihah 1–3". Al-Qari'ah is named twice, once as relearning. Today's card splits that wrong main title again at the first ", then " (today.tsx:1132).

Fuzz: about 35 relearning tasks.

Fix: store the relearning's own title (e.g. `Task.mainTitle`, or derive it as `portionTitle(mainRanges(task))`) instead of string-splitting a composed title.

## 7. Suspected / for the owner

- **S2. Backward and in-learning-order titles read as mushaf intervals.** `portionTitle` (plan.ts:1517) names a backward portion by its ends in learning order:
  - "At-Takathur to Al-Qari'ah 9" for `[102:1-8, 101:1-9]`;
  - "Al-Qadr to Al-'Alaq 12" for `[97:1-5, 96:1-12]`;
  - "Al-Qari'ah 10 to Al-'Adiyat" for `[101:10-11, 100:1-11]`.

  Read against the mushaf, "Al-Qari'ah 10 to Al-'Adiyat" could mean 100…101:10. It is documented intent ("backward when learning from the end"), but it is the one naming family where the words are not a mushaf interval. 92 such titles appeared in day-0 plans. DECISION FOR OWNER: keep, or name each surah part explicitly ("Al-Qari'ah 10–11 and Al-'Adiyat").
- **S3. Two spellings for one ayah set.** `portionTitle` gives "Al-Fatihah to Al-Baqarah 3" where `titleOf`/`describeRange` give "Al-Fatihah 1 to Al-Baqarah 3". The same ayahs carry different words in a new task and in a review, the log and history search. `placeOfTitle` must parse both. RECOMMENDATION: one namer.
- **S1** (latent; §4): `spanTitle` and `ayahsCount` trust callers to pass sorted, disjoint ranges. `mergeRanges` trusts callers to pass valid ranges.
- `recitation.ts:171-176` builds `belowSolid` assuming `rows` ascend by id. This was not exercised beyond the existing tests: SUSPECTED only if rows can arrive unordered.

## 8. Duplicated logic

1. **Normalize: two implementations.** `mergeRanges` and `coverOf`, which differ on invalid input.
2. **ids/mask → ranges: eight hand copies.** See §2. One of them (plan.ts:1496) is also surah-aware.
3. **Distinct measure: two implementations.** `ranges.ts:measureRanges` (onboarding only) and `pages.ts` `sessionPageEquivalents` with the ayah count. Their page figures are the same quantity (Σ 1/ayahs-on-page = lines/15).
4. **Lines of ranges: four implementations.** `plan.ts:1503 linesIn` (a loop), `stopped.ts:80 linesIn` (a loop), `pages.ts:53 linesIn` (prefix sums), `khatm.ts:128 linesOf` (prefix sums).
5. **The old-review title rule appears twice.** `plan.ts:2923` and `stopped.ts:183` (F3 must be fixed in both).
6. **Pages touched appear three times.** `pages.ts:pagesTouchedList`, `labels.ts:pageRefOf` (its own run building), `qcf.ts` (min..max page list, which fills gaps between stretches: by design for the reader's strip).
7. **The "first ', then '" title split appears three times.** `task-look.ts:52` (last), `today.tsx:1132` and `:1551` (first). The parsing of composed titles is itself fragile (F1).

## 9. Proposed canonical range model (RECOMMENDATION)

A small `src/lib/coverage.ts`, pure, with no new persisted state:

- `type Cover = readonly AyahRange[]` is **canonical**: sorted, disjoint, non-adjacent, `1 <= start <= end <= 6236`, integers. Constructors: `cover(ranges)` (= today's `coverOf`), `coverOfMask(mask, within?)` and `coverOfIds(ids)`. They replace the eight loops and `rangesOf`.
- Operations: `union`, `minus` (= `rangesWithout`), `intersect`, `contains(cover, id)` (binary search), `size(cover)` (distinct ayahs), `lines(cover)` (one prefix-sum table, pages.ts), `splitAtSurahs(cover)`, `equals`.
- **An ordered sequence stays a separate, named type**: `type Reading = AyahRange[]`, ranges in recitation order, possibly wrapping. It is used for old-review pieces, new work in learning order and stop points. `Reading → Cover` is explicit (`cover(reading)`); there is no implicit sorting anywhere.
- Naming takes a `Cover` (`titleOfRanges`, `placeParts`, `pageRefOf`) or a `Reading` (`runTitle`, `portionTitle`). `spanTitle` asserts its precondition in dev.
- **Task:** keep `ranges` canonical for every kind (old/recent/rescue already are). Give new work's learning order its own field (or derive it), and keep `title` derivable from the structure: never parse composed titles (F1, F4). The audio player takes a `Reading` (F2).

**Invariants, each a test that already exists in the scratch files and could be promoted:**

1. Data: every division partitions 1..6236. Passages never cross a surah. Juz = 8 quarters, hizb = 4. Counts are 114/30/60/240/556/604. The reference surah counts and juz starts are typed in. (`data` test)
2. Every `Cover` operation equals the bitset model on seeded random inputs, including invalid-input behaviour. (`props` tests)
3. Every name parses back to exactly its ayahs ("N more" / "in parts": claims nothing extra, the ends are right), and `pageRefOf` gives exactly the pages touched. (`props`)
4. For random inventories and simulated runs, every task:
   - has valid ids;
   - in review names memorized only, and in new work unmemorized only;
   - shares no ayah with another task of the day;
   - has pieces that equal its cover;
   - has `then` ⊆ ranges;
   - has words that claim nothing extra and omit nothing. (`plan` test; it also needs asides, goals, by heart and assignments.)
5. What is played, highlighted and logged equals the task's cover (F2, F3, F4). This needs a pure "what Recite plays" function to test.

## 10. Risks

- **Fixing F3 changes `review_log.title` for new rows only.** Old rows keep their titles. `placeOfTitle` and history search must accept both. The weekly figures and deletion use undo data, not titles (unaffected).
- **Making `new.ranges` canonical** would break consumers that rely on learning order (`stopped.ts` stop points, `portionTitle`, recite order). Do it only alongside a separate `Reading` field.
- **`perf-identity` hashes `whyOf` words; title changes may need re-recording.** Re-record only those lines, as CLAUDE.md requires.
- **Not covered here:** asides, goals, assignments, by heart and long-ayah parts in the random plan fuzz; screens other than the code paths cited (nothing was looked at on a device); performance of the proposed helpers.
