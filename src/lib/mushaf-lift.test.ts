import { ayahLines, liftFor } from './mushaf-lift';
import { qcfPage, qcfPageRange } from './qcf';

describe('ayahLines', () => {
  it('finds the lines an ayah takes on its page', () => {
    const page = 50;
    const lines = qcfPage(page);
    const { start, end } = qcfPageRange(page);
    const first = ayahLines(lines, start);
    const last = ayahLines(lines, end);
    expect(first).not.toBeNull();
    expect(last).not.toBeNull();
    expect(first!.count).toBe(lines.length);
    expect(first!.first).toBeLessThanOrEqual(first!.last);
    // The page's last ayah ends on its last line.
    expect(last!.last).toBe(lines.length - 1);
    expect(first!.first).toBeLessThanOrEqual(last!.first);
  });

  it('is null for an ayah on another page', () => {
    expect(ayahLines(qcfPage(50), qcfPageRange(51).start)).toBeNull();
  });
});

describe('liftFor', () => {
  it('leaves an ayah already above the sheet where it is', () => {
    expect(liftFor({ top: 100, bottom: 140, sheetTop: 400, gap: 12 })).toBe(0);
    expect(liftFor({ top: 100, bottom: 388, sheetTop: 400, gap: 12 })).toBe(0);
  });

  it('lifts an ayah under the sheet just above it', () => {
    expect(liftFor({ top: 600, bottom: 640, sheetTop: 400, gap: 12 })).toBe(252);
  });

  it('never lifts the first line past the top edge', () => {
    // A long ayah: its beginning stays in view, the rest may run under the sheet.
    expect(liftFor({ top: 120, bottom: 700, sheetTop: 400, gap: 12 })).toBe(108);
    expect(liftFor({ top: 5, bottom: 700, sheetTop: 400, gap: 12 })).toBe(0);
  });
});
