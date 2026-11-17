/**
 * Reminders, the pure side: when the reciter means to recite, what each
 * reminder says, and which to schedule or cancel. `src/state/reminders.tsx`
 * hands the result to expo-notifications; nothing here touches the device.
 *
 * Local notifications only. A daily reminder at the chosen time on active days,
 * worded from today's plan, and none for a day whose tasks are all done. A
 * streak reminder later in the evening only while nothing is recited and a
 * streak is at stake. Scheduled as a rolling window of `WINDOW_DAYS`, well
 * under iOS's 64 pending, and rebuilt idempotently on every change.
 */
import type { Task } from '@/lib/plan';

/** A named part of the day. Not prayer times: nothing is computed from a location. */
export type DayPart = 'fajr' | 'midday' | 'evening' | 'other';
/** When the reciter means to recite: a part of the day and a clock time, minutes after local midnight. */
export type TimeOfDay = { part: DayPart; minutes: number };
/** Whether reminders are on, and the evening streak reminder with them. */
export type ReminderSettings = { on: boolean; streak: boolean };

export const DAY_PARTS: Record<DayPart, { label: string; minutes: number }> = {
  fajr: { label: 'After Fajr', minutes: 6 * 60 + 30 },
  midday: { label: 'Midday', minutes: 13 * 60 },
  evening: { label: 'Evening', minutes: 20 * 60 },
  other: { label: 'Another time', minutes: 18 * 60 },
};
export const PART_ORDER: DayPart[] = ['fajr', 'midday', 'evening', 'other'];

/** Reminders until the reciter turns them on: existing reciters were never asked. */
export const REMINDERS_OFF: ReminderSettings = { on: false, streak: true };

/** How many days ahead are scheduled: at most two a day, so far below iOS's 64. */
export const WINDOW_DAYS = 7;
/** The streak reminder: 9 pm, or two hours after the daily one if that is later, and never after 11 pm. */
export const STREAK_AT = 21 * 60;
export const STREAK_AFTER = 120;
export const STREAK_LATEST = 23 * 60;
/** Every reminder this app schedules has an id starting with this; anything else is left alone. */
export const REMINDER_PREFIX = 'reminder:';
/** Minutes are kept on a quarter hour. */
export const TIME_STEP = 15;
const DAY_MINUTES = 24 * 60;

const PARTS = new Set<string>(PART_ORDER);

/** A saved time of day, checked; null when there is none or it is unreadable. */
export function readTimeOfDay(value: unknown): TimeOfDay | null {
  if (!value || typeof value !== 'object') return null;
  const v = value as { part?: unknown; minutes?: unknown };
  if (typeof v.part !== 'string' || !PARTS.has(v.part)) return null;
  const part = v.part as DayPart;
  const minutes = typeof v.minutes === 'number' && Number.isFinite(v.minutes) ? Math.round(v.minutes) : DAY_PARTS[part].minutes;
  return { part, minutes: Math.min(DAY_MINUTES - 1, Math.max(0, minutes)) };
}

/** Saved reminder switches, checked: anything unreadable is off. */
export function readReminders(value: unknown): ReminderSettings {
  if (!value || typeof value !== 'object') return REMINDERS_OFF;
  const v = value as { on?: unknown; streak?: unknown };
  return { on: v.on === true, streak: v.streak !== false };
}

/** A time moved by `delta` minutes, kept on the quarter hour and within the day (it wraps). */
export function stepTime(minutes: number, delta: number): number {
  const snapped = Math.round(minutes / TIME_STEP) * TIME_STEP;
  return (((snapped + delta) % DAY_MINUTES) + DAY_MINUTES) % DAY_MINUTES;
}

/** "6:30 AM" or "18:30", as the device writes times. */
export function clockText(minutes: number, locale?: string): string {
  const at = new Date(2000, 0, 1, Math.floor(minutes / 60), minutes % 60);
  return at.toLocaleTimeString(locale, { hour: 'numeric', minute: '2-digit' });
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
const ayahsIn = (task: Task) => task.ranges.reduce((sum, r) => sum + r.end - r.start + 1, 0);

/** "a, b and c". */
function listed(items: string[]): string {
  if (items.length <= 1) return items.join('');
  return `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;
}

/**
 * What is still waiting today, in a few words: "Old review and 5 new ayahs · 20 min".
 * Null when everything is done (or skipped away): no reminder then.
 */
export function todayLine(tasks: Task[], reading: ReadingLeft | null = null): string | null {
  // An extra ("Do more") is optional: never a reason to remind. What "Today only" skipped is out of the plan already.
  const pending = tasks.filter((t) => !t.done && !t.extra);
  const toRead = reading && reading.minutes > 0 ? reading : null;
  if (!pending.length && !toRead) return null;
  const has = (kind: Task['kind']) => pending.some((t) => t.kind === kind);
  const items: string[] = [];
  if (has('old') && has('recent')) items.push('review');
  else if (has('old')) items.push('old review');
  else if (has('recent')) items.push('recent review');
  if (has('rescue')) items.push('a weak spot');
  const fresh = pending.find((t) => t.kind === 'new');
  if (fresh) {
    if (fresh.relearn) items.push('relearning');
    else if (fresh.part) items.push('part of a long ayah');
    else items.push(`${plural(ayahsIn(fresh), 'new ayah')}`);
  }
  // The khatm's portion still to read today: reading sits beside hifz, and is all a reading-only reciter has.
  if (toRead) items.push(items.length ? 'reading' : "today's reading");
  const words = listed(items);
  const minutes = Math.round(pending.reduce((sum, t) => sum + (t.minutes ?? 0), 0) + (toRead?.minutes ?? 0));
  const line = words.charAt(0).toUpperCase() + words.slice(1);
  return minutes > 0 ? `${line} · ${minutes} min` : line;
}

/** What is left of today's reading portion (the store's `reading`: `left` and its `minutes`), or null with none pending. */
export type ReadingLeft = { minutes: number };

export type Reminder = { id: string; at: number; title: string; body: string; kind: 'daily' | 'streak' };

export type ReminderInput = {
  now: number;
  /** Active days, Sunday first (`settings.days`). */
  days: boolean[];
  time: TimeOfDay;
  reminders: ReminderSettings;
  /** Today's plan as it stands. */
  today: Task[];
  /** Something was recited today. */
  recitedToday: boolean;
  /** The streak as the store shows it (today counts as not yet lost). */
  streak: number;
  /** The daily minutes, for the days ahead whose plan is not built yet. */
  minutes: number;
  /** What is left of today's reading portion; null or absent with no khatm, on a rest day or once read. */
  reading?: ReadingLeft | null;
  /** A reading-only reciter (`settings.hifz === false`) with a khatm going: the days ahead are worded for reading. */
  readingOnly?: boolean;
  /** Lighter days (lib/pause): true for a paused day (YYYY-MM-DD). Its reminder is worded for it, and it has no streak reminder. */
  paused?: (day: string) => boolean;
  /** The minutes a lighter day asks for (`pauseMinutes`). */
  lighterMinutes?: number;
};

/** "2026-11-16" for a local date. */
function dayId(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** The streak reminder's time for a daily time, or null when that would be too late in the evening. */
export function streakTime(daily: number): number | null {
  const at = Math.max(STREAK_AT, daily + STREAK_AFTER);
  return at > STREAK_LATEST ? null : at;
}

/**
 * Every reminder wanted from now over the window, in time order. Today's is
 * worded from today's plan, and left out when nothing in it is pending; later
 * days' from the daily minutes, since their plans are built on the day (each
 * reschedule rewords the next one).
 *
 * The streak reminder is planned only where the streak is known to be at
 * stake: today, while nothing is recited; tomorrow, when today keeps the
 * streak going (recited, or a rest day). Further ahead it is added on the
 * next reschedule, which every launch, foreground and midnight brings.
 */
export function planReminders(input: ReminderInput): Reminder[] {
  const { now, days, time, reminders, today, recitedToday, streak, minutes, reading = null, readingOnly = false, paused, lighterMinutes } = input;
  if (!reminders.on) return [];
  const out: Reminder[] = [];
  const base = new Date(now);
  const lateAt = streakTime(time.minutes);
  const todayActive = days[base.getDay()] ?? true;
  for (let d = 0; d < WINDOW_DAYS; d++) {
    const date = new Date(base.getFullYear(), base.getMonth(), base.getDate() + d);
    if (!(days[date.getDay()] ?? true)) continue;
    const id = dayId(date);
    const at = (m: number) => new Date(date.getFullYear(), date.getMonth(), date.getDate(), Math.floor(m / 60), m % 60).getTime();

    const dailyAt = at(time.minutes);
    if (dailyAt > now) {
      // Today's plan is built at launch and midnight: nothing pending (all done, or skipped) means no reminder.
      const lighter = !readingOnly && paused?.(id) === true;
      const line =
        d === 0 ? todayLine(today, reading) : readingOnly ? "Today's reading is ready" : lighter ? `A lighter day · ${lighterMinutes ?? minutes} min` : `Your plan is ready · ${minutes} min`;
      if (line) out.push({ id: `${REMINDER_PREFIX}daily:${id}`, at: dailyAt, kind: 'daily', title: lighter ? 'A lighter day' : 'Time to recite', body: line });
    }

    // A lighter day does not put the streak at stake: no streak reminder for it.
    if (!reminders.streak || lateAt === null || paused?.(id)) continue;
    const stake = d === 0 ? (recitedToday ? 0 : streak) : d === 1 ? (recitedToday || !todayActive ? streak : 0) : 0;
    const streakAt = at(lateAt);
    if (stake > 0 && streakAt > now) {
      out.push({
        id: `${REMINDER_PREFIX}streak:${id}`,
        at: streakAt,
        kind: 'streak',
        title: `Keep your ${stake}-day streak`,
        body: 'A few minutes today keeps it going.',
      });
    }
  }
  return out.sort((a, b) => a.at - b.at);
}

/** What makes two reminders the same: when, and what they say. */
export function signatureOf(r: Pick<Reminder, 'at' | 'title' | 'body'>): string {
  return `${r.at}|${r.title}|${r.body}`;
}

/**
 * From what is scheduled to what is wanted: cancel ours that are not wanted or
 * have changed, schedule what is missing or changed. Others' notifications
 * (no `REMINDER_PREFIX`) are never touched. Running it twice changes nothing.
 */
export function diffReminders(scheduled: { id: string; signature: string | null }[], wanted: Reminder[]): { cancel: string[]; schedule: Reminder[] } {
  const want = new Map(wanted.map((r) => [r.id, signatureOf(r)]));
  const ours = scheduled.filter((s) => s.id.startsWith(REMINDER_PREFIX));
  const count = new Map<string, number>();
  for (const s of ours) count.set(s.id, (count.get(s.id) ?? 0) + 1);
  const keep = new Set<string>();
  const cancel = new Set<string>();
  for (const s of ours) {
    // Cancelling goes by id, so a duplicated id is cancelled whole and scheduled again if wanted.
    if (count.get(s.id) === 1 && want.get(s.id) === s.signature) keep.add(s.id);
    else cancel.add(s.id);
  }
  return { cancel: [...cancel], schedule: wanted.filter((r) => !keep.has(r.id)) };
}
