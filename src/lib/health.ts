/**
 * The weekly insights' retention health and Hudhud's reflection (owner's request, 2026-11-30). Pure.
 *
 * Retention health groups each memorized surah by how the plan itself sees it (lib/plan `passageOutlook`):
 * its tiers come from recorded recitations, never from how long ago a surah was learned alone. Firm and
 * settled are earned only by Solid recitations after days and weeks away, and repair is material whose
 * strength, set by Shaky and Forgot ratings and decayed since, is below the line.
 * - Needs attention: any passage of it needs repair (slipping or forgotten), or has waited past its deadline.
 * - Strong: every passage firm or settled, or known by heart.
 * - Developing: the rest (recent, or held but not yet proven over time).
 *
 * The reflection is one sentence, said only from the reciter's own figures; null when nothing is worth saying.
 */
import { surahOfAyah, surahs } from '@/data/quran';
import type { PassageOutlook } from '@/lib/plan';
import type { WeekGlance } from '@/lib/shown';

export type Health = 'strong' | 'developing' | 'attention';
export type SurahHealth = { surah: number; name: string; health: Health };

export const HEALTH_WORD: Record<Health, string> = { strong: 'Strong', developing: 'Developing', attention: 'Needs attention' };

/** Each memorized surah (any passage of it in the outlook), in mushaf order, with its group. `late`: passages past their deadline. */
export function retentionHealth(outlook: readonly PassageOutlook[], late: ReadonlySet<number> = new Set()): SurahHealth[] {
  const by = new Map<number, Health>();
  for (const p of outlook) {
    const n = surahOfAyah(p.range.start).n;
    const mine: Health = p.byHeart ? 'strong' : p.tier === 'repair' || late.has(p.passage) ? 'attention' : p.tier === 'firm' || p.tier === 'settled' ? 'strong' : 'developing';
    const was = by.get(n);
    // A surah is as healthy as its weakest passage.
    if (!was || rank(mine) > rank(was)) by.set(n, mine);
  }
  return [...by].sort((a, b) => a[0] - b[0]).map(([surah, health]) => ({ surah, name: surahs[surah - 1].en, health }));
}

const rank = (h: Health) => (h === 'attention' ? 2 : h === 'developing' ? 1 : 0);

/**
 * Hudhud's one observation on the week, most useful first: a surah needing attention; every planned day
 * recited; ayahs learned; how many recitations were Solid; or how many days were recited. Each only when the
 * figures behind it are there.
 */
export function weekReflection(week: WeekGlance, health: readonly SurahHealth[]): string | null {
  const attention = health.filter((h) => h.health === 'attention');
  const all = week.planned > 0 && week.days >= week.planned;
  if (attention.length === 1) return `${attention[0].name} needs a little extra review.`;
  if (attention.length > 1) return `${attention.length} surahs need a little extra review, ${attention[0].name} first.`;
  if (all && week.ayahs > 0) return `MashaAllah, you recited every planned day and learned ${week.ayahs} ${week.ayahs === 1 ? 'ayah' : 'ayahs'}.`;
  if (all) return 'MashaAllah, you recited every planned day this week.';
  if (week.ayahs > 0) return `You learned ${week.ayahs} new ${week.ayahs === 1 ? 'ayah' : 'ayahs'} this week.`;
  if (week.solidShare !== null && week.solidShare >= 0.8) return `${Math.round(week.solidShare * 100)}% of your recitations were Solid.`;
  if (week.days > 0) return `You recited on ${week.days} of ${week.planned} days. A short session still counts.`;
  return null;
}
