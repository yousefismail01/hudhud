/**
 * What the goal screens say (app/goals, the You row, the juz path), worked out
 * here so the words and the one live figure are tested. Nothing here changes the
 * engine: a goal not yet set is previewed by running the plan's own `planStatus`
 * with it added (or its day moved), exactly as it would stand once saved.
 */
import { type DatedGoal, daysUntil, GOAL_PRESETS, type GoalOutlook, type GoalTarget, GOAL_WORD, addGoal, goalRefusal, moveGoal, type NewGoal } from '@/lib/goals';
import { windowWords } from '@/lib/estimate-words';
import { type Agenda, NO_OUTLOOK, type Outlook, type PlanSettings, planStatus, type Window } from '@/lib/plan';
import type { Snapshot } from '@/lib/snapshot';
import { dayKey, shiftDay } from '@/lib/strength';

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

/** The one thing that fixes a goal that is not on track: more minutes when they would meet it, else another day. */
export type GoalFix = { kind: 'minutes'; minutes: number } | { kind: 'move' } | null;

export function fixOf(outlook: GoalOutlook, neededMinutes: number, minutes: number): GoalFix {
  if (outlook.status !== 'behind' && outlook.status !== 'late') return null;
  if (outlook.canMeet && neededMinutes > minutes) return { kind: 'minutes', minutes: neededMinutes };
  return { kind: 'move' };
}

/** Its label on a button: "Use 35 min a day", "Move the date". */
export const fixLabel = (fix: Exclude<GoalFix, null>) => (fix.kind === 'minutes' ? `Use ${fix.minutes} min a day` : 'Move the date');

/**
 * One line for how a goal stands, under its title: "On track · done about 3 Dec",
 * "Behind · at your pace 20 Jan", "3 days late", "Met 2 Nov". `day` words a date.
 * With its landing window (lib/plan `finishWindow`) the landing is said as one
 * (lib/estimate-words): "Done in 3–5 weeks", "At your pace: around March–May 2027".
 */
export function standingLine(g: GoalOutlook, day: (key: string) => string, window?: { window: Window; now: number }): string {
  if (g.status === 'met') return `Met ${day(g.goal.met ?? g.goal.by)}`;
  if (g.status === 'aside') return 'Set aside. Bring it back to go on.';
  const said = g.landsOn && window ? windowWords(window.window, window.now) : null;
  const lower = said ? said.charAt(0).toLowerCase() + said.slice(1) : null;
  if (g.status === 'on-track') return lower ? `Done ${lower}` : g.landsOn ? `Done about ${day(g.landsOn)}` : 'On track';
  const lands = lower ? `At your pace: ${lower}` : g.landsOn ? `At your pace: ${day(g.landsOn)}` : 'Not reached at this pace';
  return g.status === 'late' ? `Was due ${day(g.goal.by)}. ${lands}` : lands;
}

/** "12 of 30 sections", "1 of 2 juz", "4 of 10 sections" (an amount counts its own unit). */
export function countLine(g: GoalOutlook): string {
  const unit = g.goal.target.unit === 'amount' ? g.goal.target.of : 'sections';
  return `${g.count.kept} of ${g.count.total} ${unit === 'juz' ? 'juz' : g.count.total === 1 ? 'section' : 'sections'}`;
}

/** The You tab's Goals row value: the nearest open goal and how it stands, "All met", or "Set one". */
export function goalsRowDetail(goals: GoalOutlook[]): string {
  const open = goals.filter((g) => g.status !== 'met');
  if (open.length) return `${open[0].title} · ${GOAL_WORD[open[0].status]}`;
  return goals.length ? 'All met' : 'Set one';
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

/** The day `days` from today, as the add flow keeps it. */
export const dayIn = (today: string, days: number) => shiftDay(today, days);
