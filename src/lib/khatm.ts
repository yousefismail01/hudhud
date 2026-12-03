/**
 * Reading the Quran cover to cover: a khatm. Pure; the store saves it.
 *
 * Reading sits beside hifz and never inside it. It is not rated, it never
 * changes memorization progress, strength, the review walk or the hifz budget
 * (someone reading Al-Baqarah has not memorized it), and it is not a `Task`:
 * the plan engine never sees it. It shares only the log (`review_log` rows of
 * kind 'read'), so a day with reading done is a recited day for the streak and
 * freezes by the one rule those already use (a day with a log row).
 *
 * A khatm is what has been read of it (`read`: ayah ranges, in any order: owner,
 * 2026-12-02, "if I read a random juz or surah I should be able to log that into
 * the khatm") and a pace. Its `position` is the first ayah not yet read, where
 * the day's portion starts; the portion runs over unread ayahs only and stops at
 * the next stretch already read. It is complete when every ayah is read. A khatm
 * saved before `read` existed read in order: absent, `read` is everything before
 * `position` (`readOf`), so older khatms, backups and apps read it the same way.
 * Its pace: finish by a day, or a fixed amount each reading day (quarters, hizb,
 * juz, or minutes at the reader's own reading speed). Reading days are the
 * reciter's active days (`settings.days`): one schedule for everything, so a
 * rest day is a rest day for reading too, and the streak's rest days are the
 * same days. Reading on a rest day is still logged and counted.
 *
 * Each day's portion is fixed when the day begins (`settleKhatm`), from where
 * the reader stands then, and ends at a natural stop: the end of a quarter or
 * of a passage (ruku'), nearest the day's amount. Missed days never pile up:
 * with a finish day the rest is spread over the reading days left, and when
 * that is more than MAX_DAY_JUZ a day the date is called late and a new one is
 * suggested; with a fixed amount the finish day simply moves. Reading ahead
 * shortens what is left.
 *
 * Length is measured in lines of the Madinah print (`AYAH_LINES`), the hidden
 * measure the plan engine uses too; it is never shown.
 */
import { AYAH_LINES, type AyahRange, juzOfAyah, juzRange, passageRange, quarterOfAyah, quarterRange, TOTAL_AYAHS, TOTAL_PASSAGES, TOTAL_QUARTERS } from '@/data/quran';
import { describeRange, mergeRanges, titleOf } from '@/lib/labels';
import { khatmPagesRead, PRINT_PAGES } from '@/lib/pages';
import { dayKey, shiftDay, weekdayOf } from '@/lib/strength';

export const KHATM_KEY = 'khatm';
/** The `review_log` kind of a reading session (the column is free text). */
export const READ_LOG = 'read';
/** The `review_log` rating of a reading session: reading is never rated. */
export const READ_RATING = 'read';

/**
 * Assumed seconds to read one line of the Madinah print aloud with the mushaf
 * open, before the reader has timed anything: 5 s a line is 75 s a page and
 * about 25 minutes a juz, the pace of a fluent, unhurried reader (a juz in
 * 20–30 minutes is the usual Ramadan figure). It is faster than review is
 * costed (6–12 s a line, plan.ts), because nothing has to be recalled. The
 * reader's own timed sessions replace it (lib/pace, kind 'read').
 */
export const READ_SECONDS_PER_LINE = 5;

/**
 * More than this many juz a day is not a sane daily amount for most readers
 * (three juz is a ten-day khatm, already a Ramadan effort): a finish day that
 * needs more is late, and the portion is held at this amount.
 */
export const MAX_DAY_JUZ = 3;

/** Noor for a reading session: modest, by length (a juz is about 60, an old review 80). */
const NOOR_PER_PAGE = 3;

/** A stop counts as near the day's amount within this share of it either way; quarter ends are preferred inside it. */
const STOP_BAND = 0.25;
/** In a fixed amount, a tail shorter than this share of the day's amount is read with the day rather than left alone. */
const TAIL_SHARE = 0.3;
/** A day that begins this far or more into a quarter does not count the rest of it as one of the day's quarters. */
const HALF = 0.5;

/** Projections stop after this many days (a fixed amount of a quarter a day finishes in 240 reading days). */
const MAX_PROJECT_DAYS = 3 * 366;

export type ReadUnit = 'quarter' | 'hizb' | 'juz' | 'minutes';

export type KhatmPace =
  /** Finish by `finish` (YYYY-MM-DD, the last reading day). */
  | { by: 'date'; finish: string }
  /** `count` quarters, hizb, juz or minutes each reading day. */
  | { by: 'amount'; unit: ReadUnit; count: number };

export type Khatm = {
  /** The day it began (YYYY-MM-DD). */
  started: string;
  /** The first ayah not yet read, 1 to TOTAL_AYAHS: where the day's portion starts. */
  position: number;
  /**
   * Everything read in this khatm, in any order: merged, ascending, disjoint, always including every ayah before
   * `position`. Absent (a khatm saved before 2026-12-02, read in order): everything before `position` (`readOf`).
   */
  read?: AyahRange[];
  pace: KhatmPace;
  /**
   * The day's portion as fixed when the day began: `from` is where the reader
   * stood then, `to` the stop they read to. `to < from` on a rest day.
   */
  today: { day: string; from: number; to: number } | null;
};

export type KhatmState = {
  current: Khatm | null;
  /** Khatms finished, kept for good. */
  completed: number;
  /** The day the last one was finished, or null. */
  lastFinished: string | null;
};

export const NO_KHATM: KhatmState = { current: null, completed: 0, lastFinished: null };

// ---------------------------------------------------------------- measures

/** LINES_BEFORE[i]: lines of ayahs 1..i (index 0 is 0). */
const LINES_BEFORE: Float64Array = (() => {
  const out = new Float64Array(TOTAL_AYAHS + 1);
  for (let id = 1; id <= TOTAL_AYAHS; id++) out[id] = out[id - 1] + AYAH_LINES[id];
  return out;
})();

/** Lines in the whole Quran (604 pages of 15). */
export const TOTAL_LINES = LINES_BEFORE[TOTAL_AYAHS];
const JUZ_LINES = TOTAL_LINES / 30;
const QUARTER_LINES = TOTAL_LINES / TOTAL_QUARTERS;
const MAX_DAY_LINES = MAX_DAY_JUZ * JUZ_LINES;

/** Lines from ayah `start` to ayah `end`, inclusive (0 when end < start). */
export function linesOf(start: number, end: number): number {
  if (end < start) return 0;
  return LINES_BEFORE[Math.min(end, TOTAL_AYAHS)] - LINES_BEFORE[Math.max(1, start) - 1];
}

// ---------------------------------------------------------------- what is read

/** The khatm's read ranges: `read`, or everything before `position` for a khatm saved before it. */
export function readOf(k: Pick<Khatm, 'position' | 'read'>): AyahRange[] {
  return k.read ?? (k.position > 1 ? [{ start: 1, end: Math.min(TOTAL_AYAHS, k.position - 1) }] : []);
}

/** `ranges` without the ayahs of `cut` (both merged). */
export function rangesWithout(ranges: readonly AyahRange[], cut: readonly AyahRange[]): AyahRange[] {
  let out = mergeRanges([...ranges]);
  for (const c of mergeRanges([...cut])) {
    const next: AyahRange[] = [];
    for (const r of out) {
      if (c.end < r.start || c.start > r.end) {
        next.push(r);
        continue;
      }
      if (r.start < c.start) next.push({ start: r.start, end: c.start - 1 });
      if (r.end > c.end) next.push({ start: c.end + 1, end: r.end });
    }
    out = next;
  }
  return out;
}

/** The first ayah at or after `from` not in `read` (merged); TOTAL_AYAHS + 1 when there is none. */
export function firstUnreadFrom(read: readonly AyahRange[], from = 1): number {
  let at = Math.max(1, from);
  for (const r of read) {
    if (r.end < at) continue;
    if (r.start > at) break;
    at = r.end + 1;
  }
  return at;
}

/** The last ayah of the unread stretch beginning at `from`: just before the next read range, or An-Nas 6. */
export function unreadEnd(read: readonly AyahRange[], from: number): number {
  for (const r of read) if (r.start > from) return r.start - 1;
  return TOTAL_AYAHS;
}

/** Lines of ayahs `start` to `end` not in `read` (merged). */
export function unreadLines(read: readonly AyahRange[] | undefined, start: number, end: number): number {
  let lines = linesOf(start, end);
  if (!read) return lines;
  for (const r of read) {
    if (r.end < start) continue;
    if (r.start > end) break;
    lines -= linesOf(Math.max(start, r.start), Math.min(end, r.end));
  }
  return lines;
}

/** True when every ayah is read. */
const allRead = (read: readonly AyahRange[]) => read.length === 1 && read[0].start === 1 && read[0].end === TOTAL_AYAHS;

const QUARTER_ENDS = new Set(Array.from({ length: TOTAL_QUARTERS }, (_, i) => quarterRange(i + 1).end));

/** Every natural stop, ascending: the last ayah of each quarter and of each passage (An-Nas 6 among them). */
const STOPS: Int32Array = (() => {
  const set = new Set<number>(QUARTER_ENDS);
  for (let p = 1; p <= TOTAL_PASSAGES; p++) set.add(passageRange(p).end);
  set.add(TOTAL_AYAHS);
  return Int32Array.from([...set].sort((a, b) => a - b));
})();

/** Index of the first stop at or after `id`. */
function firstStopFrom(id: number): number {
  let lo = 0;
  let hi = STOPS.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (STOPS[mid] < id) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/** True when ayah `id` ends a quarter or a passage. */
export function isStop(id: number): boolean {
  return id >= 1 && id <= TOTAL_AYAHS && STOPS[firstStopFrom(id)] === id;
}

/** The natural stops from `from` to `to` inclusive, each with what ends there. For choosing where one stopped. */
export function stopsBetween(from: number, to: number): { ayah: number; quarter: boolean }[] {
  const out: { ayah: number; quarter: boolean }[] = [];
  for (let i = firstStopFrom(Math.max(1, from)); i < STOPS.length && STOPS[i] <= to; i++) out.push({ ayah: STOPS[i], quarter: QUARTER_ENDS.has(STOPS[i]) });
  return out;
}

/**
 * The natural stop nearest `lines` from `from`: a quarter end when one lies
 * within STOP_BAND of it, else the nearest quarter or passage end. Always at
 * least one ayah; never past An-Nas 6.
 */
export function stopNear(from: number, lines: number): number {
  if (from > TOTAL_AYAHS) return TOTAL_AYAHS;
  const goal = LINES_BEFORE[from - 1] + Math.max(0, lines);
  if (goal >= TOTAL_LINES - 1e-9) return TOTAL_AYAHS;
  let best = -1;
  let bestGap = Infinity;
  let quarter = -1;
  let quarterGap = Infinity;
  const band = Math.max(lines, 0) * STOP_BAND;
  for (let i = firstStopFrom(from); i < STOPS.length; i++) {
    const at = LINES_BEFORE[STOPS[i]];
    const gap = Math.abs(at - goal);
    if (gap < bestGap) {
      bestGap = gap;
      best = STOPS[i];
    }
    if (QUARTER_ENDS.has(STOPS[i]) && gap <= band && gap < quarterGap) {
      quarterGap = gap;
      quarter = STOPS[i];
    }
    if (at > goal + band && at - goal > bestGap) break;
  }
  return quarter > 0 ? quarter : best;
}

/** A day of `count` quarters from `from`, ending on a quarter end. A quarter begun past its middle does not count as one. */
function quartersFrom(from: number, count: number): number {
  const q = quarterOfAyah(from);
  const range = quarterRange(q);
  const leftShare = linesOf(from, range.end) / linesOf(range.start, range.end);
  const last = Math.min(TOTAL_QUARTERS, q + Math.max(1, count) - 1 + (leftShare < HALF ? 1 : 0));
  return quarterRange(last).end;
}

const QUARTERS_IN: Record<Exclude<ReadUnit, 'minutes'>, number> = { quarter: 1, hizb: 4, juz: 8 };

// ---------------------------------------------------------------- days

/** True when the reader reads on `day` (their active days, Sunday first). */
export function isReadingDay(days: boolean[], day: string): boolean {
  return days[weekdayOf(day)] !== false;
}

/** Reading days from `from` to `to`, both included (0 when to < from). */
export function readingDaysBetween(days: boolean[], from: string, to: string): number {
  let n = 0;
  for (let key = from, step = 0; key <= to && step < 4000; key = shiftDay(key, 1), step++) if (isReadingDay(days, key)) n++;
  return n;
}

/** The `n`th reading day from `from` (n = 1 is `from` itself when it is one). */
export function nthReadingDay(days: boolean[], from: string, n: number): string {
  let key = from;
  let seen = 0;
  for (let step = 0; step < 4000; step++) {
    if (isReadingDay(days, key) && ++seen >= Math.max(1, n)) return key;
    key = shiftDay(key, 1);
  }
  return key;
}

// ---------------------------------------------------------------- the day's portion

/**
 * Where a day's reading ends when it begins at `from` on `day`: the portion's
 * last ayah. With a finish day, what is left is shared over the reading days
 * left (this one included); past the finish day, or when that is more than
 * MAX_DAY_JUZ, the day is held at MAX_DAY_JUZ. `speed` scales minutes (1 as
 * assumed, 2 twice as long). `read` (the khatm's read ranges, `from` unread):
 * what is left counts unread ayahs only, and the portion never runs into a
 * stretch already read (it ends where that begins). Without it, the plain
 * in-order khatm.
 */
export function portionEnd(pace: KhatmPace, from: number, day: string, days: boolean[], speed = 1, read?: readonly AyahRange[]): number {
  if (from > TOTAL_AYAHS) return TOTAL_AYAHS;
  const left = unreadLines(read, from, TOTAL_AYAHS);
  const stretch = read ? unreadEnd(read, from) : TOTAL_AYAHS;
  if (pace.by === 'date') {
    const daysLeft = readingDaysBetween(days, day, pace.finish);
    const share = daysLeft <= 0 ? Infinity : left / daysLeft;
    if (share > MAX_DAY_LINES) return Math.min(stretch, stopNear(from, MAX_DAY_LINES));
    // The last reading day takes all that is left, whatever its length.
    return daysLeft <= 1 ? stretch : Math.min(stretch, stopNear(from, share));
  }
  const target = pace.unit === 'minutes' ? amountLines(pace, speed) : 0;
  const end = Math.min(stretch, pace.unit === 'minutes' ? stopNear(from, target) : quartersFrom(from, pace.count * QUARTERS_IN[pace.unit]));
  // A short tail is read with the day rather than on a day of its own.
  const day1 = linesOf(from, end);
  return linesOf(end + 1, stretch) < TAIL_SHARE * Math.max(day1, 1) ? stretch : end;
}

/** Lines a fixed amount is, at `speed` for minutes. */
export function amountLines(pace: Extract<KhatmPace, { by: 'amount' }>, speed = 1): number {
  if (pace.unit === 'minutes') return (Math.max(1, pace.count) * 60) / (READ_SECONDS_PER_LINE * Math.max(0.1, speed));
  return pace.count * QUARTERS_IN[pace.unit] * QUARTER_LINES;
}

/**
 * The khatm as it stands at the start of `day`: today's portion fixed from
 * where the reader stands (none on a rest day). Unchanged, and `changed`
 * false, when it is already settled for the day.
 */
export function settleKhatm(state: KhatmState, day: string, days: boolean[], speed = 1): { state: KhatmState; changed: boolean } {
  const k = state.current;
  if (!k || k.today?.day === day) return { state, changed: false };
  const to = isReadingDay(days, day) ? portionEnd(k.pace, k.position, day, days, speed, k.read) : k.position - 1;
  return { state: { ...state, current: { ...k, today: { day, from: k.position, to } } }, changed: true };
}

/** The khatm with a new pace; today's portion is worked out again from where the day began. */
export function withPace(state: KhatmState, pace: KhatmPace, day: string, days: boolean[], speed = 1): KhatmState {
  const k = state.current;
  if (!k) return state;
  const from = k.today?.day === day ? k.today.from : k.position;
  const to = isReadingDay(days, day) ? portionEnd(pace, from, day, days, speed, k.read) : from - 1;
  return { ...state, current: { ...k, pace, today: { day, from, to } } };
}

/** A new khatm from Al-Fatihah 1, today's portion fixed. */
export function startKhatm(state: KhatmState, pace: KhatmPace, day: string, days: boolean[], speed = 1): KhatmState {
  const fresh: KhatmState = { ...state, current: { started: day, position: 1, read: [], pace, today: null } };
  return settleKhatm(fresh, day, days, speed).state;
}

/** The khatm stopped, its count kept. */
export function stopKhatm(state: KhatmState): KhatmState {
  return { ...state, current: null };
}

export type Reading = {
  /** What was read. */
  range: AyahRange;
  /** The ayahs of it not read before in this khatm (none when it was all read already). */
  added: AyahRange[];
  state: KhatmState;
  /** This reading read the last ayahs not yet read: the khatm is complete. */
  finished: boolean;
};

/**
 * Reading `range` (anywhere, in any order) into the khatm on `day`: its ayahs are read, and `position` moves to the
 * first ayah still unread. Null when no khatm is going or the range is not one. Reading the last unread ayahs
 * completes the khatm: the count goes up and there is no current khatm until the next is started.
 */
export function readIntoKhatm(state: KhatmState, range: AyahRange, day: string): Reading | null {
  const k = state.current;
  if (!k || !Number.isInteger(range.start) || !Number.isInteger(range.end) || range.start < 1 || range.end < range.start || range.end > TOTAL_AYAHS) return null;
  const before = readOf(k);
  const added = rangesWithout([range], before);
  const read = mergeRanges([...before, range]);
  if (allRead(read)) return { range, added, finished: true, state: { current: null, completed: state.completed + 1, lastFinished: day } };
  return { range, added, finished: false, state: { ...state, current: { ...k, read, position: firstUnreadFrom(read) } } };
}

/**
 * Reading from where the reader stands to ayah `to` (inclusive), on `day`: `readIntoKhatm` from the position. Null
 * when `to` is before the position or no khatm is going.
 */
export function recordReading(state: KhatmState, to: number, day: string): Reading | null {
  const k = state.current;
  if (!k || !Number.isInteger(to) || to < k.position || to > TOTAL_AYAHS) return null;
  return readIntoKhatm(state, { start: k.position, end: to }, day);
}

/** Noor for reading the range: modest, by length, at least 1. */
export function readNoor(range: AyahRange): number {
  return Math.max(1, Math.round((linesOf(range.start, range.end) / 15) * NOOR_PER_PAGE));
}

/** Minutes reading the range takes at `speed`. */
export function readMinutes(range: AyahRange | null, speed = 1): number {
  if (!range) return 0;
  return (linesOf(range.start, range.end) * READ_SECONDS_PER_LINE * speed) / 60;
}

/** The log title of a reading: "Al-Baqarah 142–202", "Juz 2". */
export function readTitle(range: AyahRange): string {
  return titleOf(range);
}

// ---------------------------------------------------------------- today and ahead

export type ReadingToday = {
  day: string;
  /** Not a reading day: no portion, though reading is still welcome. */
  rest: boolean;
  /** The day's portion as fixed when it began; null on a rest day. */
  portion: AyahRange | null;
  /** What is still to read of it; null once read (or on a rest day). */
  left: AyahRange | null;
  /** The portion is read. */
  done: boolean;
  /** Minutes for what is left, or for the whole portion once done. */
  minutes: number;
  /** Where the next reading starts. */
  next: number;
};

/** Today's reading for a khatm settled for `day` (settled here if it is not). */
export function readingToday(state: KhatmState, day: string, days: boolean[], speed = 1): ReadingToday | null {
  const settled = settleKhatm(state, day, days, speed).state.current;
  if (!settled?.today) return null;
  const { from, to } = settled.today;
  const rest = to < from;
  const portion = rest ? null : { start: from, end: to };
  const left = !rest && settled.position <= to ? { start: settled.position, end: to } : null;
  const shown = left ?? portion;
  const minutes = shown ? (unreadLines(left ? settled.read : undefined, shown.start, shown.end) * READ_SECONDS_PER_LINE * speed) / 60 : 0;
  return { day, rest, portion, left, done: !rest && !left, minutes, next: settled.position };
}

export type ReadingDay = {
  day: string;
  rest: boolean;
  /** What that day's reading is (today: what is left of it); null on a rest day or after the khatm is done. */
  range: AyahRange | null;
  minutes: number;
};

/**
 * Today and the reading days after it, assuming each day's portion is read in
 * full: for the week ahead and the finish day. Today shows what is left of it.
 */
export function readingAhead(state: KhatmState, day: string, days: boolean[], speed: number, count: number, untilDone = false): ReadingDay[] {
  return projectReading(state, day, days, speed, count, untilDone).days;
}

/** `readingAhead`, and whether the projection reached the end of the khatm (nothing left unread). */
function projectReading(state: KhatmState, day: string, days: boolean[], speed: number, count: number, untilDone: boolean): { days: ReadingDay[]; done: boolean } {
  const k = settleKhatm(state, day, days, speed).state.current;
  const out: ReadingDay[] = [];
  if (!k?.today) return { days: out, done: false };
  const today = readingToday({ ...state, current: k }, day, days, speed)!;
  out.push({ day, rest: today.rest, range: today.left, minutes: today.left ? today.minutes : 0 });
  // Read so far, and each day's portion as if read: the next day starts at the first ayah still unread.
  let read = k.read ? mergeRanges(today.left ? [...k.read, today.left] : k.read) : undefined;
  let position = read ? firstUnreadFrom(read) : Math.max(k.position, k.today.to + 1);
  let key = day;
  for (let i = 1; i < count; i++) {
    if (untilDone && position > TOTAL_AYAHS) break;
    key = shiftDay(key, 1);
    if (!isReadingDay(days, key) || position > TOTAL_AYAHS) {
      out.push({ day: key, rest: !isReadingDay(days, key), range: null, minutes: 0 });
      continue;
    }
    const end = portionEnd(k.pace, position, key, days, speed, read);
    const range = { start: position, end };
    out.push({ day: key, rest: false, range, minutes: readMinutes(range, speed) });
    if (read) {
      read = mergeRanges([...read, range]);
      position = firstUnreadFrom(read);
    } else position = end + 1;
  }
  return { days: out, done: position > TOTAL_AYAHS };
}

export type KhatmOutlook = {
  /** Share of the Quran read, 0 to 1, by length. */
  share: number;
  /** The juz the reader is in. */
  juz: number;
  /** The day it would be finished reading each day's portion; null when not within three years. */
  finish: string | null;
  /** Lines a reading day from here: the finish day's share, or the fixed amount. */
  perDay: number;
  /** A finish day that can no longer be met at MAX_DAY_JUZ a day (or is past). */
  late: boolean;
  /** When late: a finish day at the daily amount first planned. */
  suggest: string | null;
  /** With a finish day: lines a day as first planned (from the start to the finish). */
  planned: number | null;
};

/** Where the khatm stands and where it is going. */
export function khatmOutlook(state: KhatmState, day: string, days: boolean[], speed = 1): KhatmOutlook | null {
  const k = settleKhatm(state, day, days, speed).state.current;
  if (!k) return null;
  const share = khatmShareOf(k);
  // Today counts as a day left only while its portion is still to read.
  const todayLeft = !!k.today && k.today.day === day && k.today.to >= k.today.from && k.position <= k.today.to;
  const firstDay = todayLeft ? day : shiftDay(day, 1);
  const left = unreadLines(k.read, k.position, TOTAL_AYAHS);
  let perDay: number;
  let late = false;
  let suggest: string | null = null;
  let planned: number | null = null;
  if (k.pace.by === 'date') {
    const daysLeft = readingDaysBetween(days, firstDay, k.pace.finish);
    perDay = daysLeft > 0 ? left / daysLeft : left;
    planned = TOTAL_LINES / Math.max(1, readingDaysBetween(days, k.started, k.pace.finish));
    late = daysLeft <= 0 ? left > 0 : perDay > MAX_DAY_LINES;
    if (late) suggest = nthReadingDay(days, firstDay, Math.ceil(left / Math.min(planned, MAX_DAY_LINES)));
  } else {
    perDay = amountLines(k.pace, speed);
  }
  const ahead = projectReading(state, day, days, speed, MAX_PROJECT_DAYS, true);
  let last = -1;
  if (ahead.done) for (let i = ahead.days.length - 1; i >= 0 && last < 0; i--) if (ahead.days[i].range) last = i;
  const finish = left <= 0 ? day : last >= 0 ? ahead.days[last].day : null;
  return { share, juz: juzOfAyah(Math.min(k.position, TOTAL_AYAHS)), finish, perDay, late, suggest, planned };
}

/**
 * Share of the Quran a khatm has read, 0 to 1, by length (lines of what is read, in any order, over all lines), at
 * full precision. The one khatm share: every ring, bar and percentage reads it (docs/METRICS.md).
 */
export function khatmShareOf(k: Pick<Khatm, 'position' | 'read'>): number {
  const lines = readOf(k).reduce((sum, r) => sum + linesOf(r.start, r.end), 0);
  return Math.min(1, Math.max(0, lines / TOTAL_LINES));
}

/**
 * A share as a whole percentage for display: rounded down (never more than was read), and never 100 unless
 * `complete` (owner, 2026-12-02: 99.6% reads 99%).
 */
export function sharePercent(share: number, complete = false): number {
  if (complete) return 100;
  if (!Number.isFinite(share) || share <= 0) return 0;
  return Math.min(99, Math.floor(share * 100));
}

/**
 * The khatm's percentage on every screen (Today, You, Khatm, the Quran tab): `sharePercent` of `khatmShareOf`.
 * A khatm going is never complete (reaching An-Nas 6 ends it), so it never says 100. Null with no khatm going.
 */
export function khatmPercent(state: Pick<KhatmState, 'current'>): number | null {
  return state.current ? sharePercent(khatmShareOf(state.current)) : null;
}

/** The pages of the reader's print, for "145 of 604 pages" (`lib/pages` `PRINT_PAGES`). */
export const KHATM_PAGES = PRINT_PAGES;

export type KhatmTally = {
  /** Printed pages completed (every ayah of the page read; `lib/pages` `khatmPagesRead`). */
  pages: number;
  /** Juz read whole (every ayah, in any order). */
  juzRead: number;
  /** Days with reading logged since the khatm began. */
  daysActive: number;
  /** Calendar days to the finish day, today counted; null when not known. */
  daysLeft: number | null;
};

/** The khatm screen's figures (owner's design, 2026-12-01), from where the khatm stands, its outlook and the log. */
export function khatmTally(k: Khatm, outlook: Pick<KhatmOutlook, 'finish'>, log: readonly { day: string; kind: string }[], today: string): KhatmTally {
  const read = readOf(k);
  let juzRead = 0;
  for (let j = 1; j <= 30; j++) {
    const juz = juzRange(j);
    if (read.some((r) => r.start <= juz.start && r.end >= juz.end)) juzRead++;
  }
  const days = new Set(log.filter((r) => r.kind === READ_LOG && r.day >= k.started).map((r) => r.day));
  return {
    pages: khatmPagesRead(read),
    juzRead,
    daysActive: days.size,
    daysLeft: outlook.finish ? Math.max(0, daysSpan(today, outlook.finish)) : null,
  };
}

/** "1 juz", "2 hizb", "3 quarters", "half a juz": an amount of lines in the Quran's own units, rounded. */
export function amountWord(lines: number): string {
  const quarters = lines / QUARTER_LINES;
  if (quarters >= 7.5) {
    const juz = Math.round((lines / JUZ_LINES) * 2) / 2;
    const whole = Math.floor(juz);
    const text = juz - whole ? (whole ? `${whole}½` : 'half a') : String(whole);
    return `${text} juz`;
  }
  if (quarters >= 3.5) {
    const hizb = Math.round(quarters / 4);
    return hizb === 1 ? '1 hizb' : `${hizb} hizb`;
  }
  const q = Math.max(1, Math.round(quarters));
  return q === 1 ? '1 quarter' : `${q} quarters`;
}

/** "A juz a day", "20 min a day", "By 15 Mar": the pace in a few words. */
export function paceWord(pace: KhatmPace): string {
  if (pace.by === 'date') return `By ${shortDate(pace.finish)}`;
  if (pace.unit === 'minutes') return `${pace.count} min a day`;
  const unit = pace.unit === 'quarter' ? 'quarter' : pace.unit;
  if (pace.count === 1) return `A ${unit} a day`;
  return `${pace.count} ${unit === 'quarter' ? 'quarters' : unit} a day`;
}

/** "15 Mar", or "15 Mar 2027" when not this year. */
export function shortDate(key: string, today = dayKey(Date.now())): string {
  const [y, m, d] = key.split('-').map(Number);
  const date = new Date(y, m - 1, d, 12);
  const sameYear = key.slice(0, 4) === today.slice(0, 4);
  return date.toLocaleDateString(undefined, sameYear ? { day: 'numeric', month: 'short' } : { day: 'numeric', month: 'short', year: 'numeric' });
}

/** The day `n` calendar days on from `day`, counting `day` as the first: "finish in 30 days". */
export function finishIn(day: string, n: number): string {
  return shiftDay(day, Math.max(1, Math.round(n)) - 1);
}

/** "Al-Baqarah 142 to Ali 'Imran 92": a reading named by surah and ayah. */
export { describeRange };

/** The pace for the next khatm, like the last: as many days again from `day`, or the same amount. */
export function nextPace(last: KhatmPace, started: string, day: string): KhatmPace {
  if (last.by === 'amount') return last;
  const utc = (key: string) => {
    const [y, m, d] = key.split('-').map(Number);
    return Date.UTC(y, m - 1, d);
  };
  const length = Math.max(1, Math.round((utc(last.finish) - utc(started)) / 86_400_000) + 1);
  return { by: 'date', finish: finishIn(day, length) };
}

/** Calendar days from `from` to `to`, both counted (a khatm "in 30 days"). */
export function daysSpan(from: string, to: string): number {
  const utc = (key: string) => {
    const [y, m, d] = key.split('-').map(Number);
    return Date.UTC(y, m - 1, d);
  };
  return Math.round((utc(to) - utc(from)) / 86_400_000) + 1;
}

// ---------------------------------------------------------------- storage

const UNITS: readonly ReadUnit[] = ['quarter', 'hizb', 'juz', 'minutes'];
const isDay = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);
const isAyah = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= 1 && (v as number) <= TOTAL_AYAHS;

function readRangeList(v: unknown): AyahRange[] | null {
  if (!Array.isArray(v)) return null;
  const out: AyahRange[] = [];
  for (const r of v) {
    if (!r || typeof r !== 'object' || !isAyah((r as AyahRange).start) || !isAyah((r as AyahRange).end) || (r as AyahRange).end < (r as AyahRange).start) return null;
    out.push({ start: (r as AyahRange).start, end: (r as AyahRange).end });
  }
  return out;
}

function readPace(v: unknown): KhatmPace | null {
  if (!v || typeof v !== 'object') return null;
  const p = v as Partial<{ by: string; finish: unknown; unit: unknown; count: unknown }>;
  if (p.by === 'date' && isDay(p.finish)) return { by: 'date', finish: p.finish };
  if (p.by === 'amount' && UNITS.includes(p.unit as ReadUnit) && typeof p.count === 'number' && Number.isFinite(p.count) && p.count > 0 && p.count <= 600) {
    return { by: 'amount', unit: p.unit as ReadUnit, count: p.unit === 'minutes' ? Math.round(p.count) : Math.max(1, Math.round(p.count)) };
  }
  return null;
}

/**
 * The saved `khatm` setting, read tolerantly: anything malformed reads as no
 * khatm going (never a crash), and the count of khatms finished is kept when it
 * is readable on its own.
 */
export function readKhatm(text: string | null | undefined): KhatmState {
  let value: unknown = null;
  try {
    value = text ? JSON.parse(text) : null;
  } catch {
    value = null;
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) return NO_KHATM;
  const raw = value as Partial<Record<keyof KhatmState, unknown>>;
  const completed = Number.isInteger(raw.completed) && (raw.completed as number) >= 0 ? (raw.completed as number) : 0;
  const lastFinished = isDay(raw.lastFinished) ? raw.lastFinished : null;
  let current: Khatm | null = null;
  const c = raw.current as Partial<Record<keyof Khatm, unknown>> | null | undefined;
  const pace = c && typeof c === 'object' ? readPace(c.pace) : null;
  if (c && pace && isDay(c.started) && isAyah(c.position)) {
    const t = c.today as Partial<{ day: unknown; from: unknown; to: unknown }> | null | undefined;
    const today =
      t && typeof t === 'object' && isDay(t.day) && isAyah(t.from) && Number.isInteger(t.to) && (t.to as number) >= (t.from as number) - 1 && (t.to as number) <= TOTAL_AYAHS
        ? { day: t.day, from: t.from, to: t.to as number }
        : null;
    // What is read: kept when readable, always with everything before the position; the position is then the first
    // ayah still unread. A damaged list falls back to the in-order khatm (everything before the position).
    const listed = readRangeList(c.read);
    if (listed) {
      const read = mergeRanges([...listed, ...(c.position > 1 ? [{ start: 1, end: c.position - 1 }] : [])]);
      const position = firstUnreadFrom(read);
      current = position <= TOTAL_AYAHS ? { started: c.started, position, read, pace, today } : { started: c.started, position: c.position, pace, today };
    } else current = { started: c.started, position: c.position, pace, today };
  }
  return { current, completed, lastFinished };
}
