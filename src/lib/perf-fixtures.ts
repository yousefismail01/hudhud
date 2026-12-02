/**
 * Fixture reciters for the performance suite (lib/perf-suite), shared by the
 * Jest bench (`npm run bench`) and the development route /dev/perf, so the
 * phone and Node time exactly the same inputs. Pure: no Jest, no React Native.
 * Not used by any screen a reciter sees.
 *
 * Built directly, not by simulating years day by day (that alone would take
 * minutes on a phone): each juz memorized with a fixed draw of strength and
 * last review, the newest part learned in the last fortnight so the recent
 * block is real, and a log of one to three recitations on most days.
 */
import { juzRange, TOTAL_AYAHS } from '@/data/quran';
import { type Dump } from '@/lib/backup';
import type { LogRow, ProgressRow } from '@/lib/db';
import { NO_FREEZES, type FreezeState } from '@/lib/freeze';
import { NO_KHATM, type KhatmState, startKhatm } from '@/lib/khatm';
import { type Agenda, buildPlan, DEFAULT_SETTINGS, NO_AGENDA, type PlanSettings, type Task } from '@/lib/plan';
import { emptySnapshot, type Snapshot, withRows } from '@/lib/snapshot';
import { AyahState, DAY_MS, dayKey, shiftDay } from '@/lib/strength';

/** Monday 16 November 2026, noon local time (as lib/testing's NOW). */
export const PERF_NOW = new Date(2026, 10, 16, 12).getTime();

/** A fixed pseudo-random number in [0, 1) for each n (as lib/testing-sim's `hash`). */
export function draw(n: number): number {
  let x = (n * 2654435761) >>> 0;
  x ^= x >>> 13;
  x = Math.imul(x, 1274126177) >>> 0;
  return (x % 1000) / 1000;
}

export type Reciter = {
  name: string;
  now: number;
  snapshot: Snapshot;
  settings: PlanSettings;
  agenda: Agenda;
  log: LogRow[];
  /** Days with a recitation, as the store derives them from the log. */
  days: Set<string>;
  /** Today's plan as built, nothing done. */
  plan: Task[];
  /** Today's plan with every task done (what "Do more" and the finished page see). */
  done: Task[];
  /** A freeze state last settled `MAX_ABSENCE` days ago: settling catches up a year. */
  freezes: FreezeState;
  khatm: KhatmState;
  /** What the database would hand the backup and the export. */
  dump: Dump;
};

/** `juzCount` juz memorized from An-Nas backwards, the newest of them partly learned in the last 14 days. */
export function reciterSnapshot(juzCount: number, now: number = PERF_NOW): Snapshot {
  if (juzCount <= 0) return emptySnapshot();
  const rows: ProgressRow[] = [];
  const first = 31 - juzCount;
  for (let j = first; j <= 30; j++) {
    const { start, end } = juzRange(j);
    const h = draw(j * 31);
    const strength = h < 0.25 ? 1 : h < 0.5 ? 0.95 : h < 0.85 ? 0.9 : 0.7;
    const reviewed = Math.round(draw(j * 17) * 45);
    for (let id = start; id <= end; id++) {
      // The newest juz: its last ayahs (in learning order, the first of the juz) learned day by day lately.
      const recent = j === first && juzCount < 30 && id - start < 120;
      const learned = recent ? Math.floor((id - start) / 9) : null;
      // A few passages a juz slipping or shaky, so repair and rescue have something to do.
      const slip = draw(id * 7 + j) < 0.04;
      rows.push({
        ayah_id: id,
        state: AyahState.Memorized,
        strength: recent ? 0.9 : slip ? 0.5 : strength,
        last_reviewed_at: now - (recent ? Math.min(learned!, 1) : slip ? 30 : reviewed) * DAY_MS,
        memorized_at: recent ? now - learned! * DAY_MS : 0,
        updated_at: now,
      });
    }
  }
  return withRows(emptySnapshot(), rows);
}

const KINDS = ['old', 'recent', 'new', 'rescue'] as const;
const RATINGS = ['solid', 'solid', 'solid', 'shaky', 'weak'] as const;

/** One to three recitations on nine days in ten, over `days` days before today (and today, when `today`). */
export function reciterLog(days: number, now: number = PERF_NOW, today = false): LogRow[] {
  const out: LogRow[] = [];
  const key = dayKey(now);
  for (let i = days; i >= (today ? 0 : 1); i--) {
    if (draw(i * 13) < 0.1) continue;
    const day = shiftDay(key, -i);
    const count = 1 + Math.floor(draw(i * 5) * 3);
    for (let k = 0; k < count; k++) {
      const kind = KINDS[Math.floor(draw(i * 11 + k) * (k === 0 ? 3 : 4))];
      const rating = RATINGS[Math.floor(draw(i * 3 + k) * RATINGS.length)];
      out.push({ day, kind, title: `Al-Baqarah ${1 + k * 10}–${10 + k * 10}`, rating, noor: 10 + Math.floor(draw(i + k) * 30), at: now - i * DAY_MS + k * 600_000 });
    }
  }
  return out;
}

/**
 * What each row keeps to be deleted exactly (lib/rewind `Undo`), shaped as a real one: a review's
 * rows replaced in a few runs (strength, last reviewed some days before, memorized long before), the
 * task, the walk; new lines' rows that were empty. With `seq`, as rows saved since version 2 are.
 */
export function withUndo(log: LogRow[]): (LogRow & { seq: number; undo: string })[] {
  return log.map((row, i) => {
    const start = 1 + Math.floor(draw(i * 17) * 6000);
    if (row.kind === 'new') return { ...row, seq: i + 1, undo: JSON.stringify({ p: { n: 1, r: row.rating, b: [[start, start + 8]] }, t: 'new' }) };
    const runs = 3 + Math.floor(draw(i * 19) * 6);
    const b = Array.from({ length: runs }, (_, k) => {
      const first = Math.min(6230, start + k * 12);
      return [first, first + 10, 2, k % 3 ? 0.9 : 0.6, row.at - (3 + Math.floor(draw(i * 23 + k) * 40)) * DAY_MS, row.at - 400 * DAY_MS];
    });
    return { ...row, seq: i + 1, undo: JSON.stringify({ p: { n: 0, r: row.rating, b }, t: row.kind, ...(row.kind === 'old' ? { w: [start, start + runs * 12] } : {}) }) };
  });
}

/** Every recorded ayah as the database holds it. */
export function progressRows(snapshot: Snapshot, now: number): ProgressRow[] {
  const rows: ProgressRow[] = [];
  for (let id = 1; id <= TOTAL_AYAHS; id++) {
    if (!snapshot.state[id]) continue;
    rows.push({ ayah_id: id, state: snapshot.state[id] as ProgressRow['state'], strength: snapshot.strength[id], last_reviewed_at: snapshot.reviewedAt[id], memorized_at: snapshot.memorizedAt[id], updated_at: now });
  }
  return rows;
}

function reciter(name: string, juzCount: number, logDays: number, settings: Partial<PlanSettings> = {}, reading = false): Reciter {
  const now = PERF_NOW;
  const snapshot = reciterSnapshot(juzCount, now);
  const full: PlanSettings = { ...DEFAULT_SETTINGS, ...settings };
  const agenda = NO_AGENDA;
  const log = reciterLog(logDays, now);
  const plan = buildPlan(snapshot, full, now, agenda);
  const done = plan.map((task) => ({ ...task, done: true, rating: 'solid' as const }));
  const khatm = reading ? startKhatm(NO_KHATM, { by: 'amount', unit: 'juz', count: 1 }, dayKey(now), full.days) : NO_KHATM;
  const dump: Dump = {
    progress: progressRows(snapshot, now),
    log: withUndo(log),
    plans: [{ day: dayKey(now), json: JSON.stringify(plan) }],
    settings: [
      { key: 'onboarded', value: '1' },
      { key: 'plan_settings', value: JSON.stringify(full) },
      { key: 'khatm', value: JSON.stringify(khatm) },
    ],
  };
  return {
    name,
    now,
    snapshot,
    settings: full,
    agenda,
    log,
    days: new Set(log.map((row) => row.day)),
    plan,
    done,
    freezes: { ...NO_FREEZES, through: shiftDay(dayKey(now), -366) },
    khatm,
    dump,
  };
}

/**
 * The reciters every bench runs over: a beginner (nothing memorized: the longest
 * projection), one juz, ten (Fridays off, 20 minutes), twenty-five, and thirty with
 * two years of log and a khatm going.
 */
export function perfReciters(): Reciter[] {
  return [
    reciter('beginner', 0, 0),
    reciter('1 juz', 1, 60),
    reciter('10 juz', 10, 365, { minutes: 20, days: [true, true, true, true, true, false, true] }),
    reciter('25 juz', 25, 365, { minutes: 45 }),
    reciter('30 juz, 2y', 30, 730, { minutes: 60, goal: 'keep' }, true),
  ];
}
