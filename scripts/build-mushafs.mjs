#!/usr/bin/env node
/**
 * Checks or rebuilds the mushaf layouts' page-start tables. See src/data/MUSHAFS.md
 * for where each layout comes from, its licence and what it was checked against.
 *
 *   node scripts/build-mushafs.mjs                      rebuild every table from its recorded input
 *   node scripts/build-mushafs.mjs --check              the same, writing nothing; fails if a table is stale
 *   node scripts/build-mushafs.mjs <id> <source>        check one source against what is bundled
 *   node scripts/build-mushafs.mjs <id> <source> --write   and record it: the CSV and the table
 *
 * The recorded inputs are scripts/mushaf-sources/<id>.csv (`page,surah,ayah`: the
 * first ayah that begins on each page), listed in scripts/mushaf-sources/sources.json
 * with their origin, licence, checksum and retrieval date. The built tables are
 * src/data/mushaf-<id>.json, `{ "pageStarts": [...] }`: global ayah ids only.
 *
 * <source> is one of
 *   - Tanzil's quran-data.xml (https://tanzil.net/res/text/metadata/quran-data.xml,
 *     CC BY 3.0), whose <page index sura aya> entries are the Madinah 1405 AH print;
 *   - a CSV of `page,surah,ayah` rows (header optional);
 *   - a DigitalKhatt page text (quran_text_*.ts in github.com/DigitalKhatt/digitalkhatt-js,
 *     MIT): the Quran's text line by line, page by page, with its ayah-end marks. Only
 *     where each ayah begins is taken from it; none of the text is kept.
 *
 * Every reference is converted to a global ayah id with the same quran-meta.json
 * that src/data/quran.ts uses, then checked: pages numbered 1..N with none
 * missing, starts strictly increasing, page 1 starting at Al-Fatiha 1, and every
 * reference an ayah that exists. From a page text, also: 114 surahs, every surah's
 * ayah marks numbered 1..n with n the Hafs count, so all 6,236 ayahs are placed.
 * Nothing is written if a check fails.
 *
 * `madinah-15` lives in quran-meta.json (`pageStarts`, also the plan's measure of
 * length): it is only ever compared, unless given a source with --write.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const flag = (name) => process.argv.includes(`--${name}`);
const [id, source] = args;

const metaPath = join(root, 'src/data/quran-meta.json');
const meta = JSON.parse(readFileSync(metaPath, 'utf8'));
const sourcesDir = join(root, 'scripts/mushaf-sources');
const manifest = JSON.parse(readFileSync(join(sourcesDir, 'sources.json'), 'utf8'));
const csvPath = (layout) => join(sourcesDir, `${layout}.csv`);
const tablePath = (layout) => join(root, `src/data/mushaf-${layout}.json`);

function idOf(surahNo, ayahNo, where) {
  const surah = meta.surahs[surahNo - 1];
  if (!surah || ayahNo < 1 || ayahNo > surah.ayahs) throw new Error(`${where}: ${surahNo}:${ayahNo} does not exist`);
  return surah.start + ayahNo - 1;
}

const DIGITS = '٠١٢٣٤٥٦٧٨٩';
const SURAH_HEADING = 'سُورَةُ';
const BASMALA = 'بِسْمِ';
/** An ayah-end mark and its number. (The IndoPak text sets one mark, Al-Fatiha's sixth, with U+202E in place of U+06DD.) */
const MARK = /((?:۝|‮)[٠-٩]*)/;
const hasLetters = (s) => /[ء-يٱ-ۓ]/.test(s);

/**
 * [page, surah, ayah] for the first ayah that begins on each page of a DigitalKhatt
 * page text. An ayah begins at the first letters after the mark that ends the one
 * before (or after the surah's heading and basmala); pause and ruku' signs that
 * trail a mark belong to the ayah it ends.
 */
function rowsFromPageText(text) {
  const pages = [...text.matchAll(/\[\s*((?:'[^']*',?\s*)+)\]/g)].map((m) => [...m[1].matchAll(/'([^']*)'/g)].map((l) => l[1]));
  let surah = 0;
  let ayah = 0;
  let begun = false;
  let afterHeading = false;
  const begins = [];
  const endSurah = () => {
    if (surah > 0 && ayah - 1 !== meta.surahs[surah - 1].ayahs) throw new Error(`surah ${surah}: ${ayah - 1} ayahs marked, ${meta.surahs[surah - 1].ayahs} expected`);
  };
  pages.forEach((lines, index) => {
    const page = index + 1;
    for (const line of lines) {
      if (line.startsWith(SURAH_HEADING)) {
        // Al-Fatiha is numbered two ways (the basmala as its first ayah, or unnumbered): it is page 1 either way.
        if (surah === 1) {
          if (begins.some(([p, s]) => s === 1 && p !== 1)) throw new Error('Al-Fatiha is not all on page 1');
          begins.splice(0, begins.length, ...Array.from({ length: 7 }, (_, i) => [1, 1, i + 1]));
        } else endSurah();
        surah++;
        ayah = 1;
        begun = false;
        afterHeading = true;
        continue;
      }
      const tokens = line.split(MARK);
      const numbered = tokens.some((t) => /^(?:۝|‮)[٠-٩]+$/.test(t));
      const heading = afterHeading && line.startsWith(BASMALA) && !numbered;
      afterHeading = false;
      if (heading) continue; // the basmala that heads a surah is not one of its ayahs
      for (const token of tokens) {
        const mark = /^(?:۝|‮)([٠-٩]*)$/.exec(token);
        if (!mark) {
          if (!begun && hasLetters(token)) {
            begun = true;
            begins.push([page, surah, ayah]);
          }
          continue;
        }
        const n = [...mark[1]].reduce((sum, d) => sum * 10 + DIGITS.indexOf(d), 0);
        if (!mark[1]) throw new Error(`page ${page}: an unnumbered mark inside ${surah}:${ayah}`);
        if (surah !== 1 && n !== ayah) throw new Error(`page ${page}: mark ${n} where ${surah}:${ayah} should end`);
        if (!begun) throw new Error(`page ${page}: ${surah}:${ayah} ends with no text`);
        ayah++;
        begun = false;
      }
    }
  });
  endSurah();
  if (surah !== 114) throw new Error(`${surah} surah headings found, 114 expected`);
  if (begins.length !== meta.totalAyahs) throw new Error(`${begins.length} ayahs placed, ${meta.totalAyahs} expected`);
  const rows = [];
  let k = 0;
  for (let page = 1; page <= pages.length; page++) {
    while (k < begins.length && begins[k][0] < page) k++;
    if (k >= begins.length || begins[k][0] !== page) throw new Error(`page ${page}: no ayah begins on it`);
    rows.push(begins[k]);
  }
  return rows;
}

/** [page, surah, ayah] rows as a source states them. */
function rowsOf(text) {
  const head = text.trimStart();
  if (head.startsWith('<')) return [...text.matchAll(/<page index="(\d+)" sura="(\d+)" aya="(\d+)"/g)].map((m) => m.slice(1).map(Number));
  if (/^(let|const|export)\s/.test(head)) return rowsFromPageText(text);
  return text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && !/^[a-z#]/i.test(line))
    .map((line) => line.split(',').map((cell) => Number(cell.trim())));
}

function startsOf(rows) {
  const pageStarts = rows.map(([page, surah, ayah], i) => {
    if (page !== i + 1) throw new Error(`row ${i + 1}: expected page ${i + 1}, found ${page}`);
    return idOf(surah, ayah, `page ${page}`);
  });
  if (pageStarts.length === 0) throw new Error('no pages found');
  if (pageStarts[0] !== 1) throw new Error('page 1 does not start at Al-Fatiha 1');
  for (let i = 1; i < pageStarts.length; i++) {
    if (pageStarts[i] <= pageStarts[i - 1]) throw new Error(`page ${i + 1} does not start after page ${i}`);
  }
  return pageStarts;
}

const tableText = (pageStarts) => JSON.stringify({ pageStarts }) + '\n';
const csvText = (rows) => 'page,surah,ayah\n' + rows.map((r) => r.join(',')).join('\n') + '\n';
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

if (!id) {
  // Every listed layout, from its recorded input.
  let stale = 0;
  for (const entry of manifest.layouts) {
    if (!entry.table) continue;
    const rows = rowsOf(readFileSync(csvPath(entry.id), 'utf8'));
    const pageStarts = startsOf(rows);
    if (pageStarts.length !== entry.pages) throw new Error(`${entry.id}: ${pageStarts.length} pages, ${entry.pages} listed`);
    const built = tableText(pageStarts);
    const current = existsSync(tablePath(entry.id)) ? readFileSync(tablePath(entry.id), 'utf8') : '';
    const fresh = built === current;
    console.log(`${entry.id}: ${pageStarts.length} pages, all checks pass, ${fresh ? 'table up to date' : flag('check') ? 'TABLE IS STALE' : 'table written'}`);
    if (!fresh && flag('check')) stale++;
    if (!fresh && !flag('check')) writeFileSync(tablePath(entry.id), built);
  }
  process.exit(stale ? 2 : 0);
}

if (!source) {
  console.error('usage: node scripts/build-mushafs.mjs [--check] | <id> <quran-data.xml | pages.csv | quran_text_*.ts> [--write]');
  process.exit(1);
}

const raw = readFileSync(source);
const rows = rowsOf(raw.toString('utf8'));
const pageStarts = startsOf(rows);
console.log(`${id}: ${pageStarts.length} pages, all checks pass`);
console.log(`source sha256 ${createHash('sha256').update(raw).digest('hex')}`);

if (id === 'madinah-15') {
  const agrees = same(meta.pageStarts, pageStarts);
  console.log(agrees ? 'agrees exactly with quran-meta.json' : 'DIFFERS from quran-meta.json');
  if (!agrees && flag('write')) {
    meta.pageStarts = pageStarts;
    writeFileSync(metaPath, JSON.stringify(meta));
    console.log('quran-meta.json updated');
  }
  if (!agrees && !flag('write')) process.exit(2);
} else {
  const bundled = existsSync(tablePath(id)) ? JSON.parse(readFileSync(tablePath(id), 'utf8')).pageStarts : null;
  const agrees = !!bundled && same(bundled, pageStarts);
  console.log(bundled ? (agrees ? `agrees exactly with mushaf-${id}.json` : `DIFFERS from mushaf-${id}.json`) : `no mushaf-${id}.json yet`);
  if (flag('write')) {
    writeFileSync(csvPath(id), csvText(rows));
    writeFileSync(tablePath(id), tableText(pageStarts));
    console.log(`wrote ${csvPath(id)} and ${tablePath(id)}; list it in sources.json and src/data/mushafs.ts`);
  } else if (!agrees) process.exit(2);
}
