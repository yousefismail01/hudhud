#!/usr/bin/env node
/**
 * Builds src/data/quran-meta.json, the one source of the surahs' metadata and of the juz and page starts, from two
 * recorded inputs in scripts/surah-info-sources/:
 *
 *  - tanzil-quran-data.xml: Tanzil Quran metadata 1.0 (https://tanzil.net/res/text/metadata/quran-data.xml,
 *    (C) 2008-2009 Tanzil.info, CC BY 3.0; the same file, by sha256, that MARKERS.md and MUSHAFS.md record).
 *    Gives each surah's ayah count and first ayah, its Arabic name, its meaning (`ename`), its transliteration
 *    (`tname`: the English names the app showed until 2026-12-02), and the juz and Madinah page starts.
 *  - quran-metadata-surah-name.json: QUL's surah names (qul.tarteel.ai; {"n": {id, name, name_simple, name_arabic,
 *    revelation_order, revelation_place, verses_count, bismillah_pre}}). Gives `en` = `name_simple` ("Al-Fatihah",
 *    "Ali 'Imran"): plain ASCII, read and typed as it is shown. Owner's request, 2026-12-02: "use this for surah
 *    names".
 *
 *   node scripts/build-surah-meta.mjs            check, write
 *   node scripts/build-surah-meta.mjs --check    the same, writing nothing; fails if quran-meta.json differs
 *
 * Each surah is written as { n, ar, en, meaning, ayahs, start, alt? }:
 *  - `ar`: the Arabic name. Tanzil and QUL agree on all 114 (checked); four are written as standard orthography
 *    and the Quran's own text write them (`AR_SPELLING` below, with the evidence), the source's spelling kept in
 *    MARKERS.md. Only the hamza's seat differs (checked), so Arabic search, which folds it, finds both.
 *  - `alt`: other English spellings a surah is found by (Tanzil's `tname`, where it is not `en`). Searched, never
 *    shown; read through `surahSpellings` (src/data/surah-names.ts).
 *
 * Checked before anything is written: the xml's sha256; 114 surahs numbered 1 to 114; contiguous ayah ranges adding
 * up to 6236; QUL's ids and `verses_count` against Tanzil; 30 juz and 604 pages, strictly increasing from ayah 1.
 */
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const tanzilPath = join(root, 'scripts/surah-info-sources/tanzil-quran-data.xml');
const qulPath = join(root, 'scripts/surah-info-sources/quran-metadata-surah-name.json');
const metaPath = join(root, 'src/data/quran-meta.json');
const check = process.argv.includes('--check');

const TANZIL_SHA256 = '8867c1d88191472adec9db694b3cd9f135b1a2ef580574d32cf888dcb22c5c7a';

/**
 * Where the app writes a surah's Arabic name otherwise than Tanzil (and QUL, and quran.com, which share Tanzil's
 * spelling). Checked 2026-12-02; the evidence is in src/data/MARKERS.md ("Surah names"):
 *  - 14 إبراهيم and 76 الإنسان: the hamza of a proper name and of the noun إنسان is a hamzat qat', written; the
 *    Quran writes them so (14:35 إِبْرَٰهِيمُ, 76:1 ٱلْإِنسَـٰنِ). The source has ابراهيم, الانسان.
 *  - 82 الانفطار and 84 الانشقاق: verbal nouns of form VII (انفعال) begin with a hamzat wasl, never written with a
 *    hamza; the Quran's own verbs in the first ayahs carry the wasla (82:1 ٱنفَطَرَتْ, 84:1 ٱنشَقَّتْ). The source
 *    has الإنفطار, الإنشقاق.
 */
const AR_SPELLING = { 14: 'إبراهيم', 76: 'الإنسان', 82: 'الانفطار', 84: 'الانشقاق' };

const fail = (message) => {
  console.error(message);
  process.exit(1);
};

const xml = readFileSync(tanzilPath, 'utf8');
const sha = createHash('sha256').update(readFileSync(tanzilPath)).digest('hex');
if (sha !== TANZIL_SHA256) fail(`tanzil-quran-data.xml has sha256 ${sha}, expected ${TANZIL_SHA256}`);
const qul = JSON.parse(readFileSync(qulPath, 'utf8'));
const raw = readFileSync(metaPath, 'utf8');

const attrs = (tag) =>
  [...xml.matchAll(new RegExp(`<${tag} ([^>]*?)/>`, 'g'))].map((m) => Object.fromEntries([...m[1].matchAll(/(\w+)="([^"]*)"/g)].map((a) => [a[1], a[2]])));

const suras = attrs('sura');
if (suras.length !== 114) fail(`${suras.length} suras in the xml, expected 114`);
if (Object.keys(qul).length !== 114) fail(`${Object.keys(qul).length} entries in QUL's file, expected 114`);

/** Arabic with the hamza's seat folded away: the only difference a spelling of ours may have from the source. */
const hamzaFolded = (s) => s.replace(/[أإآٱ]/g, 'ا');

const surahs = [];
let next = 1;
for (let n = 1; n <= 114; n++) {
  const t = suras[n - 1];
  const q = qul[String(n)];
  if (Number(t.index) !== n) fail(`xml sura ${n} is numbered ${t.index}`);
  if (!q || q.id !== n) fail(`QUL entry ${n} is missing or has id ${q?.id}`);
  const ayahs = Number(t.ayas);
  const start = Number(t.start) + 1;
  if (start !== next) fail(`surah ${n} starts at ${start}, expected ${next}`);
  next = start + ayahs;
  if (q.verses_count !== ayahs) fail(`surah ${n}: ${q.verses_count} ayahs in QUL, ${ayahs} in Tanzil`);
  if (q.name_arabic !== t.name) fail(`surah ${n}: QUL's Arabic name ${q.name_arabic} differs from Tanzil's ${t.name}`);
  if (typeof q.name_simple !== 'string' || !/^[A-Za-z' -]+$/.test(q.name_simple)) fail(`surah ${n}: name_simple ${JSON.stringify(q.name_simple)} is not plain`);
  const ar = AR_SPELLING[n] ?? t.name;
  if (AR_SPELLING[n] && (AR_SPELLING[n] === t.name || hamzaFolded(AR_SPELLING[n]) !== hamzaFolded(t.name))) {
    fail(`surah ${n}: ${AR_SPELLING[n]} is not the source's ${t.name} with another hamza`);
  }
  const surah = { n, ar, en: q.name_simple, meaning: t.ename, ayahs, start };
  if (t.tname !== q.name_simple) surah.alt = [t.tname];
  surahs.push(surah);
}
const totalAyahs = next - 1;
if (totalAyahs !== 6236) fail(`${totalAyahs} ayahs, expected 6236`);

/** Global id of a (sura, aya) reference. */
const idOf = (ref) => surahs[Number(ref.sura) - 1].start + Number(ref.aya) - 1;
const startsOf = (tag, count) => {
  const starts = attrs(tag).map(idOf);
  if (starts.length !== count) fail(`${starts.length} ${tag} starts, expected ${count}`);
  if (starts[0] !== 1 || starts.some((s, i) => i > 0 && s <= starts[i - 1])) fail(`${tag} starts do not increase from ayah 1`);
  return starts;
};

const meta = { totalAyahs, surahs, pageStarts: startsOf('page', 604), juzStarts: startsOf('juz', 30) };

const built = JSON.stringify(meta);
if (built === raw) console.log('quran-meta.json is up to date');
else if (check) {
  console.error('quran-meta.json differs from what its sources build');
  process.exit(2);
} else {
  writeFileSync(metaPath, built);
  console.log('quran-meta.json updated');
}
