#!/usr/bin/env node
/**
 * Rebuilds src/data/quran-markers.json, the Quran's own divisions, from Tanzil's
 * Quran metadata (CC BY 3.0). See src/data/MARKERS.md for the source and checks.
 *
 *   node scripts/build-markers.mjs <quran-data.xml> [info.json]
 *
 * <quran-data.xml> is https://tanzil.net/res/text/metadata/quran-data.xml.
 * [info.json] is optional: fawazahmed0/quran-api's info.json
 * (https://cdn.jsdelivr.net/gh/fawazahmed0/quran-api@1/info.json, public domain);
 * when given, the script refuses to write if any marker differs from it.
 *
 * Output, every value a global ayah id (1 = Al-Fatiha 1, 6236 = An-Nas 6):
 *   quarterStarts  240 rub' al-hizb starts (every 4th begins a hizb, every 8th a juz)
 *   rukuStarts     556 ruku' starts (every surah begins one)
 *   manzilStarts   7 manzil starts
 *   sajdas         15 ayahs of prostration
 * Juz starts already live in quran-meta.json; they are checked, not copied.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const [xmlPath, infoPath] = process.argv.slice(2);
if (!xmlPath) {
  console.error('usage: node scripts/build-markers.mjs <quran-data.xml> [info.json]');
  process.exit(1);
}
const meta = JSON.parse(readFileSync(join(root, 'src/data/quran-meta.json'), 'utf8'));
const TOTAL = meta.totalAyahs;
function idOf(surahNo, ayahNo, where) {
  const surah = meta.surahs[surahNo - 1];
  if (!surah || ayahNo < 1 || ayahNo > surah.ayahs) throw new Error(`${where}: ${surahNo}:${ayahNo} does not exist`);
  return surah.start + ayahNo - 1;
}

const xml = readFileSync(xmlPath, 'utf8');
if (!/license="cc-by"/.test(xml)) throw new Error('quran-data.xml no longer states its CC BY licence; check the source');
function read(tag) {
  return [...xml.matchAll(new RegExp(`<${tag} index="(\\d+)" sura="(\\d+)" aya="(\\d+)"`, 'g'))].map((m, i) => {
    if (Number(m[1]) !== i + 1) throw new Error(`${tag} ${i + 1}: out of order`);
    return idOf(Number(m[2]), Number(m[3]), `${tag} ${i + 1}`);
  });
}

const out = { quarterStarts: read('quarter'), rukuStarts: read('ruku'), manzilStarts: read('manzil'), sajdas: read('sajda') };
const juz = read('juz');
const counts = { quarterStarts: 240, rukuStarts: 556, manzilStarts: 7, sajdas: 15 };

for (const [key, list] of Object.entries(out)) {
  if (list.length !== counts[key]) throw new Error(`${key}: ${list.length}, expected ${counts[key]}`);
  for (let i = 1; i < list.length; i++) if (list[i] <= list[i - 1]) throw new Error(`${key} ${i + 1} is not after ${i}`);
  if (key !== 'sajdas' && list[0] !== 1) throw new Error(`${key} does not begin at Al-Fatiha 1`);
  if (list[list.length - 1] > TOTAL) throw new Error(`${key} runs past the last ayah`);
}
if (JSON.stringify(juz) !== JSON.stringify(meta.juzStarts)) throw new Error('juz starts differ from quran-meta.json');
for (let j = 0; j < 30; j++) if (out.quarterStarts[j * 8] !== juz[j]) throw new Error(`juz ${j + 1} is not 8 quarters`);
const rukus = new Set(out.rukuStarts);
for (const s of meta.surahs) if (!rukus.has(s.start)) throw new Error(`surah ${s.n} does not begin a ruku'`);
const surahStarts = new Set(meta.surahs.map((s) => s.start));
for (const m of out.manzilStarts) if (!surahStarts.has(m)) throw new Error(`manzil at ${m} is not a surah start`);

if (infoPath) {
  const info = JSON.parse(readFileSync(infoPath, 'utf8'));
  const starts = (key) => info[key].references.map((r) => idOf(r.start.chapter, r.start.verse, key));
  const pairs = [
    ['quarterStarts', starts('maqras')],
    ['rukuStarts', starts('rukus')],
    ['manzilStarts', starts('manzils')],
    ['sajdas', info.sajdas.references.map((r) => idOf(r.chapter, r.verse, 'sajdas'))],
  ];
  for (const [key, other] of pairs) {
    if (JSON.stringify(other) !== JSON.stringify(out[key])) throw new Error(`${key} differs from info.json`);
  }
  if (JSON.stringify(starts('juzs')) !== JSON.stringify(meta.juzStarts)) throw new Error('juz differ from info.json');
  console.log('agrees exactly with info.json');
}

writeFileSync(join(root, 'src/data/quran-markers.json'), JSON.stringify(out) + '\n');
console.log(`wrote quran-markers.json: ${Object.entries(out).map(([k, v]) => `${v.length} ${k}`).join(', ')}`);
