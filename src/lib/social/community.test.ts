import { dayKey, shiftDay } from '@/lib/strength';
import { NOW } from '@/lib/testing';

import { readAnnouncement, readAnnouncements, readDirectory, readGroupExtraBriefs, readGroupExtras } from './decode';
import { PREVIEW_IDS, previewAnnouncements, previewDirectory, previewExtraBriefs, previewExtras } from './fixtures';
import { whenWord } from './words';

const TODAY = dayKey(NOW);
const ID = '00000000-0000-4000-8000-000000000601';

describe('the directory of public groups', () => {
  it('lists a group’s name, look, line and size, and nothing of its members', () => {
    const directory = previewDirectory();
    expect(directory.groups).toHaveLength(6);
    expect(directory.more).toBe(true);
    for (const group of directory.groups) {
      expect(Object.keys(group).sort()).toEqual(['board', 'colour', 'description', 'emblem', 'full', 'id', 'joinable', 'member', 'members', 'name']);
    }
    const byName = (name: string) => directory.groups.find((g) => g.name === name)!;
    expect(byName('Juz Amma together')).toMatchObject({ full: true, joinable: false, members: 200 });
    expect(byName('Night readers')).toMatchObject({ full: false, joinable: false });
    expect(byName('Daily page').joinable).toBe(true);
    expect(byName('Fajr circle').member).toBe(true);
    expect(previewDirectory('page').groups.map((g) => g.name)).toEqual(['Daily page']);
    expect(previewDirectory('zzz').groups).toEqual([]);
  });

  it('drops what is malformed', () => {
    expect(readDirectory(null)).toBeNull();
    expect(readDirectory({ groups: [{ id: 'nope', name: 'x' }, { id: ID, name: '' }, { id: ID, name: 'Fine', members: -4, board: 'global' }] })).toEqual({
      groups: [{ id: ID, name: 'Fine', emblem: 0, colour: 0, description: null, board: 'noor_week', members: 0, joinable: true, full: false, member: false }],
      more: false,
    });
  });
});

describe('announcements', () => {
  it('reads who posted, when, and what the viewer may do', () => {
    const page = previewAnnouncements(PREVIEW_IDS.group, TODAY)!;
    expect(page.canPost).toBe(true);
    expect(page.items.map((a) => a.seq)).toEqual([99, 98, 97, 96]);
    expect(page.items[0]).toMatchObject({ mine: true, canDelete: true });
    expect(page.items[1].author?.displayName).toBe('Maryam');
    // The owner may delete anyone's; a poster whose account is gone has no name.
    expect(page.items[1].canDelete).toBe(true);
    expect(page.items[3].author).toBeNull();
    const member = previewAnnouncements(PREVIEW_IDS.group, TODAY, true)!;
    expect(member.canPost).toBe(false);
    expect(member.items.every((a) => !a.canDelete && !a.mine)).toBe(true);
    expect(member.unread).toBe(1);
    expect(previewAnnouncements(PREVIEW_IDS.teaching, TODAY)!.items).toEqual([]);
    expect(previewAnnouncements('other', TODAY)).toBeNull();
  });

  it('gives a page its latest two', () => {
    const extras = previewExtras(PREVIEW_IDS.group, TODAY)!;
    expect(extras.public).toBe(true);
    expect(extras.latest).toHaveLength(2);
    expect(previewExtras(PREVIEW_IDS.attending, TODAY)).toMatchObject({ public: false, canPost: false, unread: 1 });
    expect(readGroupExtras({ latest: [1, 2, 3] })).toEqual({ public: false, canPost: false, unread: 0, latest: [] });
    expect(previewExtraBriefs().find((b) => b.id === PREVIEW_IDS.attending)).toEqual({ id: PREVIEW_IDS.attending, public: false, unread: 1 });
    expect(readGroupExtraBriefs([{ id: 'x' }, null])).toEqual([]);
  });

  it('refuses a malformed one', () => {
    const good = { id: ID, seq: 3, body: 'Class on Friday.', at: '2026-11-16T09:30:00Z' };
    expect(readAnnouncement(good)).toMatchObject({ seq: 3, body: 'Class on Friday.', author: null, mine: false, canDelete: false });
    expect(readAnnouncement({ ...good, body: '   ' })).toBeNull();
    expect(readAnnouncement({ ...good, body: 'x'.repeat(501) })).toBeNull();
    expect(readAnnouncement({ ...good, seq: 0 })).toBeNull();
    expect(readAnnouncement({ ...good, at: 'yesterday' })).toBeNull();
    expect(readAnnouncement({ ...good, body: 'line\none' })!.body).toBe('line one');
    expect(readAnnouncements({ items: [good, 'x'], more: true, can_post: true, unread: 2 })).toMatchObject({ more: true, canPost: true, unread: 2 });
    expect(readAnnouncements(7)).toBeNull();
  });

  it('says when in a word', () => {
    expect(whenWord(NOW, NOW)).toBe('Today');
    expect(whenWord(NOW - 86_400_000, NOW)).toBe('Yesterday');
    expect(whenWord(new Date(`${shiftDay(TODAY, -13)}T12:00:00`).getTime(), NOW)).toBe('Nov 3');
  });
});
