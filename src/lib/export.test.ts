import { surahRange } from '@/data/quran';
import type { Dump } from '@/lib/backup';
import { DEFAULT_SETTINGS } from '@/lib/plan';
import { AyahState } from '@/lib/strength';

import { buildExport, EXPORT_VERSION, exportFileName, exportText, progressOf } from './export';
import { memorizedRows, NOW, rowsFor } from './testing';

const DAY = 86_400_000;
const log = [{ day: '2026-11-15', kind: 'new', title: 'An-Naas', rating: 'solid', noor: 20, at: NOW - DAY }];

describe('progressOf', () => {
  it('is empty when nothing is recorded', () => {
    expect(progressOf([])).toEqual([]);
  });

  it('lists each recorded ayah once, in mushaf order, by surah and verse', () => {
    const rows = progressOf(memorizedRows({ ranges: [surahRange(114), surahRange(1)], strength: 0.5, reviewedDaysAgo: 2, learnedDaysAgo: 10 }));
    expect(rows).toHaveLength(7 + 6);
    expect(rows[0]).toEqual({ ayah: 1, surah: 1, verse: 1, state: 'memorized', strength: 0.5, lastReviewedAt: NOW - 2 * DAY, memorizedAt: NOW - 10 * DAY });
    expect(rows.at(-1)).toMatchObject({ ayah: 6236, surah: 114, verse: 6 });
    expect(rows.map((r) => r.ayah)).toEqual([...rows.map((r) => r.ayah)].sort((a, b) => a - b));
  });

  it('tells relearning and lines only tried from memorized, and leaves out untouched rows', () => {
    const rows = progressOf([
      ...rowsFor([surahRange(112)], { state: AyahState.Memorizing, strength: 0.3, last_reviewed_at: NOW, memorized_at: 0, updated_at: NOW }),
      ...rowsFor([surahRange(113)], { state: AyahState.NotStarted, strength: 0, last_reviewed_at: NOW, memorized_at: 0, updated_at: NOW }),
      ...rowsFor([surahRange(111)], { state: AyahState.NotStarted, strength: 0, last_reviewed_at: 0, memorized_at: 0, updated_at: NOW }),
    ]);
    expect(rows).toHaveLength(4 + 5);
    expect(rows.filter((r) => r.surah === 112).every((r) => r.state === 'memorizing')).toBe(true);
    expect(rows.filter((r) => r.surah === 113).every((r) => r.state === 'tried')).toBe(true);
  });

  it('skips a row that is not an ayah', () => {
    expect(progressOf(rowsFor([{ start: 0, end: 0 }, { start: 6237, end: 6237 }], { state: AyahState.Memorized, strength: 1, last_reviewed_at: NOW, memorized_at: NOW, updated_at: NOW }))).toEqual([]);
  });
});

describe('buildExport', () => {
  const khatm = { current: null, completed: 2, lastFinished: '2026-10-01' };
  const dump: Dump = {
    progress: memorizedRows({ ranges: [surahRange(114)], strength: 0.9, reviewedDaysAgo: 1 }),
    log,
    plans: [{ day: '2026-11-16', json: '[]' }],
    settings: [
      { key: 'settings', value: JSON.stringify(DEFAULT_SETTINGS) },
      { key: 'khatm', value: JSON.stringify(khatm) },
      { key: 'onboarded', value: '1' },
      { key: 'damaged', value: '{not json' },
      { key: 'appearance', value: 'dark' },
      { key: 'backup_device', value: 'phone-aaaa' },
      { key: 'dev_flag', value: '1' },
    ],
  };

  it('carries progress, the log and every saved setting, and nothing else', () => {
    const data = buildExport(dump, NOW, '1.0.0');
    expect(Object.keys(data).sort()).toEqual(['app', 'exportedAt', 'format', 'log', 'progress', 'settings', 'version']);
    expect(data.format).toBe('hudhud-export');
    expect(data.version).toBe(EXPORT_VERSION);
    expect(data.exportedAt).toBe(new Date(NOW).toISOString());
    expect(data.app).toEqual({ version: '1.0.0' });
    expect(data.log).toEqual(log);
    expect(data.progress).toHaveLength(6);
    expect(data.settings.settings).toEqual(DEFAULT_SETTINGS);
    expect(data.settings.khatm).toEqual(khatm);
    expect(data.settings.onboarded).toBe(1);
  });

  it('keeps a value that is not JSON as its text', () => {
    expect(buildExport(dump, NOW, '1.0.0').settings.damaged).toBe('{not json');
  });

  it('leaves out what belongs to the phone', () => {
    expect(Object.keys(buildExport(dump, NOW, '1.0.0').settings).sort()).toEqual(['damaged', 'khatm', 'onboarded', 'settings']);
  });

  it('round-trips through its text', () => {
    const data = buildExport(dump, NOW, '1.0.0');
    expect(JSON.parse(exportText(data))).toEqual(data);
  });
});

describe('exportFileName', () => {
  it('names the file by the local day', () => {
    expect(exportFileName(NOW)).toBe('hudhud-2026-11-16.json');
  });
});
