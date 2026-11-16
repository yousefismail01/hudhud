#!/usr/bin/env node
/**
 * Checks or rebuilds a mushaf layout's page-start table. See src/data/MUSHAFS.md
 * for where each layout comes from.
 *
 *   node scripts/build-mushafs.mjs <id> <source> [--write]
 *
 * <source> is either
 *   - Tanzil's quran-data.xml (https://tanzil.net/res/text/metadata/quran-data.xml,
 *     CC BY 3.0), whose <page index sura aya> entries are the Madinah print, or
 *   - a CSV of `page,surah,ayah` rows (header optional): the first ayah of each page.
 *
 * Every reference is converted to a global ayah id with the same quran-meta.json
 * that src/data/quran.ts uses, then checked: pages numbered 1..N with none
 * missing, starts strictly increasing, page 1 starting at Al-Fatiha 1, and every
 * reference an ayah that exists. Nothing is written if a check fails.
 *
 * For `madinah-15` the table lives in quran-meta.json (`pageStarts`): without
 * --write the script only reports whether the source agrees with it. Any other
 * id is written to src/data/mushaf-<id>.json as { "pageStarts": [...] }, to be
 * registered in src/data/mushafs.ts by hand with its lines per page.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const [id, source] = process.argv.slice(2);
const write = process.argv.includes('--write');
if (!id || !source) {
  console.error('usage: node scripts/build-mushafs.mjs <id> <quran-data.xml | pages.csv> [--write]');
  process.exit(1);
}

const metaPath = join(root, 'src/data/quran-meta.json');
const meta = JSON.parse(readFileSync(metaPath, 'utf8'));
function idOf(surahNo, ayahNo, where) {
  const surah = meta.surahs[surahNo - 1];
  if (!surah || ayahNo < 1 || ayahNo > surah.ayahs) throw new Error(`${where}: ${surahNo}:${ayahNo} does not exist`);
  return surah.start + ayahNo - 1;
}

const text = readFileSync(source, 'utf8');
/** [page, surah, ayah] rows as the source states them. */
const rows = text.trimStart().startsWith('<')
  ? [...text.matchAll(/<page index="(\d+)" sura="(\d+)" aya="(\d+)"/g)].map((m) => m.slice(1).map(Number))
  : text
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line && !/^[a-z]/i.test(line))
      .map((line) => line.split(',').map((cell) => Number(cell.trim())));

const pageStarts = rows.map(([page, surah, ayah], i) => {
  if (page !== i + 1) throw new Error(`row ${i + 1}: expected page ${i + 1}, found ${page}`);
  return idOf(surah, ayah, `page ${page}`);
});
if (pageStarts.length === 0) throw new Error('no pages found');
if (pageStarts[0] !== 1) throw new Error('page 1 does not start at Al-Fatiha 1');
for (let i = 1; i < pageStarts.length; i++) {
  if (pageStarts[i] <= pageStarts[i - 1]) throw new Error(`page ${i + 1} does not start after page ${i}`);
}
console.log(`${id}: ${pageStarts.length} pages, all checks pass`);

if (id === 'madinah-15') {
  const same = JSON.stringify(meta.pageStarts) === JSON.stringify(pageStarts);
  console.log(same ? 'agrees exactly with quran-meta.json' : 'DIFFERS from quran-meta.json');
  if (!same && write) {
    meta.pageStarts = pageStarts;
    writeFileSync(metaPath, JSON.stringify(meta));
    console.log('quran-meta.json updated');
  }
  if (!same && !write) process.exit(2);
} else if (write) {
  const out = join(root, `src/data/mushaf-${id}.json`);
  writeFileSync(out, JSON.stringify({ pageStarts }) + '\n');
  console.log(`wrote ${out}`);
}
