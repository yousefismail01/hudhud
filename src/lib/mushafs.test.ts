import {
  addMushaf,
  BY_AYAH,
  DEFAULT_MUSHAF,
  type Layout,
  layoutById,
  MADINAH,
  makeLayout,
  type Mushaf,
  MUSHAFS,
  mushafOf,
  REFERENCE,
  REFERENCE_LINES,
} from '@/data/mushafs';
import {
  juzOfAyah,
  juzPages,
  juzRange,
  pageOfAyah,
  pageRange,
  surahsOnPage,
  TOTAL_AYAHS,
  TOTAL_JUZ,
  TOTAL_PAGES,
} from '@/data/quran';
import meta from '@/data/quran-meta.json';
import { afterDay, restingWell, weakSpots } from '@/lib/forecast';
import { describePages, describeRanges, linesCount, pageLabel, pagesCount, pagesWord, stretchLabel } from '@/lib/labels';
import { overview } from '@/lib/overview';
import { pageRangesWithin, rowsForParts } from '@/lib/parts';
import {
  buildPlan,
  DEFAULT_SETTINGS,
  noorFor,
  type PlanSettings,
  rebuildPlan,
  summarizePlan,
  type Task,
} from '@/lib/plan';
import { emptySnapshot, type Snapshot } from '@/lib/snapshot';
import { AyahState, DAY_MS, dayKey, shiftDay } from '@/lib/strength';
import { juz, NOW, type Part, pages, snapshotOf } from '@/lib/testing';

/** Every distinct layout the app bundles, from the registry the reciter chooses from. */
const BUNDLED: Layout[] = [...new Set(MUSHAFS.map((m) => m.layout))];

/** Page counts each bundled layout must have, as its source states them (see MUSHAFS.md). */
const EXPECTED_PAGES: Record<string, number> = { 'madinah-15': 604 };

/**
 * The page each juz begins on, per the layout's source. Madinah: Tanzil
 * quran-data.xml, agreeing with quran.com. Juz 4, 7, 11 and 26 begin part way
 * down pages 62, 121, 201 and 502 (at 3:93, 5:82, 9:93 and 46:1).
 */
const JUZ_START_PAGES: Record<string, number[]> = {
  'madinah-15': [
    1, 22, 42, 62, 82, 102, 121, 142, 162, 182, 201, 222, 242, 262, 282, 302, 322, 342, 362, 382, 402, 422, 442, 462,
    482, 502, 522, 542, 562, 582,
  ],
};

describe.each(BUNDLED.map((layout) => [layout.id, layout] as const))('bundled layout %s', (id, layout) => {
  const starts = Array.from({ length: layout.totalPages }, (_, i) => layout.pageRange(i + 1).start);

  test('page starts strictly increase, from Al-Fatiha 1 to An-Nas 6', () => {
    for (let i = 1; i < starts.length; i++) expect(starts[i]).toBeGreaterThan(starts[i - 1]);
    expect(starts[0]).toBe(1);
    expect(layout.pageRange(layout.totalPages).end).toBe(TOTAL_AYAHS);
  });

  test('every ayah is on exactly one page, and pageOfAyah finds it', () => {
    const seen = new Uint8Array(TOTAL_AYAHS + 1);
    for (let page = 1; page <= layout.totalPages; page++) {
      const { start, end } = layout.pageRange(page);
      expect(end).toBeGreaterThanOrEqual(start);
      for (let a = start; a <= end; a++) {
        seen[a]++;
        expect(layout.pageOfAyah(a)).toBe(page);
      }
    }
    expect(seen.slice(1).every((n) => n === 1)).toBe(true);
  });

  test('page count matches the registry and the source', () => {
    expect(layout.totalPages).toBe(EXPECTED_PAGES[id]);
    for (const m of MUSHAFS.filter((m) => m.layout === layout && m.numbered)) {
      expect(m.description).toContain(`${layout.totalPages} pages`);
      expect(m.description).toContain(`${layout.lines} lines`);
    }
  });

  test('juz begin on the pages the source says, and every page is listed under one juz', () => {
    const begins = Array.from({ length: TOTAL_JUZ }, (_, j) => layout.pageOfAyah(juzRange(j + 1).start));
    expect(begins).toEqual(JUZ_START_PAGES[id]);
    expect(layout.juzPages.flat()).toEqual(Array.from({ length: layout.totalPages }, (_, i) => i + 1));
    for (let page = 1; page <= layout.totalPages; page++) {
      expect(layout.juzPages[layout.juzOfPage(page) - 1]).toContain(page);
    }
  });
});

describe('the Madinah layout', () => {
  test('is the bundled quran-meta table, and the reference the engine measures in', () => {
    expect(REFERENCE).toBe(MADINAH);
    expect(MADINAH.totalPages).toBe(meta.pageStarts.length);
    expect(TOTAL_PAGES).toBe(MADINAH.totalPages);
  });

  test('agrees page for page with the reference functions in quran.ts', () => {
    for (let page = 1; page <= TOTAL_PAGES; page++) {
      expect(MADINAH.pageRange(page)).toEqual(pageRange(page));
      expect(MADINAH.surahsOnPage(page)).toEqual(surahsOnPage(page));
    }
    for (let id = 1; id <= TOTAL_AYAHS; id++) expect(MADINAH.pageOfAyah(id)).toBe(pageOfAyah(id));
    expect(MADINAH.juzPages).toEqual(juzPages);
  });

  test('reference lines add up to 15 a page', () => {
    for (let page = 1; page <= TOTAL_PAGES; page++) {
      const { start, end } = pageRange(page);
      let lines = 0;
      for (let id = start; id <= end; id++) lines += REFERENCE_LINES[id];
      expect(lines).toBeCloseTo(15, 9);
    }
  });
});

describe('choosing a mushaf', () => {
  test('the default is Madinah, numbered; "another print" is unnumbered', () => {
    expect(DEFAULT_SETTINGS.mushaf).toBe(DEFAULT_MUSHAF);
    expect(mushafOf(DEFAULT_MUSHAF).layout).toBe(MADINAH);
    expect(mushafOf(DEFAULT_MUSHAF).numbered).toBe(true);
    expect(mushafOf(BY_AYAH).numbered).toBe(false);
  });

  test('a missing or unknown id falls back to the default', () => {
    expect(mushafOf(undefined).id).toBe(DEFAULT_MUSHAF);
    expect(mushafOf('warsh-somewhere').id).toBe(DEFAULT_MUSHAF);
    expect(layoutById(undefined)).toBe(REFERENCE);
    expect(layoutById('no-such-layout')).toBe(REFERENCE);
  });

  test('settings saved before the setting existed plan exactly as the default', () => {
    const { mushaf: _mushaf, ...old } = DEFAULT_SETTINGS;
    const snapshot = snapshotOf([{ ranges: [juz(30)], strength: 0.5, reviewedDaysAgo: 30 }]);
    expect(buildPlan(snapshot, old as PlanSettings, NOW)).toEqual(buildPlan(snapshot, DEFAULT_SETTINGS, NOW));
  });

  test('ids and names are unique, and every choice has a description', () => {
    expect(new Set(MUSHAFS.map((m) => m.id)).size).toBe(MUSHAFS.length);
    expect(new Set(MUSHAFS.map((m) => m.name)).size).toBe(MUSHAFS.length);
    for (const m of MUSHAFS) expect(m.description.length).toBeGreaterThan(10);
  });
});

// ---------------------------------------------------------------------------
// Test-only layouts. These are NOT real prints and are never offered: they cut
// the Madinah pages differently so the engine can be checked against layouts
// whose boundaries do not line up with the reference.

/** Each Madinah page of two or more ayahs split in half: smaller pages, 8 lines. */
const SPLIT = makeLayout({
  id: 'test-split',
  lines: 8,
  pageStarts: meta.pageStarts.flatMap((start, i) => {
    const end = i + 1 < meta.pageStarts.length ? meta.pageStarts[i + 1] - 1 : TOTAL_AYAHS;
    const size = end - start + 1;
    return size >= 2 ? [start, start + Math.floor(size / 2)] : [start];
  }),
});

/** Every Madinah page boundary moved one ayah later: same count, different cuts, often across surahs. */
const SHIFTED = makeLayout({
  id: 'test-shifted',
  lines: 15,
  pageStarts: meta.pageStarts.map((start, i) => {
    const next = i + 1 < meta.pageStarts.length ? meta.pageStarts[i + 1] : TOTAL_AYAHS + 1;
    return i === 0 || start + 1 >= next ? start : start + 1;
  }),
});

const testMushaf = (layout: Layout): Mushaf => ({ id: layout.id, name: layout.id, description: 'test only', layout, numbered: true });
addMushaf(testMushaf(SPLIT));
addMushaf(testMushaf(SHIFTED));

const ALL_IDS = [DEFAULT_MUSHAF, BY_AYAH, SPLIT.id, SHIFTED.id];
const under = (mushaf: string, base: PlanSettings = DEFAULT_SETTINGS): PlanSettings => ({ ...base, mushaf });

const minutesOf = (tasks: Task[]) => tasks.reduce((sum, t) => sum + (t.minutes ?? 0), 0);

/** What reciting the memorized ayahs of `ranges` should cost: reference pages at `perPage` minutes. */
function costOf(snapshot: Snapshot, ranges: { start: number; end: number }[], perPage: number): number {
  let lines = 0;
  for (const { start, end } of ranges) {
    for (let id = start; id <= end; id++) if (snapshot.state[id] === AyahState.Memorized) lines += REFERENCE_LINES[id];
  }
  return (lines / 15) * perPage;
}

describe('the same ayahs cost the same minutes in any layout', () => {
  // Whole juz with one strength and one review day, so no page mixes tiers in any layout.
  const SOLID: Part[] = [
    { ranges: [juz(30), juz(29)], strength: 0.9, reviewedDaysAgo: 8 },
    { ranges: [juz(26)], strength: 0.9, reviewedDaysAgo: 2 },
  ];
  const snapshot = snapshotOf(SOLID);

  test.each(ALL_IDS)('%s: each review task costs exactly its memorized ayahs', (id) => {
    const plan = buildPlan(snapshot, under(id), NOW);
    expect(plan.find((t) => t.kind === 'old')).toBeDefined();
    for (const task of plan.filter((t) => t.kind === 'old' || t.kind === 'recent')) {
      expect(task.minutes!).toBeCloseTo(costOf(snapshot, task.ranges, 1.5), 9);
    }
  });

  test('the review load, cycle and finish date agree across layouts', () => {
    const base = summarizePlan(snapshot, DEFAULT_SETTINGS, NOW);
    for (const id of ALL_IDS) {
      const s = summarizePlan(snapshot, under(id), NOW);
      expect(s.reviewMinutes).toBeCloseTo(base.reviewMinutes, 6);
      expect(s.cycle).toBe(base.cycle);
      expect(s.slowed).toBe(base.slowed);
      expect(s.finishAt).toBe(base.finishAt);
    }
  });

  test('the day’s planned minutes differ only by where the last page is cut', () => {
    const base = minutesOf(buildPlan(snapshot, DEFAULT_SETTINGS, NOW));
    for (const id of ALL_IDS) {
      // Review stops at a page boundary: at most one page (1.5 min) either way.
      expect(Math.abs(minutesOf(buildPlan(snapshot, under(id), NOW)) - base)).toBeLessThanOrEqual(1.5);
    }
  });

  test('a page of a smaller print is less work than a Madinah page', () => {
    const one = (layout: Layout, page: number) => costOf(snapshotOf([{ ranges: [{ start: 1, end: TOTAL_AYAHS }], strength: 0.9, reviewedDaysAgo: 1 }]), [layout.pageRange(page)], 1.5);
    const madinah = MADINAH.pageOfAyah(juzRange(2).start + 10);
    const split = SPLIT.pageOfAyah(juzRange(2).start + 10);
    expect(one(SPLIT, split)).toBeLessThan(one(MADINAH, madinah));
    // Over the whole mushaf the two prints hold the same text.
    let total = 0;
    for (let page = 1; page <= SPLIT.totalPages; page++) total += one(SPLIT, page);
    expect(total).toBeCloseTo(TOTAL_PAGES * 1.5, 6);
  });
});

describe('a plan under each layout', () => {
  const MIXED: Part[] = [
    { ranges: [juz(30)], strength: 0.9, reviewedDaysAgo: 3 },
    { ranges: [juz(28)], strength: 0.3, reviewedDaysAgo: 40 },
    { ranges: pages(300, 301), strength: 0.9, reviewedDaysAgo: 1, learnedDaysAgo: 2 },
  ];

  test.each(ALL_IDS)('%s: review only touches memorized pages; new work only unmemorized ayahs', (id) => {
    const snapshot = snapshotOf(MIXED);
    const { layout } = mushafOf(id);
    for (const task of buildPlan(snapshot, under(id), NOW)) {
      for (const { start, end } of task.ranges) {
        if (task.kind === 'new') {
          for (let a = start; a <= end; a++) expect(snapshot.state[a]).not.toBe(AyahState.Memorized);
        } else {
          // Whole pages of the chosen layout, each with something memorized on it.
          expect(layout.pageRange(layout.pageOfAyah(start))).toEqual({ start, end });
          let known = 0;
          for (let a = start; a <= end; a++) if (snapshot.state[a] === AyahState.Memorized) known++;
          expect(known).toBeGreaterThan(0);
        }
      }
    }
  });

  test.each(ALL_IDS)('%s: 40 days learning juz 30, review never runs over the day', (id) => {
    const s = under(id, { ...DEFAULT_SETTINGS, goal: 'parts', goalJuz: [30], minutes: 30 });
    let snapshot = emptySnapshot();
    let key = dayKey(NOW);
    const problems: string[] = [];
    for (let day = 0; day < 40; day++) {
      const [y, m, d] = key.split('-').map(Number);
      const time = new Date(y, m - 1, d, 12).getTime();
      const plan = buildPlan(snapshot, s, time);
      const review = minutesOf(plan.filter((t) => t.kind !== 'new'));
      const fresh = plan.find((t) => t.kind === 'new');
      if (review > s.minutes + 0.5) problems.push(`day ${day}: review ${review.toFixed(1)}`);
      // New work may run past its share by the ayah that reaches it and a two-ayah tail.
      if (minutesOf(plan) > s.minutes + 0.5 + (fresh ? 3 * 4 * 3 : 0)) problems.push(`day ${day}: total ${minutesOf(plan).toFixed(1)}`);
      for (const r of fresh?.ranges ?? []) for (let a = r.start; a <= r.end; a++) if (juzOfAyah(a) !== 30) problems.push(`day ${day}: ${a} outside the goal`);
      snapshot = afterDay(snapshot, s, plan, time);
      key = shiftDay(key, 1);
    }
    expect(problems).toEqual([]);
    expect(snapshot.state.filter((v, i) => i > 0 && v === AyahState.Memorized).length).toBeGreaterThan(0);
  });
});

describe('changing the mushaf mid-day', () => {
  const snapshot = snapshotOf([
    { ranges: [juz(30)], strength: 0.9, reviewedDaysAgo: 3 },
    { ranges: [juz(28)], strength: 0.3, reviewedDaysAgo: 40 },
  ]);
  const plan = buildPlan(snapshot, DEFAULT_SETTINGS, NOW);
  const old = plan.find((t) => t.kind === 'old')!;
  const done = plan.map((t) => (t.kind === 'old' ? { ...t, done: true, rating: 'solid' as const, earned: noorFor(t, 'solid') } : t));

  test.each([SPLIT.id, SHIFTED.id, BY_AYAH])('to %s keeps the completed task exactly as recited', (id) => {
    const rebuilt = rebuildPlan(snapshot, under(id), NOW, done);
    expect(rebuilt.filter((t) => t.done)).toEqual([done.find((t) => t.kind === 'old')]);
    expect(rebuilt.filter((t) => t.kind === 'old')).toHaveLength(1);
    // No pending task asks again for an ayah recited in it.
    const recited = new Set<number>();
    for (const r of old.ranges) for (let a = r.start; a <= r.end; a++) recited.add(a);
    for (const task of rebuilt.filter((t) => !t.done)) {
      for (const r of task.ranges) for (let a = r.start; a <= r.end; a++) expect(recited.has(a)).toBe(false);
    }
  });

  test('pending tasks are recut and renamed in the new print', () => {
    const rebuilt = rebuildPlan(snapshot, under(BY_AYAH), NOW, done);
    const pending = rebuilt.filter((t) => !t.done);
    expect(pending.length).toBeGreaterThan(0);
    for (const t of pending) expect(`${t.title} ${t.subtitle}`).not.toMatch(/page/i);
  });
});

describe('going by surah and ayah', () => {
  const byAyah = mushafOf(BY_AYAH);
  const FIXTURES: Part[][] = [
    // old, recent, new and rescue between them
    [
      { ranges: [juz(30)], strength: 0.9, reviewedDaysAgo: 3 },
      { ranges: [juz(28)], strength: 0.3, reviewedDaysAgo: 40 },
      { ranges: pages(300, 301), strength: 0.9, reviewedDaysAgo: 1, learnedDaysAgo: 2 },
    ],
    [{ ranges: pages(600, 604), strength: 0.2, reviewedDaysAgo: 90 }],
    [{ ranges: [juz(1), juz(2)], strength: 0.95, reviewedDaysAgo: 20 }],
    [],
  ];

  test('no task title or subtitle mentions a page, for any kind', () => {
    const kinds = new Set<string>();
    for (const parts of FIXTURES) {
      for (const goal of ['all', 'keep'] as const) {
        const plan = buildPlan(snapshotOf(parts), { ...under(BY_AYAH), goal }, NOW);
        for (const t of plan) {
          kinds.add(t.kind);
          expect(`${t.title} ${t.subtitle}`).not.toMatch(/page/i);
        }
      }
    }
    expect([...kinds].sort()).toEqual(['new', 'old', 'recent', 'rescue']);
  });

  test('labels name ayahs, never pages', () => {
    const labels = [
      pageLabel(byAyah, 1),
      pageLabel(byAyah, 604),
      pagesWord(byAyah, 3, 5),
      describePages(byAyah, [3, 4, 5]),
      describePages(byAyah, [3, 9, 20]),
      pagesCount(byAyah, [3, 4]),
      linesCount(byAyah, [pageRange(3)]),
      stretchLabel(byAyah, { surah: 2, from: 2, to: 4 }),
    ];
    for (const label of labels) expect(label).not.toMatch(/page/i);
    expect(pageLabel(byAyah, 1)).toBe('Al-Faatiha');
    expect(describePages(byAyah, [2, 3])).toBe(`Al-Baqara 1–${pageRange(3).end - pageRange(2).start + 1}`);
    expect(describeRanges([pageRange(3), pageRange(9), pageRange(20)])).toMatch(/and 2 more passages$/);
  });

  test('weak and resting stretches can be named without pages', () => {
    const snapshot = snapshotOf([
      { ranges: [juz(30)], strength: 0.4, reviewedDaysAgo: 10 },
      { ranges: [juz(29)], strength: 1, reviewedDaysAgo: 20 },
    ]);
    const spots = weakSpots(snapshot, NOW, 5, byAyah.layout);
    expect(spots.length).toBeGreaterThan(0);
    for (const spot of spots) expect(stretchLabel(byAyah, spot)).not.toMatch(/page/i);
    for (const rest of restingWell(snapshot, under(BY_AYAH), NOW, 5)) expect(stretchLabel(byAyah, rest)).not.toMatch(/page/i);
  });
});

describe('numbered labels', () => {
  const madinah = mushafOf(DEFAULT_MUSHAF);
  test('read as before', () => {
    expect(pageLabel(madinah, 12)).toBe('Page 12');
    expect(pagesWord(madinah, 12, 12)).toBe('Page 12');
    expect(pagesWord(madinah, 12, 14)).toBe('Pages 12–14');
    expect(describePages(madinah, [3, 4, 5])).toBe('Pages 3–5');
    expect(describePages(madinah, [3, 9])).toBe('2 pages from 3');
    expect(pagesCount(madinah, [3])).toBe('1 page');
    expect(linesCount(madinah, [pageRange(3)])).toBe('15 lines');
  });

  test('lines are counted in the reciter’s own print', () => {
    const split = mushafOf(SPLIT.id);
    // Half a Madinah page is one whole 8-line page of the split print.
    expect(linesCount(split, [SPLIT.pageRange(10)])).toBe('8 lines');
  });
});

describe('page-based views follow the layout', () => {
  const snapshot = snapshotOf([{ ranges: [juz(30)], strength: 0.9, reviewedDaysAgo: 3 }]);

  test('overview counts pages of the layout given', () => {
    expect(overview(snapshot, NOW).pages).toBeCloseTo(juzPages[29].length, 5);
    const split = overview(snapshot, NOW, SPLIT).pages;
    expect(split).toBeGreaterThan(overview(snapshot, NOW).pages * 1.5);
  });

  test('pages picked in onboarding are read in the layout they were picked from', () => {
    const within = juzRange(2);
    const picked = SPLIT.juzPages[1].slice(0, 3);
    const rows = rowsForParts([{ pages: [{ within, pages: picked, layout: SPLIT.id }], confidence: 'solid', reviewedAt: NOW - DAY_MS }], NOW);
    const expected = pageRangesWithin(within, picked, SPLIT).reduce((n, r) => n + r.end - r.start + 1, 0);
    expect(rows).toHaveLength(expected);
    expect(rows[0].ayah_id).toBe(SPLIT.pageRange(picked[0]).start);
  });
});
