/** "Do more" (lib/extra): one extra task for today, from what tomorrow would ask for first. */
import { juzRange, surahRange } from '@/data/quran';
import { agendaRows, readAgenda, settleAgenda, setTodayOnly, skipTask } from '@/lib/agenda';
import { addExtra, extraChoices, isExtraId, MAX_EXTRAS } from '@/lib/extra';
import { SESSION_SHARE } from '@/lib/plan';
import { withRecitation } from '@/lib/forecast';
import { type Agenda, buildPlan, DEFAULT_SETTINGS, NO_AGENDA, type PlanSettings, readPlan, rebuildPlan, type Task } from '@/lib/plan';
import { startPause } from '@/lib/pause';
import { applyRecitation } from '@/lib/recitation';
import { type Snapshot, withRows } from '@/lib/snapshot';
import { AyahState, DAY_MS, dayKey, weekdayOf } from '@/lib/strength';
import { NOW, rowsFor, snapshotOf } from '@/lib/testing';
import { noonOf } from '@/lib/testing-sim';
import { whyOf } from '@/lib/why';

const settings: PlanSettings = { ...DEFAULT_SETTINGS, minutes: 30 };
const idsOf = (ranges: { start: number; end: number }[]) => ranges.flatMap(({ start, end }) => Array.from({ length: end - start + 1 }, (_, i) => start + i));
/** Juz 30 held, and two surahs learned lately: a day with old review, recent review and new lines. */
const start = () =>
  snapshotOf([
    { ranges: [juzRange(30)], strength: 0.9, reviewedDaysAgo: 8 },
    { ranges: [surahRange(77)], strength: 0.9, reviewedDaysAgo: 1, learnedDaysAgo: 1 },
    { ranges: [surahRange(76)], strength: 0.9, reviewedDaysAgo: 1, learnedDaysAgo: 9 },
  ]);

type Day = { snapshot: Snapshot; agenda: Agenda; plan: Task[] };

/** Recites every pending task of `plan` solid at `time`, as the store does. */
function recite(day: Day, time: number): Day {
  let { snapshot, agenda } = day;
  const plan = day.plan.map((task) => {
    if (task.done) return task;
    const done = applyRecitation({ snapshot, task, rating: 'solid', time, startedAt: 0, day: dayKey(time), settings, log: [] });
    snapshot = done.after;
    agenda = withRecitation(agenda, done);
    return done.doneTask;
  });
  return { snapshot, agenda, plan };
}

/** Today's plan, recited in full. */
function doneDay(snapshot = start(), agenda: Agenda = NO_AGENDA): Day {
  return recite({ snapshot, agenda, plan: buildPlan(snapshot, settings, NOW, agenda) }, NOW);
}

describe('what is offered while the day is under way', () => {
  test('while today\'s new lines wait, they are the ones to recite; no extra review while anything is pending', () => {
    const snapshot = start();
    const plan = buildPlan(snapshot, settings, NOW);
    expect(plan.length).toBeGreaterThan(1);
    const pendingNew = plan.find((t) => t.kind === 'new')!;
    expect(extraChoices(snapshot, settings, NOW, plan)).toEqual({ new: null, review: null, left: MAX_EXTRAS, pendingNew });
  });

  test('new lines done, review still pending: more new lines can be memorized now', () => {
    const snapshot = start();
    const plan = buildPlan(snapshot, settings, NOW);
    const newOnly = recite({ snapshot, agenda: NO_AGENDA, plan: plan.filter((t) => t.kind === 'new') }, NOW);
    const today = [...plan.filter((t) => t.kind !== 'new'), ...newOnly.plan];
    expect(today.some((t) => !t.done)).toBe(true);
    const choices = extraChoices(newOnly.snapshot, settings, NOW, today, newOnly.agenda);
    expect(choices.review).toBeNull();
    expect(choices.new?.kind).toBe('new');
    // The lines after the ones just memorized.
    expect(choices.new!.ranges[0].start).toBe(newOnly.plan[0].ranges[newOnly.plan[0].ranges.length - 1].end + 1);
  });

  test('new lines are never held back by late review: a held day can still memorize', () => {
    // Juz 30 known, last reviewed long ago: late review holds new lines on the day's plan.
    const snapshot = snapshotOf([{ ranges: [juzRange(30)], strength: 0.9, reviewedDaysAgo: 80 }]);
    const plan = buildPlan(snapshot, settings, NOW);
    expect(plan.some((t) => t.kind === 'new')).toBe(false);
    const choices = extraChoices(snapshot, settings, NOW, plan);
    expect(choices.new?.kind).toBe('new');
    const added = addExtra(snapshot, settings, NOW, plan, NO_AGENDA, 'new')!;
    expect(added.task).toMatchObject({ extra: true, kind: 'new' });
    expect(added.task.holdsNew).toBeUndefined();
  });

  test('both kinds once everything is recited, at most MAX_EXTRAS a day', () => {
    const day = doneDay();
    const choices = extraChoices(day.snapshot, settings, NOW, day.plan, day.agenda);
    expect(choices.left).toBe(MAX_EXTRAS);
    expect(choices.new?.kind).toBe('new');
    expect(choices.review?.kind).toBe('old');
  });
});

describe('an extra lives in today’s plan under its own id', () => {
  test('added pending at the end, as extra-1, beginning where a fresh day\'s new lines would', () => {
    const day = doneDay();
    const fresh = buildPlan(day.snapshot, settings, NOW, { ...day.agenda, skipped: { day: '', tasks: [] } });
    const added = addExtra(day.snapshot, settings, NOW, day.plan, day.agenda, 'new')!;
    expect(added.task).toMatchObject({ id: 'extra-1', kind: 'new', extra: true, done: false });
    // Sized as a normal day's new work (at least SESSION_SHARE of the day), not what today's review left.
    expect(added.task.ranges[0].start).toBe(fresh.find((t) => t.kind === 'new')!.ranges[0].start);
    expect(added.task.minutes!).toBeGreaterThanOrEqual(settings.minutes * SESSION_SHARE * 0.7);
    expect(added.plan.slice(0, -1)).toEqual(day.plan);
    expect(isExtraId(added.task.id)).toBe(true);
    // Nothing more while it is pending: it is the one to recite.
    expect(extraChoices(day.snapshot, settings, NOW, added.plan, day.agenda)).toMatchObject({ new: null, review: null, pendingNew: added.task });
  });

  test('a rebuild keeps it as it is, and builds no second task of a kind', () => {
    const day = doneDay();
    const { plan } = addExtra(day.snapshot, settings, NOW, day.plan, day.agenda, 'new')!;
    // An edit mid-day: a surah marked memorized by hand.
    const edited = withRows(day.snapshot, rowsFor([surahRange(70)], { state: AyahState.Memorized, strength: 0.9, last_reviewed_at: NOW, memorized_at: 0, updated_at: NOW }));
    const rebuilt = rebuildPlan(edited, settings, NOW, plan, day.agenda);
    expect(rebuilt).toEqual(plan);
    for (const kind of ['old', 'recent', 'new', 'rescue']) expect(rebuilt.filter((t) => t.kind === kind && !t.extra).length).toBeLessThanOrEqual(1);
  });

  test('read back from a saved plan with its id and flag', () => {
    const day = doneDay();
    const { plan } = addExtra(day.snapshot, settings, NOW, day.plan, day.agenda, 'review')!;
    const read = readPlan(JSON.stringify(plan))!;
    expect(read[read.length - 1]).toMatchObject({ id: 'extra-1', kind: 'old', extra: true });
    expect(read).toEqual(plan);
  });

  test('recited as its kind is, and a completed extra is a frozen record', () => {
    const day = doneDay();
    const { plan, task } = addExtra(day.snapshot, settings, NOW, day.plan, day.agenda, 'new')!;
    const after = recite({ ...day, plan }, NOW + 60_000);
    for (const id of idsOf(task.ranges)) expect(after.snapshot.state[id]).toBe(AyahState.Memorized);
    const done = after.plan[after.plan.length - 1];
    expect(done).toMatchObject({ id: 'extra-1', done: true, rating: 'solid', earned: task.noor });
    expect(rebuildPlan(after.snapshot, settings, NOW, after.plan, after.agenda)).toEqual(after.plan);
    // Its reason says what it is.
    expect(whyOf(done, after.snapshot, settings, NOW, after.plan, after.agenda).short).toBe(''); // the page says Extra already
  });

  test('extra review is capped at MAX_EXTRAS; new lines never are', () => {
    let day = doneDay();
    for (let i = 0; i < MAX_EXTRAS; i++) {
      const added = addExtra(day.snapshot, settings, NOW, day.plan, day.agenda, 'review')!;
      expect(added.task.id).toBe(`extra-${i + 1}`);
      day = recite({ ...day, plan: added.plan }, NOW + (i + 1) * 60_000);
    }
    const capped = extraChoices(day.snapshot, settings, NOW, day.plan, day.agenda);
    expect(capped).toMatchObject({ review: null, left: 0 });
    expect(addExtra(day.snapshot, settings, NOW, day.plan, day.agenda, 'review')).toBeNull();
    // Five sessions of new lines in a row, each of lines not yet memorized, none twice.
    const seen = new Set<number>();
    for (let i = 0; i < 5; i++) {
      const added = addExtra(day.snapshot, settings, NOW, day.plan, day.agenda, 'new')!;
      expect(added.task.id).toBe(`extra-${MAX_EXTRAS + i + 1}`);
      for (const id of idsOf(added.task.ranges)) {
        expect(day.snapshot.state[id]).not.toBe(AyahState.Memorized);
        expect(seen.has(id)).toBe(false);
        seen.add(id);
      }
      day = recite({ ...day, plan: added.plan }, NOW + (MAX_EXTRAS + i + 1) * 60_000);
    }
  });
});

describe('tomorrow simply continues', () => {
  test('after more new lines: tomorrow’s new lines begin after them, and they are in tomorrow’s recent review', () => {
    const day = doneDay();
    const { plan, task } = addExtra(day.snapshot, settings, NOW, day.plan, day.agenda, 'new')!;
    const after = recite({ ...day, plan }, NOW + 60_000);
    const tomorrow = noonOf(dayKey(NOW + DAY_MS));
    const next = buildPlan(after.snapshot, settings, tomorrow, settleAgenda(after.agenda, after.snapshot, settings, tomorrow).agenda);
    const fresh = next.find((t) => t.kind === 'new')!;
    const extraIds = new Set(idsOf(task.ranges));
    expect(idsOf(fresh.ranges).some((id) => extraIds.has(id))).toBe(false);
    const recent = new Set(idsOf(next.find((t) => t.kind === 'recent')!.ranges));
    for (const id of extraIds) expect(recent.has(id)).toBe(true);
  });

  test('after more review: the walk goes on from where the extra stopped', () => {
    const day = doneDay();
    const { plan, task } = addExtra(day.snapshot, settings, NOW, day.plan, day.agenda, 'review')!;
    expect(task.resume).toBeDefined();
    const after = recite({ ...day, plan }, NOW + 60_000);
    expect(after.agenda.walk).toBe(task.resume);
    const tomorrow = noonOf(dayKey(NOW + DAY_MS));
    const next = buildPlan(after.snapshot, settings, tomorrow, settleAgenda(after.agenda, after.snapshot, settings, tomorrow).agenda);
    const run = next.find((t) => t.kind === 'old')?.pieces?.find((p) => p.role === 'run');
    if (run) expect(run.ranges[0].start).toBeGreaterThanOrEqual(task.resume!);
  });
});

describe('not offered where it would not make sense', () => {
  test('a reciter only keeping is still offered new lines (the goal is theirs to keep); none while relearning', () => {
    const keepSettings: PlanSettings = { ...settings, goal: 'keep' };
    const snapshot = start();
    expect(buildPlan(snapshot, keepSettings, NOW).some((t) => t.kind === 'new')).toBe(false);
    const plan = recite({ snapshot, agenda: NO_AGENDA, plan: buildPlan(snapshot, keepSettings, NOW) }, NOW);
    const offered = extraChoices(plan.snapshot, keepSettings, NOW, plan.plan).new;
    // The same lines a goal of everything would give next.
    expect(offered?.kind).toBe('new');
    expect(offered?.ranges).toEqual(extraChoices(plan.snapshot, settings, NOW, plan.plan).new?.ranges);
    // Recited, they are memorized, and tomorrow's keep plan still builds (no new lines by itself).
    const added = addExtra(plan.snapshot, keepSettings, NOW, plan.plan, plan.agenda, 'new')!;
    const after = recite({ ...plan, plan: added.plan }, NOW);
    expect(buildPlan(after.snapshot, keepSettings, NOW + DAY_MS, after.agenda).some((t) => t.kind === 'new')).toBe(false);

    const forgotten = withRows(start(), rowsFor([surahRange(78)], { state: AyahState.Memorizing, strength: 0, last_reviewed_at: 0, memorized_at: 0, updated_at: NOW }));
    const day = doneDay(forgotten);
    // Memorizing while something is forgotten is relearning it first, as every day's new work is.
    expect(extraChoices(day.snapshot, settings, NOW, day.plan, day.agenda).new).toMatchObject({ kind: 'new', relearn: true });
  });

  test('no more of a kind skipped today, nor against today’s "Today only"', () => {
    const snapshot = start();
    const plan = buildPlan(snapshot, settings, NOW);
    const skipped = skipTask(NO_AGENDA, plan, 'old', NOW)!;
    const day = recite({ snapshot, agenda: skipped.agenda, plan: skipped.plan }, NOW);
    const choices = extraChoices(day.snapshot, settings, NOW, day.plan, day.agenda);
    expect(choices.review).toBeNull();
    expect(choices.new).not.toBeNull();

    const only = setTodayOnly(NO_AGENDA, plan, 'review', NOW)!;
    const rebuilt = rebuildPlan(snapshot, settings, NOW, only.plan, only.agenda);
    const reviewed = recite({ snapshot, agenda: only.agenda, plan: rebuilt }, NOW);
    // Asked for, new lines come even after "Only review" (the reciter changed their mind); review keeps the skip.
    expect(extraChoices(reviewed.snapshot, settings, NOW, reviewed.plan, reviewed.agenda).new?.kind).toBe('new');
  });

  test('the agenda an extra was added under saves and reads back unchanged', () => {
    const day = doneDay();
    const rows = agendaRows(NO_AGENDA, day.agenda);
    const get = (key: string) => rows.find((r) => r.key === key)?.value ?? null;
    expect(readAgenda(get('review_walk'), get('skips'), get('set_aside'), get('long_ayah')).walk).toBe(day.agenda.walk);
  });
});

describe('a day with nothing planned: a session can still be started', () => {
  const restDay: PlanSettings = { ...settings, days: settings.days.map((on, i) => (i === weekdayOf(dayKey(NOW)) ? false : on)) };

  test('a rest day: new lines and review as an active day would give, added and recited as any extra', () => {
    const snapshot = start();
    expect(buildPlan(snapshot, restDay, NOW)).toEqual([]);
    const choices = extraChoices(snapshot, restDay, NOW, []);
    expect(choices.left).toBe(MAX_EXTRAS);
    expect(choices.new?.kind).toBe('new');
    expect(choices.review).not.toBeNull();
    const added = addExtra(snapshot, restDay, NOW, [], NO_AGENDA, 'new')!;
    expect(added.task).toMatchObject({ id: 'extra-1', extra: true, done: false, kind: 'new' });
    // The rest day's rebuild keeps it, and builds nothing else.
    expect(rebuildPlan(snapshot, restDay, NOW, added.plan)).toEqual(added.plan);
    const day = recite({ snapshot, agenda: NO_AGENDA, plan: added.plan }, NOW);
    expect(day.plan.every((t) => t.done)).toBe(true);
    // New lines do not use up extra review.
    expect(extraChoices(day.snapshot, restDay, NOW, day.plan, day.agenda).left).toBe(MAX_EXTRAS);
  });

  test('a new learner on an empty plan is offered new lines', () => {
    const choices = extraChoices(snapshotOf([]), restDay, NOW, []);
    expect(choices.new?.kind).toBe('new');
    expect(choices.review).toBeNull();
  });

  test('nothing due today: review is what the next day with review would begin with, once', () => {
    const keep: PlanSettings = { ...settings, goal: 'keep' };
    // Settled and reviewed yesterday: resting for weeks.
    const snapshot = snapshotOf([{ ranges: [juzRange(30)], strength: 1, reviewedDaysAgo: 1, learnedDaysAgo: 400 }]);
    expect(buildPlan(snapshot, keep, NOW)).toEqual([]);
    const choices = extraChoices(snapshot, keep, NOW, []);
    expect(choices.new?.kind).toBe('new');
    expect(choices.review).not.toBeNull();
    const [from, to] = [juzRange(30).start, juzRange(30).end];
    for (const id of idsOf(choices.review!.ranges)) {
      expect(id).toBeGreaterThanOrEqual(from);
      expect(id).toBeLessThanOrEqual(to);
    }
    const added = addExtra(snapshot, keep, NOW, [], NO_AGENDA, 'review')!;
    const day = recite({ snapshot, agenda: NO_AGENDA, plan: added.plan }, NOW);
    // Review recited today is not pulled early a second time; tomorrow is still empty rather than broken.
    expect(extraChoices(day.snapshot, keep, NOW, day.plan, day.agenda).review).toBeNull();
    expect(() => buildPlan(day.snapshot, keep, NOW + DAY_MS, day.agenda)).not.toThrow();
  });

  test('nothing memorized and only keeping: new lines can still be started', () => {
    const choices = extraChoices(snapshotOf([]), { ...settings, goal: 'keep' }, NOW, []);
    expect(choices.new?.kind).toBe('new');
    expect(choices.review).toBeNull();
  });

  test('an empty lighter day: review can be started, and new lines when asked for', () => {
    const paused: Agenda = { ...NO_AGENDA, pause: startPause(undefined, dayKey(NOW), 7)! };
    const snapshot = snapshotOf([{ ranges: [juzRange(30)], strength: 1, reviewedDaysAgo: 1, learnedDaysAgo: 400 }]);
    expect(buildPlan(snapshot, settings, NOW, paused)).toEqual([]);
    const choices = extraChoices(snapshot, settings, NOW, [], paused);
    expect(choices.new?.kind).toBe('new');
    expect(choices.review).not.toBeNull();
  });
});
