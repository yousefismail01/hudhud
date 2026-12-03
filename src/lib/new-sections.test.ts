import { passageOfAyah, passageRange } from '@/data/quran';
import { newSectionDays, newSectionsByDay, newSectionsIn, untouchedAt } from '@/lib/new-sections';
import type { PriorRun } from '@/lib/rewind';
import { AyahState } from '@/lib/strength';
import type { DetailRow } from '@/lib/week-report';

// A section of several ayahs (Al-Baqarah's first passage).
const S = passageOfAyah(8);
const { start, end } = passageRange(S);
const NEXT = passageRange(S + 1);
const atOf = (day: string, k = 0) => new Date(`${day}T12:00:00`).getTime() + k;

type Run = [number, number] | [number, number, number, number, number, number];
const never = (from: number, to: number): Run => [from, to];
const known = (from: number, to: number, day = '2026-01-01'): Run => [from, to, AyahState.Memorized, 0.9, atOf(day), atOf(day)];
const forgotten = (from: number, to: number): Run => [from, to, AyahState.Memorizing, 0, 0, 0];

let order = 0;
function row(day: string, kind: string, runs: Run[], rating = 'solid', extra: Record<string, unknown> = {}): DetailRow {
  const n = kind === 'new' || kind === 'relearn' ? 1 : 0;
  return { day, kind, rating, noor: 10, at: atOf(day, order++), undo: JSON.stringify({ p: { n, r: rating, b: runs, ...extra } }) };
}

describe('newSectionDays', () => {
  it('counts a section learned in one session on that day', () => {
    expect(newSectionDays([row('2026-11-03', 'new', [never(start, end)])])).toEqual(new Map([[S, '2026-11-03']]));
  });

  it('counts a section learned across sessions on the day its last ayah was learned', () => {
    const rows = [row('2026-11-03', 'new', [never(start, start + 2)]), row('2026-11-05', 'new', [never(start + 3, end)])];
    expect(newSectionDays(rows)).toEqual(new Map([[S, '2026-11-05']]));
    // Only the first session in the window: nothing completed yet.
    expect(newSectionsIn(rows.slice(0, 1), '2026-11-01', '2026-11-30')).toBe(0);
  });

  it('never counts relearning, even when it makes the section whole again', () => {
    expect(newSectionDays([row('2026-11-03', 'relearn', [forgotten(start, end)])]).size).toBe(0);
    // Mostly known, one forgotten ayah relearned.
    expect(newSectionDays([row('2026-11-03', 'new', [known(start, end - 1), forgotten(end, end)])]).size).toBe(0);
  });

  it('keeps the first day when a section is forgotten and relearned later', () => {
    const rows = [row('2026-10-03', 'new', [never(start, end)]), row('2026-11-10', 'old', [known(start, end, '2026-10-03')], 'weak'), row('2026-11-12', 'relearn', [forgotten(start, end)])];
    expect(newSectionDays(rows)).toEqual(new Map([[S, '2026-10-03']]));
    expect(newSectionsIn(rows, '2026-11-01', '2026-11-30')).toBe(0);
  });

  it('counts a section once however often it is completed or overlapped', () => {
    const rows = [
      row('2026-11-03', 'new', [never(start, end)]),
      // The same task done again, an overlapping logged session, review.
      row('2026-11-03', 'new', [known(start, end, '2026-11-03')]),
      row('2026-11-04', 'new', [known(start + 1, end, '2026-11-03'), never(NEXT.start, NEXT.start)]),
      row('2026-11-06', 'recent', [known(start, end, '2026-11-03')]),
    ];
    expect(newSectionsByDay(rows, '2026-11-01', '2026-11-30')).toEqual(new Map([['2026-11-03', 1]]));
  });

  it('does not count lines rated Forgot, and counts the retry that learns them', () => {
    const rows = [row('2026-11-03', 'new', [never(start, end)], 'weak'), row('2026-11-04', 'new', [[start, end, AyahState.NotStarted, 0, atOf('2026-11-03'), 0]])];
    expect(newSectionDays(rows)).toEqual(new Map([[S, '2026-11-04']]));
  });

  it('reads each ayah its own rating', () => {
    const rows = [row('2026-11-03', 'new', [never(start, end)], 'solid', { q: [[end, end, 'weak']] })];
    expect(newSectionDays(rows).size).toBe(0);
  });

  it('counts new lines that complete a section partly known before', () => {
    // Known from setup and never recited: only the phone's state says so.
    const rows = [row('2026-11-03', 'new', [never(start + 2, end)])];
    expect(newSectionDays(rows).size).toBe(0);
    expect(newSectionDays(rows, (id) => id < start + 2)).toEqual(new Map([[S, '2026-11-03']]));
    // Known and reviewed later: the later row's prior says where it stood.
    const reviewed = [...rows, row('2026-11-09', 'old', [known(start, start + 1)])];
    expect(newSectionDays(reviewed)).toEqual(new Map([[S, '2026-11-03']]));
  });

  it('an edit after a session never changes what that session completed (D3, Q-005)', () => {
    const rows = [row('2026-11-03', 'new', [never(start + 2, end)])];
    // Marked memorized by an edit on the 10th: not memorized on the 3rd, so the 3rd completed nothing.
    const markedLater = untouchedAt([{ at: atOf('2026-11-10'), b: [never(start, start + 1)] as PriorRun[] }], (id) => id < start + 2);
    expect(newSectionDays(rows, markedLater).size).toBe(0);
    // Known from setup and cleared by an edit on the 10th: memorized on the 3rd, so the 3rd still completed it.
    const clearedLater = untouchedAt([{ at: atOf('2026-11-10'), b: [known(start, start + 1, '2026-10-01')] as PriorRun[] }], () => false);
    expect(newSectionDays(rows, clearedLater)).toEqual(new Map([[S, '2026-11-03']]));
    // An edit before the session: the state now stands for the session's time.
    const markedBefore = untouchedAt([{ at: atOf('2026-11-01'), b: [never(start, start + 1)] as PriorRun[] }], (id) => id < start + 2);
    expect(newSectionDays(rows, markedBefore)).toEqual(new Map([[S, '2026-11-03']]));
  });

  it('never counts an ayah memorized before, though an edit cleared it since', () => {
    const rows = [row('2026-10-01', 'old', [known(start, end)]), row('2026-11-03', 'new', [never(start, end)])];
    expect(newSectionDays(rows).size).toBe(0);
  });

  it('counts nothing from review, reading or a row with no undo record', () => {
    const rows: DetailRow[] = [
      row('2026-11-03', 'old', [never(start, end)]),
      { day: '2026-11-03', kind: 'read', rating: 'read', noor: 3, at: atOf('2026-11-03', 1), undo: JSON.stringify({ k: { s: '2026-11-01', f: start, t: end, c: 0 } }) },
      { day: '2026-11-04', kind: 'new', rating: 'solid', noor: 60, at: atOf('2026-11-04'), undo: null },
    ];
    expect(newSectionDays(rows).size).toBe(0);
  });

  it('dates each section once, so sums over days count it once; the same log gives the same figure', () => {
    const rows = [row('2026-10-31', 'new', [never(start, end)]), row('2026-11-01', 'new', [never(NEXT.start, NEXT.end)]), row('2026-12-01', 'new', [never(NEXT.end + 1, passageRange(S + 2).end)])];
    expect(newSectionsIn(rows, '2026-11-01', '2026-11-30')).toBe(1);
    expect(newSectionsIn(rows, '2026-10-01', '2026-12-31')).toBe(3);
    const byDay = newSectionsByDay(rows, '2026-10-01', '2026-12-31');
    expect([...byDay.values()].reduce((a, b) => a + b, 0)).toBe(3);
    // Order of the rows as given does not matter (sorted by time), and the answer is stable.
    expect(newSectionsByDay([...rows].reverse(), '2026-10-01', '2026-12-31')).toEqual(byDay);
  });
});
