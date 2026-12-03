/**
 * Every place the app names a stretch of the Quran goes through here.
 *
 * A stretch is named by surah and ayah ("Al-Baqarah 142–152"), or as the whole
 * unit it is ("Juz 30", "Hizb 57", "Al-Mulk", "Hizb 3, second quarter"). Where
 * it sits is named by the Quran's own markers ("Juz 2, Hizb 3, second quarter").
 * A page number is only ever a separate, optional reference (`pageRef`), from
 * the print the reciter chose, never part of a title or a place.
 */
import type { Mushaf } from '@/data/mushafs';
import { cover, size } from '@/lib/coverage';
import {
  type AyahRange,
  ayahRef,
  hizbOfAyah,
  hizbRange,
  juzOfAyah,
  juzRange,
  quarterOfAyah,
  startsQuarter,
  quarterRange,
  surahOfAyah,
  surahRange,
} from '@/data/quran';

export type Label = {
  /** What it is: "Al-Baqarah 142–152", "Juz 30", "Al-Mulk to Al-Haqqah". */
  title: string;
  /** Where it begins: "Juz 2, Hizb 3, second quarter". */
  place: string;
  /** "page 22" or "pages 22–24" in the reciter's print; null when they chose none. */
  pageRef: string | null;
};

const QUARTER_WORD = ['first', 'second', 'third', 'fourth'] as const;

const same = (a: AyahRange, b: AyahRange) => a.start === b.start && a.end === b.end;

/** "Al-Mulk 1–5", or "An-Nas to Al-Falaq" when a range crosses surahs. Plain surah and ayah, no larger units. */
export function describeRange(range: AyahRange): string {
  const a = ayahRef(range.start);
  const b = ayahRef(range.end);
  if (a.surah.n !== b.surah.n) {
    const whole = a.ayah === 1 && b.ayah === b.surah.ayahs;
    return whole ? `${a.surah.en} to ${b.surah.en}` : `${a.surah.en} ${a.ayah} to ${b.surah.en} ${b.ayah}`;
  }
  if (a.ayah === 1 && b.ayah === a.surah.ayahs) return a.surah.en;
  if (a.ayah === b.ayah) return `${a.surah.en} ${a.ayah}`;
  return `${a.surah.en} ${a.ayah}–${b.ayah}`;
}

/** "Hizb 3, second quarter" for quarter `n` (1–240). */
export function quarterName(n: number): string {
  return `Hizb ${Math.ceil(n / 4)}, ${QUARTER_WORD[(n - 1) % 4]} quarter`;
}

/**
 * A range named as the whole juz, hizb or surah it is ("Juz 30", "Hizb 57",
 * "Al-Mulk"), several whole surahs as "Al-Mulk to Al-Qalam", a whole quarter
 * that is not whole surahs by its quarter; else by surah and ayah. Whole
 * surahs win over a quarter: the reciter knows a surah by its name.
 */
export function titleOf(range: AyahRange): string {
  const juz = juzOfAyah(range.start);
  if (same(range, juzRange(juz))) return `Juz ${juz}`;
  const hizb = hizbOfAyah(range.start);
  if (same(range, hizbRange(hizb))) return `Hizb ${hizb}`;
  const first = surahOfAyah(range.start).n;
  const last = surahOfAyah(range.end).n;
  if (surahRange(first).start === range.start && surahRange(last).end === range.end) return describeRange(range);
  const quarter = quarterOfAyah(range.start);
  if (same(range, quarterRange(quarter))) return quarterName(quarter);
  return describeRange(range);
}

/**
 * What a task covers as a card sets it: a name in its largest words and one line under it. One stretch inside a
 * surah is the surah's name over its ayahs ("At-Tur" over "Ayahs 1–8"). A whole surah, a juz or a run of surahs
 * keeps its one title and has no second line. Several stretches are the first one's title over what follows it
 * ("and Al-Waqi'ah 1–40", "and 3 more stretches"), so the name never reads as the whole of the task.
 * `whole` says the name alone is everything the task covers.
 */
export function placeParts(ranges: AyahRange[]): { name: string; under: string | null; whole: boolean } {
  const merged = mergeRanges(ranges);
  if (merged.length === 0) return { name: '', under: null, whole: true };
  if (merged.length > 1) {
    const rest = merged.length - 1;
    return { name: titleOfRanges([merged[0]]), under: rest === 1 ? `and ${titleOfRanges([merged[1]])}` : `and ${rest} more stretches`, whole: false };
  }
  const title = titleOfRanges(merged);
  const a = ayahRef(merged[0].start);
  const b = ayahRef(merged[0].end);
  // Named by surah and ayah (not as a juz, hizb or quarter), and not the whole surah.
  if (a.surah.n !== b.surah.n || title !== describeRange(merged[0]) || title === a.surah.en) return { name: title, under: null, whole: true };
  return { name: a.surah.en, under: a.ayah === b.ayah ? `Ayah ${a.ayah}` : `Ayahs ${a.ayah}\u2060–\u2060${b.ayah}`, whole: true };
}

/**
 * What a task covers as the featured card sets it, from its title (`said`, the plan's words in reading order) and its
 * own ranges. A review whose round wraps is recited in the order its title says ("Al-Ma'arij, then Al-Qalam 1–33
 * and Al-Haqqah 38–52"): the name is the first part, the line the rest, in those words. Anything else is
 * `placeParts`. One answer for the card and the rows (`taskPlace`), so a task reads the same wherever it is named.
 */
export function taskParts(said: string, own: AyahRange[]): { name: string; under: string | null; whole: boolean } {
  const wrap = said.indexOf(', then ');
  return wrap > 0 ? { name: said.slice(0, wrap), under: `then ${said.slice(wrap + 7)}`, whole: false } : placeParts(own);
}

/**
 * What a task covers as a row sets it (Up next, Completed, Skipped, Week ahead): the featured card's name and line
 * on one line ("Al-Fajr, then An-Naba to An-Nazi'at and Al-Mutaffifin", "Al-Mulk 1–10 and 3 more stretches"), so a
 * task reads the same in a row as on the card (owner D-I: short in rows and on the card, every stretch in the sheet).
 * One stretch inside a surah is its title ("At-Tur 1–8").
 */
export function taskPlace(said: string, own: AyahRange[]): string {
  const parts = taskParts(said, own);
  if (parts.whole || !parts.under) return parts.under ? titleOfRanges(own) : parts.name;
  return `${parts.name}${parts.under.startsWith('then ') ? ', ' : ' '}${parts.under}`;
}

/** A name as VoiceOver is given it: without the joiners and no-break spaces that only steer line breaks. */
export function spokenText(words: string): string {
  return words.replace(/\u2060/g, '').replace(/\u00a0/g, ' ');
}

/** A count with its unit, singular for one: "1 minute", "3 minutes". `many` for an irregular plural. */
export function counted(n: number, one: string, many: string = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`;
}

/** Parts spoken as sentences: each part's own closing mark is kept once ("Why this?" never becomes "Why this?."). */
export function joinSpoken(parts: (string | null | undefined | false)[]): string {
  const kept = parts.filter((p): p is string => !!p && !!p.trim()).map((p) => p.trim());
  return kept.map((p, i) => (i < kept.length - 1 && !/[.?!]$/.test(p) ? `${p}.` : p)).join(' ');
}

/** A name set large, kept whole at its hyphen: "Al-Hadid" never breaks after "Al-". */
export function unbroken(name: string): string {
  return name.replace(/-/g, '\u2060-\u2060');
}

/** Ranges merged where they touch, in order. */
export function mergeRanges(ranges: readonly AyahRange[]): AyahRange[] {
  // One normaliser for the app (lib/coverage): invalid ranges are dropped, never passed through (E26).
  return cover(ranges);
}

/** At most this many separate stretches are named one by one; past it, the first "and N more". */
const NAMED_PARTS = 3;

/**
 * Several ranges, given in any order: one title when they run on ("Al-Mulk",
 * however many passages it came as); else each stretch named in mushaf order,
 * the surah's name not repeated ("Al-Baqarah 142–147 and 153–157", "Al-Masad 1
 * and Al-Ikhlas to An-Nas"); past NAMED_PARTS stretches, "… and 3 more".
 */
export function titleOfRanges(ranges: AyahRange[]): string {
  const runs = mergeRanges(ranges);
  if (runs.length === 0) return '';
  if (runs.length === 1) return titleOf(runs[0]);
  const parts = runNames(runs);
  if (parts.length > NAMED_PARTS) return `${parts[0]} and ${parts.length - 1} more`;
  return listed(parts);
}

/** Each merged stretch by its own name, in order, a surah's name not repeated inside the stretch before's surah. */
function runNames(runs: AyahRange[]): string[] {
  return runs.map((run, i) => {
    const title = titleOf(run);
    const before = i > 0 ? surahOfAyah(runs[i - 1].end) : null;
    const surah = surahOfAyah(run.start);
    // In the surah the stretch before ended in, and inside it: the ayahs alone ("153–157").
    const inside = before?.n === surah.n && surahOfAyah(run.end).n === surah.n && title.startsWith(`${surah.en} `);
    return inside ? title.slice(surah.en.length + 1) : title;
  });
}

const listed = (names: string[]) => (names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}` : (names[0] ?? ''));

/**
 * What a task covers as its detail sheet sets it (owner D-I: a concise card, the full coverage in the details): as
 * `placeParts`, a name over one line, but the line names every other stretch, never "and 3 more stretches". Ranges
 * come in reading order: where the reading goes back in the mushaf (a review that wraps round to Al-Fatihah) the line
 * goes on with "then", so the order read is the order said ("and Al-Mulk 1–10, then Al-Fatihah").
 */
export function everyStretch(ranges: AyahRange[]): { name: string; under: string | null; whole: boolean } {
  if (mergeRanges(ranges).length <= 1) return placeParts(ranges);
  // A new part wherever the reading goes back in the mushaf, as plan's `runTitle` reads a run.
  const groups: AyahRange[][] = [];
  for (const [i, r] of ranges.entries()) {
    if (i > 0 && r.start < ranges[i - 1].end) groups.push([r]);
    else if (groups.length) groups[groups.length - 1].push(r);
    else groups.push([r]);
  }
  const names = groups.map((group) => runNames(mergeRanges(group)));
  const [first, ...rest] = names[0];
  const lines = [rest.length ? `and ${listed(rest)}` : null, ...names.slice(1).map((group) => `then ${listed(group)}`)].filter(Boolean);
  return { name: first, under: lines.join(', ') || null, whole: false };
}

/**
 * One stretch read in order from its first ayah to its last. With nothing stepped over it is named as `titleOf`
 * names it ("Al-Mulk", "Juz 30", "Al-Humazah to Al-Fil"). When it steps over material between (resting, set aside,
 * recited lately), its parts are named as they are ("Al-Qalam 1–33 and Al-Haqqah 38–52"): naming such a stretch
 * by its ends alone ("Al-Qalam 1 to Al-Haqqah 52") read as everything between them, which is not what is recited
 * (owner, 2026-12-02). Only with more parts than can be named is it its ends, said to be in parts. A bare surah
 * name always means all of that surah is read.
 */
export function spanTitle(given: AyahRange[]): string {
  // One stretch read from its first ayah to its last: named over its cover, so unsorted or overlapping input can
  // neither drop an ayah nor name it backward (E26). A run read out of mushaf order is cut first (`runTitle`).
  const ranges = cover(given);
  if (!ranges.length) return '';
  const start = ranges[0].start;
  const end = ranges[ranges.length - 1].end;
  const count = (from: number, to: number) => ranges.reduce((n, r) => n + Math.max(0, Math.min(to, r.end) - Math.max(from, r.start) + 1), 0);
  if (count(start, end) === end - start + 1) return titleOf({ start, end });
  // Steps over something: each part by its own name while they can be named.
  if (mergeRanges(ranges).length <= NAMED_PARTS) return titleOfRanges(ranges);
  const a = ayahRef(start);
  const b = ayahRef(end);
  // Never "Al-Kahf 1–110": that reads as all of it.
  if (a.surah.n === b.surah.n) return a.ayah === 1 && b.ayah === b.surah.ayahs ? `${a.surah.en}, in parts` : `${a.surah.en} ${a.ayah}–${b.ayah}, in parts`;
  const whole = (n: number) => count(surahRange(n).start, surahRange(n).end) === surahRange(n).end - surahRange(n).start + 1;
  return `${whole(a.surah.n) ? a.surah.en : `${a.surah.en} ${a.ayah}`} to ${whole(b.surah.n) ? b.surah.en : `${b.surah.en} ${b.ayah}`}, in parts`;
}

/** "Juz 2, Hizb 3, second quarter": where ayah `id` sits. */
export function placeOf(id: number): string {
  const quarter = quarterOfAyah(id);
  return `Juz ${juzOfAyah(id)}, ${quarterName(quarter)}`;
}

/** "Al-Baqarah 5": one ayah by its surah's name and its number. */
export function ayahName(id: number): string {
  const a = ayahRef(id);
  return `${a.surah.en} ${a.ayah}`;
}

/**
 * A metadata line: short facts joined by a middle dot, the empty ones left out ("Juz 2, Hizb 3 · page 22"). The one
 * way two facts are put side by side (docs/CONTENT_STYLE_GUIDE: a dot only between two short facts).
 */
export function factLine(...facts: (string | null | undefined | false)[]): string {
  return facts.filter(Boolean).join(' · ');
}

/** Where a stretch begins and its pages in the print: "Juz 2, Hizb 3, second quarter · page 22" (no page when none). */
export function pageLine(label: Pick<Label, 'place' | 'pageRef'>): string {
  return factLine(label.place, label.pageRef);
}

/** "12 Noor", or "+12 Noor" for Noor just earned: the one way Noor is written beside a figure (grouped as the phone writes numbers). */
export function noorText(n: number, earned = false): string {
  return `${earned ? '+' : ''}${new Intl.NumberFormat().format(n)} Noor`;
}

/**
 * "page 22", "pages 22–24", or the pages the ranges are actually on when they lie apart ("pages 582 and
 * 603–604": 13 ayahs in two surahs are never "pages 582–604"), in the chosen print; null for none. Past
 * NAMED_PARTS runs of pages, the first to the last, said to be in parts. Never broken across lines: a
 * no-break space after "page(s)" and word joiners around each dash (it sits beside a title).
 */
export function pageRefOf(ranges: AyahRange[], mushaf: Mushaf): string | null {
  const { layout } = mushaf;
  if (!layout || ranges.length === 0) return null;
  // Runs of pages touched, from the ranges merged: an ayah is on the page it begins on.
  const runs: { from: number; to: number }[] = [];
  for (const r of mergeRanges(ranges)) {
    const from = layout.pageOfAyah(r.start);
    const to = layout.pageOfAyah(r.end);
    const last = runs[runs.length - 1];
    if (last && from <= last.to + 1) last.to = Math.max(last.to, to);
    else runs.push({ from, to });
  }
  const run = ({ from, to }: { from: number; to: number }) => (from === to ? String(from) : `${from}\u2060–\u2060${to}`);
  if (runs.length === 1) return runs[0].from === runs[0].to ? `page\u00A0${runs[0].from}` : `pages\u00A0${run(runs[0])}`;
  if (runs.length > NAMED_PARTS) return `pages\u00A0${runs[0].from}\u2060–\u2060${runs[runs.length - 1].to}, in parts`;
  return `pages\u00A0${runs.slice(0, -1).map(run).join(', ')} and ${run(runs[runs.length - 1])}`;
}

/**
 * Title, place and optional page reference for a stretch (one range or several). A whole juz is placed as the
 * juz, a whole hizb as its juz and hizb: never by the quarter it happens to begin with (Q-066).
 */
export function labelOf(ranges: AyahRange | AyahRange[], mushaf: Mushaf): Label {
  const list = Array.isArray(ranges) ? ranges : [ranges];
  const start = list.length ? Math.min(...list.map((r) => r.start)) : 1;
  const runs = mergeRanges(list);
  const whole = runs.length === 1 ? runs[0] : null;
  const juz = juzOfAyah(start);
  const hizb = hizbOfAyah(start);
  const place =
    whole && same(whole, juzRange(juz)) ? `Juz ${juz}` : whole && same(whole, hizbRange(hizb)) ? `Juz ${juz}, Hizb ${hizb}` : placeOf(start);
  return { title: titleOfRanges(list), place, pageRef: pageRefOf(list, mushaf) };
}

/** "1 section" / "3 sections": a count of passages (ruku'). */
export function sectionsCount(n: number): string {
  return n === 1 ? '1 section' : `${n} sections`;
}

/** "1 ayah" / "12 ayahs" in the ranges. */
export function ayahsCount(ranges: AyahRange[]): string {
  // Distinct ayahs: an overlap is one ayah, not two (E26).
  const n = size(ranges);
  return n === 1 ? '1 ayah' : `${n} ayahs`;
}

/**
 * Where an ayah sits by hizb, as a printed mushaf's margin marks it: "Hizb 59" in its first quarter, then
 * "1/4 Hizb 59", "1/2 Hizb 59", "3/4 Hizb 59" (the reader's page footer, for the page's first ayah).
 */
export function hizbMark(ayah: number): string {
  const quarter = quarterOfAyah(ayah);
  const hizb = Math.ceil(quarter / 4);
  const part = ['', '1/4 ', '1/2 ', '3/4 '][(quarter - 1) % 4];
  return `${part}Hizb ${hizb}`;
}

/** The hizb mark of the quarter that begins in a range (a page), or null when none begins there: shown only where it changes. */
export function hizbMarkIn(range: AyahRange): string | null {
  for (let id = range.start; id <= range.end; id++) if (startsQuarter(id)) return hizbMark(id);
  return null;
}
