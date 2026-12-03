/**
 * The projection waits out a spike in the recent and young blocks (owner's report, 2026-12-02: Your plan asked for
 * "About 170 min a day" to finish the whole Quran in five years). The projection front-loads new lines, so the next
 * weeks' recent block is heavy; it used to take a week with nothing left for new work as "never at this budget",
 * although those lines age into the cycle at a fraction of their daily cost. More minutes made a bigger spike and an
 * earlier "never", so `minutesNeeded`'s search ("more minutes never finish later") landed far too high.
 */
import { juzRange, surahRange } from '@/data/quran';
import { DEFAULT_SETTINGS, planStatus, type PlanSettings, summarizePlan } from '@/lib/plan';
import { snapshotOf } from '@/lib/testing';

const NOW = new Date(2026, 11, 2, 12).getTime();
const TARGET = new Date(2031, 11, 2, 23, 59).getTime();
// Juz 30 and Al-Mulk to Al-Ma'arij (Up next: Nuh), with the owner-like measured pace: review slow, new lines quick.
const snapshot = snapshotOf([{ ranges: [juzRange(30), { start: surahRange(67).start, end: surahRange(70).end }], strength: 0.9, reviewedDaysAgo: 10 }], NOW);
const settings: PlanSettings = { ...DEFAULT_SETTINGS, minutes: 45, targetAt: TARGET, speed: { review: 2.6, fresh: 0.4 } };

describe('the projection and a spike of recent review', () => {
  test('the minutes needed for the date are what meets it, not the size of a passing spike', () => {
    const needed = planStatus(snapshot, settings, NOW).neededMinutes;
    expect(needed).toBeLessThanOrEqual(90);
    expect(needed).toBeGreaterThanOrEqual(60);
    // And they do meet it.
    const finish = summarizePlan(snapshot, { ...settings, minutes: needed }, NOW).finishAt;
    expect(finish).not.toBeNull();
    expect(finish!).toBeLessThanOrEqual(TARGET);
  });

  test('more minutes never finish later', () => {
    let last = Infinity;
    for (let minutes = 50; minutes <= 200; minutes += 10) {
      const finish = summarizePlan(snapshot, { ...settings, minutes }, NOW).finishAt ?? Infinity;
      expect(finish).toBeLessThanOrEqual(last);
      last = finish;
    }
    expect(last).toBeLessThan(Infinity);
  });
});
