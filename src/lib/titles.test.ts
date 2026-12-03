/**
 * Q2 (docs/quality/engine-audit/PLAN.md §8): a task's title names exactly what it covers. An independent reading of
 * the words (a parser of the title, as a reciter reads it) is compared with the task's ranges ayah by ayah, over
 * random inventories across all 114 surahs and a few simulated weeks. A title marked inexact ("and N more", "in
 * parts") may name less, never an ayah outside the task.
 */
import { hizbRange, juzRange, passageRange, quarterRange, surahOfAyah, surahRange, surahs, TOTAL_AYAHS } from '@/data/quran';
import type { ProgressRow } from '@/lib/db';
import { buildPlan, DEFAULT_SETTINGS, type PlanSettings, type Task } from '@/lib/plan';
import { emptySnapshot, type Snapshot, withRows } from '@/lib/snapshot';
import { AyahState, DAY_MS } from '@/lib/strength';
import { NOW } from "@/lib/testing";
import { simulate } from '@/lib/testing-sim';

type R = { start: number; end: number };
const N = TOTAL_AYAHS;
function mulberry32(seed: number) {
  return () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const ref = (id: number) => { const s = surahOfAyah(id); return `${s.n}:${id - s.start + 1}`; };
const rr = (rs: R[]) => rs.map((r) => (r.start === r.end ? ref(r.start) : `${ref(r.start)}-${ref(r.end)}`)).join(',');

/** A random inventory: memorized ranges of mixed strength and age, some relearning, some tried-and-forgotten. */
function inventory(rand: () => number): { snapshot: Snapshot; label: string } {
  const int = (a: number, b: number) => a + Math.floor(rand() * (b - a + 1));
  const rows = new Map<number, ProgressRow>();
  const shape = int(0, 9);
  const parts: R[] = [];
  const add = (r: R) => parts.push({ start: Math.max(1, r.start), end: Math.min(N, r.end) });
  if (shape === 0) { /* empty */ }
  else if (shape === 1) { const a = int(1, N); add({ start: a, end: a }); }
  else if (shape === 2) { for (let k = int(1, 8); k > 0; k--) add(surahRange(int(1, 114))); }
  else if (shape === 3) { for (let k = int(1, 4); k > 0; k--) add(juzRange(int(1, 30))); }
  else if (shape === 4) { add({ start: 1, end: N }); for (let k = int(0, 20); k > 0; k--) { const a = int(1, N); rows.set(a, { ayah_id: a, state: AyahState.NotStarted, strength: 0, last_reviewed_at: 0, memorized_at: 0, updated_at: NOW }); } }
  else if (shape === 5) { for (let k = int(1, 6); k > 0; k--) { const s = surahRange(int(1, 114)); const a = int(s.start, s.end); add({ start: a, end: int(a, s.end) }); } }
  else if (shape === 6) { for (let k = int(1, 30); k > 0; k--) add(passageRange(int(1, 556))); }
  else if (shape === 7) { add(surahRange(2)); for (let k = int(1, 10); k > 0; k--) { const a = int(surahRange(2).start, surahRange(2).end); rows.set(a, { ayah_id: a, state: AyahState.NotStarted, strength: 0, last_reviewed_at: 0, memorized_at: 0, updated_at: NOW }); } }
  else if (shape === 8) { add(juzRange(30)); add(juzRange(29)); const a = int(1, N - 300); add({ start: a, end: a + int(0, 300) }); }
  else { for (let k = int(5, 40); k > 0; k--) { const a = int(1, N); add({ start: a, end: Math.min(N, a + int(0, 40)) }); } }
  for (const r of parts) {
    const kind = rand();
    const strength = [0.3, 0.5, 0.6, 0.75, 0.89, 0.95, 1][int(0, 6)];
    const reviewed = int(0, 90);
    const learned = rand() < 0.4 ? int(0, 40) : -1;
    for (let id = r.start; id <= r.end; id++) {
      if (rows.has(id)) continue;
      if (kind < 0.08) rows.set(id, { ayah_id: id, state: AyahState.Memorizing, strength: 0.2, last_reviewed_at: NOW - reviewed * DAY_MS, memorized_at: 0, updated_at: NOW });
      else if (kind < 0.12) rows.set(id, { ayah_id: id, state: AyahState.NotStarted, strength: 0, last_reviewed_at: NOW - int(0, 3) * DAY_MS, memorized_at: 0, updated_at: NOW });
      else rows.set(id, { ayah_id: id, state: AyahState.Memorized, strength, last_reviewed_at: NOW - reviewed * DAY_MS, memorized_at: learned < 0 ? 0 : NOW - learned * DAY_MS, updated_at: NOW });
    }
  }
  return { snapshot: withRows(emptySnapshot(), [...rows.values()]), label: `shape ${shape}, parts ${parts.length}` };
}

function settingsOf(rand: () => number): PlanSettings {
  const int = (a: number, b: number) => a + Math.floor(rand() * (b - a + 1));
  return {
    ...DEFAULT_SETTINGS,
    minutes: [5, 10, 15, 30, 45, 60, 90, 120][int(0, 7)],
    direction: (['juz', 'end', 'start'] as const)[int(0, 2)],
    goal: (['all', 'all', 'keep'] as const)[int(0, 2)],
  };
}

// ---------------------------------------------------------------- title parser (reader's reading)
const byName = new Map(surahs.map((s) => [s.en, s.n]));
const surahN = (w: string) => { const n = byName.get(w); if (!n) throw new Error(`unknown surah word "${w}"`); return n; };
const at = (s: number, a: number) => { const r = surahRange(s); if (a < 1 || a > surahs[s - 1].ayahs) throw new Error(`no ayah ${s}:${a}`); return r.start + a - 1; };
const NAME = `(${[...surahs].map((x) => x.en).sort((a, b) => b.length - a.length).map((x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})`;
const re = (src: string) => new RegExp(`^${src.replace(/\(\\S\+\)/g, NAME)}$`);
const QW: Record<string, number> = { first: 1, second: 2, third: 3, fourth: 4 };
/** Ayahs a title claims, and whether the claim is exact (false: "and N more" / "in parts"). */
function parseTitle(t: string): { claimed: R[]; exact: boolean } {
  let s = t.replace(/⁠/g, '').replace(/ /g, ' ');
  s = s.replace(/Hizb (\d+), (first|second|third|fourth) quarter/g, (_m, h, q) => `§Q${(Number(h) - 1) * 4 + QW[q]}`);
  let exact = true;
  const more = s.match(/^(.*) and (\d+) more$/);
  if (more) { s = more[1]; exact = false; }
  const parts = s.split(/, | and /);
  const claimed: R[] = [];
  let ctx = 0;
  for (const p of parts) {
    let m: RegExpMatchArray | null;
    let r: R;
    if ((m = p.match(/^§Q(\d+)$/))) r = quarterRange(Number(m[1]));
    else if ((m = p.match(/^Juz (\d+)$/))) r = juzRange(Number(m[1]));
    else if ((m = p.match(/^Hizb (\d+)$/))) r = hizbRange(Number(m[1]));
    else if ((m = p.match(re(String.raw`(\S+) (\d+) to (\S+) (\d+)`)))) r = { start: at(surahN(m[1]), +m[2]), end: at(surahN(m[3]), +m[4]) };
    else if ((m = p.match(re(String.raw`(\S+) to (\S+)`)))) r = { start: surahRange(surahN(m[1])).start, end: surahRange(surahN(m[2])).end };
    else if ((m = p.match(re(String.raw`(\S+) (\d+)–(\d+)`)))) r = { start: at(surahN(m[1]), +m[2]), end: at(surahN(m[1]), +m[3]) };
    else if ((m = p.match(re(String.raw`(\S+) (\d+)`)))) r = { start: at(surahN(m[1]), +m[2]), end: at(surahN(m[1]), +m[2]) };
    else if ((m = p.match(/^(\d+)–(\d+)$/))) r = { start: at(ctx, +m[1]), end: at(ctx, +m[2]) };
    else if ((m = p.match(/^(\d+)$/))) r = { start: at(ctx, +m[1]), end: at(ctx, +m[1]) };
    else if ((m = p.match(re(String.raw`(\S+)`)))) r = surahRange(surahN(m[1]));
    else throw new Error(`unparsed part "${p}" of "${t}"`);
    if (r.end < r.start) throw new Error(`reversed claim "${p}" in "${t}"`);
    claimed.push(r);
    ctx = surahOfAyah(r.end).n;
  }
  return { claimed, exact };
}

const covered = (rs: R[]) => {
  const c = new Uint8Array(N + 2);
  for (const r of rs) for (let i = r.start; i <= r.end; i++) c[i] = 1;
  return c;
};

/** What a whole title claims, split at ", then " (reading order). Throws on words it cannot read. */
function claims(title: string): { claimed: R[]; exact: boolean } {
  const claimed: R[] = [];
  let exact = true;
  for (const part of title.split(', then ')) {
    if (/, in parts$/.test(part)) {
      exact = false;
      continue;
    }
    const c = parseTitle(part);
    if (!c.exact) exact = false;
    claimed.push(...c.claimed);
  }
  return { claimed, exact };
}

function checkOld(plan: Task[], where: string): string[] {
  const out: string[] = [];
  for (const t of plan) {
    if (t.kind !== 'old' || !t.ranges.length) continue;
    const truth = covered(t.ranges);
    const { claimed, exact } = claims(t.title);
    const said = covered(claimed);
    for (let i = 1; i <= N; i++) {
      if (said[i] && !truth[i]) {
        out.push(`${where}: "${t.title}" claims ${ref(i)}, not in [${rr(t.ranges)}]`);
        break;
      }
      if (exact && truth[i] && !said[i]) {
        out.push(`${where}: "${t.title}" leaves out ${ref(i)} of [${rr(t.ranges)}]`);
        break;
      }
    }
  }
  return out;
}

describe('Q2: an old review is named for exactly what it reads (E17)', () => {
  test('day 0 over random inventories', () => {
    const rand = mulberry32(42);
    const bad: string[] = [];
    for (let i = 0; i < (process.env.LONG ? 1500 : 400); i++) {
      const { snapshot, label } = inventory(rand);
      const settings = settingsOf(rand);
      bad.push(...checkOld(buildPlan(snapshot, settings, NOW), `#${i} ${label} ${settings.minutes} min`));
    }
    expect(bad).toEqual([]);
  });

  test('simulated weeks (pulled pieces, wrapped runs)', () => {
    const rand = mulberry32(7);
    const bad: string[] = [];
    for (let i = 0; i < (process.env.LONG ? 60 : 12); i++) {
      const { snapshot, label } = inventory(rand);
      const settings = settingsOf(rand);
      simulate({
        start: snapshot,
        settings,
        days: 30,
        pattern: (['mixed', 'skips', 'partial', 'solid'] as const)[i % 4],
        onDay: (d) => bad.push(...checkOld(d.plan, `sim#${i} ${label} day ${d.day}`)),
      });
    }
    expect(bad).toEqual([]);
  });
});
