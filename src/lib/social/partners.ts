/**
 * Accountability partners (supabase/migrations/20261201100000_partners.sql): two friends who keep each other going.
 * Each sets their own aim (days a week, 1–7) and sees the other's aim, which of the last seven days the other recited
 * (only when they show their streak to friends: otherwise absent, never "none"), and the latest word of
 * encouragement each way. Encouragement is one of `CHEERS`, never text. Pure: reading, the week, and the words.
 *
 * Tone (docs/COMMUNITY_SPEC.md): nothing here says a partner fell short. A week reads as days recited "of" an aim
 * the person chose; meeting it is celebrated, not meeting it is simply not said.
 */
import { shiftDay, weekdayOf } from '@/lib/strength';

import { type Card, type RequestEntry, readCard, readRequest } from './decode';

/** The most partners anyone has (the database's check). */
export const MAX_PARTNERS = 3;
/** The aim when a partnership begins (the database's default). */
export const DEFAULT_AIM = 5;

/** The words of encouragement, in the order offered. Keys are the database's; change them together. */
export const CHEERS = ['keep_going', 'mashaallah', 'dua', 'together'] as const;
export type Cheer = (typeof CHEERS)[number];

/** How each is offered (a button) and how it arrives ("Maryam: Keep going!"). */
export const CHEER_WORD: Record<Cheer, string> = {
  keep_going: 'Keep going',
  mashaallah: 'MashaAllah',
  dua: 'Making du’a for you',
  together: 'We’ve got this',
};

export type Sent = { kind: Cheer; day: string };

export type Partner = {
  profile: Card;
  since: string | null;
  /** The viewer's own aim with this partner, days a week. */
  myAim: number;
  theirAim: number;
  /** The days of the last seven the viewer recited; null while the viewer is not sharing. */
  myWeek: string[] | null;
  /** The days the partner recited; null when they keep their days private (or the viewer is not sharing). */
  theirWeek: string[] | null;
  /** The partner's latest encouragement in the last week, and the viewer's. */
  fromThem: Sent | null;
  fromMe: Sent | null;
};

export type PartnersView = {
  sharing: boolean;
  /** The day the server counted the week to (the viewer's day, unless it was too far from the server's). */
  today: string;
  partners: Partner[];
  incoming: RequestEntry[];
  outgoing: RequestEntry[];
};

type Json = Record<string, unknown>;
const isObject = (v: unknown): v is Json => !!v && typeof v === 'object' && !Array.isArray(v);
const isDay = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);
const aimOf = (v: unknown) => (typeof v === 'number' && Number.isInteger(v) && v >= 1 && v <= 7 ? v : DEFAULT_AIM);
const isCheer = (v: unknown): v is Cheer => typeof v === 'string' && (CHEERS as readonly string[]).includes(v);

function weekOf(v: unknown, today: string): string[] | null {
  if (!Array.isArray(v)) return null;
  const first = shiftDay(today, -6);
  return [...new Set(v.filter(isDay).filter((d) => d >= first && d <= today))].sort();
}

function sentOf(v: unknown): Sent | null {
  return isObject(v) && isCheer(v.kind) && isDay(v.day) ? { kind: v.kind, day: v.day } : null;
}

function list<T>(v: unknown, read: (item: unknown) => T | null): T[] {
  return Array.isArray(v) ? v.map(read).filter((x): x is T => x !== null) : [];
}

/** The server's `partners_view`, field by field; malformed partners are dropped. */
export function readPartnersView(v: unknown, fallbackToday: string): PartnersView | null {
  if (!isObject(v)) return null;
  const today = isDay(v.today) ? v.today : fallbackToday;
  return {
    sharing: v.sharing === true,
    today,
    partners: list(v.partners, (item) => {
      if (!isObject(item)) return null;
      const profile = readCard(item.profile);
      if (!profile) return null;
      return {
        profile,
        since: isDay(item.since) ? item.since : null,
        myAim: aimOf(item.my_days),
        theirAim: aimOf(item.their_days),
        myWeek: weekOf(item.my_week, today),
        theirWeek: weekOf(item.their_week, today),
        fromThem: sentOf(item.from_them),
        fromMe: sentOf(item.from_me),
      };
    }),
    incoming: list(v.incoming, readRequest),
    outgoing: list(v.outgoing, readRequest),
  };
}

// ---------------------------------------------------------------- the week

const LETTERS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];
const NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export type WeekCell = {
  day: string;
  /** One letter for the day ("M"), and its name for VoiceOver. */
  letter: string;
  name: string;
  today: boolean;
  me: boolean;
  /** Null when the partner keeps their days private. */
  them: boolean | null;
};

/** The seven days ending today, oldest first, each marked for both. */
export function sharedWeek(partner: Pick<Partner, 'myWeek' | 'theirWeek'>, today: string): WeekCell[] {
  const mine = new Set(partner.myWeek ?? []);
  const theirs = partner.theirWeek ? new Set(partner.theirWeek) : null;
  return Array.from({ length: 7 }, (_, i) => {
    const day = shiftDay(today, i - 6);
    const w = weekdayOf(day);
    return { day, letter: LETTERS[w], name: NAMES[w], today: i === 6, me: mine.has(day), them: theirs ? theirs.has(day) : null };
  });
}

export type Standing = { days: number; aim: number; met: boolean };

/** Days recited of the last seven against an aim; null when the days are not known. */
export function standingOf(week: string[] | null, aim: number): Standing | null {
  if (!week) return null;
  return { days: week.length, aim, met: week.length >= aim };
}

/** "3 of 5 days"; before any day, just the aim ("Aim: 5 days a week"). Never "missed", "behind" or a bare zero. */
export function standingWord(standing: Standing | null): string | null {
  if (!standing) return null;
  if (standing.days === 0) return `Aim: ${aimWord(standing.aim).toLowerCase()}`;
  return `${standing.days} of ${standing.aim} ${standing.aim === 1 ? 'day' : 'days'}`;
}

/** The line that celebrates, only when there is something to celebrate; null otherwise (never a shortfall). */
export function togetherLine(partner: Partner, today: string): string | null {
  const me = standingOf(partner.myWeek, partner.myAim);
  const them = standingOf(partner.theirWeek, partner.theirAim);
  const name = partner.profile.displayName || `@${partner.profile.handle}`;
  if (me?.met && them?.met) return 'You both met your aims this week';
  if (them?.met) return `${name} met their aim this week`;
  if (me?.met) return 'You met your aim this week';
  const cells = sharedWeek(partner, today);
  if (cells[6].me && cells[6].them) return 'You both recited today';
  return null;
}

/** May the viewer encourage this partner today? Once a day each way. */
export const mayCheer = (partner: Pick<Partner, 'fromMe'>, today: string) => partner.fromMe?.day !== today;

/** What arrived from the partner, said plainly with when: "Keep going! · today". */
export function cheerLine(sent: Sent | null, today: string): string | null {
  if (!sent) return null;
  const when = sent.day === today ? 'today' : sent.day === shiftDay(today, -1) ? 'yesterday' : NAMES[weekdayOf(sent.day)];
  return `${CHEER_WORD[sent.kind]}, ${when}`;
}

/** Aims a person may choose, with their words. */
export const AIMS = [1, 2, 3, 4, 5, 6, 7] as const;
export const aimWord = (days: number) => (days === 7 ? 'Every day' : `${days} ${days === 1 ? 'day' : 'days'} a week`);

/** Why an invite or answer did not go through, in words; null when it did. */
export function partnerRefusal(status: string): string | null {
  switch (status) {
    case 'sharing_off':
      return 'Turn on sharing first.';
    case 'unavailable':
      return 'Only a friend can be a partner.';
    case 'unsupported':
      return 'Partners aren’t available yet.';
    case 'full':
      return `Partners are full (${MAX_PARTNERS} each).`;
    case 'limited':
      return 'Too many invites today. Try tomorrow.';
    case 'none':
      return 'Already gone.';
    case 'already':
      return 'You’ve encouraged them today.';
    case 'bad':
      return 'Check and try again.';
    default:
      return null;
  }
}

/** What an invite's answer says when it went through. */
export function inviteWord(status: string): string | null {
  if (status === 'sent') return 'Invite sent';
  if (status === 'accepted') return 'You’re partners now';
  if (status === 'pending') return 'Already invited';
  if (status === 'partners') return 'Already partners';
  return null;
}
