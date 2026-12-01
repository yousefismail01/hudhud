/**
 * What Today and the You tab may show: nothing without data behind it. A reciter
 * who joined today has no week to review, no history and perhaps no tomorrow, so
 * each surface has a named rule here for the least it needs to be true and useful,
 * and the screens ask these instead of deciding for themselves.
 *
 * And the day with nothing in it ("Nothing today"): why it is empty, in one line,
 * and what comes next, from the forecast. Pure; tests beside it.
 */
import { type AyahRange, surahOfAyah, surahRange } from '@/data/quran';
import type { LogRow } from '@/lib/db';
import type { ForecastDay } from '@/lib/forecast';
import { titleOfRanges } from '@/lib/labels';
import { begunSurahs, type OrderKey } from '@/lib/order';
import { juzCounts } from '@/lib/outline';
import type { PassageOutlook, PlanSettings, Task, TaskKind } from '@/lib/plan';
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

/** One day of You's This week: recited (anything, reading too), and whether it is today or still ahead. */
export type WeekDay = { day: string; letter: string; recited: boolean; today: boolean; ahead: boolean };

/**
 * You's This week (owner's design, 2026-12-01): the seven days of the week `today` is in, Monday first as the
 * owner's mock has it, each recited or not, and how many were.
 */
export function thisWeek(log: readonly Logged[], today: string): { days: WeekDay[]; active: number } {
  const [y, m, d] = today.split('-').map(Number);
  const start = shiftDay(today, -((new Date(y, m - 1, d, 12).getDay() + 6) % 7));
  const recited = new Set(log.map((row) => row.day));
  const days = Array.from({ length: 7 }, (_, i) => {
    const day = shiftDay(start, i);
    return { day, letter: 'MTWTFSS'[i], recited: recited.has(day), today: day === today, ahead: day > today };
  });
  return { days, active: days.filter((d) => d.recited).length };
}

/** The first day anything was recited (the log's earliest day), or null before the first recitation. */
export function beganOn(log: readonly Logged[]): string | null {
  let first: string | null = null;
  for (const row of log) if (first === null || row.day < first) first = row.day;
  return first;
}

/**
 * A day before the reciter began (before their first recitation, or any day before there is one) is
 * not counted: the weekly review leaves it blank, never "missed". `began` from `beganOn`.
 */
export function beforeBeginning(day: string, began: string | null): boolean {
  return began === null || day < began;
}

/**
 * The streak screen's heading. With no streak now: "Start your streak" for someone who has never had
 * one (best 0), "Begin again" only for someone who had one and lost it.
 */
export function streakWords(streak: number, best: number): { title: string; line: string } {
  if (streak === 0) return { title: best > 0 ? 'Begin again' : 'Start your streak', line: 'Recite today to begin.' };
  if (streak < 7) return { title: 'You stayed with it', line: 'Rest days never break it.' };
  if (streak < 30) return { title: 'Keeping steady', line: 'A habit is forming.' };
  return { title: 'Steadfast', line: 'A lasting habit.' };
}

/**
 * By heart with nothing in it: how to mark something, the app's one path (the Quran tab, a juz, a surah
 * or a section, "I know it by heart"), so the empty screen is never a dead end. Its button opens the Quran tab.
 */
export const BY_HEART_HOW = 'Open a surah in Quran and tap “I know it by heart”.';

/** History's count on the You row: only once something is in it (the screen itself says "Nothing recited yet"). */
export function showsHistoryCount(log: readonly Logged[]): boolean {
  return log.length > 0;
}

/**
 * Today's Tomorrow card: when tomorrow has something planned, or is a rest day for a reciter
 * who has a plan at all (something memorized or being learned). Never "Tomorrow: nothing planned".
 * Not when the page in view already says tomorrow in its line (a rest day's "Tomorrow: about 47 min",
 * the finished page's): tomorrow is said once.
 */
export function showsTomorrow(tomorrow: Pick<ForecastDay, 'rest' | 'tasks'> | undefined, hasPlan: boolean, saidOnPage = false): boolean {
  if (!tomorrow || saidOnPage) return false;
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

/**
 * A planned day with no recitation, in one word for every calendar and week (History, Streak, Weekly insights):
 * neutral, never "missed" (DESIGN_STANDARDS §17, no shame).
 */
export const NO_RECITATION = 'No recitation';

/** The days of the week, Sunday first, as VoiceOver should say them (the dots show initials). */
export const WEEKDAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'] as const;

/** A day key as words for VoiceOver: "Monday, 1 December" (never "2026-12-01"). */
export function daySpoken(day: string): string {
  const [y, m, d] = day.split('-').map(Number);
  const date = new Date(y, m - 1, d, 12);
  return `${WEEKDAY_NAMES[date.getDay()]}, ${date.toLocaleDateString(undefined, { day: 'numeric', month: 'long' })}`;
}

/** "tomorrow", "Thursday", or "3 March" past a week. */
export function dayWord(day: string, today: string): string {
  if (day === shiftDay(today, 1)) return 'tomorrow';
  const [y, m, d] = day.split('-').map(Number);
  const date = new Date(y, m - 1, d, 12);
  if (day < shiftDay(today, 7)) return date.toLocaleDateString(undefined, { weekday: 'long' });
  return date.toLocaleDateString(undefined, { day: 'numeric', month: 'long' });
}

/**
 * After a rating below Solid: when what was recited next comes back, from the plan's own outlook (`passageOutlook`
 * read after the recitation, the dates the juz path shows): the earliest due day among the passages recited.
 * Null when that is unknown or already due (repair comes as the plan can fit it, so no day is promised).
 */
export function returnLine(outlook: readonly Pick<PassageOutlook, 'range' | 'dueDay' | 'byHeart'>[], ranges: readonly AyahRange[], today: string): string | null {
  let first = '';
  for (const o of outlook) {
    if (o.byHeart || !o.dueDay) continue;
    if (!ranges.some((r) => r.start <= o.range.end && r.end >= o.range.start)) continue;
    if (!first || o.dueDay < first) first = o.dueDay;
  }
  if (!first || first <= today) return null;
  return first === shiftDay(today, 1) ? 'Back tomorrow.' : `Back around ${dayWord(first, today)}.`;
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
  if (lighter) return { cause: 'lighter', line: 'Nothing due on a lighter day', actions: two([...extra, 'plan']) };
  if (learning && !paused && asides === 0) return { cause: 'noLines', line: 'No new lines fit today', actions: two([...more, 'plan', ...read]) };
  if (asides > 0 && (known === 0 || !learning || !paused)) return { cause: 'aside', line: 'The rest is set aside', actions: two([...more, 'asides', ...read]) };
  if (learning && paused) return { cause: 'held', line: 'New lines wait for review', actions: two([...extra, 'plan']) };
  return { cause: 'kept', line: 'Nothing is due today', actions: two([...extra, 'goal', 'add']) };
}

/** A page of Today's carousel, as the day line and the chips count it: pending, done or skipped, and its minutes. */
export type DayRow = { state: 'pending' | 'done' | 'skipped'; minutes: number };

/**
 * The day line in Today's top row, beside the streak: "4 tasks · 42 min · 1 done" (tasks done, the
 * same unit as the count before it), "4 tasks · 42 min" before anything is done, "2 tasks · 42 min ·
 * all done" once it all is. Skipped work is not the day's any more, so it counts in nothing; null
 * with nothing left in the day. `short` drops the task count, for when a pill shares the row
 * ("42 min · 1 done").
 */
export function dayLine(rows: readonly DayRow[], short = false): string | null {
  const counted = rows.filter((r) => r.state !== 'skipped');
  if (counted.length === 0) return null;
  const sum = (list: readonly DayRow[]) => list.reduce((total, r) => total + Math.max(0, r.minutes), 0);
  const doneRows = counted.filter((r) => r.state === 'done');
  // How much of the day is left (owner's notes, 2026-11-30): before anything, the day; once begun, what remains.
  if (doneRows.length === counted.length) return counted.length === 1 || short ? 'All done' : `All ${counted.length} done`;
  if (doneRows.length === 0) {
    const total = Math.max(1, Math.round(sum(counted)));
    return [short ? '' : `${counted.length} ${counted.length === 1 ? 'task' : 'tasks'}`, `${total} min`].filter(Boolean).join(' · ');
  }
  const left = `${Math.max(1, Math.round(sum(counted.filter((r) => r.state !== 'done'))))} min left`;
  return short ? left : `${doneRows.length} of ${counted.length} done · ${left}`;
}

/** The share of the day's minutes recited (skipped work left out), 0 to 1; null with nothing in the day. Today's thin bar. */
export function dayShare(rows: readonly DayRow[]): number | null {
  const counted = rows.filter((r) => r.state !== 'skipped');
  const total = counted.reduce((t, r) => t + Math.max(0, r.minutes), 0);
  if (!counted.length || total <= 0) return null;
  return counted.filter((r) => r.state === 'done').reduce((t, r) => t + Math.max(0, r.minutes), 0) / total;
}

/** A chip's words over Today's carousel: the kind's first word and its minutes ("Old 11m"), or that it was skipped. */
export function chipWord(label: string, row: DayRow): string {
  const name = label.split(' ')[0];
  if (row.state === 'skipped') return `${name} skipped`;
  return `${name} ${Math.max(1, Math.round(row.minutes))}m`;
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
 * History's "Recitations a week" chart: only when a week it covers has a recitation (of any kind, so a
 * kind chosen under it can always be cleared). Ten empty weeks of bars say nothing.
 */
export function showsTrend(weeks: readonly { counts: readonly number[] }[]): boolean {
  return weeks.some((week) => week.counts.some((n) => n > 0));
}

/**
 * The line after an untimed recitation, while the pace is not yet the reciter's own. Only a timed recitation
 * teaches the pace model (Begin on the recite screen starts the timer), and its figure is the reciter's own
 * (`paceView().sure`) only after SUFFICIENT_SAMPLES of them.
 */
export const TIMER_NOTE = 'Timing helps the plan learn your pace.';

/** The pace kind a task's timing would teach: new lines, relearning or review (as lib/pace mostly attributes it). */
export function timedKindOf(task: { kind: TaskKind; relearn?: boolean }): 'review' | 'fresh' | 'relearn' {
  if (task.kind !== 'new') return 'review';
  return task.relearn ? 'relearn' : 'fresh';
}

/**
 * `TIMER_NOTE` is shown after a recitation that was not timed, while the pace for its kind is not
 * sure, at most once a day (`notedOn`: the day it was last shown, from the `motive_hints` setting), and
 * never to someone who turned "Time my recitations" off (`timerOff`): they chose not to time.
 */
export function showsTimerNote(input: { timed: boolean; sure: boolean; notedOn: string | null | undefined; today: string; timerOff?: boolean }): boolean {
  return !input.timed && !input.sure && !input.timerOff && input.notedOn !== input.today;
}

/**
 * Today's minutes pill, beside the day line, when the plan is overloaded (lib/plan
 * `overloadedOf`). "Needs N min" only while the day's minutes are under the needed
 * figure; since audit M1 a late backlog alone also raises `overloaded` with the
 * minutes already enough, and then the pill says so ("Catching up") rather than
 * name a figure at or under the current minutes. `sheet` is the line in the minutes
 * sheet the pill opens (the reason). Null: no pill.
 */
export function minutesPill(
  status: { overloaded: boolean; neededMinutes: number; behind: number; targetMissed?: boolean },
  minutes: number,
): { text: string; label: string; sheet: string } | null {
  if (!status.overloaded) return null;
  if (status.neededMinutes > minutes) {
    return {
      text: `Needs ${status.neededMinutes} min`,
      label: `Needs about ${status.neededMinutes} minutes a day`,
      sheet: status.targetMissed ? `About ${status.neededMinutes} meets your date.` : `About ${status.neededMinutes} keeps everything.`,
    };
  }
  return { text: 'Catching up', label: 'Catching up on late review', sheet: 'Your minutes are enough. Late review is being caught up.' };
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
 * The one line beside Hudhud on Today's first screen: the single most useful thing now. It counts
 * as one of Today's notes (MAX_NOTES in ui/motive-notes): a goal it names is not said again there.
 */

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
  if (input.away) return { kind: 'away', text: input.away.reviewFirst ? 'Welcome back. Review first.' : 'Welcome back', tone: 'blue', target: input.reviewTask ? { to: 'task', id: input.reviewTask } : null };
  if (input.behind > 0) return { kind: 'late', text: `${counted(input.behind, 'section')} slipping. Review first.`, tone: 'coral', target: input.reviewTask ? { to: 'task', id: input.reviewTask } : { to: 'week' } };
  const goal = input.goal;
  if (goal && (goal.status === 'late' || goal.status === 'behind' || goal.status === 'on-track')) {
    const word = goal.status === 'on-track' ? 'on track' : goal.status;
    return { kind: 'goal', text: `${goal.title} by ${goal.by} is ${word}`, tone: goal.status === 'on-track' ? 'emerald' : 'coral', target: { to: 'goal', id: goal.id } };
  }
  if (input.finishing && input.finishing.left > 0)
    return { kind: 'finish', text: `${counted(input.finishing.left, 'ayah')} left to finish ${input.finishing.title}`, tone: 'gold', target: { to: 'task', id: input.finishing.task } };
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

/**
 * Hudhud as a companion (owner's notes, 2026-11-30): beside him on Today, a line for the page in
 * view, said in his voice, and the pose that goes with it: reciting for review, reading for new
 * lines, determined for catching up, encouraging for fresh material, proud once the day is done.
 * A greeting ("Welcome back") is said once, on the first page before anything is recited; the
 * pages after it speak for themselves, so the same words are never on every page.
 */
export type CompanionPose = 'reciting' | 'reading' | 'determined' | 'encourage' | 'proud' | 'wave' | 'idle';
export type CompanionInput =
  | { kind: 'old' | 'recent' | 'rescue' }
  | { kind: 'new'; relearn: boolean; surah: string; begins: boolean; left: number | null }
  | { kind: 'read' | 'skipped' | 'done' };

export function companionLine(input: CompanionInput): { text: string; pose: CompanionPose } {
  switch (input.kind) {
    case 'old':
      return { text: 'Time to review what you know.', pose: 'reciting' };
    case 'recent':
      return { text: 'These ayahs are new. Reviewing now helps them stay.', pose: 'encourage' };
    case 'rescue':
      return { text: 'These are slipping. Review them first.', pose: 'determined' };
    case 'new':
      if (input.relearn) return { text: 'These ayahs need learning again.', pose: 'determined' };
      if (input.begins) return { text: `Ready to begin ${input.surah}?`, pose: 'reading' };
      if (input.left !== null && input.left > 0 && input.left <= 20) return { text: `${input.left} ${input.left === 1 ? 'ayah' : 'ayahs'} left of ${input.surah}.`, pose: 'reading' };
      return { text: `Ready for more of ${input.surah}?`, pose: 'reading' };
    case 'read':
      return { text: 'Ready when you are', pose: 'idle' };
    case 'skipped':
      return { text: 'Skipped for today', pose: 'idle' };
    case 'done':
      return { text: 'Alhamdulillah. Today is done.', pose: 'proud' };
  }
}

/** What `companionLine` needs of a new-lines task: the surah it is in, whether it begins it, and the ayahs of it still to learn. */
export function companionOfNew(snapshot: Snapshot, task: Pick<Task, 'ranges' | 'relearn'>): CompanionInput {
  const first = task.ranges[0]?.start ?? 1;
  const n = surahOfAyah(first).n;
  const { start, end } = surahRange(n);
  let left = 0;
  for (let id = start; id <= end; id++) if (snapshot.state[id] !== AyahState.Memorized) left++;
  return { kind: 'new', relearn: !!task.relearn, surah: titleOfRanges([{ start, end }]), begins: first === start, left };
}

/**
 * The weekly card's three figures (owner's notes, 2026-11-30: insights on the card itself), this week so far:
 * consistency (days recited of the planned days up to today), retention (the share of rated recitations that
 * were Solid; reading is never rated), and ayahs memorized this week. A figure with nothing behind it is null.
 */
export type WeekGlance = { days: number; planned: number; solidShare: number | null; ayahs: number };

export function weekGlance(log: readonly Pick<LogRow, 'day' | 'kind' | 'rating'>[], snapshot: Pick<Snapshot, 'memorizedAt' | 'state'>, today: string, activeDays: readonly boolean[]): WeekGlance {
  const start = weekStart(today);
  const rows = log.filter((r) => r.day >= start && r.day <= today);
  const days = new Set(rows.map((r) => r.day)).size;
  let planned = 0;
  for (let key = start, i = 0; key <= today && i < 7; key = shiftDay(key, 1), i++) if (activeDays[i] !== false) planned++;
  const rated = rows.filter((r) => r.kind !== 'read' && (r.rating === 'solid' || r.rating === 'shaky' || r.rating === 'weak'));
  const solidShare = rated.length ? rated.filter((r) => r.rating === 'solid').length / rated.length : null;
  // The day an ayah was memorized, from its time: the week's start at local midnight is the bound.
  const [y, m, d] = start.split('-').map(Number);
  const from = new Date(y, m - 1, d).getTime();
  let ayahs = 0;
  for (let id = 1; id < snapshot.memorizedAt.length; id++) if (snapshot.state[id] === AyahState.Memorized && snapshot.memorizedAt[id] >= from) ayahs++;
  return { days, planned: Math.max(planned, days), solidShare, ayahs };
}
