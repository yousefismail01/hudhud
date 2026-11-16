/**
 * A leaderboard as the screens draw it: who is where, the viewer's row marked,
 * and each figure in plain words. Pure.
 */
import { type Card, type FriendsView, ranked } from './decode';
import type { Board } from './types';

export const BOARD_TITLE: Record<Board, string> = {
  streak: 'Streak',
  noor_week: 'Noor this week',
  sections_month: 'Sections this month',
  days_week: 'Days this week',
};

/** One line under a board's name when choosing it. */
export const BOARD_HINT: Record<Board, string> = {
  streak: 'Days in a row',
  noor_week: 'Earned in 7 days',
  sections_month: 'Newly kept in 30 days',
  days_week: 'Days recited of 7',
};

const plural = (n: number, one: string, many: string) => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`;

/** A board's figure in words: "12 days", "340 noor", "4 sections", "5 of 7 days". A figure kept private says so: never a zero. */
export function metricText(board: Board, metric: number | null): string {
  if (metric === null) return 'Private';
  if (board === 'streak') return plural(metric, 'day', 'days');
  if (board === 'noor_week') return `${metric.toLocaleString('en-US')} noor`;
  if (board === 'sections_month') return plural(metric, 'section', 'sections');
  return `${Math.min(metric, 7)} of 7 days`;
}

export type BoardRow = {
  profile: Card;
  /** The viewer's own row. */
  you: boolean;
  /** 1 for the lead; ties share a rank; null when the figure is hidden. */
  rank: number | null;
  metric: number | null;
  text: string;
};

/** Rows in board order: highest first, hidden last, ties sharing a rank and listed by name. */
export function boardRows(entries: { profile: Card; metric: number | null }[], me: string | null, board: Board): BoardRow[] {
  const byName = [...entries].sort((a, b) => a.profile.displayName.localeCompare(b.profile.displayName) || a.profile.id.localeCompare(b.profile.id));
  return ranked(byName).map((entry) => ({
    profile: entry.profile,
    you: entry.profile.id === me,
    rank: entry.rank,
    metric: entry.metric,
    text: metricText(board, entry.metric),
  }));
}

/** The board among friends, the viewer included with their own figure. */
export function friendsBoard(view: FriendsView, me: Card): BoardRow[] {
  return boardRows([...view.friends.map((f) => ({ profile: f.profile, metric: f.metric })), { profile: me, metric: view.me }], me.id, view.board);
}
