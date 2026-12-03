/**
 * What the goal screens say (app/goals, the You row, the juz path), worked out
 * here so the words and the one live figure are tested. Nothing here changes the
 * engine: a goal not yet set is previewed by running the plan's own `planStatus`
 * with it added (or its day moved), exactly as it would stand once saved.
 */
import { type DatedGoal, daysUntil, GOAL_PRESETS, type GoalOutlook, type GoalStep, type GoalTarget, GOAL_WORD, addGoal, goalRefusal, moveGoal, type NewGoal, pastWord } from '@/lib/goals';
import { windowWords } from '@/lib/estimate-words';
import { type Agenda, NO_OUTLOOK, type Outlook, type PlanSettings, planStatus, type Window } from '@/lib/plan';
import type { Snapshot } from '@/lib/snapshot';
import { dayKey } from '@/lib/strength';
import { counted } from '@/lib/labels';

/** A goal as it would stand once saved, and the plan's one minutes figure with it. */
export type GoalPreview =
  | { ok: true; outlook: GoalOutlook; neededMinutes: number; minutes: number }
  | { ok: false; refusal: string };

/** One change to preview: a new goal, or another day for an open one. */
export type GoalChange = { add: NewGoal; by: string } | { move: string; by: string };

/**
 * The goal after `change`, as `planStatus` would show it, without saving: one
 * projection, so a screen memoises it per change.
 */
export function previewGoal(snapshot: Snapshot, settings: PlanSettings, now: number, agenda: Agenda, change: GoalChange, pace: Outlook = NO_OUTLOOK): GoalPreview {
  const today = dayKey(now);
  let goals: DatedGoal[] | null;
  let id: string;
  if ('add' in change) {
    goals = addGoal(agenda.goals, change.add, change.by, snapshot, today);
    if (!goals) return { ok: false, refusal: goalRefusal(agenda.goals, change.add, change.by, snapshot, today) ?? 'Not saved. Try again.' };
    const before = new Set((agenda.goals ?? []).map((g) => g.id));
    id = goals.find((g) => !before.has(g.id))!.id;
  } else {
    const same = agenda.goals?.find((g) => g.id === change.move);
    goals = same?.by === change.by ? (agenda.goals ?? null) : moveGoal(agenda.goals, change.move, change.by, today);
    if (!goals) return { ok: false, refusal: 'Choose a day after today.' };
    id = change.move;
  }
  // At the store's outlook, so the preview stands as the saved goal will (`status.goals`).
  const status = planStatus(snapshot, settings, now, { ...agenda, goals }, pace);
  const outlook = status.goals.find((g) => g.goal.id === id);
  if (!outlook) return { ok: false, refusal: 'Not saved. Try again.' };
  return { ok: true, outlook, neededMinutes: status.neededMinutes, minutes: settings.minutes };
}

/** "today", "tomorrow", "5 days", "about 3 weeks", "about 4 months", "about a year". */
export function aheadWord(days: number): string {
  if (days <= 0) return 'today';
  if (days === 1) return 'tomorrow';
  if (days < 14) return `${days} days`;
  if (days < 60) return `about ${Math.round(days / 7)} weeks`;
  if (days < 330) return `about ${Math.round(days / 30.4)} months`;
  if (days < 548) return 'about a year';
  return `about ${Math.round(days / 365)} years`;
}

/**
 * The live line under "By when?": what the plan will do with this goal.
 * "Done in about 3 weeks at your pace." / "Needs 35 min a day. You have 20." /
 * "Too soon at any pace. Try a later day." / "Already memorized."
 */
export function paceLine(preview: GoalPreview, today: string): string {
  if (!preview.ok) return preview.refusal;
  const { outlook, neededMinutes, minutes } = preview;
  if (outlook.status === 'met') return 'Already memorized.';
  if (outlook.status === 'aside') return 'Part of it is set aside.';
  if (outlook.status === 'on-track') return outlook.landsOn ? `Done in ${aheadWord(daysUntil(today, outlook.landsOn))} at your pace.` : 'On track.';
  if (outlook.canMeet && neededMinutes > minutes) return `Needs ${neededMinutes} min a day. You have ${minutes}.`;
  if (outlook.landsOn) return `At your pace: ${aheadWord(daysUntil(today, outlook.landsOn))}. Try a later day.`;
  return 'Too soon at any pace. Try a later day.';
}

/** The tone a line is said in: fine, or asking for a change. */
export const paceTone = (preview: GoalPreview): 'emerald' | 'coral' | 'muted' =>
  !preview.ok ? 'coral' : preview.outlook.status === 'on-track' || preview.outlook.status === 'met' ? 'emerald' : preview.outlook.status === 'aside' ? 'muted' : 'coral';

/**
 * The day the add flow starts on: the first preset the plan reaches it by at
 * today's pace (from a preview at the furthest preset), else the furthest.
 */
export function suggestedDays(landsOn: string | null, today: string): number {
  const last = GOAL_PRESETS[GOAL_PRESETS.length - 1].days;
  if (!landsOn) return last;
  const need = daysUntil(today, landsOn);
  return GOAL_PRESETS.find((p) => p.days >= need)?.days ?? last;
}

/**
 * The day "Move the date" starts on: when the plan reaches it at today's pace,
 * rounded up to a whole week from today (at least a week), so Save fixes it in one tap.
 */
export function moveDays(outlook: GoalOutlook, today: string): number {
  const now = Math.max(7, outlook.daysLeft);
  if (!outlook.landsOn) return now;
  const need = daysUntil(today, outlook.landsOn);
  return Math.max(7, Math.ceil(need / 7) * 7);
}

/**
 * The one thing that fixes a goal that is not on track: more minutes when they would meet it; the goal ahead of it
 * when it only waits in the queue (`blockedBy`: more minutes would not help, that goal moved or removed would);
 * else another day.
 */
export type GoalFix = { kind: 'minutes'; minutes: number; /** How many other goals the figure also meets (it is the plan's one needed figure, Q-069). */ shared?: number } | { kind: 'move' } | { kind: 'waits'; id: string; title: string } | null;

export function fixOf(outlook: GoalOutlook, neededMinutes: number, minutes: number, all: readonly GoalOutlook[] = []): GoalFix {
  if (outlook.status !== 'behind' && outlook.status !== 'late') return null;
  const ahead = outlook.blockedBy ? all.find((g) => g.goal.id === outlook.blockedBy) : undefined;
  if (ahead) return { kind: 'waits', id: ahead.goal.id, title: ahead.title };
  if (outlook.canMeet && neededMinutes > minutes) {
    // One needed figure covers every goal more minutes would meet: when there are others, say so, or each goal's sheet
    // seems to ask the same minutes whatever its date.
    const others = all.filter((g) => g.goal.id !== outlook.goal.id && (g.status === 'behind' || g.status === 'late') && g.canMeet && !g.blockedBy).length;
    return others ? { kind: 'minutes', minutes: neededMinutes, shared: others } : { kind: 'minutes', minutes: neededMinutes };
  }
  return { kind: 'move' };
}

/** The one label for taking a minutes figure as the minutes a day, wherever it is offered (Today, Goals, Your plan, setup): "Use 35 min". Always an outline button. */
export const adoptLabel = (minutes: number) => `Use ${minutes} min`;

/** Its label on a button: "Use 35 min", "Move the date", "See that goal". */
export const fixLabel = (fix: Exclude<GoalFix, null>) => (fix.kind === 'minutes' ? adoptLabel(fix.minutes) : fix.kind === 'waits' ? 'See that goal' : 'Move the date');

/** What a fix does, said before it is applied: one short line under the goal. */
export function fixLine(fix: Exclude<GoalFix, null>, minutes: number): string {
  if (fix.kind === 'minutes') return `You have ${minutes} min a day now. ${fix.minutes} meets ${fix.shared ? `this date and ${counted(fix.shared, 'other')}` : 'the date'}.`;
  if (fix.kind === 'waits') return `Comes after ${fix.title}. Move or remove that goal first.`;
  return 'Nothing else changes.';
}

/**
 * "1 March", with the year when it is not this one: a goal's day in words. Day first whatever the phone's region,
 * as the estimates beside it are worded (lib/estimate-words "around 12 Mar"): one line never mixes two orders.
 */
export function goalDay(day: string, today: string): string {
  const [y, m, d] = day.split('-').map(Number);
  const sameYear = day.slice(0, 4) === today.slice(0, 4);
  return new Date(y, m - 1, d, 12).toLocaleDateString('en-GB', sameYear ? { day: 'numeric', month: 'long' } : { day: 'numeric', month: 'long', year: 'numeric' });
}

/** "1 Mar": the same day where there is little room (a list row, a button). */
export function shortDay(day: string, today: string): string {
  const [y, m, d] = day.split('-').map(Number);
  const sameYear = day.slice(0, 4) === today.slice(0, 4);
  return new Date(y, m - 1, d, 12).toLocaleDateString('en-GB', sameYear ? { day: 'numeric', month: 'short' } : { day: 'numeric', month: 'short', year: 'numeric' });
}

/** The goal to name for a task: the first it serves (lib/goals `goalsServed`: the nearest day), as the plan sees it. */
export function goalOfTask(outlooks: readonly GoalOutlook[], served: readonly DatedGoal[]): GoalOutlook | null {
  return served.length ? (outlooks.find((g) => g.goal.id === served[0].id) ?? null) : null;
}

/** A task card's few words for the goal it serves: "For Juz 30". The date and the standing are behind Why. */
export const goalShort = (title: string) => `For ${title}`;

/** The Why sheet's fact for a goal a task serves: "Juz 30 by 1 March". */
export const goalFact = (g: Pick<GoalOutlook, 'title' | 'goal'>, today: string) => `${g.title} by ${goalDay(g.goal.by, today)}`;

/** After a recitation that moved a goal: "Juz 30: 13 of 30 sections"; an amount, whose name is its count: "3 more juz: 1 done". */
export function stepLine(step: Pick<GoalStep, 'title' | 'unit' | 'after'>): string {
  if (/ more /.test(step.title)) return `${step.title}: ${step.after.kept} done`;
  return `${step.title}: ${step.after.kept} of ${step.after.total} ${step.unit === 'juz' ? 'juz' : step.after.total === 1 ? 'section' : 'sections'}`;
}

/**
 * Week ahead: the goals whose own day is in the week ("Juz 30 is due Friday": the reciter's date) and those the plan
 * expects to finish in it ("Al-Mulk finishes around Saturday": the plan's estimate). "Due" and "by" are the reciter's
 * date and "around" the plan's estimate, everywhere. A goal due on the day it lands is said once, as due. `days` are the week's days with their names
 * ("today", "tomorrow", "Friday"), in order; the lines come in that order.
 */
export function weekGoalLines(goals: readonly GoalOutlook[], days: readonly { day: string; name: string }[]): string[] {
  const out: string[] = [];
  for (const { day, name } of days) {
    for (const g of goals) {
      if (g.status === 'met' || g.status === 'aside') continue;
      if (g.goal.by === day) out.push(`${g.title} is due ${name}`);
      else if (g.landsOn === day && g.status !== 'late') out.push(name === 'today' || name === 'tomorrow' ? `${g.title} finishes ${name}` : `${g.title} finishes around ${name}`);
    }
  }
  return out;
}

/** Your plan's row for a goal: how it stands and when the plan reaches it. "On track · around 12 Feb", "Needs more time · around 20 Mar", "3 days past its date". */
export function planGoalValue(g: GoalOutlook, today: string): string {
  if (g.status === 'late') return pastWord(g.daysLeft);
  if (g.status === 'met' || g.status === 'aside' || !g.landsOn) return GOAL_WORD[g.status];
  return `${GOAL_WORD[g.status]} · around ${shortDay(g.landsOn, today)}`;
}

/** A Quran-tab row's words for the goal on exactly that juz or surah: "goal by 1 Mar". Spoken: "Goal, by 1 March". */
export const goalRowWord = (g: Pick<GoalOutlook, 'goal'>, today: string) => `goal by ${shortDay(g.goal.by, today)}`;
export const goalRowSpoken = (g: Pick<GoalOutlook, 'goal'>, today: string) => `Goal, by ${goalDay(g.goal.by, today)}`;

/** A goal sheet's message: the standing, with the status word before it unless the line already begins with it. */
export function sheetMessage(g: GoalOutlook, line: string): string {
  const word = GOAL_WORD[g.status];
  // Set aside says itself ("Part of it is set aside"); a line that begins with the word needs no second one.
  return g.status === 'aside' || line.startsWith(word) ? `${line}.` : `${word}. ${line}.`;
}

/**
 * One line for how a goal stands, under its title: "Done around 3 Dec",
 * "At your pace: 20 Jan", "Its date was 1 Mar. At your pace: 20 Mar", "Met 2 Nov". `day` words a date. No full stop:
 * the caller ends it (`sheetMessage`).
 * With its landing window (lib/plan `finishWindow`) the landing is said as one
 * (lib/estimate-words): "Done in 3–5 weeks", "At your pace: around March–May 2027".
 */
export function standingLine(g: GoalOutlook, day: (key: string) => string, window?: { window: Window; now: number }): string {
  if (g.status === 'met') return `Met ${day(g.goal.met ?? g.goal.by)}`;
  if (g.status === 'aside') return 'Part of it is set aside';
  // On track at the edge of its day (the grace, lib/plan): the landing is said as the day itself, never a window that runs past it.
  const edge = g.status === 'on-track' && !!g.landsOn && g.landsOn >= g.goal.by;
  const said = g.landsOn && window && !edge ? windowWords(window.window, window.now) : null;
  const lower = said ? said.charAt(0).toLowerCase() + said.slice(1) : null;
  if (g.status === 'on-track') return lower ? `Done ${lower}` : g.landsOn ? `Done around ${day(g.landsOn)}` : 'On track';
  const lands = lower ? `At your pace: ${lower}` : g.landsOn ? `At your pace: ${day(g.landsOn)}` : 'Not reached at this pace';
  return g.status === 'late' ? `Its date was ${day(g.goal.by)}. ${lands}` : lands;
}

/** "12 of 30 sections", "1 of 2 juz", "4 of 10 sections" (an amount counts its own unit). */
export function countLine(g: GoalOutlook): string {
  const unit = g.goal.target.unit === 'amount' ? g.goal.target.of : 'sections';
  return `${g.count.kept} of ${g.count.total} ${unit === 'juz' ? 'juz' : g.count.total === 1 ? 'section' : 'sections'}`;
}

/** The You tab's Goals row: the nearest open goal and how it stands ("Juz 30 · On track, 2 other goals"), "All met", or what a goal is. */
export function goalsRowDetail(goals: GoalOutlook[]): string {
  const open = goals.filter((g) => g.status !== 'met');
  if (open.length) return `${open[0].title} · ${GOAL_WORD[open[0].status]}${open.length > 1 ? `, ${open.length - 1} other ${open.length === 2 ? 'goal' : 'goals'}` : ''}`;
  return goals.length ? 'All met' : 'A surah or juz by a date';
}

/** The open goal for exactly this surah or juz, if any (the juz path names it rather than offering a second). */
export function goalFor(goals: GoalOutlook[], unit: 'surah' | 'juz', n: number): GoalOutlook | null {
  return goals.find((g) => g.status !== 'met' && g.goal.target.unit === unit && (g.goal.target as Extract<GoalTarget, { n: number }>).n === n) ?? null;
}

/** Read `?unit=&n=` into a goal to prefill; null when it is not a surah or juz in range. */
export function prefillOf(unit: string | undefined, n: string | undefined): { unit: 'surah' | 'juz'; n: number } | null {
  const k = Number(n);
  if (!Number.isInteger(k) || k < 1) return null;
  if (unit === 'surah' && k <= 114) return { unit: 'surah', n: k };
  if (unit === 'juz' && k <= 30) return { unit: 'juz', n: k };
  return null;
}
