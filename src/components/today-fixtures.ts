/**
 * Development only: every state Today can be in, as store values for the /dev/today bench
 * (`StoreFixture`). The plan is the engine's own for a made-up reciter; each state then
 * changes what it needs (a flag, a title, a task done). Nothing here is saved or read by the app.
 */
import { juzRange, quarterRange, surahOfAyah, surahRange } from '@/data/quran';
import type { Assigned } from '@/lib/assigned';
import type { LogRow, ProgressRow } from '@/lib/db';
import { READ_LOG, type ReadingToday, readMinutes } from '@/lib/khatm';
import { pausedDays, pauseMinutes, pauseView, startPause } from '@/lib/pause';
import { type Agenda, buildPlan, DEFAULT_SETTINGS, NO_AGENDA, planStatus, type PlanSettings, type Task } from '@/lib/plan';
import { emptySnapshot, type Snapshot, withRows } from '@/lib/snapshot';
import { AyahState, DAY_MS, dayKey, shiftDay } from '@/lib/strength';
import type { Store } from '@/state/store';

type Range = { start: number; end: number };

function rows(range: Range, strength: number, reviewedDaysAgo: number, learnedDaysAgo: number | null, now: number, state: ProgressRow['state'] = AyahState.Memorized): ProgressRow[] {
  const out: ProgressRow[] = [];
  for (let id = range.start; id <= range.end; id++)
    out.push({ ayah_id: id, state, strength, last_reviewed_at: now - reviewedDaysAgo * DAY_MS, memorized_at: learnedDaysAgo === null ? 0 : now - learnedDaysAgo * DAY_MS, updated_at: now });
  return out;
}

/** Juz 28–30 held, the end of Juz 27 learned this fortnight, Ar-Rahman slipping. */
function reciter(now: number): Snapshot {
  return withRows(emptySnapshot(), [
    ...rows(juzRange(30), 0.95, 9, null, now),
    ...rows(juzRange(29), 0.9, 12, null, now),
    ...rows(juzRange(28), 0.85, 17, null, now),
    ...rows(surahRange(57), 0.8, 1, 6, now),
    ...rows(surahRange(56), 0.8, 2, 11, now),
    ...rows(surahRange(55), 0.3, 50, null, now),
  ]);
}

const task = (kind: Task['kind'], title: string, subtitle: string, ranges: Range[], minutes: number, more: Partial<Task> = {}): Task => ({
  id: kind,
  kind,
  title,
  subtitle,
  ranges,
  noor: Math.round(minutes * 5),
  minutes,
  done: false,
  unit: 'passage',
  ...more,
});

const done = (t: Task, rating: Task['rating'] = 'solid'): Task => ({ ...t, done: true, rating, earned: Math.round(t.noor * (rating === 'solid' ? 1 : rating === 'shaky' ? 0.7 : 0.4)) });

export type TodayFixture = {
  /** What the state is for, a few words for the bench's list. */
  note: string;
  values: Partial<Store>;
  /** A task to show as skipped a moment ago (its Undo shows). */
  skipped?: string;
  /** Sections past their deadline, as Today counts them (lib/health `lateSections`), when the state sets them. */
  late?: number;
};

export const TODAY_STATES = [
  'plan',
  'old',
  'recent',
  'new',
  'rescue',
  'relearn',
  'relearn-then',
  'part',
  'part-forgot',
  'part-repeat',
  'part-last',
  'extra',
  'short',
  'long',
  'mark-one',
  'marks-max',
  'marks-new',
  'assigned',
  'done',
  'skipped',
  'skipped-undo',
  'all-skipped',
  'done-skipped',
  'mixed',
  'read',
  'read-part',
  'read-done',
  'read-rest',
  'finished',
  'finished-more',
  'finished-read',
  'rest',
  'nothing',
  'notes-one',
  'notes-two',
  'line-goal',
  'card-goal',
  'line-late',
  'advice',
  'one',
  'two',
  'four',
  'heart',
  'only-offered',
  'only-active',
  'reader',
  'reader-done',
  'reader-start',
  'reader-rest',
  'day0',
  'day0-keep',
  'nothing-aside',
  'nothing-held',
  'nothing-parts',
  'nothing-start',
  'rest-new',
  'lighter',
  'lighter-nothing',
  'memorize-review',
  'memorize-new',
  'many',
  'logged',
] as const;
export type TodayState = (typeof TODAY_STATES)[number];

export type TodayOptions = {
  /** The top row: `busy` is the minutes pill with a long streak and freezes; `zero` a streak of 0. */
  top?: 'busy' | 'zero';
  /** Back after days away: with or without "Review first"; `week` 7 days with late review first, `month` 30 days with new lines held. */
  away?: 'plain' | 'review' | 'week' | 'month';
};

const NOTES: Record<TodayState, string> = {
  plan: 'The engine’s day: every kind pending',
  old: 'Old review alone',
  recent: 'Recent review alone',
  new: 'New ayahs alone',
  rescue: 'Rescue alone',
  relearn: 'Relearning, no new lines after',
  'relearn-then': 'Relearning, then new lines',
  part: 'A part of a long ayah',
  'part-forgot': 'Long ayah: today’s part rated Forgot, no other new lines today',
  'part-repeat': 'Long ayah: the day after a Forgot, the same part again',
  'part-last': 'Long ayah: the last part, which memorizes the ayah',
  extra: 'An extra from Do more, after a done day',
  short: 'The shortest title',
  long: 'The longest titles',
  'mark-one': 'One mark',
  'marks-max': 'Every mark an old review can carry',
  'marks-new': 'New lines: skipped and halved, tried again',
  assigned: 'A class’s assignments: assigned new lines and an assigned review piece',
  done: 'A task recited, others pending',
  skipped: 'A task skipped earlier',
  'skipped-undo': 'A task skipped just now: Undo',
  'all-skipped': 'Everything skipped, nothing recited: the set-aside card',
  'done-skipped': 'One recited, the one left skipped: Bring back on the card',
  mixed: 'Pending, reading, skipped and done together',
  read: 'Reading pending, with hifz',
  'read-part': 'Reading partly read',
  'read-done': 'Reading read, hifz pending',
  'read-rest': 'A reading rest day',
  finished: 'Day done, no Do more',
  'finished-more': 'Day done, Do more offered',
  'finished-read': 'Day done, reading done too',
  rest: 'A rest day',
  nothing: 'Nothing today',
  'notes-one': 'One note under the day’s lists',
  'notes-two': 'Two notes (the most)',
  'line-goal': 'The one line: a goal due soon',
  'card-goal': 'New ayahs that serve a goal on track: the card names it',
  'line-late': 'Passages slipping and the review is featured: its mark says it, no advice',
  advice: 'The guard: late review pending behind another task, so Hudhud leads to it (the engine puts review first)',
  one: 'A day of one task',
  two: 'A day of two tasks',
  four: 'A day of four tasks',
  heart: 'The by-heart suggestion card',
  'only-offered': 'Today only, offered',
  'only-active': 'Today only, set',
  reader: 'Reading only: today’s portion',
  'reader-done': 'Reading only: read',
  'reader-start': 'Reading only: no khatm going',
  'reader-rest': 'Reading only: a rest day',
  day0: 'Joined today, nothing memorized: new lines',
  'day0-keep': 'Joined today, keeping two juz: nothing due yet',
  'nothing-aside': 'Nothing today: the rest is set aside',
  'nothing-held': 'Nothing today: new lines wait for review',
  'nothing-parts': 'Nothing today: certain juz, none chosen',
  'nothing-start': 'Nothing due today: a session can be started',
  'rest-new': 'A rest day with no streak yet',
  lighter: 'A lighter day: review only, a third of the minutes',
  'lighter-nothing': 'A lighter day with nothing due',
  'memorize-review': 'Memorize now with review pending (add &open=memorize)',
  'memorize-new': 'Memorize now opens today’s new lines (add &open=memorize)',
  many: 'Six tasks: featured, Up next, Skipped and Completed together',
  logged: 'A session logged from outside the app',
};

/** The store values for a state. `real` supplies everything a fixture does not care about. */
export function todayFixture(state: TodayState, now: number, real: Store, options: TodayOptions = {}): TodayFixture {
  const today = dayKey(now);
  const snapshot = reciter(now);
  const settings: PlanSettings = { ...DEFAULT_SETTINGS, minutes: 45, hifz: true, motives: [] };
  const built = buildPlan(snapshot, settings, now, NO_AGENDA);
  const byKind = (kind: Task['kind'], fallback: Task) => built.find((t) => t.kind === kind) ?? fallback;
  const old = byKind('old', task('old', 'Al-Mulk to Al-Haqqah', '6 sections', [{ start: surahRange(67).start, end: surahRange(69).end }], 14));
  const recent = byKind('recent', task('recent', 'Al-Waqi\'ah to Al-Hadid', '7 sections', [{ start: surahRange(56).start, end: surahRange(57).end }], 12));
  const fresh = byKind('new', task('new', 'Ar-Rahman 1–25', '25 ayahs', [{ start: surahRange(55).start, end: surahRange(55).start + 24 }], 15));
  const rescue = byKind('rescue', task('rescue', 'Ar-Rahman 26–45', '1 section', [{ start: surahRange(55).start + 25, end: surahRange(55).start + 44 }], 5));
  const all = [old, recent, fresh, rescue];
  const status = { ...planStatus(snapshot, settings, now, NO_AGENDA), overloaded: false, targetMissed: false, away: null };
  const log = (tasks: Task[], extra: LogRow[] = []): LogRow[] => [...tasks.map((t) => ({ day: today, kind: t.kind, title: t.title, rating: t.rating ?? 'solid', noor: t.earned ?? 0, at: now })), ...extra];
  const portion = quarterRange(9);
  const reading = (left: Range | null, isDone = false): ReadingToday => ({ day: today, rest: false, portion, left, done: isDone, minutes: readMinutes(left ?? portion), next: (left ?? portion).start });
  const readRow: LogRow = { day: today, kind: READ_LOG, title: 'Reading', rating: 'read', noor: 12, at: now };
  const rest: ReadingToday = { day: today, rest: true, portion: null, left: null, done: false, minutes: 0, next: portion.start };
  const reader: PlanSettings = { ...settings, hifz: false, goal: 'keep' };

  const base: Partial<Store> = {
    ready: true,
    onboarded: true,
    snapshot,
    now,
    settings,
    plan: all,
    log: [],
    streak: 12,
    freezes: 1,
    freezeNotice: null,
    agenda: NO_AGENDA,
    skippedToday: [],
    status,
    reading: null,
    heartSuggestion: null,
    guidance: null,
    // The next lines "Memorize now" offers (lib/extra): any day, whatever review says.
    extras: { new: { ...fresh, id: 'extra-1', extra: true }, review: null, left: 2, pendingNew: null },
    asides: [],
    todayOnly: null,
    todayOnlyOffered: false,
    pause: null,
    pausedDays: new Set<string>(),
    lighterMinutes: pauseMinutes(settings.minutes),
    asks: { ...real.asks, heart: true },
  };

  const mark = (t: Task, more: Partial<Task>): Task => ({ ...t, ...more });
  let values: Partial<Store> = {};
  let skipped: string | undefined;
  switch (state) {
    case 'plan':
      break;
    case 'all-skipped':
      values = { plan: [], skippedToday: [old, recent] };
      break;
    case 'done-skipped':
      values = { plan: [done(old)], skippedToday: [recent], log: log([done(old)]) };
      break;
    case 'advice':
      // Not an order the engine builds (review comes first): the guard's own state, for the bench.
      values = { plan: [fresh, mark(old, { overdue: true }), recent], status: { ...status, behind: 3 } };
      break;
    case 'old':
      values = { plan: [old] };
      break;
    case 'recent':
      values = { plan: [recent] };
      break;
    case 'new':
      values = { plan: [fresh] };
      break;
    case 'rescue':
      values = { plan: [rescue] };
      break;
    case 'relearn':
      values = { plan: [old, mark(fresh, { relearn: true, title: 'Al-Baqarah 253–260', subtitle: '8 ayahs' })] };
      break;
    case 'relearn-then': {
      const then = { title: 'Al-Mursalat 15–28', ranges: [{ start: surahRange(77).start + 14, end: surahRange(77).start + 27 }], minutes: 6 };
      values = {
        plan: [mark(fresh, { relearn: true, title: 'Al-Mursalat 1–14, then 15–28', subtitle: '28 ayahs', ranges: [{ start: surahRange(77).start, end: surahRange(77).start + 27 }], then }), old],
        status: { ...status, relearning: true },
      };
      break;
    }
    case 'part': {
      const ayah = surahRange(2).start + 281;
      values = { plan: [mark(fresh, { title: 'Al-Baqarah 282, day 2 of 4', subtitle: '1 ayah', ranges: [{ start: ayah, end: ayah }], part: { ayah, index: 2, of: 4 }, longAyah: true }), recent] };
      break;
    }
    // Long ayah (owner D-K): a part rated Forgot is logged and leaves progress untouched, so the same part comes again;
    // while a part was recited today no other new lines are offered; the last part memorizes the ayah.
    case 'part-forgot': {
      const ayah = surahRange(2).start + 281;
      const part = done(mark(fresh, { title: 'Al-Baqarah 282, day 2 of 4', subtitle: '1 ayah', ranges: [{ start: ayah, end: ayah }], part: { ayah, index: 2, of: 4 }, longAyah: true }), 'weak');
      values = { plan: [part, recent], log: log([part]), extras: { ...base.extras!, new: null } };
      break;
    }
    case 'part-repeat': {
      // The day after a Forgot: the same part, day 2 of 4 again (1 of 4 done before it).
      const ayah = surahRange(2).start + 281;
      values = { plan: [mark(fresh, { title: 'Al-Baqarah 282, day 2 of 4', subtitle: '1 ayah', ranges: [{ start: ayah, end: ayah }], part: { ayah, index: 2, of: 4 }, longAyah: true }), recent] };
      break;
    }
    case 'part-last': {
      const ayah = surahRange(2).start + 281;
      values = { plan: [mark(fresh, { title: 'Al-Baqarah 282, day 4 of 4', subtitle: '1 ayah', ranges: [{ start: ayah, end: ayah }], part: { ayah, index: 4, of: 4 }, longAyah: true }), recent] };
      break;
    }
    case 'extra': {
      const finished = [done(old), done(recent, 'shaky'), done(fresh)];
      values = { plan: [...finished, mark(old, { id: 'extra-1', extra: true, title: 'Al-Mujadila to Al-Hashr', subtitle: '5 sections' })], log: log(finished) };
      break;
    }
    case 'short':
      values = { plan: [mark(old, { title: 'Al-\'Asr', subtitle: '1 section', ranges: [surahRange(103)], minutes: 1 }), recent] };
      break;
    case 'long':
      values = {
        plan: [
          mark(old, { title: 'Al-Mujadila 1 to Al-Hashr 10, then Al-Mumtahanah 1 to As-Saf 9', subtitle: '11 sections' }),
          mark(recent, { title: 'Al-Munafiqun 1 to At-Taghabun 10 and 2 more' }),
          mark(fresh, { title: 'Al-Mumtahanah 10 to Al-Munafiqun 8', subtitle: '38 ayahs' }),
        ],
      };
      break;
    case 'mark-one':
      values = { plan: [mark(old, { overdue: true }), recent, fresh] };
      break;
    case 'marks-max':
      // New work is held and paused, so there is no new task: the old review carries every mark.
      values = {
        plan: [
          mark(old, {
            title: 'Al-Mujadila 1 to Al-Hashr 10, then Al-Mulk',
            skippedTimes: 4,
            catchUp: true,
            holdsNew: true,
            holdsRelearn: true,
            overdue: true,
            returnedEarly: [{ title: 'Al-Mulk', reason: 'weak' }],
            assigned: true,
          }),
          recent,
        ],
        status: { ...status, slowed: 'paused', repairPercent: 55, behind: 4 },
      };
      break;
    case 'marks-new':
      values = { plan: [mark(fresh, { skippedTimes: 3, slowed: 'halved', retry: true }), old] };
      break;
    case 'assigned': {
      // The engine's own day for the same reciter with a class's assignments (lib/assigned): Ya-Sin to
      // memorize, Al-Mulk to review. The marks are set by hand only where today's engine day has no room for them.
      const assigned: Assigned[] = [
        { id: 'fixture-memorize', kind: 'memorize', range: surahRange(36), due: shiftDay(today, 6), from: today, className: 'Saturday class' },
        { id: 'fixture-review', kind: 'review', range: surahRange(67), due: shiftDay(today, 3), from: today, className: 'Saturday class' },
      ];
      const agenda: Agenda = { ...NO_AGENDA, assigned };
      const given = buildPlan(snapshot, settings, now, agenda);
      const newTask = given.find((t) => t.kind === 'new' && t.assigned) ?? mark(fresh, { title: 'Ya-Sin 1–12', subtitle: '12 ayahs', ranges: [{ start: surahRange(36).start, end: surahRange(36).start + 11 }], assigned: true });
      const oldTask =
        given.find((t) => t.kind === 'old' && t.assigned) ??
        mark(old, {
          assigned: true,
          pieces: [
            { role: 'run', title: old.title, ranges: old.ranges, minutes: (old.minutes ?? 10) - 3 },
            { role: 'assigned', title: 'Al-Mulk 1–14', ranges: [{ start: surahRange(67).start, end: surahRange(67).start + 13 }], minutes: 3 },
          ],
        });
      values = { agenda, plan: [oldTask, ...given.filter((t) => t.kind === 'recent'), newTask, ...given.filter((t) => t.kind === 'rescue')] };
      break;
    }
    case 'done': {
      const finished = done(old, 'shaky');
      values = { plan: [finished, recent, fresh], log: log([finished]) };
      break;
    }
    case 'skipped':
      values = { plan: [recent, fresh], skippedToday: [old] };
      break;
    case 'skipped-undo':
      values = { plan: [recent, fresh], skippedToday: [old] };
      skipped = old.id;
      break;
    case 'mixed': {
      const finished = done(old);
      values = { plan: [finished, fresh], skippedToday: [recent], reading: reading(portion), log: log([finished]) };
      break;
    }
    case 'read':
      values = { reading: reading(portion) };
      break;
    case 'read-part':
      values = { plan: [fresh], reading: reading({ start: portion.start + 9, end: portion.end }) };
      break;
    case 'read-done':
      values = { plan: [fresh], reading: reading(null, true), log: [readRow] };
      break;
    case 'read-rest':
      values = { plan: [fresh], reading: rest };
      break;
    case 'finished': {
      const finished = [done(old), done(recent, 'shaky'), done(fresh, 'weak')];
      values = { plan: finished, log: log(finished), extras: { new: null, review: null, left: 0, pendingNew: null } };
      break;
    }
    case 'memorize-review':
      values = { plan: [old, recent] };
      break;
    case 'memorize-new':
      values = { plan: [old, fresh] };
      break;
    case 'many': {
      const finished = [done(old), done(recent, 'shaky')];
      const extra = mark(old, { id: 'extra-1', extra: true, title: 'Al-Mujadila to Al-Hashr', subtitle: '5 sections' });
      values = { plan: [fresh, extra, ...finished], skippedToday: [rescue], reading: reading(portion), log: log(finished) };
      break;
    }
    case 'logged': {
      const away = done(mark(recent, { id: 'extra-1', extra: true, logged: true, title: 'Al-Mulk', subtitle: '2 sections', minutes: 15 }));
      values = { plan: [old, fresh, away], log: log([away]) };
      break;
    }
    case 'finished-more': {
      const finished = [done(old)];
      values = { plan: finished, log: log(finished), extras: { new: mark(fresh, { id: 'extra-1', extra: true }), review: mark(recent, { id: 'extra-1', extra: true }), left: 2 } };
      break;
    }
    case 'finished-read': {
      const finished = [done(old), done(fresh)];
      values = { plan: finished, reading: reading(null, true), log: log(finished, [readRow]), extras: { new: mark(fresh, { id: 'extra-1', extra: true }), review: null, left: 1 } };
      break;
    }
    case 'rest':
      values = { plan: [], settings: { ...settings, days: settings.days.map((on, i) => (i === new Date(now).getDay() ? false : on)) }, snapshot, extras: { new: mark(fresh, { id: 'extra-1', extra: true }), review: mark(old, { id: 'extra-1', extra: true }), left: 2 } };
      break;
    case 'nothing-start':
      values = { plan: [], snapshot, settings: { ...settings, goal: 'keep' }, extras: { new: null, review: mark(old, { id: 'extra-1', extra: true }), left: 2 } };
      break;
    case 'nothing':
      values = { plan: [], snapshot: emptySnapshot(), settings: { ...settings, goal: 'keep' } };
      break;
    case 'notes-one':
      values = { settings: { ...settings, motives: ['date'], targetAt: now + 400 * DAY_MS }, status: { ...status, targetMissed: false, finishAt: now + 300 * DAY_MS } };
      break;
    case 'line-goal': {
      // A dated goal due within a week: the one line above the card says it (and the notes do not again).
      const goal = { id: 'fixture-goal', target: { unit: 'surah' as const, n: 18 }, by: shiftDay(today, 13), from: shiftDay(today, -20) };
      values = { status: { ...status, behind: 0, goals: [{ goal, title: 'Al-Kahf', status: 'on-track', landsOn: shiftDay(today, 10), daysLeft: 6, count: { kept: 8, total: 12 }, canMeet: false }] } };
      break;
    }
    case 'card-goal': {
      // New ayahs inside an on-track goal far from its day: Hudhud's line is silent, the card says "For" and its name, and Why says its day.
      // The goal is on whatever surah the bench's new ayahs are in.
      const n = surahOfAyah(fresh.ranges[0].start).n;
      const goal = { id: 'fixture-goal', target: { unit: 'surah' as const, n }, by: shiftDay(today, 40), from: shiftDay(today, -5) };
      values = {
        plan: [old, fresh],
        agenda: { ...NO_AGENDA, goals: [goal] },
        status: { ...status, behind: 0, goals: [{ goal, title: surahOfAyah(fresh.ranges[0].start).en, status: 'on-track', landsOn: shiftDay(today, 30), daysLeft: 40, count: { kept: 0, total: 3 }, canMeet: false }] },
      };
      break;
    }
    case 'one':
      values = { plan: [fresh] };
      break;
    case 'two':
      values = { plan: [old, fresh] };
      break;
    case 'four':
      values = { plan: all };
      break;
    case 'line-late':
      values = { status: { ...status, behind: 3 } };
      break;
    case 'notes-two':
      values = {
        settings: { ...settings, motives: ['date', 'weak'], targetAt: now + 200 * DAY_MS },
        status: { ...status, targetMissed: true, neededMinutes: 60 },
        guidance: { kind: 'more-review', to: 'keep', count: 12 },
      };
      break;
    case 'heart':
      values = { heartSuggestion: { surah: 112, title: 'Al-Ikhlas', months: 6 }, guidance: { kind: 'available' }, settings: { ...settings, motives: ['weak'] } };
      break;
    case 'only-offered':
      values = { todayOnlyOffered: true };
      break;
    case 'only-active':
      values = { plan: [fresh, mark(recent, { floor: true })], skippedToday: [old, rescue], todayOnly: { day: today, keep: 'new', kinds: ['old', 'rescue'] } };
      break;
    case 'reader':
      values = { settings: reader, plan: [], snapshot: emptySnapshot(), reading: reading(portion) };
      break;
    case 'reader-done':
      values = { settings: reader, plan: [], snapshot: emptySnapshot(), reading: reading(null, true), log: [readRow] };
      break;
    case 'reader-start':
      values = { settings: reader, plan: [], snapshot: emptySnapshot(), reading: null };
      break;
    case 'day0': {
      const none = emptySnapshot();
      values = { snapshot: none, plan: buildPlan(none, settings, now, NO_AGENDA), status: { ...planStatus(none, settings, now, NO_AGENDA), away: null }, streak: 0, freezes: 0 };
      break;
    }
    case 'day0-keep': {
      // Marked in setup as known, reviewed today: nothing is due on the first day.
      const keep: PlanSettings = { ...settings, goal: 'keep' };
      const two = withRows(emptySnapshot(), [...rows(juzRange(30), 0.9, 0, null, now), ...rows(juzRange(29), 0.9, 0, null, now)]);
      values = { snapshot: two, settings: keep, plan: buildPlan(two, keep, now, NO_AGENDA), status: { ...planStatus(two, keep, now, NO_AGENDA), away: null }, streak: 0, freezes: 0 };
      break;
    }
    case 'nothing-aside':
      values = { plan: [], asides: [{ id: 'a' } as Store['asides'][number]], status: { ...status, finishAt: null } };
      break;
    case 'nothing-held':
      values = { plan: [], status: { ...status, slowed: 'paused', finishAt: now + 300 * DAY_MS } };
      break;
    case 'nothing-parts':
      values = { plan: [], snapshot: emptySnapshot(), settings: { ...settings, goal: 'parts', goalJuz: [] }, streak: 0, freezes: 0 };
      break;
    case 'rest-new':
      values = { plan: [], snapshot: emptySnapshot(), settings: { ...settings, days: settings.days.map((on, i) => (i === new Date(now).getDay() ? false : on)) }, streak: 0, freezes: 0 };
      break;
    case 'lighter':
    case 'lighter-nothing': {
      // Lighter days (lib/pause), the third of seven: the engine's own small day, or one with nothing due.
      const paused: Agenda = { ...NO_AGENDA, pause: startPause(undefined, dayKey(now - 2 * DAY_MS), 7)! };
      values = {
        agenda: paused,
        pause: pauseView(paused.pause, today),
        pausedDays: pausedDays(paused.pause),
        plan: state === 'lighter' ? buildPlan(snapshot, settings, now, paused) : [],
        ...(state === 'lighter-nothing' ? { extras: { new: null, review: mark(old, { id: 'extra-1', extra: true }), left: 2 } } : {}),
      };
      break;
    }
    case 'reader-rest':
      values = { settings: { ...reader, days: reader.days.map((on, i) => (i === new Date(now).getDay() ? false : on)) }, plan: [], snapshot: emptySnapshot(), reading: rest };
      break;
  }

  const merged: Partial<Store> = { ...base, ...values };
  // Today's own new lines, while they wait, are what "Memorize now" opens.
  const extras = merged.extras ?? base.extras!;
  merged.extras = { ...extras, pendingNew: extras.pendingNew ?? (merged.plan ?? []).find((t) => t.kind === 'new' && !t.done) ?? null };
  if (options.top === 'busy') {
    merged.status = { ...(merged.status ?? status), overloaded: true, neededMinutes: 120 };
    merged.streak = 1284;
    merged.freezes = 2;
  } else if (options.top === 'zero') {
    merged.streak = 0;
    merged.freezes = 0;
  }
  if (options.away) {
    const days = options.away === 'week' ? 7 : options.away === 'month' ? 30 : 9;
    const reviewFirst = options.away !== 'plain';
    merged.status = { ...(merged.status ?? status), away: { days, missedDays: days - 1, reviewFirst, newHeld: reviewFirst && options.away !== 'week' } };
  }
  // A state that sets late sections (`status.behind` here) has Today count them so, not from the fixture's snapshot.
  return { note: NOTES[state], values: merged, skipped, late: values.status?.behind };
}

export const todayNote = (state: TodayState) => NOTES[state];
