import { AYAH_LINES, juzOfAyah, surahOfAyah, surahRange, surahs, TOTAL_JUZ } from '@/data/quran';
import { addAside, readAgenda, agendaRows, settleAgenda } from '@/lib/agenda';
import { orderGoals } from '@/lib/assigned';
import { extraChoices } from '@/lib/extra';
import { forecast } from '@/lib/forecast';
import { addGoal, goalNeeds, learningOrder, learningPlaces } from '@/lib/goals';
import {
  BEGUN_SHARE,
  begunSurahs,
  clearOrder,
  DIRECTIONS,
  type LearnOrder,
  migrateDirection,
  movePin,
  NO_ORDER,
  orderKeyOf,
  ORDER_KEY,
  orderText,
  pinNext,
  pushLater,
  readAmmaFrom,
  readOrder,
  settleOrder,
  surahOrder,
} from '@/lib/order';
import { type Agenda, buildPlan, DEFAULT_SETTINGS, NO_AGENDA, type PlanSettings, planStatus, sessionNew, type Task, upNext } from '@/lib/plan';
import { type Snapshot, withRows } from '@/lib/snapshot';
import { AyahState, DAY_MS, dayKey, shiftDay } from '@/lib/strength';
import { memorizedRows, NOW, rowsFor, snapshotOf } from '@/lib/testing';
import { simulate } from '@/lib/testing-sim';

const S: PlanSettings = { ...DEFAULT_SETTINGS, minutes: 30 };
const TODAY = dayKey(NOW);
const name = (n: number) => surahs[n - 1].en;
const newOf = (tasks: Task[]) => tasks.find((t) => t.kind === 'new');
const firstSurah = (task: Task | undefined) => (task ? surahOfAyah(task.ranges[0].start).n : null);
const half = (n: number) => {
  const { start, end } = surahRange(n);
  return { start, end: start + Math.floor((end - start + 1) / 2) - 1 };
};

/**
 * The owner's account: all of Juz 30, three surahs of Juz 29 (Al-Mulk, Al-Qalam,
 * Al-Haqqah) and half of the fourth (Al-Ma'arij), all held well, marked in setup.
 */
const OWNER = (): Snapshot =>
  snapshotOf([
    { ranges: [{ start: surahRange(78).start, end: surahRange(114).end }], strength: 0.9, reviewedDaysAgo: 4 },
    { ranges: [surahRange(67), surahRange(68), surahRange(69), half(70)], strength: 0.9, reviewedDaysAgo: 6 },
  ]);
const MAARIJ_REST = half(70).end + 1;

describe('the direction', () => {
  // The 'juz' key is the order of `ammaFrom: 'end'` (the default until 2026-12-02), unchanged.
  test("'juz': Juz 'Amma from An-Nas back, then each juz from its first surah, Juz 29 down to Juz 1", () => {
    const order = surahOrder('juz');
    expect(order).toHaveLength(114);
    expect(new Set(order).size).toBe(114);
    // Juz 30: 114 back to 78.
    expect(order.slice(0, 37)).toEqual(Array.from({ length: 37 }, (_, i) => 114 - i));
    // Juz 29: Al-Mulk forward to Al-Mursalat.
    expect(order.slice(37, 48)).toEqual([67, 68, 69, 70, 71, 72, 73, 74, 75, 76, 77]);
    // Juz 28: Al-Mujadila forward to At-Tahrim.
    expect(order.slice(48, 57)).toEqual([58, 59, 60, 61, 62, 63, 64, 65, 66]);
    // A surah is placed in the juz it begins in, once: Juz 1 is Al-Fatihah and Al-Baqarah, last.
    expect(order.slice(-2)).toEqual([1, 2]);
    // Juz by juz from the end, each juz's surahs ascending.
    const juzOf = (n: number) => juzOfAyah(surahRange(n).start);
    for (let i = 37; i + 1 < order.length; i++) {
      const [a, b] = [order[i], order[i + 1]];
      expect(juzOf(a) > juzOf(b) || (juzOf(a) === juzOf(b) && a < b)).toBe(true);
    }
    expect(juzOf(order[0])).toBe(TOTAL_JUZ);
  });

  test("'end' and 'start' are as before", () => {
    expect(surahOrder('end')[0]).toBe(114);
    expect(surahOrder('end')[113]).toBe(1);
    expect(surahOrder('start')[0]).toBe(1);
    expect(DEFAULT_SETTINGS.direction).toBe('juz');
    expect(DIRECTIONS[0]).toBe('juz');
  });

  test("a saved 'end' nobody chose reads as 'juz'; a chosen one stands; nothing else changes", () => {
    expect(migrateDirection({ direction: 'end' as const }).direction).toBe('juz');
    expect(migrateDirection({ direction: 'end' as const, orderChosen: true }).direction).toBe('end');
    expect(migrateDirection({ direction: 'start' as const }).direction).toBe('start');
    const juz = { direction: 'juz' as const };
    expect(migrateDirection(juz)).toBe(juz);
    expect(migrateDirection({ direction: 'sideways' as never }).direction).toBe('juz');
    // Idempotent.
    const once = migrateDirection({ ...S, direction: 'end' as const });
    expect(migrateDirection(once)).toBe(once);
  });
});

describe('where each juz begins (settings.ammaFrom)', () => {
  const AMMA = Array.from({ length: 37 }, (_, i) => 78 + i);
  const juzOf = (n: number) => juzOfAyah(surahRange(n).start);

  test("absent and 'start' are every juz forward; 'end' is Juz 'Amma from An-Nas; 'back' is every juz from its last surah", () => {
    expect(orderKeyOf({ direction: 'juz' })).toBe('juz-amma-start');
    expect(orderKeyOf({ direction: 'juz', ammaFrom: 'start' })).toBe('juz-amma-start');
    expect(orderKeyOf({ direction: 'juz', ammaFrom: 'end' })).toBe('juz');
    expect(orderKeyOf({ direction: 'juz', ammaFrom: 'back' })).toBe('juz-back');
    // The default settings carry no choice: the order is the forward one.
    expect(DEFAULT_SETTINGS.ammaFrom).toBeUndefined();
    expect(orderKeyOf(DEFAULT_SETTINGS)).toBe('juz-amma-start');
    // The other directions never read it.
    for (const ammaFrom of ['start', 'end', 'back'] as const) {
      expect(orderKeyOf({ direction: 'end', ammaFrom })).toBe('end');
      expect(orderKeyOf({ direction: 'start', ammaFrom })).toBe('start');
    }
  });

  test('a saved value that is not a choice reads as the default', () => {
    expect(readAmmaFrom('start')).toBe('start');
    expect(readAmmaFrom('end')).toBe('end');
    expect(readAmmaFrom('back')).toBe('back');
    for (const v of [undefined, null, '', 'juz', 'sideways', 0, true, {}]) expect(readAmmaFrom(v)).toBe('start');
    expect(orderKeyOf({ direction: 'juz', ammaFrom: 'sideways' as never })).toBe('juz-amma-start');
  });

  test("'start': Juz 'Amma from An-Naba forward, the rest as under 'end'", () => {
    const end = surahOrder(orderKeyOf({ direction: 'juz', ammaFrom: 'end' }));
    const front = surahOrder(orderKeyOf({ direction: 'juz', ammaFrom: 'start' }));
    expect(end.slice(0, 37)).toEqual([...AMMA].reverse());
    expect(front.slice(0, 37)).toEqual(AMMA);
    expect(front.slice(37)).toEqual(end.slice(37));
    // Every juz ascending, Juz 30 down to Juz 1.
    for (let i = 0; i + 1 < front.length; i++) {
      const [a, b] = [front[i], front[i + 1]];
      expect(juzOf(a) > juzOf(b) || (juzOf(a) === juzOf(b) && a < b)).toBe(true);
    }
  });

  test("'back': every juz from its last surah back to its first, Juz 30 down to Juz 1", () => {
    const back = surahOrder('juz-back');
    expect(back).toHaveLength(114);
    expect(new Set(back).size).toBe(114);
    // Juz 30: An-Nas back to An-Naba.
    expect(back.slice(0, 37)).toEqual([...AMMA].reverse());
    // Juz 29: Al-Mursalat back to Al-Mulk.
    expect(back.slice(37, 48)).toEqual([77, 76, 75, 74, 73, 72, 71, 70, 69, 68, 67]);
    // Juz 28: At-Tahrim back to Al-Mujadila.
    expect(back.slice(48, 57)).toEqual([66, 65, 64, 63, 62, 61, 60, 59, 58]);
    // Juz 1 is last: Al-Baqarah, then Al-Fatihah.
    expect(back.slice(-2)).toEqual([2, 1]);
    for (let i = 0; i + 1 < back.length; i++) {
      const [a, b] = [back[i], back[i + 1]];
      expect(juzOf(a) > juzOf(b) || (juzOf(a) === juzOf(b) && a > b)).toBe(true);
    }
    // The same juz in the same places as the forward order, each one reversed.
    const front = surahOrder('juz-amma-start');
    expect(back.map(juzOf)).toEqual(front.map(juzOf));
  });

  test.each([
    ['start', 78, 79],
    ['end', 114, 113],
    ['back', 114, 113],
  ] as const)('%s: a reciter with nothing memorized begins with %s, then %s', (ammaFrom, first, second) => {
    const settings = { ...S, ammaFrom };
    expect(firstSurah(newOf(buildPlan(snapshotOf([]), settings, NOW)))).toBe(first);
    const seen: number[] = [];
    simulate({
      start: snapshotOf([]),
      settings,
      days: 20,
      pattern: 'solid',
      onDay: (d) => {
        const n = firstSurah(newOf(d.plan));
        if (n !== null && seen[seen.length - 1] !== n) seen.push(n);
      },
    });
    expect(seen.slice(0, 2)).toEqual([first, second]);
  });

  test('no choice saved: a reciter with nothing memorized begins with An-Naba', () => {
    expect(S.ammaFrom).toBeUndefined();
    const task = newOf(buildPlan(snapshotOf([]), S, NOW))!;
    expect(firstSurah(task)).toBe(78);
    expect(task.ranges[0].start).toBe(surahRange(78).start);
    expect(buildPlan(snapshotOf([]), S, NOW)).toEqual(buildPlan(snapshotOf([]), { ...S, ammaFrom: 'start' }, NOW));
  });

  test.each([
    ['start', [70, 71, 72, 73, 74, 75]],
    ['end', [70, 71, 72, 73, 74, 75]],
    ['back', [70, 77, 76, 75, 74, 73]],
  ] as const)("%s: the owner's begun surah still comes first, then the rest of Juz 29 in its order", (ammaFrom, expected) => {
    const view = upNext(OWNER(), { ...S, ammaFrom }, NOW);
    expect(view.items.map((i) => i.surah)).toEqual(expected);
    expect(view.items[0].why).toBe('begun');
  });

  test('review is the same wherever a juz begins', () => {
    const snapshot = snapshotOf([{ ranges: [surahRange(67), surahRange(114), surahRange(113)], strength: 0.9, reviewedDaysAgo: 9 }]);
    const review = (ammaFrom?: 'end' | 'start' | 'back') =>
      buildPlan(snapshot, { ...S, ammaFrom }, NOW)
        .filter((t) => t.kind !== 'new')
        .map((t) => [t.id, t.ranges, t.minutes]);
    expect(review('start')).toEqual(review('end'));
    expect(review('back')).toEqual(review('end'));
    expect(review()).toEqual(review('end'));
    expect(review('end').length).toBeGreaterThan(0);
  });
});

describe("the owner's account: Juz 30, Al-Mulk to Al-Haqqah, half of Al-Ma'arij", () => {
  test.each(DIRECTIONS)('%s: new lines continue Al-Ma\'arij from its first unlearned ayah', (direction) => {
    const snapshot = OWNER();
    const task = newOf(buildPlan(snapshot, { ...S, direction }, NOW))!;
    expect(task.ranges[0].start).toBe(MAARIJ_REST);
    expect(task.title.startsWith(name(70))).toBe(true);
  });

  test.each([
    ['juz', 71, 72],
    ['end', 77, 76],
    ['start', 1, 2],
  ] as const)("%s: once Al-Ma'arij is whole, the next are %s then %s", (direction, then, after) => {
    const settings = { ...S, direction };
    const seen: number[] = [];
    simulate({
      start: OWNER(),
      settings,
      days: 40,
      pattern: 'solid',
      onDay: (d) => {
        const n = firstSurah(newOf(d.plan));
        if (n !== null && seen[seen.length - 1] !== n) seen.push(n);
      },
    });
    expect(seen.slice(0, 3)).toEqual([70, then, after]);
  });

  test('Up next says the same, in order', () => {
    const view = upNext(OWNER(), S, NOW);
    expect(view.relearning).toBe(false);
    expect(view.items.map((i) => i.surah)).toEqual([70, 71, 72, 73, 74, 75]);
    expect(view.items[0]).toMatchObject({ why: 'begun', ranges: [{ start: MAARIJ_REST, end: surahRange(70).end }] });
    expect(view.items[1].why).toBe('order');
    expect(view.items[1].title).toBe(name(71));
  });
});

describe('finish what is begun', () => {
  const fresh = (snapshot: Snapshot) => (id: number) => snapshot.state[id] === AyahState.NotStarted;

  test('a quarter known is begun; a few famous ayahs are not', () => {
    const kahfTen = { start: surahRange(18).start, end: surahRange(18).start + 9 };
    const kursi = surahRange(2).start + 254;
    const snapshot = snapshotOf([{ ranges: [kahfTen, { start: kursi, end: kursi }, half(70)], strength: 0.9, reviewedDaysAgo: 3 }]);
    expect(begunSurahs(snapshot, fresh(snapshot), 'juz')).toEqual([70]);
    expect(BEGUN_SHARE).toBe(0.25);
  });

  test('lines tried as new in the app begin a surah, however few; wholly memorized or not wanted is not begun', () => {
    const tried = withRows(OWNER(), rowsFor([{ start: surahRange(36).start, end: surahRange(36).start + 1 }], { state: AyahState.NotStarted, strength: 0, last_reviewed_at: NOW - DAY_MS, memorized_at: 0, updated_at: NOW }));
    expect(begunSurahs(tried, fresh(tried), 'juz')).toEqual([36, 70]);
    // Set aside (not wanted): not begun.
    const notYasin = (id: number) => fresh(tried)(id) && surahOfAyah(id).n !== 36;
    expect(begunSurahs(tried, notYasin, 'juz')).toEqual([70]);
  });

  test('the most recently worked on first, then the most progressed', () => {
    const older = withRows(
      snapshotOf([{ ranges: [half(70)], strength: 0.9, reviewedDaysAgo: 3 }]),
      memorizedRows({ ranges: [{ start: surahRange(36).start, end: surahRange(36).start + 30 }], strength: 0.9, reviewedDaysAgo: 1, learnedDaysAgo: 2 }),
    );
    expect(begunSurahs(older, fresh(older), 'juz')).toEqual([36, 70]);
    // Both from setup: the further along first (three quarters of Al-Mursalat before half of Al-Ma'arij).
    const r77 = surahRange(77);
    const both = snapshotOf([{ ranges: [half(70), { start: r77.start, end: r77.start + 37 }], strength: 0.9, reviewedDaysAgo: 3 }]);
    expect(begunSurahs(both, fresh(both), 'juz')).toEqual([77, 70]);
  });

  test('a short surah begun is still never cut: it is finished whole when the day holds it', () => {
    // Half of An-Naba known: it is continued, and its end is a surah's end or a section's.
    const r78 = surahRange(78);
    const snapshot = snapshotOf([{ ranges: [{ start: r78.start, end: r78.start + 19 }], strength: 0.9, reviewedDaysAgo: 3 }]);
    const task = newOf(buildPlan(snapshot, S, NOW))!;
    expect(task.ranges[0].start).toBe(r78.start + 20);
  });
});

describe('precedence: relearning, goals and assignments, pins, begun, the direction, later', () => {
  const kahf = 18;
  const yasin = 36;
  const withOrder = (agenda: Agenda, order: LearnOrder) => ({ ...agenda, order });

  test('a dated goal comes before what is begun', () => {
    const goals = addGoal(undefined, { unit: 'surah', n: kahf }, shiftDay(TODAY, 60), OWNER(), TODAY)!;
    expect(firstSurah(newOf(buildPlan(OWNER(), S, NOW, { ...NO_AGENDA, goals })))).toBe(kahf);
  });

  test('a pin comes before what is begun, after dated goals; several pins keep the order chosen', () => {
    const order = pinNext(pinNext(NO_ORDER, yasin)!, kahf)!;
    expect(order.next).toEqual([yasin, kahf]);
    expect(firstSurah(newOf(buildPlan(OWNER(), S, NOW, withOrder(NO_AGENDA, order))))).toBe(yasin);
    const moved = movePin(order, kahf, -1)!;
    expect(moved.next).toEqual([kahf, yasin]);
    expect(firstSurah(newOf(buildPlan(OWNER(), S, NOW, withOrder(NO_AGENDA, moved))))).toBe(kahf);
    // A dated goal is still first.
    const goals = addGoal(undefined, { unit: 'surah', n: 55 }, shiftDay(TODAY, 30), OWNER(), TODAY)!;
    expect(firstSurah(newOf(buildPlan(OWNER(), S, NOW, { ...withOrder(NO_AGENDA, order), goals })))).toBe(55);
    // Up next names the pins as pins.
    expect(upNext(OWNER(), S, NOW, withOrder(NO_AGENDA, order)).items.slice(0, 3).map((i) => [i.surah, i.why])).toEqual([
      [yasin, 'pin'],
      [kahf, 'pin'],
      [70, 'begun'],
    ]);
  });

  test('a pin outside the plan’s goal is learned all the same, as a goal’s material is', () => {
    const keep = { ...S, goal: 'keep' as const };
    expect(newOf(buildPlan(OWNER(), keep, NOW))).toBeUndefined();
    expect(firstSurah(newOf(buildPlan(OWNER(), keep, NOW, withOrder(NO_AGENDA, pinNext(NO_ORDER, yasin)!))))).toBe(yasin);
  });

  test('later goes behind everything, the begun surah too; taken back, it returns to its place', () => {
    const later = pushLater(NO_ORDER, 70)!;
    expect(firstSurah(newOf(buildPlan(OWNER(), S, NOW, withOrder(NO_AGENDA, later))))).toBe(71);
    const order = learningOrder('juz', undefined, { later: [70] });
    expect(order[order.length - 1]).toEqual(surahRange(70));
    expect(clearOrder(later, 70)).toEqual(NO_ORDER);
    // Pinning a later surah takes it out of later; pushing a pin later unpins it.
    expect(pinNext(later, 70)).toEqual({ next: [70], later: [] });
    expect(pushLater({ next: [70], later: [] }, 70)).toEqual({ next: [], later: [70] });
  });

  test('set aside for memorizing is stepped over wherever it is, pinned or begun', () => {
    const aside = addAside(withOrder(NO_AGENDA, pinNext(NO_ORDER, yasin)!), { unit: 'surah', n: yasin }, 'memorize', 14, OWNER(), S, NOW)!;
    const a2 = addAside(aside, { unit: 'surah', n: 70 }, 'memorize', 14, OWNER(), S, NOW)!;
    expect(firstSurah(newOf(buildPlan(OWNER(), S, NOW, a2)))).toBe(71);
    expect(upNext(OWNER(), S, NOW, a2).items[0].surah).toBe(71);
  });

  test('relearning comes first, in mushaf order, whatever is pinned or begun', () => {
    const forgot = withRows(OWNER(), rowsFor([surahRange(67)], { state: AyahState.Memorizing, strength: 0, last_reviewed_at: 0, memorized_at: 0, updated_at: NOW }));
    const task = newOf(buildPlan(forgot, S, NOW, withOrder(NO_AGENDA, pinNext(NO_ORDER, yasin)!)))!;
    expect(task.relearn).toBe(true);
    expect(task.ranges[0].start).toBe(surahRange(67).start);
    expect(upNext(forgot, S, NOW).relearning).toBe(true);
  });

  test('review is never moved: old and recent review are the same with or without any order', () => {
    const plain = buildPlan(OWNER(), S, NOW).filter((t) => t.kind !== 'new');
    const steered = buildPlan(OWNER(), S, NOW, withOrder(NO_AGENDA, { next: [yasin, kahf], later: [70] })).filter((t) => t.kind !== 'new');
    expect(steered).toEqual(plain);
  });

  test('learningPlaces is learningOrder, stretch for stretch', () => {
    const snapshot = OWNER();
    const agenda: Agenda = { ...NO_AGENDA, goals: addGoal(undefined, { unit: 'juz', n: 28 }, shiftDay(TODAY, 90), snapshot, TODAY)!, order: { next: [yasin], later: [72] } };
    const goals = orderGoals(agenda);
    const steer = { begun: [70], later: [72] };
    for (const direction of DIRECTIONS) {
      expect(learningPlaces(direction, goals, steer).map((p) => p.range)).toEqual(learningOrder(direction, goals, steer));
    }
  });
});

describe('everything that says "next" agrees', () => {
  const reciters: [string, () => Snapshot, Agenda][] = [
    ['owner', OWNER, NO_AGENDA],
    ['owner, Ya-Sin pinned, Nuh later', OWNER, { ...NO_AGENDA, order: { next: [36], later: [71] } }],
    ['a beginner', () => snapshotOf([]), NO_AGENDA],
    ['five juz, a begun surah', () => snapshotOf([{ ranges: [{ start: surahRange(42).start + 20, end: surahRange(114).end }], strength: 0.9, reviewedDaysAgo: 5 }]), NO_AGENDA],
  ];

  test.each(reciters)('%s: Today, Up next, "Memorize now", Do more and the week ahead begin at the same ayah', (_name, start, agenda) => {
    for (const direction of DIRECTIONS) {
      const settings = { ...S, direction, minutes: 45 };
      const snapshot = start();
      const plan = buildPlan(snapshot, settings, NOW, agenda);
      const task = newOf(plan)!;
      expect(task).toBeDefined();
      const at = task.ranges[0].start;
      expect(upNext(snapshot, settings, NOW, agenda).items[0].ranges[0].start).toBe(at);
      expect(sessionNew(snapshot, settings, NOW, agenda)!.ranges[0].start).toBe(at);
      // "Do more" offers what Up next would say once today's lines are learned.
      const done = plan.map((t) => ({ ...t, done: true, rating: 'solid' as const }));
      const learned = withRows(snapshot, memorizedRows({ ranges: task.ranges, strength: 0.9, reviewedDaysAgo: 0, learnedDaysAgo: 0 }));
      const more = extraChoices(learned, settings, NOW, done, agenda).new;
      const has = (t: Task, id: number) => t.ranges.some((r) => r.start <= id && id <= r.end);
      if (more) expect(has(more, upNext(learned, settings, NOW, agenda).items[0].ranges[0].start)).toBe(true);
      const week = forecast(snapshot, settings, NOW, plan, 2, agenda);
      // Tomorrow (the week ahead assumes today recited) begins where Up next says once today's lines are learned.
      const tomorrow = newOf(week[1].tasks);
      if (tomorrow && !tomorrow.relearn) expect(has(tomorrow, upNext(learned, settings, NOW, agenda).items[0].ranges[0].start)).toBe(true);
    }
  });

  test("a goal's needs are counted along the steered order", () => {
    const snapshot = OWNER();
    const goals = addGoal(undefined, { unit: 'surah', n: 71 }, shiftDay(TODAY, 120), snapshot, TODAY)!;
    const want = (id: number) => snapshot.state[id] === AyahState.NotStarted;
    const never = () => false;
    let maarij = 0;
    for (let id = MAARIJ_REST; id <= surahRange(70).end; id++) maarij += AYAH_LINES[id];
    let nuh = 0;
    for (let id = surahRange(71).start; id <= surahRange(71).end; id++) nuh += AYAH_LINES[id];
    // The goal's own lines come first: nothing before it.
    const need = goalNeeds(goals, snapshot, 'juz', never, want, { begun: [70] }).get('g1')!;
    expect(need.fresh).toBeCloseTo(nuh, 6);
    // An amount names no material: "1 more juz" from Al-Fatihah waits for the begun Al-Ma'arij first.
    const amount = addGoal(undefined, { unit: 'amount', of: 'juz', count: 1 }, shiftDay(TODAY, 300), snapshot, TODAY)!;
    const steered = goalNeeds(amount, snapshot, 'start', never, want, { begun: [70] }).get('g1')!;
    const plain = goalNeeds(amount, snapshot, 'start', never, want).get('g1')!;
    expect(steered.fresh - plain.fresh).toBeCloseTo(maarij, 6);
    // The plan's status agrees with itself: a pin never moves a dated goal's landing day (dated goals come first).
    const lands = (agenda: Agenda) => planStatus(snapshot, S, NOW, agenda).goals[0].landsOn;
    expect(lands({ ...NO_AGENDA, goals, order: { next: [36], later: [] } })).toBe(lands({ ...NO_AGENDA, goals }));
  });
});

describe('the saved order', () => {
  test('read tolerantly, entry by entry', () => {
    expect(readOrder(null)).toBe(NO_ORDER);
    expect(readOrder('nonsense')).toBe(NO_ORDER);
    expect(readOrder('[1,2]')).toBe(NO_ORDER);
    expect(readOrder(JSON.stringify({ next: [36, 36, 0, 115, 'x', 2.5, 18], later: [18, 70, 70, -1] }))).toEqual({ next: [36, 18], later: [70] });
    expect(readOrder(orderText({ next: [5], later: [9] }))).toEqual({ next: [5], later: [9] });
  });

  test('on the agenda: read, written only when it changes, let go of once a surah is all memorized', () => {
    const agenda = readAgenda(null, null, null, null, null, null, null, null, orderText({ next: [70, 36], later: [71] }));
    expect(agenda.order).toEqual({ next: [70, 36], later: [71] });
    expect(readAgenda(null, null, null).order).toBeUndefined();
    expect(agendaRows(agenda, agenda)).toEqual([]);
    expect(agendaRows(NO_AGENDA, agenda)).toEqual([{ key: ORDER_KEY, value: orderText(agenda.order) }]);
    // Al-Ma'arij learned in full: its pin goes; nothing the plan sees changed, so no rebuild.
    const whole = withRows(OWNER(), memorizedRows({ ranges: [surahRange(70)], strength: 0.9, reviewedDaysAgo: 0 }));
    expect(settleOrder(agenda.order, whole)).toEqual({ next: [36], later: [71] });
    const settled = settleAgenda(agenda, whole, S, NOW);
    expect(settled.agenda.order).toEqual({ next: [36], later: [71] });
    expect(settled.replan).toBe(false);
    expect(settleOrder(agenda.order, OWNER())).toBe(agenda.order);
  });
});
