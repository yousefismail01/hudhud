/**
 * The printed layouts page references come from (src/data/mushafs.ts): every
 * table a complete partition of the 6,236 ayahs, in step with its recorded
 * input, right at the anchors listed in MUSHAFS.md; one rule for a page
 * reference in every print; and no print changing anything the plan schedules.
 */
import { DEFAULT_MUSHAF, type Layout, MADINAH, makeLayout, MUSHAFS, mushafOf, NO_PAGES, thePrint } from '@/data/mushafs';
import { qcfPageOf } from '@/lib/qcf';
import { type AyahRange, juzRange, passageRange, surahRange, TOTAL_AYAHS, TOTAL_PASSAGES } from '@/data/quran';
import meta from '@/data/quran-meta.json';
import { afterDay } from '@/lib/forecast';
import { labelOf, pageRefOf } from '@/lib/labels';
import { buildPlan, DEFAULT_SETTINGS, type PlanSettings, summarizePlan } from '@/lib/plan';
import { dayKey, shiftDay } from '@/lib/strength';
import { juz, NOW, type Part, snapshotOf } from '@/lib/testing';
import { mixedStart, noonOf } from '@/lib/testing-sim';

const id = (surah: number, ayah: number) => meta.surahs[surah - 1].start + ayah - 1;
const fs = jest.requireActual<{ readFileSync: (path: string, encoding: 'utf8') => string }>('fs');
const readFileSync = fs.readFileSync;
const join = (...parts: string[]) => parts.join('/');
const root = process.cwd();
const prints = MUSHAFS.filter((m) => m.layout);
const layoutOf = (mushaf: string): Layout => mushafOf(mushaf).layout!;

describe('the prints offered', () => {
  test('ids are for good: the two that were saved before keep their meaning, and a removed one shows no pages', () => {
    expect(MUSHAFS.map((m) => m.id)).toEqual([DEFAULT_MUSHAF, 'madinah-1421', 'indopak-15', NO_PAGES]);
    expect(DEFAULT_MUSHAF).toBe('madinah-15');
    expect(NO_PAGES).toBe('none');
    // 'madinah-15' is still the table it was (Tanzil's), 'none' still no pages.
    expect(mushafOf('madinah-15').layout).toBe(MADINAH);
    expect(mushafOf('none').layout).toBeNull();
    // Nothing saved yet: the default. A print no longer listed: no page numbers, never another print's.
    expect(mushafOf(undefined).id).toBe(DEFAULT_MUSHAF);
    expect(mushafOf('').id).toBe(DEFAULT_MUSHAF);
    expect(mushafOf('indopak-16-removed').id).toBe(NO_PAGES);
    expect(labelOf(juz(30), mushafOf('indopak-16-removed')).pageRef).toBeNull();
    expect(new Set(MUSHAFS.map((m) => m.id)).size).toBe(MUSHAFS.length);
  });

  test('each can be recognised: a short name and a line with its pages and lines', () => {
    for (const m of prints) {
      const { layout } = m;
      expect(m.name.split(' ').length).toBeLessThanOrEqual(4);
      expect(m.description).toContain(`${layout!.lastPage} pages`);
      expect(m.description).toContain(`${layout!.lines} lines`);
      expect(m.script).not.toBeNull();
    }
    expect(mushafOf(NO_PAGES).name).toBe('No page numbers');
  });
});

describe.each(prints.map((m) => [m.id, m.layout!] as const))('%s', (name, layout) => {
  test('its pages are a complete partition of the ayahs, in order', () => {
    let next = 1;
    for (let page = layout.firstPage; page <= layout.lastPage; page++) {
      const { start, end } = layout.pageRange(page);
      expect(start).toBe(next);
      expect(end).toBeGreaterThanOrEqual(start);
      next = end + 1;
    }
    expect(next).toBe(TOTAL_AYAHS + 1);
    expect(layout.lastPage - layout.firstPage + 1).toBe(layout.totalPages);
  });

  test('every ayah is on the page whose range holds it', () => {
    let page = layout.firstPage;
    for (let a = 1; a <= TOTAL_AYAHS; a++) {
      while (a > layout.pageRange(page).end) page++;
      expect(layout.pageOfAyah(a)).toBe(page);
    }
  });

  test('a page reference follows one rule: the page the first ayah begins on, to the page the last begins on', () => {
    const mushaf = mushafOf(name);
    for (let p = 1; p <= TOTAL_PASSAGES; p++) {
      const range = passageRange(p);
      const first = layout.pageOfAyah(range.start);
      const last = layout.pageOfAyah(range.end);
      const { title, place, pageRef } = labelOf(range, mushaf);
      expect(pageRef).toBe(first === last ? `page\u00A0${first}` : `pages\u00A0${first}\u2060–\u2060${last}`);
      expect(`${title} ${place}`).not.toMatch(/page/i);
    }
    // A stretch that begins and ends inside pages, and stretches given out of order.
    const page = layout.firstPage + 99;
    const { start, end } = layout.pageRange(page);
    const next = layout.pageRange(page + 1);
    if (end > start) expect(pageRefOf([{ start: start + 1, end }], mushaf)).toBe(`page\u00A0${page}`);
    expect(pageRefOf([{ start: end, end: next.start }], mushaf)).toBe(`pages\u00A0${page}\u2060–\u2060${page + 1}`);
    expect(pageRefOf([{ start: next.start, end: next.start }, { start, end: start }], mushaf)).toBe(`pages\u00A0${page}\u2060–\u2060${page + 1}`);
    expect(pageRefOf([], mushaf)).toBeNull();
    expect(pageRefOf([surahRange(1)], mushaf)).toBe(`page\u00A0${layout.firstPage}`);
    expect(pageRefOf([{ start: TOTAL_AYAHS, end: TOTAL_AYAHS }], mushaf)).toBe(`page\u00A0${layout.lastPage}`);
  });
});

describe('tables and their recorded inputs', () => {
  const sources = JSON.parse(readFileSync(join(root, 'scripts/mushaf-sources/sources.json'), 'utf8')) as {
    layouts: { id: string; table: boolean; pages: number; lines: number; origin: string; licence: string; retrieved: string }[];
  };

  test('every print offered is listed with its origin and licence, and no other', () => {
    expect(sources.layouts.map((l) => l.id).sort()).toEqual(prints.map((m) => m.layout!.id).sort());
    for (const entry of sources.layouts) {
      const layout = prints.find((m) => m.layout!.id === entry.id)!.layout!;
      expect(layout.totalPages).toBe(entry.pages);
      expect(layout.lines).toBe(entry.lines);
      expect(entry.origin).toMatch(/^https:\/\//);
      expect(entry.licence).toMatch(/MIT|CC BY/);
      expect(entry.retrieved).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    }
  });

  test('each built table is exactly its recorded page,surah,ayah input', () => {
    for (const entry of sources.layouts.filter((l) => l.table)) {
      const rows = readFileSync(join(root, `scripts/mushaf-sources/${entry.id}.csv`), 'utf8').trim().split('\n').slice(1).map((line) => line.split(',').map(Number));
      const built = JSON.parse(readFileSync(join(root, `src/data/mushaf-${entry.id}.json`), 'utf8')) as { pageStarts: number[] };
      expect(rows.map(([page]) => page)).toEqual(built.pageStarts.map((_, i) => i + 1));
      expect(rows.map(([, surah, ayah]) => id(surah, ayah))).toEqual(built.pageStarts);
      for (const [, surah, ayah] of rows) expect(ayah).toBeLessThanOrEqual(meta.surahs[surah - 1].ayahs);
    }
  });
});

describe('anchors, as checked in MUSHAFS.md', () => {
  /** [surah, ayah, page]: the page that ayah is on. */
  const begins = (layout: Layout, anchors: [number, number, number][]) => {
    for (const [surah, ayah, page] of anchors) {
      expect([surah, ayah, layout.pageOfAyah(id(surah, ayah))]).toEqual([surah, ayah, page]);
    }
  };

  test('Madinah, 1405 print', () => {
    begins(layoutOf('madinah-15'), [[1, 1, 1], [2, 1, 2], [2, 142, 22], [3, 1, 50], [18, 1, 293], [36, 1, 440], [67, 1, 562], [78, 1, 582], [81, 1, 586], [112, 1, 604]]);
    expect(layoutOf('madinah-15').lastPage).toBe(604);
  });

  test('Madinah, 1421 print: the same book but for 25 page breaks', () => {
    const newer = layoutOf('madinah-1421');
    begins(newer, [[1, 1, 1], [2, 1, 2], [2, 142, 22], [3, 1, 50], [18, 1, 293], [36, 1, 440], [67, 1, 562], [78, 1, 582], [112, 1, 604]]);
    // Where it parts from the 1405 print (each checked against a second source): the first ayah of these pages.
    for (const [surah, ayah, page] of [[5, 78, 121], [6, 131, 145], [55, 19, 532], [80, 41, 586], [87, 11, 592], [100, 6, 600]]) expect(newer.pageRange(page).start).toBe(id(surah, ayah));
    // The 1405 print opens these surahs at the top of a page; the 1421 print does not.
    for (const [surah, page] of [[81, 586], [85, 590], [89, 593], [91, 595], [95, 597], [97, 598]]) {
      expect(MADINAH.pageRange(page).start).toBe(id(surah, 1));
      expect(newer.pageRange(page).start).toBeLessThan(id(surah, 1));
    }
    expect(newer.lastPage).toBe(604);
    const differing: number[] = [];
    for (let page = 1; page <= 604; page++) if (newer.pageRange(page).start !== MADINAH.pageRange(page).start) differing.push(page);
    expect(differing).toEqual([121, 122, 123, 145, 532, 533, 534, 565, 568, 570, 576, 584, 586, 588, 589, 590, 592, 593, 594, 595, 596, 597, 598, 599, 600]);
    // Every juz begins on the same page in both.
    for (let j = 1; j <= 30; j++) expect(newer.pageOfAyah(juzRange(j).start)).toBe(MADINAH.pageOfAyah(juzRange(j).start));
  });

  test('Indo-Pak, 15 lines', () => {
    const indopak = layoutOf('indopak-15');
    // As printed: the title page is 1, so Al-Fatihah is page 2 and the last page 611.
    begins(indopak, [[1, 1, 2], [2, 1, 3], [2, 142, 23], [2, 253, 43], [3, 1, 51], [18, 1, 294], [18, 12, 295], [36, 10, 442], [67, 1, 563], [78, 1, 587]]);
    expect(indopak.pageOfAyah(id(36, 1))).toBe(441);
    // Its pages end with an ayah, and these begin a page.
    for (const [surah, ayah, page] of [[2, 142, 23], [18, 1, 294], [18, 12, 295], [36, 10, 442], [67, 1, 563], [78, 1, 587]]) expect(indopak.pageRange(page).start).toBe(id(surah, ayah));
    expect(indopak.pageOfAyah(id(113, 1))).toBe(611);
    expect(indopak.pageOfAyah(id(114, 1))).toBe(611);
    expect(indopak.firstPage).toBe(2);
    expect(indopak.lastPage).toBe(611);
  });

  test('a layout whose first page is numbered 2 reads one page on throughout', () => {
    const shifted = makeLayout('shifted', 15, meta.pageStarts, 2);
    expect(shifted.pageOfAyah(1)).toBe(2);
    expect(shifted.lastPage).toBe(605);
    expect(shifted.pageRange(2)).toEqual(MADINAH.pageRange(1));
    expect(pageRefOf([juz(30)], { ...mushafOf(DEFAULT_MUSHAF), layout: shifted })).toBe('pages\u00A0583\u2060–\u2060605');
  });
});

describe('the print never changes the plan', () => {
  const RECITERS: { name: string; parts?: Part[]; mixed?: [number, number]; settings: Partial<PlanSettings> }[] = [
    { name: 'a beginner from the end', parts: [], settings: { minutes: 20 } },
    { name: 'three juz, learning from the beginning', parts: [{ ranges: [juz(1), juz(2), juz(3)], strength: 0.9, reviewedDaysAgo: 6 }], settings: { minutes: 40, direction: 'start' } },
    { name: 'weak and strong juz, five days a week', parts: [{ ranges: [juz(28)], strength: 0.3, reviewedDaysAgo: 40 }, { ranges: [juz(30)], strength: 0.9, reviewedDaysAgo: 3 }], settings: { minutes: 30, days: [true, true, true, true, true, false, false] } },
    { name: 'ten juz of mixed strength, keeping them', mixed: [1, 10], settings: { minutes: 45, goal: 'keep' } },
    { name: 'the whole Quran, an hour a day', mixed: [1, 30], settings: { minutes: 60, goal: 'keep' } },
  ];
  const strip = (tasks: ReturnType<typeof buildPlan>) => tasks.map((t) => ({ id: t.id, ranges: t.ranges as AyahRange[], minutes: t.minutes }));

  test.each(RECITERS)('$name: the same ranges and minutes under every print, day after day', ({ parts, mixed, settings }) => {
    const base: PlanSettings = { ...DEFAULT_SETTINGS, ...settings };
    const choices = [...MUSHAFS.map((m) => m.id), 'a-print-since-removed'];
    let snapshot = mixed ? mixedStart(mixed[0], mixed[1]) : snapshotOf(parts!);
    let key = dayKey(NOW);
    for (let day = 0; day < 10; day++) {
      const time = noonOf(key);
      const plan = buildPlan(snapshot, { ...base, mushaf: DEFAULT_MUSHAF }, time);
      for (const mushaf of choices) {
        const other = buildPlan(snapshot, { ...base, mushaf }, time);
        expect(other).toEqual(plan);
        expect(strip(other)).toEqual(strip(plan));
      }
      snapshot = afterDay(snapshot, base, plan, time);
      key = shiftDay(key, 1);
    }
    const summary = summarizePlan(snapshot, { ...base, mushaf: DEFAULT_MUSHAF }, noonOf(key));
    for (const mushaf of choices) expect(summarizePlan(snapshot, { ...base, mushaf }, noonOf(key))).toEqual(summary);
  });
});

describe('one print (owner, 2026-12-01)', () => {
  test('every page number the app says is the page the reader opens', () => {
    const differ: number[] = [];
    for (let a = 1; a <= TOTAL_AYAHS; a++) if (thePrint().layout!.pageOfAyah(a) !== qcfPageOf(a)) differ.push(a);
    expect(differ).toEqual([]);
  });
});
