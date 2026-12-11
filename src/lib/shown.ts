/**
 * What Today and the You tab may show: nothing without data behind it. A reciter
 * who joined today has no week to review, no history and perhaps no tomorrow, so
 * each surface has a named rule here for the least it needs to be true and useful,
 * and the screens ask these instead of deciding for themselves.
 *
 * And the day with nothing in it ("Nothing today"): why it is empty, in one line,
 * and what comes next, from the forecast. Pure; tests beside it.
 */
import { weekStartOf } from '@/lib/calendar';
import { type AyahRange, passageOfAyah, surahOfAyah, surahRange } from '@/data/quran';
import type { LogRow } from '@/lib/db';
import type { ForecastDay } from '@/lib/forecast';
import { counted, titleOfRanges } from '@/lib/labels';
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

/** The Monday that begins the week of `day` (lib/calendar: one week everywhere). */
function weekStart(day: string): string {
  return weekStartOf(day);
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
  const start = weekStartOf(today);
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

/**
 * You's three figures (streak, noor, and sections kept or khatms): once any of them is more than nothing.
 * A reciter on their first day is not shown a row of zeros; the panels under it still lead everywhere.
 */
export function showsYouStats(figures: { streak: number; noor: number; kept: number }): boolean {
  return figures.streak > 0 || figures.noor > 0 || figures.kept > 0;
}

/**
 * After a recitation, the one goal whose progress is said on the result ("Juz 30: 13 of 30 sections"): the nearest
 * goal the recitation moved and did not finish. A goal it finished has its own moment, and a recitation that moved
 * none (a review, a Forgot, lines that completed no section) says nothing.
 */
export function goalStepToSay<T extends { met: boolean }>(steps: readonly T[]): T | null {
  return steps.find((step) => !step.met) ?? null;
}

/** You's "This week" panel: once anything has been recited or read at all. Before that there is no week to show. */
export function showsWeekPanel(log: readonly Logged[]): boolean {
  return log.length > 0;
}

/** You's Best streak tile: the figure once there has been a streak, otherwise the word its neighbours use. */
export function bestStreakWord(best: number): string {
  return best > 0 ? `${best} ${best === 1 ? 'day' : 'days'}` : 'Explore';
}

/** The week ahead (Today's section, the You row): when any day ahead has something in it. */
export function showsWeekAhead(days: readonly Pick<ForecastDay, 'tasks'>[]): boolean {
  return days.slice(1).some((day) => day.tasks.length > 0);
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
 * The You tab's Needs attention row (Q-057): only when some memorized section needs attention (lib/health `attentionOf`, D-F; `weak`: lib/forecast
 * `weakSectionsByJuz`, summed), and only for someone doing hifz. Nothing to look at is never a row.
 */
export function showsNeedsAttention(hifz: boolean | undefined, weak: number): boolean {
  return hifz !== false && weak > 0;
}

/** "3 sections", what the Needs attention row says beside its title. */
export const needsAttentionDetail = (weak: number): string => `${weak} ${weak === 1 ? 'section' : 'sections'}`;

/** Today's "Your plan" row (minutes and days): for anyone who memorizes; a reader's khatm has its own pace. */
export function showsPlanRow(hifz: boolean | undefined): boolean {
  return hifz !== false;
}

/** Today's "Your khatm" row: only while a khatm is going. */
export function showsKhatmRow(reading: unknown): boolean {
  return !!reading;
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
  return `${word} ${first.kind === 'new' ? 'on' : 'returns'} ${dayWord(next.day, today)}, ${minutes} min`.replace(' on tomorrow', ' tomorrow');
}

/**
 * One line about tomorrow for a finished day or a rest day: "Tomorrow: about 20 min", "Tomorrow is a rest day". Null when
 * nothing is known. The minutes include tomorrow's reading (`reading`), as the Week ahead card's "Tomorrow" does (Q-070):
 * one figure for one day, wherever it is said.
 */
export function tomorrowLine(tomorrow: Pick<ForecastDay, 'rest' | 'tasks' | 'minutes'> | undefined, reading = 0): string | null {
  if (!tomorrow) return null;
  if (tomorrow.rest) return 'Tomorrow is a rest day';
  if (!tomorrow.tasks.length && reading <= 0) return null;
  return `Tomorrow: about ${Math.max(1, Math.round(tomorrow.minutes + reading))} min`;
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

/** One thing in today's plan as the summary counts it: pending, done or skipped, and its minutes. */
export type DayRow = {
  state: 'pending' | 'done' | 'skipped';
  minutes: number;
  /** Added to the day (Extra practice, a logged session): never part of the plan's own count, never planned minutes. */
  extra?: boolean;
  /** The khatm's portion: in the day's total planned minutes, never in hifz's (the budget). */
  reading?: boolean;
};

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
 * sheet the pill opens: the reason, as Your plan's summary gives it (components/plan-summary):
 * a date, keeping what is memorized (`slipping`, lib/plan `keepingShort`), or else new work.
 * "Keeps everything" only when keeping is the cause. Null: no pill.
 */
export function minutesPill(
  status: { overloaded: boolean; neededMinutes: number; behind: number; targetMissed?: boolean; slipping?: boolean },
  minutes: number,
): { text: string; label: string; sheet: string } | null {
  if (!status.overloaded) return null;
  if (status.neededMinutes > minutes) {
    const n = status.neededMinutes;
    return {
      text: `Needs ${n} min`,
      label: `Needs about ${n} minutes a day`,
      sheet: status.targetMissed ? `About ${n} meets your date.` : status.slipping ? `About ${n} keeps everything.` : `About ${n} leaves time for new lines.`,
    };
  }
  return { text: 'Catching up', label: 'Catching up on late review', sheet: 'Your minutes are enough. Late review is being caught up.' };
}

/**
 * The minutes sheet's message on Today: the pill's reason, and once something is recited
 * today also that a change applies from tomorrow (both, so the reason never vanishes).
 */
export function minutesSheetLine(reason: string | null, recitedToday: boolean): string | undefined {
  if (!recitedToday) return reason ?? undefined;
  return reason ? `${reason} Applies from tomorrow.` : 'Applies from tomorrow.';
}

/**
 * Under the minutes sheet's stepper while a khatm is going (Q-058): the minutes set are hifz only, so reading is said
 * apart, with today's portion when there is one to read. Null without a khatm: there is nothing to set apart.
 */
export function minutesReadingNote(khatmGoing: boolean, reading: { rest: boolean; minutes: number } | null): string | null {
  if (!khatmGoing) return null;
  const left = reading && !reading.rest ? Math.round(reading.minutes) : 0;
  return left > 0 ? `Without reading. Today’s reading adds about ${left} min.` : 'Without reading.';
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
  /** Sections past their deadline (lib/health `lateSections`), and today’s pending review task, if any. */
  behind: number;
  reviewTask: string | null;
  /** The goal Today speaks of (lib/goals `goalToSay`), with its day in words. */
  goal: { id: string; title: string; status: string; by: string; /** Days to its day (negative once past): the past goal says how far, and one due today says so. */ daysLeft?: number } | null;
  /** A begun surah today's new lines are finishing (`surahToFinish`). */
  finishing: { title: string; left: number; task: string } | null;
  /** The juz nearest complete (`nearestJuz`). */
  nearest: { juz: number; left: number } | null;
};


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
    // What the goal needs, never that the reciter fell short (lib/goals GOAL_WORD).
    const past = Math.abs(goal.daysLeft ?? 0);
    const text =
      goal.status === 'on-track'
        ? goal.daysLeft === 0
          ? `${goal.title} is due today`
          : `${goal.title} by ${goal.by} is on track`
        : goal.status === 'behind'
          ? `${goal.title} by ${goal.by} needs more time`
          : past > 0
            ? `${goal.title} is ${past} ${past === 1 ? 'day' : 'days'} past its date`
            : `${goal.title} is past its date`;
    return { kind: 'goal', text, tone: goal.status === 'on-track' ? 'emerald' : 'coral', target: { to: 'goal', id: goal.id } };
  }
  if (input.finishing && input.finishing.left > 0)
    return { kind: 'finish', text: `${counted(input.finishing.left, 'ayah')} left to finish ${input.finishing.title}`, tone: 'gold', target: { to: 'task', id: input.finishing.task } };
  if (input.nearest && input.nearest.left > 0)
    return { kind: 'progress', text: `${counted(input.nearest.left, 'section')} from Juz ${input.nearest.juz} complete`, tone: 'emerald', target: { to: 'juz', juz: input.nearest.juz } };
  return null;
}

/**
 * Late review, said above Today's featured card only when it is advice the reciter can act on and is not already
 * looking at: sections are past their time, the review that carries them (`reviewTask`: a pending old review
 * marked late) is still pending, and it is not the one featured (its own card carries the mark). The plan puts
 * review first, so this is rare: a guard, for when something else is featured over late review. With no review pending (recited, or skipped for today: the reciter's choice stands) there is
 * nothing to say. So "Review first" is never said over another task without being the way to that review.
 */
export function reviewAdvice(input: { behind: number; reviewTask: string | null; featured: string | null }): { title: string; action: string; task: string } | null {
  if (input.behind <= 0 || !input.reviewTask || input.reviewTask === input.featured) return null;
  return { title: `${counted(input.behind, 'section')} ${input.behind === 1 ? 'needs' : 'need'} review`, action: 'Review now', task: input.reviewTask };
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
/** Sections left for a juz to count as nearly complete: a line about a juz with more to go points away from the plan (Q-055). */
export const NEAR_JUZ_LEFT = 3;

export function nearestJuz(snapshot: Snapshot): { juz: number; left: number } | null {
  let best: { juz: number; left: number } | null = null;
  for (let juz = 1; juz <= 30; juz++) {
    const { passages } = juzCounts(snapshot, juz);
    const left = passages.total - passages.kept;
    if (passages.kept === 0 || left === 0 || left > NEAR_JUZ_LEFT) continue;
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
      if (input.begins) return { text: `${input.surah} begins today.`, pose: 'reading' };
      if (input.left !== null && input.left > 0 && input.left <= 20) return { text: `${input.left} ${input.left === 1 ? 'ayah' : 'ayahs'} left of ${input.surah}.`, pose: 'reading' };
      return { text: `More of ${input.surah} today.`, pose: 'reading' };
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
 * Today's summary under its title: how much of the day's plan is done, and the minutes still to go, from
 * `dayRows`. Null with nothing in the day: a rest day or an empty one is never a completed plan. Skipped work
 * stays in the count and is never done: a day whose last task was skipped is settled, not complete.
 */
export type DaySummary = {
  /** ahead: nothing recited yet. begun: some. complete: everything recited. settled: nothing left to do, but some of the day was skipped (never called complete). */
  state: 'ahead' | 'begun' | 'complete' | 'settled';
  done: number;
  /** Everything the day held, skipped work included: a skipped task is never counted as done. */
  total: number;
  skipped: number;
  minutesLeft: number;
  /**
   * Total planned minutes (docs/METRICS.md): everything in today's plan, the reading included, done and pending,
   * not skipped. Never an extra or a logged session (what was added to the day; a logged duration is recorded
   * activity, never planned).
   */
  planned: number;
  /** Of `planned`, hifz only (the plan's own tasks, without the reading): what is compared with the minutes set. */
  hifzPlanned: number;
  share: number;
  title: string;
  line: string;
  spoken: string;
};

/**
 * The day as the summary counts it: every task of the plan, done or pending; what was skipped; and the reading,
 * when the khatm has a portion today (or it is read). A reading rest day is not in the day.
 */
export function dayRows(
  plan: readonly Pick<Task, 'done' | 'minutes' | 'extra'>[],
  skipped: readonly Pick<Task, 'minutes'>[],
  reading: { rest: boolean; portion: unknown; done: boolean; left: unknown; minutes: number } | null,
): DayRow[] {
  const rows: DayRow[] = plan.map((t) => ({ state: t.done ? 'done' : 'pending', minutes: t.minutes ?? 0, ...(t.extra ? { extra: true } : {}) }));
  for (const t of skipped) rows.push({ state: 'skipped', minutes: t.minutes ?? 0 });
  if (reading && !reading.rest && (reading.portion || reading.done)) rows.push({ state: reading.left ? 'pending' : 'done', minutes: reading.minutes, reading: true });
  return rows;
}

/**
 * Recite's dots: whether each of the day's other tasks is done, counted as the summary counts the day (`daySummary`):
 * the plan's own tasks, never what was added to it (Extra practice, a logged session), unless the day has nothing of
 * its own, when what was added is the day. Q-073: the dots counted logged sessions while Today did not.
 */
export function otherTasksDone(plan: readonly Pick<Task, 'id' | 'done' | 'extra'>[], current: string): boolean[] {
  const own = plan.filter((t) => !t.extra);
  return (own.length ? own : plan).filter((t) => t.id !== current).map((t) => !!t.done);
}

export function daySummary(all: readonly DayRow[]): DaySummary | null {
  // The plan's own tasks are the count. What was added to the day (Extra practice, a logged session) never changes
  // "N of M done" or un-completes a finished plan; on a day with nothing of its own, what was added is the day.
  const own = all.filter((r) => !r.extra);
  const rows = own.length ? own : all;
  const extras = own.length ? all.filter((r) => r.extra) : [];
  const counted = rows.filter((r) => r.state !== 'skipped');
  const skipped = rows.length - counted.length;
  // A rest day or an empty day has no summary. A day whose every task was skipped has one, and it is never complete.
  if (counted.length === 0 && skipped === 0) return null;
  const sum = (list: readonly DayRow[]) => list.reduce((total, r) => total + Math.max(0, r.minutes), 0);
  const done = counted.filter((r) => r.state === 'done').length;
  const total = rows.length;
  const open = counted.length - done;
  const state = open > 0 ? (done === 0 ? 'ahead' : 'begun') : skipped > 0 ? 'settled' : 'complete';
  const minutesLeft = open > 0 ? Math.max(1, Math.round(sum(counted.filter((r) => r.state !== 'done')))) : 0;
  // The ring is the share recited of everything the day held, by minutes (by count when no minutes are known): skipped work leaves it short.
  const whole = sum(rows);
  const share = state === 'complete' ? 1 : whole > 0 ? sum(counted.filter((r) => r.state === 'done')) / whole : done / total;
  // One convention through the day (owner, 2026-12-02): "0 of 4 done", "1 of 4 done", "4 of 4 done".
  const title = `${done} of ${total} done`;
  const skippedWord = skipped > 0 ? `${skipped} skipped` : '';
  // What was added, said beside a finished plan: "1 extra to do" while it waits, "1 extra done" once recited.
  const extrasOpen = extras.filter((r) => r.state === 'pending').length;
  const extrasDone = extras.filter((r) => r.state === 'done').length;
  const extrasWord = (n: number) => `${n} ${n === 1 ? 'extra' : 'extras'}`;
  const extraWord = extrasOpen ? `${extrasWord(extrasOpen)} to do` : extrasDone ? `${extrasWord(extrasDone)} done` : '';
  const line = state === 'complete' ? ['Plan complete', extraWord].filter(Boolean).join(', ') : state === 'settled' ? skippedWord : [`${minutesLeft} min left`, skippedWord].filter(Boolean).join(', ');
  const about = `about ${minutesLeft} ${minutesLeft === 1 ? 'minute' : 'minutes'}`;
  const spoken = open === 0 ? `${title}. ${line}.` : [`${title}, ${about} left`, skippedWord].filter(Boolean).join(', ');
  // Planned minutes are the plan's own (never what was added to the day, even on a day of extras only).
  const plannedRows = all.filter((r) => !r.extra && r.state !== 'skipped');
  const planned = Math.round(sum(plannedRows));
  const hifzPlanned = Math.round(sum(plannedRows.filter((r) => !r.reading)));
  return { state, done, total, skipped, minutesLeft, planned, hifzPlanned, share, title, line, spoken };
}

/** Today's planned minutes by kind (docs/METRICS.md, owner 2026-12-02). Estimates from the plan, never recorded durations. */
export type PlannedMinutes = {
  /** New lines and relearning (`new`). */
  memorization: number;
  /** Old and recent review. */
  review: number;
  rescue: number;
  /** The khatm's portion (0 with none today). */
  reading: number;
  /** memorization + review + rescue: hifz only, what the budget (`settings.minutes`) is compared with. */
  hifz: number;
  /** hifz + reading: everything in today's plan. */
  total: number;
};

/**
 * The day's planned minutes, split by kind. Counts each task once (by id, so a task drawn in two places is never
 * counted twice) and only the plan's own: not an extra or a logged session, and not a skipped task (pass the
 * plan, which holds no skipped task). Reading is apart from hifz: in `total`, never in `hifz`. Unrounded.
 */
export function plannedMinutes(plan: readonly Pick<Task, 'id' | 'kind' | 'minutes' | 'extra' | 'logged'>[], reading: { rest: boolean; portion: unknown; done: boolean; minutes: number } | null = null): PlannedMinutes {
  const seen = new Set<string>();
  const out: PlannedMinutes = { memorization: 0, review: 0, rescue: 0, reading: 0, hifz: 0, total: 0 };
  for (const t of plan) {
    if (t.extra || t.logged || seen.has(t.id)) continue;
    seen.add(t.id);
    const m = Math.max(0, t.minutes ?? 0);
    if (t.kind === 'new') out.memorization += m;
    else if (t.kind === 'rescue') out.rescue += m;
    else out.review += m;
  }
  out.reading = reading && !reading.rest && (reading.portion || reading.done) ? Math.max(0, reading.minutes) : 0;
  out.hifz = out.memorization + out.review + out.rescue;
  out.total = out.hifz + out.reading;
  return out;
}

/**
 * What a finished day held, as a few figures for its card: new ayahs memorized, reviews recited, noor earned.
 * Only what happened: a figure of zero is left out, so a review-only day never speaks of new ayahs, and new
 * lines rated Forgot (which stay to be tried again) are not counted as memorized. Relearning is review of
 *  what was known, apart from the new lines it went on into (`then`). A long ayah spread over days (`part`) is
 * memorized only on its last day.
 */
export type DayFact = { key: 'new' | 'reviews' | 'noor'; value: string; label: string };

/** The sections (passages) a task's ranges touch, each once. */
function sectionsIn(ranges: readonly AyahRange[], seen: Set<number>): void {
  for (const r of ranges) for (let p = passageOfAyah(r.start); p <= passageOfAyah(r.end); p++) seen.add(p);
}

const ayahsIn = (ranges: readonly AyahRange[]) => ranges.reduce((sum, r) => sum + Math.max(0, r.end - r.start + 1), 0);

/**
 * `newAyahs`: today's ayahs memorized as Weekly insights counts them (lib/week-report, ayah by ayah from each
 * recitation's own record; audit Q-003). When known it is the figure; the tasks' ranges are only the fallback while it
 * is read (they cannot tell a part rated Forgot, or forgotten ayahs in a logged stretch, from new ones).
 */
export function dayFacts(done: readonly Pick<Task, 'kind' | 'relearn' | 'rating' | 'ranges' | 'then' | 'part'>[], noor: number, newAyahs?: number | null): DayFact[] {
  let fresh = 0;
  // What was reviewed, in sections: "5 sections reviewed" says more than "1 review".
  const reviewed = new Set<number>();
  const thenIds = (task: (typeof done)[number]) => task.then?.ranges ?? [];
  for (const task of done) {
    if (task.kind !== 'new') sectionsIn(task.ranges, reviewed);
    else if (task.relearn) {
      // Relearning is review of what was known: its own ranges, less the new lines it went on into.
      const after = thenIds(task);
      sectionsIn(task.ranges.filter((r) => !after.some((t) => t.start <= r.end && t.end >= r.start)), reviewed);
      if (task.then && task.rating !== 'weak') fresh += ayahsIn(task.then.ranges);
    } else if (task.rating !== 'weak' && !(task.part && task.part.index < task.part.of)) fresh += ayahsIn(task.ranges);
  }
  if (typeof newAyahs === 'number') fresh = newAyahs;
  const facts: DayFact[] = [];
  if (fresh > 0) facts.push({ key: 'new', value: `${fresh}`, label: fresh === 1 ? 'New ayah' : 'New ayahs' });
  if (reviewed.size > 0) facts.push({ key: 'reviews', value: `${reviewed.size}`, label: reviewed.size === 1 ? 'Section reviewed' : 'Sections reviewed' });
  if (noor > 0) facts.push({ key: 'noor', value: `+${noor}`, label: 'Noor' });
  return facts;
}

/**
 * Whether Hudhud's word for the featured task is worth its place over the card (owner, 2026-12-02): only when it
 * says something the card does not. A surah beginning today, or the last few ayahs of one, is a milestone; a line
 * that only names the kind of work ("Time to review what you know.") is not said.
 */
export function companionSays(input: CompanionInput): boolean {
  return input.kind === 'new' && !input.relearn && (input.begins || (input.left !== null && input.left > 0 && input.left <= 20));
}

/** The plan as it is set, in a line for Today's row: "45 min a day, 6 days a week" ("every day" for all seven). */
export function planRowDetail(minutes: number, days: readonly boolean[]): string {
  const active = days.filter((d) => d !== false).length;
  const week = active >= 7 ? 'every day' : `${active} ${active === 1 ? 'day' : 'days'} a week`;
  return `${minutes} min a day, ${week}`;
}

/**
 * The percent a progress bar speaks (ui/stats `ProgressBar`): the screen's own figure when it says one beside the bar
 * (`khatmPercent`), so VoiceOver hears what is written; else the share rounded down, never 100 until complete (Q-063).
 */
export function spokenPercent(share: number, percent?: number | null): number {
  if (percent !== undefined && percent !== null) return percent;
  const clamped = Math.max(0, Math.min(1, share));
  return clamped >= 1 ? 100 : Math.floor(clamped * 100);
}
