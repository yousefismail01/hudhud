import { surahRange } from '@/data/quran';
import { NO_KHATM } from '@/lib/khatm';
import { DEFAULT_SETTINGS } from '@/lib/plan';
import { emptySnapshot, withRows } from '@/lib/snapshot';
import { AyahState } from '@/lib/strength';

import { buildExport, EXPORT_VERSION, exportFileName, exportText, progressOf } from './export';
import { NOW, rowsFor, snapshotOf } from './testing';

const DAY = 86_400_000;
const log = [{ day: '2026-11-15', kind: 'new', title: 'An-Naas', rating: 'solid', noor: 20, at: NOW - DAY }];

describe('progressOf', () => {
  it('is empty when nothing is recorded', () => {
    expect(progressOf(emptySnapshot())).toEqual([]);
  });

  it('lists each recorded ayah once, in mushaf order, by surah and verse', () => {
    const rows = progressOf(snapshotOf([{ ranges: [surahRange(114), surahRange(1)], strength: 0.5, reviewedDaysAgo: 2, learnedDaysAgo: 10 }]));
    expect(rows).toHaveLength(7 + 6);
    expect(rows[0]).toEqual({ ayah: 1, surah: 1, verse: 1, state: 'memorized', strength: 0.5, lastReviewedAt: NOW - 2 * DAY, memorizedAt: NOW - 10 * DAY });
    expect(rows.at(-1)).toMatchObject({ ayah: 6236, surah: 114, verse: 6 });
    expect(rows.map((r) => r.ayah)).toEqual([...rows.map((r) => r.ayah)].sort((a, b) => a - b));
  });

  it('tells relearning and lines only tried from memorized', () => {
    const snapshot = withRows(emptySnapshot(), [
      ...rowsFor([surahRange(112)], { state: AyahState.Memorizing, strength: 0.3, last_reviewed_at: NOW, memorized_at: 0, updated_at: NOW }),
      ...rowsFor([surahRange(113)], { state: AyahState.NotStarted, strength: 0, last_reviewed_at: NOW, memorized_at: 0, updated_at: NOW }),
    ]);
    const rows = progressOf(snapshot);
    expect(rows).toHaveLength(4 + 5);
    expect(rows.filter((r) => r.surah === 112).every((r) => r.state === 'memorizing')).toBe(true);
    expect(rows.filter((r) => r.surah === 113).every((r) => r.state === 'tried')).toBe(true);
  });
});

describe('buildExport', () => {
  const source = {
    snapshot: snapshotOf([{ ranges: [surahRange(114)], strength: 0.9, reviewedDaysAgo: 1 }]),
    settings: DEFAULT_SETTINGS,
    log,
    khatm: NO_KHATM,
    now: NOW,
    appVersion: '1.0.0',
  };

  it('carries settings, progress, the log and the khatm, and nothing else', () => {
    const data = buildExport(source);
    expect(Object.keys(data).sort()).toEqual(['app', 'exportedAt', 'format', 'khatm', 'log', 'progress', 'settings', 'version']);
    expect(data.format).toBe('hudhud-export');
    expect(data.version).toBe(EXPORT_VERSION);
    expect(data.exportedAt).toBe(new Date(NOW).toISOString());
    expect(data.app).toEqual({ version: '1.0.0' });
    expect(data.settings).toEqual(DEFAULT_SETTINGS);
    expect(data.log).toEqual(log);
    expect(data.khatm).toEqual(NO_KHATM);
    expect(data.progress).toHaveLength(6);
  });

  it('round-trips through its text', () => {
    const data = buildExport(source);
    expect(JSON.parse(exportText(data))).toEqual(data);
  });

  it('does not hand out the store’s own log array', () => {
    expect(buildExport(source).log).not.toBe(log);
  });
});

describe('exportFileName', () => {
  it('names the file by the local day', () => {
    expect(exportFileName(NOW)).toBe('hudhud-2026-11-16.json');
  });
});
