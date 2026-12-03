import { ATTEMPT_PAGE, attemptAround, attemptBefore, endsAttempt, heldParts, type KeptEntry, longAyahRatings } from '@/lib/long-ayah';
import type { Confidence } from '@/lib/strength';

const A = 289;
/** A part entry: index `done` of `parts`, rated `r`. */
const part = (seq: number, done: number, r: Confidence = 'solid', parts = 6): KeptEntry => ({
  seq,
  undo: { p: { n: 1, r, b: [], g: [[A, A]] }, l: [done > 1 ? { ayah: A, parts, done: done - 1 } : null, { ayah: A, parts, done }] },
});
/** The last part: the ayah's row written, the record cleared. */
const graduation = (seq: number, parts = 6, r: Confidence = 'solid'): KeptEntry => ({ seq, undo: { p: { n: 1, r, b: [[A, A]] }, l: [{ ayah: A, parts, done: parts - 1 }, null] } });
const edit = (seq: number, ayah = A): KeptEntry => ({ seq, edit: { a: [[ayah, ayah]], b: [[ayah, ayah, 2, 0.9, 1, 1]] } });
const other = (seq: number): KeptEntry => ({ seq, undo: { p: { n: 1, r: 'solid', b: [], g: [[300, 300]] }, l: [null, { ayah: 300, parts: 3, done: 1 }] } });

describe('long-ayah attempts (E32)', () => {
  test('what ends an attempt: its row written, an edit naming it, another long ayah; never a part or a Forgot', () => {
    expect(endsAttempt(part(1, 1), A)).toBe(false);
    expect(endsAttempt({ seq: 1, undo: { p: { n: 1, r: 'weak', b: [], g: [[A, A]] } } }, A)).toBe(false);
    expect(endsAttempt(graduation(1), A)).toBe(true);
    expect(endsAttempt(edit(1), A)).toBe(true);
    expect(endsAttempt(edit(1, A + 1), A)).toBe(false);
    expect(endsAttempt(other(1), A)).toBe(true);
    // A graduation a deletion took back keeps no rows and no record: inert.
    expect(endsAttempt({ seq: 1, undo: { p: { n: 1, r: 'solid', b: [], g: [[A, A]] } } }, A)).toBe(false);
  });

  test('held parts read every entry of the attempt, before and after the point, with duplicates', () => {
    // 2, 3 (part 1 deleted), then 1, 2 again, 3, 4: the newer part 2 (seq 5) deleted.
    const entries = [part(2, 2), part(3, 3), part(4, 1), part(6, 3), part(7, 4)];
    const around = attemptAround(entries, A, 5);
    expect(around.open).toBe(true);
    expect(heldParts(around.entries, A)).toBe(4);
  });

  test('an earlier attempt never counts: bounded by the graduation and by an edit', () => {
    const entries = [part(1, 1), part(2, 2), part(3, 3), part(4, 4), part(5, 5), graduation(6), edit(7), part(8, 1)];
    expect(heldParts(attemptAround(entries, A, Infinity).entries, A)).toBe(1);
    // The first attempt, around its deleted part 1 (seq 1 left out): closed by the graduation.
    const first = attemptAround(entries.slice(1), A, 1);
    expect(first.open).toBe(false);
    expect(heldParts(first.entries, A)).toBe(0);
    // Another long ayah between: the attempt before it is over.
    expect(heldParts(attemptAround([part(1, 1), part(2, 2), other(3), part(4, 1)], A, Infinity).entries, A)).toBe(1);
  });

  test('a Forgot holds nothing; a gap stops the run', () => {
    expect(heldParts([part(1, 1), part(2, 2, 'weak'), part(3, 3)], A)).toBe(1);
  });

  test("the last part's ratings: this attempt only, parts before it, each part's latest", () => {
    const first = [part(1, 1), part(2, 2), part(3, 3), part(4, 4, 'shaky', 12), part(5, 5), graduation(6), edit(7)];
    // The second attempt in 3 parts: the first's Shaky on part 4 is not this attempt's.
    expect(longAyahRatings([...first, part(8, 1, 'solid', 3), part(9, 2, 'solid', 3)], A, 3)).toEqual(['solid', 'solid']);
    // Within one attempt the latest entry of a part counts; parts at or past the last are not earlier parts.
    expect(longAyahRatings([part(1, 1, 'shaky'), part(2, 2), part(3, 1, 'solid'), part(4, 3, 'shaky')], A, 3).sort()).toEqual(['solid', 'solid']);
  });

  test('new lines on the ayah rated Forgot are a try, not an end; rated otherwise they memorize it and end it (V1)', () => {
    const whole = (r: Confidence, known = false): KeptEntry => ({ seq: 3, undo: { p: { n: 1, r, b: known ? [[A, A, 2, 0.9, 1, 1]] : [[A, A]] } } });
    expect(endsAttempt(whole('weak'), A)).toBe(false);
    expect(endsAttempt(whole('shaky'), A)).toBe(true);
    // Known before: the attempt was over before it.
    expect(endsAttempt(whole('weak', true), A)).toBe(true);
    // The ayah's own rating among parts rated apart decides.
    expect(endsAttempt({ seq: 1, undo: { p: { n: 1, r: 'solid', q: [[A, A, 'weak']], b: [[A - 1, A]] } } }, A)).toBe(false);
    expect(heldParts(attemptAround([part(1, 1), part(2, 2), whole('weak'), part(4, 3)], A, Infinity).entries, A)).toBe(3);
  });

  test('an entry that keeps nothing readable ends an attempt (the safe side); a reading does not (S2)', () => {
    expect(endsAttempt({ seq: 1, undo: null }, A)).toBe(true);
    expect(endsAttempt({ seq: 1, edit: null }, A)).toBe(true);
    expect(endsAttempt({ seq: 1, undo: { r: { g: [[1, 7]], a: 0, e: 1, s: null, k: true } } }, A)).toBe(false);
    expect(heldParts(attemptAround([part(1, 1), { seq: 2, undo: null }, part(3, 2)], A, Infinity).entries, A)).toBe(0);
  });

  test('attemptBefore reads back a page at a time and stops at the entry that ended the attempt (S3)', async () => {
    const history: KeptEntry[] = [];
    for (let s = 1; s <= 1000; s++) history.push(s === 900 ? graduation(s) : { seq: s, undo: { p: { n: 0, r: 'solid', b: [[5000, 5000, 2, 0.9, 1, 1]] } } });
    history.push(part(1001, 1), part(1002, 2));
    const asked: number[] = [];
    const page = async (before: number, limit: number) => {
      asked.push(before);
      return history.filter((e) => e.seq < before).reverse().slice(0, limit);
    };
    const got = await attemptBefore(page, Infinity, A);
    expect(got.map((e) => e.seq)).toEqual(Array.from({ length: 103 }, (_, i) => 900 + i));
    expect(asked.length).toBe(Math.ceil(103 / ATTEMPT_PAGE));
    // No end at all: the whole history, oldest first.
    const short = history.slice(0, 5);
    expect((await attemptBefore(async (b, l) => short.filter((e) => e.seq < b).reverse().slice(0, l), Infinity, 9999)).map((e) => e.seq)).toEqual([1, 2, 3, 4, 5]);
  });
});
