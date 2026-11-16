/**
 * Why the plan asks for what it asks for, in reasons the UI can phrase and a
 * ready line in the app's voice. Read from the engine's own decisions
 * (`explainPlan`): nothing here re-decides anything. Whole numbers only, and
 * none of the engine's own words.
 */
import { ayahRef, passageOfAyah, passageRange, surahOfAyah, surahRange } from '@/data/quran';
import { mergeRanges, titleOf } from '@/lib/labels';
import {
  type Chosen,
  explainPlan,
  isDueOn,
  type PlanSettings,
  type PlanTrace,
  type PortionEnd,
  type ReviewTier,
  type Slowed,
  type Task,
} from '@/lib/plan';
import type { Snapshot } from '@/lib/snapshot';
import { AyahState, calendarDaysBetween, confidenceOf } from '@/lib/strength';

export type HeldWord = 'newly learned' | 'needs repair' | 'steady' | 'firm' | 'settled';
export type ConfidenceWord = 'solid' | 'shaky' | 'slipping';

const HELD: Record<ReviewTier, HeldWord> = {
  recent: 'newly learned',
  repair: 'needs repair',
  standard: 'steady',
  firm: 'firm',
  settled: 'settled',
};
const CONFIDENCE: Record<'solid' | 'shaky' | 'weak', ConfidenceWord> = { solid: 'solid', shaky: 'shaky', weak: 'slipping' };

export type PassageWhy = {
  passage: number;
  /** "Al-Baqara 142–147" */
  title: string;
  /** Calendar days since it was last recited; null if never since it was added. */
  lastRecitedDays: number | null;
  /** Days between its reviews, as it is held now. */
  comesRoundDays: number;
  held: HeldWord;
  /** Calendar days past its due day (0 when due today or not yet due). */
  overdueDays: number;
  /** Calendar days until it is due (0 when due). */
  dueInDays: number;
  confidence: ConfidenceWord;
  /** Old review only: due now, beside a due one in the same surah and at least half way to due, or early to spread the load. */
  chosen: Chosen | null;
};

/** A run of adjoining passages: one piece of the task. */
export type Piece = { title: string; passages: number[] };

export type Why =
  | {
      kind: 'old';
      summary: string;
      passages: PassageWhy[];
      /** Separate pieces when the passages do not all adjoin, each listed. */
      pieces: Piece[];
      /** Whole minutes this task takes, and the day's minutes for older review at the reciter's pace. */
      minutes: number;
      dayMinutes: number;
    }
  | { kind: 'recent'; summary: string; passages: PassageWhy[]; recentDays: number }
  | {
      kind: 'new';
      summary: string;
      /** "Al-Waaqia 9": the ayah it carries on from, or null when it begins a surah or a fresh place. */
      continuesFrom: string | null;
      /** Where it begins: "Al-Hadid" or "Al-Waaqia 10". */
      begins: string;
      minutes: number;
      end: PortionEnd | null;
      relearning: boolean;
      slowed: Slowed;
      /** Whole percent of what is memorized that needs repair. */
      repairPercent: number;
    }
  | { kind: 'rescue'; summary: string; passage: PassageWhy };

const RECENT_DAYS = 14;

function passagesOf(task: Task): number[] {
  const out = new Set<number>();
  for (const { start, end } of task.ranges) for (let p = passageOfAyah(start); p <= passageOfAyah(end); p++) out.add(p);
  return [...out].sort((a, b) => a - b);
}

const same = (a: Task, b: Task) => a.kind === b.kind && JSON.stringify(a.ranges) === JSON.stringify(b.ranges);
const surahOfPassage = (p: number) => surahOfAyah(passageRange(p).start).n;

function daysAgo(days: number | null): string {
  if (days === null) return 'not recited since you added it';
  if (days === 0) return 'today';
  if (days === 1) return 'yesterday';
  return `${days} days ago`;
}

function span(lo: number, hi: number): string {
  return lo === hi ? `${lo}` : `${lo} to ${hi}`;
}

function minutesWord(minutes: number): string {
  const m = Math.max(1, Math.round(minutes));
  return m === 1 ? '1 minute' : `${m} minutes`;
}

const capitalise = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/**
 * Reasons for one of today's tasks. Pass today's plan as `today` when tasks are
 * already done, so the reasons are read from the same rebuild the store makes.
 * A completed task is explained as things stand now, after its recitation.
 */
export function whyOf(task: Task, snapshot: Snapshot, settings: PlanSettings, now: number, today: Task[] = []): Why {
  const { tasks, trace, outlook } = explainPlan(snapshot, settings, now, today);
  // The trace speaks for the task only when it is the engine's own pending decision.
  const live = !task.done && tasks.some((t) => !t.done && same(t, task));
  const traced: PlanTrace | null = live ? trace : null;
  const numbers = passagesOf(task);
  const inTask = new Set(numbers);

  const passageWhy = (p: number): PassageWhy => {
    const o = outlook.get(p);
    const range = passageRange(p);
    if (!o) {
      return {
        passage: p,
        title: titleOf(range),
        lastRecitedDays: null,
        comesRoundDays: 1,
        held: 'newly learned',
        overdueDays: 0,
        dueInDays: 0,
        confidence: 'slipping',
        chosen: null,
      };
    }
    const due = isDueOn(o.dueDay, now);
    const overdue = o.dueAt && due ? calendarDaysBetween(o.dueAt, now) : 0;
    let chosen: Chosen | null = null;
    if (task.kind === 'old') {
      chosen = traced?.old?.chosen.get(p) ?? null;
      if (!chosen) {
        const besideDue = [p - 1, p + 1].some((n) => inTask.has(n) && surahOfPassage(n) === surahOfPassage(p));
        chosen = due ? 'due' : besideDue && o.dueness >= 0.5 ? 'neighbour' : 'early';
      }
    }
    return {
      passage: p,
      title: titleOf(range),
      lastRecitedDays: o.recordedAt ? calendarDaysBetween(o.recordedAt, now) : null,
      comesRoundDays: o.intervalDays,
      held: HELD[o.tier],
      overdueDays: Math.max(0, overdue),
      dueInDays: due || !o.dueDay ? 0 : Math.max(0, calendarDaysBetween(now, o.dueAt)),
      confidence: CONFIDENCE[confidenceOf(o.strength)],
      chosen,
    };
  };

  if (task.kind === 'old') {
    const passages = numbers.map(passageWhy);
    // Pieces are the stretches that run on without a gap; a task of several is several places in the mushaf.
    const pieces: Piece[] = mergeRanges(numbers.map(passageRange)).map((run) => ({
      title: titleOf(run),
      passages: numbers.filter((p) => passageRange(p).start >= run.start && passageRange(p).end <= run.end),
    }));
    const known = passages.map((p) => p.lastRecitedDays).filter((d): d is number => d !== null);
    const every = passages.map((p) => p.comesRoundDays);
    const one = passages.length === 1;
    const lines: string[] = [];
    const [lo, hi] = [Math.min(...known), Math.max(...known)];
    if (known.length) lines.push(`Last recited ${lo === hi ? daysAgo(lo) : `${lo} to ${hi} days ago`}.`);
    else lines.push('Not recited since you added it.');
    lines.push(`${one ? 'This comes' : 'These come'} round about every ${span(Math.min(...every), Math.max(...every))} days.`);
    const company = passages.some((p) => p.chosen === 'neighbour' || p.chosen === 'early');
    if (pieces.length > 1) {
      const each = company ? 'each due now or beside one that is' : 'each due now';
      const named = pieces.length <= 4 ? pieces.map((p) => p.title).join('; ') : `${pieces.slice(0, 3).map((p) => p.title).join('; ')} and ${pieces.length - 3} more`;
      lines.push(`${pieces.length} separate pieces, ${each}: ${named}.`);
    } else if (company && !one) {
      lines.push('The sections beside it were nearly due, so they come along.');
    }
    const minutes = Math.round(task.minutes ?? 0);
    const dayMinutes = Math.round(traced?.old?.limit ?? task.minutes ?? 0);
    lines.push(`About ${minutesWord(minutes)} at your pace.`);
    return { kind: 'old', summary: lines.join(' '), passages, pieces, minutes, dayMinutes };
  }

  if (task.kind === 'recent') {
    return {
      kind: 'recent',
      summary: 'You memorized this in the last two weeks, so it is recited daily for now.',
      passages: numbers.map(passageWhy),
      recentDays: RECENT_DAYS,
    };
  }

  if (task.kind === 'new') {
    const first = task.ranges[0]?.start ?? 1;
    const ref = ayahRef(first);
    const before = first - 1;
    const carries =
      first > surahRange(ref.surah.n).start && before >= 1 && snapshot.state[before] === AyahState.Memorized && !task.done;
    const continuesFrom = carries ? `${ayahRef(before).surah.en} ${ayahRef(before).ayah}` : null;
    const begins = ref.ayah === 1 ? ref.surah.en : `${ref.surah.en} ${ref.ayah}`;
    const end = traced?.new?.end ?? null;
    const relearning = traced?.new?.relearning ?? task.subtitle.startsWith('Relearn');
    const slowed = traced?.slowed ?? 'none';
    const repairPercent = Math.round((traced?.weakShare ?? 0) * 100);
    const minutes = Math.round(task.minutes ?? 0);
    const ending: Record<PortionEnd, string> = {
      section: 'ending where the section ends',
      reach: 'ending at the ayah that fills the time',
      surah: 'finishing the surah',
      rest: 'all that is left to learn',
    };
    const parts = [
      relearning ? 'What slipped comes back first.' : '',
      continuesFrom ? `Continues from ${continuesFrom}.` : `Begins ${begins}.`,
      `About ${minutesWord(minutes)} at your pace${end ? `, ${ending[end]}` : ''}.`,
      slowed === 'halved' ? `Shorter for now, while ${repairPercent}% of what you know needs repair.` : '',
    ];
    return {
      kind: 'new',
      summary: parts.filter(Boolean).join(' '),
      continuesFrom,
      begins,
      minutes,
      end,
      relearning,
      slowed,
      repairPercent,
    };
  }

  const passage = passageWhy(numbers[0]);
  return {
    kind: 'rescue',
    summary: `${capitalise(passage.confidence)}, last recited ${daysAgo(passage.lastRecitedDays)}. A short review now keeps it from fading.`,
    passage,
  };
}
