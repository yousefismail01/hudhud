/**
 * A group's khatm: started, juz taken, handed back, read and un-read, shared
 * out, reassigned, completed (the count goes up) or ended; what happens to a
 * member's juz when they go; and the board each member decodes.
 */
import * as api from '@/lib/social/api';
import type { GroupKhatmView, KhatmJuz } from '@/lib/social/decode';
import { PROBLEM_WORD } from '@/lib/social/filter';

import { admin, ok, people, type Person, person, serverDay } from './harness';
import { shareAll } from './scene';

async function view(who: Person, group: string): Promise<GroupKhatmView> {
  const v = ok(await api.groupKhatmView(who.social, group));
  if (!v) throw new Error('not a member');
  return v;
}

const start = async (who: Person, group: string, options: Parameters<typeof api.startGroupKhatm>[2] = {}) => {
  const started = ok(await api.startGroupKhatm(who.social, group, options));
  if (started.status !== 'ok') throw new Error(`start: ${started.status}`);
  return started.id;
};

const cell = (v: GroupKhatmView, juz: number): KhatmJuz | undefined => v.open?.juz.find((j) => j.juz === juz);
const holders = (v: GroupKhatmView) => {
  const count = new Map<string, number>();
  for (const j of v.open?.juz ?? []) count.set(j.who?.displayName ?? '?', (count.get(j.who?.displayName ?? '?') ?? 0) + 1);
  return Object.fromEntries([...count].sort());
};

describe('a group reads the Quran together', () => {
  let owner: Person;
  let admin1: Person;
  let reader: Person;
  let outsider: Person;
  let group: string;
  let code: string;
  let khatm: string;

  beforeAll(async () => {
    [owner, admin1, reader, outsider] = await people('Khatm Owner', 'Khatm Admin', 'Khatm Reader', 'Khatm Outsider');
    await shareAll(owner, admin1, reader, outsider);
    const made = ok(await api.createGroup(owner.social, { kind: 'group', name: 'Khatm circle' }));
    if (made.status !== 'ok') throw new Error(made.status);
    group = made.id;
    code = made.code;
    for (const p of [admin1, reader]) expect(ok(await api.joinGroup(p.social, code)).status).toBe('joined');
    expect(ok(await api.setMemberRole(owner.social, group, admin1.id, 'admin'))).toBe('ok');
  });

  it('before one is started there is nothing to see, and only members see that', async () => {
    expect(await view(reader, group)).toEqual({ count: 0, staff: false, open: null, last: null });
    expect((await view(admin1, group)).staff).toBe(true);
    expect(ok(await api.groupKhatmView(outsider.social, group))).toBeNull();
  });

  it('staff start it, with a title and a finish day; one at a time', async () => {
    expect(ok(await api.startGroupKhatm(reader.social, group))).toEqual({ status: 'forbidden' });
    expect(ok(await api.startGroupKhatm(outsider.social, group))).toEqual({ status: 'forbidden' });
    expect(ok(await api.startGroupKhatm(owner.social, group, { title: 'x'.repeat(41) }))).toEqual({ status: 'bad' });
    expect(ok(await api.startGroupKhatm(owner.social, group, { finish: serverDay(-5) }))).toEqual({ status: 'bad' });
    expect(ok(await api.startGroupKhatm(owner.social, group, { finish: serverDay(1200) }))).toEqual({ status: 'bad' });
    expect(await api.startGroupKhatm(owner.social, group, { title: 'The shit khatm' })).toEqual({ ok: false, offline: false, message: PROBLEM_WORD.language });
    khatm = await start(admin1, group, { title: '  Ramadan khatm ', finish: serverDay(30) });
    expect(ok(await api.startGroupKhatm(owner.social, group))).toEqual({ status: 'open' });
    expect(await view(reader, group)).toEqual({
      count: 0, staff: false, last: null,
      open: { id: khatm, title: 'Ramadan khatm', finishBy: serverDay(30), startedDay: serverDay(), juz: [] },
    });
  });

  it('a member takes a juz; the next to try finds it taken', async () => {
    expect(ok(await api.claimKhatmJuz(reader.social, khatm, 30))).toBe('ok');
    expect(ok(await api.claimKhatmJuz(reader.social, khatm, 30))).toBe('ok');
    expect(ok(await api.claimKhatmJuz(admin1.social, khatm, 30))).toBe('taken');
    expect(ok(await api.claimKhatmJuz(outsider.social, khatm, 1))).toBe('forbidden');
    expect(ok(await api.claimKhatmJuz(reader.social, khatm, 0))).toBe('bad');
    expect(ok(await api.claimKhatmJuz(reader.social, khatm, 31))).toBe('bad');
    expect(ok(await api.claimKhatmJuz(reader.social, '00000000-0000-4000-8000-00000000dead', 1))).toBe('forbidden');
    expect(cell(await view(reader, group), 30)).toEqual({ juz: 30, done: false, mine: true, who: { id: reader.id, displayName: 'Khatm Reader', handle: reader.profile.handle, avatar: reader.profile.avatar, photo: null } });
    expect(cell(await view(owner, group), 30)).toMatchObject({ mine: false, who: { id: reader.id } });
  });

  it('they mark it read, and not read again; only their own', async () => {
    expect(ok(await api.setKhatmJuzDone(admin1.social, khatm, 30, true))).toBe('none');
    expect(ok(await api.setKhatmJuzDone(reader.social, khatm, 29, true))).toBe('none');
    expect(ok(await api.setKhatmJuzDone(outsider.social, khatm, 30, true))).toBe('forbidden');
    expect(ok(await api.setKhatmJuzDone(reader.social, khatm, 30, true))).toBe('ok');
    expect(cell(await view(owner, group), 30)).toMatchObject({ done: true, who: { id: reader.id } });
    // Read: it cannot be handed back or given away.
    expect(ok(await api.releaseKhatmJuz(reader.social, khatm, 30))).toBe('none');
    expect(ok(await api.assignKhatmJuz(owner.social, khatm, 30, admin1.id))).toBe('done');
    expect(ok(await api.setKhatmJuzDone(reader.social, khatm, 30, false))).toBe('ok');
    expect(cell(await view(owner, group), 30)).toMatchObject({ done: false });
  });

  it('they hand one back, and it is open again', async () => {
    expect(ok(await api.releaseKhatmJuz(admin1.social, khatm, 30))).toBe('none');
    expect(ok(await api.releaseKhatmJuz(reader.social, khatm, 30))).toBe('ok');
    expect((await view(reader, group)).open?.juz).toEqual([]);
    expect(ok(await api.claimKhatmJuz(admin1.social, khatm, 30))).toBe('ok');
  });

  it('staff give a juz to a member, or reopen it', async () => {
    expect(ok(await api.assignKhatmJuz(reader.social, khatm, 1, reader.id))).toBe('forbidden');
    expect(ok(await api.assignKhatmJuz(owner.social, khatm, 1, outsider.id))).toBe('bad');
    expect(ok(await api.assignKhatmJuz(owner.social, khatm, 40, reader.id))).toBe('bad');
    expect(ok(await api.assignKhatmJuz(owner.social, khatm, 1, reader.id))).toBe('ok');
    // From one member to another.
    expect(ok(await api.assignKhatmJuz(admin1.social, khatm, 30, reader.id))).toBe('ok');
    let v = await view(reader, group);
    expect(v.open?.juz.map((j) => [j.juz, j.mine])).toEqual([[1, true], [30, true]]);
    expect(ok(await api.assignKhatmJuz(owner.social, khatm, 30, null))).toBe('ok');
    v = await view(reader, group);
    expect(v.open?.juz.map((j) => j.juz)).toEqual([1]);
  });

  it('staff share out what is open, evenly, keeping what was taken', async () => {
    expect(ok(await api.shareOutKhatm(reader.social, khatm))).toBe('forbidden');
    expect(ok(await api.shareOutKhatm(owner.social, khatm))).toBe('ok');
    const v = await view(owner, group);
    expect(v.open?.juz.map((j) => j.juz)).toEqual(Array.from({ length: 30 }, (_, i) => i + 1));
    expect(holders(v)).toEqual({ 'Khatm Admin': 10, 'Khatm Owner': 10, 'Khatm Reader': 10 });
    expect(cell(v, 1)?.who?.id).toBe(reader.id);
    // Again changes nothing.
    expect(ok(await api.shareOutKhatm(admin1.social, khatm))).toBe('ok');
    expect(holders(await view(owner, group))).toEqual({ 'Khatm Admin': 10, 'Khatm Owner': 10, 'Khatm Reader': 10 });
  });

  it('someone who leaves gives back what they had not read; what they read stays read, without a name', async () => {
    const mine = (await view(reader, group)).open!.juz.filter((j) => j.mine).map((j) => j.juz);
    expect(mine).toHaveLength(10);
    expect(ok(await api.setKhatmJuzDone(reader.social, khatm, mine[0], true))).toBe('ok');
    expect(ok(await api.setKhatmJuzDone(reader.social, khatm, mine[1], true))).toBe('ok');
    expect(ok(await api.leaveGroup(reader.social, group))).toBe('ok');
    const v = await view(owner, group);
    expect(v.open?.juz).toHaveLength(22);
    expect(cell(v, mine[0])).toEqual({ juz: mine[0], done: true, mine: false, who: null });
    expect(cell(v, mine[2])).toBeUndefined();
    expect(ok(await api.groupKhatmView(reader.social, group))).toBeNull();
    expect(ok(await api.claimKhatmJuz(reader.social, khatm, mine[2]))).toBe('forbidden');
    // Back in: what they read is still read; the rest is open to anyone.
    expect(ok(await api.joinGroup(reader.social, code)).status).toBe('joined');
    expect(cell(await view(reader, group), mine[0])).toMatchObject({ done: true, mine: true });
  });

  it('a removed member’s unread juz reopen too', async () => {
    const temp = await person('Khatm Temp');
    await shareAll(temp);
    expect(ok(await api.joinGroup(temp.social, code)).status).toBe('joined');
    const before = await view(owner, group);
    const free = Array.from({ length: 30 }, (_, i) => i + 1).filter((j) => !cell(before, j));
    expect(ok(await api.claimKhatmJuz(temp.social, khatm, free[0]))).toBe('ok');
    expect(ok(await api.claimKhatmJuz(temp.social, khatm, free[1]))).toBe('ok');
    expect(ok(await api.setKhatmJuzDone(temp.social, khatm, free[1], true))).toBe('ok');
    expect(ok(await api.removeMember(admin1.social, group, temp.id))).toBe('ok');
    const after = await view(owner, group);
    expect(cell(after, free[0])).toBeUndefined();
    expect(cell(after, free[1])).toEqual({ juz: free[1], done: true, mine: false, who: null });
  });

  it('the thirtieth juz read completes it: the count goes up and the next can start', async () => {
    expect(ok(await api.shareOutKhatm(owner.social, khatm))).toBe('ok');
    const all = (await view(owner, group)).open!.juz;
    expect(all).toHaveLength(30);
    const byId = new Map([owner, admin1, reader].map((p) => [p.id, p]));
    const answers: string[] = [];
    for (const j of all.filter((x) => !x.done)) {
      const who = byId.get(j.who!.id)!;
      answers.push(ok(await api.setKhatmJuzDone(who.social, khatm, j.juz, true)));
    }
    expect(answers.slice(0, -1).every((a) => a === 'ok')).toBe(true);
    expect(answers[answers.length - 1]).toBe('complete');

    const v = await view(reader, group);
    expect(v.count).toBe(1);
    expect(v.open).toBeNull();
    expect(v.last).toMatchObject({ id: khatm, title: 'Ramadan khatm', completedDay: serverDay() });
    const mine = await Promise.all([owner, admin1, reader].map(async (p) => (await view(p, group)).last!.mine));
    // The removed member's one read juz is nobody's now.
    expect(mine.reduce((a, b) => a + b, 0)).toBe(29);
    // Closed: nothing more can be written to it.
    expect(ok(await api.setKhatmJuzDone(reader.social, khatm, 1, false))).toBe('forbidden');
    expect(ok(await api.endGroupKhatm(owner.social, khatm))).toBe('forbidden');

    const next = await start(owner, group);
    expect(next).not.toBe(khatm);
    const again = await view(reader, group);
    expect(again).toMatchObject({ count: 1, open: { id: next, title: null, finishBy: null, juz: [] }, last: { id: khatm } });
    khatm = next;
  });

  it('staff end one without finishing it: the count does not move', async () => {
    expect(ok(await api.claimKhatmJuz(reader.social, khatm, 5))).toBe('ok');
    expect(ok(await api.endGroupKhatm(reader.social, khatm))).toBe('forbidden');
    expect(ok(await api.endGroupKhatm(admin1.social, khatm))).toBe('ok');
    expect(await view(reader, group)).toMatchObject({ count: 1, open: null });
    expect(ok(await api.endGroupKhatm(admin1.social, khatm))).toBe('forbidden');
  });

  it('five started in a day, then “limited”', async () => {
    // The limit counts khatms that still exist (completed or open): one ended is deleted and no longer counts.
    admin(`insert into public.group_khatms (group_id, completed_at) select '${group}', now() from generate_series(1, 4)`);
    expect(ok(await api.startGroupKhatm(owner.social, group))).toEqual({ status: 'limited' });
  });
});

describe('a class’s khatm', () => {
  it('is shared out among the students, and a student sees classmates’ juz as taken, without names', async () => {
    const [teacher, amina, bilal] = await people('Khatm Teacher', 'Khatm Amina', 'Khatm Bilal');
    await shareAll(amina, bilal);
    const cls = ok(await api.createGroup(teacher.social, { kind: 'class', name: 'Khatm class' }));
    if (cls.status !== 'ok') throw new Error(cls.status);
    for (const p of [amina, bilal]) expect(ok(await api.joinGroup(p.social, cls.code)).status).toBe('joined');
    expect(ok(await api.startGroupKhatm(amina.social, cls.id))).toEqual({ status: 'forbidden' });
    const khatm = await start(teacher, cls.id, { title: 'Class khatm' });
    expect(ok(await api.shareOutKhatm(teacher.social, khatm))).toBe('ok');

    const asTeacher = await view(teacher, cls.id);
    expect(asTeacher.staff).toBe(true);
    expect(holders(asTeacher)).toEqual({ 'Khatm Amina': 15, 'Khatm Bilal': 15 });

    const asAmina = await view(amina, cls.id);
    expect(asAmina.open?.juz).toHaveLength(30);
    expect(asAmina.open?.juz.filter((j) => j.mine)).toHaveLength(15);
    expect(asAmina.open?.juz.filter((j) => j.mine).every((j) => j.who?.id === amina.id)).toBe(true);
    expect(asAmina.open?.juz.filter((j) => !j.mine).every((j) => j.who === null)).toBe(true);

    // The class shows students to each other: now the names.
    expect(ok(await api.updateGroup(teacher.social, cls.id, { peers_visible: true }))).toBe('ok');
    expect((await view(amina, cls.id)).open?.juz.filter((j) => !j.mine).every((j) => j.who?.id === bilal.id)).toBe(true);
    // Unless one has blocked the other.
    expect(ok(await api.blockUser(bilal.social, amina.id))).toBe('ok');
    expect((await view(amina, cls.id)).open?.juz.filter((j) => !j.mine).every((j) => j.who === null)).toBe(true);
  });

  it('with no students yet, the teachers read', async () => {
    const teacher = await person('Lone Khatm Teacher');
    const cls = ok(await api.createGroup(teacher.social, { kind: 'class', name: 'Empty khatm class' }));
    if (cls.status !== 'ok') throw new Error(cls.status);
    const khatm = await start(teacher, cls.id);
    expect(ok(await api.shareOutKhatm(teacher.social, khatm))).toBe('ok');
    const v = await view(teacher, cls.id);
    expect(v.open?.juz.every((j) => j.mine)).toBe(true);
    expect(v.open?.juz).toHaveLength(30);
  });
});

describe('taking juz too fast', () => {
  it('a hundred and twenty claims an hour, then “limited”', async () => {
    const owner = await person('Khatm Hasty');
    await shareAll(owner);
    const made = ok(await api.createGroup(owner.social, { kind: 'group', name: 'Hasty khatm' }));
    if (made.status !== 'ok') throw new Error(made.status);
    const khatm = await start(owner, made.id);
    admin(`insert into public.rate_events (user_id, action) select '${owner.id}', 'khatm_claim' from generate_series(1, 120)`);
    expect(ok(await api.claimKhatmJuz(owner.social, khatm, 1))).toBe('limited');
  });
});
