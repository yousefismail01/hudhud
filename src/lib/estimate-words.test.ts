import { aboutLines, contrastLine, FIRMS_UP, momentWord, windowWords, workloadLine } from '@/lib/estimate-words';
import type { Window } from '@/lib/plan';
import { estimateFirm } from '@/lib/shown';
import { DAY_MS } from '@/lib/strength';

// 16 November 2026, noon.
const NOW = new Date(2026, 10, 16, 12).getTime();
const day = (n: number) => NOW + n * DAY_MS;
const w = (early: number | null, point: number | null, late: number | null, everyDay: number | null = point): Window => ({ early, point, late, everyDay });

describe('windowWords', () => {
  it('says weeks when near', () => {
    expect(windowWords(w(day(20), day(28), day(36)), NOW)).toBe('In 3–5 weeks');
    expect(windowWords(w(day(26), day(28), day(30)), NOW)).toBe('Around 14 Dec');
  });
  it('says one date only when narrow', () => {
    expect(windowWords(w(day(80), day(84), day(88)), NOW)).toBe('Around 8 Feb');
    expect(windowWords(w(day(60), day(84), day(110)), NOW)).toBe('Around January–March 2027');
  });
  it('says months when far, across a year with the years', () => {
    expect(windowWords(w(day(120), day(130), day(140)), NOW)).toBe('Around March–April 2027');
    expect(windowWords(w(day(150), day(160), day(165)), NOW)).toBe('Around April 2027');
    expect(windowWords(w(day(380), day(420), day(470)), NOW)).toBe('Around Dec 2027–Feb 2028');
  });
  it('says years when very far, and an open end when the slow end never comes', () => {
    expect(windowWords(w(day(900), day(1200), day(1700)), NOW)).toBe('Around 2029–2031');
    expect(windowWords(w(day(150), day(200), null), NOW)).toBe('April 2027 or later');
    expect(windowWords(w(null, null, null), NOW)).toBeNull();
  });
  it('a moment in short', () => {
    expect(momentWord(day(2), NOW)).toBe('this week');
    expect(momentWord(day(30), NOW)).toBe('4 weeks');
    expect(momentWord(day(200), NOW)).toBe('June 2027');
  });
});

describe('contrastLine', () => {
  it('only when every day lands meaningfully sooner', () => {
    expect(contrastLine(w(day(150), day(200), day(260), day(120)), NOW)).toBe('At your recent pace: June 2027. Reciting every day: March 2027.');
    expect(contrastLine(w(day(150), day(200), day(260), day(190)), NOW)).toBeNull();
    expect(contrastLine(w(day(150), day(200), day(260), day(200)), NOW)).toBeNull();
    expect(contrastLine(w(day(20), day(45), day(50), day(21)), NOW)).toBe('At your recent pace: 6 weeks. Reciting every day: 3 weeks.');
  });
});

describe('what an estimate rests on', () => {
  it('says attendance and the self-check, and firms up with history', () => {
    expect(aboutLines({ days: 0, recited: 0, firm: false }, null)).toEqual(['It assumes every active day for now.', `${FIRMS_UP}.`, 'It checks itself after four weeks.']);
    expect(aboutLines({ days: 28, recited: 16, firm: true }, 'Last month’s estimate was 6 days early')).toEqual([
      'You recited 16 of your last 28 active days.',
      'Last month’s estimate was 6 days early.',
    ]);
    expect(estimateFirm({ firm: false })).toBe(false);
    expect(estimateFirm({ firm: true })).toBe(true);
  });
});

describe('the workload line (workloadLine)', () => {
  const NOW_AT = new Date(2026, 10, 30, 12).getTime();
  test('within the minutes, over them already, over them later, or nothing to say', () => {
    expect(workloadLine({ weeks: Array(52).fill(10), strainWeek: null }, 30, NOW_AT)).toBe('Review stays within your 30 min for the next year.');
    expect(workloadLine({ weeks: [10, 12], strainWeek: null }, 30, NOW_AT)).toBe('Review stays within your 30 min while you learn.');
    expect(workloadLine({ weeks: [40], strainWeek: 0 }, 30, NOW_AT)).toBe('Review alone already needs more than 30 min a day.');
    expect(workloadLine({ weeks: Array(30).fill(31), strainWeek: 5 }, 30, NOW_AT)).toBe('In about 5 weeks, review alone may need more than 30 min a day.');
    expect(workloadLine({ weeks: Array(40).fill(31), strainWeek: 30 }, 30, NOW_AT)).toMatch(/^From [A-Z][a-z]+ 2027, review alone/);
    expect(workloadLine({ weeks: [], strainWeek: null }, 30, NOW_AT)).toBeNull();
  });
});
