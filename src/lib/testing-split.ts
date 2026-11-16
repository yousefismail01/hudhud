/**
 * Test-only: finds the ways a day's plan can show one stretch as two things: one
 * surah split between pieces or tasks, contiguous material listed separately,
 * and whole units not named as the unit. Run over simulated days by `split.test.ts`.
 */
import {
  AYAH_LINES,
  type AyahRange,
  hizbOfAyah,
  hizbRange,
  juzOfAyah,
  juzRange,
  passageOfAyah,
  quarterOfAyah,
  quarterRange,
  surahOfAyah,
  surahRange,
  surahs,
} from '@/data/quran';
import { mergeRanges, quarterName } from '@/lib/labels';
import type { Task } from '@/lib/plan';
import type { Snapshot } from '@/lib/snapshot';
import { AyahState } from '@/lib/strength';

export type SplitKind =
  /** Two pieces of one task run on from each other (one ends at the ayah before the other starts). */
  | 'pieces-contiguous'
  /** Two pieces of one task touch the same surah, not contiguous. */
  | 'pieces-same-surah'
  /** A title or piece title says "and N more" where its three or fewer stretches could each be named. */
  | 'and-more'
  /** A whole surah written with its ayah numbers ("Al-Mulk 1–30"). */
  | 'whole-surah-digits'
  /** Ranges that are exactly one whole unit (or several whole surahs) not named as that unit. */
  | 'unit-unnamed'
  /** The same surah in old review and rescue on one day. */
  | 'old-rescue'
  /** Any of the cross-task kinds where the two run on from each other. */
  | 'old-rescue-contiguous'
  | 'old-recent-contiguous'
  | 'recent-rescue-contiguous'
  | 'new-recent-contiguous'
  | 'new-old-contiguous'
  /** The same surah in old and recent review on one day. */
  | 'old-recent'
  /** The same surah in recent review and rescue. */
  | 'recent-rescue'
  /** The same surah in new work and recent review (part learned lately, part today). */
  | 'new-recent'
  /** The same surah in new work and old review. */
  | 'new-old'
  /** A relearning task and its `then` in the same surah: one surah named twice. */
  | 'relearn-then'
  /** New work stops one passage (or less) short of the surah's end when the rest is small. */
  | 'new-short'
  /** A bare surah name in a title, though some of the surah is not in the task. */
  | 'name-for-part';

export type Finding = { kind: SplitKind; text: string };

const surahsOf = (ranges: AyahRange[]): Set<number> => {
  const out = new Set<number>();
  for (const { start, end } of ranges) for (let s = surahOfAyah(start).n; s <= surahOfAyah(end).n; s++) out.add(s);
  return out;
};

const touches = (a: AyahRange[], b: AyahRange[]) => a.some((x) => b.some((y) => x.end + 1 === y.start || y.end + 1 === x.start));

/** The unit name the ranges should carry when they are exactly one whole unit, or several whole surahs; else null. */
export function unitNameOf(ranges: AyahRange[]): string | null {
  const runs = mergeRanges(ranges);
  if (runs.length !== 1) return null;
  const r = runs[0];
  const juz = juzOfAyah(r.start);
  const jr = juzRange(juz);
  if (jr.start === r.start && jr.end === r.end) return `Juz ${juz}`;
  const hizb = hizbOfAyah(r.start);
  const hr = hizbRange(hizb);
  if (hr.start === r.start && hr.end === r.end) return `Hizb ${hizb}`;
  const a = surahOfAyah(r.start);
  const b = surahOfAyah(r.end);
  if (surahRange(a.n).start === r.start && surahRange(b.n).end === r.end) return a.n === b.n ? a.en : `${a.en} to ${b.en}`;
  const q = quarterOfAyah(r.start);
  const qr = quarterRange(q);
  if (qr.start === r.start && qr.end === r.end) return quarterName(q);
  return null;
}

function checkTitle(where: string, title: string, ranges: AyahRange[], out: Finding[]) {
  // Up to three stretches apart are named one by one (see titleOfRanges); only past that "and N more".
  if (/ and \d+ more/.test(title) && mergeRanges(ranges).length <= 3) out.push({ kind: 'and-more', text: `${where}: "${title}"` });
  for (const s of surahs) {
    if (s.ayahs > 1 && title.includes(`${s.en} 1–${s.ayahs}`)) out.push({ kind: 'whole-surah-digits', text: `${where}: "${title}"` });
  }
  const unit = unitNameOf(ranges);
  // New work learned from the end names its surahs in the order learned ("An-Naas to Al-Falaq").
  const backward = unit?.includes(' to ') ? unit.split(' to ').reverse().join(' to ') : null;
  if (unit && title !== unit && title !== backward) out.push({ kind: 'unit-unnamed', text: `${where}: "${title}" is ${unit}` });
  // A bare surah name means all of it.
  const ids = new Set(ranges.flatMap(({ start, end }) => Array.from({ length: end - start + 1 }, (_, i) => start + i)));
  for (const s of surahs) {
    const at = title.search(new RegExp(`(^|[ ,])${s.en.replace(/[-']/g, '\\$&')}(?!, in parts)(?=$|,| and | to |, then )`));
    if (at < 0) continue;
    const { start, end } = surahRange(s.n);
    let missing = 0;
    for (let id = start; id <= end; id++) if (!ids.has(id)) missing++;
    if (missing) out.push({ kind: 'name-for-part', text: `${where}: "${title}" names ${s.en}, ${missing} of ${s.ayahs} ayahs not in it` });
  }
}

/** True when the rest of the surah after ayah `end`, still to learn, is at most one passage and small beside the task. */
function stopsShort(snapshot: Snapshot, task: Task): string | null {
  if (task.part || task.relearn || !task.ranges.length) return null;
  const last = task.ranges[task.ranges.length - 1].end;
  const surah = surahOfAyah(last);
  const { end } = surahRange(surah.n);
  if (last >= end) return null;
  for (let id = last + 1; id <= end; id++) if (snapshot.state[id] !== AyahState.NotStarted) return null;
  if (passageOfAyah(last + 1) !== passageOfAyah(end)) return null;
  // The rest is the surah's last passage (or its tail).
  let restLines = 0;
  let taskLines = 0;
  for (let id = last + 1; id <= end; id++) restLines += AYAH_LINES[id];
  for (const r of task.ranges) for (let id = r.start; id <= r.end; id++) taskLines += AYAH_LINES[id];
  if (restLines > taskLines * 0.5) return null;
  return `${task.title} leaves ${surah.en} ${last + 1 - surahRange(surah.n).start + 1}–${surah.ayahs} (${restLines.toFixed(1)} of ${taskLines.toFixed(1)} lines)`;
}

/** Everything a screen would show of one day's tasks, checked. `snapshot` is progress the plan was built from. */
export function scanDay(tasks: Task[], snapshot: Snapshot): Finding[] {
  const out: Finding[] = [];
  for (const task of tasks) {
    if (task.then) {
      const cut = task.title.lastIndexOf(', then ');
      checkTitle(task.kind, cut > 0 ? task.title.slice(0, cut) : task.title, task.ranges.filter((r) => !task.then!.ranges.includes(r)), out);
      checkTitle(`${task.kind} then`, task.then.title, task.then.ranges, out);
    } else if (task.part) {
      checkTitle(task.kind, task.title.replace(/, day \d+ of \d+$/, ''), task.ranges, out);
    } else checkTitle(task.kind, task.title, task.ranges, out);
    const pieces = task.pieces ?? [];
    for (const p of pieces) checkTitle(`${task.kind} ${p.role}`, p.title, p.ranges, out);
    for (let i = 0; i < pieces.length; i++) {
      for (let j = i + 1; j < pieces.length; j++) {
        const a = pieces[i];
        const b = pieces[j];
        if (touches(a.ranges, b.ranges)) out.push({ kind: 'pieces-contiguous', text: `${a.role} "${a.title}" + ${b.role} "${b.title}"` });
        else if ([...surahsOf(a.ranges)].some((s) => surahsOf(b.ranges).has(s))) out.push({ kind: 'pieces-same-surah', text: `${a.role} "${a.title}" + ${b.role} "${b.title}"` });
      }
    }
    if (task.then) {
      const own = task.ranges.filter((r) => !task.then!.ranges.some((t) => t.start === r.start && t.end === r.end));
      // The same surah in both, named twice in the title.
      const named = (s: number) => task.title.split(surahs[s - 1].en).length - 1;
      if ([...surahsOf(own)].some((s) => surahsOf(task.then!.ranges).has(s) && named(s) > 1)) out.push({ kind: 'relearn-then', text: task.title });
    }
    if (task.kind === 'new') {
      const short = stopsShort(snapshot, task);
      if (short) out.push({ kind: 'new-short', text: short });
    }
  }
  const of = (kind: Task['kind']) => tasks.find((t) => t.kind === kind);
  const pairs: [Task['kind'], Task['kind'], SplitKind][] = [
    ['old', 'rescue', 'old-rescue'],
    ['old', 'recent', 'old-recent'],
    ['recent', 'rescue', 'recent-rescue'],
    ['new', 'recent', 'new-recent'],
    ['new', 'old', 'new-old'],
  ];
  for (const [x, y, kind] of pairs) {
    const a = of(x);
    const b = of(y);
    if (!a || !b) continue;
    const shared = [...surahsOf(a.ranges)].filter((s) => surahsOf(b.ranges).has(s));
    if (!shared.length) continue;
    const contiguous = touches(a.ranges, b.ranges);
    out.push({ kind, text: `${x} "${a.title}" + ${y} "${b.title}"${contiguous ? ' (contiguous)' : ''}` });
    if (contiguous) out.push({ kind: `${kind}-contiguous` as SplitKind, text: `${x} "${a.title}" + ${y} "${b.title}"` });
  }
  return out;
}
