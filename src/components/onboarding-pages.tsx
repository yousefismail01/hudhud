import { type AyahRange, passageOfAyah } from '@/data/quran';

/** The passages (ruku') a stretch touches, first to last. */
export function passagesOf({ start, end }: AyahRange): number[] {
  const first = passageOfAyah(start);
  const last = passageOfAyah(end);
  return Array.from({ length: last - first + 1 }, (_, i) => first + i);
}
