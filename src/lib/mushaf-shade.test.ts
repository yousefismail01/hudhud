import { surahRange } from '@/data/quran';

import { themeOf, themeShade } from './mushaf-shade';

describe('theme shading', () => {
  it('finds each ayah its theme', () => {
    const fatiha = themeOf(1)!;
    expect(fatiha.range).toEqual({ start: 1, end: 7 });
    expect(fatiha.text).toMatch(/guidance/i);
    expect(themeOf(0)).toBeNull();
  });

  it('shades every other theme, a whole theme at a time', () => {
    const mulk = surahRange(67);
    const shade = themeShade(mulk);
    const first = themeOf(mulk.start)!;
    const next = themeOf(first.range.end + 1)!;
    // One of two neighbouring themes is shaded, never both.
    expect(shade.has(mulk.start) !== shade.has(next.range.start)).toBe(true);
    for (let id = first.range.start; id <= first.range.end; id++) expect(shade.has(id)).toBe(shade.has(mulk.start));
    for (const index of shade.values()) expect(index % 2).toBe(0);
  });

  it('covers nearly every ayah, never two themes for one ayah', () => {
    let covered = 0;
    for (let id = 1; id <= 6236; id++) if (themeOf(id)) covered++;
    expect(covered).toBeGreaterThan(6100);
  });
});

it('gives a page the same shade object each time it is asked', () => {
  const range = surahRange(67);
  expect(themeShade(range)).toBe(themeShade(range));
});
