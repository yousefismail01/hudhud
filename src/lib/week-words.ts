/**
 * The days ahead in words and layers, for the bars of minutes (ui/week-chart: Week ahead, and Today's section):
 * a day's name, what its minutes are made of by kind of work, the kinds a week has, and what VoiceOver says of
 * a day. Pure; tests beside it. Relearning is drawn with rescue (coral), never as new work (gold).
 */
import type { ForecastDay } from '@/lib/forecast';
import type { ReadingDay } from '@/lib/khatm';
import { WEEKDAY_NAMES } from '@/lib/shown';
import { weekdayOf } from '@/lib/strength';
import { counted } from '@/lib/labels';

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
  // The plan's own tasks: an extra the reciter added (Do more, Recite now, a logged session) is not planned work.
  for (const t of d.tasks) {
    if (t.extra) continue;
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
/**
 * A day's planned minutes: the plan's own tasks (done or not; extras are not planned, audit 2026-12-02: a Do more
 * pushed today's bar over the line while the line under it said nothing) and its reading.
 */
export const dayMinutes = (days: readonly ForecastDay[], reads: readonly (ReadingDay | null | undefined)[], i: number) => hifzMinutesOf(days[i]) + (readOf(reads, i)?.minutes ?? 0);

/**
 * Minutes rounded so the parts add up to their rounded total (largest remainder): 5.4 and 0.6 are 5 and 1 of 6,
 * never 5 and 1 of 5. A part can come out 0 beside a larger one (said "under a minute").
 */
export function wholeParts(values: readonly number[]): number[] {
  const clean = values.map((v) => (Number.isFinite(v) ? Math.max(0, v) : 0));
  const total = Math.round(clean.reduce((sum, v) => sum + v, 0));
  const out = clean.map(Math.floor);
  let left = total - out.reduce((sum, v) => sum + v, 0);
  const order = clean.map((v, k) => ({ k, rest: v - Math.floor(v) })).sort((x, y) => y.rest - x.rest || x.k - y.k);
  for (const { k } of order) {
    if (left <= 0) break;
    out[k]++;
    left--;
  }
  return out;
}

/** What VoiceOver says of a day: its name, and its minutes or that it is a rest day. */
export function daySaid(days: readonly ForecastDay[], reads: readonly (ReadingDay | null | undefined)[], i: number): string {
  const d = days[i];
  const read = readOf(reads, i);
  const layers = stackOf(d, read);
  const top = [...layers].reverse();
  // The parts add up to the minutes said (and drawn over the bar): rounded together, never each on its own.
  const whole = wholeParts(top.map((l) => l.minutes));
  const total = whole.reduce((sum, n) => sum + n, 0);
  const what =
    d.rest && !read ? 'rest day' : layers.length === 0 ? 'nothing planned' : `${counted(total, 'minute')}, ${top.map((l, k) => `${l.label.toLowerCase()} ${whole[k] > 0 ? whole[k] : 'under a minute'}`).join(', ')}`;
  return `${dayName(i, d.day)}, ${what}${d.lighter && !d.rest ? ', lighter day' : ''}`;
}

/** A day's minutes as its row says them at large text, where the bars give way to words: "12 min", "Rest day". */
export function dayRowWord(days: readonly ForecastDay[], reads: readonly (ReadingDay | null | undefined)[], i: number): string {
  const d = days[i];
  const read = readOf(reads, i);
  if (d.rest && !read) return 'Rest day';
  if (stackOf(d, read).length === 0) return 'Nothing planned';
  return `${wholeParts(stackOf(d, read).map((l) => l.minutes)).reduce((sum, n) => sum + n, 0)} min`;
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

// ---------------------------------------------------------------- the week's load (Today's card, the Week ahead page)

/** A day's hifz minutes as judged against the minutes set: the plan's own tasks (an extra the reciter added is not the plan running over). */
export const hifzMinutesOf = (d: Pick<ForecastDay, 'tasks'>): number => d.tasks.filter((t) => !t.extra).reduce((sum, t) => sum + Math.max(0, t.minutes ?? 0), 0);

/** A day over the minutes set: hifz only (reading has its own pace), never a rest or lighter day, a minute over is rounding. */
export const runsOver = (d: Pick<ForecastDay, 'tasks' | 'rest' | 'lighter'>, budget: number): boolean => !d.rest && !d.lighter && Math.round(hifzMinutesOf(d)) > budget + 1;

export type WeekLoad = {
  /** Days with something to do (not rest days, not empty). */
  workDays: number;
  /** Average estimated hifz minutes over those days; null with none. */
  average: number | null;
  /** Average estimated reading minutes over the days with reading; null with none. */
  reading: number | null;
  /** The next day with work after today (tomorrow, or the next set day): its index, hifz and reading minutes. */
  next: { index: number; hifz: number; reading: number } | null;
  /** Days whose hifz minutes run over the minutes set (`runsOver`), by index. */
  over: number[];
  /** The heaviest day by hifz minutes when it stands out (at least HEAVY_SHARE of the average and HEAVY_MINUTES above it); null otherwise. */
  heavy: number | null;
};

/** A day stands out as heavy at this share of the week's average and at least HEAVY_MINUTES above it. */
const HEAVY_SHARE = 1.5;
const HEAVY_MINUTES = 10;

/** The week's estimated load from the forecast (and each day's reading): what Today's card and the Week ahead page say. */
export function weekLoad(days: readonly ForecastDay[], reads: readonly (ReadingDay | null | undefined)[], budget: number): WeekLoad {
  const work = days.map((d, i) => ({ i, hifz: d.rest ? 0 : hifzMinutesOf(d), read: readOf(reads, i)?.minutes ?? 0 })).filter((d) => !days[d.i].rest && (d.hifz > 0 || d.read > 0));
  const hifzDays = work.filter((d) => d.hifz > 0);
  const readDays = work.filter((d) => d.read > 0);
  const average = hifzDays.length ? hifzDays.reduce((s, d) => s + d.hifz, 0) / hifzDays.length : null;
  const reading = readDays.length ? readDays.reduce((s, d) => s + d.read, 0) / readDays.length : null;
  const next = work.find((d) => d.i > 0) ?? null;
  const over = days.map((d, i) => (runsOver(d, budget) ? i : -1)).filter((i) => i >= 0);
  let heavy: number | null = null;
  if (average !== null && hifzDays.length >= 3) {
    const top = hifzDays.reduce((a, b) => (b.hifz > a.hifz ? b : a));
    if (top.hifz >= average * HEAVY_SHARE && top.hifz - average >= HEAVY_MINUTES) heavy = top.i;
  }
  return { workDays: work.length, average, reading, next: next && { index: next.i, hifz: next.hifz, reading: next.read }, over, heavy };
}

/** "Wed 2": a day's short name and date under its bar. */
export const dayDate = (key: string) => `${dayShort(key)} ${Number(key.slice(8))}`;

/** What most of a day's hifz minutes are: the largest kind, said in words ("old review"). */
const KIND_WORDS: Record<string, string> = { old: 'old review', recent: 'recent review', new: 'new lines', rescue: 'rescue' };
export function mostOf(d: Pick<ForecastDay, 'tasks'>): string | null {
  const top = stackOf({ tasks: d.tasks.filter((t) => !t.extra) }, null).reduce<Layer | null>((a, b) => (!a || b.minutes > a.minutes ? b : a), null);
  return top ? KIND_WORDS[top.key] ?? null : null;
}

/** A note about the week ahead: what it says, its colour, and what it opens (Your plan's minutes, or Goals). */
export type WorkNote = { key: string; text: string; tone: 'coral' | 'sand' | 'gold'; opens: 'minutes' | 'goals' | null };

/**
 * What the Week ahead page points out, only when the forecast has it (owner, 2026-12-02: no warnings for a week that
 * fits): days over the minutes set and what most of them is; a day that stands out as heavy; rescue coming up; new
 * lines that serve a dated goal (`goalNames[i]`: the goals day i's new lines serve, from lib/goals `goalsServed`).
 * Each says its cause from the forecast's own tasks; none changes the plan. Nothing for a reader doing no hifz.
 */
export function workloadNotes(days: readonly ForecastDay[], reads: readonly (ReadingDay | null | undefined)[], budget: number, goalNames: readonly (readonly string[])[] = []): WorkNote[] {
  const load = weekLoad(days, reads, budget);
  const out: WorkNote[] = [];
  if (load.over.length === 1) {
    const i = load.over[0];
    const extra = Math.round(hifzMinutesOf(days[i])) - budget;
    const most = mostOf(days[i]);
    out.push({ key: 'over', tone: 'coral', opens: 'minutes', text: `${dayName(i, days[i].day)} runs ${extra} min over your ${budget} min${most ? `, mostly ${most}` : ''}.` });
  } else if (load.over.length > 1) {
    const kinds = load.over.map((i) => mostOf(days[i])).filter(Boolean);
    const most = kinds.length && kinds.every((k) => k === kinds[0]) ? kinds[0] : null;
    const which = load.over.length === days.length ? 'Every day runs' : `${load.over.length} days run`;
    out.push({ key: 'over', tone: 'coral', opens: 'minutes', text: `${which} over your ${budget} min${most ? `, mostly ${most}` : ''}.` });
  }
  if (load.heavy !== null && !load.over.includes(load.heavy)) {
    const d = days[load.heavy];
    const most = mostOf(d);
    out.push({ key: 'heavy', tone: 'sand', opens: null, text: `${dayName(load.heavy, d.day)} is the heaviest day, about ${Math.round(hifzMinutesOf(d))} min${most ? ` with ${most}` : ''}.` });
  }
  const rescueDays = days.map((d, i) => (d.tasks.some((t) => !t.done && (t.kind === 'rescue' || (t.kind === 'new' && t.relearn))) ? i : -1)).filter((i) => i >= 0);
  if (rescueDays.length) {
    const when = rescueDays.length === 1 ? dayName(rescueDays[0], days[rescueDays[0]].day) : `${rescueDays.length} days`;
    out.push({ key: 'rescue', tone: 'coral', opens: null, text: rescueDays.length === 1 ? `${when}: lines that slipped are repaired first.` : `On ${when}, lines that slipped are repaired first.` });
  }
  const goals = [...new Set(goalNames.flat())];
  if (goals.length) {
    const list = goals.length <= 2 ? goals.join(' and ') : `${goals.slice(0, 2).join(', ')} and ${goals.length - 2} more`;
    out.push({ key: 'goals', tone: 'gold', opens: 'goals', text: `New lines this week are for ${list}.` });
  }
  return out;
}
