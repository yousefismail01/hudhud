/**
 * What Today and the You tab may show: nothing without data behind it. A reciter
 * who joined today has no week to review, no history and perhaps no tomorrow, so
 * each surface has a named rule here for the least it needs to be true and useful,
 * and the screens ask these instead of deciding for themselves.
 *
 * And the day with nothing in it ("Nothing today"): why it is empty, in one line,
 * and what comes next, from the forecast. Pure; tests beside it.
 */
import { surahOfAyah, surahRange } from '@/data/quran';
import type { LogRow } from '@/lib/db';
import type { ForecastDay } from '@/lib/forecast';
import { titleOfRanges } from '@/lib/labels';
import { begunSurahs, type OrderKey } from '@/lib/order';
import { juzCounts } from '@/lib/outline';
import type { PlanSettings, Task, TaskKind } from '@/lib/plan';
import type { Snapshot } from '@/lib/snapshot';
import { AyahState, shiftDay } from '@/lib/strength';

/** Recited days before a weekly review has anything to say (or one recitation in a week already over). */
export const REVIEW_FROM_DAYS = 3;

type Logged = Pick<LogRow, 'day'>;

/** Days with anything recited or read. */
export function recitedDayCount(log: readonly Logged[]): number {
  return new Set(log.map((row) => row.day)).size;
}

/** The Sunday that begins the week of `day` (YYYY-MM-DD), as the weekly review counts weeks. */
function weekStart(day: string): string {
  const [y, m, d] = day.split('-').map(Number);
  return shiftDay(day, -new Date(y, m - 1, d, 12).getDay());
}

/**
 * The weekly review (Today's card, the You row): once there is a week to look back on.
 * That is a recitation in a week already over, or REVIEW_FROM_DAYS recited days in this one.
 */
export function showsWeeklyReview(log: readonly Logged[], today: string): boolean {
  if (log.some((row) => row.day < weekStart(today))) return true;
  return recitedDayCount(log) >= REVIEW_FROM_DAYS;
}

/** History's count on the You row: only once something is in it (the screen itself says "Nothing recited yet"). */
export function showsHistoryCount(log: readonly Logged[]): boolean {
  return log.length > 0;
}

/**
 * Today's Tomorrow card: when tomorrow has something planned, or is a rest day for a reciter
 * who has a plan at all (something memorized or being learned). Never "Tomorrow: nothing planned".
 */
export function showsTomorrow(tomorrow: Pick<ForecastDay, 'rest' | 'tasks'> | undefined, hasPlan: boolean): boolean {
  if (!tomorrow) return false;
  return tomorrow.tasks.length > 0 || (tomorrow.rest && hasPlan);
}

/** The week ahead (the You row, the finished page's button): when any day ahead has something in it. */
export function showsWeekAhead(days: readonly Pick<ForecastDay, 'tasks'>[]): boolean {
  return days.slice(1).some((day) => day.tasks.length > 0);
}

/** The You tab's Week ahead row, without reading the forecast there: a reciter with anything memorized or anything planned has a week ahead. */
export function showsWeekAheadRow(known: number, planned: number): boolean {
  return known > 0 || planned > 0;
}

/**
 * The You tab's Goals row: for anyone who memorizes, set or not ("Set one" is an
 * action, like "Start a khatm"), since a goal is how a reciter says what matters by
 * when. Never for a reader who does no hifz: goals are for memorizing.
 */
export function showsGoalsRow(hifz: boolean | undefined): boolean {
  return hifz !== false;
}

/**
 * The You tab's "What you’ve memorized" row (the editor, `/memorized`), with the sections kept as its
 * value: for anyone who memorizes, from the first day (it is how they say what they knew before the
 * app, and nothing in it needs history). Never for a reader who does no hifz: there is nothing to edit.
 */
export function showsMemorizedRow(hifz: boolean | undefined): boolean {
  return hifz !== false;
}

/** The Quran tab's two quiet actions, "Edit memorized" and "Log a session": for anyone who memorizes. */
export function showsQuranActions(hifz: boolean | undefined): boolean {
  return hifz !== false;
}

const KIND_WORD: Record<TaskKind, string> = { old: 'Old review', recent: 'Recent review', new: 'New lines', rescue: 'Rescue' };

/** "tomorrow", "Thursday", or "3 March" past a week. */
export function dayWord(day: string, today: string): string {
  if (day === shiftDay(today, 1)) return 'tomorrow';
  const [y, m, d] = day.split('-').map(Number);
  const date = new Date(y, m - 1, d, 12);
  if (day < shiftDay(today, 7)) return date.toLocaleDateString(undefined, { weekday: 'long' });
  return date.toLocaleDateString(undefined, { day: 'numeric', month: 'long' });
}

/** What comes next and when, from the forecast (its first day is today): "Old review returns Thursday · 12 min". Null when nothing is ahead. */
export function nextLine(days: readonly ForecastDay[], today: string): string | null {
  const next = days.slice(1).find((day) => day.tasks.length > 0);
  if (!next) return null;
  const first = next.tasks[0];
  const word = first.kind === 'new' && first.relearn ? 'Relearning' : KIND_WORD[first.kind];
  const minutes = Math.max(1, Math.round(next.minutes));
  return `${word} ${first.kind === 'new' ? 'on' : 'returns'} ${dayWord(next.day, today)} · ${minutes} min`.replace(' on tomorrow', ' tomorrow');
}

/** One line about tomorrow for a finished day or a rest day: "Tomorrow: about 20 min", "Tomorrow is a rest day". Null when nothing is known. */
export function tomorrowLine(tomorrow: Pick<ForecastDay, 'rest' | 'tasks' | 'minutes'> | undefined): string | null {
  if (!tomorrow) return null;
  if (tomorrow.rest) return 'Tomorrow is a rest day';
  if (!tomorrow.tasks.length) return null;
  return `Tomorrow: about ${Math.max(1, Math.round(tomorrow.minutes))} min`;
}

/** Under a rest day's title: the streak is only "safe" when there is one. */
export function restWord(streak: number): string {
  return streak > 0 ? 'Streak safe' : 'A day off';
}

/**
 * Why a day that is not a rest day has nothing in it:
 * - `empty`: nothing is memorized and the goal is only to keep what is known, so there is nothing to plan;
 * - `noGoal`: the goal is certain juz and none is chosen;
 * - `aside`: everything that would be due is set aside;
 * - `held`: new lines are paused or held while review catches up, and no review is due today;
 * - `noLines`: there is something to learn but today's plan has no new lines (it should have: say so and offer the plan);
 * - `kept`: everything known is within its time; nothing is due today;
 * - `lighter`: a lighter day (lib/pause) with nothing due: no new lines by the reciter's own choice, so never "No new lines fit today"
 *   or "New lines wait for review".
 */
export type NothingCause = 'empty' | 'noGoal' | 'aside' | 'held' | 'noLines' | 'kept' | 'lighter';
/** Where each action leads is the screen's business; these are the ones that fit a cause. */
export type NothingAction = 'add' | 'plan' | 'more' | 'read' | 'goal' | 'asides';

export type NothingInput = {
  settings: Pick<PlanSettings, 'goal' | 'goalJuz'>;
  /** Ayahs memorized. */
  known: number;
  /** Something in the goal is still to learn (or relearn). */
  learning: boolean;
  /** New lines are paused for repair or held for late review. */
  paused: boolean;
  /** Set-asides in force. */
  asides: number;
  /** A session can be started now ("Do more" has something to add). */
  canDoMore: boolean;
  /** A khatm is going, or could be started. */
  canRead: boolean;
  /** Today is a lighter day (lib/pause): review only, a third of the minutes. */
  lighter?: boolean;
};

export type Nothing = { cause: NothingCause; /** Why, in one short line. */ line: string; /** At most two, the first the primary. */ actions: NothingAction[] };

export function nothingToday(input: NothingInput): Nothing {
  const { settings, known, learning, paused, asides, canDoMore, canRead, lighter } = input;
  const more: NothingAction[] = canDoMore ? ['more'] : [];
  const read: NothingAction[] = canRead ? ['read'] : [];
  const extra: NothingAction[] = [...more, ...read];
  const two = (actions: NothingAction[]) => actions.slice(0, 2);
  // A session that can be started is always the first way on.
  if (settings.goal === 'parts' && settings.goalJuz.length === 0) return { cause: 'noGoal', line: 'No juz chosen yet', actions: two([...more, 'plan', ...read]) };
  if (known === 0 && (settings.goal === 'keep' || !learning)) return { cause: 'empty', line: 'Nothing memorized yet', actions: two([...more, 'add', 'plan']) };
  // A lighter day holds new lines back whatever else is true: say that, and offer the plan (where it is ended).
  if (lighter) return { cause: 'lighter', line: 'Lighter day · nothing due', actions: two([...extra, 'plan']) };
  if (learning && !paused && asides === 0) return { cause: 'noLines', line: 'No new lines fit today', actions: two([...more, 'plan', ...read]) };
  if (asides > 0 && (known === 0 || !learning || !paused)) return { cause: 'aside', line: 'The rest is set aside', actions: two([...more, 'asides', ...read]) };
  if (learning && paused) return { cause: 'held', line: 'New lines wait for review', actions: two([...extra, 'plan']) };
  return { cause: 'kept', line: 'Nothing is due today', actions: two([...extra, 'goal', 'add']) };
}

/**
 * Today's summary card lists every item of the day, one row each. Past SUMMARY_ROWS rows, what
 * is done and skipped folds into one row ("2 done · 1 skipped", which opens in place), so the
 * card and its Start stay above the tab pill: pending work is never folded.
 */
export const SUMMARY_ROWS = 5;

export type SummaryRow = { state: 'pending' | 'done' | 'skipped'; minutes: number };

/** Whether the done and skipped rows fold into one. */
export function foldsDone(rows: readonly SummaryRow[]): boolean {
  return rows.length > SUMMARY_ROWS && rows.filter((r) => r.state !== 'pending').length > 1;
}

/** "2 done · 1 skipped": the folded row's words. */
export function foldedLine(rows: readonly SummaryRow[]): string {
  const done = rows.filter((r) => r.state === 'done').length;
  const skipped = rows.filter((r) => r.state === 'skipped').length;
  return [done ? `${done} done` : '', skipped ? `${skipped} skipped` : ''].filter(Boolean).join(' · ');
}

/**
 * The summary's one line on the day: "25 min · 3 tasks" before anything is done, then
 * "12 of 25 min left"; null with nothing pending (the finished and empty days say it their own way).
 * Skipped work is not the day's any more, so it counts in neither.
 */
export function dayLine(rows: readonly SummaryRow[]): string | null {
  const counted = rows.filter((r) => r.state !== 'skipped');
  const pending = counted.filter((r) => r.state === 'pending');
  if (pending.length === 0) return null;
  const round = (n: number) => Math.max(1, Math.round(n));
  const total = round(counted.reduce((sum, r) => sum + r.minutes, 0));
  const left = round(pending.reduce((sum, r) => sum + r.minutes, 0));
  if (pending.length === counted.length) return `${total} min · ${counted.length} ${counted.length === 1 ? 'task' : 'tasks'}`;
  return `${Math.min(left, total)} of ${total} min left`;
}

/**
 * "Memorize now" on Today: new lines whenever wanted (lib/extra), so for anyone doing hifz with
 * lines to learn or today's own waiting. Not for a reader, and not with nothing left to learn.
 */
export function showsMemorizeNow(hifz: boolean, extras: { new: unknown; pendingNew?: unknown }): boolean {
  return hifz && !!(extras.pendingNew ?? extras.new);
}

/** "Log a session" on Today and History: anyone doing hifz (new lines can be logged from the first day). */
export function showsLogSession(hifz: boolean): boolean {
  return hifz;
}

/**
 * The recite screen's timer. Only a timed recitation teaches the pace model, and its figure is the
 * reciter's own (`paceView().sure`) only after SUFFICIENT_SAMPLES of them: until then the footer's
 * primary says what it does ("Start timer"), "Skip timer" staying quieter beside it.
 */
export function startLabel(sure: boolean): string {
  return sure ? 'Start' : 'Start timer';
}

/** The line after an untimed recitation, while the pace is not yet the reciter's own. */
export const TIMER_NOTE = 'Timing helps the plan learn your pace.';

/** The pace kind a task's timing would teach: new lines, relearning or review (as lib/pace mostly attributes it). */
export function timedKindOf(task: { kind: TaskKind; relearn?: boolean }): 'review' | 'fresh' | 'relearn' {
  if (task.kind !== 'new') return 'review';
  return task.relearn ? 'relearn' : 'fresh';
}

/**
 * `TIMER_NOTE` is shown after a recitation that was not timed, while the pace for its kind is not
 * sure, at most once a day (`notedOn`: the day it was last shown, from the `motive_hints` setting).
 */
export function showsTimerNote(input: { timed: boolean; sure: boolean; notedOn: string | null | undefined; today: string }): boolean {
  return !input.timed && !input.sure && input.notedOn !== input.today;
}

/**
 * A finish date or a goal's landing is said as the reciter's own estimate only
 * once it rests on a couple of weeks of history (lib/attendance
 * ATTENDANCE_FIRM_DAYS active days counted). Before that the screens add "Estimate
 * firms up after a couple of weeks" (lib/estimate-words `FIRMS_UP`) instead of a
 * line that reads as a promise ("That is 7 months from now").
 */
export function estimateFirm(outlook: { firm: boolean }): boolean {
  return outlook.firm;
}

/**
 * Today's first screen, above the day's card (owner's mock, 2026-11-17): a ring of the day's minutes,
 * the week's dots and one line, the single most useful thing now. The line counts as one of Today's
 * notes (MAX_NOTES in ui/motive-notes): a goal it names is not said again there.
 */

/** The ring: minutes done of the day's minutes (done tasks and reading, extras once added). Null on a day with no minutes. */
export function dayRing(rows: readonly SummaryRow[]): { done: number; total: number; share: number; closed: boolean } | null {
  const counted = rows.filter((row) => row.state !== 'skipped');
  const sum = (list: readonly SummaryRow[]) => list.reduce((total, row) => total + Math.max(0, row.minutes), 0);
  const total = Math.max(1, Math.round(sum(counted)));
  if (!counted.length) return null;
  const closed = counted.every((row) => row.state === 'done');
  const done = closed ? total : Math.min(total, Math.round(sum(counted.filter((row) => row.state === 'done'))));
  return { done, total, share: closed ? 1 : done / total, closed };
}

export type WeekDot = { day: string; state: 'recited' | 'frozen' | 'lighter' | 'rest' | 'missed' | 'ahead' | 'open'; today: boolean };

/**
 * The week's dots, Sunday first as the streak screen's week (`getDay`): recited, covered by a freeze,
 * a lighter day (lib/pause), a rest day, missed, still ahead, or today not yet recited ('open').
 * From the store's recited days, `frozenDays` and `pausedDays`: no state of its own.
 */
export function weekDots(input: { today: string; weekday: number; recited: ReadonlySet<string>; frozen: ReadonlySet<string>; paused: ReadonlySet<string>; days: readonly boolean[] }): WeekDot[] {
  return Array.from({ length: 7 }, (_, i) => {
    const day = shiftDay(input.today, i - input.weekday);
    const today = day === input.today;
    const state: WeekDot['state'] = input.recited.has(day)
      ? 'recited'
      : input.paused.has(day)
        ? 'lighter'
        : input.frozen.has(day)
          ? 'frozen'
          : input.days[i] === false
            ? 'rest'
            : today
              ? 'open'
              : day > input.today
                ? 'ahead'
                : 'missed';
    return { day, state, today };
  });
}

/** Where the line leads: a task's sheet, a goal, a juz's path, the week ahead, the streak. */
export type FocusTarget = { to: 'task'; id: string } | { to: 'goal'; id: string } | { to: 'juz'; juz: number } | { to: 'week' } | { to: 'streak' };
export type FocusLine = { kind: 'away' | 'late' | 'goal' | 'finish' | 'progress' | 'tomorrow'; text: string; tone: 'coral' | 'emerald' | 'gold' | 'blue'; target: FocusTarget | null };

export type FocusInput = {
  /** Every item of the day is done (the finished page). */
  dayDone: boolean;
  /** A rest day with nothing in the plan. */
  rest: boolean;
  streak: number;
  /** `tomorrowLine` of the forecast's tomorrow. */
  tomorrow: string | null;
  /** Back after days away (`status.away`). */
  away: { reviewFirst: boolean } | null;
  /** Passages already late (`status.behind`), and today's pending review task, if any. */
  behind: number;
  reviewTask: string | null;
  /** The goal Today speaks of (lib/goals `goalToSay`), with its day in words. */
  goal: { id: string; title: string; status: string; by: string } | null;
  /** A begun surah today's new lines are finishing (`surahToFinish`). */
  finishing: { title: string; left: number; task: string } | null;
  /** The juz nearest complete (`nearestJuz`). */
  nearest: { juz: number; left: number } | null;
};

const counted = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;

/**
 * The one line, most useful first: back after days away; late review; a goal late, behind or due
 * soon (`goalToSay` chooses it, so the window is GOAL_SOON_DAYS); a begun surah being finished; a
 * juz nearly complete. A finished day and a rest day say tomorrow instead. Null when there is
 * nothing true to say.
 */
export function focusLine(input: FocusInput): FocusLine | null {
  // A rest day and a finished day are said by the glance ("Rest day · Streak safe", "Today is done"): the line is tomorrow.
  if (input.rest || input.dayDone) return input.tomorrow ? { kind: 'tomorrow', text: input.tomorrow, tone: 'emerald', target: { to: 'week' } } : null;
  if (input.away) return { kind: 'away', text: input.away.reviewFirst ? 'Welcome back · review first' : 'Welcome back', tone: 'blue', target: input.reviewTask ? { to: 'task', id: input.reviewTask } : null };
  if (input.behind > 0) return { kind: 'late', text: `${counted(input.behind, 'passage')} slipping · review first`, tone: 'coral', target: input.reviewTask ? { to: 'task', id: input.reviewTask } : { to: 'week' } };
  const goal = input.goal;
  if (goal && (goal.status === 'late' || goal.status === 'behind' || goal.status === 'on-track')) {
    const word = goal.status === 'on-track' ? 'on track' : goal.status;
    return { kind: 'goal', text: `${goal.title} by ${goal.by} · ${word}`, tone: goal.status === 'on-track' ? 'emerald' : 'coral', target: { to: 'goal', id: goal.id } };
  }
  if (input.finishing && input.finishing.left > 0)
    return { kind: 'finish', text: `${input.finishing.title} · ${counted(input.finishing.left, 'ayah')} left to finish`, tone: 'gold', target: { to: 'task', id: input.finishing.task } };
  if (input.nearest && input.nearest.left > 0)
    return { kind: 'progress', text: `${counted(input.nearest.left, 'section')} from Juz ${input.nearest.juz} complete`, tone: 'emerald', target: { to: 'juz', juz: input.nearest.juz } };
  return null;
}

/**
 * The surah today's new lines are finishing, by the learning order's begun rule (lib/order
 * `begunSurahs`: tried in the app or at least BEGUN_SHARE known): its name and the ayahs of it
 * still to learn, today's included. Null when the new lines are not in a begun surah.
 */
export function surahToFinish(snapshot: Snapshot, task: Pick<Task, 'id' | 'ranges' | 'relearn'> | null, order: OrderKey): { title: string; left: number; task: string } | null {
  if (!task || task.relearn || !task.ranges.length) return null;
  const n = surahOfAyah(task.ranges[0].start).n;
  const { start, end } = surahRange(n);
  let left = 0;
  for (let id = start; id <= end; id++) if (snapshot.state[id] !== AyahState.Memorized) left++;
  if (left === 0) return null;
  if (!begunSurahs(snapshot, (id) => id >= start && id <= end && snapshot.state[id] === AyahState.NotStarted, order).includes(n)) return null;
  return { title: titleOfRanges([{ start, end }]), left, task: task.id };
}

/** The juz with fewest sections left among those begun (`juzCounts`, never counted again here). Null when none is begun and unfinished. */
export function nearestJuz(snapshot: Snapshot): { juz: number; left: number } | null {
  let best: { juz: number; left: number } | null = null;
  for (let juz = 1; juz <= 30; juz++) {
    const { passages } = juzCounts(snapshot, juz);
    const left = passages.total - passages.kept;
    if (passages.kept === 0 || left === 0) continue;
    if (!best || left < best.left) best = { juz, left };
  }
  return best;
}
