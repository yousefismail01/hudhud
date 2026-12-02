/**
 * What leaves the phone when the reciter shares: a summary of where they are,
 * built from the store's public values, and one small row of activity a day.
 * Never the log, ratings per passage, or any time finer than a day. Pure.
 *
 * The passage map is 556 passages × 2 bits = 139 bytes, sent as 278 hex
 * characters; the teacher detail is the same size. The database checks the
 * map against the per-juz counts (supabase/migrations/20261116120000_social.sql).
 */
import { LINES_PER_PAGE, passageRange, TOTAL_AYAHS, TOTAL_JUZ, TOTAL_PASSAGES } from '@/data/quran';
import type { LogRow } from '@/lib/db';
import type { KhatmState, ReadingToday } from '@/lib/khatm';
import { juzCounts } from '@/lib/outline';
import type { Pause } from '@/lib/pause';
import type { PlanSettings, Task } from '@/lib/plan';
import type { Snapshot } from '@/lib/snapshot';
import { restOn, type ScheduleHistory } from '@/lib/schedule';
import { dayRows, daySummary } from '@/lib/shown';
import { AyahState, confidenceOf, dayKey, effectiveStrength, shiftDay } from '@/lib/strength';

import { PassageShare, PassageStrength, type SharedGoal, type SharedPause, type TodayStatus } from './types';

/** Sections that begin in each juz (what juzCounts counts), as the database's juz_sections(). */
export const JUZ_SECTIONS: readonly number[] = [
  17, 17, 17, 14, 17, 14, 18, 18, 18, 17, 16, 16, 18, 22, 22, 16, 17, 17, 19, 16, 18, 18, 16, 20, 19, 19, 19, 20, 22, 39,
];

export const MAP_BYTES = Math.ceil((TOTAL_PASSAGES * 2) / 8);

/**
 * Recorded strength from which a kept passage shows as settled: the plan's
 * firm threshold (FIRM_FROM in plan.ts), so it means "held solid across spaced reviews".
 */
export const SETTLED_SHARE_FROM = 0.93;

/** The bounds the database holds a day's activity to. */
export const ACTIVITY_MAX = { minutes: 960, noor: 5000, sectionsNew: 60, readLines: 9060 } as const;

/** Noor a reading session earns per 15 lines (khatm.ts NOOR_PER_PAGE): read lines are recovered from it. */
const READ_NOOR_PER_PAGE = 3;

// ---------------------------------------------------------------- 2-bit maps

export function packStates(states: ArrayLike<number>): string {
  const bytes = new Uint8Array(MAP_BYTES);
  for (let i = 0; i < TOTAL_PASSAGES; i++) bytes[i >> 2] |= (states[i] & 3) << ((i & 3) * 2);
  let out = '';
  for (const b of bytes) out += b.toString(16).padStart(2, '0');
  return out;
}

/** The 556 states from a hex map (index 0 is passage 1), or null when it is not one. */
export function unpackStates(hex: unknown): Uint8Array | null {
  if (typeof hex !== 'string') return null;
  const text = hex.startsWith('\\x') ? hex.slice(2) : hex;
  if (text.length !== MAP_BYTES * 2 || /[^0-9a-f]/i.test(text)) return null;
  const out = new Uint8Array(TOTAL_PASSAGES);
  for (let i = 0; i < TOTAL_PASSAGES; i++) {
    const byte = parseInt(text.substr((i >> 2) * 2, 2), 16);
    out[i] = (byte >> ((i & 3) * 2)) & 3;
  }
  return out;
}

// ---------------------------------------------------------------- per passage

/** Each passage as friends see it: none, learning (begun or relearning), kept (all of it), settled. */
export function passageStates(snapshot: Snapshot): Uint8Array {
  const out = new Uint8Array(TOTAL_PASSAGES);
  for (let p = 1; p <= TOTAL_PASSAGES; p++) {
    const { start, end } = passageRange(p);
    let memorized = 0;
    let begun = 0;
    let recorded = 0;
    for (let id = start; id <= end; id++) {
      const state = snapshot.state[id];
      if (state === AyahState.Memorized) {
        memorized++;
        recorded += snapshot.strength[id];
      } else if (state === AyahState.Memorizing) begun++;
    }
    const total = end - start + 1;
    if (memorized === total) out[p - 1] = recorded / total >= SETTLED_SHARE_FROM ? PassageShare.settled : PassageShare.kept;
    else if (memorized > 0 || begun > 0) out[p - 1] = PassageShare.learning;
  }
  return out;
}

/** Each passage's strength now, for the reciter's teachers only: none (nothing memorized), slipping, shaky, solid. */
export function passageStrengths(snapshot: Snapshot, now: number): Uint8Array {
  const out = new Uint8Array(TOTAL_PASSAGES);
  for (let p = 1; p <= TOTAL_PASSAGES; p++) {
    const { start, end } = passageRange(p);
    let sum = 0;
    let count = 0;
    for (let id = start; id <= end; id++) {
      if (snapshot.state[id] !== AyahState.Memorized) continue;
      sum += effectiveStrength(snapshot.strength[id], snapshot.reviewedAt[id], now, snapshot.recall?.[id] ?? 1);
      count++;
    }
    if (count === 0) continue;
    const level = confidenceOf(sum / count);
    out[p - 1] = level === 'solid' ? PassageStrength.solid : level === 'shaky' ? PassageStrength.shaky : PassageStrength.slipping;
  }
  return out;
}

// ---------------------------------------------------------------- the summary

export type SummaryInput = {
  snapshot: Snapshot;
  now: number;
  settings: Pick<PlanSettings, 'goal' | 'goalJuz' | 'days' | 'hifz'>;
  plan: Pick<Task, 'done' | 'minutes' | 'extra'>[];
  /** The log; `at` (when each entry was made) dates a day's change for the server (lib/social/ledger). */
  log: (Pick<LogRow, 'day' | 'kind' | 'noor'> & Partial<Pick<LogRow, 'at'>>)[];
  streak: number;
  bestStreak: number;
  noor: number;
  khatm: KhatmState;
  reading: (Pick<ReadingToday, 'rest' | 'done' | 'minutes'> & Partial<Pick<ReadingToday, 'portion' | 'left'>>) | null;
  /** Today's skipped tasks (the store's `skippedToday`): they stay in the day's count, so a day with one is never done. */
  skipped?: Pick<Task, 'minutes'>[];
  /** Include the teacher detail (the reciter is a student in a class). */
  forTeacher?: boolean;
  /** Today is a lighter day (lib/pause): with nothing recited it reads as a rest day, as the streak takes it. Nothing says why. */
  paused?: boolean;
  /** The reciter's lighter days (the agenda's): a student's teachers are told the current or last period, see `buildPause`. */
  pause?: Pause;
  /** The days set, as they were (lib/schedule). Today's status reads `settings.days`, as today's plan does (lib/schedule). */
  schedule?: ScheduleHistory;
  /**
   * Sections newly memorized on each day (lib/new-sections `newSectionsByDay` over the whole log), read before the
   * upload since the log's undo records are not held in memory. A day absent is none: never counted from `memorizedAt`.
   */
  sectionsNew?: ReadonlyMap<string, number>;
};

export type Summary = {
  day: string;
  juzKept: number[];
  /** 278 hex characters: the passage map. */
  passages: string;
  streak: number;
  bestStreak: number;
  noor: number;
  today: TodayStatus;
  todayMinutes: number;
  khatmPosition: number | null;
  khatmCount: number;
  lastActive: string | null;
  goal: SharedGoal;
  goalJuz: number[];
  /** Teacher detail, 278 hex characters, or null when not a student anywhere. */
  strength: string | null;
};

const whole = (n: number, max: number) => Math.min(max, Math.max(0, Math.round(Number.isFinite(n) ? n : 0)));

/**
 * Today's status as Today's own summary has it (lib/shown `dayRows` / `daySummary`), so a friend never reads "done"
 * where the reciter's Today does not say "Plan complete": complete is done; skipped work keeps a day from being done
 * (settled is started when anything was recited, else as a day with nothing recited); what was added to the day
 * (an extra) never changes the count. Nothing recited and nothing done: a rest or lighter day is rest, else none.
 */
function todayOf(input: SummaryInput, today: string): { status: TodayStatus; minutes: number } {
  const hifz = input.settings.hifz !== false;
  const plan = hifz ? input.plan : [];
  const skipped = hifz ? (input.skipped ?? []) : [];
  const r = input.reading;
  // A reading given without its portion (older callers) is a portion still to read unless it is done.
  const reading = r ? { rest: r.rest, done: r.done, minutes: r.minutes, portion: r.portion === undefined ? true : r.portion, left: r.left === undefined ? !r.done : r.left } : null;
  const summary = daySummary(dayRows(plan, skipped, reading));
  const recited = input.log.some((row) => row.day === today);
  const minutes =
    plan.reduce((sum, t) => sum + (t.done ? (t.minutes ?? 0) : 0), 0) + (r && !r.rest && r.done ? r.minutes : 0);
  const quiet = (): TodayStatus => (restOn(input.settings.days, today) || input.paused ? 'rest' : 'none');
  let status: TodayStatus;
  if (summary?.state === 'complete') status = 'done';
  else if (recited || (summary?.done ?? 0) > 0) status = 'started';
  else status = quiet();
  return { status, minutes: whole(minutes, ACTIVITY_MAX.minutes) };
}

export function buildSummary(input: SummaryInput): Summary {
  const day = dayKey(input.now);
  const juzKept = Array.from({ length: TOTAL_JUZ }, (_, j) => juzCounts(input.snapshot, j + 1).passages.kept);
  const today = todayOf(input, day);
  let lastActive: string | null = null;
  for (const row of input.log) if (row.day <= day && (!lastActive || row.day > lastActive)) lastActive = row.day;
  const goal: SharedGoal = input.settings.hifz === false ? 'read' : input.settings.goal;
  return {
    day,
    juzKept,
    passages: packStates(passageStates(input.snapshot)),
    streak: whole(input.streak, 20000),
    bestStreak: whole(Math.max(input.bestStreak, input.streak), 20000),
    noor: whole(input.noor, 100_000_000),
    today: today.status,
    todayMinutes: today.minutes,
    khatmPosition: input.khatm.current ? whole(input.khatm.current.position, TOTAL_AYAHS) || 1 : null,
    khatmCount: whole(input.khatm.completed, 10000),
    lastActive,
    goal,
    goalJuz: goal === 'parts' ? [...new Set(input.settings.goalJuz)].filter((j) => Number.isInteger(j) && j >= 1 && j <= 30).sort((a, b) => a - b) : [],
    strength: input.forTeacher ? packStates(passageStrengths(input.snapshot, input.now)) : null,
  };
}

/** The arguments of put_summary. */
export function summaryArgs(summary: Summary) {
  return {
    p_day: summary.day,
    p_juz_kept: summary.juzKept,
    p_passages: summary.passages,
    p_streak: summary.streak,
    p_best_streak: summary.bestStreak,
    p_noor: summary.noor,
    p_today: summary.today,
    p_today_minutes: summary.todayMinutes,
    p_khatm_position: summary.khatmPosition,
    p_khatm_count: summary.khatmCount,
    p_last_active: summary.lastActive,
    p_goal: summary.goal,
    p_goal_juz: summary.goalJuz,
    p_strength: summary.strength,
  };
}

// ---------------------------------------------------------------- lighter days, for teachers

/** A pause that ended this long ago no longer goes up: the teachers' report looks back two weeks. */
export const PAUSE_SHARE_DAYS = 14;

/**
 * The lighter days a student's teachers are told: the period running today, or
 * the last one if it ended within PAUSE_SHARE_DAYS (so the week after a pause
 * does not count its days as missed), as two days. Null when there is none.
 * An earlier period in the same two weeks is not sent: one is the least that works.
 */
export function sharedPause(pause: Pause | undefined, today: string): SharedPause | null {
  const since = shiftDay(today, -PAUSE_SHARE_DAYS);
  let latest: SharedPause | null = null;
  for (const p of pause?.periods ?? []) {
    if (p.from > today || p.until <= since) continue;
    if (!latest || p.from > latest.from) latest = { from: p.from, until: p.until };
  }
  return latest;
}

/** What goes up beside the summary: only from a student of a class who memorizes, null for everyone else. */
export function buildPause(input: Pick<SummaryInput, 'now' | 'settings' | 'forTeacher' | 'pause'>): SharedPause | null {
  if (!input.forTeacher || input.settings.hifz === false) return null;
  return sharedPause(input.pause, dayKey(input.now));
}

/** The arguments of put_pause. */
export function pauseArgs(pause: SharedPause | null) {
  return { p_from: pause?.from ?? null, p_until: pause?.until ?? null };
}

// ---------------------------------------------------------------- a day's activity

export type Activity = {
  day: string;
  /** Minutes recited, known for today only (null keeps what the server has). */
  minutes: number | null;
  noor: number;
  /**
   * Sections newly memorized that day (lib/new-sections: completed for the first time by new lines; never
   * relearning, review, edits, setup or a restore), so the server's sums over days count each section once.
   */
  sectionsNew: number;
  /** Lines read for the khatm, recovered from reading noor (to within a few lines a session). */
  readLines: number;
  recited: boolean;
};

export function buildActivity(
  input: Pick<SummaryInput, 'log' | 'sectionsNew'> & { day: string; minutes: number | null },
): Activity {
  const rows = input.log.filter((row) => row.day === input.day);
  const noor = rows.reduce((sum, row) => sum + (row.kind === 'read' ? 0 : row.noor), 0);
  const readNoor = rows.reduce((sum, row) => sum + (row.kind === 'read' ? row.noor : 0), 0);
  const recited = rows.length > 0;
  return {
    day: input.day,
    // The database refuses minutes on a day with nothing recited.
    minutes: !recited ? 0 : input.minutes === null ? null : whole(input.minutes, ACTIVITY_MAX.minutes),
    noor: recited ? whole(noor + readNoor, ACTIVITY_MAX.noor) : 0,
    sectionsNew: recited ? whole(input.sectionsNew?.get(input.day) ?? 0, ACTIVITY_MAX.sectionsNew) : 0,
    readLines: recited ? whole((readNoor / READ_NOOR_PER_PAGE) * LINES_PER_PAGE, ACTIVITY_MAX.readLines) : 0,
    recited,
  };
}

/** Today's activity (with minutes) and yesterday's (minutes kept as recorded): what a server without put_activity takes. */
export function recentActivity(input: SummaryInput): Activity[] {
  return activityWindow(input, 2).map((d) => d.activity);
}

/**
 * Each day's activity from `days - 1` days back to today (oldest first), with the time of the day's newest entry
 * (null when none has one): what the uploader compares with what the server acknowledged (lib/social/ledger).
 * Today carries its minutes; earlier days null (known only on the day). The log is read once.
 */
export function activityWindow(input: SummaryInput, days: number): { activity: Activity; latestAt: number | null }[] {
  const today = dayKey(input.now);
  const first = shiftDay(today, -(days - 1));
  const byDay = new Map<string, SummaryInput['log']>();
  for (const row of input.log) {
    if (row.day < first || row.day > today) continue;
    const list = byDay.get(row.day);
    if (list) list.push(row);
    else byDay.set(row.day, [row]);
  }
  const out: { activity: Activity; latestAt: number | null }[] = [];
  for (let back = days - 1; back >= 0; back--) {
    const day = shiftDay(today, -back);
    const log = byDay.get(day) ?? [];
    let latestAt: number | null = null;
    for (const row of log) if (typeof row.at === 'number' && Number.isFinite(row.at) && (latestAt === null || row.at > latestAt)) latestAt = row.at;
    const minutes = day === today ? todayOf(input, today).minutes : null;
    out.push({ activity: buildActivity({ log, sectionsNew: input.sectionsNew, day, minutes }), latestAt });
  }
  return out;
}

export function activityArgs(activity: Activity) {
  return {
    p_day: activity.day,
    p_minutes: activity.minutes,
    p_noor: activity.noor,
    p_sections_new: activity.sectionsNew,
    p_read_lines: activity.readLines,
    p_recited: activity.recited,
  };
}
