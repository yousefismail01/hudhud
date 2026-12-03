/**
 * "Log a session": something recited outside the app today, recorded afterwards. Pure; the store
 * (`logSession`) completes the task this builds through exactly the path a recitation takes
 * (`applyRecitation` → `saveRecitation` → publish), so progress, the log row, noor, the streak,
 * freezes, goals, by heart and History all agree with having recited it in the app. Untimed: a
 * logged session is never a pace sample.
 *
 * - **New lines**: the ayahs of the chosen stretch not yet memorized (forgotten ones included:
 *   when every one of them was forgotten, it is relearning and is logged as such).
 * - **Review**: the memorized ayahs of the stretch (recent review when all were memorized in the
 *   last RECENT_DAYS, else old review).
 * - A stretch with none of the right kind is refused, in one short line (`LOG_REFUSAL`).
 * - When the request is exactly one of today's pending tasks (its kind, its ayahs), that task
 *   itself is completed, not a copy: logging today's new lines marks today's new lines done.
 *
 * Otherwise the task is an extra of today's plan (`extra`, `logged`), saved already done. A logged
 * session does not close its kind for the day (lib/plan `compose`) and is not counted against
 * "Do more"'s MAX_EXTRAS; its passages are left out of what is still pending, as anything recited is.
 */
import { type AyahRange, passageOfAyah } from '@/data/quran';
import { ayahsCount, mergeRanges, sectionsCount, titleOfRanges } from '@/lib/labels';
import { assumedCost, BASE_NOOR, nextExtraId, RECENT_DAYS, type Task } from '@/lib/plan';
import type { Snapshot } from '@/lib/snapshot';
import { AyahState, calendarDaysBetween } from '@/lib/strength';

export type SessionKind = 'new' | 'review';

export type SessionRequest = { kind: SessionKind; ranges: AyahRange[]; minutes?: number | null };

export type SessionTask = { ok: true; task: Task; existing: boolean } | { ok: false; message: string };

/** The words of every refusal: one short line each. */
export const LOG_REFUSAL = {
  empty: 'Choose what you recited.',
  new: 'You know all of this already. Log it as review.',
  review: 'None of this is memorized yet. Log it as new lines.',
  reader: 'Memorization is off.',
} as const;

/**
 * The one result of logging, wherever it was logged (Log a session, the mushaf's Read to here): one line, said the
 * same way, shown as a Notice and spoken. A failure is always `LOG_FAILED`.
 */
export function loggedLine(title: string, noor: number): string {
  return `Logged ${title}, +${noor} Noor`;
}

/** What every logging that did not save says. */
export const LOG_FAILED = 'Not saved. Try again.';

/**
 * The kind Log a session opens with for a stretch chosen elsewhere (a juz's section, a surah): reading for a reader,
 * review when any of it is memorized, else new lines. The reciter can still change it there.
 */
export function stretchKind(snapshot: Pick<Snapshot, 'state'>, range: AyahRange, hifz: boolean): SessionKind | 'read' {
  if (!hifz) return 'read';
  for (let id = range.start; id <= range.end; id++) if (snapshot.state[id] === AyahState.Memorized) return 'review';
  return 'new';
}

/** The most minutes a session may say it took (a typo of 600 is not a session). */
export const MAX_SESSION_MINUTES = 240;

/** Minutes typed by the reciter: a whole number from 1 to MAX_SESSION_MINUTES, else null. */
export function sessionMinutes(text: string): number | null {
  const trimmed = text.trim();
  if (!/^\d{1,3}$/.test(trimmed)) return null;
  const n = Number(trimmed);
  return n >= 1 && n <= MAX_SESSION_MINUTES ? n : null;
}

/** Which kind of session a task of today's is. */
export const sessionKindOf = (task: Pick<Task, 'kind'>): SessionKind => (task.kind === 'new' ? 'new' : 'review');

/** The ayahs of `ranges` that `keep` accepts, as merged ranges. */
function pick(ranges: AyahRange[], keep: (id: number) => boolean): AyahRange[] {
  const out: AyahRange[] = [];
  for (const { start, end } of mergeRanges(ranges)) {
    let from = 0;
    for (let id = start; id <= end + 1; id++) {
      const ok = id <= end && keep(id);
      if (ok && !from) from = id;
      if (!ok && from) {
        out.push({ start: from, end: id - 1 });
        from = 0;
      }
    }
  }
  return out;
}

const sameRanges = (a: AyahRange[], b: AyahRange[]) => {
  const x = mergeRanges(a);
  const y = mergeRanges(b);
  return x.length === y.length && x.every((r, i) => r.start === y[i].start && r.end === y[i].end);
};

const passagesIn = (ranges: AyahRange[]) => {
  const seen = new Set<number>();
  for (const { start, end } of ranges) for (let id = start; id <= end; id++) seen.add(passageOfAyah(id));
  return seen.size;
};

/**
 * The task a logged session completes: today's pending task when the request is exactly it,
 * else a new extra for the ayahs of the right kind, or a refusal.
 */
export function sessionTask(snapshot: Snapshot, plan: Task[], request: SessionRequest, now: number, logged = true): SessionTask {
  const valid = request.ranges.filter((r) => Number.isInteger(r.start) && Number.isInteger(r.end) && r.start >= 1 && r.end >= r.start && r.end < snapshot.state.length);
  if (valid.length === 0) return { ok: false, message: LOG_REFUSAL.empty };
  const known = (id: number) => snapshot.state[id] === AyahState.Memorized;
  const ranges = request.kind === 'new' ? pick(valid, (id) => !known(id)) : pick(valid, known);
  if (ranges.length === 0) return { ok: false, message: LOG_REFUSAL[request.kind] };
  const existing = plan.find((t) => !t.done && sessionKindOf(t) === request.kind && sameRanges(t.ranges, ranges) && !t.part);
  if (existing) return { ok: true, task: existing, existing: true };
  let task: Task;
  if (request.kind === 'new') {
    let relearn = true;
    for (const { start, end } of ranges) for (let id = start; id <= end && relearn; id++) if (snapshot.state[id] !== AyahState.Memorizing) relearn = false;
    task = { id: '', kind: 'new', title: titleOfRanges(ranges), subtitle: ayahsCount(ranges), ranges, noor: BASE_NOOR.new, done: false, unit: 'passage', ...(relearn ? { relearn: true } : {}) };
  } else {
    let recent = true;
    for (const { start, end } of ranges)
      for (let id = start; id <= end && recent; id++) if (!snapshot.memorizedAt[id] || calendarDaysBetween(snapshot.memorizedAt[id], now) >= RECENT_DAYS) recent = false;
    const kind = recent ? 'recent' : 'old';
    task = { id: '', kind, title: titleOfRanges(ranges), subtitle: sectionsCount(passagesIn(ranges)), ranges, noor: BASE_NOOR[kind], done: false, unit: 'passage' };
  }
  const cost = assumedCost(task, snapshot, now);
  const estimate = cost.review.minutes + cost.fresh.minutes + cost.relearn.minutes;
  task.minutes = request.minutes ?? Math.max(1, Math.round(estimate));
  task.id = nextExtraId(plan);
  task.extra = true;
  // Recited now instead ("Recite now"): a pending extra, timed and rated in the recitation's own flow.
  if (logged) task.logged = true;
  else task.chosen = true;
  return { ok: true, task, existing: false };
}
