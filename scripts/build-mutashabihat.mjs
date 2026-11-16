#!/usr/bin/env node
/**
 * Rebuilds src/data/mutashabihat.json from Waqar144/Quran_Mutashabihat_Data
 * (CC0 1.0). See src/data/MUTASHABIHAT.md for the source and what was dropped.
 *
 *   node scripts/build-mutashabihat.mjs <path-to-a-checkout-of-that-repository>
 *
 * The checkout needs `txts/1.txt` to `txts/30.txt` (the hand-written surah:ayah
 * lists, one file per juz) and `mutashabiha_data.json` (the upstream build of
 * the same lists, grouped by juz, with 0-based absolute ayah numbers). The txt files are
 * converted; the upstream JSON is only used as an independent cross-check, and
 * the script refuses to write anything if the two disagree.
 *
 * Txt line format, as the upstream README describes it:
 *   src|dest[,dest...]            single ayahs
 *   s1,s2|d1,d2/e1,e2             passages of several ayahs, separated by "/"
 *   ...\n or ...\p                "show the next/previous ayah for context";
 *                                 dropped here, since the app shows no text.
 *
 * Output: { "<first id of the passage>": [[lastId, ...counterparts]] } where a
 * counterpart is a global ayah id, or [first, last] for a passage. Ids are the
 * app's global ids (1 = Al-Fatiha 1, 6236 = An-Nas 6).
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const source = process.argv[2];
if (!source) {
  console.error('usage: node scripts/build-mutashabihat.mjs <path-to-Quran_Mutashabihat_Data>');
  process.exit(1);
}

// The same mapping as ayahRef() in src/data/quran.ts, read from the same file.
const meta = JSON.parse(readFileSync(join(root, 'src/data/quran-meta.json'), 'utf8'));
function idOf(ref, where) {
  const m = /^(\d+):(\d+)$/.exec(ref);
  if (!m) throw new Error(`${where}: "${ref}" is not surah:ayah`);
  const surah = meta.surahs[Number(m[1]) - 1];
  const ayah = Number(m[2]);
  if (!surah || ayah < 1 || ayah > surah.ayahs) throw new Error(`${where}: ${ref} does not exist`);
  return surah.start + ayah - 1;
}

/** "2:47,2:48" → [first, last], requiring consecutive ayahs. */
function passage(text, where) {
  const ids = text.split(',').filter(Boolean).map((ref) => idOf(ref.trim(), where));
  if (ids.length === 0) throw new Error(`${where}: empty passage`);
  for (let i = 1; i < ids.length; i++) {
    if (ids[i] !== ids[i - 1] + 1) throw new Error(`${where}: "${text}" is not one run of consecutive ayahs`);
  }
  return [ids[0], ids[ids.length - 1]];
}

const notes = [];
/** Every (source passage → counterpart passage) the txt files state, as "a-b>c-d" strings. */
const stated = new Set();
for (let juz = 1; juz <= 30; juz++) {
  const lines = readFileSync(join(source, 'txts', `${juz}.txt`), 'utf8').split('\n');
  lines.forEach((raw, index) => {
    const where = `txts/${juz}.txt:${index + 1}`;
    const line = raw.trim().replace(/\\[np]$/, '');
    if (!line) return;
    const parts = line.split('|');
    if (parts.length !== 2) {
      // Upstream's own parser keeps the first two fields; do the same, and say so.
      notes.push(`${where}: "${raw}" has ${parts.length - 1} separators; kept "${parts[0]}|${parts[1]}" as upstream does`);
    }
    const [src, dests] = parts;
    const from = passage(src, where);
    const targets = dests.includes('/')
      ? dests.split('/').filter(Boolean).map((p) => passage(p, where))
      : dests.split(',').filter(Boolean).map((ref) => passage(ref, where));
    for (const to of targets) {
      if (to[0] === from[0] && to[1] === from[1]) throw new Error(`${where}: a passage paired with itself`);
      stated.add(`${from[0]}-${from[1]}>${to[0]}-${to[1]}`);
    }
  });
}

// Cross-check against the upstream build, whose ayah numbers are 0-based.
const upstream = new Set();
const asRange = (ayah) => (Array.isArray(ayah) ? [ayah[0] + 1, ayah[ayah.length - 1] + 1] : [ayah + 1, ayah + 1]);
// Upstream groups its entries by juz: { "1": [...], ..., "30": [...] }.
const built = JSON.parse(readFileSync(join(source, 'mutashabiha_data.json'), 'utf8'));
for (const entry of Object.values(built).flat()) {
  const from = asRange(entry.src.ayah);
  for (const mut of entry.muts) {
    const to = asRange(mut.ayah);
    upstream.add(`${from[0]}-${from[1]}>${to[0]}-${to[1]}`);
  }
}
const onlyTxt = [...stated].filter((k) => !upstream.has(k));
const onlyJson = [...upstream].filter((k) => !stated.has(k));
if (onlyTxt.length || onlyJson.length) {
  console.error('The txt files and mutashabiha_data.json disagree; not writing.');
  console.error('only in txt:', onlyTxt.slice(0, 20));
  console.error('only in json:', onlyJson.slice(0, 20));
  process.exit(1);
}

// Group by source passage, counterparts in mushaf order.
const bySource = new Map();
for (const key of stated) {
  const [from, to] = key.split('>');
  if (!bySource.has(from)) bySource.set(from, []);
  bySource.get(from).push(to.split('-').map(Number));
}
const out = {};
const sources = [...bySource.keys()].map((k) => k.split('-').map(Number)).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
for (const [first, last] of sources) {
  const like = bySource
    .get(`${first}-${last}`)
    .sort((a, b) => a[0] - b[0] || a[1] - b[1])
    .map(([s, e]) => (s === e ? s : [s, e]));
  (out[first] ??= []).push([last, ...like]);
}

const target = join(root, 'src/data/mutashabihat.json');
writeFileSync(target, JSON.stringify(out) + '\n');
for (const note of notes) console.log('note:', note);
console.log(`${stated.size} relations from ${sources.length} source passages written to src/data/mutashabihat.json`);
