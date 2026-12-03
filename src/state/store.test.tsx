/**
 * The store itself: the real `StoreProvider` over a real SQLite database (state/testing-store),
 * for what only the store can get wrong: the order of compute, commit and publish, what a
 * failed save leaves behind, actions fired back to back, the one plan queue, restarts, midnight.
 * Each test checks what the store publishes and what SQLite holds, and where it matters what a
 * new provider reads back from the same database.
 */
import { weekReport } from '@/lib/week-report';
import { daysOn } from '@/lib/schedule';
import { awardsFor, hasPerfectWeek } from '@/lib/game';
import { weekStartOf } from '@/lib/calendar';
import { juzRange, passageOfAyah, surahOfAyah, surahRange } from '@/data/quran';
import { readBackup, snapshotOf } from '@/lib/backup';
import { MAX_EXTRAS } from '@/lib/extra';
import { LOG_REFUSAL } from '@/lib/log-session';
import { GOALS_FULL, MAX_GOALS } from '@/lib/goals';
import type { KnownPart } from '@/lib/parts';
import { DEFAULT_SETTINGS, type PlanSettings, type Task } from '@/lib/plan';
import { AyahState, dayKey, shiftDay, weekdayOf } from '@/lib/strength';
import { memorizedRows } from '@/lib/testing';
import { diffMemorized, knownMask, withKnown } from '@/lib/memorized';
import { evidenceOfLog } from '@/lib/rewind';
import { stoppedTask, stopPoints } from '@/lib/stopped';
import type { Store } from '@/state/store';
import { clockKv, closeStore, type Harness, mountStore, mustSave } from '@/state/testing-store';
import { SESSION_KEY } from '@/lib/reading-session';
import { BENCH_REFUSAL, benchStore } from '@/lib/bench-store';

/** Local time on a day counted from Monday 16 November 2026 (day 0). */
const at = (day: number, hour = 12, minute = 0) => new Date(2026, 10, 16 + day, hour, minute).getTime();
const key = (day: number) => dayKey(at(day));

/** Juz 30, held solid, last reviewed three days before day 0: a day has old review and new lines. */
const JUZ_30: KnownPart[] = [{ juz: [30], confidence: 'solid', reviewedAt: at(-3) }];
/** The goal the tests plan for: two juz, so the projection behind `status` is cheap (the whole Quran costs 100 ms a render). */
const GOAL: Partial<PlanSettings> = { goal: 'parts', goalJuz: [29, 30] };
/** Tuesday off. */
const TUESDAY_OFF = [true, true, false, true, true, true, true];

let h: Harness;
let opened: Harness[] = [];

afterEach(async () => {
  for (const each of opened) await closeStore(each);
  opened = [];
});

async function open(time = at(0), raw?: Harness['raw']): Promise<Harness> {
  h = await mountStore(time, raw);
  opened.push(h);
  return h;
}

/** By heart's automatic step (lib/heart `autoHeart`) already spent on every surah: the plain plan, for tests of anything else. */
const NO_AUTO_HEART = JSON.stringify({ items: [], settledSince: {}, declined: {}, auto: Object.fromEntries(Array.from({ length: 114 }, (_, i) => [i + 1, '2000-01-01'])) });

/** A new database, set up through `finishOnboarding` on day 0; with `autoHeart`, known short surahs become by heart as they would. */
async function setUp(settings: Partial<PlanSettings> = {}, parts: KnownPart[] = JUZ_30, time = at(0), autoHeart = false): Promise<Harness> {
  await open(time);
  if (!autoHeart) {
    h.corrupt('by_heart', NO_AUTO_HEART);
    await h.restart();
  }
  await h.act((s) => s.finishOnboarding({ ...DEFAULT_SETTINGS, ...GOAL, ...settings }, parts));
  return h;
}

const ids = (plan: Task[]) => plan.map((t) => t.id);
const pendingIds = (plan: Task[]) => plan.filter((t) => !t.done).map((t) => t.id);
const taskOf = (store: Store, id: string) => store.plan.find((t) => t.id === id);
const minutesOf = (plan: Task[]) => plan.filter((t) => !t.done).reduce((sum, t) => sum + (t.minutes ?? 0), 0);
const sorted = (set: ReadonlySet<string>) => [...set].sort();

/** Everything the four tables hold, as the store's own export reads it. */
const tables = (harness: Harness) => ({
  progress: harness.rows('SELECT * FROM ayah_progress ORDER BY ayah_id'),
  log: harness.rows('SELECT day, kind, title, rating, noor, at FROM review_log ORDER BY id'),
  plans: harness.rows('SELECT * FROM daily_plan ORDER BY day'),
  settings: harness.rows('SELECT * FROM settings ORDER BY key'),
});
const count = (harness: Harness, table: string) => harness.rows<{ n: number }>(`SELECT COUNT(*) AS n FROM ${table}`)[0].n;

/** What the screens are given, in a form two providers on the same database can be compared by. */
const published = (store: Store) => ({
  onboarded: store.onboarded,
  plan: store.plan,
  log: store.log,
  settings: store.settings,
  agenda: store.agenda,
  holds: store.holds,
  noor: store.noor,
  level: store.level,
  streak: store.streak,
  bestStreak: store.bestStreak,
  freezes: store.freezes,
  frozenDays: sorted(store.frozenDays),
  pausedDays: sorted(store.pausedDays),
  pause: store.pause,
  khatm: store.khatm,
  skipped: ids(store.skippedToday),
  todayOnly: store.todayOnly,
  asides: store.asides,
  byHeart: store.byHeart,
  goals: store.goals,
  state: Array.from(store.snapshot.state),
  strength: Array.from(store.snapshot.strength),
  reviewedAt: Array.from(store.snapshot.reviewedAt),
  memorizedAt: Array.from(store.snapshot.memorizedAt),
});

/** Recites the day's old review, solid, on each of `days` days from `from`, the app left open between them. */
async function reciteDaily(days: number, from = 0): Promise<void> {
  for (let d = from; d < from + days; d++) {
    if (Date.now() < at(d)) await h.advanceTo(at(d));
    const result = mustSave(await h.act((s) => s.completeTask('old', 'solid')));
    expect(result).not.toBeNull();
  }
}

describe('setup and the first plan', () => {
  test('a new database opens ready, not set up, with nothing saved', async () => {
    await open();
    expect(h.store.ready).toBe(true);
    expect(h.store.failure).toBeNull();
    expect(h.store.onboarded).toBe(false);
    expect(h.store.plan).toEqual([]);
    expect(h.rows('PRAGMA user_version')).toEqual([{ user_version: 2 }]);
    expect(tables(h)).toEqual({ progress: [], log: [], plans: [], settings: [] });
  });

  test('finishOnboarding saves setup and builds today, and a restart shows the same plan and what is done', async () => {
    // The default goal, the whole Quran, as setup leaves it.
    await setUp({ minutes: 25, goal: 'all', goalJuz: [] });
    expect(h.store.onboarded).toBe(true);
    expect(ids(h.store.plan)).toEqual(['old', 'new']);
    expect(h.store.settings.minutes).toBe(25);
    // SQLite: the flag, the settings, the asks row, juz 30's ayahs, and today's plan as published.
    expect(h.setting('onboarded')).toBe('1');
    expect(h.json<PlanSettings>('plan_settings')?.minutes).toBe(25);
    expect(h.json<{ since: string }>('asks')).not.toBeNull();
    const juz = juzRange(30);
    expect(count(h, 'ayah_progress')).toBe(juz.end - juz.start + 1);
    expect(h.savedPlan(key(0))).toEqual(JSON.parse(JSON.stringify(h.store.plan)));
    expect(h.store.snapshot.state[juz.start]).toBe(AyahState.Memorized);

    const done = mustSave(await h.act((s) => s.completeTask('new', 'solid')));
    expect(done?.earned).toBeGreaterThan(0);
    const before = published(h.store);
    const saved = tables(h);

    await h.restart();
    expect(h.store.ready).toBe(true);
    expect(published(h.store)).toEqual(before);
    expect(taskOf(h.store, 'new')?.done).toBe(true);
    expect(taskOf(h.store, 'old')?.done).toBe(false);
    // The saved plan was loaded, not built again, and nothing else was rewritten.
    expect(h.written(/daily_plan/)).toEqual([]);
    expect(tables(h)).toEqual(saved);
  });

  test('a setup that cannot be saved saves nothing and can be tried again', async () => {
    await open();
    h.failNext(/INSERT INTO settings/);
    await expect(h.act((s) => s.finishOnboarding({ ...DEFAULT_SETTINGS }, JUZ_30))).rejects.toThrow('forced failure');
    expect(h.store.onboarded).toBe(false);
    expect(h.store.plan).toEqual([]);
    expect(tables(h)).toEqual({ progress: [], log: [], plans: [], settings: [] });

    await h.act((s) => s.finishOnboarding({ ...DEFAULT_SETTINGS, ...GOAL }, JUZ_30));
    expect(h.store.onboarded).toBe(true);
    expect(ids(h.store.plan)).toEqual(['old', 'new']);
  });

  test('setup with a khatm saves it in the same transaction', async () => {
    await open();
    await h.act((s) => s.finishOnboarding({ ...DEFAULT_SETTINGS, ...GOAL }, JUZ_30, { by: 'amount', unit: 'juz', count: 1 }));
    expect(h.store.khatm.current?.position).toBe(1);
    expect(h.store.reading?.portion).toBeTruthy();
    expect(h.json<{ current: { position: number } }>('khatm')?.current.position).toBe(1);
    await h.restart();
    expect(h.store.khatm.current?.position).toBe(1);
  });
});

describe('a recitation', () => {
  test('compute, commit, publish: progress, the log, the plan, noor and the streak, in memory and in SQLite', async () => {
    await setUp();
    const task = taskOf(h.store, 'new')!;
    const first = task.ranges[0].start;
    expect(h.store.snapshot.state[first]).toBe(AyahState.NotStarted);
    h.clearWrites();

    const result = mustSave(await h.act((s) => s.completeTask('new', 'solid', at(0, 11, 50), 600)));
    expect(result).toMatchObject({ streak: 1, streakGrew: true, freezeEarned: false, leftByHeart: [], goalsMet: [] });
    expect(result!.earned).toBeGreaterThan(0);

    // Published.
    expect(taskOf(h.store, 'new')).toMatchObject({ done: true, rating: 'solid', earned: result!.earned });
    expect(taskOf(h.store, 'old')?.done).toBe(false);
    expect(h.store.log).toHaveLength(1);
    expect(h.store.log[0]).toMatchObject({ day: key(0), kind: 'new', rating: 'solid', noor: result!.earned });
    expect(h.store.noor).toBe(result!.earned);
    expect(h.store.streak).toBe(1);
    expect(h.store.bestStreak).toBe(1);
    expect(h.store.snapshot.state[first]).toBe(AyahState.Memorized);
    expect(h.store.snapshot.memorizedAt[first]).toBe(at(0));
    // A timed recitation teaches the pace model: one sample, of new lines.
    expect(h.store.pace.empty).toBe(false);
    expect(h.store.pace.fresh.samples).toBe(1);

    // SQLite: one transaction's worth, and it agrees with memory.
    expect(h.rows('SELECT day, kind, rating, noor FROM review_log')).toEqual([{ day: key(0), kind: 'new', rating: 'solid', noor: result!.earned }]);
    const row = h.rows<{ state: number; memorized_at: number }>('SELECT state, memorized_at FROM ayah_progress WHERE ayah_id = ?', first)[0];
    expect(row).toEqual({ state: AyahState.Memorized, memorized_at: at(0) });
    expect(h.savedPlan(key(0))).toEqual(JSON.parse(JSON.stringify(h.store.plan)));
    expect(h.json<{ samples: unknown[] }>('pace')?.samples).toHaveLength(1);
    // Every write went through the transaction's handle, in the order the commit names.
    const order = h.writes.map((w) => (/ayah_progress/.test(w.sql) ? 'progress' : /review_log/.test(w.sql) ? 'log' : /daily_plan/.test(w.sql) ? 'plan' : `setting:${w.params[0]}`));
    expect(order.slice(0, 3)).toEqual(['progress', 'log', 'plan']);
    expect(order.slice(3).every((o) => o.startsWith('setting:'))).toBe(true);

    // A new provider reads the same thing back.
    const before = published(h.store);
    await h.restart();
    expect(published(h.store)).toEqual(before);
  });

  test('a commit that fails leaves memory and the database exactly as they were', async () => {
    await setUp();
    await h.act((s) => s.completeTask('old', 'solid'));
    const before = h.store;
    const renders = h.renders;
    const saved = tables(h);

    // The log row is the second statement of the transaction: the progress rows before it are rolled back.
    h.failNext(/INSERT INTO review_log/);
    await expect(h.act((s) => s.completeTask('new', 'solid', 0, 600))).rejects.toThrow('forced failure');

    // Nothing was published: the very same value, not an equal one.
    expect(h.store).toBe(before);
    expect(h.renders).toBe(renders);
    expect(tables(h)).toEqual(saved);
    // Nor did the one thing published early (the plan in the store's own ref) stay: the task is still pending to every action.
    expect(h.store.skipMissesDay('new')).toBe(false);
    expect(await h.act((s) => s.skipTask('new'))).toBe(true);
    expect(await h.act((s) => s.undoSkip('new'))).toBe(true);

    // And the recitation can simply be done again.
    const again = mustSave(await h.act((s) => s.completeTask('new', 'solid', 0, 600)));
    expect(again?.streakGrew).toBe(false);
    expect(h.store.log.map((r) => r.kind)).toEqual(['old', 'new']);
    expect(count(h, 'review_log')).toBe(2);
  });

  test('a recitation that failed on its last statement saved none of it', async () => {
    await setUp();
    const saved = tables(h);
    // The settings rows (pace, holds) come after the progress, the log and the plan.
    h.failNext(/INSERT INTO settings/);
    await expect(h.act((s) => s.completeTask('new', 'solid', 0, 600))).rejects.toThrow('forced failure');
    expect(tables(h)).toEqual(saved);
    expect(h.store.log).toEqual([]);
    expect(h.store.plan.every((t) => !t.done)).toBe(true);
  });

  test('a task that is not pending credits nothing and writes nothing', async () => {
    await setUp();
    await h.act((s) => s.completeTask('old', 'solid'));
    h.clearWrites();
    expect(await h.act((s) => s.completeTask('old', 'solid'))).toEqual({ refused: 'already' });
    expect(await h.act((s) => s.completeTask('rescue', 'solid'))).toEqual({ refused: 'gone' });
    expect(await h.act((s) => s.completeTask('nonsense', 'solid'))).toEqual({ refused: 'gone' });
    expect(h.writes).toEqual([]);
    expect(h.store.log).toHaveLength(1);
  });

  test('new lines rated Forgot are not memorized: tried again tomorrow, never relearning', async () => {
    await setUp();
    const first = taskOf(h.store, 'new')!.ranges[0].start;
    await h.act((s) => s.completeTask('new', 'weak'));
    expect(h.store.snapshot.state[first]).toBe(AyahState.NotStarted);
    expect(h.rows<{ state: number }>('SELECT state FROM ayah_progress WHERE ayah_id = ?', first)[0].state).toBe(AyahState.NotStarted);
    await h.advanceTo(at(1));
    const next = taskOf(h.store, 'new')!;
    expect(next.ranges[0].start).toBe(first);
    expect(next.retry).toBe(true);
    expect(next.relearn).toBeUndefined();
  });

  test('begun before midnight and finished after: credited to the day it began, and today is rebuilt', async () => {
    await setUp();
    await h.advanceTo(at(1, 0, 10));
    expect(pendingIds(h.store.plan)).toContain('new');
    const yesterdayNew = h.savedPlan(key(0))!.find((t) => t.id === 'new')!;
    expect(yesterdayNew.done).toBe(false);

    const result = mustSave(await h.act((s) => s.completeTask('new', 'solid', at(0, 23, 50))));
    expect(result).toMatchObject({ streak: 1, streakGrew: true });
    expect(h.store.log).toHaveLength(1);
    expect(h.store.log[0].day).toBe(key(0));
    // Yesterday's saved plan shows it done; today's has a recent review of those lines and new lines after them.
    expect(h.savedPlan(key(0))!.find((t) => t.id === 'new')).toMatchObject({ done: true, title: yesterdayNew.title });
    expect(h.store.plan.every((t) => !t.done)).toBe(true);
    expect(ids(h.store.plan)).toContain('recent');
    expect(taskOf(h.store, 'new')!.title).not.toBe(yesterdayNew.title);
    expect(h.savedPlan(key(1))).toEqual(JSON.parse(JSON.stringify(h.store.plan)));
    const before = published(h.store);
    await h.restart();
    expect(published(h.store)).toEqual(before);
  });
});

describe('actions back to back, before React renders again', () => {
  test('two recitations on one render see each other: the second builds on the first', async () => {
    await setUp();
    const [first, second] = await h.act(async (s) => {
      // `s` is one render's value: neither call sees a re-render in between.
      const a = mustSave(await s.completeTask('old', 'solid'));
      const b = mustSave(await s.completeTask('new', 'solid'));
      return [a, b];
    });
    expect(first).toMatchObject({ streakGrew: true });
    expect(second).toMatchObject({ streakGrew: false, streak: 1 });
    expect(second!.levelBefore.into).toBe(first!.earned);
    expect(h.store.plan.every((t) => t.done)).toBe(true);
    expect(h.store.noor).toBe(first!.earned + second!.earned);
    expect(h.rows('SELECT kind FROM review_log ORDER BY id')).toEqual([{ kind: 'old' }, { kind: 'new' }]);
    expect(h.savedPlan(key(0))!.every((t) => t.done)).toBe(true);
  });

  test('a second recitation started while one is being saved is ignored, whichever task it names', async () => {
    await setUp();
    const [first, second, same] = await h.act((s) => Promise.all([s.completeTask('old', 'solid'), s.completeTask('new', 'solid'), s.completeTask('old', 'solid')]));
    expect(first).not.toBeNull();
    expect(second).toEqual({ refused: 'busy' });
    expect(same).toEqual({ refused: 'busy' });
    expect(h.store.log).toHaveLength(1);
    expect(count(h, 'review_log')).toBe(1);
    expect(pendingIds(h.store.plan)).toEqual(['new']);
    // Nothing is lost: it is still there to recite.
    expect(await h.act((s) => s.completeTask('new', 'solid'))).not.toBeNull();
  });

  test('skip then undo in one go: both land, and the task is back', async () => {
    await setUp();
    const [skipped, undone] = await h.act((s) => Promise.all([s.skipTask('old'), s.undoSkip('old')]));
    expect([skipped, undone]).toEqual([true, true]);
    expect(ids(h.store.plan)).toEqual(['old', 'new']);
    expect(h.store.skippedToday).toEqual([]);
    expect(h.json<{ tasks: unknown[] }>('skips')?.tasks).toEqual([]);
    expect(ids(h.savedPlan(key(0)) as Task[])).toEqual(['old', 'new']);
  });

  test('skip then recite the same task in one go: the recitation finds it gone and writes nothing', async () => {
    await setUp();
    const [skipped, recited] = await h.act((s) => Promise.all([s.skipTask('old'), s.completeTask('old', 'solid')]));
    expect(skipped).toBe(true);
    expect(recited).toEqual({ refused: 'gone' });
    expect(h.store.log).toEqual([]);
    expect(count(h, 'review_log')).toBe(0);
    expect(ids(h.store.skippedToday)).toEqual(['old']);
  });

  test('recite then "Do more" in one go: the extra is offered because the recitation is already done', async () => {
    await setUp({}, []);
    expect(ids(h.store.plan)).toEqual(['new']);
    const [recited, extra] = await h.act((s) => Promise.all([s.completeTask('new', 'solid'), s.doMore('new')]));
    expect(recited).not.toBeNull();
    expect(extra).toBe('extra-1');
    expect(h.store.plan.map((t) => [t.id, t.done])).toEqual([
      ['new', true],
      ['extra-1', false],
    ]);
    // The extra is the lines after the ones just recited, not the same ones again.
    expect(taskOf(h.store, 'extra-1')!.ranges[0].start).not.toBe(taskOf(h.store, 'new')!.ranges[0].start);
  });

  test('recite then edit progress in one go: the edit keeps the recitation done', async () => {
    await setUp();
    const done = taskOf(h.store, 'new')!;
    const far = surahRange(2);
    await h.act((s) => Promise.all([s.completeTask('new', 'solid'), s.markRanges([{ start: far.start, end: far.start + 6 }], AyahState.Memorized, 'shaky')]));
    expect(taskOf(h.store, 'new')).toMatchObject({ done: true, title: done.title, ranges: done.ranges });
    expect(h.store.snapshot.state[done.ranges[0].start]).toBe(AyahState.Memorized);
    expect(h.store.snapshot.state[far.start]).toBe(AyahState.Memorized);
    expect(h.savedPlan(key(0))!.find((t) => t.id === 'new')?.done).toBe(true);
    expect(h.store.log).toHaveLength(1);
  });

  test('two skips and a set-aside in one go each build on the one before', async () => {
    await setUp();
    const results = await h.act((s) => Promise.all([s.skipTask('old'), s.skipTask('new'), s.setAside({ unit: 'juz', n: 29 }, 'memorize', 7)]));
    expect(results).toEqual([true, true, { ok: true, warning: null }]);
    expect(h.store.plan).toEqual([]);
    expect(ids(h.store.skippedToday).sort()).toEqual(['new', 'old']);
    expect(h.store.asides.map((a) => a.id)).toEqual(['memorize:juz:29']);
    // What was saved is what is in memory.
    await h.restart();
    expect(h.store.plan).toEqual([]);
    expect(ids(h.store.skippedToday).sort()).toEqual(['new', 'old']);
    expect(h.store.asides).toHaveLength(1);
  });
});

describe('skip, "Today only" and frozen tasks', () => {
  test('skip, what it means for the day, undo, and a restart in between', async () => {
    await setUp();
    expect(h.store.skipMissesDay('old')).toBe(false);
    expect(await h.act((s) => s.skipTask('old'))).toBe(true);
    expect(ids(h.store.plan)).toEqual(['new']);
    expect(ids(h.store.skippedToday)).toEqual(['old']);
    // Skipping the last pending task with nothing recited is a missed day.
    expect(h.store.skipMissesDay('new')).toBe(true);
    expect(h.json<{ day: string; tasks: { id: string }[] }>('skips')).toMatchObject({ day: key(0), tasks: [{ id: 'old' }] });
    expect(ids(h.savedPlan(key(0)) as Task[])).toEqual(['new']);
    // No such pending task.
    expect(await h.act((s) => s.skipTask('old'))).toBe(false);
    expect(await h.act((s) => s.undoSkip('new'))).toBe(false);

    await h.restart();
    expect(ids(h.store.plan)).toEqual(['new']);
    expect(ids(h.store.skippedToday)).toEqual(['old']);
    expect(h.store.skipMissesDay('new')).toBe(true);

    expect(await h.act((s) => s.undoSkip('old'))).toBe(true);
    expect(ids(h.store.plan)).toEqual(['old', 'new']);
    expect(h.store.skippedToday).toEqual([]);

    // With something recited the day is kept whatever is skipped.
    await h.act((s) => s.completeTask('old', 'solid'));
    expect(h.store.skipMissesDay('new')).toBe(false);
  });

  test('a skipped task is first in line the next day, and the skip is forgotten', async () => {
    await setUp();
    const old = taskOf(h.store, 'old')!;
    await h.act((s) => s.skipTask('old'));
    await h.act((s) => s.completeTask('new', 'solid'));
    await h.advanceTo(at(1));
    expect(h.store.skippedToday).toEqual([]);
    expect(taskOf(h.store, 'old')!.ranges[0].start).toBe(old.ranges[0].start);
  });

  test('"Only review": new work is skipped, stays away through a rebuild and a restart, and comes back when cleared', async () => {
    await setUp();
    expect(h.store.todayOnlyOffered).toBe(true);
    expect(await h.act((s) => s.setTodayOnly('review'))).toBe(true);
    expect(ids(h.store.plan)).toEqual(['old']);
    expect(h.store.todayOnly).toEqual({ day: key(0), keep: 'review', kinds: ['new'] });
    expect(ids(h.store.skippedToday)).toEqual(['new']);
    expect(h.store.todayOnlyOffered).toBe(false);
    expect(h.json<{ only: unknown }>('skips')?.only).toEqual({ day: key(0), keep: 'review', kinds: ['new'] });

    // A progress edit rebuilds the pending tasks: the dropped kind stays dropped.
    const far = surahRange(2);
    await h.act((s) => s.markRanges([{ start: far.start, end: far.start + 6 }], AyahState.Memorized));
    expect(ids(h.store.plan)).not.toContain('new');
    await h.restart();
    expect(ids(h.store.plan)).not.toContain('new');
    expect(h.store.todayOnly?.keep).toBe('review');

    expect(await h.act((s) => s.clearTodayOnly())).toBe(true);
    expect(ids(h.store.plan)).toContain('new');
    expect(h.store.todayOnly).toBeNull();
    expect(h.store.skippedToday).toEqual([]);
    expect(await h.act((s) => s.clearTodayOnly())).toBe(false);
  });

  test('"Only new lines": old review is skipped, the recent review keeps the floor, and undoing its skip takes back all of it', async () => {
    await setUp();
    await h.act((s) => s.completeTask('new', 'solid'));
    await h.advanceTo(at(1));
    expect(ids(h.store.plan)).toEqual(['old', 'recent', 'new']);
    expect(await h.act((s) => s.setTodayOnly('new'))).toBe(true);
    expect(ids(h.store.plan)).toEqual(['recent', 'new']);
    expect(taskOf(h.store, 'recent')!.floor).toBe(true);
    expect(h.store.todayOnly?.kinds).toEqual(['old']);
    // The next day it is gone by itself.
    expect(await h.act((s) => s.undoSkip('old'))).toBe(true);
    expect(ids(h.store.plan)).toEqual(['old', 'recent', 'new']);
    expect(h.store.todayOnly).toBeNull();

    await h.act((s) => s.setTodayOnly('new'));
    await h.advanceTo(at(2));
    expect(h.store.todayOnly).toBeNull();
    expect(ids(h.store.plan)).toContain('old');
  });

  test('a rebuild keeps a completed task exactly as it was recited', async () => {
    await setUp();
    await h.act((s) => s.completeTask('old', 'shaky'));
    const frozen = taskOf(h.store, 'old')!;
    expect(frozen).toMatchObject({ done: true, rating: 'shaky' });

    // Each of these rebuilds today's pending tasks.
    await h.act((s) => s.setAside({ unit: 'surah', n: 77 }, 'memorize', 7));
    expect(taskOf(h.store, 'old')).toEqual(frozen);
    await h.act((s) => s.markRanges(frozen.ranges, AyahState.Memorized, 'weak'));
    expect(taskOf(h.store, 'old')).toEqual(frozen);
    await h.act((s) => s.startPause(3));
    expect(taskOf(h.store, 'old')).toEqual(frozen);
    await h.act((s) => s.endPause());
    expect(taskOf(h.store, 'old')).toEqual(frozen);
    // A settings change does not replan a day with something recited.
    const plan = h.store.plan;
    await h.act((s) => s.updateSettings({ ...s.settings, minutes: 60 }));
    expect(h.store.plan).toBe(plan);
    expect(h.store.settings.minutes).toBe(60);
    expect(h.json<PlanSettings>('plan_settings')?.minutes).toBe(60);
    // Never a second task of a completed kind.
    expect(h.store.plan.filter((t) => t.kind === 'old')).toHaveLength(1);
    expect(h.savedPlan(key(0))!.find((t) => t.id === 'old')).toMatchObject({ done: true, rating: 'shaky' });
  });

  test('a settings change with nothing recited replans today; a change of print alone does not', async () => {
    await setUp();
    const before = h.store.plan;
    h.clearWrites();
    await h.act((s) => s.updateSettings({ ...s.settings, mushaf: 'indopak-15' }));
    expect(h.store.plan).toBe(before);
    expect(h.written(/daily_plan/)).toEqual([]);
    expect(h.store.settings.mushaf).toBe('indopak-15');

    await h.act((s) => s.updateSettings({ ...s.settings, minutes: 10 }));
    expect(minutesOf(h.store.plan)).toBeLessThan(minutesOf(before));
    expect(h.savedPlan(key(0))).toEqual(JSON.parse(JSON.stringify(h.store.plan)));
  });
});

describe('"Do more"', () => {
  test('not while anything is pending', async () => {
    await setUp();
    expect(h.store.extras).toMatchObject({ new: null, review: null });
    h.clearWrites();
    expect(await h.act((s) => s.doMore('new'))).toBeNull();
    expect(await h.act((s) => s.doMore('review'))).toBeNull();
    expect(h.writes).toEqual([]);
  });

  test('after the day is done: added, kept through a restart, recited as its kind, and no more than MAX_EXTRAS', async () => {
    await setUp();
    await h.act((s) => s.completeTask('old', 'solid'));
    await h.act((s) => s.completeTask('new', 'solid'));
    expect(h.store.extras.left).toBe(MAX_EXTRAS);
    const offered = h.store.extras.new!;
    expect(offered).toBeTruthy();

    expect(await h.act((s) => s.doMore('new'))).toBe('extra-1');
    const extra = taskOf(h.store, 'extra-1')!;
    expect(extra).toMatchObject({ kind: 'new', extra: true, done: false, ranges: offered.ranges });
    expect(ids(h.store.plan)).toEqual(['old', 'new', 'extra-1']);
    expect(h.savedPlan(key(0))!.find((t) => t.id === 'extra-1')).toMatchObject({ kind: 'new', extra: true, done: false });
    // While it is pending nothing more is offered.
    expect(h.store.extras).toMatchObject({ new: null, review: null });

    await h.restart();
    expect(taskOf(h.store, 'extra-1')).toEqual(extra);

    const result = mustSave(await h.act((s) => s.completeTask('extra-1', 'solid')));
    expect(result).toMatchObject({ streakGrew: false });
    expect(h.store.log.map((r) => r.kind)).toEqual(['old', 'new', 'new']);
    expect(h.store.snapshot.state[extra.ranges[0].start]).toBe(AyahState.Memorized);
    expect(h.rows('SELECT kind FROM review_log ORDER BY id')).toEqual([{ kind: 'old' }, { kind: 'new' }, { kind: 'new' }]);

    // New lines do not use up extra review: two are still allowed.
    expect(h.store.extras.left).toBe(2);
    expect(await h.act((s) => s.doMore('review'))).toBe('extra-2');
    expect(taskOf(h.store, 'extra-2')).toMatchObject({ kind: 'old', extra: true });
    const walkBefore = h.store.agenda.walk;
    await h.act((s) => s.completeTask('extra-2', 'solid'));
    // Recited as old review: the walk moved on, saved with it.
    expect(h.store.agenda.walk).not.toBe(walkBefore);
    expect(h.json<number>('review_walk')).toBe(h.store.agenda.walk);
    // One more review is allowed (new lines did not count), then no more; new lines never stop.
    expect(h.store.extras.left).toBe(1);
    expect(await h.act((s) => s.doMore('review'))).toBe('extra-3');
    await h.act((s) => s.completeTask('extra-3', 'solid'));
    expect(h.store.extras).toMatchObject({ review: null, left: 0 });
    expect(await h.act((s) => s.doMore('review'))).toBeNull();
    expect(h.store.extras.new?.kind).toBe('new');
    expect(await h.act((s) => s.doMore('new'))).toBe('extra-4');
    expect(h.store.plan.filter((t) => t.extra && t.kind !== 'new')).toHaveLength(MAX_EXTRAS);

    // Tomorrow continues from where the extras left off.
    await h.advanceTo(at(1));
    expect(h.store.plan.some((t) => t.extra)).toBe(false);
    expect(taskOf(h.store, 'new')!.ranges[0].start).not.toBe(extra.ranges[0].start);
    expect(h.store.snapshot.state[taskOf(h.store, 'new')!.ranges[0].start]).not.toBe(AyahState.Memorized);
  });

  test('skipping a pending extra removes it and records no skip', async () => {
    await setUp({}, []);
    await h.act((s) => s.completeTask('new', 'solid'));
    await h.act((s) => s.doMore('new'));
    expect(await h.act((s) => s.skipTask('extra-1'))).toBe(true);
    expect(ids(h.store.plan)).toEqual(['new']);
    expect(h.store.skippedToday).toEqual([]);
    expect(h.store.agenda.skipDays).toEqual({});
    expect(ids(h.savedPlan(key(0)) as Task[])).toEqual(['new']);
    // It can be asked for again.
    expect(await h.act((s) => s.doMore('new'))).toBe('extra-1');
  });

  test('on a rest day: a session can be started, it survives a restart, and reciting it counts for the day', async () => {
    await setUp({ days: TUESDAY_OFF });
    await h.act((s) => s.completeTask('old', 'solid'));
    await h.advanceTo(at(1, 9));
    expect(h.store.plan).toEqual([]);
    expect(h.store.extras.left).toBe(MAX_EXTRAS);
    expect(h.store.extras.new).toBeTruthy();
    expect(h.store.extras.review).toBeTruthy();

    expect(await h.act((s) => s.doMore('review'))).toBe('extra-1');
    expect(h.store.plan.map((t) => [t.id, t.kind, t.done])).toEqual([['extra-1', 'old', false]]);
    await h.restart();
    expect(h.store.plan.map((t) => [t.id, t.kind, t.done])).toEqual([['extra-1', 'old', false]]);

    const result = mustSave(await h.act((s) => s.completeTask('extra-1', 'solid')));
    expect(result).toMatchObject({ streak: 2, streakGrew: true });
    expect(h.store.log.map((r) => [r.day, r.kind])).toEqual([
      [key(0), 'old'],
      [key(1), 'old'],
    ]);
    expect(h.savedPlan(key(1))).toMatchObject([{ id: 'extra-1', done: true }]);
  });

  test('on a day with nothing due: the review the next review day would begin with', async () => {
    // Only keeping what is known, all of it reviewed today: nothing is due.
    await setUp({ goal: 'keep' }, [{ juz: [30], confidence: 'solid', reviewedAt: at(0) }]);
    expect(h.store.plan).toEqual([]);
    // Only keeping, yet new lines can still be started ("Do more" never refuses them); review is offered too.
    expect(h.store.extras.new).toBeTruthy();
    expect(h.store.extras.review).toBeTruthy();
    expect(await h.act((s) => s.doMore('review'))).toBe('extra-1');
    expect(await h.act((s) => s.completeTask('extra-1', 'solid'))).toMatchObject({ streak: 1 });
    expect(h.store.log).toHaveLength(1);
    expect(h.savedPlan(key(0))).toMatchObject([{ id: 'extra-1', kind: 'old', done: true, extra: true }]);
  });

  test('a pending extra on a day with nothing planned is kept when a setting changes', async () => {
    await setUp({ days: TUESDAY_OFF });
    await h.advanceTo(at(1, 9));
    await h.act((s) => s.doMore('review'));
    const extra = taskOf(h.store, 'extra-1')!;

    await h.act((s) => s.updateSettings({ ...s.settings, minutes: 40 }));
    expect(h.store.settings.minutes).toBe(40);
    expect(h.store.plan).toEqual([extra]);
    expect(h.savedPlan(key(1))).toMatchObject([{ id: 'extra-1', done: false }]);

    await h.act((s) => s.resetPace());
    expect(h.store.plan).toEqual([extra]);
    expect(await h.act((s) => s.completeTask('extra-1', 'solid'))).not.toBeNull();
  });
});

describe('"Log a session"', () => {
  const mulk = surahRange(67);
  const naba = surahRange(78);
  const ayahsIn = (task: Task | undefined) => new Set((task?.ranges ?? []).flatMap((r) => Array.from({ length: r.end - r.start + 1 }, (_, i) => r.start + i)));

  test('new lines: recited as a task, in progress, the log, noor, the streak and the plan, and read back after a restart', async () => {
    // From the end, so Al-Mulk is not today's own new lines (in the default order it would be: Juz 29 from its start).
    await setUp({ direction: 'end', orderChosen: true });
    const lines = { start: mulk.start, end: mulk.start + 4 };
    const samples = h.json<{ samples: unknown[] }>('pace')?.samples.length ?? 0;
    const logged = await h.act((s) => s.logSession({ kind: 'new', ranges: [lines], rating: 'solid', minutes: 15 }));
    expect(logged).toMatchObject({ ok: true, title: 'Al-Mulk 1–5' });
    if (!logged.ok) return;
    expect(logged.result).toMatchObject({ streak: 1, streakGrew: true });

    expect(h.store.snapshot.state[lines.start]).toBe(AyahState.Memorized);
    expect(h.store.snapshot.state[lines.end + 1]).toBe(AyahState.NotStarted);
    expect(h.store.log).toEqual([expect.objectContaining({ day: key(0), kind: 'new', title: 'Al-Mulk 1–5', rating: 'solid', noor: logged.result.earned })]);
    expect(h.store.noor).toBe(logged.result.earned);
    expect(h.store.streak).toBe(1);
    // In today's plan as a done extra; today's own tasks are still there, pending, and leave the logged lines out.
    expect(taskOf(h.store, 'extra-1')).toMatchObject({ kind: 'new', extra: true, logged: true, done: true, rating: 'solid', minutes: 15 });
    expect(taskOf(h.store, 'new')).toMatchObject({ done: false });
    expect(taskOf(h.store, 'old')).toMatchObject({ done: false });
    expect(ayahsIn(taskOf(h.store, 'new')).has(lines.start)).toBe(false);
    // Untimed: no pace sample.
    expect(h.json<{ samples: unknown[] }>('pace')?.samples.length ?? 0).toBe(samples);
    // SQLite agrees: the log row, the progress and the plan.
    expect(h.rows('SELECT day, kind, title, rating FROM review_log')).toEqual([{ day: key(0), kind: 'new', title: 'Al-Mulk 1–5', rating: 'solid' }]);
    expect(h.savedPlan(key(0))).toEqual(JSON.parse(JSON.stringify(h.store.plan)));

    const before = published(h.store);
    await h.restart();
    expect(published(h.store)).toEqual(before);
    // Today's own new lines are still the ones "Memorize now" opens.
    expect(h.store.extras.pendingNew?.id).toBe('new');
  });

  test('review: the memorized ayahs, credited as review; today’s old review is still built, without them', async () => {
    await setUp();
    const logged = await h.act((s) => s.logSession({ kind: 'review', ranges: [naba], rating: 'shaky' }));
    expect(logged).toMatchObject({ ok: true, title: 'An-Naba' });
    expect(h.store.log.map((r) => [r.kind, r.rating])).toEqual([['old', 'shaky']]);
    expect(h.store.snapshot.reviewedAt[naba.start]).toBe(at(0));
    expect(taskOf(h.store, 'extra-1')).toMatchObject({ kind: 'old', logged: true, done: true });
    const old = taskOf(h.store, 'old');
    expect(old?.done).toBe(false);
    expect(ayahsIn(old).has(naba.start)).toBe(false);
  });

  test('a logged session names its log row, and Undo (deleting it) leaves the log as before', async () => {
    await setUp();
    const before = h.store.snapshot.reviewedAt[naba.start];
    const logged = await h.act((s) => s.logSession({ kind: 'review', ranges: [naba], rating: 'solid' }));
    if (!logged.ok) throw new Error(logged.message);
    expect(logged.result.entry).toBe(h.store.log[0].id);
    expect(await h.act((s) => s.deleteEntry(logged.result.entry!))).not.toBeNull();
    expect(h.store.log).toEqual([]);
    expect(h.store.snapshot.reviewedAt[naba.start]).toBe(before);
  });

  test('a stretch with nothing of that kind is refused, and nothing is written', async () => {
    await setUp();
    const saved = tables(h);
    h.clearWrites();
    expect(await h.act((s) => s.logSession({ kind: 'new', ranges: [naba], rating: 'solid' }))).toEqual({ ok: false, message: LOG_REFUSAL.new });
    expect(await h.act((s) => s.logSession({ kind: 'review', ranges: [mulk], rating: 'solid' }))).toEqual({ ok: false, message: LOG_REFUSAL.review });
    expect(h.writes).toEqual([]);
    expect(tables(h)).toEqual(saved);
    expect(h.store.log).toEqual([]);
  });

  test('exactly today’s task: that task is done, not a copy', async () => {
    await setUp();
    const fresh = taskOf(h.store, 'new')!;
    const logged = await h.act((s) => s.logSession({ kind: 'new', ranges: fresh.ranges, rating: 'solid' }));
    expect(logged.ok).toBe(true);
    expect(taskOf(h.store, 'new')).toMatchObject({ done: true, rating: 'solid' });
    expect(h.store.plan.some((t) => t.extra)).toBe(false);
  });

  test('the streak and History over days: a logged day is a recited day', async () => {
    await setUp();
    await h.act((s) => s.logSession({ kind: 'review', ranges: [naba], rating: 'solid' }));
    await h.advanceTo(at(1));
    expect(h.store.streak).toBe(1);
    await h.act((s) => s.logSession({ kind: 'review', ranges: [surahRange(79)], rating: 'solid' }));
    expect(h.store.streak).toBe(2);
    expect(h.store.log.map((r) => r.day)).toEqual([key(0), key(1)]);
    await h.restart();
    expect(h.store.streak).toBe(2);
    expect(h.store.log).toHaveLength(2);
  });
});

describe('lighter days', () => {
  test('startPause makes today small with no new lines, is saved, survives a restart; endPause brings the full day back', async () => {
    await setUp();
    await h.act((s) => s.completeTask('new', 'solid'));
    await h.advanceTo(at(1));
    const full = h.store.plan;
    expect(ids(full)).toEqual(['old', 'recent', 'new']);
    expect(h.store.pause).toBeNull();

    expect(await h.act((s) => s.startPause(3))).toBe(true);
    expect(h.store.pause).toEqual({ from: key(1), until: key(4), lastDay: key(3), daysLeft: 3, open: false });
    expect(ids(h.store.plan)).not.toContain('new');
    expect(h.store.plan.length).toBeGreaterThan(0);
    expect(minutesOf(h.store.plan)).toBeLessThanOrEqual(h.store.lighterMinutes + 3);
    expect(minutesOf(full)).toBeGreaterThan(h.store.lighterMinutes + 3);
    expect(h.json('pause')).toEqual({ periods: [{ from: key(1), until: key(4) }] });
    expect(h.savedPlan(key(1))).toEqual(JSON.parse(JSON.stringify(h.store.plan)));
    // A lighter day is never a missed one.
    expect(h.store.skipMissesDay(h.store.plan[0].id)).toBe(false);
    // The day plans no new lines, but asked for, they can still be memorized.
    expect(h.store.plan.some((t) => t.kind === 'new')).toBe(false);
    expect(h.store.extras.new?.kind).toBe('new');

    const before = published(h.store);
    await h.restart();
    expect(published(h.store)).toEqual(before);

    expect(await h.act((s) => s.endPause())).toBe(true);
    expect(h.store.pause).toBeNull();
    expect(ids(h.store.plan)).toEqual(['old', 'recent', 'new']);
    expect(h.store.plan).toEqual(full);
    expect(h.json<{ periods: unknown[] }>('pause')?.periods).toEqual([]);
    expect(await h.act((s) => s.endPause())).toBe(false);
    await h.restart();
    expect(h.store.pause).toBeNull();
    expect(h.store.plan).toEqual(full);
  });

  test('lengths: only 1 to 21 days or open-ended; "Today only" is taken back first', async () => {
    await setUp();
    expect(await h.act((s) => s.startPause(0))).toBe(false);
    expect(await h.act((s) => s.startPause(22))).toBe(false);
    expect(await h.act((s) => s.startPause(2.5))).toBe(false);
    expect(h.store.pause).toBeNull();
    expect(h.setting('pause')).toBeNull();

    await h.act((s) => s.setTodayOnly('new'));
    expect(await h.act((s) => s.startPause(null))).toBe(true);
    expect(h.store.pause).toMatchObject({ open: true, daysLeft: 21 });
    expect(h.store.todayOnly).toBeNull();
    // "Only new lines" on a day without new lines would have left it empty.
    expect(h.store.plan.length).toBeGreaterThan(0);
    expect(ids(h.store.plan)).not.toContain('new');
  });

  test('a paused day with nothing recited passes the streak and spends no freeze; without the pause the same days cost one', async () => {
    // Seven recited days earn a freeze (days 0 to 6).
    await setUp();
    await reciteDaily(7);
    expect(h.store.freezes).toBe(1);
    expect(h.store.streak).toBe(7);

    // Day 7: lighter days for three days, and nothing recited on any of them.
    await h.advanceTo(at(7));
    await h.act((s) => s.startPause(3));
    await h.advanceTo(at(10, 9));
    expect(sorted(h.store.pausedDays)).toEqual([key(7), key(8), key(9)]);
    expect(sorted(h.store.frozenDays)).toEqual([key(7), key(8), key(9)]);
    expect(h.store.freezes).toBe(1);
    expect(h.store.freezeNotice).toBeNull();
    expect(h.store.streak).toBe(7);
    expect(h.store.pause).toBeNull();
    // The welcome back knows they were lighter days, not missed ones.
    expect(h.store.status.away).toMatchObject({ missedDays: 0, pausedDays: 3 });
    // Settled through yesterday, and no day frozen.
    expect(h.json<{ held: number; frozen: string[]; through: string }>('freezes')).toMatchObject({ held: 1, frozen: [], through: key(9) });

    // The day after is an ordinary day, and reciting carries the streak on.
    expect(ids(h.store.plan)).toContain('new');
    expect(await h.act((s) => s.completeTask('old', 'solid'))).toMatchObject({ streak: 8, streakGrew: true });
    const before = published(h.store);
    await h.restart();
    expect(published(h.store)).toEqual(before);
  });

  test('the same gap without a pause: a freeze covers the first missed day, and the streak ends on the second', async () => {
    await setUp();
    await reciteDaily(7);
    await h.advanceTo(at(8, 9));
    expect(h.store.freezes).toBe(0);
    expect(sorted(h.store.frozenDays)).toEqual([key(7)]);
    expect(h.store.pausedDays.size).toBe(0);
    expect(h.store.streak).toBe(7);
    expect(h.store.freezeNotice).toEqual({ day: key(7), count: 1 });
    expect(h.json<{ held: number; frozen: string[] }>('freezes')).toMatchObject({ held: 0, frozen: [key(7)] });

    await h.act((s) => s.markFreezeSeen());
    expect(h.store.freezeNotice).toBeNull();
    expect(h.setting('freeze_seen')).toBe(key(7));

    // A second missed day has no freeze: the streak ends, and the freeze that could not save it is given back.
    await h.advanceTo(at(9, 9));
    expect(h.store.streak).toBe(0);
    expect(h.store.freezes).toBe(1);
    expect(sorted(h.store.frozenDays)).toEqual([]);
    expect(h.store.bestStreak).toBe(7);
  });

  test('a paused day that is recited is a recited day, not a paused one', async () => {
    await setUp();
    await h.act((s) => s.startPause(3));
    expect(sorted(h.store.pausedDays)).toEqual([key(0), key(1), key(2)]);
    await h.act((s) => s.completeTask('old', 'solid'));
    expect(sorted(h.store.pausedDays)).toEqual([key(1), key(2)]);
    expect(h.store.streak).toBe(1);
  });

  test('start over clears the pause with everything else', async () => {
    await setUp();
    await h.act((s) => s.completeTask('old', 'solid'));
    await h.act((s) => s.startPause(7));
    expect(h.store.pause).not.toBeNull();

    await h.act((s) => s.startOver());
    expect(h.store.onboarded).toBe(false);
    expect(h.store.pause).toBeNull();
    expect(h.store.pausedDays.size).toBe(0);
    expect(h.store.frozenDays.size).toBe(0);
    expect(h.store.agenda.pause).toBeUndefined();
    expect(h.store.plan).toEqual([]);
    expect(h.store.log).toEqual([]);
    expect(h.store.noor).toBe(0);
    expect(tables(h)).toEqual({ progress: [], log: [], plans: [], settings: [] });

    // And a new setup starts clean.
    await h.act((s) => s.finishOnboarding({ ...DEFAULT_SETTINGS, ...GOAL }, JUZ_30));
    expect(h.store.pause).toBeNull();
    expect(ids(h.store.plan)).toEqual(['old', 'new']);
    await h.restart();
    expect(h.store.pause).toBeNull();
    expect(h.store.onboarded).toBe(true);
  });
});

describe('set aside, goals and by heart', () => {
  test('set aside for review leaves the walk; bring back returns it; both are saved', async () => {
    await setUp();
    const naba = surahRange(78);
    const inOld = (plan: Task[]) => plan.some((t) => t.kind === 'old' && t.ranges.some((r) => r.start <= naba.end && r.end >= naba.start));
    expect(inOld(h.store.plan)).toBe(true);

    expect(await h.act((s) => s.setAside({ unit: 'surah', n: 78 }, 'review', 7))).toEqual({ ok: true, warning: null });
    expect(inOld(h.store.plan)).toBe(false);
    expect(h.store.asides).toMatchObject([{ id: 'review:surah:78', title: 'An-Naba', purpose: 'review', since: key(0), returnsOn: key(7) }]);
    expect(h.json<{ asides: { id: string }[] }>('set_aside')?.asides.map((a) => a.id)).toEqual(['review:surah:78']);
    expect(h.savedPlan(key(0))).toEqual(JSON.parse(JSON.stringify(h.store.plan)));
    // Nothing that is not a unit of the mushaf.
    expect(await h.act((s) => s.setAside({ unit: 'surah', n: 115 }, 'review', 7))).toBe(false);

    await h.restart();
    expect(h.store.asides).toHaveLength(1);
    expect(inOld(h.store.plan)).toBe(false);

    expect(await h.act((s) => s.bringBack('review:surah:78'))).toBe(true);
    expect(h.store.asides).toEqual([]);
    expect(inOld(h.store.plan)).toBe(true);
    expect(h.json<{ asides: unknown[] }>('set_aside')?.asides).toEqual([]);
    expect(await h.act((s) => s.bringBack('review:surah:78'))).toBe(false);
  });

  test('a set-aside comes back by itself on its day', async () => {
    await setUp();
    await h.act((s) => s.setAside({ unit: 'surah', n: 78 }, 'review', 7));
    await h.advanceTo(at(7, 9));
    expect(h.store.asides).toEqual([]);
    expect(h.store.returned).toMatchObject([{ id: 'review:surah:78', day: key(7), reason: 'time' }]);
    expect(h.json<{ asides: unknown[]; returned: { id: string }[] }>('set_aside')).toMatchObject({ asides: [], returned: [{ id: 'review:surah:78' }] });
  });

  test('goals: the status is one answer a day, whatever the hour the store last refreshed `now` (a relaunch moves no estimate)', async () => {
    await setUp();
    await h.act((s) => s.addGoal({ unit: 'surah', n: 67 }, shiftDay(key(0), 30)));
    await h.advanceTo(at(1, 0));
    expect(await h.act((s) => s.completeTask('old', 'solid'))).not.toBeNull();
    const live = h.store.goals;
    expect(live).toHaveLength(1);
    // Later the same day the store's `now` is wherever it was last refreshed; a launch reads the clock.
    await h.advanceTo(at(1, 23));
    await h.restart();
    expect(h.store.now).toBeGreaterThan(at(1, 22));
    expect(h.store.goals).toEqual(live);
  });

  test('goals: add puts its material first, move and remove are saved, and the cap refuses an eleventh', async () => {
    await setUp();
    const by = shiftDay(key(0), 30);
    expect(await h.act((s) => s.addGoal({ unit: 'surah', n: 67 }, by))).toEqual({ ok: true, message: null });
    expect(h.store.goals).toMatchObject([{ title: 'Al-Mulk', status: 'on-track', daysLeft: 30 }]);
    expect(h.store.status.goals).toBe(h.store.goals);
    // New lines now begin with the goal.
    expect(taskOf(h.store, 'new')!.ranges[0].start).toBe(surahRange(67).start);
    const id = h.store.goals[0].goal.id;
    expect(h.json<{ goals: { id: string; by: string }[] }>('goals')?.goals).toMatchObject([{ id, by }]);
    expect(h.savedPlan(key(0))).toEqual(JSON.parse(JSON.stringify(h.store.plan)));

    // The same one again, or a day that is not ahead, is refused with a line to show.
    const again = await h.act((s) => s.addGoal({ unit: 'surah', n: 67 }, by));
    expect(again.ok).toBe(false);
    expect(again.message).toBeTruthy();
    expect((await h.act((s) => s.addGoal({ unit: 'juz', n: 29 }, key(0)))).ok).toBe(false);

    const later = shiftDay(key(0), 60);
    expect(await h.act((s) => s.updateGoal(id, later))).toBe(true);
    expect(h.store.goals[0]).toMatchObject({ daysLeft: 60 });
    expect(h.json<{ goals: { by: string }[] }>('goals')?.goals[0].by).toBe(later);
    expect(await h.act((s) => s.updateGoal(id, key(0)))).toBe(false);
    expect(await h.act((s) => s.updateGoal('nope', later))).toBe(false);

    await h.restart();
    expect(h.store.goals).toMatchObject([{ title: 'Al-Mulk', daysLeft: 60 }]);

    // Ten open goals, and no more.
    for (let n = 68; n < 68 + MAX_GOALS - 1; n++) expect((await h.act((s) => s.addGoal({ unit: 'surah', n }, by))).ok).toBe(true);
    expect(h.store.goals).toHaveLength(MAX_GOALS);
    const saved = h.setting('goals');
    expect(await h.act((s) => s.addGoal({ unit: 'surah', n: 50 }, by))).toEqual({ ok: false, message: GOALS_FULL });
    expect(h.store.goals).toHaveLength(MAX_GOALS);
    expect(h.setting('goals')).toBe(saved);

    expect(await h.act((s) => s.removeGoal(id))).toBe(true);
    expect(h.store.goals).toHaveLength(MAX_GOALS - 1);
    expect(await h.act((s) => s.removeGoal(id))).toBe(false);
    expect((await h.act((s) => s.addGoal({ unit: 'surah', n: 50 }, by))).ok).toBe(true);
  });

  test('a goal set after something is recited is saved but today is not replanned', async () => {
    await setUp();
    await h.act((s) => s.completeTask('old', 'solid'));
    const plan = h.store.plan;
    h.clearWrites();
    expect((await h.act((s) => s.addGoal({ unit: 'surah', n: 67 }, shiftDay(key(0), 30)))).ok).toBe(true);
    expect(h.store.plan).toBe(plan);
    expect(h.written(/daily_plan/)).toEqual([]);
    expect(h.store.goals).toHaveLength(1);
    // Tomorrow begins with it.
    await h.advanceTo(at(1));
    expect(taskOf(h.store, 'new')!.ranges[0].start).toBe(surahRange(67).start);
  });

  test('a recitation that completes a goal names it, once, and it stays met', async () => {
    await setUp({}, [{ juz: [30], confidence: 'solid', reviewedAt: at(-3) }]);
    // An-Nas to Al-Mulk is the usual order from the end; Al-Qalam's neighbour Al-Mulk is two sections.
    await h.act((s) => s.addGoal({ unit: 'surah', n: 67 }, shiftDay(key(0), 30)));
    let met: string[] = [];
    const moved: { before: number; after: number; total: number; met: boolean }[] = [];
    for (let d = 0; d < 10 && !met.length; d++) {
      if (d) await h.advanceTo(at(d));
      // A review that day moves no goal: only memorizing does.
      const review = h.store.plan.find((t) => t.kind !== 'new' && !t.done);
      if (review) expect(mustSave(await h.act((s) => s.completeTask(review.id, 'solid'))).goalSteps).toEqual([]);
      const result = mustSave(await h.act((s) => s.completeTask('new', 'solid')));
      met = result?.goalsMet ?? [];
      for (const step of result?.goalSteps ?? []) {
        expect(step.title).toBe('Al-Mulk');
        moved.push({ before: step.before.kept, after: step.after.kept, total: step.after.total, met: step.met });
      }
    }
    expect(met).toEqual(['Al-Mulk']);
    // Each step begins where the last ended (nothing counted twice), and the last one meets it with every section.
    expect(moved.length).toBeGreaterThan(0);
    moved.forEach((step, i) => expect(step.before).toBe(i ? moved[i - 1].after : 0));
    expect(moved[moved.length - 1]).toMatchObject({ after: moved[0].total, met: true });
    expect(moved.slice(0, -1).every((step) => !step.met)).toBe(true);
    expect(h.store.goals).toMatchObject([{ title: 'Al-Mulk', status: 'met' }]);
    expect(h.json<{ goals: { met?: string }[] }>('goals')?.goals[0].met).toBe(dayKey(Date.now()));
    await h.restart();
    expect(h.store.goals).toMatchObject([{ status: 'met' }]);
  });

  test('by heart by itself: the short surahs known at setup leave daily review; one returned by hand stays returned', async () => {
    await setUp({}, JUZ_30, at(0), true);
    const titles = h.store.byHeart.map((v) => v.title);
    expect(titles).toContain('An-Nas');
    expect(titles).toContain('Al-Ikhlas');
    const naas = surahRange(114);
    const has = (plan: Task[], r: { start: number; end: number }) => plan.some((t) => t.ranges.some((x) => x.start <= r.end && x.end >= r.start));
    expect(has(h.store.plan, naas)).toBe(false);
    expect(h.json<{ auto: Record<string, string> }>('by_heart')?.auto[114]).toBe(key(0));
    const passages = h.store.byHeart.find((v) => v.title === 'An-Nas')!.passages;
    expect(await h.act((s) => s.reviewAgain(passages))).toBe(true);
    await h.advanceTo(at(1));
    await h.restart();
    expect(h.store.byHeart.map((v) => v.title)).not.toContain('An-Nas');
    expect(h.store.byHeart.map((v) => v.title)).toContain('Al-Ikhlas');
  });

  test('by heart: out of review, shown as held, checked after a year, and ended by a Shaky rating', async () => {
    // Set up 400 days before day 0 with three surahs, An-Naba marked by heart.
    await setUp({}, [{ surahs: [78, 79, 80], confidence: 'solid', reviewedAt: at(-403) }], at(-400));
    const naba = surahRange(78);
    const has = (plan: Task[]) => plan.some((t) => t.ranges.some((r) => r.start <= naba.end && r.end >= naba.start));
    expect(has(h.store.plan)).toBe(true);
    expect(await h.act((s) => s.markByHeart({ unit: 'surah', n: 78 }))).toBe(true);
    expect(has(h.store.plan)).toBe(false);
    expect(h.store.byHeart.map((v) => v.title)).toEqual(['An-Naba']);
    expect(h.store.snapshot.heart?.[naba.start]).toBe(1);
    expect(h.json<{ items: unknown[] }>('by_heart')?.items.length).toBeGreaterThan(0);
    // Nothing memorized in it: refused.
    expect(await h.act((s) => s.markByHeart({ unit: 'surah', n: 2 }))).toBe(false);
    await h.unmount();

    // More than a year later, on the same database: the yearly check is in old review.
    await open(at(0), h.raw);
    expect(h.store.byHeart.map((v) => v.title)).toEqual(['An-Naba']);
    const check = h.store.plan.find((t) => t.heartCheck)!;
    expect(check).toBeTruthy();
    expect(has([check])).toBe(true);

    const result = mustSave(await h.act((s) => s.completeTask(check.id, 'shaky')));
    expect(result?.leftByHeart).toEqual(['An-Naba']);
    expect(h.store.byHeart).toEqual([]);
    expect(h.store.snapshot.heart?.[naba.start] ?? 0).toBe(0);
    expect(h.json<{ items: unknown[] }>('by_heart')?.items).toEqual([]);
    await h.restart();
    expect(h.store.byHeart).toEqual([]);
  });

  test('by heart: a Solid check keeps it, and reviewAgain returns it to ordinary review', async () => {
    await setUp({}, [{ surahs: [78, 79, 80], confidence: 'solid', reviewedAt: at(-403) }], at(-400));
    await h.act((s) => s.markByHeart({ unit: 'surah', n: 78 }));
    await h.unmount();
    await open(at(0), h.raw);
    const check = h.store.plan.find((t) => t.heartCheck)!;
    const result = mustSave(await h.act((s) => s.completeTask(check.id, 'solid')));
    expect(result?.leftByHeart).toEqual([]);
    expect(h.store.byHeart.map((v) => v.title)).toEqual(['An-Naba']);

    const passages = h.store.byHeart.flatMap((v) => v.passages);
    expect(await h.act((s) => s.reviewAgain(passages))).toBe(true);
    expect(h.store.byHeart).toEqual([]);
    expect(await h.act((s) => s.reviewAgain(passages))).toBe(false);
    expect(h.json<{ items: unknown[] }>('by_heart')?.items).toEqual([]);
  });
});

describe('editMemorized', () => {
  // Owner's report, 2026-12-02: a session in Completed and History, and the same ayahs pending in Up next after an edit.
  const overlaps = (a: Task, b: Task) => a.ranges.some((r) => b.ranges.some((q) => r.start <= q.end && q.start <= r.end));
  const noRepeat = (store: Store) => {
    const done = store.plan.filter((t) => t.done);
    for (const t of store.plan.filter((x) => !x.done)) for (const d of done) expect(overlaps(t, d)).toBe(false);
  };
  const unmark = (store: Store, ranges: { start: number; end: number }[]) =>
    diffMemorized(store.snapshot, { known: withKnown(knownMask(store.snapshot), ranges, false) }, Date.now()).rows;

  test('lines logged today, then unmarked: never offered again today as new lines; back tomorrow', async () => {
    await setUp();
    const fresh = taskOf(h.store, 'new')!;
    const lines = { start: fresh.ranges[0].start, end: fresh.ranges[0].start + 2 };
    await h.act((s) => s.logSession({ kind: 'new', ranges: [lines], rating: 'solid' }));
    const logged = taskOf(h.store, 'extra-1')!;
    expect(logged.done).toBe(true);
    await h.act((s) => s.editMemorized(unmark(h.store, [lines])));
    expect(taskOf(h.store, 'extra-1')).toEqual(logged);
    expect(h.store.log).toHaveLength(1);
    noRepeat(h.store);
    await h.restart();
    noRepeat(h.store);
    // Tomorrow the plan offers them again as it would any line not memorized.
    await h.advanceTo(at(1));
    expect(h.store.plan.find((t) => t.kind === 'new' && !t.done && overlaps(t, logged))).toBeDefined();
  });

  test('Recite now over the start of today\u2019s new lines: today\u2019s new task moves past it, before and after reciting it', async () => {
    await setUp();
    const fresh = taskOf(h.store, 'new')!;
    const lines = { start: fresh.ranges[0].start, end: fresh.ranges[0].start + 2 };
    expect(await h.act((s) => s.reciteNow({ kind: 'new', ranges: [lines] }))).toEqual({ ok: true, id: 'extra-1' });
    const pending = h.store.plan.filter((t) => t.kind === 'new' && !t.done && t.id !== 'extra-1');
    for (const t of pending) expect(t.ranges.some((r) => r.start <= lines.end && lines.start <= r.end)).toBe(false);
    await h.act((s) => s.completeTask('extra-1', 'solid'));
    noRepeat(h.store);
    await h.restart();
    noRepeat(h.store);
  });

  test('a review recited today, then unmarked: not relearned again today', async () => {
    await setUp();
    await h.act((s) => s.completeTask('old', 'solid'));
    const old = taskOf(h.store, 'old')!;
    await h.act((s) => s.editMemorized(unmark(h.store, old.ranges)));
    expect(taskOf(h.store, 'old')).toEqual(old);
    noRepeat(h.store);
    await h.restart();
    expect(taskOf(h.store, 'old')).toEqual(old);
    noRepeat(h.store);
  });

  test('new lines rated Forgot are not offered again today by Do more either (QA P1)', async () => {
    await setUp();
    const fresh = taskOf(h.store, 'new')!;
    await h.act((s) => s.completeTask('new', 'weak'));
    const more = h.store.extras.new;
    if (more) for (const r of more.ranges) for (const q of fresh.ranges) expect(r.start <= q.end && q.start <= r.end).toBe(false);
  });

  test('new lines logged as Forgot: tried again tomorrow, not straight away', async () => {
    await setUp();
    const fresh = taskOf(h.store, 'new')!;
    const lines = { start: fresh.ranges[0].start, end: fresh.ranges[0].start + 2 };
    await h.act((s) => s.logSession({ kind: 'new', ranges: [lines], rating: 'weak' }));
    noRepeat(h.store);
    await h.advanceTo(at(1));
    expect(h.store.plan.find((t) => t.kind === 'new' && !t.done && t.ranges.some((r) => r.start <= lines.end && lines.start <= r.end))?.retry).toBe(true);
  });

  test('one transaction: a failure part way saves nothing and changes nothing in memory', async () => {
    await setUp();
    const rows = memorizedRows({ ranges: [juzRange(29)], strength: 0.9, reviewedDaysAgo: 2 }, at(0));
    // More rows than one statement holds, so there is a second statement to fail.
    expect(rows.length).toBeGreaterThan(400);
    const before = h.store;
    const saved = tables(h);
    h.failNext(/INSERT INTO ayah_progress/, 1);
    await expect(h.act((s) => s.editMemorized(rows))).rejects.toThrow('forced failure');
    expect(h.store).toBe(before);
    expect(tables(h)).toEqual(saved);
  });

  test('saved, and today rebuilt with completed tasks frozen', async () => {
    await setUp();
    await h.act((s) => s.completeTask('old', 'solid'));
    const frozen = taskOf(h.store, 'old')!;
    const pendingNew = taskOf(h.store, 'new')!;
    const juz29 = juzRange(29);
    const rows = memorizedRows({ ranges: [juz29], strength: 0.9, reviewedDaysAgo: 2 }, at(0));
    const had = count(h, 'ayah_progress');
    h.clearWrites();

    await h.act((s) => s.editMemorized(rows));
    expect(count(h, 'ayah_progress')).toBe(had + rows.length);
    expect(h.store.snapshot.state[juz29.start]).toBe(AyahState.Memorized);
    expect(h.store.snapshot.state[juz29.end]).toBe(AyahState.Memorized);
    // The completed task is the record of what was recited; the pending one was rebuilt past what is now known.
    expect(taskOf(h.store, 'old')).toEqual(frozen);
    expect(h.store.plan.filter((t) => t.kind === 'old')).toHaveLength(1);
    const rebuilt = taskOf(h.store, 'new');
    if (rebuilt) expect(rebuilt.ranges[0].start).not.toBe(pendingNew.ranges[0].start);
    expect(h.savedPlan(key(0))).toEqual(JSON.parse(JSON.stringify(h.store.plan)));
    expect(h.store.log).toHaveLength(1);

    // An edit with nothing in it does nothing at all.
    h.clearWrites();
    const same = h.store;
    await h.act((s) => s.editMemorized([]));
    expect(h.writes).toEqual([]);
    expect(h.store).toBe(same);

    const before = published(h.store);
    await h.restart();
    expect(published(h.store)).toEqual(before);
  });

  test('an edit that removes by-heart ayahs ends by heart, and one that completes a goal marks it met', async () => {
    await setUp();
    const naas = surahRange(114);
    const mulk = surahRange(67);
    await h.act((s) => s.markByHeart({ unit: 'surah', n: 114 }));
    await h.act((s) => s.addGoal({ unit: 'surah', n: 67 }, shiftDay(key(0), 30)));
    expect(h.store.byHeart).toHaveLength(1);

    const forget = [{ ayah_id: naas.start, state: AyahState.NotStarted, strength: 0, last_reviewed_at: 0, memorized_at: 0, updated_at: at(0) }];
    await h.act((s) => s.editMemorized([...forget, ...memorizedRows({ ranges: [mulk], strength: 0.9, reviewedDaysAgo: 0 }, at(0))]));
    expect(h.store.byHeart).toEqual([]);
    expect(h.json<{ items: unknown[] }>('by_heart')?.items).toEqual([]);
    expect(h.store.goals).toMatchObject([{ title: 'Al-Mulk', status: 'met' }]);
    expect(h.json<{ goals: { met?: string }[] }>('goals')?.goals[0].met).toBe(key(0));
  });
});

describe('midnight and the foreground', () => {
  test('midnight builds the new day once, and a foreground at the same moment does not build it again', async () => {
    await setUp();
    await h.act((s) => s.completeTask('new', 'solid'));
    h.clearWrites();
    const midnight = at(1, 0);
    // The timer and the app coming forward in the same instant: both ask for today's plan.
    await h.act(() => {
      h.tick(midnight);
      h.emit('active');
      h.emit('active');
    });
    expect(dayKey(h.store.now)).toBe(key(1));
    expect(h.written(/daily_plan/).map((w) => w.params[0])).toEqual([key(1)]);
    expect(ids(h.store.plan)).toEqual(['old', 'recent', 'new']);
    expect(h.store.plan.every((t) => !t.done)).toBe(true);
    expect(h.savedPlan(key(1))).toEqual(JSON.parse(JSON.stringify(h.store.plan)));
    // Yesterday's plan is kept as it ended.
    expect(h.savedPlan(key(0))!.map((t) => [t.id, t.done])).toEqual([
      ['old', false],
      ['new', true],
    ]);

    // Coming forward again the same day writes no plan, and keeps the very same one.
    const plan = h.store.plan;
    h.clearWrites();
    await h.background();
    h.setTime(at(1, 15));
    await h.foreground();
    expect(h.written(/daily_plan/)).toEqual([]);
    expect(h.store.plan).toEqual(plan);
    expect(h.store.now).toBe(at(1, 15));
  });

  test('away in the background for days: coming forward settles the freezes and builds today', async () => {
    await setUp();
    await reciteDaily(7);
    await h.background();
    h.setTime(at(8, 9));
    // In the background no timer ran: still the old day.
    expect(dayKey(h.store.now)).toBe(key(6));
    h.clearWrites();
    await h.foreground();
    expect(dayKey(h.store.now)).toBe(key(8));
    expect(h.store.freezes).toBe(0);
    expect(sorted(h.store.frozenDays)).toEqual([key(7)]);
    expect(h.store.streak).toBe(7);
    expect(h.written(/daily_plan/).map((w) => w.params[0])).toEqual([key(8)]);
    expect(h.store.plan.every((t) => !t.done)).toBe(true);
    // The midnight timer was armed again on coming forward.
    await h.advanceTo(at(9, 0, 1));
    expect(dayKey(h.store.now)).toBe(key(9));
    expect(h.store.streak).toBe(0);
  });

  test('closed for days: the launch settles the freezes before anything is shown', async () => {
    await setUp();
    await reciteDaily(7);
    await h.unmount();
    await open(at(8, 9), h.raw);
    expect(h.store.freezes).toBe(0);
    expect(sorted(h.store.frozenDays)).toEqual([key(7)]);
    expect(h.store.streak).toBe(7);
    expect(h.store.freezeNotice).toEqual({ day: key(7), count: 1 });
    expect(await h.act((s) => s.completeTask('old', 'solid'))).toMatchObject({ streak: 8 });
  });

  test('settling nightly and settling in one go after an absence end in the same place', async () => {
    await setUp();
    await reciteDaily(7);
    await h.advanceTo(at(12, 9));
    const nightly = { freezes: h.store.freezes, frozen: sorted(h.store.frozenDays), streak: h.store.streak, saved: h.json('freezes') };
    const first = h;

    await setUp();
    await reciteDaily(7);
    await h.unmount();
    await open(at(12, 9), h.raw);
    expect(h).not.toBe(first);
    expect({ freezes: h.store.freezes, frozen: sorted(h.store.frozenDays), streak: h.store.streak, saved: h.json('freezes') }).toEqual(nightly);
  });

  test('the app coming forward while a recitation is being saved loses neither', async () => {
    await setUp();
    await reciteDaily(6);
    await h.advanceTo(at(6));
    const result = await h.act(async (s) => {
      const saving = s.completeTask('old', 'solid');
      h.emit('active');
      return saving;
    });
    // The seventh day: the freeze is earned in the recitation's own transaction.
    expect(result).toMatchObject({ streak: 7, freezeEarned: true });
    expect(h.store.freezes).toBe(1);
    expect(h.json<{ held: number }>('freezes')?.held).toBe(1);
    expect(h.store.log).toHaveLength(7);
  });
});

describe('export, start over, restore', () => {
  /** A reciter with a little of everything saved, on day 1. */
  async function busy(): Promise<void> {
    await setUp();
    await h.act((s) => s.completeTask('old', 'solid', 0, 240));
    await h.act((s) => s.completeTask('new', 'solid', 0, 900));
    await h.act((s) => s.startReading({ by: 'amount', unit: 'juz', count: 1 }));
    await h.act((s) => s.logReading(7, 0, 60));
    await h.advanceTo(at(1));
    await h.act((s) => s.markByHeart({ unit: 'surah', n: 114 }));
    await h.act((s) => s.setAside({ unit: 'surah', n: 80 }, 'review', 14));
    await h.act((s) => s.addGoal({ unit: 'surah', n: 67 }, shiftDay(key(1), 40)));
    await h.act((s) => s.completeTask('recent', 'solid'));
    await h.act((s) => s.skipTask('old'));
    await h.act((s) => s.startPause(3));
  }

  test('export, start over, restore: the same state, in memory and in SQLite', async () => {
    await busy();
    const before = published(h.store);
    const saved = tables(h);
    const dump = await h.act((s) => s.exportData());
    expect(dump.log).toHaveLength(4);
    // As it goes to the server and comes back.
    const read = readBackup(JSON.parse(JSON.stringify(snapshotOf(dump, { at: Date.now(), device: 'test' }))));
    if (!read.ok) throw new Error(read.reason);
    expect(read.dropped).toBe(0);

    // A reading in progress belongs to the progress being replaced (Q-009): it never survives into another khatm.
    clockKv.set(SESSION_KEY, '{"v":1}');
    await h.act((s) => s.startOver());
    expect(clockKv.has(SESSION_KEY)).toBe(false);
    expect(h.store.onboarded).toBe(false);
    expect(h.store.plan).toEqual([]);
    expect(h.store.khatm.current).toBeNull();
    expect(h.store.byHeart).toEqual([]);
    expect(h.store.asides).toEqual([]);
    expect(h.store.goals).toEqual([]);
    expect(tables(h)).toEqual({ progress: [], log: [], plans: [], settings: [] });

    clockKv.set(SESSION_KEY, '{"v":1}');
    await h.act((s) => s.restoreFrom(read.backup));
    expect(clockKv.has(SESSION_KEY)).toBe(false);
    expect(h.store.ready).toBe(true);
    expect(h.store.failure).toBeNull();
    expect(published(h.store)).toEqual(before);
    expect(await h.act((s) => s.exportData())).toEqual(dump);
    // The log rows get new ids; everything else is the rows there were.
    expect(tables(h)).toEqual(saved);

    // And what a relaunch reads is the same again.
    await h.restart();
    expect(published(h.store)).toEqual(before);
    // The restored day goes on: what was recited is done, what was pending can be recited.
    const next = h.store.plan.find((t) => !t.done);
    if (next) expect(await h.act((s) => s.completeTask(next.id, 'solid'))).not.toBeNull();
  });

  test('a restore onto a phone that is in use replaces everything on it', async () => {
    await busy();
    const before = published(h.store);
    const dump = await h.act((s) => s.exportData());
    const backup = snapshotOf(dump, { at: Date.now(), device: 'test' });
    const first = h;

    // Another phone, set up differently and a day later.
    await setUp({ minutes: 10, goalJuz: [1, 2] }, [{ juz: [1], confidence: 'shaky', reviewedAt: at(-9) }], at(1));
    expect(h).not.toBe(first);
    await h.act((s) => s.completeTask(s.plan[0].id, 'solid'));
    await h.act((s) => s.restoreFrom(backup));
    expect(published(h.store)).toEqual(before);
    expect(await h.act((s) => s.exportData())).toEqual(dump);
  });

  test('a restore that cannot be saved changes nothing', async () => {
    await busy();
    const dump = await h.act((s) => s.exportData());
    const backup = snapshotOf(dump, { at: Date.now(), device: 'test' });
    // The phone has moved on since the backup was made.
    await h.act((s) => s.endPause());
    await h.act((s) => s.completeTask(s.plan.find((t) => !t.done)!.id, 'solid'));
    const before = h.store;
    const saved = tables(h);
    // Part way through the import, after the tables were emptied.
    h.failNext(/INSERT INTO review_log/);
    await expect(h.act((s) => s.restoreFrom(backup))).rejects.toThrow('forced failure');
    expect(h.store).toBe(before);
    expect(tables(h)).toEqual(saved);
    expect(h.store.failure).toBeNull();
  });

  const SETTINGS_KEYS = ['review_walk', 'skips', 'set_aside', 'long_ayah', 'by_heart', 'goals', 'pause', 'freezes', 'freeze_seen', 'khatm', 'pace', 'holds', 'asks', 'motive_hints', 'feedback', 'profile', 'friends'];
  const DAMAGE = ['{', '', 'null', '42', '"text"', '[1,2,3]', '{"periods":"x","tasks":7,"asides":{},"items":null,"goals":[null,{"id":3}],"day":"today","samples":"many","current":[],"held":"two","frozen":[5]}'];

  test.each(DAMAGE)('damaged JSON in every saved setting never stops the app opening: %j', async (damage) => {
    await busy();
    const progress = tables(h).progress;
    for (const k of SETTINGS_KEYS) h.corrupt(k, damage);
    await h.restart();
    expect(h.store.ready).toBe(true);
    expect(h.store.failure).toBeNull();
    expect(h.store.onboarded).toBe(true);
    // Progress and the log are not settings: untouched.
    expect(tables(h).progress).toEqual(progress);
    expect(h.store.log).toHaveLength(4);
    // The day goes on: something can be recited or added, and it saves.
    const pending = h.store.plan.find((t) => !t.done);
    const id = pending?.id ?? (await h.act((s) => s.doMore('review')));
    expect(id).toBeTruthy();
    expect(await h.act((s) => s.completeTask(id!, 'solid'))).not.toBeNull();
    await h.restart();
    expect(h.store.ready).toBe(true);
    expect(h.store.log).toHaveLength(5);
  });

  test.each(['review_walk', 'skips', 'set_aside', 'long_ayah', 'by_heart', 'goals', 'pause'])('a damaged %s alone loses only itself', async (damaged) => {
    await busy();
    const before = published(h.store);
    h.corrupt(damaged, '{"not":');
    await h.restart();
    expect(h.store.ready).toBe(true);
    expect(h.store.failure).toBeNull();
    // What the other keys hold is read as it was.
    if (damaged !== 'by_heart') expect(h.store.byHeart).toEqual(before.byHeart);
    if (damaged !== 'set_aside') expect(h.store.asides).toEqual(before.asides);
    if (damaged !== 'goals') expect(h.store.goals.map((g) => g.title)).toEqual(before.goals.map((g) => g.title));
    if (damaged !== 'pause') expect(h.store.pause).toEqual(before.pause);
    if (damaged !== 'skips') expect(ids(h.store.skippedToday)).toEqual(before.skipped);
    expect(h.store.log).toEqual(before.log);
    expect(Array.from(h.store.snapshot.state)).toEqual(before.state);
  });

  test('damaged plan settings read as the defaults, and the app opens', async () => {
    await busy();
    h.corrupt('plan_settings', '{"minutes":');
    await h.restart();
    expect(h.store.ready).toBe(true);
    expect(h.store.onboarded).toBe(true);
    expect(h.store.settings).toMatchObject({ goal: DEFAULT_SETTINGS.goal, minutes: DEFAULT_SETTINGS.minutes, days: DEFAULT_SETTINGS.days });
    expect(h.store.log).toHaveLength(4);
  });

  test('a damaged saved plan keeps what the log says was recited today and rebuilds the rest', async () => {
    await setUp();
    await h.act((s) => s.completeTask('new', 'solid'));
    h.raw.prepare('UPDATE daily_plan SET json = ? WHERE day = ?').run('[{"id":"old","kind":', key(0));
    await h.restart();
    expect(h.store.ready).toBe(true);
    expect(taskOf(h.store, 'new')).toMatchObject({ done: true, rating: 'solid' });
    // The log does not say which lines: the rest is rebuilt as on a day's first build, old review included.
    expect(pendingIds(h.store.plan)).toContain('old');
    expect(h.store.plan.filter((t) => t.kind === 'new')).toHaveLength(1);
    // Saved again, readable.
    expect(h.savedPlan(key(0))).toEqual(JSON.parse(JSON.stringify(h.store.plan)));
  });
});

describe('reading beside hifz', () => {
  test('a reading session: a log row and the khatm in one save, no progress, and the day counts', async () => {
    await setUp();
    await h.act((s) => s.startReading({ by: 'amount', unit: 'juz', count: 1 }));
    const progress = tables(h).progress;
    const plan = h.store.plan;
    h.clearWrites();

    const result = await h.act((s) => s.logReading(7, 0, 60));
    expect(result).toMatchObject({ range: { start: 1, end: 7 }, finished: false, streak: 1, streakGrew: true });
    expect(h.store.khatm.current?.position).toBe(8);
    expect(h.store.log).toMatchObject([{ kind: 'read', rating: 'read', day: key(0) }]);
    expect(h.store.streak).toBe(1);
    // Reading is not memorizing: no progress row, and the plan untouched.
    expect(h.written(/ayah_progress|daily_plan/)).toEqual([]);
    expect(tables(h).progress).toEqual(progress);
    expect(h.store.plan).toBe(plan);
    expect(h.json<{ current: { position: number } }>('khatm')?.current.position).toBe(8);
    expect(count(h, 'review_log')).toBe(1);
    // Nothing to record before where the reader stands.
    expect(await h.act((s) => s.logReading(3))).toBeNull();
    // Reading left today keeps the day when the last hifz task is skipped.
    await h.act((s) => s.skipTask('old'));
    expect(h.store.skipMissesDay('new')).toBe(false);

    await h.restart();
    expect(h.store.khatm.current?.position).toBe(8);
    expect(h.store.streak).toBe(1);
  });

  test("turning today off after something is recited keeps today's reading until tomorrow (Q-062)", async () => {
    await setUp();
    await h.act((s) => s.startReading({ by: 'amount', unit: 'juz', count: 1 }));
    await h.act((s) => s.logReading(3, 0, 30));
    const portion = h.store.reading?.portion;
    expect(portion).toBeTruthy();
    const off = h.store.settings.days.map((d, i) => (i === weekdayOf(key(0)) ? false : d));
    await h.act((s) => s.updateSettings({ ...s.settings, days: off }));
    // Applies from tomorrow: today began as a reading day, and stays one.
    expect(h.store.reading?.portion).toEqual(portion);
    expect(h.store.reading?.left).toBeTruthy();
  });

  test('a reading session that cannot be saved changes nothing', async () => {
    await setUp();
    await h.act((s) => s.startReading({ by: 'amount', unit: 'juz', count: 1 }));
    const before = h.store;
    const saved = tables(h);
    h.failNext(/INSERT INTO settings/);
    await expect(h.act((s) => s.logReading(7, 0, 60))).rejects.toThrow('forced failure');
    expect(h.store).toBe(before);
    expect(tables(h)).toEqual(saved);
    expect(await h.act((s) => s.logReading(7, 0, 60))).not.toBeNull();
  });

  test('a reading-only reciter has no hifz plan, pause or goals', async () => {
    await open();
    await h.act((s) => s.finishOnboarding({ ...DEFAULT_SETTINGS, goal: 'keep', hifz: false }, [], { by: 'amount', unit: 'hizb', count: 1 }));
    expect(h.store.plan).toEqual([]);
    expect(h.store.reading?.portion).toBeTruthy();
    expect(await h.act((s) => s.startPause(3))).toBe(false);
    expect(await h.act((s) => s.addGoal({ unit: 'surah', n: 67 }, shiftDay(key(0), 30)))).toEqual({ ok: false, message: 'Goals are for memorizing.' });
    expect(h.store.extras).toMatchObject({ new: null, review: null, left: 0 });
    await h.advanceTo(at(1));
    expect(h.store.plan).toEqual([]);
  });

  test('a reader with memorized lines still gets no hifz task when the agenda changes', async () => {
    await open();
    await h.act((s) => s.finishOnboarding({ ...DEFAULT_SETTINGS, goal: 'keep', hifz: false }, JUZ_30, { by: 'amount', unit: 'hizb', count: 1 }));
    expect(h.store.plan).toEqual([]);
    await h.act((s) => s.markByHeart({ unit: 'surah', n: 114 }));
    expect(h.store.plan).toEqual([]);
    expect(h.savedPlan(key(0))).toEqual([]);
    await h.restart();
    expect(h.store.plan).toEqual([]);
  });
});

describe('rating parts of a recitation', () => {
  const progressOf = (id: number) => h.rows<{ strength: number; last_reviewed_at: number }>('SELECT strength, last_reviewed_at FROM ayah_progress WHERE ayah_id = ?', id)[0];

  test('each part saves its own strength; the log keeps the worst; the plan keeps the parts through a restart', async () => {
    await setUp();
    const old = taskOf(h.store, 'old')!;
    const [run] = old.ranges;
    // The task's first ayah rated Forgot, the rest Solid.
    const forgot = { start: run.start, end: run.start };
    const result = mustSave(await h.act((s) => s.completeTask('old', 'solid', 0, null, [{ ranges: [forgot], rating: 'weak' }])));
    expect(result).not.toBeNull();
    expect(progressOf(forgot.start).strength).toBeCloseTo(0.3, 6);
    const rest = old.ranges.flatMap((r) => (r.end > forgot.end ? [Math.max(r.start, forgot.end + 1)] : []));
    expect(rest.length).toBeGreaterThan(0);
    for (const id of rest) expect(progressOf(id).strength).toBeGreaterThanOrEqual(0.9);
    expect(h.rows('SELECT kind, rating FROM review_log')).toEqual([{ kind: 'old', rating: 'weak' }]);
    const saved = h.savedPlan(key(0))!.find((t) => t.id === 'old') as unknown as Task;
    expect(saved).toMatchObject({ done: true, rating: 'weak', restRating: 'solid', parts: [{ ranges: [forgot], rating: 'weak' }] });
    await h.restart();
    expect(taskOf(h.store, 'old')).toMatchObject({ done: true, rating: 'weak', restRating: 'solid', parts: [{ ranges: [forgot], rating: 'weak' }] });
  });
});

describe('stopped early', () => {
  const progressOf = (store: Store) => ({
    state: Array.from(store.snapshot.state),
    strength: Array.from(store.snapshot.strength),
    reviewedAt: Array.from(store.snapshot.reviewedAt),
    memorizedAt: Array.from(store.snapshot.memorizedAt),
  });

  test('new lines: only the ayahs before the stop are memorized; the rest are tomorrow’s first, and today builds no second new task', async () => {
    await setUp();
    const fresh = taskOf(h.store, 'new')!;
    const first = fresh.ranges[0].start;
    const stop = stopPoints(fresh)[1].upTo;
    const result = mustSave(await h.act((s) => s.completeTask('new', 'solid', 0, null, null, stop)));
    const trimmed = stoppedTask(fresh, stop)!;
    expect(result?.earned).toBe(trimmed.noor);
    expect(h.store.snapshot.state[first]).toBe(AyahState.Memorized);
    expect(h.store.snapshot.state[stop]).toBe(AyahState.Memorized);
    for (let id = stop + 1; id <= fresh.ranges[fresh.ranges.length - 1].end; id++) expect(h.store.snapshot.state[id]).toBe(AyahState.NotStarted);
    // The plan holds the trimmed task, done; the log names what was recited.
    expect(h.store.plan.filter((t) => t.kind === 'new')).toEqual([{ ...trimmed, done: true, rating: 'solid', earned: trimmed.noor, fp: expect.any(String) }]);
    expect(h.rows('SELECT kind, title, noor FROM review_log')).toEqual([{ kind: 'new', title: trimmed.title, noor: trimmed.noor }]);
    expect(h.savedPlan(key(0))).toEqual(JSON.parse(JSON.stringify(h.store.plan)));
    // A rebuild today (a settings change) keeps it as recited and adds no second new task.
    await h.act((s) => s.updateSettings({ ...s.settings, minutes: s.settings.minutes + 5 }));
    expect(h.store.plan.filter((t) => t.kind === 'new')).toEqual([{ ...trimmed, done: true, rating: 'solid', earned: trimmed.noor, fp: expect.any(String) }]);

    await h.advanceTo(at(1));
    expect(taskOf(h.store, 'new')!.ranges[0].start).toBe(stop + 1);
  });

  test('old review: the passages after the stop are not reviewed, and the walk goes on from the stop; the same after a restart', async () => {
    await setUp();
    const old = taskOf(h.store, 'old')!;
    const stop = stopPoints(old)[0].upTo;
    const before = progressOf(h.store);
    await h.act((s) => s.completeTask('old', 'solid', 0, null, null, stop));
    expect(h.store.agenda.walk).toBe(stop + 1);
    expect(h.json<number>('review_walk')).toBe(stop + 1);
    expect(h.store.snapshot.reviewedAt[stop]).toBe(at(0));
    for (let id = stop + 1; id <= old.ranges[old.ranges.length - 1].end; id++) expect(h.store.snapshot.reviewedAt[id]).toBe(before.reviewedAt[id]);
    const done = taskOf(h.store, 'old')!;
    expect(done).toMatchObject({ done: true, ranges: [{ start: old.ranges[0].start, end: stop }], resume: stop + 1, subtitle: '1 section' });
    const shown = published(h.store);
    await h.restart();
    expect(published(h.store)).toEqual(shown);

    await h.advanceTo(at(1));
    expect(taskOf(h.store, 'old')!.pieces![0].ranges[0].start).toBe(stop + 1);
  });

  test('recent review: the passages before the stop are reviewed, the rest still due', async () => {
    await setUp();
    // Al-Mulk, learned today (a logged session): recent review from tomorrow.
    await h.act((s) => s.logSession({ kind: 'new', ranges: [surahRange(67)], rating: 'solid' }));
    await h.advanceTo(at(1));
    const recent = taskOf(h.store, 'recent')!;
    const points = stopPoints(recent);
    expect(points.length).toBeGreaterThan(1);
    const before = progressOf(h.store);
    const walk = h.store.agenda.walk;
    await h.act((s) => s.completeTask('recent', 'solid', 0, null, null, points[0].upTo));
    // Recent review never moves the walk.
    expect(h.store.agenda.walk).toBe(walk);
    const done = taskOf(h.store, 'recent')!;
    expect(done).toMatchObject({ done: true, title: points[0].title, subtitle: '1 section' });
    expect(h.store.snapshot.reviewedAt[points[0].upTo]).toBe(at(1));
    expect(h.store.snapshot.reviewedAt[points[1].upTo]).toBe(before.reviewedAt[points[1].upTo]);
  });

  test('deleting a partial recitation gives exactly the history without it', async () => {
    await setUp();
    const before = progressOf(h.store);
    const walk = h.store.agenda.walk;
    const old = taskOf(h.store, 'old')!;
    const fresh = taskOf(h.store, 'new')!;
    await h.act((s) => s.completeTask('old', 'solid', 0, 240, null, stopPoints(old)[1].upTo));
    await h.act((s) => s.completeTask('new', 'shaky', 0, null, null, stopPoints(fresh)[2].upTo));
    expect(h.store.log).toHaveLength(2);
    expect(await h.act((s) => s.deletionOf(h.store.log[1].id!))).toBe('exact');
    await h.act((s) => s.deleteEntry(h.store.log[1].id!));
    await h.act((s) => s.deleteEntry(h.store.log[0].id!));
    expect(progressOf(h.store)).toEqual(before);
    expect(h.store.agenda.walk).toBe(walk);
    expect(h.store.log).toEqual([]);
    expect(h.store.noor).toBe(0);
    expect(h.json<{ samples: unknown[] }>('pace')?.samples).toHaveLength(0);
    // Both tasks are pending again, whole, as they were planned.
    expect(taskOf(h.store, 'old')).toMatchObject({ done: false, title: old.title, ranges: old.ranges });
    expect(taskOf(h.store, 'new')).toMatchObject({ done: false, title: fresh.title, ranges: fresh.ranges });
  });

  test('at every stop point and rating, recite then delete is never having recited: progress, walk and plan', async () => {
    await setUp();
    const before = progressOf(h.store);
    const plan = h.store.plan;
    const walk = h.store.agenda.walk;
    const ratings = ['solid', 'shaky', 'weak'] as const;
    for (const id of ['old', 'new'] as const) {
      const task = taskOf(h.store, id)!;
      for (const [i, point] of stopPoints(task).entries()) {
        await h.act((s) => s.completeTask(id, ratings[i % 3], 0, null, null, point.upTo));
        expect(taskOf(h.store, id)!.done).toBe(true);
        await h.act((s) => s.deleteEntry(h.store.log[0].id!));
        expect(progressOf(h.store)).toEqual(before);
        expect(h.store.agenda.walk).toBe(walk);
        expect(h.store.plan).toEqual(plan);
      }
    }
    expect(count(h, 'review_log')).toBe(0);
    expect(h.savedPlan(key(0))).toEqual(JSON.parse(JSON.stringify(plan)));
  });

  test('a stop the task does not have credits nothing and writes nothing', async () => {
    await setUp();
    const saved = tables(h);
    const old = taskOf(h.store, 'old')!;
    expect(await h.act((s) => s.completeTask('old', 'solid', 0, null, null, old.ranges[0].start))).toEqual({ refused: 'nothing' });
    expect(tables(h)).toEqual(saved);
    expect(taskOf(h.store, 'old')!.done).toBe(false);
  });

  test('its last stop is the whole task, exactly as without one', async () => {
    await setUp();
    const fresh = taskOf(h.store, 'new')!;
    const points = stopPoints(fresh);
    await h.act((s) => s.completeTask('new', 'solid', 0, null, null, points[points.length - 1].upTo));
    expect(taskOf(h.store, 'new')).toEqual({ ...fresh, done: true, rating: 'solid', earned: fresh.noor, fp: expect.any(String) });
  });
});

describe('teacher checks', () => {
  const NABA = surahRange(78);
  const MULK = surahRange(67);
  const progressOf = (id: number) => h.rows<{ state: number; strength: number; last_reviewed_at: number }>('SELECT state, strength, last_reviewed_at FROM ayah_progress WHERE ayah_id = ?', id)[0];

  test('applies to memorized ayahs on the check’s day, with no log row, noor or streak, once', async () => {
    await setUp();
    const noor = h.store.noor;
    const result = await h.act((s) => s.applyCheck({ id: 'c1', range: NABA, rating: 'weak', day: key(-1) }));
    expect(result).toEqual({ status: 'applied', applied: NABA.end - NABA.start + 1, newer: 0, notMemorized: 0 });
    for (const id of [NABA.start, NABA.end]) {
      expect(progressOf(id)).toEqual({ state: AyahState.Memorized, strength: 0.3, last_reviewed_at: at(-1) });
      expect(h.store.snapshot.reviewedAt[id]).toBe(at(-1));
    }
    expect(count(h, 'review_log')).toBe(0);
    expect(h.store.noor).toBe(noor);
    expect(h.store.streak).toBe(0);
    expect(h.store.log).toEqual([]);
    expect(h.json<{ answers: { id: string; how: string }[] }>('teacher_checks')?.answers).toEqual([{ id: 'c1', how: 'applied', on: key(0) }]);
    expect(h.store.teacherChecks.answers.map((a) => a.id)).toEqual(['c1']);

    // Once: a second apply writes nothing.
    h.clearWrites();
    expect(await h.act((s) => s.applyCheck({ id: 'c1', range: NABA, rating: 'solid', day: key(-1) }))).toEqual({ status: 'already' });
    expect(h.written(/ayah_progress|settings/)).toEqual([]);
    expect(progressOf(NABA.start).strength).toBe(0.3);

    // A restart reads the same answer back.
    await h.restart();
    expect(h.store.teacherChecks.answers.map((a) => a.id)).toEqual(['c1']);
  });

  test('never marks anything memorized', async () => {
    await setUp();
    const result = await h.act((s) => s.applyCheck({ id: 'c2', range: MULK, rating: 'solid', day: key(-1) }));
    expect(result).toMatchObject({ status: 'applied', applied: 0, notMemorized: MULK.end - MULK.start + 1 });
    expect(h.rows('SELECT ayah_id FROM ayah_progress WHERE ayah_id BETWEEN ? AND ?', MULK.start, MULK.end)).toEqual([]);
    expect(h.store.snapshot.state[MULK.start]).toBe(AyahState.NotStarted);
  });

  test('a check older than the student’s own recitation of those ayahs updates nothing', async () => {
    await setUp();
    const old = taskOf(h.store, 'old')!;
    await h.act((s) => s.completeTask('old', 'solid'));
    const [run] = old.ranges;
    const before = progressOf(run.start);
    const result = await h.act((s) => s.applyCheck({ id: 'c3', range: run, rating: 'weak', day: key(-1) }));
    expect(result).toEqual({ status: 'applied', applied: 0, newer: run.end - run.start + 1, notMemorized: 0 });
    expect(progressOf(run.start)).toEqual(before);
    expect(h.store.snapshot.strength[run.start]).toBeCloseTo(before.strength, 6);
  });

  test('a commit that fails changes nothing, and it can be applied again', async () => {
    await setUp();
    const before = h.store;
    const saved = tables(h);
    h.failNext(/INSERT INTO ayah_progress/);
    await expect(h.act((s) => s.applyCheck({ id: 'c4', range: NABA, rating: 'weak', day: key(-1) }))).rejects.toThrow('forced failure');
    expect(h.store).toBe(before);
    expect(tables(h)).toEqual(saved);
    expect(await h.act((s) => s.applyCheck({ id: 'c4', range: NABA, rating: 'weak', day: key(-1) }))).toMatchObject({ status: 'applied' });
  });

  test('today’s pending tasks follow the new strengths; what is done stays as it was', async () => {
    await setUp();
    await h.act((s) => s.completeTask('new', 'solid'));
    const done = taskOf(h.store, 'new');
    await h.act((s) => s.applyCheck({ id: 'c5', range: juzRange(30), rating: 'weak', day: key(-1) }));
    expect(taskOf(h.store, 'new')).toEqual(done);
    expect(h.savedPlan(key(0))).toEqual(JSON.parse(JSON.stringify(h.store.plan)));
  });

  test('"Not now" and the automatic switch are saved', async () => {
    await setUp();
    expect(h.store.teacherChecks).toEqual({ auto: false, answers: [] });
    await h.act((s) => s.declineCheck('c6'));
    await h.act((s) => s.setAutoChecks(true));
    expect(h.json('teacher_checks')).toEqual({ auto: true, answers: [{ id: 'c6', how: 'declined', on: key(0) }] });
    // Declined, it can still be applied.
    expect(await h.act((s) => s.applyCheck({ id: 'c6', range: NABA, rating: 'shaky', day: key(-1) }))).toMatchObject({ status: 'applied' });
    await h.restart();
    expect(h.store.teacherChecks).toEqual({ auto: true, answers: [{ id: 'c6', how: 'applied', on: key(0) }] });
    // Start over forgets it.
    await h.act((s) => s.startOver());
    expect(h.store.teacherChecks).toEqual({ auto: false, answers: [] });
  });
});

describe('mushaf marks', () => {
  test('a mark, or an answer about teacher checks, alone gives the backup something new to save', async () => {
    await setUp();
    let token = h.store.saved;
    await h.act((s) => s.toggleBookmark(10));
    expect(h.store.saved).not.toBe(token);
    token = h.store.saved;
    await h.act((s) => s.setAutoChecks(true));
    expect(h.store.saved).not.toBe(token);
  });

  test('bookmarks and highlights are saved, read back, and cleared by start over, without touching the plan', async () => {
    await setUp();
    const plan = h.store.plan;
    expect(h.store.marks).toEqual({ bookmarks: [], highlights: [] });
    await h.act((s) => s.toggleBookmark(10));
    await h.act((s) => s.toggleBookmark(20));
    await h.act((s) => s.toggleBookmark(10));
    await h.act((s) => s.setHighlight(5, 'gold'));
    await h.act((s) => s.setHighlight(5, 'blue'));
    await h.act((s) => s.setHighlight(6, 'coral'));
    await h.act((s) => s.setHighlight(6, null));
    const expected = { bookmarks: [{ ayah: 20, day: key(0) }], highlights: [{ ayah: 5, color: 'blue', day: key(0) }] };
    expect(h.store.marks).toEqual(expected);
    expect(h.json('mushaf_marks')).toEqual(expected);
    expect(h.store.plan).toEqual(plan);
    await h.restart();
    expect(h.store.marks).toEqual(expected);
    await h.act((s) => s.startOver());
    expect(h.store.marks).toEqual({ bookmarks: [], highlights: [] });
  });
});

describe('the timer line', () => {
  test('is remembered for the day in the hints', async () => {
    await setUp();
    expect(h.store.motiveHints.timerNoted).toBeUndefined();
    await h.act((s) => s.markTimerNoted());
    expect(h.store.motiveHints.timerNoted).toBe(key(0));
    await h.restart();
    expect(h.store.motiveHints.timerNoted).toBe(key(0));
  });
});

describe('the schedule as it was (lib/schedule)', () => {
  test('kept from setup; a change of days takes effect today while nothing is recited, tomorrow once something is (D1); kept over a restart', async () => {
    await setUp();
    const today = dayKey(Date.now());
    const before = h.store.settings.days;
    expect(daysOn(h.store.schedule, today)).toEqual(before);
    const fewer = before.map((on, i) => (i === 0 ? !on : on));
    // Nothing recited yet: today is judged by the new days, as today's plan already is.
    await h.act((s) => s.updateSettings({ ...h.store.settings, days: fewer }));
    expect(daysOn(h.store.schedule, today)).toEqual(fewer);
    // Once something is recited, a change waits for tomorrow: today keeps the days it was recited under.
    await h.act((s) => s.completeTask(h.store.plan[0].id, 'solid'));
    await h.act((s) => s.updateSettings({ ...h.store.settings, days: before }));
    expect(daysOn(h.store.schedule, today)).toEqual(fewer);
    expect(daysOn(h.store.schedule, shiftDay(today, 1))).toEqual(before);
    await h.restart();
    expect(daysOn(h.store.schedule, shiftDay(today, 1))).toEqual(before);
    expect(daysOn(h.store.schedule, shiftDay(today, -1))).toBeNull();
  });

  test('today made a rest day before reciting: shown as rest today and judged as rest tomorrow; the streak holds (Q-001)', async () => {
    await setUp({ days: [true, true, true, true, true, true, true] });
    for (const d of [0, 1]) {
      if (Date.now() < at(d)) await h.advanceTo(at(d));
      await h.act((s) => s.completeTask(h.store.plan[0].id, 'solid'));
    }
    await h.advanceTo(at(2, 9));
    await h.act((s) => s.updateSettings({ ...h.store.settings, days: restOnWeekdayOf(key(2)) }));
    expect(h.store.plan).toEqual([]);
    await h.advanceTo(at(3, 9));
    expect(h.store.streak).toBe(2);
    expect(h.store.frozenDays.has(key(2))).toBe(false);
    expect(daysOn(h.store.schedule, key(2))?.[weekdayOf(key(2))]).toBe(false);
  });
  test('start over forgets the schedule: setup again keeps the new days from today, also after a restart', async () => {
    await setUp({ days: [true, true, true, true, true, true, true] });
    const today = dayKey(Date.now());
    await h.act((s) => s.startOver());
    expect(h.store.schedule).toEqual([]);
    const fresh = [false, true, true, true, true, true, false];
    await h.act((s) => s.finishOnboarding({ ...DEFAULT_SETTINGS, ...GOAL, days: fresh }, JUZ_30));
    expect(daysOn(h.store.schedule, today)).toEqual(fresh);
    await h.restart();
    expect(daysOn(h.store.schedule, today)).toEqual(fresh);
  });
  /** Every day set except the weekday of `day`. */
  const restOnWeekdayOf = (day: string) => [0, 1, 2, 3, 4, 5, 6].map((i) => i !== weekdayOf(day));

  test('a change of days never alters a streak already earned: a past miss stays a miss, also after a restart', async () => {
    await setUp({ days: [true, true, true, true, true, true, true] });
    await reciteDaily(2); // days 0 and 1
    // Day 2 missed (no freeze held yet); day 3 recited.
    await h.advanceTo(at(3));
    await h.act((s) => s.completeTask('old', 'solid'));
    expect(h.store.streak).toBe(1);
    expect(h.store.bestStreak).toBe(2);
    // Day 2's weekday made a rest day: it takes effect tomorrow, and day 2 was a set day when it was missed.
    await h.act((s) => s.updateSettings({ ...h.store.settings, days: restOnWeekdayOf(key(2)) }));
    expect(h.store.streak).toBe(1);
    expect(h.store.bestStreak).toBe(2);
    await h.restart();
    expect(h.store.streak).toBe(1);
    expect(h.store.bestStreak).toBe(2);
    // A week on (day 9 has day 2's weekday): now a rest day, passed over.
    await reciteDaily(5, 4); // days 4 to 8
    await h.advanceTo(at(10));
    // Whatever the day holds: after a week of whole surahs (plan.ts walkWhole) nothing old may be due yet.
    const result = mustSave(await h.act((s) => s.completeTask(s.plan[0].id, 'solid')));
    expect(result).not.toBeNull();
    expect(h.store.streak).toBe(7);
    expect(sorted(h.store.frozenDays)).toEqual([]);
  });

  test('a freeze spent on a day stays spent when that weekday becomes a rest day', async () => {
    await setUp({ days: [true, true, true, true, true, true, true] });
    await reciteDaily(7); // days 0 to 6: a freeze earned
    expect(h.store.freezes).toBe(1);
    // Day 7 missed; on day 8 the freeze covers it.
    await h.advanceTo(at(8, 9));
    expect(sorted(h.store.frozenDays)).toEqual([key(7)]);
    expect(h.store.freezes).toBe(0);
    await h.act((s) => s.completeTask('old', 'solid'));
    expect(h.store.streak).toBe(8);
    await h.act((s) => s.updateSettings({ ...h.store.settings, days: restOnWeekdayOf(key(7)) }));
    await h.advanceTo(at(9, 9));
    await h.restart();
    expect(sorted(h.store.frozenDays)).toEqual([key(7)]);
    expect(h.store.freezes).toBe(0);
    expect(h.store.streak).toBe(8);
  });

  test('the Perfect week award reads the frozen and lighter days and the days as they were', async () => {
    await setUp({ days: [true, true, true, true, true, true, true] });
    // From the first Monday on or after day 7, so a freeze is held for a miss in it.
    const first = [...Array(7).keys()].map((i) => 7 + i).find((d) => weekStartOf(key(d)) === key(d))!;
    await reciteDaily(first);
    expect(h.store.freezes).toBeGreaterThan(0);
    // That week: every day recited but the Wednesday, which a freeze covers.
    const week = [...Array(7).keys()].map((i) => first + i);
    for (const d of week) {
      await h.advanceTo(at(d, 9));
      if (d !== first + 2) await h.act((s) => s.completeTask('old', 'solid'));
    }
    await h.advanceTo(at(first + 7, 9));
    expect(sorted(h.store.frozenDays)).toContain(key(first + 2));
    const awards = awardsFor(h.store.snapshot, h.store.log, h.store.now, h.store.daysSet, h.store.frozenDays, h.store.pausedDays);
    expect(awards.find((a) => a.id === 'week')?.earned).toBe(true);
    // Without the frozen days the same history is not perfect in that week (nor, being too short, before it).
    const recited = new Set(h.store.log.map((r) => r.day));
    expect(hasPerfectWeek(recited, h.store.now, h.store.daysSet)).toBe(
      hasPerfectWeek(new Set([...recited].filter((d) => d < key(first))), h.store.now, h.store.daysSet),
    );
  });
});

describe('weekly insights read the log', () => {
  test("a week's rows come with their undo records, and its figures count the recitation's own ayahs", async () => {
    await setUp();
    const old = taskOf(h.store, 'old')!;
    await h.act((s) => s.completeTask('old', 'solid', 0, 240));
    const today = h.store.log[0].day;
    const rows = await h.act((s) => s.weekEntries(today, today));
    expect(rows).toHaveLength(1);
    expect(rows[0].undo).toBeTruthy();
    const report = weekReport({ rows, day: today, today, activeDays: h.store.settings.days, frozenDays: new Set(), pausedDays: new Set(), began: today, memorizedNow: () => true });
    const passages = new Set(old.ranges.flatMap((r) => Array.from({ length: r.end - r.start + 1 }, (_, i) => passageOfAyah(r.start + i))));
    expect(report.sections).toBe(passages.size);
    expect(report.sessions).toBe(1);
    // Nothing outside the days asked.
    expect(await h.act((s) => s.weekEntries('2000-01-01', '2000-01-07'))).toEqual([]);
  });

  test('past edits come back with when they were made and what they replaced (new sections read them, D3)', async () => {
    await setUp();
    expect(await h.act((s) => s.pastEdits())).toEqual([]);
    const old = taskOf(h.store, 'old')!;
    await h.act((s) => s.editMemorized(diffMemorized(s.snapshot, { known: withKnown(knownMask(s.snapshot), old.ranges, false) }, Date.now()).rows));
    const edits = await h.act((s) => s.pastEdits());
    expect(edits).toHaveLength(1);
    expect(edits[0].at).toBeGreaterThan(0);
    // What it replaced: the ayahs as memorized before the edit.
    const replaced = edits[0].b.find((r) => r[0] <= old.ranges[0].start && old.ranges[0].start <= r[1]);
    expect(replaced?.length).toBe(6);
    expect(replaced?.[2]).toBe(AyahState.Memorized);
  });
});

describe('deleting an entry', () => {
  const naba = surahRange(78);
  /** What progress looks like, to compare two histories by. */
  const progressOf = (store: Store) => ({
    state: Array.from(store.snapshot.state),
    strength: Array.from(store.snapshot.strength),
    reviewedAt: Array.from(store.snapshot.reviewedAt),
    memorizedAt: Array.from(store.snapshot.memorizedAt),
  });
  const entryId = (store: Store, i: number) => store.log[i].id!;

  test("today's recitation: progress back exactly, the task pending again, off the log, noor and streak; the same after a restart", async () => {
    await setUp();
    const before = progressOf(h.store);
    const walk = h.store.agenda.walk;
    const old = taskOf(h.store, 'old')!;
    await h.act((s) => s.completeTask('old', 'solid', 0, 240));
    expect(h.store.log).toHaveLength(1);
    expect(h.store.streak).toBe(1);
    expect(h.json<{ samples: unknown[] }>('pace')?.samples).toHaveLength(1);
    const id = entryId(h.store, 0);
    expect(await h.act((s) => s.deletionOf(id))).toBe('exact');

    expect(await h.act((s) => s.deleteEntry(id))).toBe('exact');
    expect(progressOf(h.store)).toEqual(before);
    expect(h.store.log).toEqual([]);
    expect(h.store.noor).toBe(0);
    expect(h.store.streak).toBe(0);
    expect(h.store.agenda.walk).toBe(walk);
    expect(taskOf(h.store, 'old')).toMatchObject({ done: false, title: old.title });
    // The pace sample went with it.
    expect(h.json<{ samples: unknown[] }>('pace')?.samples).toHaveLength(0);
    expect(count(h, 'review_log')).toBe(0);
    expect(h.savedPlan(key(0))).toEqual(JSON.parse(JSON.stringify(h.store.plan)));
    // A row of zeros reads as no row, and no row is what there was.
    expect(count(h, 'ayah_progress')).toBe(juzRange(30).end - juzRange(30).start + 1);

    const shown = published(h.store);
    await h.restart();
    expect(published(h.store)).toEqual(shown);
    // Nothing left to delete.
    expect(await h.act((s) => s.deleteEntry(id))).toBeNull();
  });

  test("today's new lines: the lines are not memorized again and today's new task is the same as before", async () => {
    await setUp();
    const before = progressOf(h.store);
    const fresh = taskOf(h.store, 'new')!;
    await h.act((s) => s.completeTask('new', 'solid'));
    expect(h.store.snapshot.state[fresh.ranges[0].start]).toBe(AyahState.Memorized);
    await h.act((s) => s.deleteEntry(entryId(h.store, 0)));
    expect(progressOf(h.store)).toEqual(before);
    expect(taskOf(h.store, 'new')).toMatchObject({ done: false, title: fresh.title, ranges: fresh.ranges });
  });

  test('the middle of three reviews of one surah: the later one is worked out again, as if the middle never was', async () => {
    // The reference: the same history without the middle review.
    await setUp();
    await h.act((s) => s.logSession({ kind: 'review', ranges: [naba], rating: 'solid' }));
    await h.advanceTo(at(9));
    await h.act((s) => s.logSession({ kind: 'review', ranges: [naba], rating: 'solid' }));
    const reference = progressOf(h.store);
    await closeStore(h);
    opened = [];

    await setUp();
    await h.act((s) => s.logSession({ kind: 'review', ranges: [naba], rating: 'solid' }));
    await h.advanceTo(at(2));
    await h.act((s) => s.logSession({ kind: 'review', ranges: [naba], rating: 'shaky' }));
    await h.advanceTo(at(9));
    await h.act((s) => s.logSession({ kind: 'review', ranges: [naba], rating: 'solid' }));
    // With the shaky review in the middle the last one could not lift it to firm.
    expect(progressOf(h.store)).not.toEqual(reference);
    const middle = h.store.log.find((r) => r.day === key(2))!.id!;
    expect(await h.act((s) => s.deleteEntry(middle))).toBe('exact');
    expect(progressOf(h.store)).toEqual(reference);
    expect(h.store.log.map((r) => r.day)).toEqual([key(0), key(9)]);
    // The later entry's kept rows were rewritten: deleting it now leaves only the first review.
    await h.restart();
    expect(progressOf(h.store)).toEqual(reference);
    await h.act((s) => s.deleteEntry(h.store.log[1].id!));
    expect(h.store.snapshot.reviewedAt[naba.start]).toBe(at(0));
  });

  test('the only entry of a day in the middle of a streak: the day is missed and the streak starts after it', async () => {
    await setUp();
    await reciteDaily(4);
    expect(h.store.streak).toBe(4);
    const second = h.store.log.find((r) => r.day === key(1))!.id!;
    await h.act((s) => s.deleteEntry(second));
    expect(h.store.log.map((r) => r.day)).toEqual([key(0), key(2), key(3)]);
    expect(h.store.streak).toBe(2);
    expect(h.store.bestStreak).toBe(2);
    expect(h.store.noor).toBe(h.store.log.reduce((sum, r) => sum + r.noor, 0));
    await h.restart();
    expect(h.store.streak).toBe(2);
  });

  test('a freeze earned on a day whose entry is deleted is taken back: the streak no longer reached seven', async () => {
    await setUp();
    await reciteDaily(7);
    expect(h.store.freezes).toBe(1);
    // The seventh day's recitation earned it; deleting that day's only entry today takes it back.
    await h.act((s) => s.deleteEntry(h.store.log[6].id!));
    expect(h.store.freezes).toBe(0);
    expect(h.store.streak).toBe(6);
    await h.restart();
    expect(h.store.freezes).toBe(0);
  });

  test('a relearning: the lines are forgotten again and relearned first', async () => {
    await setUp({}, [...JUZ_30, { surahs: [67], confidence: 'weak', reviewedAt: at(-30) }]);
    const relearn = taskOf(h.store, 'new')!;
    expect(relearn.relearn).toBe(true);
    const before = progressOf(h.store);
    await h.act((s) => s.completeTask('new', 'solid'));
    expect(h.store.log[0].kind).toBe('relearn');
    await h.act((s) => s.deleteEntry(entryId(h.store, 0)));
    expect(progressOf(h.store)).toEqual(before);
    expect(h.store.snapshot.state[surahRange(67).start]).toBe(AyahState.Memorizing);
    expect(taskOf(h.store, 'new')).toMatchObject({ done: false, relearn: true, title: relearn.title });
  });

  test('a logged session: it leaves the plan and its progress goes back; a later one gets its own id', async () => {
    await setUp();
    const before = progressOf(h.store);
    await h.act((s) => s.logSession({ kind: 'review', ranges: [naba], rating: 'shaky' }));
    expect(taskOf(h.store, 'extra-1')).toMatchObject({ logged: true, done: true });
    await h.act((s) => s.logSession({ kind: 'review', ranges: [surahRange(79)], rating: 'solid' }));
    expect(taskOf(h.store, 'extra-2')).toBeTruthy();
    await h.act((s) => s.deleteEntry(h.store.log[0].id!));
    expect(taskOf(h.store, 'extra-1')).toBeUndefined();
    expect(h.store.snapshot.reviewedAt[naba.start]).toBe(before.reviewedAt[naba.start]);
    expect(h.store.snapshot.strength[naba.start]).toBe(before.strength[naba.start]);
    // A third logged session does not take extra-2's id.
    await h.act((s) => s.logSession({ kind: 'review', ranges: [surahRange(80)], rating: 'solid' }));
    expect(h.store.plan.filter((t) => t.extra).map((t) => t.id).sort()).toEqual(['extra-1', 'extra-2']);
    await h.restart();
    expect(h.store.log).toHaveLength(2);
  });

  test('a reading session: what it read is unread in the khatm again, whatever was read since', async () => {
    await setUp();
    await h.act((s) => s.startReading({ by: 'amount', unit: 'juz', count: 1 }));
    await h.act((s) => s.logReading(7));
    expect(h.store.khatm.current?.position).toBe(8);
    const first = entryId(h.store, 0);
    expect(await h.act((s) => s.deletionOf(first))).toBe('reading');
    expect(await h.act((s) => s.deleteEntry(first))).toBe('reading');
    expect(h.store.khatm.current?.position).toBe(1);
    expect(h.store.log).toEqual([]);
    expect(h.json<{ current: { position: number } }>('khatm')?.current.position).toBe(1);

    await h.act((s) => s.logReading(7));
    await h.act((s) => s.logReading(20));
    const earlier = entryId(h.store, 0);
    expect(await h.act((s) => s.deletionOf(earlier))).toBe('reading');
    expect(await h.act((s) => s.deleteEntry(earlier))).toBe('reading');
    // Ayahs 1–7 are unread again; 8–20 stay read.
    expect(h.store.khatm.current).toMatchObject({ position: 1, read: [{ start: 8, end: 20 }] });
    expect(await h.act((s) => s.deleteEntry(entryId(h.store, 0)))).toBe('reading');
    expect(h.store.khatm.current).toMatchObject({ position: 1, read: [] });
    await h.restart();
    expect(h.store.khatm.current?.position).toBe(1);
    expect(h.store.log).toEqual([]);
  });

  test('the entry that met a goal: the goal is open again', async () => {
    await setUp();
    await h.act((s) => s.addGoal({ unit: 'surah', n: 67 }, shiftDay(key(0), 30)));
    const mulk = surahRange(67);
    const logged = await h.act((s) => s.logSession({ kind: 'new', ranges: [mulk], rating: 'solid' }));
    expect(logged.ok && logged.result.goalsMet).toEqual(['Al-Mulk']);
    expect(h.store.goals[0].status).toBe('met');
    await h.act((s) => s.deleteEntry(entryId(h.store, 0)));
    expect(h.store.goals[0].status).not.toBe('met');
    expect(h.json<{ goals: { met?: string }[] }>('goals')?.goals[0].met).toBeUndefined();
    await h.restart();
    expect(h.store.goals[0].status).not.toBe('met');
  });

  test('the Shaky check that ended by heart: by heart is back', async () => {
    await setUp({}, [{ surahs: [78, 79, 80], confidence: 'solid', reviewedAt: at(-403) }], at(-400));
    await h.act((s) => s.markByHeart({ unit: 'surah', n: 78 }));
    await h.unmount();
    await open(at(0), h.raw);
    const check = h.store.plan.find((t) => t.heartCheck)!;
    const result = mustSave(await h.act((s) => s.completeTask(check.id, 'shaky')));
    expect(result?.leftByHeart).toEqual(['An-Naba']);
    expect(h.store.byHeart).toEqual([]);
    await h.act((s) => s.deleteEntry(entryId(h.store, 0)));
    expect(h.store.byHeart.map((v) => v.title)).toEqual(['An-Naba']);
    expect(h.store.plan.find((t) => t.heartCheck)).toMatchObject({ done: false });
    await h.restart();
    expect(h.store.byHeart.map((v) => v.title)).toEqual(['An-Naba']);
  });

  test('an edit since the deleted entry is kept as it was made', async () => {
    await setUp();
    await h.act((s) => s.logSession({ kind: 'review', ranges: [naba], rating: 'solid' }));
    // Marked forgotten by hand afterwards: the edit stands whatever is deleted before it.
    await h.act((s) => s.markRanges([naba], AyahState.Memorizing));
    await h.act((s) => s.deleteEntry(entryId(h.store, 0)));
    expect(h.store.snapshot.state[naba.start]).toBe(AyahState.Memorizing);
  });

  test('an older entry, saved before entries kept anything: off the log, progress stays, and the words say so', async () => {
    await setUp();
    await h.act((s) => s.completeTask('old', 'solid'));
    // As a phone that recited before version 2 holds it.
    h.raw.prepare('UPDATE review_log SET seq = NULL, undo = NULL').run();
    await h.restart();
    const progress = progressOf(h.store);
    const id = entryId(h.store, 0);
    expect(await h.act((s) => s.deletionOf(id))).toBe('older');
    expect(await h.act((s) => s.deleteEntry(id))).toBe('older');
    expect(h.store.log).toEqual([]);
    expect(h.store.streak).toBe(0);
    expect(progressOf(h.store)).toEqual(progress);
  });

  test('backup and restore keep what entries keep: a restored entry deletes exactly', async () => {
    await setUp();
    const before = progressOf(h.store);
    await h.act((s) => s.completeTask('old', 'shaky'));
    await h.act((s) => s.markRanges([surahRange(114)], AyahState.Memorizing));
    const dump = await h.act((s) => s.exportData());
    expect(dump.log[0].undo).toBeTruthy();
    expect(dump.edits).toHaveLength(1);
    const read = readBackup(JSON.parse(JSON.stringify(snapshotOf(dump, { at: Date.now(), device: 'test' }))));
    if (!read.ok) throw new Error(read.reason);
    await h.act((s) => s.startOver());
    expect(count(h, 'progress_edits')).toBe(0);
    await h.act((s) => s.restoreFrom(read.backup));
    expect(await h.act((s) => s.exportData())).toEqual(dump);
    await h.act((s) => s.deleteEntry(entryId(h.store, 0)));
    const after = progressOf(h.store);
    const naas = surahRange(114);
    for (let id = 1; id < after.state.length; id++) {
      if (id >= naas.start && id <= naas.end) continue;
      expect([id, after.strength[id], after.reviewedAt[id]]).toEqual([id, before.strength[id], before.reviewedAt[id]]);
    }
    expect(after.state[naas.start]).toBe(AyahState.Memorizing);
  });

  test('a quick fix and its undo: the rows exactly as they were', async () => {
    await setUp();
    const before = progressOf(h.store);
    const seq = await h.act((s) => s.markRanges([naba], AyahState.NotStarted));
    expect(seq).toBeGreaterThan(0);
    expect(h.store.snapshot.state[naba.start]).toBe(AyahState.NotStarted);
    expect(await h.act((s) => s.undoEdit(seq))).toBe(true);
    expect(progressOf(h.store)).toEqual(before);
    expect(count(h, 'progress_edits')).toBe(0);
    expect(await h.act((s) => s.undoEdit(seq))).toBe(false);
  });
});

describe('quick entry: recite now, read a stretch', () => {
  const naba = surahRange(78);
  const mulk = surahRange(67);
  const covers = (task: Task | undefined, id: number) => !!task?.ranges.some((r) => r.start <= id && r.end >= id);

  test('recite now: a pending extra of the right kind, today’s own tasks built around it, and reciting it closes no kind', async () => {
    await setUp();
    const made = await h.act((s) => s.reciteNow({ kind: 'review', ranges: [naba] }));
    expect(made).toEqual({ ok: true, id: 'extra-1' });
    expect(taskOf(h.store, 'extra-1')).toMatchObject({ kind: 'old', extra: true, chosen: true, done: false, title: 'An-Naba' });
    expect(covers(taskOf(h.store, 'old'), naba.start)).toBe(false);
    expect(h.savedPlan(key(0))).toEqual(JSON.parse(JSON.stringify(h.store.plan)));
    // Recited in the recitation's own flow, timed: a pace sample, and today's old review is still there.
    const result = mustSave(await h.act((s) => s.completeTask('extra-1', 'solid', at(0, 11, 55), 300)));
    expect(result).not.toBeNull();
    expect(taskOf(h.store, 'extra-1')?.done).toBe(true);
    expect(taskOf(h.store, 'old')?.done).toBe(false);
    expect(h.store.extras.left).toBeGreaterThan(0);
    expect(h.store.log[0]).toMatchObject({ kind: 'old', title: 'An-Naba' });
    await h.restart();
    expect(taskOf(h.store, 'extra-1')).toMatchObject({ chosen: true, done: true });
    // And it can be deleted like any entry: progress back, the extra pending again.
    await h.act((s) => s.deleteEntry(h.store.log[0].id!));
    expect(taskOf(h.store, 'extra-1')).toMatchObject({ done: false });
  });

  test('recite now: new lines of what is not memorized; refused for what has none of that kind; exactly today’s task is that task', async () => {
    // Al-Baqarah: never today's new task (the default order begins Juz 29 at Al-Mulk).
    const baqara = surahRange(2);
    await setUp();
    expect(await h.act((s) => s.reciteNow({ kind: 'new', ranges: [{ start: baqara.start, end: baqara.start + 4 }] }))).toEqual({ ok: true, id: 'extra-1' });
    expect(taskOf(h.store, 'extra-1')).toMatchObject({ kind: 'new', chosen: true, done: false });
    expect(await h.act((s) => s.reciteNow({ kind: 'review', ranges: [mulk] }))).toEqual({ ok: false, message: LOG_REFUSAL.review });
    const fresh = taskOf(h.store, 'new')!;
    expect(await h.act((s) => s.reciteNow({ kind: 'new', ranges: fresh.ranges }))).toEqual({ ok: true, id: 'new' });
  });

  test('read a stretch: into the khatm wherever it is, in any order; kept out on request', async () => {
    await setUp();
    await h.act((s) => s.startReading({ by: 'amount', unit: 'juz', count: 1 }));
    const on = await h.act((s) => s.logRead({ start: 1, end: 7 }));
    expect(on).toMatchObject({ range: { start: 1, end: 7 } });
    expect(h.store.khatm.current?.position).toBe(8);
    // Al-Mulk, far ahead: read into the khatm; the next to read is still ayah 8.
    const away = await h.act((s) => s.logRead({ start: mulk.start, end: mulk.end }));
    expect(away).toMatchObject({ range: mulk, finished: false });
    expect(h.store.khatm.current).toMatchObject({ position: 8, read: [{ start: 1, end: 7 }, mulk] });
    // Kept out of the khatm: logged as reading only.
    const naba = surahRange(78);
    await h.act((s) => s.logRead(naba, 0, null, { khatm: false }));
    expect(h.store.khatm.current?.read).toEqual([{ start: 1, end: 7 }, mulk]);
    expect(h.store.log.map((r) => [r.kind, r.title])).toEqual([
      ['read', expect.any(String)],
      ['read', 'Al-Mulk'],
      ['read', 'An-Naba'],
    ]);
    expect(h.store.streak).toBe(1);
    // Deleting the one kept out takes only it; deleting Al-Mulk unreads it in the khatm.
    const kept = h.store.log[2].id!;
    expect(await h.act((s) => s.deletionOf(kept))).toBe('plain');
    expect(await h.act((s) => s.deleteEntry(kept))).toBe('plain');
    const id = h.store.log[1].id!;
    expect(await h.act((s) => s.deletionOf(id))).toBe('reading');
    expect(await h.act((s) => s.deleteEntry(id))).toBe('reading');
    expect(h.store.khatm.current).toMatchObject({ position: 8, read: [{ start: 1, end: 7 }] });
    // With no khatm, reading is still a read day.
    await h.act((s) => s.stopReading());
    await h.advanceTo(at(1));
    expect(await h.act((s) => s.logRead(mulk))).toMatchObject({ range: mulk });
    expect(h.store.streak).toBe(2);
    await h.restart();
    expect(h.store.log).toHaveLength(2);
  });});

describe('deleting an entry beside checks, parts and evidence', () => {
  const naba = surahRange(78);
  const progressOf = (store: Store) => ({
    state: Array.from(store.snapshot.state),
    strength: Array.from(store.snapshot.strength),
    reviewedAt: Array.from(store.snapshot.reviewedAt),
    memorizedAt: Array.from(store.snapshot.memorizedAt),
  });
  const entryId = (store: Store, i: number) => store.log[i].id!;

  test("a teacher's check after the deleted entry is worked out again on top, as if the entry never was", async () => {
    // The reference: the check alone.
    await setUp();
    await h.advanceTo(at(9));
    await h.act((s) => s.applyCheck({ id: 'k1', range: naba, rating: 'solid', day: key(8) }));
    const reference = progressOf(h.store);
    await closeStore(h);
    opened = [];

    await setUp();
    await h.act((s) => s.logSession({ kind: 'review', ranges: [naba], rating: 'weak' }));
    await h.advanceTo(at(9));
    await h.act((s) => s.applyCheck({ id: 'k1', range: naba, rating: 'solid', day: key(8) }));
    expect(progressOf(h.store)).not.toEqual(reference);
    // Still no log row for the check; it is kept beside the edits.
    expect(h.store.log).toHaveLength(1);
    expect(count(h, 'progress_edits')).toBe(1);
    expect(await h.act((s) => s.deleteEntry(entryId(h.store, 0)))).toBe('exact');
    expect(progressOf(h.store)).toEqual(reference);
    await h.restart();
    expect(progressOf(h.store)).toEqual(reference);
  });

  test('parts rated apart are kept in the undo, and deleting the entry puts every ayah back', async () => {
    await setUp();
    const before = progressOf(h.store);
    const [run] = taskOf(h.store, 'old')!.ranges;
    const forgot = { start: run.start, end: run.start };
    await h.act((s) => s.completeTask('old', 'solid', 0, null, [{ ranges: [forgot], rating: 'weak' }]));
    const [{ undo }] = h.rows<{ undo: string }>('SELECT undo FROM review_log');
    expect(JSON.parse(undo).p).toMatchObject({ r: 'solid', q: [[forgot.start, forgot.end, 'weak']] });
    await h.act((s) => s.deleteEntry(entryId(h.store, 0)));
    expect(progressOf(h.store)).toEqual(before);
  });

  test("the memory model's evidence from the deleted session goes with it", async () => {
    await setUp();
    await h.advanceTo(at(5));
    await h.act((s) => s.logSession({ kind: 'review', ranges: [naba], rating: 'shaky' }));
    // One record: the evidence is read from the log's undo data; no `memory_log` setting is written.
    const evidence = () => evidenceOfLog(h.rows<{ at: number; undo: string }>('SELECT at, undo FROM review_log WHERE undo IS NOT NULL'));
    expect(evidence()).toHaveLength(1);
    expect(evidence()[0]).toMatchObject({ at: h.store.log[0].at, rating: 'shaky' });
    expect(h.json('memory_log')).toBeNull();
    await h.act((s) => s.deleteEntry(entryId(h.store, 0)));
    expect(evidence()).toHaveLength(0);
  });
});

describe('the order of new lines: Memorize next, Later', () => {
  const surahOfNew = (store: Store) => {
    const task = taskOf(store, 'new');
    return task ? surahOfAyah(task.ranges[0].start).n : null;
  };

  test('pinned and pushed later, saved in learn_order, replanned while nothing is recited, read back after a restart', async () => {
    // Juz 30 known, goal Juz 29-30: Juz 29 from Al-Mulk, in the default order.
    await setUp();
    expect(h.store.settings.direction).toBe('juz');
    expect(surahOfNew(h.store)).toBe(67);
    expect(h.store.upNext.items[0]).toMatchObject({ surah: 67, why: 'order' });

    expect(await h.act((s) => s.pinNext(72))).toBe(true);
    expect(await h.act((s) => s.pinNext(72))).toBe(false);
    expect(surahOfNew(h.store)).toBe(72);
    expect(h.json<{ next: number[] }>('learn_order')).toEqual({ next: [72], later: [] });
    expect(await h.act((s) => s.pinNext(18))).toBe(true);
    expect(await h.act((s) => s.movePin(18, -1))).toBe(true);
    expect(h.store.order.next).toEqual([18, 72]);
    expect(surahOfNew(h.store)).toBe(18);
    expect(await h.act((s) => s.clearOrder(18))).toBe(true);
    expect(await h.act((s) => s.clearOrder(18))).toBe(false);
    expect(await h.act((s) => s.pushLater(72))).toBe(true);
    expect(h.store.order).toEqual({ next: [], later: [72] });
    expect(surahOfNew(h.store)).toBe(67);
    expect(h.store.upNext.items.some((i) => i.surah === 72)).toBe(false);

    await h.restart();
    expect(h.store.order).toEqual({ next: [], later: [72] });

    // After a recitation it is saved but today's plan stays as it was.
    await h.act((s) => s.completeTask('old', 'solid'));
    const before = taskOf(h.store, 'new');
    expect(await h.act((s) => s.pinNext(36))).toBe(true);
    expect(taskOf(h.store, 'new')).toEqual(before);
    expect(h.json<{ next: number[] }>('learn_order')).toEqual({ next: [36], later: [72] });
    expect(h.store.upNext.items[0]).toMatchObject({ surah: 36, why: 'pin' });
  });

  test("a saved 'end' nobody chose reads as the new default; one chosen on Your plan stands", async () => {
    await setUp({ direction: 'end' });
    await h.restart();
    expect(h.store.settings.direction).toBe('juz');
    await h.act((s) => s.updateSettings({ ...s.settings, direction: 'end', orderChosen: true }));
    await h.restart();
    expect(h.store.settings.direction).toBe('end');
  });
});

/**
 * Q-025: every action the store offers has a case. Each checks what is published, what SQLite
 * holds, and (where it is saved) what a new provider reads back from the same database.
 */
describe('actions with no other case', () => {
  test('retry: a launch that failed opens once the failure is gone', async () => {
    await setUp();
    // A new day makes the launch build and save a plan; that save fails once.
    h.setTime(at(1));
    h.failNext(/daily_plan/);
    await h.restart();
    expect(h.store.failure).not.toBeNull();
    expect(h.store.ready).toBe(false);
    await h.act((s) => s.retry());
    for (let i = 0; i < 20 && !h.store.ready; i++) await h.act(() => undefined);
    expect(h.store.failure).toBeNull();
    expect(h.store.ready).toBe(true);
    expect(h.store.onboarded).toBe(true);
    expect(h.savedPlan(key(1))).not.toBeNull();
    // A second retry when nothing failed starts no second launch.
    await h.act((s) => s.retry());
    expect(h.store.ready).toBe(true);
    expect(h.store.failure).toBeNull();
  });

  test('dismissPaceHint: the day is published, saved and read back', async () => {
    await setUp();
    await h.act((s) => s.dismissPaceHint());
    expect(h.store.motiveHints.paceDismissed).toBe(key(0));
    expect(h.json<{ paceDismissed: string }>('motive_hints')?.paceDismissed).toBe(key(0));
    await h.restart();
    expect(h.store.motiveHints.paceDismissed).toBe(key(0));
  });

  test('dismissGuidance: a focus suggestion keeps its day; "available" is announced for good', async () => {
    await setUp();
    await h.act((s) => s.dismissGuidance('more-review'));
    expect(h.store.motiveHints.focusDismissed['more-review']).toBe(key(0));
    expect(h.store.motiveHints.focusDismissed['more-new']).toBeNull();
    await h.act((s) => s.dismissGuidance('available'));
    expect(h.store.motiveHints.focusAnnounced).toBe(true);
    const saved = h.json<{ focusDismissed: Record<string, string | null>; focusAnnounced: boolean }>('motive_hints');
    expect(saved?.focusDismissed['more-review']).toBe(key(0));
    expect(saved?.focusAnnounced).toBe(true);
    await h.restart();
    expect(h.store.motiveHints.focusDismissed['more-review']).toBe(key(0));
    expect(h.store.motiveHints.focusAnnounced).toBe(true);
  });

  test('setFocus: the focus is saved in the settings, the change noted in the hints, and kept', async () => {
    await setUp();
    expect(h.store.settings.focus).not.toBe('keep');
    await h.act((s) => s.setFocus('keep'));
    expect(h.store.settings.focus).toBe('keep');
    expect(h.json<PlanSettings>('plan_settings')?.focus).toBe('keep');
    expect(h.store.motiveHints.focusChanged).toBe(key(0));
    expect(h.json<{ focusChanged: string }>('motive_hints')?.focusChanged).toBe(key(0));
    // Today's plan as published is the plan saved.
    expect(h.savedPlan(key(0))!.map((t) => t.id)).toEqual(ids(h.store.plan));
    await h.restart();
    expect(h.store.settings.focus).toBe('keep');
    expect(h.store.motiveHints.focusChanged).toBe(key(0));
  });

  test('markParts: rows written with an undo, published, and kept', async () => {
    await setUp();
    const juz29 = juzRange(29);
    expect(h.store.snapshot.state[juz29.start]).toBe(AyahState.NotStarted);
    const seq = await h.act((s) => s.markParts([{ juz: [29], confidence: 'shaky', reviewedAt: at(-2) }]));
    expect(seq).toBeGreaterThan(0);
    expect(h.store.snapshot.state[juz29.start]).toBe(AyahState.Memorized);
    expect(h.store.snapshot.state[juz29.end]).toBe(AyahState.Memorized);
    const rows = h.rows<{ state: number }>('SELECT state FROM ayah_progress WHERE ayah_id BETWEEN ? AND ?', juz29.start, juz29.end);
    expect(rows).toHaveLength(juz29.end - juz29.start + 1);
    expect(rows.every((r) => r.state === AyahState.Memorized)).toBe(true);
    expect(h.rows('SELECT seq FROM progress_edits WHERE seq = ?', seq)).toHaveLength(1);
    await h.restart();
    expect(h.store.snapshot.state[juz29.start]).toBe(AyahState.Memorized);
  });

  test('asideWarning: weak material is said, out-of-range targets and other purposes are not; nothing is written', async () => {
    await setUp({}, [...JUZ_30, { juz: [29], confidence: 'shaky', reviewedAt: at(-3) }]);
    h.clearWrites();
    expect(h.store.asideWarning({ unit: 'juz', n: 29 })).toBe('weak');
    expect(h.store.asideWarning({ unit: 'juz', n: 31 })).toBeNull();
    expect(h.store.asideWarning({ unit: 'juz', n: 29 }, 'memorize')).toBeNull();
    expect(h.writes).toEqual([]);
  });

  test('answerHeartSuggestion: yes makes the surah by heart, no is remembered; both saved and kept', async () => {
    await setUp();
    const anNas = surahRange(114);
    const held = () => h.store.agenda.byHeart?.items.some((i) => i.passage === passageOfAyah(anNas.start)) ?? false;
    await h.act((s) => s.answerHeartSuggestion(114, true));
    expect(held()).toBe(true);
    expect(h.json<{ items: { passage: number }[] }>('by_heart')?.items.some((i) => i.passage === passageOfAyah(anNas.start))).toBe(true);

    await h.act((s) => s.answerHeartSuggestion(113, false));
    expect(h.store.agenda.byHeart?.declined[113]).toBe(key(0));
    expect(h.json<{ declined: Record<string, string> }>('by_heart')?.declined['113']).toBe(key(0));
    // Declining adds nothing by heart.
    expect(h.store.agenda.byHeart?.items.some((i) => i.passage === passageOfAyah(surahRange(113).start))).toBe(false);

    await h.restart();
    expect(h.store.agenda.byHeart?.declined[113]).toBe(key(0));
    expect(held()).toBe(true);
  });

  test('markAsked: the ask is published, saved and not asked again after a restart', async () => {
    await setUp();
    expect(h.store.asks.reminders).toBe(false);
    const next = await h.act((s) => s.markAsked('reminders'));
    expect(next.reminders).toBe(true);
    expect(h.store.asks.reminders).toBe(true);
    expect(h.json<{ reminders: boolean }>('asks')?.reminders).toBe(true);
    await h.restart();
    expect(h.store.asks.reminders).toBe(true);
  });

  test('setAssigned: before setup it changes nothing', async () => {
    await open();
    expect(await h.act((s) => s.setAssigned([{ id: 'a1', kind: 'review', range: surahRange(112), due: null, from: key(0) }]))).toBe(false);
    expect(h.setting('assigned')).toBeNull();
  });

  test('setAssigned: shapes the agenda, saved and kept; the same list again changes nothing; empty clears', async () => {
    await setUp();
    const list = [{ id: 'a1', kind: 'memorize' as const, range: surahRange(78), due: key(10), from: key(0) }];
    expect(await h.act((s) => s.setAssigned(list))).toBe(true);
    expect(h.store.agenda.assigned).toEqual(list);
    expect(h.json('assigned')).toEqual({ assigned: list });
    expect(await h.act((s) => s.setAssigned(list))).toBe(false);
    await h.restart();
    expect(h.store.agenda.assigned).toEqual(list);
    expect(await h.act((s) => s.setAssigned([]))).toBe(true);
    expect(h.store.agenda.assigned ?? []).toEqual([]);
    await h.restart();
    expect(h.store.agenda.assigned ?? []).toEqual([]);
  });

  test('setReadingPace: a khatm going takes the new pace, saved and kept; none going is left alone', async () => {
    await setUp();
    await h.act((s) => s.setReadingPace({ by: 'amount', unit: 'hizb', count: 1 }));
    expect(h.store.khatm.current).toBeNull();
    await h.act((s) => s.startReading({ by: 'amount', unit: 'juz', count: 1 }));
    await h.act((s) => s.setReadingPace({ by: 'amount', unit: 'hizb', count: 1 }));
    expect(h.store.khatm.current?.pace).toEqual({ by: 'amount', unit: 'hizb', count: 1 });
    expect(h.json<{ current: { pace: unknown } }>('khatm')?.current.pace).toEqual({ by: 'amount', unit: 'hizb', count: 1 });
    await h.restart();
    expect(h.store.khatm.current?.pace).toEqual({ by: 'amount', unit: 'hizb', count: 1 });
  });

  test('setAppearance: saved before it is published, and read back; a failed save publishes nothing', async () => {
    await setUp();
    expect(h.store.appearance).toBe('system');
    await h.act((s) => s.setAppearance('dark'));
    expect(h.store.appearance).toBe('dark');
    expect(h.setting('appearance')).toBe('dark');
    // The choice is read back synchronously once per process, before any stylesheet (lib/appearance
    // `startAppearance`), so a remount in one test process cannot show it; what a relaunch reads is the row.
    await h.restart();
    expect(h.setting('appearance')).toBe('dark');
    h.failNext(/settings/);
    const shown = h.store.appearance;
    await expect(h.act((s) => s.setAppearance('light'))).rejects.toThrow('forced failure');
    expect(h.store.appearance).toBe(shown);
    expect(h.setting('appearance')).toBe('dark');
  });

  test('setFeedback: the switches are saved, published and kept; a failed save publishes nothing', async () => {
    await setUp();
    const off = { sounds: false, haptics: true, timer: false };
    await h.act((s) => s.setFeedback(off));
    expect(h.store.feedback).toEqual(off);
    expect(h.json('feedback')).toEqual(off);
    await h.restart();
    expect(h.store.feedback).toEqual(off);
    h.failNext(/settings/);
    await expect(h.act((s) => s.setFeedback({ sounds: true, haptics: true, timer: true }))).rejects.toThrow('forced failure');
    expect(h.store.feedback).toEqual(off);
  });
});

describe('the dev benches never write (Q-028)', () => {
  test('benchStore: every action of the real store is replaced, and calling each writes nothing', async () => {
    await setUp();
    const real = h.store;
    const bench = benchStore(real);
    const before = tables(h);
    h.clearWrites();
    const actions = Object.entries(real).filter(([, v]) => typeof v === 'function');
    expect(actions.length).toBeGreaterThan(50);
    for (const [name, fn] of actions) {
      const stub = (bench as unknown as Record<string, () => unknown>)[name];
      expect(stub).not.toBe(fn);
      await stub();
    }
    await h.act(() => undefined);
    expect(h.writes).toEqual([]);
    expect(tables(h)).toEqual(before);
    // The data is the real store's, untouched.
    expect(bench.plan).toBe(real.plan);
    expect(bench.snapshot).toBe(real.snapshot);
    expect(await bench.addGoal({ unit: 'surah', n: 67 }, key(5))).toEqual({ ok: false, message: BENCH_REFUSAL });
    expect(bench.skipMissesDay('old')).toBe(false);
  });
});
