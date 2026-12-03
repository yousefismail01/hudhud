/**
 * Recitation in the mushaf: who recites, and how a queue steps (lib/ayah-player.ts plays it). Owner's decision,
 * 2026-12-01: every recitation is QUL's surah-by-surah (gapless) one, a file per surah with each ayah's place in it
 * (lib/recitations.ts, built by scripts/build-recitations.py). Pure.
 */
import { ayahRef, type AyahRange } from '@/data/quran';
import { minus } from '@/lib/coverage';

export type Reciter = { id: string; name: string; note?: string };

/**
 * QUL's gapless recitations with every surah timed, and the two mujawwad recitations that exist only ayah by ayah
 * (scripts/build-recitations.py `SOURCES`, `AYAH_SOURCES`, same ids; that file says where each comes from).
 */
export const RECITERS: readonly Reciter[] = [
  { id: 'afasy', name: 'Mishary Alafasy' },
  { id: 'husary', name: 'Mahmoud Al-Husary' },
  { id: 'husary-mujawwad', name: 'Mahmoud Al-Husary', note: 'Mujawwad' },
  { id: 'minshawi', name: 'Al-Minshawi' },
  { id: 'minshawi-mujawwad', name: 'Al-Minshawi', note: 'Mujawwad' },
  { id: 'abdul-basit', name: 'Abdul Basit' },
  { id: 'muaiqly', name: 'Maher Al-Muaiqly' },
  { id: 'dosari', name: 'Yasser Ad-Dossari' },
  { id: 'ali-jaber', name: 'Ali Jaber' },
  { id: 'qatami', name: 'Nasser Al-Qatami' },
  { id: 'baleela', name: 'Bandar Baleela' },
  { id: 'hady-toure', name: 'Hady Toure' },
  { id: 'salimi', name: 'Mansour As-Salimi' },
];

/** The reciter until one is chosen. */
export const DEFAULT_RECITER = 'afasy';

/** A saved reciter id the app has, or null (one it no longer has, such as a pre-QUL id). */
export const knownReciter = (id: string): string | null => (RECITERS.some((r) => r.id === id) ? id : null);

/** A reciter by id; one the app does not have reads as the default. */
export const reciterOf = (id: string): Reciter => RECITERS.find((r) => r.id === id) ?? RECITERS[0];

/** What is being recited: from `ayah` through `end`, each ayah `times` times; `round` counts this ayah's plays. */
/**
 * What is being recited: from `ayah` through `end`, each ayah `times` times. `stretches`, when given, are the only
 * ayahs recited, in their order (a task's stretches apart: E2): after a stretch's last ayah the queue goes to the
 * next stretch's first, never through the ayahs between. `end` is then the last stretch's end.
 */
export type Queue = { ayah: number; end: number; times: number; round: number; stretches?: AyahRange[] };

/** The stretch of `q.stretches` holding `q.ayah` (its index), or -1 without stretches. */
function stretchAt(q: Queue): number {
  return q.stretches ? q.stretches.findIndex((s) => s.start <= q.ayah && q.ayah <= s.end) : -1;
}

/** The ayah after `q.ayah` in the queue's order, or null at its end. */
export function nextAyah(q: Queue): number | null {
  if (!q.stretches) return q.ayah >= q.end ? null : q.ayah + 1;
  const i = stretchAt(q);
  if (i < 0) return null;
  if (q.ayah < q.stretches[i].end) return q.ayah + 1;
  return i + 1 < q.stretches.length ? q.stretches[i + 1].start : null;
}

/** The ayah before `q.ayah` in the queue's order (without stretches, the mushaf's), or null at its first. */
export function previousAyah(q: Queue): number | null {
  if (!q.stretches) return q.ayah > 1 ? q.ayah - 1 : null;
  const i = stretchAt(q);
  if (i < 0) return null;
  if (q.ayah > q.stretches[i].start) return q.ayah - 1;
  return i > 0 ? q.stretches[i - 1].end : null;
}

/** True when ayah `id` is one the queue recites (always, without stretches: any ayah from the mushaf). */
export function inQueue(q: Queue, id: number): boolean {
  return !q.stretches || q.stretches.some((s) => s.start <= id && id <= s.end);
}

/** True when the ayah after `q.ayah` follows it in the mushaf (so the surah's file may simply play on). */
export function playsOn(q: Queue): boolean {
  return nextAyah(q) === q.ayah + 1;
}

/** The queue after the ayah being recited ends, or null when it is done. */
export function stepQueue(q: Queue): Queue | null {
  if (q.round + 1 < q.times) return { ...q, round: q.round + 1 };
  const ayah = nextAyah(q);
  return ayah === null ? null : { ...q, ayah, round: 0 };
}

/**
 * The queue reciting `stretches` in their order, each ayah `times` times, from ayah `from` (default the first).
 * Stretches are kept as given (their order is the order shown), invalid ones dropped. `from` inside a stretch starts
 * there and goes on through the stretches after it; `from` outside them (an ayah shown for context) is recited
 * alone. Null when there is nothing to recite.
 */
export function queueOf(stretches: readonly AyahRange[], times = 1, from?: number): Queue | null {
  // Valid, and each ayah once: a part of a stretch already given earlier is dropped, the order kept (overlapping
  // stretches would otherwise send the queue back round them for ever).
  const valid: AyahRange[] = [];
  for (const s of stretches) {
    if (!Number.isInteger(s.start) || !Number.isInteger(s.end) || s.start < 1 || s.end < s.start) continue;
    for (const part of minus([s], valid)) valid.push(part);
  }
  const reps = Math.max(1, times);
  if (from !== undefined && !valid.some((s) => s.start <= from && from <= s.end)) return { ayah: from, end: from, times: reps, round: 0 };
  if (!valid.length) return null;
  const i = from !== undefined ? valid.findIndex((s) => s.start <= from && from <= s.end) : 0;
  const rest = [{ start: from ?? valid[i].start, end: valid[i].end }, ...valid.slice(i + 1)];
  return { ayah: rest[0].start, end: rest[rest.length - 1].end, times: reps, round: 0, ...(rest.length > 1 ? { stretches: rest } : {}) };
}

/**
 * The basmala before a surah (owner's rule, 2026-12-01): recited once as the recitation arrives at a surah's first
 * ayah. Not before Al-Fatihah, whose first ayah it is, nor At-Tawbah, which has none.
 */
export function opensWithBasmala(ayah: number): boolean {
  const { surah, ayah: n } = ayahRef(ayah);
  return n === 1 && surah.n !== 1 && surah.n !== 9;
}

/**
 * Where a voice's basmala is (QUL's files differ): a file with this long before its first ayah opens with it (from 0);
 * one that starts with the ayah has none, and the basmala is the same voice's Al-Fatihah 1:1.
 */
export const PREROLL_MS = 1500;
export const basmalaIn = (ayahs: readonly (readonly [number, number])[]): 'file' | 'fatihah' => ((ayahs[0]?.[0] ?? 0) >= PREROLL_MS ? 'file' : 'fatihah');

/** The ayah (0-based in its surah) being recited at `ms` into the file: the last to have begun, the first before any. */
export function ayahIndexAt(ayahs: readonly (readonly [number, number])[], ms: number): number {
  let lo = 0;
  let hi = ayahs.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (ayahs[mid][0] <= ms) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

/**
 * The reciter list's two sections (app/reciters.tsx): the pinned, in the reciter's order, then every other
 * reciter in the list's order. `query` keeps those whose name or note has it (any case); unknown pinned ids
 * (a reciter since removed) are dropped.
 */
export function reciterSections(pinned: readonly string[], query = ''): { pinned: Reciter[]; rest: Reciter[] } {
  const q = query.trim().toLowerCase();
  const matches = (r: Reciter) => !q || r.name.toLowerCase().includes(q) || (r.note?.toLowerCase().includes(q) ?? false);
  const byId = new Map(RECITERS.map((r) => [r.id, r]));
  const top = pinned.map((id) => byId.get(id)).filter((r): r is Reciter => !!r);
  const isPinned = new Set(top.map((r) => r.id));
  return { pinned: top.filter(matches), rest: RECITERS.filter((r) => !isPinned.has(r.id) && matches(r)) };
}

/** Pinned or unpinned: pinning adds to the end. */
export function togglePin(pinned: readonly string[], id: string): string[] {
  return pinned.includes(id) ? pinned.filter((p) => p !== id) : [...pinned, id];
}

/** The pinned order with the one at `from` moved to `to` (clamped). */
export function movePin(pinned: readonly string[], from: number, to: number): string[] {
  if (from < 0 || from >= pinned.length) return [...pinned];
  const out = [...pinned];
  const [id] = out.splice(from, 1);
  out.splice(Math.max(0, Math.min(out.length, to)), 0, id);
  return out;
}
