/**
 * Why the plan asks for what it asks for, in reasons the UI can phrase and a
 * ready line in the app's voice. Read from the engine's own decisions
 * (`explainPlan`): nothing here re-decides anything. Whole numbers only, and
 * none of the engine's own words.
 *
 * Every reason has a `short` (at most SHORT_WORDS words, for the card) and a
 * `summary` (one sentence of at most SUMMARY_WORDS words, for the sheet's
 * first line). Everything else the "Why?" sheet shows is in the structured fields.
 */
import { type AyahRange, ayahRef, passageOfAyah, passageRange, surahRange } from '@/data/quran';
import { assignedIn } from '@/lib/assigned';
import { intersect, sameCover, union } from '@/lib/coverage';
import { goalDay, goalShort } from '@/lib/goal-words';
import { goalsServed, goalTitle } from '@/lib/goals';
import { mergeRanges, titleOf, titleOfRanges } from '@/lib/labels';
import {
  type Agenda,
  type Chosen,
  explainPlan,
  isDueOn,
  NO_AGENDA,
  type PieceJoin,
  type PlanSettings,
  type PlanTrace,
  type PortionEnd,
  RECENT_DAYS,
  type ReturnReason,
  type ReviewTier,
  rowFirst,
  SHORTEST_SETTLE_GAP,
  SKIP_FLAG_AFTER,
  type Slowed,
  type Task,
  type TaskPiece,
} from '@/lib/plan';
import type { Snapshot } from '@/lib/snapshot';
import { AyahState, calendarDaysBetween, confidenceOf, dayKey, FIRM_GAP_DAYS } from '@/lib/strength';

export const SHORT_WORDS = 4;
export const SUMMARY_WORDS = 12;

export type HeldWord = 'newly learned' | 'needs repair' | 'steady' | 'firm' | 'settled' | 'by heart';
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
  /** "Al-Baqarah 142–147": what of the passage the task reads (`read`), else the passage. */
  title: string;
  /** What of the passage the task reads, when not all of it: the title names that, never the whole passage. */
  read?: AyahRange[];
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
  /** Old review only: next in the walk, pulled forward as overdue, or back early from being set aside. */
  chosen: Chosen | null;
};

/** One piece of the task, as the engine built it. */
export type Piece = {
  title: string;
  passages: number[];
  /** 'run' is the walk; the others were pulled forward. */
  role: TaskPiece['role'];
  /** For 'returned': why it came back early. */
  reason: ReturnReason | null;
};

/** Flags shared by every kind. */
type Common = {
  summary: string;
  /** At most four words, for the card. */
  short: string;
  /** Consecutive active days this kind was skipped before today; flagged from SKIP_FLAG_AFTER. */
  skippedTimes: number;
  /**
   * A class's assignment is in this task (lib/assigned): what of it is assigned (old review: the
   * pieces' titles; new work: the task's own lines, so empty), and the class's name when it was
   * already known. Absent when nothing in the task is assigned.
   */
  assigned?: { titles: string[]; className: string | null };
};

export type Why = Common &
  (
    | {
        kind: 'old';
        passages: PassageWhy[];
        /** The run, then any pieces pulled forward. */
        pieces: Piece[];
        /** "Al-Hashr 10": where the last recited review ended, when today's continues from it. */
        continuesFrom: string | null;
        /** "An-Naba 1": where today's run begins, when it is not the very next ayah (resting, set-aside or unlearned material between). */
        picksUpAt: string | null;
        /** Today's run begins a new round from the start of what is memorized. */
        newRound: boolean;
        /** Today's run reaches the end of what is memorized and goes on from the start. */
        wrapsToday: boolean;
        /** Whole minutes of the task pulled forward rather than walked. */
        pulledMinutes: number;
        /** "Al-Baqarah 150–152": the rest of a passage divided today, which comes next time. */
        restNextTime: string | null;
        /** Passages inside the run it stepped over, resting or set aside. */
        stepsOver: string[];
        /** Pieces pulled forward because they have waited past their time, with whole days waited. */
        overdue: { title: string; waitedDays: number }[];
        /** Set-aside material back early, and why. */
        returnedEarly: { title: string; reason: ReturnReason }[];
        /** Slipping material read with the stretch it runs on from, rather than as a rescue of its own. */
        slipping: string[];
        /** Material known by heart, here for its yearly check (lib/heart). */
        checks: string[];
        /** Whole minutes this task takes, and the day's minutes for older review at the reciter's pace. */
        minutes: number;
        dayMinutes: number;
      }
    | { kind: 'recent'; passages: PassageWhy[]; recentDays: number }
    | {
        kind: 'new';
        /** "Al-Waqi'ah 9": the ayah it carries on from, or null when it begins a surah or a fresh place. */
        continuesFrom: string | null;
        /** Where it begins: "Al-Hadid" or "Al-Waqi'ah 10". */
        begins: string;
        minutes: number;
        end: PortionEnd | null;
        /** Material once known and marked forgotten, being learned again. */
        relearning: boolean;
        /** Lines tried before and not learned: new lines, tried again (never "relearning"). */
        retrying: boolean;
        /** The reciter's dated goals these lines advance (lib/goals `goalsServed`), the nearest day first: the first is the one the order is serving. `by` is the day in words. */
        goals: { id: string; title: string; by: string }[];
        slowed: Slowed;
        /** Whole percent of what is memorized that needs repair. */
        repairPercent: number;
      }
    | { kind: 'rescue'; passage: PassageWhy }
  ) & {
    /** New work only: one day's part of a long ayah, as "day `index` of `of`". */
    part?: { index: number; of: number };
  };

/** Neighbouring passages of one surah that read alike, listed once (see `groupPassages`). */
export type PassageGroup = PassageWhy & {
  passages: number[];
  /** The longest of their intervals ("every 9–11 days"); equal to `comesRoundDays` for one passage. */
  comesRoundMax: number;
};

/**
 * The passages of a reason as the sheet lists them: neighbours in one surah
 * last recited the same day, held and recited alike, are one row named as
 * the stretch they make ("Al-Mulk", not "Al-Mulk 1–14" and "Al-Mulk 15–30"),
 * as much of it as the task reads ("Al-Mulk 6–30", never "Al-Mulk" then).
 * Their intervals differ by a day or two by design, so the row gives the span.
 */
export function groupPassages(list: PassageWhy[]): PassageGroup[] {
  const out: PassageGroup[] = [];
  for (const p of list) {
    const last = out[out.length - 1];
    const prev = last?.passages[last.passages.length - 1];
    const alike =
      last &&
      prev === p.passage - 1 &&
      ayahRef(passageRange(prev).start).surah.n === ayahRef(passageRange(p.passage).start).surah.n &&
      last.lastRecitedDays === p.lastRecitedDays &&
      last.held === p.held &&
      last.confidence === p.confidence &&
      last.chosen === p.chosen &&
      (last.overdueDays > 0) === (p.overdueDays > 0) &&
      (last.dueInDays > 0) === (p.dueInDays > 0);
    if (!alike) {
      out.push({ ...p, passages: [p.passage], comesRoundMax: p.comesRoundDays });
      continue;
    }
    last.passages.push(p.passage);
    const read = union(last.read ?? [passageRange(last.passages[0])], p.read ?? [passageRange(p.passage)]);
    if (last.read || p.read) last.read = read;
    last.title = titleOfRanges(read);
    last.comesRoundDays = Math.min(last.comesRoundDays, p.comesRoundDays);
    last.comesRoundMax = Math.max(last.comesRoundMax, p.comesRoundDays);
    last.overdueDays = Math.max(last.overdueDays, p.overdueDays);
    last.dueInDays = Math.min(last.dueInDays, p.dueInDays);
  }
  return out;
}

/** Why a passage's interval is what it is, by how it is held: the spacing rule's own words (lib/strength). */
const HELD_REASON: Record<HeldWord, string> = {
  'newly learned': 'newly learned, so daily',
  'needs repair': 'slipping, so sooner',
  steady: 'steady',
  firm: `held solid ${FIRM_GAP_DAYS}+ days apart`,
  settled: `held solid twice, ${FIRM_GAP_DAYS}+ and ${SHORTEST_SETTLE_GAP}+ days apart`,
  'by heart': 'known by heart',
};

/**
 * When a passage of today's review comes back once it is recited, and why, in
 * one line for the Why? sheet: "Back in 12 days: held solid twice, 5+ and 12+
 * days apart". The interval is as it is held now (`comesRoundDays`, the plan's
 * own, from `passageOutlook`); a group gives its span ("9–11").
 */
export function backLine(p: Pick<PassageWhy, 'held' | 'comesRoundDays'> & { comesRoundMax?: number }): string {
  if (p.held === 'by heart') return 'Back in about a year: known by heart';
  if (p.held === 'newly learned') return 'Back tomorrow: newly learned, so daily';
  const days = p.comesRoundMax && p.comesRoundMax > p.comesRoundDays ? `${p.comesRoundDays}–${p.comesRoundMax} days` : p.comesRoundDays === 1 ? '1 day' : `${p.comesRoundDays} days`;
  return `Back in ${days}: ${HELD_REASON[p.held]}`;
}

/**
 * The task's passages in the order they are recited: an old review in its reading order (its pieces as its title
 * names them: a round that wraps, then what comes before it), so the sheet's rows follow "Picks up at …"; anything
 * else in mushaf order.
 */
function passagesOf(task: Task): number[] {
  const out = new Set<number>();
  const read = task.kind === 'old' && task.pieces?.length;
  const ranges = read ? task.pieces!.flatMap((piece) => piece.ranges) : task.ranges;
  for (const { start, end } of ranges) for (let p = passageOfAyah(start); p <= passageOfAyah(end); p++) out.add(p);
  // Pieces that miss a range of the task (never expected) still list every passage, after the rest.
  if (read) for (const { start, end } of task.ranges) for (let p = passageOfAyah(start); p <= passageOfAyah(end); p++) out.add(p);
  return read ? [...out] : [...out].sort((a, b) => a - b);
}

const same = (a: Task, b: Task) => a.kind === b.kind && JSON.stringify(a.ranges) === JSON.stringify(b.ranges);

function daysAgo(days: number | null): string {
  if (days === null) return 'not recited yet';
  if (days === 0) return 'today';
  if (days === 1) return 'yesterday';
  return `${days} days ago`;
}

const refOf = (id: number) => `${ayahRef(id).surah.en} ${ayahRef(id).ayah}`;
const surahWord = (id: number) => ayahRef(id).surah.en;

const RETURN_WORDS: Record<ReturnReason, string> = {
  weak: 'it was slipping',
  overdue: 'it waited too long',
  time: 'its time was up',
  goal: 'nothing else is left',
  'brought-back': 'you brought it back',
};

/**
 * Reasons for one of today's tasks. Pass today's plan as `today` when tasks are
 * already done, and the agenda the store planned with, so the reasons are read
 * from the same rebuild the store makes. A completed task is explained as
 * things stand now, after its recitation.
 */
export function whyOf(
  task: Task,
  snapshot: Snapshot,
  settings: PlanSettings,
  now: number,
  today: Task[] = [],
  agenda: Agenda = NO_AGENDA,
): Why {
  const why = withAssigned(reasonsOf(task, snapshot, settings, now, today, agenda), task, agenda);
  // An extra, and the floor where it overrode a setting, say so first: in a few words.
  // The page already says Extra: no second label saying the same.
  if (task.extra) return { ...why, summary: 'An extra, beyond today’s plan.', short: '' };
  if (task.floor) return { ...why, summary: 'Yesterday’s lines are always reviewed, even on new-only days.', short: 'Yesterday’s lines' };
  if (task.repairFirst) return { ...why, summary: 'Slipping parts come first, even on New first.', short: 'Repair comes first' };
  return why;
}

/** What a class's teacher set, said beside the task's own reason; it is the reason itself where the task has no other to give first. */
function withAssigned(why: Why, task: Task, agenda: Agenda): Why {
  if (!task.assigned) return why;
  const pieces = task.kind === 'old' ? (task.pieces ?? []) : [];
  const parts = pieces.flatMap((p) => [...(p.role === 'assigned' ? [p.ranges] : []), ...(p.joined ?? []).filter((j) => j.role === 'assigned').map((j) => j.ranges)]);
  const entry = assignedIn(agenda.assigned, task.kind === 'new' ? 'memorize' : 'review', parts.length ? parts.flat() : task.ranges);
  const className = entry?.className ?? null;
  const assigned = { titles: parts.map((ranges) => titleOfRanges(ranges)), className };
  const by = className ? `Assigned in ${className}.` : 'Assigned by your teacher.';
  // New work: skipped days, a long ayah's day, relearning and trying again are said first; else this is why.
  if (why.kind === 'new') {
    const first = why.skippedTimes >= SKIP_FLAG_AFTER || !!why.part || why.relearning || why.retrying;
    return first ? { ...why, assigned } : { ...why, assigned, summary: by, short: 'Assigned' };
  }
  // Old review: the walk's own reason stands; a day that is only the assigned piece says so.
  if (why.kind === 'old' && !pieces.some((p) => p.role === 'run') && pieces.every((p) => p.role === 'assigned') && why.skippedTimes < SKIP_FLAG_AFTER) {
    return { ...why, assigned, summary: by, short: 'Assigned' };
  }
  return { ...why, assigned };
}

function reasonsOf(task: Task, snapshot: Snapshot, settings: PlanSettings, now: number, today: Task[], agenda: Agenda): Why {
  const { tasks, trace, outlook, parts } = explainPlan(snapshot, settings, now, today, agenda);
  // The trace speaks for the task only when it is the engine's own pending decision (never an extra's).
  const live = !task.done && !task.extra && tasks.some((t) => !t.done && same(t, task));
  const traced: PlanTrace | null = live ? trace : null;
  const numbers = passagesOf(task);
  const skippedTimes = task.skippedTimes ?? 0;
  const skipFlag = skippedTimes >= SKIP_FLAG_AFTER;
  const skipLine = `Skipped on your last ${skippedTimes} days, so it is here again.`;
  const skipShort = `Skipped ${skippedTimes} times`;

  const passageWhy = (p: number): PassageWhy => {
    // A passage surveyed by stretches (E8) is explained by the stretch the task reads that speaks for it first (`rowFirst`:
    // one needing attention, else the one that comes back first): its own tier, interval and last recitation, never the
    // passage's other stretches'.
    const rows = parts?.get(p);
    const read = rows?.filter((r) => task.ranges.some((x) => x.start <= r.range.end && r.range.start <= x.end));
    const o = read?.length ? read.reduce((a, b) => (rowFirst(b, a, now) ? b : a)) : outlook.get(p);
    const range = passageRange(p);
    // What of it the task reads names the row: a bare surah name means all of it (lib/labels).
    const whole = task.ranges.some((x) => x.start <= range.start && range.end <= x.end);
    const covered = whole ? null : intersect(task.ranges, [range]);
    const part = covered?.length && !sameCover(covered, [range]) ? { read: covered } : {};
    const title = part.read ? titleOfRanges(part.read) : titleOf(range);
    if (!o) {
      return {
        passage: p,
        title,
        ...part,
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
      const within = (ranges: TaskPiece['ranges']) => ranges.some((r) => passageOfAyah(r.start) <= p && passageOfAyah(r.end) >= p);
      const piece = task.pieces?.find((x) => within(x.ranges));
      const join = piece?.joined?.find((j) => within(j.ranges));
      chosen = traced?.old?.chosen.get(p) ?? join?.role ?? (piece && piece.role !== 'run' ? piece.role : 'walk');
    }
    return {
      passage: p,
      title,
      ...part,
      lastRecitedDays: o.recordedAt ? calendarDaysBetween(o.recordedAt, now) : null,
      comesRoundDays: o.intervalDays,
      held: o.byHeart ? 'by heart' : HELD[o.tier],
      overdueDays: Math.max(0, overdue),
      dueInDays: due || !o.dueDay ? 0 : Math.max(0, calendarDaysBetween(now, o.dueAt)),
      confidence: CONFIDENCE[confidenceOf(o.strength)],
      chosen,
    };
  };

  if (task.kind === 'old') {
    const passages = numbers.map(passageWhy);
    const builtPieces: TaskPiece[] = task.pieces ?? [
      { role: 'run', title: task.title, ranges: mergeRanges(task.ranges), minutes: task.minutes ?? 0 },
    ];
    const pieces: Piece[] = builtPieces.map((piece) => ({
      title: piece.title,
      passages: numbers.filter((p) => piece.ranges.some((r) => passageOfAyah(r.start) <= p && passageOfAyah(r.end) >= p)),
      role: piece.role,
      reason: piece.reason ?? null,
    }));
    const run = builtPieces.find((p) => p.role === 'run') ?? null;
    // Where the walk's own part of the run begins: what was joined to it (late, back early, slipping) may come first.
    const ownStart = (() => {
      if (!run) return null;
      const joined = (run.joined ?? []).flatMap((j) => j.ranges);
      for (const r of run.ranges) for (let id = r.start; id <= r.end; id++) if (!joined.some((j) => j.start <= id && id <= j.end)) return id;
      return null;
    })();
    const begin = traced?.old?.begin ?? ownStart;
    // Where the last recited review stopped is the saved walk position, not the ayah before today's start:
    // the walk may have stepped over resting, set-aside or unlearned material, or begun a new round. Once the task is
    // recited the saved position has moved on past it, and the task does not keep where it stood before: nothing is said.
    const from = traced ? traced.old?.from ?? null : task.done ? null : agenda.walk;
    // The run may begin a little before where it stood, in the same passage: the ayahs it passed there (E43). Not a new round.
    const newRound = traced?.old ? Boolean(run && traced.old.restarted) : Boolean(run && begin && from && begin < from && passageOfAyah(begin) !== passageOfAyah(from));
    const continuesFrom = run && begin && from && from > 1 && !newRound ? refOf(from - 1) : null;
    const picksUpAt = run && begin && from && !newRound && begin > from ? refOf(begin) : null;
    const wrapsToday = Boolean(traced?.old?.wrapped);
    const pulledMinutes = Math.round(traced?.old?.pulledMinutes ?? builtPieces.filter((p) => p.role !== 'run').reduce((m, p) => m + p.minutes, 0));
    let restNextTime: string | null = null;
    if (run?.continues) {
      const last = run.ranges[run.ranges.length - 1].end;
      const { end } = passageRange(passageOfAyah(last));
      if (end > last) restNextTime = titleOf({ start: last + 1, end });
    }
    const stepsOver = (traced?.old?.stepped ?? []).map((p) => titleOf(passageRange(p)));
    const waitedIn = (ranges: TaskPiece['ranges']) =>
      Math.max(0, ...ranges.flatMap((r) => [r.start, r.end]).map((id) => (snapshot.reviewedAt[id] ? calendarDaysBetween(snapshot.reviewedAt[id], now) : 0)));
    // A piece that runs on from another is one piece; what in it was late, back early or slipping is in its `joined`.
    const joinedOf = (role: PieceJoin['role']) => builtPieces.flatMap((p) => (p.joined ?? []).filter((j) => j.role === role));
    const overdue = [
      ...builtPieces.filter((p) => p.role === 'overdue').map((p) => ({ title: p.title, waitedDays: waitedIn(p.ranges) })),
      ...joinedOf('overdue').map((j) => ({ title: titleOfRanges(j.ranges), waitedDays: waitedIn(j.ranges) })),
    ];
    const returnedEarly = [
      ...builtPieces.filter((p) => p.role === 'returned').map((p) => ({ title: p.title, reason: p.reason ?? ('weak' as const) })),
      ...joinedOf('returned').map((j) => ({ title: titleOfRanges(j.ranges), reason: j.reason ?? ('weak' as const) })),
    ];
    const slipping = joinedOf('rescue').map((j) => titleOfRanges(j.ranges));
    const checks = [...builtPieces.filter((p) => p.role === 'check').map((p) => p.title), ...joinedOf('check').map((j) => titleOfRanges(j.ranges))];
    let summary: string;
    let short: string;
    if (skipFlag) {
      summary = skipLine;
      short = skipShort;
    } else if (checks.length) {
      // Once a year, so it is what the day is about.
      summary = `${checks[0]} is known by heart: its yearly check.`;
      short = 'Yearly check';
    } else if (returnedEarly.length) {
      summary = `Back from set aside: ${RETURN_WORDS[returnedEarly[0].reason]}.`;
      short = 'Back from set aside';
    } else if (!run && overdue.length) {
      // The figure is the days since it was last recited, never a count of days late.
      summary = `Brought forward. Last recited ${overdue[0].waitedDays} days ago.`;
      short = 'Brought forward';
    } else if (run && begin && from) {
      // One clause for where it begins; a second only for material brought forward.
      const lead = newRound ? `New round from ${refOf(begin)}` : picksUpAt ? `Picks up at ${picksUpAt}` : `Continues after ${continuesFrom}`;
      const tail = overdue.length ? ', plus sections brought forward.' : newRound ? ', after a full round.' : picksUpAt ? ', next due after your last stop.' : ', where your last review stopped.';
      summary = `${lead}${tail}`;
      short = newRound ? 'Starts a new round' : `Continues ${surahWord(begin)}`;
    } else {
      summary = overdue.length ? 'Sections due or overdue for review.' : 'Sections due for review.';
      // Nothing to add to the page's own name ("Old review"): no words rather than the same ones again.
      short = '';
    }
    const minutes = Math.round(task.minutes ?? 0);
    const dayMinutes = Math.round(traced?.old?.limit ?? task.minutes ?? 0);
    return {
      kind: 'old',
      summary,
      short,
      skippedTimes,
      passages,
      pieces,
      continuesFrom,
      picksUpAt,
      newRound,
      wrapsToday,
      pulledMinutes,
      restNextTime,
      stepsOver,
      overdue,
      returnedEarly,
      slipping,
      checks,
      minutes,
      dayMinutes,
    };
  }

  if (task.kind === 'recent') {
    return {
      kind: 'recent',
      summary: skipFlag ? skipLine : 'Learned this month: daily at first, then every few days.',
      short: skipFlag ? skipShort : '',
      skippedTimes,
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
    const continuesFrom = carries ? refOf(before) : null;
    const begins = ref.ayah === 1 ? ref.surah.en : `${ref.surah.en} ${ref.ayah}`;
    const end = traced?.new?.end ?? null;
    const relearning = task.relearn === true || (traced?.new?.relearning ?? task.subtitle.startsWith('Relearn'));
    const retrying = !relearning && (task.retry === true || traced?.new?.retry === true);
    const slowed = traced?.slowed ?? (task.slowed === 'halved' ? 'halved' : 'none');
    const repairPercent = Math.round((traced?.weakShare ?? 0) * 100);
    const minutes = Math.round(task.minutes ?? 0);
    const today = dayKey(now);
    const served = goalsServed(agenda.goals, task);
    const goals = served.map((g) => ({ id: g.id, title: goalTitle(g.target), by: goalDay(g.by, today) }));
    const amount = served[0]?.target.unit === 'amount';
    let summary: string;
    let short: string;
    if (skipFlag) {
      summary = skipLine;
      short = skipShort;
    } else if (task.part) {
      summary = `One long ayah, learned over ${task.part.of} days; this is day ${task.part.index}.`;
      short = `Long ayah, day ${task.part.index}`;
    } else if (relearning) {
      summary = `You knew this before; relearning goes faster than new.`;
      short = 'Once known, relearning';
    } else if (retrying) {
      summary = 'Not learned last time, so it comes first again.';
      short = 'Trying again';
    } else if (goals.length) {
      // The reason these lines and not others: a goal's material comes first. Said even when it is on track.
      summary = amount ? `Counts toward ${goals[0].title} by ${goals[0].by}.` : `Part of your goal, ${goals[0].title} by ${goals[0].by}.`;
      short = goalShort(goals[0].title);
    } else if (slowed === 'halved') {
      summary = `Halved while ${repairPercent}% of what you know needs repair.`;
      short = 'Halved for repair';
    } else if (continuesFrom) {
      summary = `Continues from ${continuesFrom}.`;
      short = `Continues ${ref.surah.en}`;
    } else {
      summary = `Begins ${begins}.`;
      short = `Begins ${ref.surah.en}`;
    }
    return {
      kind: 'new',
      summary,
      short,
      skippedTimes,
      continuesFrom,
      begins,
      minutes,
      end,
      relearning,
      retrying,
      goals,
      slowed,
      repairPercent,
      ...(task.part ? { part: { index: task.part.index, of: task.part.of } } : {}),
    };
  }

  const passage = passageWhy(numbers[0] ?? 1);
  return {
    kind: 'rescue',
    summary: skipFlag ? skipLine : `Slipping; last recited ${daysAgo(passage.lastRecitedDays)}.`,
    short: skipFlag ? skipShort : '',
    skippedTimes,
    passage,
  };
}

/** The sheet's title, said for the task: "Why this review?", "Why this memorization?". */
export function whyTitle(task: Pick<Task, 'kind' | 'relearn' | 'extra' | 'logged'>): string {
  if (task.kind === 'rescue') return 'Why this rescue?';
  if (task.kind === 'new') return task.relearn ? 'Why this relearning?' : 'Why this memorization?';
  return 'Why this review?';
}

/**
 * Why one section is in a review, from the engine's own choice for it (`PassageWhy.chosen`), in words that claim
 * no more than the engine decided. "Brought forward" is the engine pulling a section ahead of the round: because
 * it needs repair, because it is past its due day, or because the round would reach it too late. Null when the
 * engine gave no reason for the section (a reason is never made up).
 */
export function rowReason(p: Pick<PassageWhy, 'chosen' | 'held' | 'overdueDays' | 'comesRoundDays'>, kind: Task['kind']): string | null {
  if (kind === 'recent') return p.held === 'newly learned' ? 'Newly learned: reviewed daily' : `Reviewed every ${p.comesRoundDays} days for now`;
  switch (p.chosen) {
    case 'walk':
      return 'Next in your review round';
    case 'overdue':
      return p.held === 'needs repair' ? 'Brought forward: it needs repair' : p.overdueDays > 0 ? 'Brought forward: it is past due' : 'Brought forward: the round would reach it too late';
    case 'returned':
      return 'Back from set aside';
    case 'rescue':
      return 'Slipping, read with the stretch beside it';
    case 'check':
      return 'Known by heart: its yearly check';
    case 'assigned':
      return 'Assigned by your teacher';
    default:
      return null;
  }
}

const agoWord = (n: number) => (n === 0 ? 'today' : n === 1 ? 'yesterday' : `${n} days ago`);

/**
 * When a section was last recited and how it stands against its due day: two facts, each what the engine
 * recorded. "Recited 17 days ago" is the days since its last recitation; "due 3 days ago" is the days past its
 * due day (its interval), which is not the same as late: a section is late only past its deadline. Sections
 * listed as one row (`passages`) need not share a due day, so the row says "past due" without a figure.
 */
export function rowTiming(p: Pick<PassageWhy, 'lastRecitedDays' | 'overdueDays' | 'dueInDays' | 'held'> & { passages?: number[] }): string {
  const recited = p.lastRecitedDays === null ? 'Not recited here yet' : `Recited ${agoWord(p.lastRecitedDays)}`;
  if (p.held === 'by heart') return `${recited} · checked once a year`;
  const several = (p.passages?.length ?? 1) > 1;
  // Several sections in one row need not share a due day (the row holds the largest days past due and the smallest days until due): only "past due" can be said of it, and otherwise nothing.
  if (several) return p.overdueDays > 0 ? `${recited} · past due` : recited;
  const due = p.overdueDays > 0 ? `due ${agoWord(p.overdueDays)}` : p.dueInDays > 0 ? (p.dueInDays === 1 ? 'due tomorrow' : `due in ${p.dueInDays} days`) : 'due today';
  return `${recited} · ${due}`;
}
