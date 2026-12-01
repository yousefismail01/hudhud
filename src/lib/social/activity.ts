/**
 * The friends' activity feed (supabase/migrations/20261201110000_activity.sql): milestones the server noted from
 * shared summaries (a surah or juz completed, sections kept, a streak, a khatm) and reactions in fixed words. Pure:
 * reading, grouping and the words.
 *
 * Grouping (docs/COMMUNITY_SPEC.md, "group repetitive activity"): one person's milestones of one kind on one day are
 * one entry ("Maryam completed 3 surahs"); its reactions are those of its first milestone, which is the one reacted to.
 * Words celebrate; Noor is never a milestone; nothing here is a comparison between people.
 */
import { surahs } from '@/data/quran';
import { shiftDay, weekdayOf } from '@/lib/strength';

import { type Card, readCard } from './decode';

export const MILESTONE_KINDS = ['surah', 'juz', 'sections', 'streak', 'khatm'] as const;
export type MilestoneKind = (typeof MILESTONE_KINDS)[number];

/** The words of a reaction, in the order offered. Keys are the database's; change them together. */
export const REACTIONS = ['mashaallah', 'barakallah', 'keep_going'] as const;
export type Reaction = (typeof REACTIONS)[number];
export const REACTION_WORD: Record<Reaction, string> = { mashaallah: 'MashaAllah', barakallah: 'BarakAllah', keep_going: 'Keep going' };

export type Milestone = {
  id: number;
  profile: Card;
  mine: boolean;
  kind: MilestoneKind;
  value: number;
  day: string;
  reactions: Partial<Record<Reaction, number>>;
  myReaction: Reaction | null;
  /** On the viewer's own milestones: who reacted (their friends). Null on others'. */
  reactors: Card[] | null;
};

export type Feed = { sharing: boolean; feed: boolean; items: Milestone[] };

type Json = Record<string, unknown>;
const isObject = (v: unknown): v is Json => !!v && typeof v === 'object' && !Array.isArray(v);
const isDay = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);
const isKind = (v: unknown): v is MilestoneKind => typeof v === 'string' && (MILESTONE_KINDS as readonly string[]).includes(v);
const isReaction = (v: unknown): v is Reaction => typeof v === 'string' && (REACTIONS as readonly string[]).includes(v);
const whole = (v: unknown, max: number) => (typeof v === 'number' && Number.isInteger(v) && v >= 1 && v <= max ? v : null);
const MAX_VALUE: Record<MilestoneKind, number> = { surah: 114, juz: 30, sections: 556, streak: 20000, khatm: 10000 };

/** The server's `activity_feed`, field by field; anything malformed dropped. */
export function readFeed(v: unknown): Feed | null {
  if (!isObject(v)) return null;
  const items: Milestone[] = [];
  for (const item of Array.isArray(v.items) ? v.items : []) {
    if (!isObject(item) || !isKind(item.kind) || !isDay(item.day)) continue;
    const id = whole(item.id, Number.MAX_SAFE_INTEGER);
    const value = whole(item.value, MAX_VALUE[item.kind]);
    const profile = readCard(item.profile);
    if (id === null || value === null || !profile) continue;
    const reactions: Partial<Record<Reaction, number>> = {};
    if (isObject(item.reactions)) for (const [k, n] of Object.entries(item.reactions)) if (isReaction(k) && whole(n, 1_000_000)) reactions[k] = n as number;
    items.push({
      id,
      profile,
      mine: item.mine === true,
      kind: item.kind,
      value,
      day: item.day,
      reactions,
      myReaction: isReaction(item.my_reaction) ? item.my_reaction : null,
      reactors: Array.isArray(item.reactors) ? item.reactors.map(readCard).filter((c): c is Card => c !== null) : null,
    });
  }
  return { sharing: v.sharing === true, feed: v.feed !== false, items };
}

export type FeedEntry = Milestone & {
  /** Every value grouped into this entry (one for most), in order. */
  values: number[];
};

/** One entry per person, kind and day, newest first as the server sent them. */
export function groupFeed(items: Milestone[]): FeedEntry[] {
  const out: FeedEntry[] = [];
  const at = new Map<string, FeedEntry>();
  for (const item of items) {
    const key = `${item.profile.id}|${item.kind}|${item.day}`;
    const found = at.get(key);
    if (found) {
      found.values = [...found.values, item.value].sort((a, b) => a - b);
      continue;
    }
    const entry = { ...item, values: [item.value] };
    at.set(key, entry);
    out.push(entry);
  }
  return out;
}

const plural = (n: number, one: string, many: string) => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`;
const surahName = (n: number) => surahs[n - 1]?.en ?? `Surah ${n}`;

/** What happened, after the person's name: "completed Al-Falaq", "completed 3 surahs", "kept 50 sections", "reached a 30-day streak". */
export function milestoneWords(entry: Pick<FeedEntry, 'kind' | 'value' | 'values'>): string {
  const { kind, values } = entry;
  const many = values.length > 1;
  switch (kind) {
    case 'surah':
      return many ? (values.length === 2 ? `completed ${surahName(values[0])} and ${surahName(values[1])}` : `completed ${values.length} surahs`) : `completed ${surahName(values[0])}`;
    case 'juz':
      return many ? `completed Juz ${values.join(' and ')}` : `completed Juz ${values[0]}`;
    case 'sections':
      return `kept ${plural(Math.max(...values), 'section', 'sections')}`;
    case 'streak':
      return `reached a ${Math.max(...values).toLocaleString('en-US')}-day streak`;
    case 'khatm':
      return Math.max(...values) === 1 ? 'finished a khatm' : `finished khatm ${Math.max(...values).toLocaleString('en-US')}`;
  }
}

/** "Maryam completed Juz 30", "You kept 50 sections". */
export function entryLine(entry: FeedEntry, name: string): string {
  return `${entry.mine ? 'You' : name} ${milestoneWords(entry)}`;
}

const NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/** "Today", "Yesterday", a weekday within the week, else "N days ago". */
export function feedDay(day: string, today: string): string {
  if (day === today) return 'Today';
  if (day === shiftDay(today, -1)) return 'Yesterday';
  for (let back = 2; back <= 6; back++) if (day === shiftDay(today, -back)) return NAMES[weekdayOf(day)];
  for (let back = 7; back <= 60; back++) if (day === shiftDay(today, -back)) return `${back} days ago`;
  return day;
}

/** The milestone's symbol: a book for surahs, the juz grid, a check for sections, the flame, the open book. */
export const MILESTONE_SYMBOL: Record<MilestoneKind, 'book.closed.fill' | 'square.grid.3x3.fill' | 'checkmark.seal.fill' | 'flame.fill' | 'book.fill'> = {
  surah: 'book.closed.fill',
  juz: 'square.grid.3x3.fill',
  sections: 'checkmark.seal.fill',
  streak: 'flame.fill',
  khatm: 'book.fill',
};

/**
 * The entry after the viewer reacts (or takes it back with null): counts and their own reaction moved at once,
 * so the tap answers before the server does. Pure: a new entry, the old one untouched.
 */
export function withReaction<E extends Pick<Milestone, 'reactions' | 'myReaction'>>(entry: E, next: Reaction | null): E {
  const reactions = { ...entry.reactions };
  if (entry.myReaction) {
    const left = (reactions[entry.myReaction] ?? 1) - 1;
    if (left > 0) reactions[entry.myReaction] = left;
    else delete reactions[entry.myReaction];
  }
  if (next) reactions[next] = (reactions[next] ?? 0) + 1;
  return { ...entry, reactions, myReaction: next };
}

/** Why a reaction did not go through; null when it did. */
export function reactionRefusal(status: string): string | null {
  if (status === 'none') return 'That’s no longer there.';
  if (status === 'limited') return 'Too many today. Try tomorrow.';
  if (status === 'sharing_off') return 'Turn on sharing first.';
  if (status === 'bad') return 'Check and try again.';
  return null;
}
