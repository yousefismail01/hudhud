/**
 * Where friends are, for the Quran tab and a juz's path: the juz and section
 * each one is working in, from what they share. Section by section only;
 * nothing here knows a rating or a weak spot. Pure.
 */
import { juzOfAyah, passageRange, TOTAL_PASSAGES } from '@/data/quran';

import { type Card, currentJuz, currentPassage, type SharedSummary } from './decode';
import { PassageShare } from './types';

/** Avatars drawn side by side before the rest become a count. */
export const MAX_AVATARS = 3;

export type Place = { profile: Card; juz: number; passage: number };

/**
 * The section a person is on: the one they are learning, else the first not
 * yet kept in the juz they are working in. Null when they hide their map or
 * have nothing begun.
 */
export function placeOf(summary: SharedSummary | null): { juz: number; passage: number } | null {
  if (!summary?.passages) return null;
  const learning = currentPassage(summary);
  if (learning) return { juz: juzOfAyah(passageRange(learning).start), passage: learning };
  const juz = currentJuz(summary);
  if (!juz) return null;
  for (let p = 1; p <= TOTAL_PASSAGES; p++) {
    if (juzOfAyah(passageRange(p).start) === juz && summary.passages[p - 1] < PassageShare.kept) return { juz, passage: p };
  }
  return null;
}

/** Everyone who can be placed, in the order given. */
export function placesOf(people: { profile: Card; summary: SharedSummary | null }[]): Place[] {
  const out: Place[] = [];
  for (const person of people) {
    const place = placeOf(person.summary);
    if (place) out.push({ profile: person.profile, ...place });
  }
  return out;
}

export function byJuz(places: Place[]): Map<number, Card[]> {
  const out = new Map<number, Card[]>();
  for (const place of places) out.set(place.juz, [...(out.get(place.juz) ?? []), place.profile]);
  return out;
}

export function byPassage(places: Place[]): Map<number, Card[]> {
  const out = new Map<number, Card[]>();
  for (const place of places) out.set(place.passage, [...(out.get(place.passage) ?? []), place.profile]);
  return out;
}

/** Up to three shown, the rest a count: three or fewer are all shown, never "2 and +1". */
export function stackOf<T>(items: T[], max = MAX_AVATARS): { shown: T[]; more: number } {
  if (items.length <= max) return { shown: items, more: 0 };
  return { shown: items.slice(0, max), more: items.length - max };
}

/** "Maryam is here", "Maryam and Yusuf are here", "Maryam and 3 more are here". */
export function hereWord(people: Card[]): string {
  const name = (c: Card) => c.displayName || `@${c.handle}`;
  if (people.length === 0) return '';
  if (people.length === 1) return `${name(people[0])} is here`;
  if (people.length === 2) return `${name(people[0])} and ${name(people[1])} are here`;
  return `${name(people[0])} and ${people.length - 1} more are here`;
}
