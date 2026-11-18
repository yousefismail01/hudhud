/**
 * `npm run bench`: the store end to end over a real (in-memory) SQLite database
 * holding a fixture reciter (lib/perf-fixtures): how long the launch (`hydrate`)
 * and each main action take, how many times the provider publishes, and how many
 * times each derived value (the store's useMemos) is worked out per action, with
 * the time it took. Instrumented here, by wrapping the functions the store
 * imports; nothing in the app is changed. Prints a table; asserts nothing about
 * time (that is machine-dependent), only that the actions did what they should.
 */
import { juzRange } from '@/data/quran';
import { importAll, migrate } from '@/lib/db';
import { PERF_NOW, perfReciters, type Reciter } from '@/lib/perf-fixtures';
import { AyahState, DAY_MS } from '@/lib/strength';
import { createTestDb, openRaw } from '@/lib/testing-db';
import { closeStore, type Harness, mountStore } from '@/state/testing-store';

// Every derived value the store works out on a change, wrapped to count calls and time them.
const mockCounts = new Map<string, { calls: number; ms: number }>();
function mockWrap<F extends (...args: never[]) => unknown>(name: string, fn: F): F {
  const { performance: hr } = jest.requireActual<{ performance: { now: () => number } }>('perf_hooks');
  return ((...args: never[]) => {
    const t0 = hr.now();
    try {
      return fn(...args);
    } finally {
      const c = mockCounts.get(name) ?? { calls: 0, ms: 0 };
      c.calls++;
      c.ms += hr.now() - t0;
      mockCounts.set(name, c);
    }
  }) as F;
}
function mockModule(path: string, names: string[]) {
  const actual = jest.requireActual<Record<string, unknown>>(path);
  const out: Record<string, unknown> = { ...actual };
  for (const n of names) out[n] = mockWrap(n, actual[n] as (...args: never[]) => unknown);
  return out;
}
jest.mock('@/lib/plan', () => mockModule('@/lib/plan', ['planStatus', 'focusOffered', 'buildPlan', 'rebuildPlan']));
jest.mock('@/lib/extra', () => mockModule('@/lib/extra', ['extraChoices']));
jest.mock('@/lib/agenda', () => mockModule('@/lib/agenda', ['asideViews', 'returnedViews', 'todayOnlyOffered', 'settleAgenda']));
jest.mock('@/lib/guidance', () => mockModule('@/lib/guidance', ['guidanceOf']));
jest.mock('@/lib/away', () => mockModule('@/lib/away', ['awayOf']));
jest.mock('@/lib/game', () => mockModule('@/lib/game', ['streakFor', 'longestStreak']));
jest.mock('@/lib/heart', () => mockModule('@/lib/heart', ['heartViews', 'heartSuggestion']));
jest.mock('@/lib/khatm', () => mockModule('@/lib/khatm', ['readingToday']));
jest.mock('@/lib/pause', () => mockModule('@/lib/pause', ['pauseView']));
jest.mock('@/lib/snapshot', () => mockModule('@/lib/snapshot', ['withHeart', 'withRows']));
jest.mock('@/emblems/tiers', () => mockModule('@/emblems/tiers', ['reconcileHolds']));

const { performance: hr } = jest.requireActual<{ performance: { now: () => number } }>('perf_hooks');

type Slices = Harness['sliceRenders'];
type Row = { reciter: string; step: string; ms: number; renders: number; slices: Slices; counts: Map<string, { calls: number; ms: number }> };
const rows: Row[] = [];

async function seeded(r: Reciter): Promise<ReturnType<typeof openRaw>> {
  const raw = openRaw();
  const adapter = createTestDb(raw);
  await migrate(adapter.db);
  await importAll(adapter.db, r.dump, () => false);
  return raw;
}

async function step(h: Harness, reciter: string, name: string, fn: () => Promise<unknown>) {
  mockCounts.clear();
  const before = h.renders;
  const slices = h.sliceRenders;
  const t0 = hr.now();
  await fn();
  const after = h.sliceRenders;
  const moved = Object.fromEntries(Object.entries(after).map(([k, v]) => [k, v - slices[k as keyof Slices]])) as Slices;
  rows.push({ reciter, step: name, ms: hr.now() - t0, renders: h.renders - before, slices: moved, counts: new Map(mockCounts) });
}

const ORDER = ['planStatus', 'focusOffered', 'extraChoices', 'guidanceOf', 'asideViews', 'awayOf', 'streakFor', 'longestStreak', 'heartSuggestion', 'heartViews', 'readingToday', 'withHeart', 'reconcileHolds', 'settleAgenda', 'buildPlan', 'rebuildPlan', 'withRows'];

function table(): string {
  const lines = ['reciter      step                      ms  renders  a/t/p/s  derived values worked out (calls × ms)'];
  for (const r of rows) {
    const parts = ORDER.filter((n) => r.counts.has(n)).map((n) => `${n} ${r.counts.get(n)!.calls}×${r.counts.get(n)!.ms.toFixed(1)}`);
    lines.push(`${r.reciter.padEnd(12)} ${r.step.padEnd(22)} ${r.ms.toFixed(0).padStart(6)} ${String(r.renders).padStart(8)}  ${`${r.slices.actions}/${r.slices.today}/${r.slices.progress}/${r.slices.settings}`.padEnd(7)}  ${parts.join(', ')}`);
  }
  return lines.join('\n');
}

describe('the store end to end', () => {
  afterAll(() => process.stdout.write(`\n${table()}\n\n`));

  for (const name of ['10 juz', '30 juz, 2y']) {
    it(`${name}: launch and the main actions`, async () => {
      const r = perfReciters().find((x) => x.name === name)!;
      const raw = await seeded(r);
      let h!: Harness;
      mockCounts.clear();
      const t0 = hr.now();
      h = await mountStore(PERF_NOW + 60_000, raw);
      rows.push({ reciter: name, step: 'launch (hydrate)', ms: hr.now() - t0, renders: h.renders, slices: h.sliceRenders, counts: new Map(mockCounts) });
      try {
        expect(h.store.ready).toBe(true);
        expect(h.store.onboarded).toBe(true);
        const first = h.store.plan.find((t) => !t.done)!;
        await step(h, name, 'skipTask', () => h.act((s) => s.skipTask(first.id)));
        expect(h.store.skippedToday.length).toBe(1);
        await step(h, name, 'undoSkip', () => h.act((s) => s.undoSkip(first.id)));
        const again = h.store.plan.find((t) => !t.done)!;
        await step(h, name, 'completeTask', () => h.act((s) => s.completeTask(again.id, 'solid', PERF_NOW, 300)));
        await step(h, name, 'updateSettings', () => h.act((s) => s.updateSettings({ ...s.settings, minutes: s.settings.minutes + 5 })));
        const j = juzRange(30);
        const edit = Array.from({ length: 20 }, (_, i) => ({ ayah_id: j.start + i, state: AyahState.Memorized, strength: 0.6, last_reviewed_at: PERF_NOW, memorized_at: 0, updated_at: PERF_NOW }));
        await step(h, name, 'editMemorized', () => h.act((s) => s.editMemorized(edit)));
        await step(h, name, 'startPause', () => h.act((s) => s.startPause(7)));
        await step(h, name, 'endPause', () => h.act((s) => s.endPause()));
        for (const t of h.store.plan.filter((x) => !x.done)) await h.act((s) => s.completeTask(t.id, 'solid', PERF_NOW, 300));
        await step(h, name, 'doMore (review)', () => h.act((s) => s.doMore('review')));
        // Twenty minutes in the background, then back: the clock refreshes.
        await h.background();
        h.setTime(Date.now() + 20 * 60_000);
        await step(h, name, 'foreground (+20 min)', () => h.foreground());
        await step(h, name, 'next day (midnight)', () => h.advanceTo(PERF_NOW + DAY_MS));
      } finally {
        await closeStore(h);
      }
    });
  }
});
