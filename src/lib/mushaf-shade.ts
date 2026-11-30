/**
 * The mushaf's theme shading (the reader's "Shade by", lib/mushaf-place `ReaderPrefs`): QUL's ayah themes
 * (scripts/build-themes.py), every other theme shaded in one faint tint and the themes between left plain,
 * so where one theme ends and the next begins is plain at a glance. The ayah sheet names an ayah's theme.
 * (Shading by hifz state was tried and dropped, owner's decision 2026-11-30: it cluttered the page; an ayah's
 * hifz is in its sheet.) Pure. The page joins a theme's ayahs into one rounded block (ui/mushaf-page).
 */
import data from '@/data/ayah-themes.json';
import { type AyahRange } from '@/data/quran';

export type ShadeBy = 'themes' | 'off';

type Theme = [number, number, string];
const themes = data.themes as Theme[];

/** The theme an ayah is in (its index in mushaf order and its words), or null for the few no theme covers. */
export function themeOf(ayah: number): { index: number; range: AyahRange; text: string } | null {
  let lo = 0;
  let hi = themes.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const [start, end, text] = themes[mid];
    if (ayah < start) hi = mid - 1;
    else if (ayah > end) lo = mid + 1;
    else return { index: mid, range: { start, end }, text };
  }
  return null;
}

const shaded = new Map<string, ReadonlyMap<number, number>>();

/**
 * The shaded ayahs of a range, each with its theme's index (every other theme: the even ones). The same range
 * gives the same object, so a page drawn again does not lay its blocks out again.
 */
export function themeShade({ start, end }: AyahRange): ReadonlyMap<number, number> {
  const key = `${start}-${end}`;
  const known = shaded.get(key);
  if (known) return known;
  const out = new Map<number, number>();
  for (let id = start; id <= end; id++) {
    const theme = themeOf(id);
    if (theme && theme.index % 2 === 0) out.set(id, theme.index);
  }
  shaded.set(key, out);
  return out;
}
