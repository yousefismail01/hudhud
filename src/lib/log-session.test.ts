/** "Log a session" (lib/log-session): what a session recited outside the app records. */
import { juzRange, surahRange } from '@/data/quran';
import { addExtra, extraChoices, MAX_EXTRAS } from '@/lib/extra';
import { LOG_FAILED, LOG_REFUSAL, loggedLine, sessionMinutes, sessionTask, stretchKind } from '@/lib/log-session';
import { buildPlan, DEFAULT_SETTINGS, logKindOf, NO_AGENDA, type PlanSettings, readPlan, rebuildPlan } from '@/lib/plan';
import { applyRecitation } from '@/lib/recitation';
import { withRows } from '@/lib/snapshot';
import { AyahState, dayKey } from '@/lib/strength';
import { NOW, rowsFor, snapshotOf } from '@/lib/testing';

const settings: PlanSettings = { ...DEFAULT_SETTINGS, minutes: 30 };
/** Juz 30 held a while, Al-Mursalat learned yesterday. */
const start = () =>
  snapshotOf([
    { ranges: [juzRange(30)], strength: 0.9, reviewedDaysAgo: 8 },
    { ranges: [surahRange(77)], strength: 0.9, reviewedDaysAgo: 1, learnedDaysAgo: 1 },
  ]);
const mulk = surahRange(67);

describe('sessionTask', () => {
  it('logs new lines as the ayahs not yet memorized in the stretch', () => {
    const snapshot = start();
    const plan = buildPlan(snapshot, settings, NOW);
    // Al-Mulk 1–10, with 1–3 already known.
    const known = withRows(snapshot, rowsFor([{ start: mulk.start, end: mulk.start + 2 }], { state: AyahState.Memorized, strength: 0.9, last_reviewed_at: NOW, memorized_at: NOW, updated_at: NOW }));
    const made = sessionTask(known, plan, { kind: 'new', ranges: [{ start: mulk.start, end: mulk.start + 9 }] }, NOW);
    expect(made.ok).toBe(true);
    if (!made.ok) return;
    expect(made.existing).toBe(false);
    expect(made.task).toMatchObject({ kind: 'new', extra: true, logged: true, done: false, title: 'Al-Mulk 4–10', subtitle: '7 ayahs' });
    expect(made.task.ranges).toEqual([{ start: mulk.start + 3, end: mulk.start + 9 }]);
    expect(made.task.id).toBe('extra-1');
    expect(made.task.minutes).toBeGreaterThan(0);
  });

  it('logs review as the memorized ayahs, recent when all were learned lately', () => {
    const snapshot = start();
    const old = sessionTask(snapshot, [], { kind: 'review', ranges: [surahRange(78)], minutes: 12 }, NOW);
    expect(old.ok && old.task).toMatchObject({ kind: 'old', title: 'An-Naba', minutes: 12, logged: true });
    const recent = sessionTask(snapshot, [], { kind: 'review', ranges: [surahRange(77)] }, NOW);
    expect(recent.ok && recent.task.kind).toBe('recent');
    // A stretch partly memorized: only what is memorized is review.
    const mixed = sessionTask(snapshot, [], { kind: 'review', ranges: [{ start: mulk.start, end: surahRange(78).end }] }, NOW);
    expect(mixed.ok && mixed.task.ranges[0].start).toBe(surahRange(77).start);
  });

  it('refuses a stretch with nothing of the right kind, in one line', () => {
    const snapshot = start();
    expect(sessionTask(snapshot, [], { kind: 'new', ranges: [surahRange(112)] }, NOW)).toEqual({ ok: false, message: LOG_REFUSAL.new });
    expect(sessionTask(snapshot, [], { kind: 'review', ranges: [mulk] }, NOW)).toEqual({ ok: false, message: LOG_REFUSAL.review });
    expect(sessionTask(snapshot, [], { kind: 'review', ranges: [] }, NOW)).toEqual({ ok: false, message: LOG_REFUSAL.empty });
    expect(sessionTask(snapshot, [], { kind: 'review', ranges: [{ start: 0, end: 3 }] }, NOW)).toEqual({ ok: false, message: LOG_REFUSAL.empty });
  });

  it('completes today’s own task when the request is exactly it', () => {
    const snapshot = start();
    const plan = buildPlan(snapshot, settings, NOW);
    const fresh = plan.find((t) => t.kind === 'new')!;
    const made = sessionTask(snapshot, plan, { kind: 'new', ranges: fresh.ranges }, NOW);
    expect(made.ok && made.existing).toBe(true);
    expect(made.ok && made.task.id).toBe('new');
  });

  it('logs forgotten lines as relearning', () => {
    const snapshot = withRows(start(), rowsFor([mulk], { state: AyahState.Memorizing, strength: 0, last_reviewed_at: 0, memorized_at: 0, updated_at: NOW }));
    const made = sessionTask(snapshot, [], { kind: 'new', ranges: [mulk] }, NOW);
    expect(made.ok && made.task.relearn).toBe(true);
    expect(made.ok && logKindOf(made.task)).toBe('relearn');
  });

  it('is recited like any task, and a rebuild keeps the day’s own tasks of its kind', () => {
    const snapshot = start();
    const plan = buildPlan(snapshot, settings, NOW);
    const made = sessionTask(snapshot, plan, { kind: 'new', ranges: [{ start: surahRange(100).start, end: surahRange(100).end }] }, NOW);
    // Al-'Adiyat is in Juz 30, so known: log a stretch outside it instead.
    expect(made.ok).toBe(false);
    const logged = sessionTask(snapshot, plan, { kind: 'new', ranges: [{ start: mulk.start, end: mulk.start + 4 }] }, NOW);
    if (!logged.ok) throw new Error('refused');
    const done = applyRecitation({ snapshot, task: logged.task, rating: 'solid', time: NOW, startedAt: NOW, day: dayKey(NOW), settings, log: [] });
    expect(done.sample).toBeNull();
    expect(done.rows.every((r) => r.state === AyahState.Memorized)).toBe(true);
    const next = rebuildPlan(done.after, settings, NOW, [...plan, done.doneTask], NO_AGENDA);
    // Today's own new task is still there (a logged session closes nothing), and the logged one is kept done.
    expect(next.some((t) => t.kind === 'new' && !t.extra && !t.done)).toBe(plan.some((t) => t.kind === 'new'));
    expect(next.find((t) => t.id === logged.task.id)).toMatchObject({ done: true, logged: true });
    // Saved and read back, the flag stays.
    expect(readPlan(JSON.stringify(next))?.find((t) => t.id === logged.task.id)?.logged).toBe(true);
    // Not counted against "Do more"'s review extras.
    const all = next.map((t) => ({ ...t, done: true }));
    expect(extraChoices(done.after, settings, NOW, all, NO_AGENDA).left).toBe(MAX_EXTRAS);
    // Every task here was marked done without its progress moving, so the review a fresh build gives is exactly today's:
    // Do more holds out what was recited today (owner D-C, 2026-12-03; E7) and has nothing else to offer.
    expect(addExtra(done.after, settings, NOW, all, NO_AGENDA, 'review')).toBeNull();
  });
});

describe('sessionMinutes', () => {
  it('takes a whole number of minutes in reason', () => {
    expect(sessionMinutes('15')).toBe(15);
    expect(sessionMinutes(' 3 ')).toBe(3);
    expect(sessionMinutes('0')).toBeNull();
    expect(sessionMinutes('600')).toBeNull();
    expect(sessionMinutes('1.5')).toBeNull();
    expect(sessionMinutes('')).toBeNull();
  });
});

describe('the result and the opening kind', () => {
  it('says every logging the same way', () => {
    expect(loggedLine('Al-Mulk', 12)).toBe('Logged Al-Mulk, +12 Noor');
    expect(LOG_FAILED).toBe('Not saved. Try again.');
  });

  it('opens a stretch as review when any of it is memorized, new lines when none is, reading for a reader', () => {
    const snapshot = start();
    expect(stretchKind(snapshot, juzRange(30), true)).toBe('review');
    expect(stretchKind(snapshot, mulk, true)).toBe('new');
    // Partly memorized (Al-Mursalat is): review of what is known.
    expect(stretchKind(snapshot, { start: mulk.start, end: juzRange(30).start }, true)).toBe('review');
    expect(stretchKind(snapshot, juzRange(30), false)).toBe('read');
  });
});
