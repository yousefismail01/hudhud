import { juzRange, passageOfAyah, passageRange, surahRange } from '@/data/quran';

import { ayahHifz, taskOfAyah, tasksOnPage } from './mushaf-hifz';
import { DEFAULT_SETTINGS, passageOutlook, type Task } from './plan';
import { NOW, snapshotOf } from './testing';

const naba = surahRange(78);
const task = (kind: Task['kind'], start: number, end: number, done = false) => ({ id: kind, kind, title: '', subtitle: '', ranges: [{ start, end }], done }) as unknown as Task;
const outlookOf = (snapshot: ReturnType<typeof snapshotOf>) => new Map(passageOutlook(snapshot, DEFAULT_SETTINGS, NOW).map((o) => [o.passage, o]));

describe('the mushaf and the plan', () => {
  it('finds the pending task an ayah or a page is in', () => {
    const plan = [task('old', naba.start, naba.start + 10), task('new', naba.end - 3, naba.end, true)];
    expect(taskOfAyah(plan, naba.start + 5)?.kind).toBe('old');
    expect(taskOfAyah(plan, naba.end)).toBeNull();
    expect(tasksOnPage(plan, { start: naba.start + 8, end: naba.start + 20 }).map((t) => t.kind)).toEqual(['old']);
    expect(tasksOnPage(plan, { start: 1, end: 7 })).toEqual([]);
  });

  it('says where an ayah stands', () => {
    const none = snapshotOf([]);
    expect(ayahHifz(none, 1, NOW, outlookOf(none), [])).toMatchObject({ line: 'Not memorized yet', notStarted: true, section: passageRange(passageOfAyah(1)) });
    const held = snapshotOf([{ ranges: [juzRange(30)], strength: 0.9, reviewedDaysAgo: 1 }]);
    const line = ayahHifz(held, naba.start, NOW, outlookOf(held), []).line;
    expect(line).toMatch(/^Memorized(, (due for review|back (tomorrow|in \d+ days)))?$/);
    const slipping = snapshotOf([{ ranges: [juzRange(30)], strength: 0.15, reviewedDaysAgo: 40 }]);
    expect(ayahHifz(slipping, naba.start, NOW, outlookOf(slipping), []).line).toBe('Slipping');
    expect(ayahHifz(held, naba.start, NOW, outlookOf(held), [task('old', naba.start, naba.end)])).toMatchObject({ line: "In today's old review", tone: 'emerald' });
  });
});
