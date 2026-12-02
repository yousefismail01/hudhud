/**
 * A short surah is never cut in new work (SHORT_OVER_MAX, SHORT_FLOOR in plan.ts):
 * the day takes all of it or stops before it, and divides it only when neither
 * can be. The scan runs beginners day by day and checks every new task against
 * the rule, worked out here independently of `nextPortion`.
 */
import { AYAH_LINES, type AyahRange, surahOfAyah, surahRange } from '@/data/quran';
import { SHORT_SURAHS } from '@/lib/heart';
import { buildPlan, dayAllowance, DEFAULT_SETTINGS, explainPlan, NEW_OVER_MAX, type PlanSettings, SHORT_FLOOR, SHORT_OVER_MAX, type Task } from '@/lib/plan';
import { emptySnapshot, type Snapshot, withRows } from '@/lib/snapshot';
import { AyahState } from '@/lib/strength';
import { juz, memorizedRows, NOW, rowsFor, snapshotOf } from '@/lib/testing';
import { describeLong, type Pattern, simulate } from '@/lib/testing-sim';

const S = DEFAULT_SETTINGS;
const SHORT = new Set(SHORT_SURAHS);
const EPS = 1e-6;
const range = (surah: number, from: number, to: number) => ({ start: surahRange(surah).start + from - 1, end: surahRange(surah).start + to - 1 });
const linesOf = (ranges: AyahRange[]) => ranges.reduce((sum, r) => { for (let id = r.start; id <= r.end; id++) sum += AYAH_LINES[id]; return sum; }, 0);
const minutesOf = (tasks: Task[]) => tasks.reduce((sum, t) => sum + (t.minutes ?? 0), 0);
const newTitles = (settings: PlanSettings, days: number, start: Snapshot = emptySnapshot()) => {
  const titles: string[] = [];
  simulate({ start, settings, days, pattern: 'solid', onDay: (d) => titles.push(d.plan.find((t) => t.kind === 'new')?.title ?? '-') });
  return titles;
};

describe('a short surah is learned whole', () => {
  test('the short surahs are Al-Fatihah and surahs of the last juz', () => {
    expect(SHORT.has(1)).toBe(true);
    expect(SHORT.has(112)).toBe(true);
    for (const n of SHORT_SURAHS) expect(n === 1 || n >= 78).toBe(true);
  });

  test('the owner’s case: a 30-minute beginner from the end is never given "Al-Falaq to Al-Ikhlas 3"', () => {
    // Juz 'Amma from An-Nas (`ammaFrom: 'end'`): the short surahs come first, one after another.
    const titles = newTitles({ ...S, minutes: 30, ammaFrom: 'end' }, 14);
    // Before: An-Nas / Al-Falaq to Al-Ikhlas 3 / Al-Ikhlas 4 to Al-Masad / An-Nasr to Al-Kafirun 4 / …
    expect(titles.slice(0, 4)).toEqual(['An-Nas', 'Al-Falaq', 'Al-Ikhlas', 'Al-Masad']);
    expect(titles.join(' | ')).not.toMatch(/Al-Ikhlas \d|Al-Falaq \d|Al-Masad \d|An-Nas \d/);
  });

  test('a surah longer than the day is divided, and goes on the next day', () => {
    const titles = newTitles({ ...S, minutes: 30, direction: 'start' }, 3);
    expect(titles[0]).toMatch(/^Al-Fatihah 1–\d$/);
    expect(titles[1]).toMatch(/^Al-Fatihah \d/);
  });

  test('lines tried again follow the same rule', () => {
    // Al-Ikhlas tried yesterday and not learned: still new lines, still whole.
    const tried = rowsFor([surahRange(112)], { state: AyahState.NotStarted, strength: 0, last_reviewed_at: NOW - 86400000, memorized_at: 0, updated_at: NOW });
    const snapshot = withRows(snapshotOf([{ ranges: [surahRange(114), surahRange(113)], strength: 0.9, reviewedDaysAgo: 1, learnedDaysAgo: 2 }]), tried);
    // A reciter going from An-Nas back (`ammaFrom: 'end'`): the day is Al-Ikhlas and nothing else.
    const task = buildPlan(snapshot, { ...S, minutes: 30, ammaFrom: 'end' }, NOW).find((t) => t.kind === 'new')!;
    expect(task.retry).toBe(true);
    expect(task.title).toBe('Al-Ikhlas');
    // From An-Naba forward (the default) the day goes on to An-Naba after it: Al-Ikhlas is still whole, and
    // the two stretches, apart in the mushaf, are each named.
    const forward = buildPlan(snapshot, { ...S, minutes: 30 }, NOW).find((t) => t.kind === 'new')!;
    expect(forward.retry).toBe(true);
    expect(forward.ranges).toContainEqual(surahRange(112));
    expect(forward.title).toBe('Al-Ikhlas, then An-Naba 1–7');
  });

  test('relearning follows the same rule', () => {
    const forgotten = rowsFor([surahRange(110), surahRange(109)], { state: AyahState.Memorizing, strength: 0, last_reviewed_at: 0, memorized_at: 0, updated_at: NOW });
    const snapshot = withRows(snapshotOf([]), [...memorizedRows({ ranges: [juz(30)], strength: 0.9, reviewedDaysAgo: 3 }), ...forgotten]);
    for (const minutes of [10, 15, 20, 30, 45]) {
      const settings = { ...S, minutes };
      simulate({ start: snapshot, settings, days: 6, pattern: 'solid', onDay: (d) => expect(problemOf(d.before, settings, d.time, d.agenda)).toBeNull() });
    }
  });
});

/**
 * What is wrong with the day's new task under the rule, or null. `cut` counts
 * the days a short surah had to be divided.
 */
function problemOf(before: Snapshot, settings: PlanSettings, time: number, agenda: Parameters<typeof explainPlan>[4], count?: { cut: number; whole: number; over: number }): string | null {
  const { tasks, trace } = explainPlan(before, settings, time, [], agenda);
  const total = minutesOf(tasks);
  if (total > settings.minutes + dayAllowance(settings.minutes) + EPS && !tasks.some((t) => t.longAyah)) return `${total.toFixed(1)} minutes against ${settings.minutes}`;
  const task = tasks.find((t) => t.kind === 'new');
  if (!task || task.part || !trace.new) return null;
  const main = task.then ? task.ranges.slice(0, task.ranges.length - task.then.ranges.length) : task.ranges;
  const { lines, room } = trace.new;
  const most = Math.min(lines * (1 + SHORT_OVER_MAX), room);

  const endsInside = (ranges: AyahRange[], relearn: boolean) => {
    const wanted = (id: number) => before.state[id] === (relearn ? AyahState.Memorizing : AyahState.NotStarted);
    const last = ranges[ranges.length - 1].end;
    const n = surahOfAyah(last).n;
    if (!SHORT.has(n)) return null;
    const { start, end } = surahRange(n);
    let rest = 0;
    for (let id = last + 1; id <= end; id++) if (wanted(id)) rest += AYAH_LINES[id];
    const inSurah = linesOf(ranges.filter((r) => r.start >= start && r.end <= end));
    return { n, rest, inSurah, finished: rest === 0 };
  };

  const at = endsInside(main, !!task.relearn);
  const size = linesOf(main);
  if (at && at.rest > 0) {
    // Divided: only when it could not be finished, nor left whole for a day like this one.
    if (!trace.new.cutShort) return `"${task.title}" ends inside a short surah, unflagged`;
    if (size + at.rest <= most + EPS) return `"${task.title}" could have finished its surah (${(size + at.rest).toFixed(1)} of ${most.toFixed(1)} lines)`;
    const beforeLines = size - at.inSurah;
    if (beforeLines >= lines * SHORT_FLOOR - EPS && at.inSurah + at.rest <= most + EPS) return `"${task.title}" could have stopped before its surah`;
    if (count) count.cut++;
  } else if (!task.longAyah) {
    // NEW_OVER_MAX holds everywhere else; a short surah finished may pass it, within the day's room.
    const limit = at?.finished ? most : Math.min(lines * (1 + NEW_OVER_MAX), room);
    if (size > limit + EPS) return `"${task.title}" is ${size.toFixed(1)} lines against ${limit.toFixed(1)}`;
    if (at?.finished && count) count.whole++;
    if (at?.finished && count && size > lines * (1 + NEW_OVER_MAX) + EPS) count.over++;
  }
  if (task.then) {
    const then = endsInside(task.then.ranges, false);
    if (then && then.rest > 0 && !trace.new.cutShort) return `"${task.title}": the new lines end inside a short surah, unflagged`;
  }
  return null;
}

type Case = { name: string; start: () => Snapshot; settings: PlanSettings; pattern: Pattern };

function cases(budgets: number[]): Case[] {
  const out: Case[] = [];
  for (const minutes of budgets) {
    for (const pattern of ['solid', 'mixed'] as const) {
      out.push({ name: `from the end ${minutes}`, start: () => emptySnapshot(), settings: { ...S, minutes }, pattern });
      out.push({ name: `from the start ${minutes}`, start: () => emptySnapshot(), settings: { ...S, minutes, direction: 'start' }, pattern });
    }
    out.push({ name: `weekdays, a pace I can keep ${minutes}`, start: () => emptySnapshot(), settings: { ...S, minutes, days: [false, true, true, true, true, true, false], motives: ['steady'] }, pattern: 'mixed' });
    out.push({
      name: `forgot half of juz 30 ${minutes}`,
      start: () =>
        withRows(snapshotOf([]), [
          ...memorizedRows({ ranges: [{ start: juz(30).start, end: surahRange(92).end }], strength: 0.9, reviewedDaysAgo: 3 }),
          ...rowsFor([{ start: surahRange(93).start, end: surahRange(104).end }, range(1, 1, 7)], { state: AyahState.Memorizing, strength: 0, last_reviewed_at: 0, memorized_at: 0, updated_at: NOW }),
        ]),
      settings: { ...S, minutes },
      pattern: 'mixed',
    });
  }
  return out;
}

function scan(list: Case[], days: number) {
  const problems: string[] = [];
  const count = { cut: 0, whole: 0, over: 0 };
  let planned = 0;
  for (const c of list) {
    simulate({
      start: c.start(),
      settings: c.settings,
      days,
      pattern: c.pattern,
      onDay: (d) => {
        if (!d.plan.some((t) => t.kind === 'new')) return;
        planned++;
        const problem = problemOf(d.before, c.settings, d.time, d.agenda, count);
        if (problem && problems.length < 8) problems.push(`${c.name} ${c.pattern} day ${d.day}: ${problem}`);
      },
    });
  }
  return { problems, count, planned };
}

test('beginners, 40 days: no new task ends inside a short surah it could have finished or left whole', () => {
  const { problems, count, planned } = scan(cases([10, 30, 45]), 40);
  expect(problems).toEqual([]);
  expect(planned).toBeGreaterThan(400);
  expect(count.whole).toBeGreaterThan(40);
});

describeLong('short surahs, long scan', () => {
  test('beginners from the end and the start, 5 to 60 minutes, 130 days', () => {
    const { problems, count } = scan(cases([5, 10, 15, 20, 30, 45, 60]), 130);
    expect(problems).toEqual([]);
    expect(count.whole).toBeGreaterThan(200);
    // Finished past NEW_OVER_MAX where the day could hold it (new work sized small: "a pace I can keep").
    expect(count.over).toBeGreaterThan(10);
    if (process.env.SCAN) console.log(count);
  });
});
