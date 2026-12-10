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
 * This is the one weakness and urgency rule (PLAN D-F, X3, E25): every "Needs attention" in the app (Week ahead,
 * You, the Quran tab's juz rows, Weekly insights, the weak-spots note) lists what `attentionOf` finds, so a section
 * the plan holds but has not proven (between the repair line and solid) is Developing everywhere, never weak in one
 * place and Developing in another.
 *
 * The reflection is one sentence, said only from the reciter's own figures; null when nothing is worth saying.
 */
import { juzOfAyah, passageRange, surahOfAyah, surahs } from '@/data/quran';
import { type Agenda, NO_AGENDA, passageOutlook, type PassageOutlook, type PlanSettings, rowDueFirst, rowLate } from '@/lib/plan';
import { type Snapshot, summarize } from '@/lib/snapshot';

export type Health = 'strong' | 'developing' | 'attention';
export type SurahHealth = { surah: number; name: string; health: Health };

export const HEALTH_WORD: Record<Health, string> = { strong: 'Solid', developing: 'Developing', attention: 'Needs attention' };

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
 * A passage past its deadline now (lib/plan `deadlineDays`: its interval and the week's slack, or its tier's cap). Recent
 * and young material is the recent task's: the plan never counts it late (plan `behindCount`), nor does this. The rule is
 * lib/plan `rowLate`, which the plan's own readers rank a passage's rows by (`rowFirst`).
 */
export function isLate(p: PassageOutlook, now: number): boolean {
  return rowLate(p, now);
}

const healthOf = (p: PassageOutlook, late: boolean): Health =>
  p.byHeart ? 'strong' : p.tier === 'repair' || late ? 'attention' : p.tier === 'firm' || p.tier === 'settled' ? 'strong' : 'developing';

/** Why a section needs attention: its tier is repair (slipping or forgotten), or it has waited past its deadline. */
export type Attention = 'slipping' | 'late';

/** What a section of the outlook needs attention for, or null (D-F: the plan's own repair-and-late rule). */
export function attentionIn(p: PassageOutlook, now: number): Attention | null {
  if (p.byHeart) return null;
  if (p.tier === 'repair') return 'slipping';
  return isLate(p, now) ? 'late' : null;
}

/**
 * Every memorized section that needs attention now, by passage (D-F, E25): the one list behind every "Needs
 * attention". The same answer `retentionNow` counts, read from the plan's own outlook. Memoised per snapshot
 * (screens ask on render; the inputs are immutable, see plan.ts `remembered`).
 */
export function attentionOf(snapshot: Snapshot, settings: PlanSettings, now: number, agenda: Agenda = NO_AGENDA): ReadonlyMap<number, Attention> {
  const known = attentionMemo.get(snapshot);
  if (known && known.settings === settings && known.now === now && known.agenda === agenda) return known.out;
  const out = new Map<number, Attention>();
  for (const p of passageOutlook(snapshot, settings, now, agenda)) {
    const why = attentionIn(p, now);
    // A passage surveyed by stretches (plan E8) is one section: slipping when any stretch of it is.
    if (why && out.get(p.passage) !== 'slipping') out.set(p.passage, why);
  }
  attentionMemo.set(snapshot, { settings, now, agenda, out });
  return out;
}

/**
 * How many memorized sections are past their deadline now: the late part of `attentionOf` (D-F). What Today's
 * "N overdue" mark and "N sections need review" line count, so they never say more than You's "Needs attention"
 * (which adds the slipping ones) for the same store. (The engine's `planStatus().behind` is its own overloaded
 * input, read at the start of the day; no screen counts with it.)
 */
export function lateSections(attention: ReadonlyMap<number, Attention>): number {
  let late = 0;
  for (const why of attention.values()) if (why === 'late') late++;
  return late;
}

const attentionMemo = new WeakMap<Snapshot, { settings: PlanSettings; now: number; agenda: Agenda; out: ReadonlyMap<number, Attention> }>();

/**
 * A passage as one section, read over every outlook row it has (plan E8: a passage surveyed by stretches has a row per
 * stretch). The one passage-level reading (Weekly insights' retention, Week ahead's Needs attention and Resting well, the
 * juz path and its dock), so no screen says a passage is held better than its weakest stretch, or comes back later
 * than its first:
 * - `health`: its weakest row's (Solid only when every row is firm or settled, or it is known by heart);
 * - `why`: the one attention rule (`attentionOf`, the row `rowFirst` puts first): slipping when a row is, else late;
 * - `resting`: firm or settled when every row is and nothing needs attention, the weaker of the two; by heart never;
 * - `due`: the row due first (`rowDueFirst`): when the passage is said to come back, and whether it is due now.
 * A passage of one row reads exactly as that row.
 */
export type PassageStanding = {
  passage: number;
  health: Health;
  why: Attention | null;
  resting: 'firm' | 'settled' | null;
  byHeart: boolean;
  due: PassageOutlook;
  /** Its rows, in mushaf order. */
  rows: readonly PassageOutlook[];
};

/** Each passage of the outlook (rows in mushaf order, `passageOutlook`) as one section, in mushaf order. */
export function standingsOf(outlook: readonly PassageOutlook[], now: number): ReadonlyMap<number, PassageStanding> {
  const out = new Map<number, PassageStanding & { rows: PassageOutlook[] }>();
  for (const p of outlook) {
    const why = attentionIn(p, now);
    const health = healthOf(p, why === 'late');
    const resting = !p.byHeart && !why && (p.tier === 'firm' || p.tier === 'settled') ? p.tier : null;
    const was = out.get(p.passage);
    if (!was) {
      out.set(p.passage, { passage: p.passage, health, why, resting, byHeart: !!p.byHeart, due: p, rows: [p] });
      continue;
    }
    was.rows.push(p);
    if (why === 'slipping' || (why && !was.why)) was.why = why;
    if (rank(health) > rank(was.health)) was.health = health;
    was.resting = !was.resting || !resting ? null : was.resting === 'firm' || resting === 'firm' ? 'firm' : 'settled';
    was.byHeart &&= !!p.byHeart;
    if (rowDueFirst(p, was.due)) was.due = p;
  }
  return out;
}

/**
 * The strength a passage's words and tones read (lib/strength `confidenceOf`): `mean`, the mean of its memorized ayahs
 * now, for a passage of one row, as before E8; of a passage surveyed by stretches, its weakest stretch's mean when that
 * is lower, never a mean across its stretches that holds a weak one up.
 */
export function weakestHold(snapshot: Snapshot, standing: PassageStanding | undefined, mean: number, now: number): number {
  if (!standing || standing.rows.length < 2) return mean;
  let low = mean;
  for (const row of standing.rows) low = Math.min(low, summarize(snapshot, row.range, now).strength);
  return low;
}

/** A surah's health with what it is made of: its memorized sections, how many need attention (slipping or past their date), and the juz of its weakest section. */
export type SurahDetail = SurahHealth & { sections: number; slipping: number; late: number; juz: number };

/**
 * Retention now, for Weekly insights (owner's redesign, 2026-12-02): counted in sections (a long surah weighs what
 * it holds; one slipping section no longer reads as all of Al-Baqara), with late material counted as needing
 * attention (the rule the doc comment always gave and the screen never passed). Each surah keeps its weakest
 * section's group, and opens the juz that section is in: the juz it begins in, as lib/outline `juzCounts` counts it,
 * whatever of it is memorized. Memorized sections only (what the outlook holds), each as `standingsOf` reads it.
 */
export function retentionNow(outlook: readonly PassageOutlook[], now: number): { sections: Record<Health, number>; surahs: SurahDetail[] } {
  const sections: Record<Health, number> = { strong: 0, developing: 0, attention: 0 };
  const by = new Map<number, SurahDetail & { weakest: number }>();
  for (const { passage, why, health } of standingsOf(outlook, now).values()) {
    sections[health]++;
    const start = passageRange(passage).start;
    const n = surahOfAyah(start).n;
    const was = by.get(n) ?? { surah: n, name: surahs[n - 1].en, health: 'strong' as Health, sections: 0, slipping: 0, late: 0, juz: juzOfAyah(start), weakest: -1 };
    was.sections++;
    if (why === 'slipping') was.slipping++;
    else if (why === 'late') was.late++;
    if (rank(health) > was.weakest) {
      was.weakest = rank(health);
      was.health = health;
      was.juz = juzOfAyah(start);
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

