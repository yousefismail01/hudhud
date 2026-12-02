/**
 * The days ahead in words and layers, for the bars of minutes (ui/week-chart: Week ahead, and Today's section):
 * a day's name, what its minutes are made of by kind of work, the kinds a week has, and what VoiceOver says of
 * a day. Pure; tests beside it. Relearning is drawn with rescue (coral), never as new work (gold).
 */
import type { ForecastDay } from '@/lib/forecast';
import type { ReadingDay } from '@/lib/khatm';
import { WEEKDAY_NAMES } from '@/lib/shown';
import { weekdayOf } from '@/lib/strength';

/** A day's short name under its bar: "Wed". */
export const dayShort = (key: string) => WEEKDAY_NAMES[weekdayOf(key)].slice(0, 3);

/** "Today", "Tomorrow", then the weekday. */
export const dayName = (index: number, key: string) => (index === 0 ? 'Today' : index === 1 ? 'Tomorrow' : WEEKDAY_NAMES[weekdayOf(key)]);

/** Each kind's share of a day: hifz by task kind (relearning as rescue's coral, never new's gold), then reading. */
export type Layer = { key: string; label: string; tone: 'blue' | 'emerald' | 'gold' | 'coral' | 'violet'; minutes: number };
const LAYERS: Omit<Layer, 'minutes'>[] = [
  { key: 'old', label: 'Old', tone: 'blue' },
  { key: 'recent', label: 'Recent', tone: 'emerald' },
  { key: 'new', label: 'New', tone: 'gold' },
  { key: 'rescue', label: 'Rescue', tone: 'coral' },
  { key: 'read', label: 'Reading', tone: 'violet' },
];

/** A day's layers, top of the bar first: reading, then repair, new, recent, old at the foot. */
export function stackOf(d: Pick<ForecastDay, 'tasks'>, read: Pick<ReadingDay, 'minutes'> | null): Layer[] {
  const by = new Map<string, number>();
  for (const t of d.tasks) {
    const key = t.kind === 'new' && t.relearn ? 'rescue' : t.kind;
    by.set(key, (by.get(key) ?? 0) + Math.max(0, t.minutes ?? 0));
  }
  if (read) by.set('read', read.minutes);
  return [...LAYERS].reverse().filter((l) => (by.get(l.key) ?? 0) > 0).map((l) => ({ ...l, minutes: by.get(l.key)! }));
}

/** The kinds the days have, in the legend's order. */
export function legendOf(days: readonly Pick<ForecastDay, 'tasks'>[], reads: readonly (ReadingDay | null | undefined)[] = []): Layer[] {
  const seen = new Set(days.flatMap((d, i) => stackOf(d, reads[i]?.range ? reads[i]! : null).map((l) => l.key)));
  return LAYERS.filter((l) => seen.has(l.key)).map((l) => ({ ...l, minutes: 0 }));
}

/** A day's minutes with its reading, and whether the day has anything in it. */
export const readOf = (reads: readonly (ReadingDay | null | undefined)[], i: number) => (reads[i]?.range ? reads[i]! : null);
export const dayMinutes = (days: readonly ForecastDay[], reads: readonly (ReadingDay | null | undefined)[], i: number) => days[i].minutes + (readOf(reads, i)?.minutes ?? 0);

/** What VoiceOver says of a day: its name, and its minutes or that it is a rest day. */
export function daySaid(days: readonly ForecastDay[], reads: readonly (ReadingDay | null | undefined)[], i: number): string {
  const d = days[i];
  const read = readOf(reads, i);
  const what = d.rest && !read ? 'rest day' : d.tasks.length === 0 && !read ? 'nothing planned' : `${Math.round(dayMinutes(days, reads, i))} minutes`;
  return `${dayName(i, d.day)}, ${what}${d.lighter && !d.rest ? ', lighter day' : ''}`;
}

/**
 * One line under the week's bars, only when the forecast has something to say that the bars do not make plain:
 * how many of the days run past the minutes set for a day. The minutes are for memorizing and reviewing, so
 * reading is left out of the comparison (and the line says so when the bars include it); a lighter day is the
 * reciter's own smaller day and is not counted. Null when every day fits: the bars under the line say that.
 */
export function weekInsight(days: readonly Pick<ForecastDay, 'minutes' | 'rest' | 'lighter'>[], minutes: number, reading = false): string | null {
  // A minute over is the plan's own rounding, not a day that runs over.
  const over = days.filter((d) => !d.rest && !d.lighter && Math.round(d.minutes) > minutes + 1).length;
  if (over === 0) return null;
  const which = over === days.length ? 'Every day is' : over === 1 ? '1 day is' : `${over} days are`;
  return `${which} above your ${minutes} min${reading ? ', without reading' : ''}`;
}
