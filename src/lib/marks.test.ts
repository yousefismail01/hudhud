import { highlightMap, isBookmarked, MAX_MARKS, NO_MARKS, readMarks, withBookmark, withHighlight } from './marks';

const DAY = '2026-11-30';

describe('mushaf marks', () => {
  it('reads nothing or damage as no marks', () => {
    expect(readMarks(null)).toEqual(NO_MARKS);
    expect(readMarks('not json')).toEqual(NO_MARKS);
    expect(readMarks('42')).toEqual(NO_MARKS);
    expect(readMarks('{"bookmarks":"x"}')).toEqual(NO_MARKS);
  });

  it('drops malformed and repeated entries, keeps the rest', () => {
    const text = JSON.stringify({
      bookmarks: [{ ayah: 5, day: DAY }, { ayah: 5, day: DAY }, { ayah: 0, day: DAY }, { ayah: 9999, day: DAY }, { ayah: 7, day: 'today' }, null, { ayah: 8, day: DAY, extra: 1 }],
      highlights: [{ ayah: 3, color: 'gold', day: DAY }, { ayah: 4, color: 'pink', day: DAY }, { ayah: 3, color: 'blue', day: DAY }],
    });
    expect(readMarks(text)).toEqual({ bookmarks: [{ ayah: 5, day: DAY }, { ayah: 8, day: DAY }], highlights: [{ ayah: 3, color: 'gold', day: DAY }] });
  });

  it('toggles a bookmark, newest first, without touching the old value', () => {
    const one = withBookmark(NO_MARKS, 10, DAY);
    const two = withBookmark(one, 20, DAY);
    expect(two.bookmarks.map((b) => b.ayah)).toEqual([20, 10]);
    expect(isBookmarked(two, 10)).toBe(true);
    const off = withBookmark(two, 10, DAY);
    expect(isBookmarked(off, 10)).toBe(false);
    expect(two.bookmarks).toHaveLength(2);
    expect(NO_MARKS.bookmarks).toHaveLength(0);
  });

  it('sets, recolours and clears a highlight', () => {
    const gold = withHighlight(NO_MARKS, 3, 'gold', DAY);
    const blue = withHighlight(gold, 3, 'blue', DAY);
    expect(blue.highlights).toEqual([{ ayah: 3, color: 'blue', day: DAY }]);
    expect(highlightMap(blue).get(3)).toBe('blue');
    expect(withHighlight(blue, 3, null, DAY).highlights).toEqual([]);
  });

  it('round-trips through its own reader and stays capped', () => {
    let marks = NO_MARKS;
    for (let a = 1; a <= MAX_MARKS + 5; a++) marks = withBookmark(marks, a, DAY);
    expect(marks.bookmarks).toHaveLength(MAX_MARKS);
    expect(readMarks(JSON.stringify(marks))).toEqual(marks);
  });
});
