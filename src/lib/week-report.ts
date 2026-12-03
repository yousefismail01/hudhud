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
import type { SurahDetail } from '@/lib/health';
import { periodOf, type Period } from '@/lib/history';
import { kindOfLog, type TaskKind } from '@/lib/plan';
import { ayahAfter, type Prior } from '@/lib/recitation';
import { priorsOf, readUndo, type Recited } from '@/lib/rewind';
import { AyahState, type Confidence, settleGapIn, shiftDay, weekdayOf } from '@/lib/strength';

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
  /** Of the planned days, those recited (a day recited that was not planned is in `recitedDays` only). */
  plannedRecited: number;
  /**
   * A perfect week by lib/game `hasPerfectWeek`'s rule, worked out on this week alone: the week has ended (today is
   * past its Sunday), every day not excused was recited (rest, lighter, frozen and travel-skipped days are excused;
   * a day whose set days are not known is read by `earliestDays`, as the store's daysAsSet does), and at least one
   * day not excused was recited. Days before the
   * reciter began are not excused, as there.
   */
  perfect: boolean;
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
  /**
   * The earliest set days known (lib/schedule: the history's first entry, else today's): the perfect week reads a day
   * whose own set days are not known by these, as lib/game hasPerfectWeek does through the store's `daysAsSet`.
   * Absent: such a day is not excused. Planned days never read it (an untracked day is never planned).
   */
  earliestDays?: readonly boolean[] | null;
  /** Whether each ayah is memorized now (for a surah finished this week). */
  memorizedNow: (id: number) => boolean;
};

export function weekReport(input: WeekInput): WeekReport {
  const period = periodOf('week', input.day);
  const rows = input.rows.filter((r) => r.day >= period.start && r.day <= period.end);
  const recited = new Set(rows.map((r) => r.day));
  const days: WeekReport['days'] = [];
  let planned = 0;
  let plannedRecited = 0;
  // lib/game hasPerfectWeek, on this week: only once it has ended.
  let perfectAny = false;
  let perfectAll = period.end < input.today;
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
    if (active && !excused && day <= input.today && !(day === input.today && !recited.has(day)) && (!before || recited.has(day))) {
      planned++;
      if (recited.has(day)) plannedRecited++;
    }
    // The perfect week's excuses, exactly as hasPerfectWeek's: rest (travel reads as rest there), lighter, frozen.
    const known = set ?? input.earliestDays ?? null;
    const rest = input.travelDays?.has(day) || (!!known && known[weekdayOf(day)] === false);
    if (!(rest || lighter || input.frozenDays.has(day))) {
      if (recited.has(day)) perfectAny = true;
      else perfectAll = false;
    }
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
        const after = ayahAfter(prior, true, ratingIn(p, id), row.at, settleGapIn(p.s, id));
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
    plannedRecited,
    perfect: perfectAll && perfectAny,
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
/** `pages`: reading in page equivalents (0 with no reading, null when a reading's volume is unknown). */
export type TrendWeek = { start: string; label: string; current: boolean; days: number; newAyahs: number | null; sections: number | null; pages: number | null };

export function weekTrend(input: Omit<WeekInput, 'day'> & { day: string; count: number }): TrendWeek[] {
  const out: TrendWeek[] = [];
  const last = periodOf('week', input.day).start;
  for (let i = input.count - 1; i >= 0; i--) {
    const r = weekReport({ ...input, day: shiftDay(last, -7 * i) });
    const read = r.activity.find((a) => a.kind === 'read');
    out.push({ start: r.period.start, label: r.period.label, current: r.current, days: r.recitedDays, newAyahs: r.newAyahs, sections: r.sections, pages: read ? read.pages : 0 });
  }
  return out;
}

const days = (n: number) => `${figure(n)} ${n === 1 ? 'day' : 'days'}`;

/**
 * The planned days in words, the figure under the consistency headline: "3 of 4 planned days recited", "All 5
 * planned days recited", "Recited on the planned day", "so far" in the week holding today; a day recited that was not
 * planned is added ("plus 1 more day"). Never "1 of 1", never a zero as the figure ("No recitation on …").
 */
function plannedLine(r: Pick<WeekReport, 'plannedDays' | 'plannedRecited' | 'recitedDays' | 'current'>): string {
  const tail = r.current ? ' so far' : '';
  const more = r.recitedDays - r.plannedRecited;
  const plus = more > 0 ? `, plus ${figure(more)} more ${more === 1 ? 'day' : 'days'}` : '';
  const n = r.plannedDays;
  if (!n) return r.recitedDays ? `Recited on ${days(r.recitedDays)}${tail}, none of them planned` : `No planned days${tail}`;
  if (r.plannedRecited >= n) return (n === 1 ? `Recited on the planned day${tail}` : `All ${figure(n)} planned days recited${tail}`) + plus;
  // A completed week's headline already says "No recitation this week": the line gives the planned days only.
  if (!r.plannedRecited) return (r.current ? `No recitation on ${n === 1 ? 'the planned day' : `the ${figure(n)} planned days`}${tail}` : `${figure(n)} planned ${n === 1 ? 'day' : 'days'} this week`) + plus;
  return `${figure(r.plannedRecited)} of ${figure(n)} planned days recited${tail}` + plus;
}

/** A completed week at or above this share of its planned days recited is "A strong week" (when not perfect). */
export const STRONG_WEEK = 0.8;

/**
 * The week's days in a few words, as Today's This week card and You's say them (Q-030: one meaning of "this week"):
 * planned days recited against the planned days while those say more than the days recited; once more days were
 * recited than planned (rest days, or days before the set days were tracked), the days recited alone: never "1 of 1"
 * beside three marks.
 */
export function weekDaysFigure(r: Pick<WeekReport, 'plannedDays' | 'plannedRecited' | 'recitedDays'>): { value: string; label: string; spoken: string } {
  const byPlan = r.plannedDays > 0 && r.recitedDays <= r.plannedDays;
  if (byPlan) {
    const label = r.plannedDays === 1 ? 'planned day' : 'planned days';
    return { value: `${r.plannedRecited} of ${r.plannedDays}`, label, spoken: `${r.plannedRecited} of ${r.plannedDays} ${label} recited so far` };
  }
  const label = r.recitedDays === 1 ? 'day recited' : 'days recited';
  return { value: `${r.recitedDays}`, label, spoken: `${r.recitedDays} ${label}` };
}

/**
 * Weekly consistency (owner's brief, 2026-12-02): a headline the days back up, the planned-days figure under it, and
 * both as VoiceOver says them. Never guilt: a week with nothing recited is said plainly, never "missed".
 * - "A perfect week": a completed week meeting the perfect-week rule (`report.perfect`, lib/game hasPerfectWeek's).
 * - The week holding today: "On track" with every planned day so far recited (at least one); "Building consistency"
 *   with some recited; "Your week is underway" with none due yet, only today open, or none recited so far. While
 *   today is planned and open the line adds that it counts once recited (today is never counted before).
 * - A completed week: "A strong week" at `STRONG_WEEK` of its planned days or more; "Building consistency" with some;
 *   "No recitation this week" with none. A week with no planned days that was recited anyway: "Recited on N days".
 */
export function consistencyHeadline(r: Pick<WeekReport, 'plannedDays' | 'plannedRecited' | 'recitedDays' | 'current' | 'perfect' | 'days'>, today: string): { headline: string; line: string; spoken: string } {
  const open = r.current && r.days.some((d) => d.day === today && d.state === 'today');
  let headline: string;
  if (r.perfect) headline = 'A perfect week';
  else if (r.current) headline = r.plannedDays && r.plannedRecited >= r.plannedDays ? 'On track' : r.plannedRecited > 0 ? 'Building consistency' : 'Your week is underway';
  else if (!r.plannedDays) headline = r.recitedDays ? `Recited on ${days(r.recitedDays)}` : 'No recitation this week';
  else if (r.plannedRecited / r.plannedDays >= STRONG_WEEK) headline = 'A strong week';
  else headline = r.plannedRecited > 0 ? 'Building consistency' : 'No recitation this week';
  // A perfect week whose set days were not yet kept (read by the earliest schedule, never planned): the days recited.
  const body = r.perfect && !r.plannedDays ? `Recited on ${days(r.recitedDays)}` : !r.current && !r.plannedDays ? (r.days.some((d) => d.state === 'unknown') ? 'Your set days were not tracked yet this week' : 'No planned days this week') : plannedLine(r);
  const line = `${body}.${open ? ' Today counts once you recite.' : ''}`;
  return { headline, line, spoken: `${headline}. ${line}` };
}

/** Rated sessions before a week's ratings are said as shares ("80% Solid") or compared with another week: fewer is too few for a percentage to mean anything. */
export const MIN_RATED_FOR_SHARE = 5;
/** Points of Solid share between two weeks (each with enough rated sessions) before the difference is said. */
export const QUALITY_CHANGE = 10;

export type Ratings = Record<Confidence, number>;
const RATING_SAID: Record<Confidence, string> = { solid: 'Solid', shaky: 'Shaky', weak: 'Forgot' };
const RATINGS: readonly Confidence[] = ['solid', 'shaky', 'weak'];

/** Whole percentages that add up to 100 (largest remainder), so a key never says 101%. */
export function wholeShares(counts: Ratings): Ratings {
  const total = counts.solid + counts.shaky + counts.weak;
  if (!total) return { solid: 0, shaky: 0, weak: 0 };
  const raw = RATINGS.map((k) => (counts[k] * 100) / total);
  const out = raw.map(Math.floor);
  let left = 100 - out.reduce((a, b) => a + b, 0);
  const order = raw.map((v, i) => [v - Math.floor(v), i] as const).sort((a, b) => b[0] - a[0] || a[1] - b[1]);
  for (const [, i] of order) {
    if (left <= 0) break;
    out[i]++;
    left--;
  }
  return { solid: out[0], shaky: out[1], weak: out[2] };
}

/**
 * Recitation quality in words (Weekly insights; Today's progress card may say the same): sessions rated Solid, Shaky
 * or Forgot (reading is never rated). Shares only from `MIN_RATED_FOR_SHARE` rated sessions (one session is "1
 * session rated, Solid", never "100%"); a comparison with `before` only when both weeks have that many and their
 * Solid shares differ by `QUALITY_CHANGE` points or more, said without guilt; otherwise none.
 */
export type QualitySummary = {
  rated: number;
  shares: Ratings | null;
  headline: string;
  spoken: string;
  comparison: string | null;
  /** The same as a figure and its word, for a row of figures (Today's This week): "80%" "Solid", "3 of 4" "rated Solid", "Solid" "1 session rated". */
  short: string;
  label: string;
};

export function qualitySummary(ratings: Ratings, before?: Ratings | null): QualitySummary {
  const rated = ratings.solid + ratings.shaky + ratings.weak;
  if (!rated) return { rated, shares: null, headline: 'No sessions rated', spoken: 'No sessions rated', comparison: null, short: '0', label: 'sessions rated' };
  const enough = rated >= MIN_RATED_FOR_SHARE;
  const shares = enough ? wholeShares(ratings) : null;
  const only = RATINGS.find((k) => ratings[k] === rated);
  let headline: string;
  if (rated === 1) headline = `1 session rated, ${RATING_SAID[only!]}`;
  else if (only) headline = `All ${figure(rated)} rated ${RATING_SAID[only]}`;
  else if (!ratings.solid) headline = `${figure(rated)} sessions rated`;
  else if (shares) headline = `${shares.solid}% Solid`;
  else headline = `${figure(ratings.solid)} of ${figure(rated)} rated Solid`;
  const breakdown = RATINGS.filter((k) => ratings[k]).map((k) => `${figure(ratings[k])} ${RATING_SAID[k]}`).join(', ');
  const spoken = rated === 1 ? headline : `${headline}. ${figure(rated)} sessions rated: ${breakdown}.`;
  let comparison: string | null = null;
  const was = before ? before.solid + before.shaky + before.weak : 0;
  if (before && enough && was >= MIN_RATED_FOR_SHARE) {
    const change = ((ratings.solid / rated) - (before.solid / was)) * 100;
    if (change >= QUALITY_CHANGE) comparison = 'More of your sessions were Solid than the week before.';
    else if (change <= -QUALITY_CHANGE) comparison = 'Fewer of your sessions were Solid than the week before.';
  }
  const [short, label] =
    rated === 1 ? [RATING_SAID[only!], '1 session rated'] : !ratings.solid ? [figure(rated), 'sessions rated'] : shares ? [`${shares.solid}%`, 'Solid'] : [`${figure(ratings.solid)} of ${figure(rated)}`, 'rated Solid'];
  return { rated, shares, headline, spoken, comparison, short, label };
}

/** A quantity said for people: whole above ten, a tenth below (page equivalents read, the one measure with fractions). */
export const quantity = (n: number): string => figure(n >= 10 ? Math.round(n) : Math.round(n * 10) / 10);

/** Progress over time: one week's value of a measure, and the average of the complete weeks before it. */
export type Measure = 'memorized' | 'reviewed' | 'read' | 'days';
export const valueOf = (w: TrendWeek, m: Measure): number | null => (m === 'memorized' ? w.newAyahs : m === 'reviewed' ? w.sections : m === 'read' ? w.pages : w.days);
/** The average over up to `count` complete weeks before `start` (null with fewer than two such weeks, or an unknown value among them). */
export function averageBefore(weeks: readonly TrendWeek[], start: string, m: Measure, count = 4): number | null {
  const before = weeks.filter((w) => w.start < start && !w.current).slice(-count);
  if (before.length < 2) return null;
  const values = before.map((w) => valueOf(w, m));
  if (values.some((v) => v === null)) return null;
  return (values as number[]).reduce((a, b) => a + b, 0) / before.length;
}

/** The day states the week strip draws, for its key: in the key's order, only those drawn. */
export function statesDrawn(r: Pick<WeekReport, 'days'>): DayState[] {
  const order: DayState[] = ['recited', 'freeze', 'missed', 'rest', 'lighter', 'travel', 'today', 'ahead', 'unknown'];
  return order.filter((s) => r.days.some((d) => d.state === s));
}

/**
 * Hudhud's one observation (deterministic, most useful first), something the figures on the screen do not already
 * say: a surah the week completed; then, beside the week holding today, its first surah needing attention, as the
 * next focus (owner's brief), only as the plan already schedules it; then the most sections reviewed in the weeks
 * shown (strictly, with earlier weeks behind it). Never a fall, never "missed". Ratings against the week before are
 * Recitation quality's (`qualitySummary`) and every planned day recited is the consistency headline's, so neither is
 * said again here. Null when none holds: no line is better than a filler one.
 */
/** `title`: a heading when the line asks something (Your next focus); `juz`: where to look at it. */
export type WeekInsight = { title?: string; text: string; mood: 'proud' | 'encourage'; surah?: number; juz?: number };

/** Earlier weeks with reviewing in them before "your most" means anything. */
const BEST_AFTER = 3;

export function weekInsight(r: WeekReport, trend: readonly TrendWeek[] = [], health: readonly SurahDetail[] = []): WeekInsight | null {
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
  return null;
}

/** "1,822": a figure in the phone's own grouping. */
export const figure = (n: number): string => new Intl.NumberFormat().format(n);

/**
 * Made-up weeks for the dev bench (`/review?preview=…`, never in a release: only __DEV__ reads it), each a state
 * the screen must draw: a mixed week, a week of review only, a reading-only one, and a past week with missed days.
 * The rows carry undo records shaped as a recitation's, so every figure is worked out as for real ones.
 */
export type WeekPreview = 'mixed' | 'review' | 'reading' | 'past' | 'perfect' | 'one';
export const WEEK_PREVIEWS: readonly WeekPreview[] = ['mixed', 'review', 'reading', 'past', 'perfect', 'one'];
/** Previews that open on the week before this one (a completed week). */
export const PAST_PREVIEWS: readonly WeekPreview[] = ['past', 'perfect'];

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
  // One rated session this week: "1 session rated, Solid", never a percentage.
  if (state === 'one') return { began: back(4), rows: [...earlier, learnt(day(0), mulk, mulk + 2)] };
  // A completed week recited every day (every day set): a perfect week.
  if (state === 'perfect') return { began: back(4), rows: [...earlier.filter((r) => r.day < back(1)), ...[0, 1, 2, 3, 4, 5, 6].map((i) => (i % 3 ? reviewed(shiftDay(back(1), i), 'old', [510 + i]) : learnt(shiftDay(back(1), i), mulk + i * 2, mulk + i * 2 + 1)))] };
  // A finished week with two planned days not recited.
  return { began: back(4), rows: [...earlier, reviewed(back(1), 'old', [510, 511]), learnt(shiftDay(back(1), 3), mulk, mulk + 2)] };
}
