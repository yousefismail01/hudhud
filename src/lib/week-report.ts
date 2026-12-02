/**
 * Weekly insights (app/review.tsx; owner's redesign brief, 2026-12-02): one week of the log made into figures
 * that say exactly what they count. Pure.
 *
 * WHAT EACH FIGURE COUNTS (the audit behind the redesign)
 * - A session is one `review_log` row (a recitation, a logged session, a reading). Nothing records how long a
 *   session took, so no time is ever shown.
 * - Ayahs memorized: ayahs a new-lines session turned from not memorized into memorized that week, each once,
 *   worked out from the row's own undo record with the one per-ayah rule (`ayahAfter`): exact for any past week,
 *   and never counting a "What you've memorized" edit (the old figure read the snapshot's `memorizedAt`, which an
 *   edit also sets, and a later relearning moves: so it disagreed with the sessions shown under it). Relearned
 *   ayahs (forgotten, then learned again) are counted apart.
 * - Sections reviewed: distinct sections (passages, lib/data `passageOfAyah`) a review session recited that week,
 *   each once however often it came round. Old, recent and rescue each count their own; the week's figure is the
 *   distinct sections across them. A row with no undo record (logged before undo was kept) makes the figure
 *   unknown (`null`), never a guess.
 * - Days recited: days with any session, reading included (the streak's rule). Planned days: the reciter's active
 *   weekdays in the week (Monday to Sunday, lib/calendar), up to today, less lighter days, frozen days (excused) and
 *   days before their first recitation; today counts only once something is recited, so an unfinished today never
 *   lowers the figure.
 * - Ratings: sessions rated Solid, Shaky or Forgot (reading is never rated), one per session, as the log keeps it.
 * - Noor: the rows' own Noor, each row once.
 *
 * Retention health and goals are the plan's view now (lib/health, planStatus): there are no snapshots of the past,
 * so the screen labels them as now and never as the week's.
 */
import { passageOfAyah, passageRange as passageRangeOf, surahOfAyah, surahRange, surahs, TOTAL_AYAHS } from '@/data/quran';
import type { LogRow } from '@/lib/db';
import { coverOf, linesIn, linesToPageEquivalents, tenth } from '@/lib/pages';
import type { Health, SurahDetail } from '@/lib/health';
import { periodOf, type Period } from '@/lib/history';
import { kindOfLog, type TaskKind } from '@/lib/plan';
import { ayahAfter, type Prior } from '@/lib/recitation';
import { priorsOf, readUndo, type Recited } from '@/lib/rewind';
import { AyahState, type Confidence, shiftDay, weekdayOf } from '@/lib/strength';

/** A log row with its undo record, as the store reads a week (`weekEntries`). */
export type DetailRow = Pick<LogRow, 'day' | 'kind' | 'rating' | 'noor' | 'at'> & { undo: string | null };

/** How a day of the week stands, each told apart on screen. */
/** `unknown`: a day before the schedule began being kept (lib/schedule): never planned, never missed. */
export type DayState = 'recited' | 'freeze' | 'missed' | 'rest' | 'lighter' | 'today' | 'ahead' | 'before' | 'unknown' | 'travel';

export type ActivityKind = TaskKind | 'relearn' | 'read';
export type Activity = {
  kind: ActivityKind;
  sessions: number;
  /** Review: distinct sections recited; null when a row has no undo record. */
  sections: number | null;
  /** New lines: ayahs memorized (relearn: ayahs learned again). */
  ayahs: number | null;
  /** Reading volume in page equivalents (lib/pages: lines / 15, a session's repeats once, sessions added), to a tenth. */
  pages: number | null;
};

export type WeekReport = {
  period: Period;
  /** The week holding today. */
  current: boolean;
  days: { day: string; state: DayState }[];
  recitedDays: number;
  /** Planned days so far (see the doc comment). */
  plannedDays: number;
  sessions: number;
  noor: number;
  /** Distinct ayahs memorized (null: a new-lines row had no undo record). */
  newAyahs: number | null;
  relearnedAyahs: number | null;
  /** Distinct sections recited in review (null: unknown). */
  sections: number | null;
  /** Each kind with a session, in the plan's order, reading last. */
  activity: Activity[];
  ratings: Record<Confidence, number>;
  /** Surahs whose last memorized ayah was memorized this week (all of the surah now memorized by the week's sessions). */
  finished: number[];
};

const KIND_ORDER: ActivityKind[] = ['old', 'recent', 'new', 'relearn', 'rescue', 'read'];

/** The kind of a row, relearning apart from new lines. */
function activityOf(kind: string): ActivityKind | null {
  if (kind === 'read') return 'read';
  if (kind === 'relearn') return 'relearn';
  return kindOfLog(kind);
}

const ratingIn = (p: Recited, id: number): Confidence => p.q?.find(([start, end]) => start <= id && id <= end)?.[2] ?? p.r;

/** The ayahs a recitation wrote (its undo's rows) and what each was before. */
function writtenOf(p: Recited): Map<number, Prior> {
  return priorsOf(p.b);
}

/** Every review row's ayahs: the task's ranges when kept, else the rows it wrote. */
function ayahsOf(p: Recited): number[] {
  if (p.g) {
    const out: number[] = [];
    for (const [start, end] of p.g) for (let id = start; id <= end; id++) out.push(id);
    return out;
  }
  return [...writtenOf(p).keys()];
}

/**
 * Lines a reading session read: its record's ranges (lib/rewind `ReadRecord`, every reading since 2026-12-02, in a
 * khatm or not; ranges merged, so one session never counts a line twice), else an older khatm reading's start and
 * where it left off. Null when neither is kept (an older reading outside a khatm): unknown, never zero.
 */
function linesRead(undo: ReturnType<typeof readUndo>): number | null {
  // lib/pages: a session's own ranges merged (`coverOf`), so it never counts a line twice; sessions add up.
  if (undo?.r) return linesIn(coverOf(undo.r.g.map(([start, end]) => ({ start, end }))));
  const k = undo?.k;
  if (!k) return null;
  return linesIn([{ start: k.f, end: (k.t ?? TOTAL_AYAHS + 1) - 1 }]);
}

export type WeekInput = {
  rows: readonly DetailRow[];
  /** The week to report: any day in it. */
  day: string;
  today: string;
  /** Active weekdays, Sunday first (`settings.days`), or the days set on each day as they were (lib/schedule `daysOn`; null: not known). */
  activeDays: readonly boolean[] | ((day: string) => readonly boolean[] | null);
  frozenDays: ReadonlySet<string>;
  pausedDays: ReadonlySet<string>;
  /** Dates skipped by travel (lib/travel): never planned; `activeDays` already sets them for nothing. */
  travelDays?: ReadonlySet<string>;
  /** The reciter's first recited day (lib/shown `beganOn`). */
  began: string | null;
  /** Whether each ayah is memorized now (for a surah finished this week). */
  memorizedNow: (id: number) => boolean;
};

export function weekReport(input: WeekInput): WeekReport {
  const period = periodOf('week', input.day);
  const rows = input.rows.filter((r) => r.day >= period.start && r.day <= period.end);
  const recited = new Set(rows.map((r) => r.day));
  const days: WeekReport['days'] = [];
  let planned = 0;
  for (let i = 0; i < 7; i++) {
    const day = shiftDay(period.start, i);
    const lighter = input.pausedDays.has(day);
    const before = input.began === null || day < input.began;
    const set = typeof input.activeDays === 'function' ? input.activeDays(day) : input.activeDays;
    const active = !!set && set[weekdayOf(day)] !== false && !lighter && !input.travelDays?.has(day);
    let state: DayState;
    if (recited.has(day)) state = 'recited';
    else if (day > input.today) state = 'ahead';
    else if (day === input.today && !lighter && set && set[weekdayOf(day)] !== false) state = 'today';
    else if (before) state = 'before';
    // A date skipped by travel (lib/travel): not missed, not recited, not an ordinary rest day.
    else if (input.travelDays?.has(day)) state = 'travel';
    else if (!set) state = 'unknown';
    else if (lighter) state = 'lighter';
    else if (!active) state = 'rest';
    else if (input.frozenDays.has(day)) state = 'freeze';
    else state = 'missed';
    days.push({ day, state });
    // Planned so far: an active day up to today, after the reciter began; today only once recited.
    // A frozen day is excused (owner, 2026-12-02): kept for the streak, never counted against the week, never as recited.
    const excused = input.frozenDays.has(day) && !recited.has(day);
    if (active && !excused && day <= input.today && !(day === input.today && !recited.has(day)) && (!before || recited.has(day))) planned++;
  }

  const byKind = new Map<ActivityKind, { sessions: number; sections: Set<number> | null; ayahs: Set<number> | null; lines: number | null }>();
  const reviewed: Set<number> | null = new Set();
  let reviewKnown = true;
  const learned = new Set<number>();
  const relearned = new Set<number>();
  let learnKnown = true;
  let relearnKnown = true;
  const ratings: Record<Confidence, number> = { solid: 0, shaky: 0, weak: 0 };
  let noor = 0;
  for (const row of rows) {
    noor += row.noor;
    const kind = activityOf(row.kind);
    if (!kind) continue;
    const entry = byKind.get(kind) ?? { sessions: 0, sections: kind === 'read' || kind === 'new' || kind === 'relearn' ? null : new Set<number>(), ayahs: kind === 'new' || kind === 'relearn' ? new Set<number>() : null, lines: kind === 'read' ? 0 : null };
    byKind.set(kind, entry);
    entry.sessions++;
    if (kind !== 'read' && (row.rating === 'solid' || row.rating === 'shaky' || row.rating === 'weak')) ratings[row.rating]++;
    const undo = readUndo(row.undo);
    if (kind === 'read') {
      const lines = linesRead(undo);
      entry.lines = entry.lines === null || lines === null ? null : entry.lines + lines;
      continue;
    }
    const p = undo?.p;
    if (kind === 'new' || kind === 'relearn') {
      if (!p) {
        // A row with no record: neither figure can be said (a logged stretch may hold both kinds of ayah).
        learnKnown = false;
        relearnKnown = false;
        continue;
      }
      for (const [id, prior] of writtenOf(p)) {
        if (prior.state === AyahState.Memorized) continue;
        const after = ayahAfter(prior, true, ratingIn(p, id), row.at);
        if (after?.state !== AyahState.Memorized) continue;
        // Forgotten and learned again (Memorizing before): relearned; never known: memorized for the first time.
        if (prior.state === AyahState.Memorizing) relearned.add(id);
        else learned.add(id);
      }
      continue;
    }
    if (!p) {
      entry.sections = null;
      reviewKnown = false;
      continue;
    }
    for (const id of ayahsOf(p)) {
      const passage = passageOfAyah(id);
      entry.sections?.add(passage);
      reviewed.add(passage);
    }
  }

  // New ayahs and Relearning say the week's ayahs of their own sort, whichever session learned them (a logged stretch
  // can hold both), so the rows and the overview's figure always agree.
  const activity: Activity[] = KIND_ORDER.filter((k) => byKind.has(k)).map((kind) => {
    const e = byKind.get(kind)!;
    return {
      kind,
      sessions: e.sessions,
      sections: e.sections ? e.sections.size : null,
      ayahs: kind === 'new' ? (learnKnown ? learned.size : null) : kind === 'relearn' ? (relearnKnown ? relearned.size : null) : null,
      pages: e.lines === null ? null : tenth(linesToPageEquivalents(e.lines)),
    };
  });

  // A surah the week finished: one of its ayahs memorized this week, and all of it memorized now.
  const finished = [...new Set([...learned, ...relearned].map((id) => surahOf(id)))].filter((n) => {
    const { start, end } = surahRange(n);
    for (let id = start; id <= end; id++) if (!input.memorizedNow(id)) return false;
    return true;
  });

  const hasNew = byKind.has('new');
  const hasRelearn = byKind.has('relearn');
  const hasReview = byKind.has('old') || byKind.has('recent') || byKind.has('rescue');
  return {
    period,
    current: input.today >= period.start && input.today <= period.end,
    days,
    recitedDays: recited.size,
    plannedDays: planned,
    sessions: rows.length,
    noor,
    newAyahs: !hasNew && !hasRelearn ? 0 : learnKnown ? learned.size : null,
    relearnedAyahs: !hasNew && !hasRelearn ? 0 : relearnKnown ? relearned.size : null,
    sections: !hasReview ? 0 : reviewKnown ? reviewed.size : null,
    activity,
    ratings,
    finished,
  };
}

const surahOf = (id: number): number => surahOfAyah(id).n;

/** The weeks of the trend: `count` weeks ending with the week holding `day`, oldest first. */
export type TrendWeek = { start: string; label: string; current: boolean; days: number; newAyahs: number | null; sections: number | null };

export function weekTrend(input: Omit<WeekInput, 'day'> & { day: string; count: number }): TrendWeek[] {
  const out: TrendWeek[] = [];
  const last = periodOf('week', input.day).start;
  for (let i = input.count - 1; i >= 0; i--) {
    const r = weekReport({ ...input, day: shiftDay(last, -7 * i) });
    out.push({ start: r.period.start, label: r.period.label, current: r.current, days: r.recitedDays, newAyahs: r.newAyahs, sections: r.sections });
  }
  return out;
}

/** Retention's sections in counts, attention first (the order the screen opens them in). Empty groups left out. */
export function retentionCounts(sections: Readonly<Record<Health, number>>): { health: Health; count: number }[] {
  return (['attention', 'developing', 'strong'] as const).map((h) => ({ health: h, count: sections[h] })).filter((x) => x.count > 0);
}

/** The week's consistency in words: "3 of 4 planned days", "so far" in the week holding today. Null with nothing planned or recited. */
export function consistencyLine(r: Pick<WeekReport, 'recitedDays' | 'plannedDays' | 'current'>): string | null {
  if (!r.plannedDays && !r.recitedDays) return null;
  const tail = r.current ? ' so far' : '';
  if (!r.plannedDays) return `No planned days${tail}`;
  if (r.recitedDays >= r.plannedDays) return r.plannedDays === 1 ? `The planned day${tail}` : `All ${r.plannedDays} planned days${tail}`;
  return `${r.recitedDays} of ${r.plannedDays} planned days${tail}`;
}

/**
 * The overview's headline: the days recited against the days planned so far, and one sentence on them. Today is
 * not counted until something is recited (so a Wednesday morning reads "2 of 2", not "2 of 3"), and the sentence
 * says so while today is still open, so the denominator is never a puzzle.
 */
export function consistencyWords(r: Pick<WeekReport, 'recitedDays' | 'plannedDays' | 'current' | 'days'>, today: string): { headline: string; line: string; share: number } {
  const open = r.current && r.days.some((d) => d.day === today && d.state === 'today');
  const tail = open ? ' Today counts once you recite.' : '';
  if (!r.plannedDays) {
    const headline = `${r.recitedDays} ${r.recitedDays === 1 ? 'day' : 'days'}`;
    return { headline, line: (r.recitedDays ? 'Recited, with no planned days so far.' : r.current ? 'No planned days so far.' : 'No planned days this week.') + tail, share: r.recitedDays ? 1 : 0 };
  }
  const headline = `${Math.min(r.recitedDays, r.plannedDays)} of ${r.plannedDays} ${r.plannedDays === 1 ? 'day' : 'days'}`;
  const extra = r.recitedDays > r.plannedDays ? ` You also recited on ${r.recitedDays - r.plannedDays} more.` : '';
  if (r.recitedDays >= r.plannedDays) return { headline, line: (r.current ? 'You’ve recited on every planned day so far.' : 'You recited on every planned day.') + extra + tail, share: 1 };
  return { headline, line: `Planned days recited${r.current ? ' so far' : ''}.${tail}`, share: r.recitedDays / r.plannedDays };
}

/** A quantity said for people: whole above ten, a tenth below (page equivalents read, the one measure with fractions). */
export const quantity = (n: number): string => figure(n >= 10 ? Math.round(n) : Math.round(n * 10) / 10);

/** Progress over time: one week's value of a measure, and the average of the complete weeks before it. */
export type Measure = 'memorized' | 'reviewed' | 'days';
export const valueOf = (w: TrendWeek, m: Measure): number | null => (m === 'memorized' ? w.newAyahs : m === 'reviewed' ? w.sections : w.days);
/** The average over up to `count` complete weeks before `start` (null with fewer than two such weeks, or an unknown value among them). */
export function averageBefore(weeks: readonly TrendWeek[], start: string, m: Measure, count = 4): number | null {
  const before = weeks.filter((w) => w.start < start && !w.current).slice(-count);
  if (before.length < 2) return null;
  const values = before.map((w) => valueOf(w, m));
  if (values.some((v) => v === null)) return null;
  return (values as number[]).reduce((a, b) => a + b, 0) / before.length;
}

/** The days figure's label under "3 days": what the days are counted against. */
export function daysLabel(r: Pick<WeekReport, 'recitedDays' | 'plannedDays' | 'current'>): string {
  const tail = r.current ? ' so far' : '';
  if (!r.plannedDays) return `recited${tail}`;
  if (r.recitedDays > r.plannedDays) return `${r.plannedDays} planned${tail}`;
  return `of ${r.plannedDays} planned${tail}`;
}

/** The day states the week strip draws, for its key: in the key's order, only those drawn. */
export function statesDrawn(r: Pick<WeekReport, 'days'>): DayState[] {
  const order: DayState[] = ['recited', 'freeze', 'missed', 'rest', 'lighter', 'travel', 'today', 'ahead', 'unknown'];
  return order.filter((s) => r.days.some((d) => d.state === s));
}

/**
 * Hudhud's one observation (deterministic, most useful first), something the figures above do not already say:
 * a surah the week completed; the most sections reviewed in the weeks shown (strictly, with earlier weeks behind
 * it); ratings better than the week before, when both weeks have enough rated sessions; or every planned day
 * recited in a finished week; and before all but a completed surah, the week holding today's first surah needing
 * attention, as the next focus (owner's brief), only as the plan already schedules it. Never a fall, never "missed".
 * Null when none holds: no line is better than a filler one.
 */
/** `title`: a heading when the line asks something (Your next focus); `juz`: where to look at it. */
export type WeekInsight = { title?: string; text: string; mood: 'proud' | 'encourage'; surah?: number; juz?: number };

const RATED_ENOUGH = 4;
const BETTER_BY = 0.2;
/** Earlier weeks with reviewing in them before "your most" means anything. */
const BEST_AFTER = 3;

export function weekInsight(r: WeekReport, before: WeekReport | null, trend: readonly TrendWeek[] = [], health: readonly SurahDetail[] = []): WeekInsight | null {
  // A completion only beside the week holding today: an earlier week that began a surah did not finish it if a later one did.
  if (r.current && r.finished.length === 1) return { text: `You completed ${surahs[r.finished[0] - 1].en} this week.`, mood: 'proud', surah: r.finished[0] };
  if (r.current && r.finished.length > 1) return { text: `You completed ${r.finished.length} surahs this week, ${surahs[r.finished[0] - 1].en} among them.`, mood: 'proud' };
  // Your next focus (owner, 2026-12-02): material the plan itself marks slipping or overdue, only beside the week holding today (retention is now).
  const focus = r.current ? health.find((h) => h.health === 'attention') : undefined;
  if (focus) {
    const n = focus.slipping + focus.late;
    const said = focus.slipping && focus.late ? `${n} of its sections need review` : focus.slipping ? `${focus.slipping} ${focus.slipping === 1 ? 'section is' : 'sections are'} slipping` : `${focus.late} ${focus.late === 1 ? 'section is' : 'sections are'} overdue for review`;
    return { title: `Strengthen ${focus.name}`, text: `${said.charAt(0).toUpperCase()}${said.slice(1)}. Your plan brings ${n === 1 ? 'it' : 'them'} back in review.`, mood: 'encourage', surah: focus.surah, juz: focus.juz };
  }
  const earlier = trend.filter((w) => w.start < r.period.start && (w.sections ?? 0) > 0);
  if (r.sections && earlier.length >= BEST_AFTER && trend.every((w) => w.sections !== null) && earlier.every((w) => w.sections! < r.sections!)) {
    return { text: `Your most sections reviewed in ${trend.length} weeks.`, mood: 'proud' };
  }
  const share = (x: WeekReport) => {
    const n = x.ratings.solid + x.ratings.shaky + x.ratings.weak;
    return n >= RATED_ENOUGH ? x.ratings.solid / n : null;
  };
  const now = share(r);
  const was = before ? share(before) : null;
  if (now !== null && was !== null && now - was >= BETTER_BY) return { text: 'More of your recitations were Solid than the week before.', mood: 'proud' };
  if (!r.current && r.plannedDays >= 3 && r.recitedDays >= r.plannedDays) return { text: 'You recited on every planned day of this week.', mood: 'proud' };
  return null;
}

/** "1,822": a figure in the phone's own grouping. */
export const figure = (n: number): string => new Intl.NumberFormat().format(n);

/**
 * Made-up weeks for the dev bench (`/review?preview=…`, never in a release: only __DEV__ reads it), each a state
 * the screen must draw: a mixed week, a week of review only, a reading-only one, and a past week with missed days.
 * The rows carry undo records shaped as a recitation's, so every figure is worked out as for real ones.
 */
export type WeekPreview = 'mixed' | 'review' | 'reading' | 'past';
export const WEEK_PREVIEWS: readonly WeekPreview[] = ['mixed', 'review', 'reading', 'past'];

export function previewRows(state: WeekPreview, today: string): { rows: DetailRow[]; began: string } {
  const start = periodOf('week', today).start;
  const day = (i: number) => shiftDay(start, i);
  const noon = (d: string) => new Date(`${d}T12:00:00`).getTime();
  const learnt = (d: string, from: number, to: number): DetailRow => ({ day: d, kind: 'new', rating: 'solid', noor: 60, at: noon(d), undo: JSON.stringify({ p: { n: 1, r: 'solid', b: [[from, to]] } }) });
  const reviewed = (d: string, kind: string, passages: number[], rating = 'solid'): DetailRow => ({
    day: d,
    kind,
    rating,
    noor: 30,
    at: noon(d) + passages[0],
    undo: JSON.stringify({ p: { n: 0, r: rating, b: passages.map((n) => [passageRangeOf(n).start, passageRangeOf(n).end, AyahState.Memorized, 0.9, noon(d) - 86400000 * 9, noon(d) - 86400000 * 60]) } }),
  });
  const reading = (d: string, from: number, to: number): DetailRow => ({ day: d, kind: 'read', rating: 'read', noor: 15, at: noon(d) + 1, undo: JSON.stringify({ k: { s: start, f: from, t: to, c: 0 } }) });
  const mulk = surahRange(67).start;
  const back = (n: number) => shiftDay(start, -7 * n);
  // Earlier weeks, so comparisons have something behind them.
  const earlier = [1, 2, 3].flatMap((n) => [reviewed(back(n), 'old', [520 + n, 521 + n]), reviewed(shiftDay(back(n), 2), 'recent', [530])]);
  if (state === 'mixed')
    return {
      began: back(4),
      rows: [...earlier, learnt(day(0), mulk, mulk + 4), reviewed(day(0), 'old', [500, 501, 502]), reviewed(day(1), 'recent', [530]), reviewed(day(1), 'rescue', [505], 'shaky'), learnt(day(2), mulk + 5, mulk + 9), reviewed(day(2), 'old', [503, 504], 'weak'), reading(day(2), 1, 40)].filter((r) => r.day <= today),
    };
  if (state === 'review') return { began: back(4), rows: [...earlier, reviewed(day(0), 'old', [500, 501, 502, 503, 504, 505]), reviewed(day(1), 'old', [506, 507]), reviewed(day(2), 'recent', [530])].filter((r) => r.day <= today) };
  if (state === 'reading') return { began: back(2), rows: [reading(day(0), 1, 120), reading(day(1), 120, 260), reading(day(2), 260, 300)].filter((r) => r.day <= today) };
  // A finished week with two planned days not recited.
  return { began: back(4), rows: [...earlier, reviewed(back(1), 'old', [510, 511]), learnt(shiftDay(back(1), 3), mulk, mulk + 2)] };
}
