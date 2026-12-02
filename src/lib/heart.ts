/**
 * By heart: material the reciter knows so well it needs no ordinary review
 * (Al-Fatihah, the surahs recited in every prayer). It is left out of the walk,
 * the recent block, rescue, pulled pieces and every minutes figure, and comes
 * up once a year as a check inside old review. It still counts as kept
 * everywhere, and is shown as solid: it never decays while by heart.
 *
 * Saved as JSON in the `by_heart` setting (no schema change), read tolerantly,
 * and carried on the agenda (`Agenda.byHeart`) so every plan, forecast and
 * outlook sees it. Pure; the store writes the results.
 *
 * - The unit is the passage (ruku'). Marking a surah marks each of its
 *   passages; only the ayahs memorized at the time are by heart.
 * - The check: each passage comes up BY_HEART_CHECK_DAYS after it was marked
 *   or last recited (a recitation is a check: the reciter recited it), nudged
 *   by up to BY_HEART_SPREAD_DAYS from its number so passages marked together
 *   do not all come up on one day.
 * - By itself (owner's decision, 2026-12-01): Al-Fatihah and every short surah
 *   known before the app are by heart without asking, as review of what is
 *   recited in every prayer asks for nothing (`autoHeart`). Each surah once
 *   only (`auto`): returned to review, by a rating or by hand, it stays there.
 *   Not while any of it is weak (known but rusty is reviewed), and Al-Fatihah
 *   learned in the app only FATIHA_SETTLE_DAYS after it was memorized.
 * - It holds while every ayah stays memorized and nothing has rated or set it
 *   below solid since it was marked: a Shaky or Forgot recitation (the check or
 *   any other) or an edit ends it, and it is back in ordinary review at the
 *   strength that rating gave. An edit, a Forgot or a Shaky on what was below
 *   firm leaves a strength under HEART_HOLD_FROM (`settleHeart`); a Shaky on
 *   firm material leaves 0.9 (lib/strength, owner's decision 2026-12-01), so
 *   the rating itself ends it: the recitation names what it rated below Solid
 *   (`Recitation.belowSolid`, `heartRated`, lib/forecast `withRecitation`).
 */
import { AYAH_LINES, type AyahRange, LINES_PER_PAGE, passageOfAyah, passageRange, surahOfAyah, surahRange, surahs, TOTAL_AYAHS, TOTAL_PASSAGES } from '@/data/quran';
import { parseJson } from '@/lib/json';
import { titleOf } from '@/lib/labels';
import type { Snapshot } from '@/lib/snapshot';
import { AyahState, calendarDaysBetween, dayKey, shiftDay } from '@/lib/strength';

export const BY_HEART_KEY = 'by_heart';
/** A by-heart passage comes up for its check once a year from when it was marked or last recited. */
export const BY_HEART_CHECK_DAYS = 365;
/** Each passage's check is moved by up to this many days either way, by a fixed amount from its number. */
export const BY_HEART_SPREAD_DAYS = 30;
/**
 * A recorded strength under this (Forgot gives 0.3, Shaky 0.6 below firm; Solid
 * never goes below 0.87) set after marking ends by heart. A Shaky on firm
 * material gives 0.9 and ends it by its rating instead (`heartRated`).
 */
export const HEART_HOLD_FROM = 0.75;
/** By-heart material is shown at its recorded strength, never decayed, and never under solid (0.9: `strengthNow` in lib/snapshot). */
/** A short surah is one passage that fits on one page of the Madinah print (Al-Fatihah and most of Juz 30). */
const SHORT_MAX_LINES = LINES_PER_PAGE + 0.05;
/** Chosen to begin with when by heart is offered (Today's first-week line, ui/heart-sheet), when memorized: Al-Fatihah and the last three surahs, recited in every prayer. */
export const HEART_PRESELECT = [1, 112, 113, 114] as const;
/**
 * The suggestion: a short surah held settled (every ayah at the top strength,
 * reached only by Solid recitations spaced 5 and then 14+ days apart) for this
 * many days running, and recited Solid again at least SUGGEST_RETESTED_DAYS after it settled.
 */
export const SUGGEST_SETTLED_DAYS = 180;
export const SUGGEST_RETESTED_DAYS = 30;
/** "Keep reviewing" keeps the suggestion away for that surah this long. */
export const SUGGEST_DECLINE_DAYS = 365;
const SETTLED_FROM = 0.99;

/** One passage known by heart: the ayahs memorized when it was marked, and when. */
export type HeartItem = { passage: number; ranges: AyahRange[]; at: number };

export type ByHeart = {
  items: HeartItem[];
  /** For the suggestion: the day each short surah was first seen wholly settled, kept while it stays so. */
  settledSince: Record<number, string>;
  /** Surahs whose suggestion was declined, and the day. */
  declined: Record<number, string>;
  /** Surahs made by heart by themselves or seen by heart (`autoHeart`), and the day: never made so by themselves again. */
  auto: Record<number, string>;
};

export const NO_HEART: ByHeart = { items: [], settledSince: {}, declined: {}, auto: {} };

/** Al-Fatihah learned in the app is by heart this many days after it was memorized (the recent review first). */
export const FATIHA_SETTLE_DAYS = 7;

export type HeartTarget = { unit: 'surah' | 'passage'; n: number };

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const isDay = (v: unknown): v is string => typeof v === 'string' && DAY.test(v);
const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

function readDays(v: unknown, max: number): Record<number, string> {
  const out: Record<number, string> = {};
  if (!isObject(v)) return out;
  for (const [key, day] of Object.entries(v)) {
    const n = Number(key);
    if (Number.isInteger(n) && n >= 1 && n <= max && isDay(day)) out[n] = day;
  }
  return out;
}

/** The saved setting. Every field is checked; anything malformed is dropped (an entry, not the whole). Never throws. */
export function readByHeart(text: string | null): ByHeart {
  const raw = parseJson<unknown>(text, null);
  if (!isObject(raw)) return NO_HEART;
  const items: HeartItem[] = [];
  for (const v of Array.isArray(raw.items) ? raw.items : []) {
    if (!isObject(v)) continue;
    const { passage, ranges, at } = v as { passage: unknown; ranges: unknown; at: unknown };
    if (!Number.isInteger(passage) || (passage as number) < 1 || (passage as number) > TOTAL_PASSAGES) continue;
    if (typeof at !== 'number' || !Number.isFinite(at) || at <= 0 || !Array.isArray(ranges)) continue;
    const own = passageRange(passage as number);
    // Ranges are kept only inside the passage itself.
    const kept = ranges.filter(
      (r): r is AyahRange => isObject(r) && Number.isInteger(r.start) && Number.isInteger(r.end) && (r.start as number) <= (r.end as number) && (r.start as number) >= own.start && (r.end as number) <= own.end,
    );
    if (!kept.length || items.some((i) => i.passage === passage)) continue;
    items.push({ passage: passage as number, ranges: kept.map(({ start, end }) => ({ start, end })), at });
  }
  items.sort((a, b) => a.passage - b.passage);
  return { items, settledSince: readDays(raw.settledSince, surahs.length), declined: readDays(raw.declined, surahs.length), auto: readDays(raw.auto, surahs.length) };
}

export const heartText = (h: ByHeart | undefined) => JSON.stringify(h ?? NO_HEART);

/** The ayahs by heart, or null when there are none. */
export function heartMask(h: ByHeart | undefined): Uint8Array | null {
  if (!h?.items.length) return null;
  const mask = new Uint8Array(TOTAL_AYAHS + 2);
  for (const item of h.items) for (const r of item.ranges) mask.fill(1, Math.max(1, r.start), Math.min(TOTAL_AYAHS, r.end) + 1);
  return mask;
}

/** A fixed whole number of days in [-BY_HEART_SPREAD_DAYS, BY_HEART_SPREAD_DAYS] for each passage, well scattered between neighbours. */
function spreadOf(passage: number): number {
  return Math.round((((passage * 7919) % 101) / 50 - 1) * BY_HEART_SPREAD_DAYS);
}

/** Its days between checks: a year, nudged by its number. */
export function checkIntervalOf(passage: number): number {
  return BY_HEART_CHECK_DAYS + spreadOf(passage);
}

const startOf = (key: string) => {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d).getTime();
};

/**
 * The day a by-heart passage comes up for its check: a year (nudged) after the
 * later of the day it was marked and its oldest recitation since. A check
 * recited in part leaves its oldest ayah where it was, so the rest stays due.
 */
export function checkDayOf(item: HeartItem, snapshot: Snapshot): string {
  let oldest = 0;
  for (const r of item.ranges) {
    for (let id = r.start; id <= r.end; id++) {
      const at = snapshot.reviewedAt[id];
      if (snapshot.state[id] === AyahState.Memorized && at && (!oldest || at < oldest)) oldest = at;
    }
  }
  const marked = dayKey(item.at);
  const base = oldest && dayKey(oldest) > marked ? dayKey(oldest) : marked;
  return shiftDay(base, checkIntervalOf(item.passage));
}

/** The ayahs a check still asks for: memorized, by heart, and not recited since it came due. */
export function checkIds(item: HeartItem, snapshot: Snapshot, dueDay: string): number[] {
  const since = startOf(dueDay);
  const out: number[] = [];
  for (const r of item.ranges) {
    for (let id = r.start; id <= r.end; id++) {
      if (snapshot.state[id] === AyahState.Memorized && snapshot.reviewedAt[id] < since) out.push(id);
    }
  }
  return out;
}

/** True while it is still by heart: every ayah memorized, and nothing since marking set it below solid. */
export function stillHeld(item: HeartItem, snapshot: Snapshot): boolean {
  for (const r of item.ranges) {
    for (let id = r.start; id <= r.end; id++) {
      if (snapshot.state[id] !== AyahState.Memorized) return false;
      if (snapshot.reviewedAt[id] > item.at && snapshot.strength[id] < HEART_HOLD_FROM) return false;
    }
  }
  return true;
}

/** True when a recitation rated some of this item's ayahs below Solid (`ranges`): it is by heart no longer. */
export function heartRated(item: HeartItem, ranges: readonly AyahRange[]): boolean {
  return item.ranges.some((a) => ranges.some((b) => a.start <= b.end && b.start <= a.end));
}

/** A surah that is one passage and fits on one page. */
export function isShortSurah(n: number): boolean {
  const { start, end } = surahRange(n);
  if (passageOfAyah(start) !== passageOfAyah(end)) return false;
  let lines = 0;
  for (let id = start; id <= end; id++) lines += AYAH_LINES[id];
  return lines <= SHORT_MAX_LINES;
}

export const SHORT_SURAHS: readonly number[] = surahs.map((s) => s.n).filter(isShortSurah);

const wholly = (snapshot: Snapshot, n: number, test: (id: number) => boolean) => {
  const { start, end } = surahRange(n);
  for (let id = start; id <= end; id++) if (snapshot.state[id] !== AyahState.Memorized || !test(id)) return false;
  return true;
};

/**
 * What by heart can be offered for: the short surahs fully memorized (not marked
 * forgotten), in mushaf order. Empty means nothing is offered.
 */
export function heartChoices(snapshot: Snapshot): number[] {
  return SHORT_SURAHS.filter((n) => wholly(snapshot, n, () => true));
}

/**
 * The short surahs known before the app (marked in setup or by hand, so never
 * learned here: `memorizedAt` 0): what Today's first-week line offers by heart.
 * A surah learned in the app this week is new, not known by heart.
 */
export function heartKnownBefore(snapshot: Snapshot): number[] {
  return SHORT_SURAHS.filter((n) => wholly(snapshot, n, (id) => snapshot.memorizedAt[id] === 0));
}

/** Passages of a target that have anything memorized. */
function passagesOf({ unit, n }: HeartTarget): number[] {
  const range = unit === 'surah' ? (n >= 1 && n <= surahs.length ? surahRange(n) : null) : n >= 1 && n <= TOTAL_PASSAGES ? passageRange(n) : null;
  if (!range || !Number.isInteger(n)) return [];
  const out: number[] = [];
  for (let p = passageOfAyah(range.start); p <= passageOfAyah(range.end); p++) out.push(p);
  return out;
}

/** The memorized ayahs of a passage, as ranges. */
function memorizedRanges(snapshot: Snapshot, passage: number): AyahRange[] {
  const { start, end } = passageRange(passage);
  const out: AyahRange[] = [];
  for (let id = start; id <= end; id++) {
    if (snapshot.state[id] !== AyahState.Memorized) continue;
    const last = out[out.length - 1];
    if (last && last.end === id - 1) last.end = id;
    else out.push({ start: id, end: id });
  }
  return out;
}

/**
 * Marks a surah or passage by heart: each of its passages, with the ayahs
 * memorized now (marking again refreshes it). Null when nothing in it is memorized.
 */
export function markHeart(h: ByHeart | undefined, target: HeartTarget, snapshot: Snapshot, now: number): ByHeart | null {
  const base = h ?? NO_HEART;
  const added: HeartItem[] = [];
  for (const passage of passagesOf(target)) {
    const ranges = memorizedRanges(snapshot, passage);
    if (ranges.length) added.push({ passage, ranges, at: now });
  }
  if (!added.length) return null;
  const taken = new Set(added.map((i) => i.passage));
  const items = [...base.items.filter((i) => !taken.has(i.passage)), ...added].sort((a, b) => a.passage - b.passage);
  return { ...base, items };
}

/** Returns passages to ordinary review. Null when none of them was by heart. */
export function unmarkHeart(h: ByHeart | undefined, passages: number[]): ByHeart | null {
  if (!h) return null;
  const drop = new Set(passages);
  const items = h.items.filter((i) => !drop.has(i.passage));
  return items.length === h.items.length ? null : { ...h, items };
}

/** "Keep reviewing": the suggestion for this surah stays away SUGGEST_DECLINE_DAYS. */
export function declineHeart(h: ByHeart | undefined, surah: number, now: number): ByHeart {
  const base = h ?? NO_HEART;
  return { ...base, declined: { ...base.declined, [surah]: dayKey(now) } };
}

/**
 * The surahs by heart by themselves now: Al-Fatihah, and the short surahs known
 * before the app (`heartKnownBefore`), wholly memorized and none of it weak; not
 * by heart already, never made so by themselves before, not declined.
 */
export function autoHeartSurahs(h: ByHeart, snapshot: Snapshot, now: number): number[] {
  const known = new Set(heartKnownBefore(snapshot));
  const fatiha = wholly(snapshot, 1, (id) => snapshot.memorizedAt[id] === 0 || calendarDaysBetween(snapshot.memorizedAt[id], now) >= FATIHA_SETTLE_DAYS);
  if (fatiha) known.add(1);
  return [...known]
    .filter((n) => !h.auto[n] && !h.declined[n] && !surahByHeart(h, n) && wholly(snapshot, n, (id) => snapshot.strength[id] >= HEART_HOLD_FROM))
    .sort((a, b) => a - b);
}

/**
 * By heart by itself, as the store plans a day (after `settleAgenda`): every
 * surah by heart now is recorded in `auto` (so, once it leaves by a rating or by
 * hand, it is never made by heart again by itself), then `autoHeartSurahs` are
 * marked and recorded. Null when nothing changed; `added` the surahs marked.
 */
export function autoHeart(h: ByHeart | undefined, snapshot: Snapshot, now: number): { heart: ByHeart; added: number[] } | null {
  const base = h ?? NO_HEART;
  const today = dayKey(now);
  const seen = base.items.map((i) => surahOfAyah(i.ranges[0].start).n).filter((n) => !base.auto[n]);
  let heart: ByHeart = seen.length ? { ...base, auto: { ...base.auto, ...Object.fromEntries(seen.map((n) => [n, today])) } } : base;
  const added = autoHeartSurahs(heart, snapshot, now);
  for (const n of added) heart = markHeart(heart, { unit: 'surah', n }, snapshot, now) ?? heart;
  if (added.length) heart = { ...heart, auto: { ...heart.auto, ...Object.fromEntries(added.map((n) => [n, today])) } };
  return heart === base ? null : { heart, added };
}

const sameDays = (a: Record<number, string>, b: Record<number, string>) => JSON.stringify(a) === JSON.stringify(b);

/**
 * By heart as it stands on the day of `now`: passages no longer held (see
 * `stillHeld`) leave it, each short surah's settled clock is started or
 * cleared, and declines older than SUGGEST_DECLINE_DAYS are forgotten.
 * Returns the same object when nothing changed, and the passages that left.
 */
export function settleHeart(h: ByHeart, snapshot: Snapshot, now: number): { heart: ByHeart; left: HeartItem[] } {
  const today = dayKey(now);
  const left = h.items.filter((i) => !stillHeld(i, snapshot));
  const settledSince: Record<number, string> = {};
  for (const n of SHORT_SURAHS) {
    if (wholly(snapshot, n, (id) => snapshot.strength[id] >= SETTLED_FROM)) settledSince[n] = h.settledSince[n] ?? today;
  }
  const floor = shiftDay(today, -SUGGEST_DECLINE_DAYS);
  const declined: Record<number, string> = {};
  for (const [n, day] of Object.entries(h.declined)) if (day > floor) declined[Number(n)] = day;
  if (!left.length && sameDays(settledSince, h.settledSince) && sameDays(declined, h.declined)) return { heart: h, left };
  return { heart: { ...h, items: left.length ? h.items.filter((i) => !left.includes(i)) : h.items, settledSince, declined }, left };
}

/** By heart for the whole of a surah's passages. */
const surahByHeart = (h: ByHeart, n: number) => {
  const { start, end } = surahRange(n);
  return h.items.some((i) => passageOfAyah(start) <= i.passage && i.passage <= passageOfAyah(end));
};

export type HeartSuggestion = { surah: number; title: string; /** Whole months it has been settled. */ months: number };

/**
 * One short surah to offer by heart, or null: fully memorized; every ayah
 * settled for SUGGEST_SETTLED_DAYS running (no Shaky or Forgot since, which
 * would have reset it); recited Solid again SUGGEST_RETESTED_DAYS or more after it
 * settled; nothing of it by heart; not declined within SUGGEST_DECLINE_DAYS.
 * The one settled longest first.
 */
export function heartSuggestion(h: ByHeart | undefined, snapshot: Snapshot, now: number): HeartSuggestion | null {
  if (!h) return null;
  const today = dayKey(now);
  let best: { n: number; since: string } | null = null;
  for (const n of SHORT_SURAHS) {
    const since = h.settledSince[n];
    if (!since || calendarDaysBetween(startOf(since), now) < SUGGEST_SETTLED_DAYS) continue;
    if (h.declined[n] && h.declined[n] > shiftDay(today, -SUGGEST_DECLINE_DAYS)) continue;
    if (surahByHeart(h, n)) continue;
    const retested = shiftDay(since, SUGGEST_RETESTED_DAYS);
    if (!wholly(snapshot, n, (id) => snapshot.strength[id] >= SETTLED_FROM && snapshot.reviewedAt[id] >= startOf(retested))) continue;
    if (!best || since < best.since) best = { n, since };
  }
  if (!best) return null;
  return { surah: best.n, title: surahs[best.n - 1].en, months: Math.floor(calendarDaysBetween(startOf(best.since), now) / 30) };
}

export type HeartView = {
  /** Its passages, to return them to review together. */
  passages: number[];
  /** "Al-Ikhlas", "Al-Baqarah 255–257". */
  title: string;
  /** The soonest check among its passages (YYYY-MM-DD), and the start of that day. */
  checkDay: string;
  checkAt: number;
};

/** What is by heart, for a list: neighbouring passages of one surah as one row, in mushaf order. */
export function heartViews(h: ByHeart | undefined, snapshot: Snapshot): HeartView[] {
  const out: (HeartView & { surah: number; start: number; end: number })[] = [];
  for (const item of h?.items ?? []) {
    const day = checkDayOf(item, snapshot);
    const surah = surahOfAyah(item.ranges[0].start).n;
    const start = item.ranges[0].start;
    const end = item.ranges[item.ranges.length - 1].end;
    const last = out[out.length - 1];
    if (last && last.surah === surah && last.passages[last.passages.length - 1] === item.passage - 1 && last.end + 1 === start) {
      last.passages.push(item.passage);
      last.end = end;
      last.title = titleOf({ start: last.start, end });
      if (day < last.checkDay) {
        last.checkDay = day;
        last.checkAt = startOf(day);
      }
      continue;
    }
    out.push({ passages: [item.passage], title: titleOf({ start, end }), checkDay: day, checkAt: startOf(day), surah, start, end });
  }
  return out.sort((a, b) => heartRank(a.surah) - heartRank(b.surah)).map(({ passages, title, checkDay, checkAt }) => ({ passages, title, checkDay, checkAt }));
}

/**
 * The order surahs known by heart are listed in (the offer and the Settings list): Al-Fatihah first, as
 * it is recited in every prayer, then from An-Nas backwards, as Juz 'Amma is learned.
 */
export function heartRank(surah: number): number {
  return surah === 1 ? 0 : 115 - surah;
}

/** Surah numbers in `heartRank` order. */
export const inHeartOrder = (surahs: readonly number[]): number[] => [...surahs].sort((a, b) => heartRank(a) - heartRank(b));

/** Passages by heart, as a set. */
export function heartPassages(h: ByHeart | undefined): Set<number> {
  return new Set((h?.items ?? []).map((i) => i.passage));
}
