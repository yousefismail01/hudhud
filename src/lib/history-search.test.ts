/** History's search and filters (lib/history-search): found by what an entry says and what it is. */
import { entryMatches, filterCount, filterEntries, NO_FILTER, placeOfTitle, surahsIn } from '@/lib/history-search';
import { hizbRange, juzRange, quarterRange, surahs } from '@/data/quran';

const row = (title: string, kind = 'old', rating = 'solid', at = 1, day = '2026-12-01') => ({ title, kind, rating, at, day, noor: 10 });
const name = (n: number) => surahs[n - 1].en;

describe('finding an entry', () => {
  test('a title names its surahs by any spelling, never a longer name for a shorter one', () => {
    expect([...surahsIn(`${name(67)} 1–14`)]).toEqual([67]);
    expect([...surahsIn(`${name(110)} 1–3`)]).toEqual([110]);
    expect(surahsIn(`${name(78)} to ${name(80)}`).has(114)).toBe(false);
    // An old spelling in the log still names its surah.
    expect([...surahsIn('Al-Haaqqa 38–52')]).toEqual([69]);
  });

  test('by name loosely, by number, by juz, by kind and by rating', () => {
    const mulk = row(`${name(67)} 1–14`);
    expect(entryMatches('mulk', mulk)).toBe(true);
    expect(entryMatches('AL MULK', mulk)).toBe(true);
    expect(entryMatches('67', mulk)).toBe(true);
    expect(entryMatches('6', mulk)).toBe(false);
    expect(entryMatches('juz 29', mulk)).toBe(true);
    expect(entryMatches('juz 30', mulk)).toBe(false);
    expect(entryMatches('old', mulk)).toBe(true);
    expect(entryMatches('solid', mulk)).toBe(true);
    expect(entryMatches('shaky', mulk)).toBe(false);
    expect(entryMatches('', mulk)).toBe(true);
    expect(entryMatches('haaqqa', row('Al-Haaqqa 38–52'))).toBe(true);
  });

  test('reading is never rated, and filters by kind and rating combine with the search', () => {
    const rows = [row(`${name(67)} 1–14`, 'old', 'solid', 3), row(`${name(68)} 1–10`, 'recent', 'shaky', 2), row('Juz 2', 'read', 'read', 1)];
    expect(filterEntries(rows, '', { ...NO_FILTER, ratings: ['unrated'] }).map((r) => r.kind)).toEqual(['read']);
    expect(filterEntries(rows, '', { ...NO_FILTER, kinds: ['old', 'recent'], ratings: ['shaky'] }).map((r) => r.kind)).toEqual(['recent']);
    expect(filterEntries(rows, 'qalam', NO_FILTER)).toHaveLength(1);
    expect(filterEntries(rows, '', { ...NO_FILTER, sort: 'oldest' }).map((r) => r.at)).toEqual([1, 2, 3]);
    expect(filterEntries(rows, '', NO_FILTER, '2026-11-30')).toEqual([]);
    expect(filterCount({ kinds: ['old'], ratings: ['solid', 'shaky'], sort: 'oldest' })).toBe(3);
  });
});

test('an entry opens where its title points: a surah and ayah by any spelling, or an older page title', () => {
  expect(placeOfTitle(`${surahs[55].en} 1–9`)).toEqual({ ayah: surahs[55].start });
  expect(placeOfTitle('Al-Waaqia 4–9')).toEqual({ ayah: surahs[55].start + 3 });
  expect(placeOfTitle(`${surahs[1].en} 142 to ${surahs[2].en} 10`)).toEqual({ ayah: surahs[1].start + 141 });
  expect(placeOfTitle('Pages 582–585')).toEqual({ page: 582 });
});

test('numbers, juz and names match whole, never inside another (QA, 2026-12-02)', () => {
  expect(entryMatches('18', row(`${name(78)} 1–18`))).toBe(false);
  expect(entryMatches('juz 3', row('Juz 30'))).toBe(false);
  expect(entryMatches('juz 30', row('Juz 30'))).toBe(true);
  expect(entryMatches('an-nas', row(`${name(110)} 1–3`))).toBe(false);
  expect(entryMatches('an-nas', row(`${name(114)}`))).toBe(true);
  expect(placeOfTitle('Juz 2')).toEqual({ ayah: juzRange(2).start });
  expect(placeOfTitle('Hizb 5')).toEqual({ ayah: hizbRange(5).start });
  expect(placeOfTitle('Hizb 3, second quarter')).toEqual({ ayah: quarterRange(10).start });
});
