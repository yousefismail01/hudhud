import { juzRange, passageOfAyah, passageRange, surahRange, TOTAL_AYAHS } from '@/data/quran';
import { settleAgenda } from '@/lib/agenda';
import { goalMet } from '@/lib/goals';
import { markHeart } from '@/lib/heart';
import { allKnown, diffMemorized, knownMask, knownPassages, knownShare, partlyKnown, sizeWord, withKnown, withSections } from '@/lib/memorized';
import { buildPlan, DEFAULT_SETTINGS, NO_AGENDA, rebuildPlan } from '@/lib/plan';
import { withRows } from '@/lib/snapshot';
import { AyahState, DAY_MS } from '@/lib/strength';
import { NOW, snapshotOf } from '@/lib/testing';

const settings = { ...DEFAULT_SETTINGS, minutes: 30 };
/** Juz 30 held at 0.95 (earned by spacing), reviewed 4 days ago; Juz 29 at 0.9, 2 days ago. */
const base = snapshotOf([
  { ranges: [juzRange(30)], strength: 0.95, reviewedDaysAgo: 4 },
  { ranges: [juzRange(29)], strength: 0.9, reviewedDaysAgo: 2 },
]);

describe('the mask', () => {
  it('starts from what is memorized or forgotten', () => {
    const mask = knownMask(base);
    expect(allKnown(mask, juzRange(30))).toBe(true);
    expect(allKnown(mask, juzRange(28))).toBe(false);
    const part = withKnown(mask, [passageRange(passageOfAyah(juzRange(28).start))], true);
    expect(knownPassages(part, juzRange(28)).length).toBeGreaterThan(0);
    expect(knownPassages(part, juzRange(28)).length).toBeLessThan(knownPassages(withKnown(mask, [juzRange(28)], true), juzRange(28)).length);
  });
});

describe('diffMemorized', () => {
  it('gives no rows for an edit that changes nothing', () => {
    const diff = diffMemorized(base, { known: knownMask(base) }, NOW);
    expect(diff.rows).toEqual([]);
    expect(diff.summary).toBe('No changes');
    // Switching a juz off and on again is still nothing, as is choosing what already holds.
    const again = withKnown(withKnown(knownMask(base), [juzRange(30)], false), [juzRange(30)], true);
    expect(diffMemorized(base, { known: again, changed: [{ ranges: [juzRange(29)], confidence: 'solid' }] }, NOW).rows).toEqual([]);
  });

  it('adds over existing material without resetting it', () => {
    // Half of Juz 28 is held at 0.95; the reciter then marks the whole juz, Shaky.
    const juz = juzRange(28);
    const mid = Math.floor((juz.start + juz.end) / 2);
    const s = withRows(base, snapshotRows({ start: juz.start, end: mid }, 0.95, 40));
    const known = withKnown(knownMask(s), [juz], true);
    const diff = diffMemorized(s, { known, added: [{ ranges: [juz], confidence: 'shaky', reviewedAt: NOW - 15 * DAY_MS }] }, NOW);
    expect(diff.rows.every((r) => r.ayah_id > mid && r.ayah_id <= juz.end)).toBe(true);
    expect(diff.rows).toHaveLength(juz.end - mid);
    const after = withRows(s, diff.rows);
    expect(after.strength[juz.start]).toBeCloseTo(0.95);
    expect(after.reviewedAt[juz.start]).toBe(NOW - 40 * DAY_MS);
    expect(after.strength[juz.end]).toBeCloseTo(0.6);
    expect(after.reviewedAt[juz.end]).toBe(NOW - 15 * DAY_MS);
    expect(after.memorizedAt[juz.end]).toBe(0);
  });

  it('adds as setup would, strong this week unless told otherwise, and says how much', () => {
    const known = withKnown(knownMask(base), [juzRange(27), juzRange(28)], true);
    const diff = diffMemorized(base, { known }, NOW);
    expect(diff.summary).toBe('Adds 2 juz');
    const after = withRows(base, diff.rows);
    expect(after.state[juzRange(27).start]).toBe(AyahState.Memorized);
    expect(after.strength[juzRange(27).start]).toBeCloseTo(0.9);
    expect(after.reviewedAt[juzRange(27).start]).toBe(NOW - 3 * DAY_MS);
  });

  it('removes: the ayahs become not memorized, and the summary says so', () => {
    const mulk = surahRange(67);
    const diff = diffMemorized(base, { known: withKnown(knownMask(base), [mulk], false) }, NOW);
    expect(diff.summary).toBe('Removes 1 surah');
    expect(diff.removed).toEqual([mulk]);
    const after = withRows(base, diff.rows);
    expect(after.state[mulk.start]).toBe(AyahState.NotStarted);
    expect(after.strength[mulk.start]).toBe(0);
    expect(after.reviewedAt[mulk.start]).toBe(0);
    // The rest of Juz 29 is as it was.
    expect(after.strength[mulk.end + 1]).toBeCloseTo(0.9);
  });

  it('changes how well existing material is held only where named, counted in sections', () => {
    const mulk = surahRange(67);
    const diff = diffMemorized(base, { known: knownMask(base), changed: [{ ranges: [mulk], confidence: 'shaky' }] }, NOW);
    expect(diff.summary).toBe('2 sections set to Shaky');
    expect(diff.rows).toHaveLength(mulk.end - mulk.start + 1);
    const after = withRows(base, diff.rows);
    expect(after.strength[mulk.start]).toBeCloseTo(0.6);
    expect(after.reviewedAt[mulk.start]).toBe(NOW);
    expect(after.strength[juzRange(30).start]).toBeCloseTo(0.95);
  });

  it('says everything together', () => {
    const known = withKnown(withKnown(knownMask(base), [juzRange(28)], true), [surahRange(114)], false);
    const diff = diffMemorized(base, { known, changed: [{ ranges: [surahRange(67)], confidence: 'weak' }] }, NOW);
    expect(diff.summary).toBe('Adds 1 juz · removes 1 surah · 2 sections set to Forgot');
  });

  it('forgotten material is relearned in the next plan', () => {
    const diff = diffMemorized(base, { known: knownMask(base), changed: [{ ranges: [surahRange(67)], confidence: 'weak' }] }, NOW);
    const after = withRows(base, diff.rows);
    expect(after.state[surahRange(67).start]).toBe(AyahState.Memorizing);
    const task = buildPlan(after, settings, NOW).find((t) => t.id === 'new');
    expect(task?.relearn).toBe(true);
    expect(task?.ranges[0].start).toBe(surahRange(67).start);
    // Added as forgotten: the same.
    const added = diffMemorized(base, { known: withKnown(knownMask(base), [surahRange(66)], true), added: [{ ranges: [surahRange(66)], confidence: 'weak', reviewedAt: NOW }] }, NOW);
    expect(buildPlan(withRows(base, added.rows), settings, NOW).find((t) => t.id === 'new')?.relearn).toBe(true);
  });

  it('an edit mid-day keeps completed tasks as recorded and rebuilds the rest', () => {
    const plan = buildPlan(base, settings, NOW);
    const first = plan[0];
    // The first task was recited: frozen as it stands.
    const done = { ...first, done: true, rating: 'solid' as const, earned: first.noor };
    const previous = [done, ...plan.slice(1)];
    const diff = diffMemorized(base, { known: withKnown(knownMask(base), [juzRange(28)], true) }, NOW);
    const rebuilt = rebuildPlan(withRows(base, diff.rows), settings, NOW, previous);
    expect(rebuilt.find((t) => t.id === first.id)).toEqual(done);
    expect(rebuilt.filter((t) => t.id === first.id)).toHaveLength(1);
  });

  it('by heart ends when its material is removed, forgotten or set to Shaky', () => {
    const byHeart = markHeart(undefined, { unit: 'surah', n: 112 }, base, NOW - DAY_MS)!;
    const agenda = { ...NO_AGENDA, byHeart };
    const held = (rows: ReturnType<typeof diffMemorized>['rows']) => settleAgenda(agenda, withRows(base, rows), settings, NOW).agenda.byHeart?.items.length ?? 0;
    expect(held([])).toBe(1);
    const ikhlaas = surahRange(112);
    expect(held(diffMemorized(base, { known: withKnown(knownMask(base), [ikhlaas], false) }, NOW).rows)).toBe(0);
    for (const confidence of ['shaky', 'weak'] as const) {
      expect(held(diffMemorized(base, { known: knownMask(base), changed: [{ ranges: [ikhlaas], confidence }] }, NOW).rows)).toBe(0);
    }
    // Adding something else leaves it by heart.
    expect(held(diffMemorized(base, { known: withKnown(knownMask(base), [juzRange(28)], true) }, NOW).rows)).toBe(1);
  });

  it('goals are met or un-met by what the edit leaves memorized', () => {
    const target = { unit: 'juz' as const, n: 28 };
    expect(goalMet(target, base)).toBe(false);
    const added = withRows(base, diffMemorized(base, { known: withKnown(knownMask(base), [juzRange(28)], true) }, NOW).rows);
    expect(goalMet(target, added)).toBe(true);
    const removed = withRows(added, diffMemorized(added, { known: withKnown(knownMask(added), [surahRange(58)], false) }, NOW).rows);
    expect(goalMet(target, removed)).toBe(false);
    // Forgotten is not memorized either.
    const forgot = withRows(added, diffMemorized(added, { known: knownMask(added), changed: [{ ranges: [surahRange(58)], confidence: 'weak' }] }, NOW).rows);
    expect(goalMet(target, forgot)).toBe(false);
  });
});

describe('sizeWord', () => {
  it('names the largest unit the ranges are exactly', () => {
    expect(sizeWord([juzRange(29), juzRange(30)].map((r) => ({ ...r })).reduce((acc, r) => (acc.length && acc[acc.length - 1].end === r.start - 1 ? [{ start: acc[0].start, end: r.end }] : [...acc, r]), [] as { start: number; end: number }[]))).toBe('2 juz');
    expect(sizeWord([surahRange(112), surahRange(114)])).toBe('2 surahs');
    expect(sizeWord([passageRange(5)])).toBe('1 section');
    const al = surahRange(2);
    expect(sizeWord([{ start: al.start, end: al.start + 2 }])).toBe('3 ayahs');
  });
});

function snapshotRows(range: { start: number; end: number }, strength: number, reviewedDaysAgo: number) {
  const rows = [];
  for (let id = range.start; id <= range.end; id++) {
    rows.push({ ayah_id: id, state: AyahState.Memorized, strength, last_reviewed_at: NOW - reviewedDaysAgo * DAY_MS, memorized_at: 0, updated_at: NOW });
  }
  return rows;
}

describe('the picker\'s figures', () => {
  const mask = (ranges: { start: number; end: number }[]) => withKnown(new Uint8Array(TOTAL_AYAHS + 1), ranges, true);
  test('share by length, a passage partly known, sections applied without losing a custom range', () => {
    const mulk = surahRange(67);
    expect(knownShare(mask([mulk]), mulk)).toBe(1);
    expect(knownShare(mask([]), mulk)).toBe(0);
    const half = knownShare(mask([{ start: mulk.start, end: mulk.start + 14 }]), mulk);
    expect(half).toBeGreaterThan(0.3);
    expect(half).toBeLessThan(0.7);
    // Al-Baqarah 1-3 known: its first passage (1-7) is partly known.
    const baqara = surahRange(2);
    const m = mask([{ start: baqara.start, end: baqara.start + 2 }]);
    const first = passageOfAyah(baqara.start);
    expect(partlyKnown(m, first, baqara)).toBe(true);
    expect(partlyKnown(m, first + 1, baqara)).toBe(false);
    // The second passage switched on, the first left as it was: Al-Baqarah 1-3 stays.
    const applied = withSections(m, baqara, new Set([first + 1]), new Set());
    expect(applied[baqara.start + 2]).toBe(1);
    expect(applied[baqara.start + 3]).toBe(0);
    expect(allKnown(applied, passageRange(first + 1))).toBe(true);
    // Switched off: gone.
    expect(allKnown(withSections(applied, baqara, new Set(), new Set([first + 1])), passageRange(first + 1))).toBe(false);

    // A partly known section left alone keeps its ayahs; one the reciter acted on and left off is cleared, though it was never whole.
    expect(withSections(m, baqara, new Set(), new Set())[baqara.start + 2]).toBe(1);
    const cleared = withSections(m, baqara, new Set(), new Set(), new Set([first]));
    expect(cleared[baqara.start]).toBe(0);
    expect(cleared[baqara.start + 2]).toBe(0);
    // Acted on and left on: known in full.
    expect(allKnown(withSections(m, baqara, new Set([first]), new Set(), new Set([first])), passageRange(first))).toBe(true);
  });
});
