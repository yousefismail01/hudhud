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
import { juzOfAyah, surahOfAyah, surahs } from '@/data/quran';
import { deadlineDays, type PassageOutlook } from '@/lib/plan';
import { calendarDaysBetween } from '@/lib/strength';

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

/** A passage past its deadline now (lib/plan `deadlineDays`: its interval and the week's slack, or its tier's cap). */
export function isLate(p: PassageOutlook, now: number): boolean {
  // Recent and young material is the recent task's: the plan never counts it late (plan `behindCount`), nor does this.
  if (p.byHeart || !p.dueAt || p.tier === 'recent' || p.young) return false;
  const past = calendarDaysBetween(p.dueAt, now);
  return past > deadlineDays(p.tier, p.intervalDays) - p.intervalDays;
}

const healthOf = (p: PassageOutlook, late: boolean): Health =>
  p.byHeart ? 'strong' : p.tier === 'repair' || late ? 'attention' : p.tier === 'firm' || p.tier === 'settled' ? 'strong' : 'developing';

/** A surah's health with what it is made of: its memorized sections, how many need attention (slipping or past their date), and the juz of its weakest section. */
export type SurahDetail = SurahHealth & { sections: number; slipping: number; late: number; juz: number };

/**
 * Retention now, for Weekly insights (owner's redesign, 2026-12-02): counted in sections (a long surah weighs what
 * it holds; one slipping section no longer reads as all of Al-Baqara), with late material counted as needing
 * attention (the rule the doc comment always gave and the screen never passed). Each surah keeps its weakest
 * section's group, and opens the juz that section is in. Memorized sections only (what the outlook holds).
 */
export function retentionNow(outlook: readonly PassageOutlook[], now: number): { sections: Record<Health, number>; surahs: SurahDetail[] } {
  const sections: Record<Health, number> = { strong: 0, developing: 0, attention: 0 };
  const by = new Map<number, SurahDetail & { weakest: number }>();
  for (const p of outlook) {
    const late = isLate(p, now);
    const h = healthOf(p, late);
    sections[h]++;
    const n = surahOfAyah(p.range.start).n;
    const was = by.get(n) ?? { surah: n, name: surahs[n - 1].en, health: 'strong' as Health, sections: 0, slipping: 0, late: 0, juz: juzOfAyah(p.range.start), weakest: -1 };
    was.sections++;
    if (!p.byHeart && p.tier === 'repair') was.slipping++;
    else if (late) was.late++;
    if (rank(h) > was.weakest) {
      was.weakest = rank(h);
      was.health = h;
      was.juz = juzOfAyah(p.range.start);
    }
    by.set(n, was);
  }
  return { sections, surahs: [...by.values()].sort((a, b) => a.surah - b.surah).map(({ weakest: _, ...rest }) => rest) };
}

/** What a surah row says under its name: what needs attention ("1 overdue section", "2 slipping sections"), else how many sections it holds. */
export function surahLine(s: Pick<SurahDetail, 'sections' | 'slipping' | 'late'>): string {
  const n = (count: number, word: string) => `${count} ${word} ${count === 1 ? 'section' : 'sections'}`;
  if (s.slipping && s.late) return `${n(s.slipping, 'slipping')}, ${n(s.late, 'overdue')}`;
  if (s.slipping) return n(s.slipping, 'slipping');
  if (s.late) return n(s.late, 'overdue');
  return `${s.sections} ${s.sections === 1 ? 'section' : 'sections'}`;
}

