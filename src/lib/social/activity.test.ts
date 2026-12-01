import { dayKey, shiftDay } from '@/lib/strength';
import { NOW } from '@/lib/testing';

import { entryLine, feedDay, groupFeed, MILESTONE_KINDS, milestoneWords, REACTION_WORD, reactionRefusal, REACTIONS, readFeed, withReaction } from './activity';
import { previewFeed } from './fixtures';

const TODAY = dayKey(NOW);
const profile = { id: '00000000-0000-4000-8000-000000000002', display_name: 'Maryam', handle: 'maryam_h', avatar: 3 };
const sql = (): string => jest.requireActual<{ readFileSync: (p: string, e: 'utf8') => string }>('fs').readFileSync('supabase/migrations/20261201110000_activity.sql', 'utf8');

describe('reading the feed', () => {
  it('reads what the server sends', () => {
    const feed = readFeed({
      sharing: true,
      feed: true,
      items: [{ id: 4, profile, mine: false, kind: 'juz', value: 30, day: TODAY, reactions: { mashaallah: 2 }, my_reaction: 'mashaallah', reactors: null }],
    })!;
    expect(feed.items[0]).toMatchObject({ id: 4, kind: 'juz', value: 30, reactions: { mashaallah: 2 }, myReaction: 'mashaallah', reactors: null });
  });

  it('drops what is malformed', () => {
    expect(readFeed(null)).toBeNull();
    const feed = readFeed({
      items: [
        { id: 1, profile, kind: 'noor', value: 3, day: TODAY },
        { id: 2, profile, kind: 'juz', value: 31, day: TODAY },
        { id: 3, profile, kind: 'surah', value: 2, day: 'today' },
        { id: 'x', profile, kind: 'surah', value: 2, day: TODAY },
        { id: 5, profile: {}, kind: 'surah', value: 2, day: TODAY },
        { id: 6, profile, kind: 'surah', value: 2, day: TODAY, reactions: { wow: 3, mashaallah: -1, barakallah: 2 }, my_reaction: 'wow', reactors: [{}, profile] },
      ],
    })!;
    // Noor is never a milestone; out-of-range values, bad days, ids and people are dropped; unknown words are not counted.
    expect(feed.items.map((i) => i.id)).toEqual([6]);
    expect(feed.items[0]).toMatchObject({ reactions: { barakallah: 2 }, myReaction: null, mine: false });
    expect(feed.items[0].reactors).toHaveLength(1);
    expect(feed.sharing).toBe(false);
  });
});

describe('grouping', () => {
  it('makes one entry of one person’s same kind on one day', () => {
    const entries = groupFeed(previewFeed(TODAY).items);
    const zayd = entries.filter((e) => e.profile.displayName === 'Zayd');
    expect(zayd).toHaveLength(1);
    expect(zayd[0].values).toEqual([112, 113, 114]);
    expect(zayd[0].id).toBe(3);
    expect(entries).toHaveLength(5);
  });
  it('keeps different days apart and the order as sent', () => {
    const base = readFeed({
      items: [
        { id: 1, profile, kind: 'surah', value: 114, day: TODAY },
        { id: 2, profile, kind: 'streak', value: 7, day: TODAY },
        { id: 3, profile, kind: 'surah', value: 113, day: shiftDay(TODAY, -1) },
      ],
    })!;
    expect(groupFeed(base.items).map((e) => e.id)).toEqual([1, 2, 3]);
  });
});

describe('words', () => {
  const entry = (kind: (typeof MILESTONE_KINDS)[number], ...values: number[]) => ({ kind, value: values[0], values });
  it('say what happened, plainly', () => {
    expect(milestoneWords(entry('surah', 113))).toBe('completed Al-Falaq');
    expect(milestoneWords(entry('surah', 113, 114))).toBe('completed Al-Falaq and An-Naas');
    expect(milestoneWords(entry('surah', 112, 113, 114))).toBe('completed 3 surahs');
    expect(milestoneWords(entry('juz', 30))).toBe('completed Juz 30');
    expect(milestoneWords(entry('juz', 29, 30))).toBe('completed Juz 29 and 30');
    expect(milestoneWords(entry('sections', 50))).toBe('kept 50 sections');
    expect(milestoneWords(entry('streak', 30))).toBe('reached a 30-day streak');
    expect(milestoneWords(entry('khatm', 1))).toBe('finished a khatm');
    expect(milestoneWords(entry('khatm', 3))).toBe('finished khatm 3');
  });
  it('name the viewer as You', () => {
    const [mine] = groupFeed(previewFeed(TODAY).items.filter((i) => i.mine));
    expect(entryLine(mine, 'Yousef')).toBe('You kept 50 sections');
  });
  it('say when', () => {
    expect(feedDay(TODAY, TODAY)).toBe('Today');
    expect(feedDay(shiftDay(TODAY, -1), TODAY)).toBe('Yesterday');
    expect(feedDay(shiftDay(TODAY, -3), TODAY)).toMatch(/day$/);
    expect(feedDay(shiftDay(TODAY, -9), TODAY)).toBe('9 days ago');
  });
  it('for every refusal', () => {
    for (const s of ['none', 'limited', 'sharing_off', 'bad']) expect(reactionRefusal(s)).not.toBeNull();
    expect(reactionRefusal('ok')).toBeNull();
  });
});

describe('reacting', () => {
  it('moves counts at once, and back', () => {
    const start = { reactions: { mashaallah: 1 }, myReaction: null };
    const one = withReaction(start, 'mashaallah');
    expect(one).toEqual({ reactions: { mashaallah: 2 }, myReaction: 'mashaallah' });
    const changed = withReaction(one, 'barakallah');
    expect(changed).toEqual({ reactions: { mashaallah: 1, barakallah: 1 }, myReaction: 'barakallah' });
    expect(withReaction(changed, null)).toEqual({ reactions: { mashaallah: 1 }, myReaction: null });
    expect(withReaction({ reactions: { keep_going: 1 }, myReaction: 'keep_going' }, null)).toEqual({ reactions: {}, myReaction: null });
    expect(start).toEqual({ reactions: { mashaallah: 1 }, myReaction: null });
  });
});

describe('the database agrees', () => {
  it('on the words and the kinds', () => {
    const text = sql();
    const list = (re: RegExp) => text.match(re)![1].split(',').map((k) => k.trim().replace(/'/g, '')).sort();
    expect(list(/kind text not null check \(kind in \(([^)]*)\)\),\n  value/)).toEqual([...MILESTONE_KINDS].sort());
    expect(list(/kind text not null check \(kind in \(('mashaallah'[^)]*)\)\)/)).toEqual([...REACTIONS].sort());
    expect(REACTIONS.every((r) => REACTION_WORD[r])).toBe(true);
  });
});
