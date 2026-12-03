/**
 * The store as a seeded state machine (engine audit Phase 0; the adversarial hunt's fuzzer, docs/quality/engine-audit/
 * hunt.md, made permanent). Each sequence onboards one of several reciters, then takes random actions through the real
 * StoreProvider and SQLite (`mountStore`): recite (any rating, a stop point), skip and undo, set aside and bring back,
 * Today only, lighter days, by heart, goals, assignments, teacher checks, edits and their undo, deleting an entry,
 * focus, minutes and motives, Do more, Recite now, a logged session, "Memorize next", the next day, a relaunch, export
 * and restore, Start over. After every step the invariants that HOLD today are checked.
 *
 * Not asserted yet, because a confirmed defect breaks them (docs/quality/engine-audit/CLOSURE.md); add each here when
 * its phase lands:
 * - a long ayah's record never overwritten, never memorized before its last part (E28, Phase 4; E32, Phase 6);
 * - no extra beside a task over the same ayahs (E7, Phase 4: Do more repeating today's review);
 * - rebuilt plans keeping the basis plan's obligations (E4, E6, S3, Phase 4);
 * - no rescue appearing on a rebuild that the day's plan did not have (E34, Phase 4).
 * Asserted since Phase 2: pending extras only over eligible ayahs (E33); a relaunch after any step, an undone skip
 * included, builds the same day (E35). E1 and E31 are covered by state/completion and state/engine-defects.
 *
 * `npm test` runs a few short sequences; LONG=1 (npm run test:long) runs many more and longer. HUNT_SEEDS, HUNT_STEPS
 * and HUNT_FIRST override the counts to chase one seed.
 */
import { juzRange, passageOfAyah, surahOfAyah, surahRange, type AyahRange } from '@/data/quran';
import { readBackup, snapshotOf, wireOf } from '@/lib/backup';
import { heartMask } from '@/lib/heart';
import type { KnownPart } from '@/lib/parts';
import { dayAllowance, DEFAULT_SETTINGS, type PlanSettings, type Task } from '@/lib/plan';
import { pausedOn, pauseMinutes } from '@/lib/pause';
import { AyahState, dayKey, shiftDay } from '@/lib/strength';
import { idsOf, pick, type Rng, xorshift } from '@/lib/testing-gen';
import type { Store } from '@/state/store';
import { closeStore, type Harness, mountStore } from '@/state/testing-store';

const LONG = !!process.env.LONG;
const SEEDS = Number(process.env.HUNT_SEEDS ?? (LONG ? 250 : 8));
const STEPS = Number(process.env.HUNT_STEPS ?? (LONG ? 40 : 20));
const FIRST = Number(process.env.HUNT_FIRST ?? 1);

const at = (day: number, hour = 12, minute = 0) => new Date(2026, 10, 16 + day, hour, minute).getTime();
const NO_AUTO_HEART = JSON.stringify({ items: [], settledSince: {}, declined: {}, auto: Object.fromEntries(Array.from({ length: 114 }, (_, i) => [i + 1, '2000-01-01'])) });
const isExtra = (t: Task) => t.id.startsWith('extra');

/** Every violation of the invariants that hold today, in the store as it stands. */
function violations(s: Store, limitChecked = true): string[] {
  const out: string[] = [];
  const today = dayKey(s.now);
  const plan = s.plan;
  const state = s.snapshot.state;
  const heart = heartMask(s.agenda.byHeart);
  // Task ids are unique.
  const ids = new Set<string>();
  for (const t of plan) {
    if (ids.has(t.id)) out.push(`DUP_ID ${t.id}`);
    ids.add(t.id);
  }
  // The day's planned minutes (the plan's own tasks, done and pending) within the hard limit, one long ayah apart (S11, E29).
  {
    const budget = pausedOn(s.agenda.pause, today) ? pauseMinutes(s.settings.minutes) : s.settings.minutes;
    const own = plan.filter((t) => !isExtra(t));
    const long = own.filter((t) => t.longAyah || t.part).reduce((m, t) => Math.max(m, t.minutes ?? 0), 0);
    const planned = own.reduce((m, t) => m + (t.minutes ?? 0), 0);
    // Over it only by what cannot give way: work already done (a lighter day or fewer minutes chosen afterwards) and the
    // floor's recent review; then no old review or rescue is left pending.
    const giving = own.some((t) => !t.done && (t.kind === 'old' || t.kind === 'rescue'));
    if (limitChecked && giving && planned > budget + dayAllowance(budget) + long + 1e-6) out.push(`OVER_LIMIT ${planned.toFixed(2)} > ${(budget + dayAllowance(budget) + long).toFixed(2)}`);
  }
  // Pending extras only over ayahs still eligible for their kind (E33).
  for (const t of plan.filter((x) => !x.done && isExtra(x))) {
    for (const a of idsOf(t.ranges)) {
      const memorized = state[a] === AyahState.Memorized;
      if (t.kind === 'new' ? memorized : !memorized) {
        out.push(`STALE_EXTRA ${t.id} ${t.kind} at ${a}`);
        break;
      }
    }
  }
  // The plan's own pending tasks: no ayah in two of them, none beside a done task of the plan's own (extras are E7/E33).
  const done = new Map<number, string>();
  for (const t of plan) if (t.done && !isExtra(t)) for (const a of idsOf(t.ranges)) done.set(a, t.id);
  const pending = new Map<number, string>();
  for (const t of plan.filter((x) => !x.done && !isExtra(x))) {
    for (const a of new Set(idsOf(t.ranges))) {
      const prev = pending.get(a);
      if (prev) out.push(`PENDING_TWICE ayah ${a} in ${prev} and ${t.id}`);
      pending.set(a, t.id);
      if (done.has(a)) out.push(`PENDING_BESIDE_DONE ayah ${a} pending ${t.id} done ${done.get(a)}`);
    }
  }
  for (const t of plan) {
    if (t.done || isExtra(t)) continue;
    const review = t.kind !== 'new';
    for (const a of idsOf(t.ranges)) {
      if (review && state[a] !== AyahState.Memorized) out.push(`REVIEW_UNMEMORIZED ${t.id} ayah ${a}`);
      if (!review && state[a] === AyahState.Memorized) out.push(`NEW_MEMORIZED ${t.id} ayah ${a}`);
      if (review && heart?.[a] && !(t.pieces ?? []).some((p) => p.role === 'check' && idsOf(p.ranges).includes(a))) out.push(`REVIEW_BY_HEART ${t.id} ayah ${a}`);
    }
  }
  // Set-aside material stays out of its kind (unless it came back early).
  for (const aside of s.agenda.asides) {
    if (aside.from > today || (aside.until && aside.until <= today)) continue;
    for (const t of plan.filter((x) => !x.done && !isExtra(x))) {
      if ((aside.purpose === 'memorize') !== (t.kind === 'new')) continue;
      const early = (t.returnedEarly ?? []).length > 0 || (t.pieces ?? []).some((p) => p.role === 'returned');
      if (!early && idsOf(t.ranges).some((a) => a >= aside.range.start && a <= aside.range.end)) out.push(`ASIDE ${t.id} reads ${aside.unit} ${aside.n} (${aside.purpose})`);
    }
  }
  // No new work on a lighter day; Today only honoured.
  if (s.pause) for (const t of plan) if (!t.done && !isExtra(t) && t.kind === 'new') out.push(`PAUSE_NEW ${t.id}`);
  if (s.todayOnly) {
    for (const t of plan) {
      if (t.done || isExtra(t)) continue;
      if (s.todayOnly.keep === 'new' && t.kind !== 'new' && t.kind !== 'recent') out.push(`ONLY_NEW but pending ${t.id}`);
      if (s.todayOnly.keep === 'review' && t.kind === 'new') out.push(`ONLY_REVIEW but pending ${t.id}`);
    }
  }
  // A kind skipped today is never built again today.
  const skipped = new Set(s.skippedToday.map((t) => t.kind));
  for (const t of plan) if (!t.done && !isExtra(t) && skipped.has(t.kind)) out.push(`SKIPPED_REBUILT ${t.id}`);
  return out;
}

type Act = { name: string; run: (h: Harness) => Promise<unknown>; /** Replaces or rewrites history: done tasks may change. */ rewrites?: boolean };
type Memo = { lastSeq?: number; dump?: Parameters<typeof snapshotOf>[0] };

function actions(r: Rng, h: Harness, day: { n: number }, memo: Memo): Act[] {
  const s = h.store;
  const pending = s.plan.filter((t) => !t.done);
  const randRange = (): AyahRange => {
    const base = r() < 0.5 ? juzRange(30) : juzRange(29);
    const a = base.start + Math.floor(r() * (base.end - base.start));
    return { start: a, end: Math.min(base.end, a + Math.floor(r() * 12)) };
  };
  const today = dayKey(Date.now());
  const list: Act[] = [];
  if (pending.length) {
    const t = pick(r, pending);
    const rating = pick(r, ['solid', 'solid', 'shaky', 'weak'] as const);
    const complete = async (x: Harness) => {
      const res = await x.act((st) => st.completeTask(t.id, rating, Date.now(), 300));
      if (!res) throw new Error(`completeTask(${t.id}) of a pending task resolved null`);
    };
    list.push({ name: `complete ${t.id} ${rating}`, run: complete }, { name: `complete ${t.id} ${rating}`, run: complete });
    const a = idsOf(t.ranges);
    if (a.length > 2) {
      const up = a[Math.floor(r() * (a.length - 1))];
      list.push({ name: `complete ${t.id} ${rating} upTo ${up}`, run: (x) => x.act((st) => st.completeTask(t.id, rating, Date.now(), 200, null, up)) });
    }
    list.push({ name: `skip ${t.id}`, run: (x) => x.act((st) => st.skipTask(t.id)) });
  }
  for (const t of s.skippedToday) list.push({ name: `undoSkip ${t.id}`, run: (x) => x.act((st) => st.undoSkip(t.id)) });
  const unit = pick(r, ['surah', 'juz', 'passage', 'hizb'] as const);
  const n = unit === 'surah' ? 67 + Math.floor(r() * 48) : unit === 'juz' ? pick(r, [29, 30]) : unit === 'hizb' ? pick(r, [57, 58, 59, 60]) : passageOfAyah(randRange().start);
  const purpose = pick(r, ['review', 'memorize'] as const);
  const length = pick(r, [3, 7, null]);
  list.push({ name: `setAside ${unit} ${n} ${purpose}`, run: (x) => x.act((st) => st.setAside({ unit, n }, purpose, length)) });
  for (const a of s.asides) list.push({ name: `bringBack ${a.id}`, run: (x) => x.act((st) => st.bringBack(a.id)) });
  list.push({ name: 'todayOnly new', run: (x) => x.act((st) => st.setTodayOnly('new')) });
  list.push({ name: 'todayOnly review', run: (x) => x.act((st) => st.setTodayOnly('review')) });
  list.push({ name: 'clearTodayOnly', run: (x) => x.act((st) => st.clearTodayOnly()) });
  const pauseDays = pick(r, [3, 7]);
  list.push({ name: 'startPause', run: (x) => x.act((st) => st.startPause(pauseDays)) });
  list.push({ name: 'endPause', run: (x) => x.act((st) => st.endPause()) });
  const hs = surahOfAyah(randRange().start).n;
  list.push({ name: `markByHeart ${hs}`, run: (x) => x.act((st) => st.markByHeart({ unit: 'surah', n: hs })) });
  const gs = 67 + Math.floor(r() * 48);
  const by = shiftDay(today, pick(r, [1, 2, 5, 20, 60]));
  list.push({ name: `addGoal surah ${gs} ${by}`, run: (x) => x.act((st) => st.addGoal({ unit: 'surah', n: gs }, by)) });
  for (const g of s.goals.slice(0, 2)) {
    const gid = g.goal.id;
    list.push({ name: `removeGoal ${gid}`, run: (x) => x.act((st) => st.removeGoal(gid)) });
  }
  const ar = randRange();
  const akind = pick(r, ['memorize', 'review'] as const);
  const aid = `a${Math.floor(r() * 3)}`;
  const due = pick(r, [null, shiftDay(today, 2), today]);
  list.push({ name: `setAssigned ${akind} ${ar.start}-${ar.end}`, run: (x) => x.act((st) => st.setAssigned([{ id: aid, kind: akind, range: ar, due, from: today }])) });
  list.push({ name: 'setAssigned []', run: (x) => x.act((st) => st.setAssigned([])) });
  const cr = randRange();
  const crating = pick(r, ['solid', 'shaky', 'weak'] as const);
  const cid = `c${Math.floor(r() * 1e6)}`;
  list.push({ name: `applyCheck ${cr.start}-${cr.end} ${crating}`, run: (x) => x.act((st) => st.applyCheck({ id: cid, range: cr, rating: crating, day: today })) });
  const mr = randRange();
  const mstate = pick(r, [AyahState.NotStarted, AyahState.Memorizing, AyahState.Memorized] as const);
  const mrating = pick(r, ['solid', 'shaky', 'weak'] as const);
  list.push({
    name: `markRanges ${mr.start}-${mr.end} -> ${mstate}`,
    run: async (x) => {
      memo.lastSeq = (await x.act((st) => st.markRanges([mr], mstate, mrating))) ?? undefined;
    },
  });
  const seq = memo.lastSeq;
  if (seq) list.push({ name: `undoEdit ${seq}`, run: (x) => x.act((st) => st.undoEdit(seq)) });
  const focus = pick(r, ['new', 'balanced', 'keep'] as const);
  list.push({ name: `focus ${focus}`, run: (x) => x.act((st) => st.setFocus(focus)) });
  const mins = pick(r, [5, 10, 20, 30, 45, 60]);
  list.push({ name: `minutes ${mins}`, run: (x) => x.act((st) => st.updateSettings({ ...st.settings, minutes: mins })) });
  list.push({ name: 'doMore review', run: (x) => x.act((st) => st.doMore('review' as never)) });
  list.push({ name: 'doMore new', run: (x) => x.act((st) => st.doMore('new' as never)) });
  const rn = randRange();
  const lrating = pick(r, ['solid', 'shaky'] as const);
  list.push({ name: `reciteNow review ${rn.start}-${rn.end}`, run: (x) => x.act((st) => st.reciteNow({ kind: 'review', ranges: [rn] })) });
  list.push({ name: `logSession review ${rn.start}-${rn.end}`, run: (x) => x.act((st) => st.logSession({ kind: 'review', ranges: [rn], rating: lrating })) });
  const pin = 67 + Math.floor(r() * 10);
  list.push({ name: `pinNext ${pin}`, run: (x) => x.act((st) => st.pinNext(pin)) });
  const nextDay: Act = {
    name: 'nextDay',
    run: async (x) => {
      day.n += 1;
      await x.advanceTo(at(day.n));
    },
  };
  list.push(nextDay, nextDay);
  list.push({ name: 'restart', run: (x) => x.restart() });
  list.push({
    name: 'exportData',
    run: async (x) => {
      memo.dump = await x.act((st) => st.exportData());
    },
  });
  const dump = memo.dump;
  if (dump)
    list.push({
      name: 'restoreFrom (earlier export)',
      rewrites: true,
      run: async (x) => {
        const read = readBackup(JSON.parse(JSON.stringify(wireOf(snapshotOf(dump, { at: Date.now(), device: 'x' })))));
        if (!read.ok) throw new Error(`backup unreadable ${read.reason}`);
        await x.act((st) => st.restoreFrom(read.backup));
      },
    });
  if (r() < 0.1)
    list.push({
      name: 'startOver+onboard',
      rewrites: true,
      run: async (x) => {
        await x.act((st) => st.startOver());
        await x.act((st) => st.finishOnboarding({ ...DEFAULT_SETTINGS, minutes: 20, goal: 'parts', goalJuz: [29, 30] }, [{ juz: [30], confidence: 'solid', reviewedAt: Date.now() - 4 * 864e5 }]));
      },
    });
  const last = [...s.log].reverse().find((l) => l.id && l.day === today);
  if (last?.id) list.push({ name: `deleteEntry ${last.id} (${last.kind})`, rewrites: true, run: (x) => x.act((st) => st.deleteEntry(last.id!)) });
  return list;
}

const SETUPS: { settings: Partial<PlanSettings>; parts: KnownPart[]; init?: (h: Harness) => Promise<void> }[] = [
  { settings: { minutes: 20, goal: 'parts', goalJuz: [29, 30] }, parts: [{ juz: [30], confidence: 'solid', reviewedAt: at(-3) }] },
  { settings: { minutes: 30, goal: 'all', goalJuz: [] }, parts: [{ juz: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10], confidence: 'shaky', reviewedAt: at(-30) }, { juz: [26, 27, 28, 29, 30], confidence: 'solid', reviewedAt: at(-5) }] },
  {
    settings: { minutes: 15, goal: 'parts', goalJuz: [29, 30] },
    parts: [{ juz: [30], confidence: 'solid', reviewedAt: at(-8) }],
    init: async (h) => {
      await h.act((s) => s.markRanges([surahRange(78), surahRange(80)], AyahState.Memorizing));
    },
  },
  { settings: { minutes: 30, goal: 'parts', goalJuz: [28, 29, 30] }, parts: [{ juz: [30], confidence: 'solid', reviewedAt: at(-20) }, { surahs: [67, 68, 69], confidence: 'shaky', reviewedAt: at(-40) } as KnownPart] },
  { settings: { minutes: 10, goal: 'parts', goalJuz: [29, 30] }, parts: [{ juz: [30], confidence: 'weak', reviewedAt: at(-60) }] },
  { settings: { minutes: 45, goal: 'parts', goalJuz: [29, 30] }, parts: [{ juz: [29, 30], confidence: 'solid', reviewedAt: at(-10) }] },
  {
    settings: { minutes: 5, goal: 'all', goalJuz: [] },
    parts: [{ juz: [30], confidence: 'solid', reviewedAt: at(-3) }],
    init: async (h) => {
      // A long ayah next: 2:1–281 memorized and Al-Baqarah pinned (its record's own defects, E28/E32, are not asserted).
      await h.act((s) => s.markRanges([{ start: 8, end: 288 }], AyahState.Memorized, 'solid'));
      await h.act((s) => s.pinNext(2));
    },
  },
];

const recordOf = (t: Task) => JSON.stringify({ id: t.id, kind: t.kind, title: t.title, ranges: t.ranges, rating: t.rating, noor: t.noor });
const planKey = (plan: readonly Task[]) => JSON.stringify(plan.map((t) => [t.id, t.done, t.ranges, t.rating ?? null]));

describe('the store as a state machine', () => {
  for (let seed = FIRST; seed < FIRST + SEEDS; seed++) {
    test(`seed ${seed}`, async () => {
      const r = xorshift(seed * 7919);
      const setup = SETUPS[seed % SETUPS.length];
      const h = await mountStore(at(0));
      const trail: string[] = [];
      let settingsMoved = false;
      const fail = (msg: string) => {
        throw new Error(`seed ${seed}: ${msg}\n  trail: ${trail.join(' ; ')}`);
      };
      try {
        h.corrupt('by_heart', NO_AUTO_HEART);
        await h.restart();
        await h.act((s) => s.finishOnboarding({ ...DEFAULT_SETTINGS, ...setup.settings }, setup.parts));
        if (setup.init) await setup.init(h);
        const day = { n: 0 };
        const memo: Memo = {};
        for (let i = 0; i < STEPS; i++) {
          const before = { day: dayKey(Date.now()), done: new Map(h.store.plan.filter((t) => t.done).map((t) => [t.id, recordOf(t)])) };
          const act = pick(r, actions(r, h, day, memo));
          trail.push(act.name);
          try {
            await act.run(h);
          } catch (e) {
            fail(`step ${i} ${act.name} threw ${(e as Error).message}`);
          }
          // A change of minutes or focus after something is recited applies from tomorrow (today is not rebuilt): the
          // limit is checked against today's minutes from the next rebuild on.
          if (/^(minutes|focus)/.test(act.name)) settingsMoved = true;
          if (act.name === 'nextDay') settingsMoved = false;
          const v = violations(h.store, !settingsMoved);
          if (v.length) fail(`after step ${i} [${act.name}]: ${[...new Set(v)].slice(0, 5).join(' | ')}`);
          // A completed task is a frozen record: the same day, it stays done exactly as it was (unless history was rewritten).
          if (!act.rewrites && dayKey(Date.now()) === before.day) {
            for (const [id, rec] of before.done) {
              const now = h.store.plan.find((t) => t.id === id);
              if (!now || !now.done || recordOf(now) !== rec) fail(`after step ${i} [${act.name}]: done task ${id} changed: ${rec} -> ${now ? recordOf(now) : 'gone'}`);
            }
          }
          // A relaunch after the step builds the same day (P3), and keeps the invariants (E35 fixed: no exclusion).
          if (act.name !== 'restart' && r() < (LONG ? 0.25 : 0.5)) {
            const key = planKey(h.store.plan);
            await h.restart();
            if (planKey(h.store.plan) !== key) fail(`after step ${i} [${act.name}]: a relaunch changed the plan\n  ${key}\n  ${planKey(h.store.plan)}`);
          }
        }
      } finally {
        await closeStore(h);
      }
    }, 600_000);
  }
});
