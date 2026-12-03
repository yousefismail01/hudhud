import { workedOn } from '@/lib/rewind';

// TZ=America/New_York (npm test): local noon on each date.
const noon = (date: string) => new Date(`${date}T12:00:00`).getTime();

describe('workedOn (E36: the entries a day’s completed work is recovered from)', () => {
  test('the day’s own entries, and entries recited that day but credited ahead (clock set back); order kept', () => {
    const rows = [
      { id: 1, day: '2026-11-15', at: noon('2026-11-15') }, // an earlier day
      { id: 2, day: '2026-11-16', at: noon('2026-11-16') }, // the day's own
      { id: 3, day: '2026-11-18', at: noon('2026-11-16') }, // recited on the 16th, credited ahead to the 18th
      { id: 4, day: '2026-11-17', at: noon('2026-11-17') }, // recited on the 17th itself: not the 16th's
      { id: 5, day: '2026-11-16', at: noon('2026-11-17') }, // begun on the 16th, finished after midnight: the 16th's
    ];
    expect(workedOn(rows, '2026-11-16').map((r) => r.id)).toEqual([2, 3, 5]);
    expect(workedOn(rows, '2026-11-17').map((r) => r.id)).toEqual([4]);
    expect(workedOn(rows, '2026-11-19')).toEqual([]);
  });

  test('an entry credited to an earlier day is never another day’s, whatever its time', () => {
    expect(workedOn([{ day: '2026-11-15', at: noon('2026-11-16') }], '2026-11-16')).toEqual([]);
  });
});
