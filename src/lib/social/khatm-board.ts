/**
 * A group's khatm as its board draws it: 30 cells (open, taken, read), the
 * count, whose turn a juz is, and whether a finished khatm is still to be
 * celebrated on this phone. Reading here is the group's own: it never moves a
 * person's own khatm (lib/khatm.ts) and is not in their log. Pure.
 */
import { TOTAL_JUZ } from '@/data/quran';
import { type MenuItem, menuItems } from '@/lib/menu';

import type { Card, GroupKhatmView, OpenKhatm } from './decode';

export type KhatmCell = {
  juz: number;
  state: 'open' | 'taken' | 'read';
  mine: boolean;
  /** Who has it, when the viewer may know (a class may hide classmates; someone who left keeps no name). */
  who: Card | null;
};

/** All 30 juz in order: what no one has taken is open. */
export function khatmCells(open: OpenKhatm): KhatmCell[] {
  const taken = new Map(open.juz.map((j) => [j.juz, j]));
  return Array.from({ length: TOTAL_JUZ }, (_, i) => {
    const j = taken.get(i + 1);
    return j ? { juz: j.juz, state: j.done ? 'read' : 'taken', mine: j.mine, who: j.who } : { juz: i + 1, state: 'open', mine: false, who: null };
  });
}

export type KhatmCount = { read: number; taken: number; open: number; share: number };

export function khatmCount(open: OpenKhatm): KhatmCount {
  const cells = khatmCells(open);
  const read = cells.filter((c) => c.state === 'read').length;
  const taken = cells.filter((c) => c.state === 'taken').length;
  return { read, taken, open: TOTAL_JUZ - read - taken, share: read / TOTAL_JUZ };
}

/** The viewer's own juz: still to read, and read. */
export function myJuz(open: OpenKhatm): { toRead: number[]; read: number[] } {
  const mine = khatmCells(open).filter((c) => c.mine);
  return { toRead: mine.filter((c) => c.state === 'taken').map((c) => c.juz), read: mine.filter((c) => c.state === 'read').map((c) => c.juz) };
}

const dayDiff = (from: string, to: string) => Math.round((Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / 86_400_000);

/** "18 of 30" and, with a finish day, how long is left: "12 days left", "Last day", "Past its day". */
export function khatmWords(open: OpenKhatm, today: string): { count: string; left: string | null } {
  const { read } = khatmCount(open);
  let left: string | null = null;
  if (open.finishBy) {
    const days = dayDiff(today, open.finishBy);
    left = days < 0 ? 'Past its day' : days === 0 ? 'Last day' : days === 1 ? '1 day left' : `${days} days left`;
  }
  return { count: `${read} of ${TOTAL_JUZ}`, left };
}

/** What the viewer has to read, in a line: "Yours: Juz 5 and 12", "Yours: 4 juz"; null with none. */
export function mineWord(open: OpenKhatm): string | null {
  const { toRead } = myJuz(open);
  if (toRead.length === 0) return null;
  if (toRead.length === 1) return `Yours: Juz ${toRead[0]}`;
  if (toRead.length <= 3) return `Yours: Juz ${toRead.slice(0, -1).join(', ')} and ${toRead[toRead.length - 1]}`;
  return `Yours: ${toRead.length} juz`;
}

/** A cell for VoiceOver: "Juz 5, read by Maryam", "Juz 6, yours, not read yet", "Juz 7, open". */
export function cellWord(cell: KhatmCell): string {
  const name = cell.who ? cell.who.displayName || `@${cell.who.handle}` : null;
  if (cell.state === 'open') return `Juz ${cell.juz}, open`;
  if (cell.mine) return `Juz ${cell.juz}, yours, ${cell.state === 'read' ? 'read' : 'not read yet'}`;
  if (cell.state === 'read') return `Juz ${cell.juz}, read${name ? ` by ${name}` : ''}`;
  return `Juz ${cell.juz}, taken${name ? ` by ${name}` : ''}`;
}

/** What the viewer may do with one juz of the board. */
export type JuzAction = 'claim' | 'done' | 'release' | 'undone' | 'give' | 'reopen';

/**
 * The juz's menu, only what applies: an open juz may be taken; one's own
 * marked read, handed back, or marked not read; staff give an unread juz to
 * someone and reopen someone else's. Often none (a member tapping someone
 * else's juz): then nothing opens.
 */
export function juzActions(cell: KhatmCell, staff: boolean): MenuItem<JuzAction>[] {
  return menuItems<JuzAction>([
    cell.state === 'open' && { key: 'claim', label: 'I’ll read it' },
    cell.mine && cell.state === 'taken' && { key: 'done', label: 'Mark read' },
    cell.mine && cell.state === 'taken' && { key: 'release', label: 'Hand back' },
    cell.mine && cell.state === 'read' && { key: 'undone', label: 'Not read yet' },
    staff && cell.state !== 'read' && { key: 'give', label: cell.state === 'open' ? 'Give to someone' : 'Give to someone else' },
    staff && cell.state === 'taken' && !cell.mine && { key: 'reopen', label: 'Reopen' },
  ]);
}

/** The menu's one line under "Juz N": who has it. */
export function cellLine(cell: KhatmCell): string {
  if (cell.state === 'open') return 'The group sees who has each juz.';
  if (cell.mine) return cell.state === 'read' ? 'You read this.' : 'Yours to read.';
  const name = cell.who ? cell.who.displayName || `@${cell.who.handle}` : 'Someone';
  return `${name} ${cell.state === 'read' ? 'read this.' : 'is reading this.'}`;
}

/** A finished khatm is celebrated for this long after it completes, once per member per phone. */
export const CELEBRATE_DAYS = 14;
const SEEN_KEPT = 40;

/** The finished khatm to celebrate now: the group's last, completed lately, not yet seen here. */
export function khatmToCelebrate(view: GroupKhatmView, seen: readonly string[], today: string): string | null {
  const last = view.last;
  if (!last || !last.completedDay || seen.includes(last.id)) return null;
  const days = dayDiff(last.completedDay, today);
  return days >= -1 && days <= CELEBRATE_DAYS ? last.id : null;
}

/** The ids seen on this phone, from what was saved: anything unreadable is none. */
export function readSeen(raw: string | null | undefined): string[] {
  if (!raw) return [];
  try {
    const value: unknown = JSON.parse(raw);
    return Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string' && v.length <= 64).slice(-SEEN_KEPT) : [];
  } catch {
    return [];
  }
}

export function withSeen(seen: readonly string[], id: string): string[] {
  return [...seen.filter((s) => s !== id), id].slice(-SEEN_KEPT);
}

/** "3rd khatm together" under the celebration, "2 khatms together" on the card. */
export function countWord(count: number): string {
  return count === 1 ? '1 khatm together' : `${count} khatms together`;
}
