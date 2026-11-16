import { skipTask } from '@/lib/agenda';
import { buildPlan, DEFAULT_SETTINGS, NO_AGENDA } from '@/lib/plan';
import { serialQueue } from '@/lib/queue';
import { applyRecitation } from '@/lib/recitation';
import { dayKey } from '@/lib/strength';
import { juz, NOW, snapshotOf } from '@/lib/testing';

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('serialQueue', () => {
  test('jobs run one at a time, in the order asked, whatever each one awaits', async () => {
    const run = serialQueue();
    const events: string[] = [];
    const job = (name: string, waits: number) => async () => {
      events.push(`${name} start`);
      for (let i = 0; i < waits; i++) await tick();
      events.push(`${name} end`);
      return name;
    };
    const results = await Promise.all([run(job('a', 3)), run(job('b', 0)), run(job('c', 1))]);
    expect(results).toEqual(['a', 'b', 'c']);
    expect(events).toEqual(['a start', 'a end', 'b start', 'b end', 'c start', 'c end']);
  });

  test('a failed job rejects only itself', async () => {
    const run = serialQueue();
    const first = run(async () => {
      throw new Error('disk full');
    });
    const second = run(async () => 'ok');
    await expect(first).rejects.toThrow('disk full');
    await expect(second).resolves.toBe('ok');
  });

  test('a recitation queued after a skip builds on the skip, so neither is lost', async () => {
    // The store's refs, as two actions started together would see them.
    const snapshot = snapshotOf([{ ranges: [juz(29), juz(30)], strength: 0.9, reviewedDaysAgo: 9 }]);
    const settings = { ...DEFAULT_SETTINGS, minutes: 30 };
    const refs = { agenda: NO_AGENDA, plan: buildPlan(snapshot, settings, NOW, NO_AGENDA) };
    const run = serialQueue();
    const skip = run(async () => {
      const next = skipTask(refs.agenda, refs.plan, 'new', NOW)!;
      await tick(); // the save
      refs.agenda = next.agenda;
      refs.plan = next.plan;
    });
    const complete = run(async () => {
      // Read inside the job, as the store does.
      const before = refs.agenda;
      const task = refs.plan.find((t) => t.kind === 'old')!;
      const done = applyRecitation({ snapshot, task, rating: 'solid', time: NOW, startedAt: 0, day: dayKey(NOW), settings, log: [] });
      await tick(); // the save
      refs.agenda = done.walk !== null ? { ...before, walk: done.walk } : before;
      refs.plan = refs.plan.map((t) => (t.id === task.id ? done.doneTask : t));
    });
    await Promise.all([skip, complete]);
    expect(refs.agenda.skipped.tasks.map((t) => t.kind)).toEqual(['new']);
    expect(refs.agenda.walk).not.toBeNull();
    expect(refs.plan.some((t) => t.kind === 'new')).toBe(false);
    expect(refs.plan.find((t) => t.kind === 'old')!.done).toBe(true);
  });
});
