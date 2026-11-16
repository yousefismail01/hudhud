/**
 * Announcements: posted by a group's owner and admins (a class's teachers),
 * read by its members, with an unread count; deleted, reported; the limits.
 */
import { deleteAccountRow } from '@/lib/account-api';
import * as api from '@/lib/social/api';
import { LIMITS } from '@/lib/social/types';
import { REPORT_REASONS } from '@/lib/social/words';

import { admin, ok, people, type Person, person } from './harness';
import { shareAll } from './scene';

const idOf = (result: api.PostResult) => {
  if (result.status !== 'ok') throw new Error(`expected ok, got ${result.status}`);
  return result.id;
};

async function page(who: Person, group: string, before: number | null = null) {
  const result = ok(await api.announcements(who.social, group, before));
  if (!result) throw new Error('not a member');
  return result;
}

describe('announcements in a group', () => {
  let owner: Person;
  let admin1: Person;
  let member: Person;
  let outsider: Person;
  let group: string;
  let first: string;
  let second: string;

  beforeAll(async () => {
    [owner, admin1, member, outsider] = await people('Announce Owner', 'Announce Admin', 'Announce Member', 'Announce Outsider');
    await shareAll(owner, admin1, member, outsider);
    const made = ok(await api.createGroup(owner.social, { kind: 'group', name: 'Announcing' }));
    if (made.status !== 'ok') throw new Error(made.status);
    group = made.id;
    for (const p of [admin1, member]) expect(ok(await api.joinGroup(p.social, made.code)).status).toBe('joined');
    expect(ok(await api.setMemberRole(owner.social, group, admin1.id, 'admin'))).toBe('ok');
  });

  it('the owner and admins post; members and outsiders cannot', async () => {
    expect(ok(await api.postAnnouncement(member.social, group, 'Hello'))).toEqual({ status: 'forbidden' });
    expect(ok(await api.postAnnouncement(outsider.social, group, 'Hello'))).toEqual({ status: 'forbidden' });
    first = idOf(ok(await api.postAnnouncement(owner.social, group, '  Juz 30 by Friday,\n in sha Allah.  ')));
    second = idOf(ok(await api.postAnnouncement(admin1.social, group, 'Circle moves to after Maghrib. السلام عليكم 🌙')));
    expect(first).not.toBe(second);
  });

  it('members read them newest first, with who posted and what they may do', async () => {
    const mine = await page(member, group);
    expect(mine).toMatchObject({ more: false, canPost: false, unread: 2 });
    expect(mine.items.map((a) => a.body)).toEqual(['Circle moves to after Maghrib. السلام عليكم 🌙', 'Juz 30 by Friday,  in sha Allah.']);
    expect(mine.items[0]).toMatchObject({ id: second, mine: false, canDelete: false, author: { id: admin1.id, displayName: 'Announce Admin', photo: null } });
    expect(mine.items[0].seq).toBeGreaterThan(mine.items[1].seq);
    expect(Math.abs(mine.items[0].at - Date.now())).toBeLessThan(60_000);

    const asAdmin = await page(admin1, group);
    expect(asAdmin).toMatchObject({ canPost: true, unread: 1 });
    expect(asAdmin.items.map((a) => [a.mine, a.canDelete])).toEqual([[true, true], [false, false]]);
    const asOwner = await page(owner, group);
    expect(asOwner.items.map((a) => [a.mine, a.canDelete])).toEqual([[false, true], [true, true]]);

    expect(ok(await api.announcements(outsider.social, group))).toBeNull();
  });

  it('the group’s page gets the latest two and the unread count; the hub gets the count', async () => {
    const extras = ok(await api.groupExtras(member.social, group));
    expect(extras).toMatchObject({ public: false, canPost: false, unread: 2 });
    expect(extras?.latest.map((a) => a.id)).toEqual([second, first]);
    expect(ok(await api.myGroupExtras(member.social))).toEqual([{ id: group, public: false, unread: 2 }]);
    expect(ok(await api.groupExtras(outsider.social, group))).toBeNull();
    expect(ok(await api.myGroupExtras(outsider.social))).toEqual([]);
  });

  it('reading marks them read; one’s own never count as unread', async () => {
    expect(ok(await api.markAnnouncementsRead(outsider.social, group))).toBe('forbidden');
    expect(ok(await api.markAnnouncementsRead(member.social, group))).toBe('ok');
    expect((await page(member, group)).unread).toBe(0);
    expect(ok(await api.myGroupExtras(member.social))[0].unread).toBe(0);
    const third = idOf(ok(await api.postAnnouncement(owner.social, group, 'A third')));
    expect((await page(member, group)).unread).toBe(1);
    expect((await page(owner, group)).unread).toBe(1);
    expect((await page(admin1, group)).unread).toBe(2);
    expect(ok(await api.deleteAnnouncement(owner.social, third))).toBe('ok');
    expect((await page(member, group)).unread).toBe(0);
  });

  it('refuses what is not an announcement: empty, too long, a link, a number, bad language', async () => {
    expect(ok(await api.postAnnouncement(owner.social, group, '   \n '))).toEqual({ status: 'bad' });
    expect(ok(await api.postAnnouncement(owner.social, group, 'x'.repeat(LIMITS.announcementLength + 1)))).toEqual({ status: 'bad' });
    expect(ok(await api.postAnnouncement(owner.social, group, 'Join at https://example.com/x'))).toEqual({ status: 'contact' });
    expect(ok(await api.postAnnouncement(owner.social, group, 'Text me on ٠٥٥٥ ١٢٣ ٤٥٦٧'))).toEqual({ status: 'contact' });
    expect(ok(await api.postAnnouncement(owner.social, group, 'my insta is @someone'))).toEqual({ status: 'contact' });
    expect(ok(await api.postAnnouncement(owner.social, group, 'do your fucking review'))).toEqual({ status: 'language' });
    expect((await page(owner, group)).items).toHaveLength(2);
    // Ayah numbers, dates and ordinary sentences are not contact details.
    const fine = idOf(ok(await api.postAnnouncement(owner.social, group, 'Al-Baqara 142 to 152 by 12.03.2027. Done? Good.')));
    const full = idOf(ok(await api.postAnnouncement(owner.social, group, 'y'.repeat(LIMITS.announcementLength))));
    expect((await page(member, group)).items[0].body).toHaveLength(LIMITS.announcementLength);
    for (const id of [fine, full]) expect(ok(await api.deleteAnnouncement(owner.social, id))).toBe('ok');
  });

  it('one deletes one’s own; the owner deletes any; nobody else', async () => {
    expect(ok(await api.deleteAnnouncement(member.social, first))).toBe('forbidden');
    expect(ok(await api.deleteAnnouncement(outsider.social, first))).toBe('forbidden');
    expect(ok(await api.deleteAnnouncement(admin1.social, first))).toBe('forbidden');
    const mine = idOf(ok(await api.postAnnouncement(admin1.social, group, 'To be withdrawn')));
    // Demoted since: still theirs to delete.
    expect(ok(await api.setMemberRole(owner.social, group, admin1.id, 'member'))).toBe('ok');
    expect((await page(admin1, group)).items[0]).toMatchObject({ id: mine, mine: true, canDelete: true });
    expect(ok(await api.postAnnouncement(admin1.social, group, 'No longer allowed'))).toEqual({ status: 'forbidden' });
    expect(ok(await api.deleteAnnouncement(admin1.social, mine))).toBe('ok');
    expect(ok(await api.deleteAnnouncement(admin1.social, mine))).toBe('forbidden');
    expect(ok(await api.setMemberRole(owner.social, group, admin1.id, 'admin'))).toBe('ok');
    expect(ok(await api.deleteAnnouncement(owner.social, second))).toBe('ok');
    expect((await page(member, group)).items.map((a) => a.id)).toEqual([first]);
  });

  it('any member reports one, for any reason the screen offers; the report keeps the words', async () => {
    expect(ok(await api.reportAnnouncement(outsider.social, first, 'spam'))).toBe('forbidden');
    // announcements.tsx offers every reason but "Name or handle".
    for (const reason of REPORT_REASONS.filter((r) => r !== 'name')) {
      expect(`${reason}: ${ok(await api.reportAnnouncement(member.social, first, reason, reason === 'other' ? 'a note' : null))}`).toBe(`${reason}: ok`);
    }
    expect(ok(await api.reportAnnouncement(member.social, first, 'nonsense' as never))).toBe('bad');
    expect(ok(await api.reportAnnouncement(member.social, '00000000-0000-4000-8000-00000000dead', 'spam'))).toBe('forbidden');
    expect(admin(`select count(*) || ' ' || min(announcement_text) || ' ' || min(target_name) from public.reports where announcement_id = '${first}'`)).toBe('6 Juz 30 by Friday,  in sha Allah. Announcing');
    // Deleted afterwards: the report still says what it said.
    expect(ok(await api.deleteAnnouncement(owner.social, first))).toBe('ok');
    expect(admin(`select count(*) from public.reports where announcement_text = 'Juz 30 by Friday,  in sha Allah.'`)).toBe('6');
  });

  it('ten a day in a group, then “limited”', async () => {
    const before = Number(admin(`select count(*) from public.group_announcements where group_id = '${group}' and created_at > now() - interval '1 day'`));
    admin(`insert into public.group_announcements (group_id, author, body) select '${group}', '${owner.id}', 'Filler ' || n from generate_series(1, ${LIMITS.announcementsPerDay - 1 - before}) n`);
    expect(ok(await api.postAnnouncement(owner.social, group, 'The tenth')).status).toBe('ok');
    expect(ok(await api.postAnnouncement(owner.social, group, 'The eleventh'))).toEqual({ status: 'limited' });
    expect(ok(await api.postAnnouncement(admin1.social, group, 'Nor from an admin'))).toEqual({ status: 'limited' });
    // A day on, they may post again.
    admin(`update public.group_announcements set created_at = created_at - interval '25 hours' where group_id = '${group}'`);
    expect(ok(await api.postAnnouncement(admin1.social, group, 'A new day')).status).toBe('ok');
  });

  it('twenty a page, older ones by the cursor; the newest two hundred are kept', async () => {
    admin(`delete from public.group_announcements where group_id = '${group}'`);
    admin(`insert into public.group_announcements (group_id, author, body, created_at) select '${group}', '${owner.id}', 'Old ' || lpad(n::text, 3, '0'), now() - interval '10 days' from generate_series(1, ${LIMITS.announcementsKept}) n`);
    const newest = await page(member, group);
    expect(newest.items).toHaveLength(20);
    expect(newest.more).toBe(true);
    expect(newest.items[0].body).toBe('Old 200');
    expect(newest.unread).toBe(LIMITS.announcementsKept);
    const older = await page(member, group, newest.items[19].seq);
    expect(older.items.map((a) => a.body)).toEqual(Array.from({ length: 20 }, (_, i) => `Old ${String(180 - i).padStart(3, '0')}`));
    let cursor = older.items[19].seq;
    let seen = 40;
    for (;;) {
      const next = await page(member, group, cursor);
      seen += next.items.length;
      if (!next.more) break;
      cursor = next.items[next.items.length - 1].seq;
    }
    expect(seen).toBe(LIMITS.announcementsKept);
    // One more pushes the oldest out.
    expect(ok(await api.postAnnouncement(owner.social, group, 'Newest of all')).status).toBe('ok');
    expect(admin(`select count(*) from public.group_announcements where group_id = '${group}'`)).toBe(String(LIMITS.announcementsKept));
    expect(admin(`select count(*) from public.group_announcements where group_id = '${group}' and body = 'Old 001'`)).toBe('0');
    expect((await page(member, group)).items[0].body).toBe('Newest of all');
  });

  it('a removed member reads nothing more, and their read mark goes', async () => {
    expect(ok(await api.markAnnouncementsRead(member.social, group))).toBe('ok');
    expect(ok(await api.removeMember(owner.social, group, member.id))).toBe('ok');
    expect(ok(await api.announcements(member.social, group))).toBeNull();
    expect(ok(await api.groupExtras(member.social, group))).toBeNull();
    expect(ok(await api.markAnnouncementsRead(member.social, group))).toBe('forbidden');
    expect(admin(`select count(*) from public.group_announcement_reads where user_id = '${member.id}'`)).toBe('0');
  });
});

describe('announcements and the people around them', () => {
  it('a class: teachers and assistants post, students read', async () => {
    const [teacher, student] = await people('Announcing Teacher', 'Reading Student');
    await shareAll(student);
    const cls = ok(await api.createGroup(teacher.social, { kind: 'class', name: 'Class notices' }));
    if (cls.status !== 'ok') throw new Error(cls.status);
    expect(ok(await api.joinGroup(student.social, cls.code)).status).toBe('joined');
    const id = idOf(ok(await api.postAnnouncement(teacher.social, cls.id, 'No class on Eid')));
    expect(ok(await api.postAnnouncement(student.social, cls.id, 'Why not?'))).toEqual({ status: 'forbidden' });
    const seen = await page(student, cls.id);
    expect(seen.items).toHaveLength(1);
    expect(seen.items[0]).toMatchObject({ id, body: 'No class on Eid', canDelete: false, author: { id: teacher.id, photo: null } });
    expect(seen.unread).toBe(1);
  });

  it('is shown to a member who blocked its poster, and outlives the poster’s account without a name', async () => {
    const [owner, poster, reader] = await people('Staying Owner', 'Leaving Poster', 'Blocking Reader');
    await shareAll(owner, poster, reader);
    const made = ok(await api.createGroup(owner.social, { kind: 'group', name: 'Outliving' }));
    if (made.status !== 'ok') throw new Error(made.status);
    for (const p of [poster, reader]) expect(ok(await api.joinGroup(p.social, made.code)).status).toBe('joined');
    expect(ok(await api.setMemberRole(owner.social, made.id, poster.id, 'admin'))).toBe('ok');
    idOf(ok(await api.postAnnouncement(poster.social, made.id, 'From someone who will leave')));
    expect(ok(await api.blockUser(reader.social, poster.id))).toBe('ok');
    expect((await page(reader, made.id)).items[0]).toMatchObject({ body: 'From someone who will leave', author: { id: poster.id } });
    expect(await deleteAccountRow(poster.client)).toEqual({ status: 'ok' });
    const after = await page(reader, made.id);
    expect(after.items).toHaveLength(1);
    expect(after.items[0]).toMatchObject({ body: 'From someone who will leave', author: null, mine: false, canDelete: false });
    expect((await page(owner, made.id)).items[0].canDelete).toBe(true);
  });

  it('deleting the group takes its announcements', async () => {
    const owner = await person('Announce Then Delete');
    await shareAll(owner);
    const made = ok(await api.createGroup(owner.social, { kind: 'group', name: 'Short lived' }));
    if (made.status !== 'ok') throw new Error(made.status);
    idOf(ok(await api.postAnnouncement(owner.social, made.id, 'Soon gone')));
    expect(ok(await api.deleteGroup(owner.social, made.id))).toBe('ok');
    expect(admin(`select count(*) from public.group_announcements where group_id = '${made.id}'`)).toBe('0');
  });
});
