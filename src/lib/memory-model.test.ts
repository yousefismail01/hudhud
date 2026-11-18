import { juzRange, passageOfAyah, passageRange, surahRange, TOTAL_AYAHS } from '@/data/quran';
import {
  addEvidence,
  evidenceOf,
  hasEvidence,
  LEARNED_IN_PLAN,
  MAX_EVIDENCE,
  NO_MEMORY,
  observationFrom,
  observe,
  readEvidence,
  recallOf,
  replay,
  scaleOf,
  writeEvidence,
} from '@/lib/memory-model';
import { draw, PERF_NOW, reciterSnapshot } from '@/lib/perf-fixtures';
import { buildPlan, DEFAULT_SETTINGS, explainPlan, NO_AGENDA, passageOutlook, planStatus } from '@/lib/plan';
import { strengthNow, withRecall, withRows } from '@/lib/snapshot';
import { AyahState, DAY_MS } from '@/lib/strength';
import { NOW, snapshotOf } from '@/lib/testing';

const baqara = surahRange(2);

describe('evidence', () => {
  const snap = snapshotOf([{ ranges: [juzRange(30)], strength: 0.9, reviewedDaysAgo: 20 }]);

  it('keeps each passage reviewed, its strength before and the gap', () => {
    const e = evidenceOf(snap, [juzRange(30)], 'shaky', NOW)!;
    expect(e.rating).toBe('shaky');
    expect(e.a.length).toBeGreaterThan(30);
    for (const [p, lines, s, days] of e.a) {
      expect(passageOfAyah(passageRange(p).start)).toBe(p);
      expect(lines).toBeGreaterThan(0);
      expect(s).toBeCloseTo(0.9, 3);
      expect(days).toBeCloseTo(20, 0);
    }
  });

  it('gives none for lines not memorized, never reviewed, or reviewed today', () => {
    expect(evidenceOf(snap, [{ start: baqara.start, end: baqara.start + 5 }], 'solid', NOW)).toBeNull();
    const today = snapshotOf([{ ranges: [juzRange(30)], strength: 0.9, reviewedDaysAgo: 0 }]);
    expect(evidenceOf(today, [juzRange(30)], 'solid', NOW)).toBeNull();
  });

  it('is read back as written, and anything damaged is dropped', () => {
    const e = evidenceOf(snap, [juzRange(30)], 'solid', NOW)!;
    expect(readEvidence(writeEvidence([e]))).toEqual([e]);
    expect(readEvidence(null)).toEqual([]);
    expect(readEvidence('not json')).toEqual([]);
    expect(readEvidence(JSON.stringify({ e: [null, { at: 1, rating: 'great', a: [] }, { at: 5, rating: 'weak', a: [[0, 1, 0.9, 3], [600, 1, 0.9, 3]] }] }))).toEqual([]);
    const mixed = readEvidence(JSON.stringify({ e: [{ at: 5, rating: 'weak', a: [[1, 1, 0.9, 3], ['x', 1, 0.9, 3]] }] }));
    expect(mixed).toEqual([{ at: 5, rating: 'weak', a: [[1, 1, 0.9, 3]] }]);
  });

  it('keeps the newest MAX_EVIDENCE', () => {
    const e = evidenceOf(snap, [passageRange(550)], 'solid', NOW)!;
    let list: readonly ReturnType<typeof evidenceOf>[] = [];
    for (let i = 0; i < MAX_EVIDENCE + 10; i++) list = addEvidence(list as never, { ...e, at: NOW + i });
    expect(list.length).toBe(MAX_EVIDENCE);
    expect(list[0]!.at).toBe(NOW + 10);
    expect(addEvidence([], null)).toEqual([]);
  });

  it('learns only from material last recited solid', () => {
    const shaky = snapshotOf([{ ranges: [juzRange(30)], strength: 0.6, reviewedDaysAgo: 20 }]);
    expect(observationFrom(evidenceOf(shaky, [juzRange(30)], 'solid', NOW))).toBeNull();
    expect(observationFrom(evidenceOf(snap, [juzRange(30)], 'solid', NOW))).not.toBeNull();
  });
});

describe('the model', () => {
  const snap = snapshotOf([{ ranges: [juzRange(30)], strength: 0.9, reviewedDaysAgo: 40 }]);
  const obs = observationFrom(evidenceOf(snap, [passageRange(550)], 'solid', NOW))!;

  it('with no evidence is today’s formula: no recall at all', () => {
    expect(hasEvidence(NO_MEMORY)).toBe(false);
    expect(recallOf(NO_MEMORY)).toBeNull();
    expect(replay([])).toBe(NO_MEMORY);
  });

  it('holds longer after solid recitations at long gaps, shorter after forgetting', () => {
    let up = NO_MEMORY;
    let down = NO_MEMORY;
    for (let i = 0; i < 10; i++) {
      up = observe(up, obs, 'solid');
      down = observe(down, obs, 'weak');
    }
    expect(scaleOf(up, 550)).toBeGreaterThan(1.2);
    expect(scaleOf(down, 550)).toBeLessThan(0.6);
    // The passage rated moves more than the reciter's others.
    expect(scaleOf(down, 550)).toBeLessThan(scaleOf(down, 551));
    expect(scaleOf(down, 551)).toBeLessThan(1);
  });

  it('stays within its bounds whatever the data', () => {
    let s = NO_MEMORY;
    for (let i = 0; i < 500; i++) s = observe(s, obs, 'weak');
    expect(scaleOf(s, 550)).toBeGreaterThanOrEqual(1 / 3 - 1e-9);
    const recall = recallOf(s)!;
    expect(recall.length).toBe(TOTAL_AYAHS + 1);
    expect(recall[passageRange(550).start]).toBeCloseTo(scaleOf(s, 550), 5);
  });

  it('is not in the plan: the gate has not passed', () => {
    expect(LEARNED_IN_PLAN).toBe(false);
  });
});

describe('Snapshot.recall, the hook the plan reads', () => {
  const now = PERF_NOW;
  const cases = [3, 10, 25].map((juz) => reciterSnapshot(juz, now - Math.floor(draw(juz) * 5) * DAY_MS));
  const ones = new Float32Array(TOTAL_AYAHS + 1).fill(1);

  it('a multiplier of 1 everywhere gives exactly today’s answers', () => {
    for (const snapshot of cases) {
      const settings = { ...DEFAULT_SETTINGS, minutes: 30 };
      const plain = JSON.stringify([explainPlan(snapshot, settings, now, [], NO_AGENDA), planStatus(snapshot, settings, now, NO_AGENDA), passageOutlook(snapshot, settings, now, NO_AGENDA)]);
      const unit = withRecall(snapshot, ones);
      expect(JSON.stringify([explainPlan(unit, settings, now, [], NO_AGENDA), planStatus(unit, settings, now, NO_AGENDA), passageOutlook(unit, settings, now, NO_AGENDA)])).toBe(plain);
    }
  });

  it('is read by the plan and the screens alike when set', () => {
    const snapshot = cases[1];
    const fast = withRecall(snapshot, new Float32Array(TOTAL_AYAHS + 1).fill(0.4));
    let id = 1;
    while (snapshot.state[id] !== AyahState.Memorized || !snapshot.reviewedAt[id] || snapshot.reviewedAt[id] > now - 3 * DAY_MS) id++;
    expect(strengthNow(fast, id, now)).toBeLessThan(strengthNow(snapshot, id, now));
    const settings = { ...DEFAULT_SETTINGS, minutes: 30 };
    expect(JSON.stringify(buildPlan(fast, settings, now, NO_AGENDA))).not.toBe(JSON.stringify(buildPlan(snapshot, settings, now, NO_AGENDA)));
    // Carried through a recitation's rows.
    expect(withRows(fast, []).recall).toBe(fast.recall);
  });
});
