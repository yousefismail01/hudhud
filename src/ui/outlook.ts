/**
 * Plain words for how the plan treats a passage, shared by the week ahead and
 * the juz screen. Never shows the engine's own terms (tier, interval, thresholds).
 */
import { type AyahRange, pageOfAyah, pageRange } from '@/data/quran';
import { titleOf } from '@/lib/labels';
import { isDueOn, type PassageOutlook, type ReviewTier } from '@/lib/plan';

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

/** "Settled. Back around 3 January." for a memorized passage; "By heart. Check around 3 March." for one known by heart. */
export function outlookLine(p: Pick<PassageOutlook, 'tier' | 'dueDay' | 'dueAt' | 'byHeart'>, now: number): string {
  if (p.byHeart) return isDueOn(p.dueDay, now) ? 'By heart. Yearly check due.' : `By heart. Check around ${dateWord(p.dueAt)}.`;
  if (p.tier === 'recent') return 'Newly learned. Daily for now.';
  const word = TIER_WORD[p.tier];
  if (isDueOn(p.dueDay, now)) return `${word}. Due for review now.`;
  return `${word}. Back around ${dateWord(p.dueAt)}.`;
}

/** "Al-Baqara 142–152", "Juz 30": a stretch by its ayahs (lib/labels `titleOf`). */
export function rangeWord(range: AyahRange): string {
  return titleOf(range);
}

/**
 * Interim, for a screen still drawn page by page until it is rebuilt around
 * passages: each Madinah page takes the outlook of the passage it begins in.
 */
export function outlookByPage(outlooks: PassageOutlook[]): Map<number, PassageOutlook> {
  const byPage = new Map<number, PassageOutlook>();
  for (const o of outlooks) {
    for (let page = pageOfAyah(o.range.start); page <= pageOfAyah(o.range.end); page++) {
      const start = pageRange(page).start;
      if (start >= o.range.start && start <= o.range.end) byPage.set(page, o);
    }
  }
  return byPage;
}
