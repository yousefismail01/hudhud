/**
 * The order new lines are learned in: the reciter's direction, what they began,
 * and what they asked for first or last. Pure; lib/goals' `learningOrder` is the
 * one sequence built from it, and the plan, the pace figures and Up next all walk that.
 *
 * THE DESIGN
 *
 * Direction (`settings.direction`). Whole surahs in one of three orders:
 * - 'juz' (the default, "Juz 'Amma first, then each juz from the start"): the
 *   surahs of Juz 30 from An-Naas back to An-Naba (the short ones first, as
 *   most begin), then Juz 29 from its first surah forward (Al-Mulk to
 *   Al-Mursalaat), then Juz 28 forward, and so on down to Juz 1. A surah that
 *   runs over a juz boundary is placed once, in the juz it begins in.
 * - 'end' ("Every surah from the end"): An-Naas back to Al-Fatiha.
 * - 'start' ("From Al-Fatiha"): Al-Fatiha forward.
 * Each surah is always read from its first ayah forward.
 *
 * Saved 'end' from before 'juz' existed was the default nobody chose (setup
 * stopped asking on 2026-11-16, and the Order row cannot be told apart from it),
 * so `migrateDirection` reads it as 'juz' until the reciter picks an order on
 * Your plan → Order (`orderChosen`), after which their choice stands.
 *
 * Finish what's begun (`begunSurahs`). A surah partly known (some ayahs not yet
 * memorized and wanted by the plan) is continued before the direction's next
 * surah when it was tried as new lines in the app, or when at least BEGUN_SHARE
 * of its lines are known. The share keeps a few well-known ayahs (Ayat al-Kursi,
 * the last two of Al-Baqara, the first ten of Al-Kahf) from pulling a long surah
 * ahead of everything. The most recently worked on first, then the most
 * progressed, then the direction's order.
 *
 * Steering (`agenda.order`, the `learn_order` setting). "Memorize next" pins a
 * surah to the front (a goal with no day: after dated goals and assignments,
 * before begun surahs, several kept in the order chosen); "Later" moves one
 * behind everything else (in the order pushed) until taken back. A surah is in
 * one list at most. Review never reads any of it.
 *
 * Precedence of new lines: relearning (mushaf order) → dated goals and assigned
 * memorization (nearest day first) → pins → begun surahs → the direction, with
 * later surahs at the very end. Set-aside material is stepped over wherever it is.
 */
import { AYAH_LINES, juzOfAyah, surahRange, surahs, TOTAL_JUZ } from '@/data/quran';
import { parseJson } from '@/lib/json';
import type { Snapshot } from '@/lib/snapshot';
import { AyahState } from '@/lib/strength';

export type Direction = 'juz' | 'end' | 'start';
export const DEFAULT_DIRECTION: Direction = 'juz';
export const DIRECTIONS: Direction[] = ['juz', 'start', 'end'];

/** The Order sheet's words, the recommended first. */
export const DIRECTION_LABEL: Record<Direction, string> = {
  juz: "Juz 'Amma first, then each juz from the start",
  start: 'From Al-Fatiha',
  end: 'Every surah from the end',
};
/** The row's short value. */
export const DIRECTION_VALUE: Record<Direction, string> = { juz: "Juz 'Amma first", start: 'From Al-Fatiha', end: 'From the end' };

export const readDirection = (v: unknown): Direction => (v === 'start' || v === 'end' || v === 'juz' ? v : DEFAULT_DIRECTION);

/**
 * Saved settings as they are read: 'end' saved before the reciter ever chose an
 * order was the old default, and is the new one now. A chosen order stands.
 */
export function migrateDirection<T extends { direction: Direction; orderChosen?: boolean }>(settings: T): T {
  const direction = readDirection(settings.direction);
  if (direction === 'end' && !settings.orderChosen) return { ...settings, direction: 'juz' };
  return direction === settings.direction ? settings : { ...settings, direction };
}

/**
 * Where Juz 'Amma begins under 'juz' (`settings.ammaFrom`, absent = 'end'): 'end' from An-Naas back to
 * An-Naba (the short surahs first), 'start' from An-Naba forward to An-Naas. The rest is the same.
 */
export type AmmaFrom = 'end' | 'start';
export const readAmmaFrom = (v: unknown): AmmaFrom => (v === 'start' ? 'start' : 'end');

/** The sequence the engine reads: the direction, with 'juz' split by where Juz 'Amma begins. Never saved. */
export type OrderKey = Direction | 'juz-amma-start';
const readOrderKey = (v: unknown): OrderKey => (v === 'juz-amma-start' ? v : readDirection(v));

/** The order key of the reciter's settings: what every reader of the order is handed. */
export const orderKeyOf = (settings: { direction: Direction; ammaFrom?: AmmaFrom }): OrderKey =>
  readDirection(settings.direction) === 'juz' && readAmmaFrom(settings.ammaFrom) === 'start' ? 'juz-amma-start' : readDirection(settings.direction);

/** The juz a surah begins in. */
const juzOfSurah = (n: number) => juzOfAyah(surahRange(n).start);

function surahSequence(direction: OrderKey): number[] {
  const all = surahs.map((s) => s.n);
  if (direction === 'start') return all;
  if (direction === 'end') return [...all].reverse();
  const amma = all.filter((n) => juzOfSurah(n) === TOTAL_JUZ);
  const out = direction === 'juz-amma-start' ? amma : amma.reverse();
  for (let j = TOTAL_JUZ - 1; j >= 1; j--) out.push(...all.filter((n) => juzOfSurah(n) === j));
  return out;
}

const SEQUENCES: Record<OrderKey, number[]> = {
  juz: surahSequence('juz'),
  'juz-amma-start': surahSequence('juz-amma-start'),
  end: surahSequence('end'),
  start: surahSequence('start'),
};

/** Every surah number in the direction's order. Shared: never change what it hands back. */
export const surahOrder = (direction: OrderKey): readonly number[] => SEQUENCES[readOrderKey(direction)];

/** What the reciter asked of the order: pinned first ("Memorize next"), and pushed last ("Later"). By surah. */
export type LearnOrder = { next: number[]; later: number[] };
export const ORDER_KEY = 'learn_order';
export const NO_ORDER: LearnOrder = { next: [], later: [] };

const isSurah = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= 1 && (v as number) <= surahs.length;

/** The saved order, entry by entry: not a surah, a repeat, or in both lists (next wins) is dropped. Never throws. */
export function readOrder(text: string | null): LearnOrder {
  const raw = parseJson<unknown>(text, null);
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return NO_ORDER;
  const r = raw as { next?: unknown; later?: unknown };
  const next = [...new Set((Array.isArray(r.next) ? r.next : []).filter(isSurah))];
  const later = [...new Set((Array.isArray(r.later) ? r.later : []).filter(isSurah))].filter((n) => !next.includes(n));
  return next.length || later.length ? { next, later } : NO_ORDER;
}

export const orderText = (order: LearnOrder | undefined) => JSON.stringify({ next: order?.next ?? [], later: order?.later ?? [] });
export const hasOrder = (order: LearnOrder | undefined): order is LearnOrder => !!order && (order.next.length > 0 || order.later.length > 0);

const without = (order: LearnOrder | undefined, n: number): LearnOrder => ({ next: (order?.next ?? []).filter((x) => x !== n), later: (order?.later ?? []).filter((x) => x !== n) });

/** Pinned to the front, after the pins already there; null when it already is, or is no surah. */
export function pinNext(order: LearnOrder | undefined, n: number): LearnOrder | null {
  if (!isSurah(n) || order?.next.includes(n)) return null;
  const rest = without(order, n);
  return { ...rest, next: [...rest.next, n] };
}

/** Moved behind everything else; null when it already is, or is no surah. */
export function pushLater(order: LearnOrder | undefined, n: number): LearnOrder | null {
  if (!isSurah(n) || order?.later.includes(n)) return null;
  const rest = without(order, n);
  return { ...rest, later: [...rest.later, n] };
}

/** Back to its place in the reciter's order; null when it was in neither list. */
export function clearOrder(order: LearnOrder | undefined, n: number): LearnOrder | null {
  if (!order || (!order.next.includes(n) && !order.later.includes(n))) return null;
  return without(order, n);
}

/** A pin moved one place earlier (-1) or later (+1); null when it cannot move. */
export function movePin(order: LearnOrder | undefined, n: number, by: -1 | 1): LearnOrder | null {
  const next = [...(order?.next ?? [])];
  const at = next.indexOf(n);
  const to = at + by;
  if (at < 0 || to < 0 || to >= next.length) return null;
  [next[at], next[to]] = [next[to], next[at]];
  return { next, later: order?.later ?? [] };
}

const wholeMemorized = (snapshot: Snapshot, n: number) => {
  const { start, end } = surahRange(n);
  for (let id = start; id <= end; id++) if (snapshot.state[id] !== AyahState.Memorized) return false;
  return true;
};

/** The order with surahs now wholly memorized dropped (they ask for nothing); the same object when none is. */
export function settleOrder(order: LearnOrder | undefined, snapshot: Snapshot): LearnOrder | undefined {
  if (!hasOrder(order)) return order;
  const next = order.next.filter((n) => !wholeMemorized(snapshot, n));
  const later = order.later.filter((n) => !wholeMemorized(snapshot, n));
  if (next.length === order.next.length && later.length === order.later.length) return order;
  return next.length || later.length ? { next, later } : undefined;
}

/**
 * A surah counts as begun from this share of its lines known (memorized, or
 * forgotten and being relearned): enough that it is being learned, not a few
 * famous ayahs. Half of Al-Ma'arij is begun; the first ten of Al-Kahf are not.
 */
export const BEGUN_SHARE = 0.25;

/**
 * Surahs partly known that the plan should finish before going on: each has a
 * wanted ayah (`fresh`: not memorized, in the plan's goal, not set aside) and
 * was tried as new lines in the app or is at least BEGUN_SHARE known. The most
 * recently worked on first, then the most progressed, then `direction`'s order.
 */
export function begunSurahs(snapshot: Snapshot, fresh: (id: number) => boolean, direction: OrderKey): number[] {
  const found: { n: number; last: number; share: number; rank: number }[] = [];
  const rank = new Map(surahOrder(direction).map((n, i) => [n, i]));
  for (const s of surahs) {
    const { start, end } = surahRange(s.n);
    let wanted = false;
    let tried = false;
    let known = 0;
    let total = 0;
    let last = 0;
    for (let id = start; id <= end; id++) {
      const lines = AYAH_LINES[id];
      total += lines;
      const state = snapshot.state[id];
      if (state === AyahState.Memorized || state === AyahState.Memorizing) {
        known += lines;
        if (snapshot.memorizedAt[id] > last) last = snapshot.memorizedAt[id];
      } else if (snapshot.reviewedAt[id] > 0) {
        // Not memorized: `reviewedAt` is the last try (see Task.retry).
        tried = true;
        if (snapshot.reviewedAt[id] > last) last = snapshot.reviewedAt[id];
      }
      if (!wanted && fresh(id)) wanted = true;
    }
    if (!wanted) continue;
    const share = total ? known / total : 0;
    if (!tried && share < BEGUN_SHARE) continue;
    if (known === 0 && !tried) continue;
    found.push({ n: s.n, last, share, rank: rank.get(s.n) ?? 0 });
  }
  return found.sort((a, b) => b.last - a.last || b.share - a.share || a.rank - b.rank).map((f) => f.n);
}

/**
 * The surahs in the order new lines take them after the goals (pins are goals
 * with no day, `pinGoals`): begun surahs, then the direction, with `later` ones
 * at the very end in the order pushed. Each once.
 */
export function steeredSurahs(direction: OrderKey, begun: readonly number[] = [], later: readonly number[] = []): readonly number[] {
  if (!begun.length && !later.length) return surahOrder(direction);
  const late = new Set(later);
  const placed = new Set<number>();
  const out: number[] = [];
  const put = (n: number) => {
    if (placed.has(n)) return;
    placed.add(n);
    out.push(n);
  };
  for (const n of begun) if (!late.has(n)) put(n);
  for (const n of surahOrder(direction)) if (!late.has(n)) put(n);
  for (const n of later) put(n);
  return out;
}
