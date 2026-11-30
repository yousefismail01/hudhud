import { surahRange } from '@/data/quran';
import { hizbMark, hizbMarkIn } from '@/lib/labels';
import { qcfPageRange } from '@/lib/qcf';

describe('the hizb mark (hizbMark)', () => {
  test('as the margin marks it, by quarter', () => {
    const at = (s: number, a: number) => surahRange(s).start + a - 1;
    expect(hizbMark(at(1, 1))).toBe('Hizb 1');
    expect(hizbMark(at(78, 1))).toBe('Hizb 59');
    expect(hizbMark(at(79, 46))).toBe('Hizb 59');
    expect(hizbMark(at(80, 1))).toBe('1/4 Hizb 59');
    // Page 587 of the Madinah mushaf begins at Al-Infitar 1: half way through Hizb 59.
    expect(hizbMark(at(82, 1))).toBe('1/2 Hizb 59');
    expect(hizbMark(at(84, 1))).toBe('3/4 Hizb 59');
    expect(hizbMark(at(114, 6))).toBe('3/4 Hizb 60');
  });

  test('a page shows it only where a quarter begins on it', () => {
    expect(hizbMarkIn(qcfPageRange(587))).toBe('1/2 Hizb 59');
    expect(hizbMarkIn(qcfPageRange(588))).toBeNull();
    expect(hizbMarkIn(qcfPageRange(1))).toBe('Hizb 1');
    let shown = 0;
    for (let p = 1; p <= 604; p++) if (hizbMarkIn(qcfPageRange(p))) shown++;
    // 240 quarters, a few sharing a page.
    expect(shown).toBeGreaterThan(200);
    expect(shown).toBeLessThanOrEqual(240);
  });
});
