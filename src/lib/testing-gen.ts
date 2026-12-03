/**
 * Test-only: seeded generators of inventories, plan settings and agendas for the engine's property,
 * reference-model and state-machine suites (engine audit Phase 0, docs/quality/engine-audit/PLAN.md §9).
 * Not imported by app code.
 *
 * - `xorshift(seed)`: the rng of the store fuzzer; `mulberry(seed)`: the rng of the audit's generator,
 *   kept so the seeds named in the audit reports (`auditScenario(26)`, …) reproduce the same scenario.
 * - `genInventory(r)`: memorized material drawn over all 114 surahs, in one of the shapes PLAN §9 lists
 *   (none, single ayahs, short/medium/long surahs whole or in part, several partial ranges inside one
 *   surah, gaps, juz crossings, nonconsecutive juz, nearly the whole Quran, a long-ayah surah).
 * - `genSettings(r)`: budgets 5–90, every focus and direction, goal keep/all/parts, set-day patterns.
 * - `genCase(seed)`: one of each, as a snapshot ready for `buildPlan`.
 * - `auditScenario(seed)`: the audit's own generator (fixtures/oblig/zz-audit-oblig-gen.ts.txt), verbatim
 *   in behaviour, for the defect fixtures that name its seeds.
 */
import { type AyahRange, juzRange, passageRange, surahRange, surahs, TOTAL_AYAHS, TOTAL_PASSAGES } from '@/data/quran';
import type { ProgressRow } from '@/lib/db';
import { type Agenda, DEFAULT_SETTINGS, NO_AGENDA, type PlanSettings, type Task } from '@/lib/plan';
import { emptySnapshot, type Snapshot, withRows } from '@/lib/snapshot';
import { AyahState, DAY_MS, dayKey, shiftDay } from '@/lib/strength';
import { NOW } from '@/lib/testing';

export type Rng = () => number;

/** Marsaglia xorshift32, as the store fuzzer uses: [0, 1). */
export function xorshift(seed: number): Rng {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s >>>= 0;
    s ^= s >>> 17;
    s ^= s << 5;
    s >>>= 0;
    return s / 4294967296;
  };
}

/** The audit generator's rng (a mulberry32 variant), kept so its seeds reproduce. */
export function mulberry(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const pick = <T>(r: Rng, xs: readonly T[]): T => xs[Math.floor(r() * xs.length)];
export const int = (r: Rng, lo: number, hi: number): number => lo + Math.floor(r() * (hi - lo + 1));

/** Every ayah of the ranges, in order, each once per range. */
export const idsOf = (ranges: readonly AyahRange[]): number[] => ranges.flatMap((x) => Array.from({ length: Math.max(0, x.end - x.start + 1) }, (_, i) => x.start + i));

const SHORT_FROM = 78;
const LONG_SURAHS = [2, 3, 4, 5, 6, 7, 9, 10, 11, 12, 16, 17, 18, 20, 26];
const MEDIUM_SURAHS = surahs.filter((s) => s.ayahs >= 40 && s.ayahs < 120 && s.n < SHORT_FROM).map((s) => s.n);

export type InventoryShape =
  | 'none'
  | 'single'
  | 'short-whole'
  | 'short-part'
  | 'medium'
  | 'long'
  | 'partials-in-surah'
  | 'gaps'
  | 'juz-crossing'
  | 'juz-nonconsecutive'
  | 'nearly-all'
  | 'long-ayah'
  | 'mixed';

export const SHAPES: readonly InventoryShape[] = ['none', 'single', 'short-whole', 'short-part', 'medium', 'long', 'partials-in-surah', 'gaps', 'juz-crossing', 'juz-nonconsecutive', 'nearly-all', 'long-ayah', 'mixed'];

const partOf = (r: Rng, s: AyahRange): AyahRange => {
  const a = int(r, s.start, s.end);
  return { start: a, end: int(r, a, s.end) };
};

/** Memorized ranges in one of the PLAN §9 shapes, over all 114 surahs. */
export function genRanges(r: Rng, shape: InventoryShape = pick(r, SHAPES)): AyahRange[] {
  switch (shape) {
    case 'none':
      return [];
    case 'single':
      return Array.from({ length: int(r, 1, 6) }, () => {
        const a = int(r, 1, TOTAL_AYAHS);
        return { start: a, end: a };
      });
    case 'short-whole':
      return Array.from({ length: int(r, 1, 8) }, () => surahRange(int(r, SHORT_FROM, 114)));
    case 'short-part':
      return Array.from({ length: int(r, 1, 5) }, () => partOf(r, surahRange(int(r, SHORT_FROM, 114))));
    case 'medium':
      return Array.from({ length: int(r, 1, 3) }, () => (r() < 0.5 ? surahRange(pick(r, MEDIUM_SURAHS)) : partOf(r, surahRange(pick(r, MEDIUM_SURAHS)))));
    case 'long': {
      const s = surahRange(pick(r, LONG_SURAHS));
      return r() < 0.4 ? [s] : [partOf(r, s)];
    }
    case 'partials-in-surah': {
      const s = surahRange(int(r, 1, 114));
      const out: AyahRange[] = [];
      let a = s.start;
      while (a <= s.end && out.length < 6) {
        a += int(r, 0, 8);
        if (a > s.end) break;
        const e = Math.min(s.end, a + int(r, 0, 12));
        out.push({ start: a, end: e });
        a = e + 2;
      }
      return out;
    }
    case 'gaps': {
      const p = int(r, 1, TOTAL_PASSAGES - 12);
      const out: AyahRange[] = [];
      for (let i = 0; i < 12; i += int(r, 1, 3)) out.push(passageRange(p + i));
      return out;
    }
    case 'juz-crossing': {
      const j = int(r, 1, 29);
      const end = juzRange(j).end;
      return [{ start: Math.max(1, end - int(r, 1, 60)), end: Math.min(TOTAL_AYAHS, end + int(r, 1, 60)) }];
    }
    case 'juz-nonconsecutive': {
      const all = Array.from({ length: 30 }, (_, i) => i + 1).filter(() => r() < 0.2);
      return (all.length ? all : [int(r, 1, 30)]).map(juzRange);
    }
    case 'nearly-all': {
      const out: AyahRange[] = [];
      for (let j = 1; j <= 30; j++) if (r() < 0.93) out.push(juzRange(j));
      return out;
    }
    case 'long-ayah':
      // Al-Baqarah up to (not including) 2:282, the longest ayah: the next new portion is a long ayah.
      return [{ start: surahRange(1).start, end: surahRange(2).start + 280 }];
    case 'mixed':
      return [...genRanges(r, 'short-whole'), ...genRanges(r, 'medium'), ...(r() < 0.3 ? genRanges(r, 'long') : [])];
  }
}

const STRENGTHS = [0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.85, 0.89, 0.9, 0.95, 1];

/** Progress rows for the ranges: each range its own strength, last review and (sometimes) memorized day. */
export function rowsOf(r: Rng, ranges: readonly AyahRange[], now = NOW): ProgressRow[] {
  const rows = new Map<number, ProgressRow>();
  for (const range of ranges) {
    const strength = pick(r, STRENGTHS);
    const reviewed = int(r, 0, 70);
    const learned = r() < 0.3 ? int(r, 0, 35) : -1;
    for (let id = range.start; id <= range.end; id++)
      rows.set(id, {
        ayah_id: id,
        state: AyahState.Memorized,
        strength,
        last_reviewed_at: now - reviewed * DAY_MS,
        memorized_at: learned < 0 ? 0 : now - Math.max(learned, reviewed) * DAY_MS,
        updated_at: now,
      });
  }
  return [...rows.values()];
}

const DAY_PATTERNS: readonly boolean[][] = [
  [true, true, true, true, true, true, true],
  [false, true, true, true, true, true, false],
  [false, true, false, true, false, true, false],
  [true, false, true, false, true, false, true],
];

/** Plan settings over PLAN §9's grid: budgets 5–90, every focus and direction, keep/all/parts, set-day patterns. */
export function genSettings(r: Rng, now = NOW): PlanSettings {
  const days = [...pick(r, DAY_PATTERNS)];
  days[new Date(now).getDay()] = true;
  return {
    ...DEFAULT_SETTINGS,
    minutes: pick(r, [5, 10, 20, 30, 45, 60, 90]),
    direction: pick(r, ['juz', 'end', 'start'] as const),
    goal: pick(r, ['all', 'keep', 'parts'] as const),
    goalJuz: [int(r, 1, 30), int(r, 26, 30)],
    focus: pick(r, ['balanced', 'new', 'keep'] as const),
    days,
  };
}

export type GenCase = { seed: number; shape: InventoryShape; ranges: AyahRange[]; snapshot: Snapshot; settings: PlanSettings; agenda: Agenda; desc: string };

/** One generated case: an inventory in a shape (cycled by seed so every shape is drawn), settings, and a walk sometimes. */
export function genCase(seed: number, now = NOW): GenCase {
  const r = xorshift(seed * 2654435761);
  const shape = SHAPES[seed % SHAPES.length];
  const ranges = genRanges(r, shape);
  const rows = rowsOf(r, ranges, now);
  // Sometimes a forgotten surah to relearn, or new lines tried and forgotten.
  if (r() < 0.15) {
    const s = surahRange(int(r, SHORT_FROM, 114));
    for (let id = s.start; id <= s.end; id++) if (!rows.some((x) => x.ayah_id === id)) rows.push({ ayah_id: id, state: AyahState.Memorizing, strength: 0.3, last_reviewed_at: now - 3 * DAY_MS, memorized_at: 0, updated_at: now });
  }
  const settings = genSettings(r, now);
  const agenda: Agenda = r() < 0.3 ? { ...NO_AGENDA, walk: int(r, 1, TOTAL_AYAHS) } : NO_AGENDA;
  return {
    seed,
    shape,
    ranges,
    snapshot: withRows(emptySnapshot(), rows),
    settings,
    agenda,
    desc: `seed ${seed} ${shape} ${settings.minutes}min ${settings.focus} ${settings.direction} ${settings.goal} walk=${agenda.walk ?? '-'} ranges=${JSON.stringify(ranges).slice(0, 160)}`,
  };
}

export type AuditScenario = { seed: number; snapshot: Snapshot; settings: PlanSettings; agenda: Agenda; memorizedRanges: AyahRange[]; desc: string };

/**
 * The audit's generator (docs/quality/engine-audit/fixtures/oblig/zz-audit-oblig-gen.ts.txt), kept exactly so the
 * seeds the reports name (F1 seeds 9 and 2, F2b seed 261, E5 seed 26, …) build the same scenario.
 */
export function auditScenario(seed: number, now = NOW): AuditScenario {
  const r = mulberry(seed);
  const rows = new Map<number, ProgressRow>();
  const memorizedRanges: AyahRange[] = [];
  const put = (range: AyahRange, row: Omit<ProgressRow, 'ayah_id'>) => {
    for (let id = range.start; id <= range.end; id++) rows.set(id, { ayah_id: id, ...row });
  };
  const blocks = int(r, 1, 12);
  const descs: string[] = [];
  for (let b = 0; b < blocks; b++) {
    const kind = r();
    let range: AyahRange;
    if (kind < 0.25) range = juzRange(int(r, 1, 30));
    else {
      const s = surahRange(r() < 0.6 ? int(r, 78, 114) : int(r, 1, 114));
      if (r() < 0.5) range = s;
      else {
        const len = s.end - s.start + 1;
        const a = s.start + int(r, 0, len - 1);
        const e = Math.min(s.end, a + int(r, 0, Math.max(0, len - 1)));
        range = { start: a, end: e };
      }
    }
    const strength = pick(r, STRENGTHS);
    const reviewedDaysAgo = int(r, 0, 70);
    const learned = r() < 0.35 ? int(r, 0, 35) : -1;
    put(range, { state: AyahState.Memorized, strength, last_reviewed_at: now - reviewedDaysAgo * DAY_MS, memorized_at: learned < 0 ? 0 : now - learned * DAY_MS, updated_at: now });
    memorizedRanges.push(range);
    descs.push(`${range.start}-${range.end}@${strength}/r${reviewedDaysAgo}/l${learned}`);
  }
  if (r() < 0.2) {
    const s = surahRange(int(r, 78, 114));
    put(s, { state: AyahState.Memorizing, strength: 0.3, last_reviewed_at: now - 3 * DAY_MS, memorized_at: 0, updated_at: now });
    descs.push(`relearn ${s.start}-${s.end}`);
  }
  if (r() < 0.15) {
    const s = surahRange(int(r, 78, 114));
    for (let id = s.start; id <= s.end; id++) if (!rows.has(id)) rows.set(id, { ayah_id: id, state: AyahState.NotStarted, strength: 0, last_reviewed_at: now - DAY_MS, memorized_at: 0, updated_at: now });
    descs.push(`retry ${s.start}-${s.end}`);
  }
  const snapshot = withRows(emptySnapshot(), [...rows.values()]);
  const days = [0, 1, 2, 3, 4, 5, 6].map(() => r() < 0.8);
  days[new Date(now).getDay()] = true;
  const settings: PlanSettings = {
    ...DEFAULT_SETTINGS,
    minutes: pick(r, [5, 8, 10, 15, 20, 30, 45, 60, 90, 120]),
    direction: pick(r, ['juz', 'end', 'start'] as const),
    goal: pick(r, ['all', 'all', 'parts', 'keep'] as const),
    goalJuz: [int(r, 1, 30), int(r, 26, 30)],
    focus: pick(r, ['balanced', 'balanced', 'new', 'keep'] as const),
    days,
    speed: { review: pick(r, [0.7, 1, 1.5]), fresh: pick(r, [0.7, 1, 1.5]) },
  };
  let agenda: Agenda = NO_AGENDA;
  const today = dayKey(now);
  if (r() < 0.25) {
    agenda = { ...agenda, goals: [{ id: 'g1', target: { unit: 'surah', n: int(r, 67, 114) }, by: shiftDay(today, int(r, 3, 90)), from: shiftDay(today, -5) }] };
    descs.push('goal');
  }
  if (r() < 0.25 && memorizedRanges.length) {
    const m = pick(r, memorizedRanges);
    agenda = {
      ...agenda,
      assigned: [
        { id: 'a1', kind: 'review', range: m, due: shiftDay(today, 2), from: shiftDay(today, -1) },
        ...(r() < 0.5 ? [{ id: 'a2', kind: 'memorize' as const, range: surahRange(int(r, 60, 114)), due: shiftDay(today, 10), from: shiftDay(today, -1) }] : []),
      ],
    };
    descs.push('assigned');
  }
  if (r() < 0.15 && memorizedRanges.length) {
    const m = pick(r, memorizedRanges);
    agenda = { ...agenda, asides: [{ id: 'x1', range: m, purpose: 'review', unit: 'surah', n: 1, until: shiftDay(today, 7), from: shiftDay(today, -4), othersLeft: false }] };
    descs.push('aside');
  }
  if (r() < 0.2) {
    agenda = { ...agenda, walk: int(r, 1, TOTAL_AYAHS) };
    descs.push(`walk ${agenda.walk}`);
  }
  return { seed, snapshot, settings, agenda, memorizedRanges, desc: `${settings.minutes}min ${settings.focus} ${settings.direction} ${settings.goal} | ${descs.join(' ')}` };
}

/** Per ayah, the tasks that name it (each task once, however its own ranges overlap). */
export function coverageOf(tasks: readonly Task[]): Map<number, string[]> {
  const out = new Map<number, string[]>();
  for (const t of tasks) {
    const seen = new Set<number>();
    for (const id of idsOf(t.ranges)) {
      if (seen.has(id)) continue;
      seen.add(id);
      const l = out.get(id) ?? [];
      l.push(`${t.id}${t.done ? '*' : ''}`);
      out.set(id, l);
    }
  }
  return out;
}

/** Random ranges for the reference-model tests (the ranges audit's generator): structural units, stretches, singles, crossings. */
export function genRawRanges(r: Rng, hizbRange: (n: number) => AyahRange, quarterRange: (n: number) => AyahRange): AyahRange[] {
  const k = int(r, 1, 6);
  const out: AyahRange[] = [];
  let anchor = int(r, 1, TOTAL_AYAHS);
  for (let i = 0; i < k; i++) {
    const kind = int(r, 0, 9);
    let x: AyahRange;
    if (kind === 0) x = surahRange(int(r, 1, 114));
    else if (kind === 1) x = juzRange(int(r, 1, 30));
    else if (kind === 2) x = hizbRange(int(r, 1, 60));
    else if (kind === 3) x = quarterRange(int(r, 1, 240));
    else if (kind === 4) x = passageRange(int(r, 1, TOTAL_PASSAGES));
    else if (kind === 5) x = partOf(r, surahRange(int(r, 1, 114)));
    else if (kind === 6) {
      const a = int(r, 1, TOTAL_AYAHS);
      x = { start: a, end: a };
    } else if (kind === 7) {
      const a = Math.min(TOTAL_AYAHS, Math.max(1, anchor + int(r, -3, 3)));
      x = { start: a, end: Math.min(TOTAL_AYAHS, a + int(r, 0, 20)) };
    } else if (kind === 8) {
      const s = int(r, 1, 113);
      x = { start: surahRange(s).end - int(r, 0, 4), end: surahRange(s + 1).start + int(r, 0, 4) };
    } else {
      const s = int(r, 78, 113);
      x = { start: surahRange(s).start, end: surahRange(Math.min(114, s + int(r, 0, 3))).end };
    }
    x = { start: Math.max(1, x.start), end: Math.min(TOTAL_AYAHS, x.end) };
    anchor = x.end + 1;
    out.push(x);
  }
  return out;
}
