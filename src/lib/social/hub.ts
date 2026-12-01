/**
 * The Friends view of Community as the screens draw it, from what friends share and nothing else. Pure.
 *
 * - **The overview** says how many friends recited today, only when someone did: a quiet day says nothing
 *   rather than "0 of 8" (docs/COMMUNITY_SPEC.md: no public failure markers).
 * - **The circle** is every friend once, those who recited today first, then by name. "Recited today" is
 *   known only for a friend who shares today's status (SHOW.today); for the others it is unknown, never "not".
 * - **The board** ranks only figures above zero. A friend whose figure is zero is not listed on it (no
 *   "0 day streak"); a friend who keeps the figure private is counted in one quiet line, never ranked. The
 *   viewer's own row is always there for them, whatever its figure, since only they see it.
 *   A podium is drawn only from `PODIUM_FROM` ranked people: below that it would be most of the board.
 */
import type { BoardRow } from './board';
import { type Card, type FriendsView, todayOf } from './decode';

/** Ranked people (the viewer included) from which the full board opens with a podium. */
export const PODIUM_FROM = 5;
/** Rows the Community tab shows of the board before "See all". */
export const BOARD_PREVIEW = 5;

export type CircleEntry = {
  profile: Card;
  /** True when they shared that they recited (or began) today; null when they do not share today's status. */
  recited: boolean | null;
};

const byName = (a: Card, b: Card) => a.displayName.localeCompare(b.displayName) || a.handle.localeCompare(b.handle) || a.id.localeCompare(b.id);

/** Every friend once: those who recited today first, then by name. */
export function circleOf(view: Pick<FriendsView, 'friends'>, now: number): CircleEntry[] {
  return view.friends
    .map((f) => {
      const today = f.summary ? todayOf(f.summary, now) : undefined;
      return { profile: f.profile, recited: today === undefined ? null : today === 'done' || today === 'started' };
    })
    .sort((a, b) => Number(b.recited === true) - Number(a.recited === true) || byName(a.profile, b.profile));
}

/** The overview's line: "3 of 8 friends recited today". Null when nobody has yet: a quiet day is not announced. */
export function overviewLine(friends: number, recited: number): string | null {
  if (friends === 0 || recited === 0) return null;
  if (friends === 1) return 'Your friend recited today';
  if (recited === friends) return `All ${friends.toLocaleString('en-US')} friends recited today`;
  return `${recited.toLocaleString('en-US')} of ${friends.toLocaleString('en-US')} friends recited today`;
}

/** Circle entries matching a search: by name or handle, ignoring case and a leading @. */
export function matchesPerson(person: Card, query: string): boolean {
  const q = query.trim().toLowerCase().replace(/^@/, '');
  if (!q) return true;
  return person.displayName.toLowerCase().includes(q) || person.handle.toLowerCase().includes(q);
}

export type Standing = {
  /** Rows on the board, in order: figures above zero, and the viewer's own whatever it is. */
  ranked: BoardRow[];
  /** Friends who keep this figure private (never the viewer). */
  hidden: number;
  /** The viewer keeps this figure private: they are not on the board. */
  youPrivate: boolean;
};

/** Who stands on a board, from `boardRows` / `friendsBoard`. */
export function standingOf(rows: BoardRow[]): Standing {
  const you = rows.find((r) => r.you);
  return {
    ranked: rows.filter((r) => r.metric !== null && (r.metric > 0 || r.you)).map((r) => (r.metric === 0 ? { ...r, rank: null } : r)),
    hidden: rows.filter((r) => !r.you && r.metric === null).length,
    youPrivate: !!you && you.metric === null,
  };
}

export type BoardPreview = {
  /** The first `size` rows, and the viewer's row after them when it falls below. */
  rows: BoardRow[];
  /** The viewer's row is shown apart, after a gap. */
  youApart: boolean;
  /** Ranked rows not shown. */
  more: number;
};

/** The board's top as the tab shows it: the first few, and the viewer's own place when it is further down. */
export function boardPreview(standing: Standing, size = BOARD_PREVIEW): BoardPreview {
  const top = standing.ranked.slice(0, size);
  const you = standing.ranked.findIndex((r) => r.you);
  const youApart = you >= size;
  return { rows: youApart ? [...top, standing.ranked[you]] : top, youApart, more: standing.ranked.length - top.length - (youApart ? 1 : 0) };
}

/** The podium (the first three places) and the rest, when there are enough people for one; otherwise no podium. */
export function podiumOf(standing: Standing): { podium: BoardRow[]; rest: BoardRow[] } {
  const ranked = standing.ranked.filter((r) => r.rank !== null);
  if (ranked.length < PODIUM_FROM) return { podium: [], rest: standing.ranked };
  const podium = standing.ranked.slice(0, 3);
  return { podium, rest: standing.ranked.slice(3) };
}

/** The quiet line under a board: who is not on it, and why, without naming anyone. Null when everyone is. */
export function standingNote(standing: Standing, who: 'friend' | 'member' = 'friend'): string | null {
  if (standing.hidden === 0) return null;
  return standing.hidden === 1 ? `1 ${who} keeps this private` : `${standing.hidden.toLocaleString('en-US')} ${who}s keep this private`;
}

/** What noor is, said wherever its board is: an app score, never a measure of reward or standing. */
export const NOOR_NOTE = 'Noor is Hudhud’s activity score for reciting and reading. It counts what is done in the app, not reward or standing.';
