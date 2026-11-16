/**
 * Plain words for how the plan treats a page, shared by the week ahead and the
 * juz screen. Never shows the engine's own terms (tier, interval, thresholds).
 */
import { isDueOn, type PageOutlook, type ReviewTier } from '@/lib/plan';

export const TIER_WORD: Record<ReviewTier, string> = {
  recent: 'Newly learned',
  repair: 'Needs repair',
  standard: 'Steady',
  firm: 'Firm',
  settled: 'Settled',
};

/** "3 January", in the reciter's own date order. */
export function dateWord(time: number): string {
  return new Date(time).toLocaleDateString(undefined, { day: 'numeric', month: 'long' });
}

/** "Settled. Back around 3 January." for a memorized page. */
export function outlookLine(page: Pick<PageOutlook, 'tier' | 'dueDay' | 'dueAt'>, now: number): string {
  if (page.tier === 'recent') return 'Newly learned. Comes every day for now.';
  const word = TIER_WORD[page.tier];
  if (isDueOn(page.dueDay, now)) return `${word}. Due for review now.`;
  return `${word}. Back around ${dateWord(page.dueAt)}.`;
}

/** "Page 12" or "Pages 12–14". */
export function pagesWord(from: number, to: number): string {
  return from === to ? `Page ${from}` : `Pages ${from}–${to}`;
}
