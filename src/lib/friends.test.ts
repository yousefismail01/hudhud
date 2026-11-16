import {
  ago,
  decodeUpdate,
  isQuiet,
  encodeUpdate,
  type Friend,
  type FriendUpdate,
  hueIndex,
  makeUpdate,
  MAX_FRIENDS,
  mergeFriend,
  newProfileId,
  readFriends,
  removeFriend,
} from '@/lib/friends';

const base: FriendUpdate = { v: 1, id: 'a1b2c3d4e5f60718', name: 'Amina', at: 1_700_000_000_000, streak: 12, pages: 42.5, level: 3, share: 'summary' };
const full: FriendUpdate = { ...base, share: 'full', today: [{ kind: 'new', title: 'Al-Mulk 1–10', rating: 'solid' }] };

/** Encodes any object the way a tampered link would carry it. */
const raw = (value: unknown) => encodeUpdate(value as FriendUpdate);

describe('encode and decode', () => {
  it('round-trips a summary update', () => expect(decodeUpdate(encodeUpdate(base))).toEqual(base));
  it('round-trips a full update', () => expect(decodeUpdate(encodeUpdate(full))).toEqual(full));
  it('round-trips non-Latin names', () => {
    const u = { ...base, name: 'عبد الله 🌙' };
    expect(decodeUpdate(encodeUpdate(u))?.name).toBe('عبد الله 🌙');
  });
  it('is URL-safe', () => expect(encodeUpdate({ ...full, name: '>>>???~~~ÿÿ' })).toMatch(/^[A-Za-z0-9_-]+$/));
});

describe('decodeUpdate rejects', () => {
  it.each([
    ['null', null],
    ['a number', 42],
    ['an empty string', ''],
    ['garbage', 'not base64 at all!!'],
    ['base64 of non-JSON', raw('hello').slice(0, 3) + 'x'],
    ['an oversized string', 'A'.repeat(5000)],
    ['an impossible length', 'AAAAA'],
  ])('%s', (_label, input) => expect(decodeUpdate(input)).toBeNull());

  it('a JSON array or primitive', () => {
    expect(decodeUpdate(raw([1, 2]))).toBeNull();
    expect(decodeUpdate(raw('text'))).toBeNull();
  });
  it('a wrong version', () => expect(decodeUpdate(raw({ ...base, v: 2 }))).toBeNull());
  it('a bad id', () => {
    expect(decodeUpdate(raw({ ...base, id: 'ZZZ' }))).toBeNull();
    expect(decodeUpdate(raw({ ...base, id: 7 }))).toBeNull();
    expect(decodeUpdate(raw({ ...base, id: 'a'.repeat(33) }))).toBeNull();
  });
  it('an empty, blank or overlong name', () => {
    expect(decodeUpdate(raw({ ...base, name: '' }))).toBeNull();
    expect(decodeUpdate(raw({ ...base, name: '   ' }))).toBeNull();
    expect(decodeUpdate(raw({ ...base, name: 'x'.repeat(41) }))).toBeNull();
    expect(decodeUpdate(raw({ ...base, name: 5 }))).toBeNull();
  });
  it('negative, infinite or non-numeric counts', () => {
    expect(decodeUpdate(raw({ ...base, streak: -1 }))).toBeNull();
    expect(decodeUpdate(raw({ ...base, level: '3' }))).toBeNull();
    expect(decodeUpdate(raw({ ...base, at: 0 }))).toBeNull();
    expect(decodeUpdate(raw({ ...base, streak: 1e308 * 10 }))).toBeNull();
  });
  it('more than 604 pages', () => {
    expect(decodeUpdate(raw({ ...base, pages: 605 }))).toBeNull();
    expect(decodeUpdate(raw({ ...base, pages: 604 }))?.pages).toBe(604);
  });
  it('an unknown share level', () => expect(decodeUpdate(raw({ ...base, share: 'all' }))).toBeNull());
  it('too many or malformed today items', () => {
    const item = { kind: 'new', title: 't', rating: 'solid' };
    expect(decodeUpdate(raw({ ...full, today: [item, item, item, item, item] }))).toBeNull();
    expect(decodeUpdate(raw({ ...full, today: [{ ...item, title: 'x'.repeat(81) }] }))).toBeNull();
    expect(decodeUpdate(raw({ ...full, today: [{ ...item, rating: 3 }] }))).toBeNull();
    expect(decodeUpdate(raw({ ...full, today: 'nope' }))).toBeNull();
    expect(decodeUpdate(raw({ ...full, today: [null] }))).toBeNull();
  });
  it('a tampered character', () => {
    const text = encodeUpdate(base);
    const flipped = text.slice(0, 5) + (text[5] === 'A' ? 'B' : 'A') + text.slice(6);
    expect(decodeUpdate(flipped)).toBeNull();
  });
});

describe('decodeUpdate cleans', () => {
  it('trims the name and strips control characters', () => expect(decodeUpdate(raw({ ...base, name: '  Am\u0007ina \n' }))?.name).toBe('Amina'));
  it('drops unknown fields', () => {
    const decoded = decodeUpdate(raw({ ...base, evil: '<script>', addedAt: 1 })) as Record<string, unknown>;
    expect(decoded.evil).toBeUndefined();
    expect(decoded.addedAt).toBeUndefined();
  });
  it('drops today from a summary update', () => expect(decodeUpdate(raw({ ...full, share: 'summary' }))?.today).toBeUndefined());
  it('accepts exactly 40 characters and 4 items', () => {
    const item = { kind: 'old', title: 'x'.repeat(80), rating: 'weak' };
    const decoded = decodeUpdate(raw({ ...full, name: 'n'.repeat(40), today: [item, item, item, item] }));
    expect(decoded?.name).toHaveLength(40);
    expect(decoded?.today).toHaveLength(4);
  });
});

describe('mergeFriend', () => {
  const now = 1_800_000_000_000;
  it('adds a new friend', () => {
    const [f] = mergeFriend([], base, now);
    expect(f).toEqual({ ...base, addedAt: now, receivedAt: now });
  });
  it('replaces with a newer update and keeps addedAt', () => {
    const first = mergeFriend([], base, now);
    const next = mergeFriend(first, { ...base, at: base.at + 1, streak: 13 }, now + 5);
    expect(next).toHaveLength(1);
    expect(next[0].streak).toBe(13);
    expect(next[0].addedAt).toBe(now);
    expect(next[0].receivedAt).toBe(now + 5);
  });
  it('ignores an older or repeated update', () => {
    const first = mergeFriend([], base, now);
    expect(mergeFriend(first, { ...base, at: base.at - 1, streak: 1 }, now + 5)).toBe(first);
    expect(mergeFriend(first, base, now + 5)).toBe(first);
  });
  it('caps the list, keeping the most recently received', () => {
    let list: Friend[] = [];
    for (let i = 0; i < MAX_FRIENDS + 3; i++) list = mergeFriend(list, { ...base, id: i.toString(16).padStart(16, '0') }, now + i);
    expect(list).toHaveLength(MAX_FRIENDS);
    expect(list.some((f) => f.id === '0'.repeat(16))).toBe(false);
    expect(list.some((f) => f.receivedAt === now + MAX_FRIENDS + 2)).toBe(true);
  });
});

describe('removeFriend', () => {
  it('removes by id and leaves others', () => {
    const list = mergeFriend(mergeFriend([], base, 1), { ...base, id: 'ffffffffffffffff' }, 2);
    expect(removeFriend(list, base.id).map((f) => f.id)).toEqual(['ffffffffffffffff']);
    expect(removeFriend(list, 'nobody')).toHaveLength(2);
  });
});

describe('makeUpdate', () => {
  const rows = [1, 2, 3, 4, 5].map((n) => ({ kind: 'new', title: `T${n}`, rating: 'solid' }));
  it('leaves out today when sharing a summary', () => {
    const u = makeUpdate({ id: base.id, name: ' Amina ', share: 'summary', streak: 2, pages: 3.14159, level: 1, todayRows: rows, now: 5 });
    expect(u).toEqual({ v: 1, id: base.id, name: 'Amina', at: 5, streak: 2, pages: 3.1, level: 1, share: 'summary' });
  });
  it('keeps the last four recitations when sharing everything, and decodes', () => {
    const u = makeUpdate({ id: base.id, name: 'Amina', share: 'full', streak: 2, pages: 3, level: 1, todayRows: rows, now: 5 });
    expect(u.today?.map((t) => t.title)).toEqual(['T2', 'T3', 'T4', 'T5']);
    expect(decodeUpdate(encodeUpdate(u))).toEqual(u);
  });
});

describe('helpers', () => {
  it('readFriends keeps valid saved friends and drops the rest', () => {
    const good = { ...base, addedAt: 1, receivedAt: 2 };
    expect(readFriends([good, { ...good, id: 'bad' }, null, 3])).toEqual([good]);
    expect(readFriends('nope')).toEqual([]);
  });
  it('newProfileId is 16 hex characters and accepted as an id', () => {
    const id = newProfileId();
    expect(id).toMatch(/^[0-9a-f]{16}$/);
    expect(decodeUpdate(encodeUpdate({ ...base, id }))).not.toBeNull();
  });
  it('hueIndex is stable and in range', () => {
    expect(hueIndex(base.id, 5)).toBe(hueIndex(base.id, 5));
    expect(hueIndex(base.id, 5)).toBeLessThan(5);
  });
});

describe('ago and isQuiet', () => {
  const now = 1_800_000_000_000;
  it('words the age of an update', () => {
    expect(ago(now, now)).toBe('just now');
    expect(ago(now - 60_000, now)).toBe('1 minute ago');
    expect(ago(now - 3 * 3_600_000, now)).toBe('3 hours ago');
    expect(ago(now - 49 * 3_600_000, now)).toBe('2 days ago');
    expect(ago(now + 5000, now)).toBe('just now');
  });
  it('is quiet after 24 hours', () => {
    expect(isQuiet({ at: now - 23 * 3_600_000 }, now)).toBe(false);
    expect(isQuiet({ at: now - 24 * 3_600_000 }, now)).toBe(true);
  });
});
