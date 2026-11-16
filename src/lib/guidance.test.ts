/** Guidance on the focus dial (lib/guidance): notices and suggests, one at a time, never too soon or too often. */
import { juzRange, passageOfAyah, passageRange } from '@/data/quran';
import type { LogRow } from '@/lib/db';
import {
  dismissGuidance,
  FIRST_DAYS,
  focusMoved,
  guidanceOf,
  QUIET_DAYS,
  SETTLE_DAYS,
  slipping,
  SLIPPED_FROM,
  SOLID_FROM,
} from '@/lib/guidance';
import { type MotiveHints, NO_HINTS, readHints } from '@/lib/motives';
import type { Snapshot } from '@/lib/snapshot';
import { type Confidence, dayKey, shiftDay } from '@/lib/strength';
import { NOW, type Part, snapshotOf } from '@/lib/testing';

const today = dayKey(NOW);
/** A month of recitations, one review a day, every one `rating` (from 40 days back). */
function logOf(rating: Confidence = 'solid', days = 40): LogRow[] {
  return Array.from({ length: days }, (_, i) => ({ day: shiftDay(today, -(i + 1)), kind: 'old', title: 'x', rating, noor: 80, at: NOW - (i + 1) * 86400000 }));
}
/** Juz 29 and 30 held solid, reviewed lately; `slipped` of their passages shaky now, recited this month. */
const FIRST = passageOfAyah(juzRange(29).start);
function held(slipped = 0, reviewedDaysAgo = 4): Snapshot {
  const parts: Part[] = [{ ranges: [juzRange(29), juzRange(30)], strength: 0.9, reviewedDaysAgo: 3 }];
  for (let p = FIRST; p < FIRST + slipped; p++) parts.push({ ranges: [passageRange(p)], strength: 0.6, reviewedDaysAgo });
  return snapshotOf(parts);
}
const ask = (opts: { snapshot?: Snapshot; focus?: string; log?: LogRow[]; hints?: MotiveHints; offered?: boolean; newGoing?: boolean; now?: number }) =>
  guidanceOf({
    snapshot: opts.snapshot ?? held(),
    settings: { focus: 'focus' in opts ? opts.focus : 'balanced' },
    log: opts.log ?? logOf(),
    now: opts.now ?? NOW,
    hints: opts.hints ?? NO_HINTS,
    offered: opts.offered ?? true,
    newGoing: opts.newGoing ?? true,
  });

describe('silence', () => {
  test('never where the dial is not offered (beginners, keeping only)', () => {
    expect(ask({ snapshot: held(8), offered: false })).toBeNull();
    expect(ask({ focus: undefined, offered: false })).toBeNull();
  });

  test('never in the first two weeks of reciting', () => {
    const young = logOf('shaky', FIRST_DAYS - 1);
    expect(ask({ snapshot: held(8), log: young })).toBeNull();
    expect(ask({ snapshot: held(8), log: logOf('shaky', FIRST_DAYS) })?.kind).toBe('more-review');
    expect(ask({ snapshot: held(8), log: [] })).toBeNull();
  });

  test('quiet for a while after the dial moved, by a suggestion or by hand', () => {
    const moved = focusMoved(NO_HINTS, NOW - 5 * 86400000);
    expect(ask({ snapshot: held(8), hints: moved })).toBeNull();
    const longAgo = focusMoved(NO_HINTS, NOW - SETTLE_DAYS * 86400000);
    expect(ask({ snapshot: held(8), hints: longAgo })?.kind).toBe('more-review');
  });
});

describe('"Review a little more?"', () => {
  test('when several passages slipped this month: one step towards Keep it strong', () => {
    expect(slipping(held(5), NOW)).toMatchObject({ slipped: 5, weak: 5 });
    expect(ask({ snapshot: held(5), focus: 'new' })).toEqual({ kind: 'more-review', to: 'balanced', count: 5 });
    expect(ask({ snapshot: held(5), focus: 'balanced' })).toEqual({ kind: 'more-review', to: 'keep', count: 5 });
    expect(ask({ snapshot: held(5), focus: 'keep' })).toBeNull();
  });

  test('not for a few: below SLIPPED_FROM, or below 5% of a large memorizer', () => {
    expect(ask({ snapshot: held(SLIPPED_FROM - 1) })).toBeNull();
    // Two juz is under 80 passages: 5% of it is under four, so the floor of four counts.
    expect(slipping(held(), NOW).memorized).toBeLessThan(80);
    expect(ask({ snapshot: held(SLIPPED_FROM) })?.kind).toBe('more-review');
    // Fifteen juz is near 300 passages: eight slipping is under 5% of it, the noise of a large base.
    const large = (n: number) =>
      snapshotOf([
        { ranges: Array.from({ length: 15 }, (_, i) => juzRange(16 + i)), strength: 0.9, reviewedDaysAgo: 3 },
        ...Array.from({ length: n }, (_, i) => ({ ranges: [passageRange(FIRST + i)], strength: 0.6, reviewedDaysAgo: 4 })),
      ]);
    expect(ask({ snapshot: large(8) })).toBeNull();
    expect(ask({ snapshot: large(20) })?.kind).toBe('more-review');
  });

  test('not for material marked shaky long ago that the plan has not reached: only this month’s ratings', () => {
    const old = held(6, 40);
    expect(slipping(old, NOW)).toMatchObject({ slipped: 0, weak: 6 });
    expect(ask({ snapshot: old })).toBeNull();
  });
});

describe('"Room for more new lines?"', () => {
  test('when everything is holding and every review for three weeks was Solid: one step towards New first', () => {
    expect(ask({ focus: 'keep' })).toEqual({ kind: 'more-new', to: 'balanced', count: 21 });
    expect(ask({ focus: 'balanced' })).toMatchObject({ kind: 'more-new', to: 'new' });
    expect(ask({ focus: 'new' })).toBeNull();
  });

  test('not with one Shaky, one passage below repair, too few reviews, or new work not going', () => {
    const one = logOf();
    one[3] = { ...one[3], rating: 'shaky' };
    expect(ask({ log: one })).toBeNull();
    expect(ask({ snapshot: held(1) })).toBeNull();
    expect(ask({ log: logOf('solid', 40).filter((_, i) => i % 3 === 0) })).toBeNull();
    expect(SOLID_FROM).toBeGreaterThan(7);
    expect(ask({ newGoing: false })).toBeNull();
  });
});

describe('one at a time, and hysteresis', () => {
  test('no state asks for both: slipping material rules out "more new"', () => {
    for (let n = 0; n <= 8; n++) {
      const g = ask({ snapshot: held(n) });
      if (n === 0) expect(g?.kind).toBe('more-new');
      else if (n < SLIPPED_FROM) expect(g).toBeNull();
      else expect(g?.kind).toBe('more-review');
    }
  });
});

describe('dismissal is remembered, per kind', () => {
  test('quiet for QUIET_DAYS once dismissed; the other kind is not silenced', () => {
    const dismissed = dismissGuidance(NO_HINTS, 'more-review', NOW - 10 * 86400000);
    expect(ask({ snapshot: held(5), hints: dismissed })).toBeNull();
    expect(ask({ hints: dismissed })?.kind).toBe('more-new');
    const later = dismissGuidance(NO_HINTS, 'more-review', NOW - QUIET_DAYS * 86400000);
    expect(ask({ snapshot: held(5), hints: later })?.kind).toBe('more-review');
  });

  test('saved in the motive hints and read back, tolerantly', () => {
    const hints = focusMoved(dismissGuidance(NO_HINTS, 'more-new', NOW), NOW);
    expect(readHints(JSON.stringify(hints))).toEqual(hints);
    expect(readHints('{"focusDismissed": {"more-new": 4}, "focusAnnounced": "yes"}')).toEqual(NO_HINTS);
    // Hints saved before the dial: the pace hint only.
    expect(readHints('{"paceDismissed": "2026-11-01"}')).toEqual({ ...NO_HINTS, paceDismissed: '2026-11-01' });
  });
});

describe('the dial announced once', () => {
  test('to someone it is newly offered to, who has never chosen a focus, until dismissed or chosen', () => {
    expect(ask({ focus: undefined, log: logOf('solid', 3) })).toEqual({ kind: 'available' });
    expect(ask({ focus: undefined, hints: dismissGuidance(NO_HINTS, 'available', NOW) })?.kind).not.toBe('available');
    expect(ask({ focus: undefined, hints: focusMoved(NO_HINTS, NOW) })).toBeNull();
    expect(ask({ focus: 'balanced', log: logOf('solid', 3) })).toBeNull();
  });
});
