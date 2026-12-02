/**
 * Sharing: the switch, what each audience is shown, the summary a real phone
 * builds (lib/social/summary) going up through lib/social/sync, and what each
 * kind of viewer then decodes (lib/social/decode).
 */
import { juzOfAyah, juzRange, passageRange, TOTAL_JUZ } from '@/data/quran';
import { MESSAGES } from '@/lib/account';
import { juzCounts } from '@/lib/outline';
import { overview } from '@/lib/overview';
import * as api from '@/lib/social/api';
import { currentJuz, currentPassage, juzPositions, passageStateOf, type SharedSummary, strengthOf, todayOf } from '@/lib/social/decode';
import { buildSummary, JUZ_SECTIONS } from '@/lib/social/summary';
import { NOTHING_SENT } from '@/lib/social/sync';
import { DEFAULT_SHOW, SHOW, SHOW_ALL, SHOW_MEMORIZED, withBits, withShow } from '@/lib/social/types';
import { dayKey, shiftDay } from '@/lib/strength';

import { admin, calls, ok, people, type Person, person, serverDay } from './harness';
import { befriend, type Phone, phoneInput, phoneLedger, phoneToday, share, shareAll, shareNow, upload, weekOf } from './scene';

/** A reciter two and a bit juz in: Juz 30 settled, Juz 29 kept, the start of Juz 28 being learnt. */
const RECITER: Phone = {
  parts: [
    { ranges: [juzRange(30)], strength: 0.97, reviewedDaysAgo: 3 },
    { ranges: [juzRange(29)], strength: 0.9, reviewedDaysAgo: 2, learnedDaysAgo: 40 },
    // Half of the first section of Juz 28: begun, not kept.
    { ranges: [{ start: passageRange(firstPassageOf(28)).start, end: passageRange(firstPassageOf(28)).start + 2 }], strength: 0.6, reviewedDaysAgo: 0, learnedDaysAgo: 0 },
  ],
  recited: [120, 80, 0, 60],
  // Today's one task recited: a day is done only when its plan is complete (lib/shown daySummary), never an empty plan.
  over: { plan: [{ done: true, minutes: 0 }] },
  streak: 2,
  bestStreak: 9,
  noor: 4321,
};

function firstPassageOf(juz: number): number {
  for (let p = 1; p <= 556; p++) if (juzOfAyah(passageRange(p).start) === juz) return p;
  throw new Error('no passage');
}

const summaryOf = (view: { summary: SharedSummary | null } | undefined): SharedSummary => {
  if (!view?.summary) throw new Error('no summary');
  return view.summary;
};

describe('the switch', () => {
  it('is off until turned on, then on with the defaults', async () => {
    const a = await person('Switch');
    expect(ok(await api.getSharing(a.social))).toEqual({ on: false, show: { ...DEFAULT_SHOW }, since: null });
    await shareNow(a);
    expect(ok(await api.getSharing(a.social))).toEqual({ on: true, show: { friends: 127, groups: 119, classes: 99 }, since: serverDay() });
    // The phone's defaults are the database's.
    expect(DEFAULT_SHOW).toEqual({ friends: 127, groups: 119, classes: 99 });
  });

  it('each audience changes alone, and an audience left out keeps its bits', async () => {
    const a = await person('Audiences');
    await share(a, { friends: withShow(SHOW_ALL, 'minutes', false) });
    expect(ok(await api.getSharing(a.social)).show).toEqual({ friends: 119, groups: 119, classes: 99 });
    await share(a, { groups: 0 });
    expect(ok(await api.getSharing(a.social)).show).toEqual({ friends: 119, groups: 0, classes: 99 });
    await share(a, { classes: withBits(99, SHOW_MEMORIZED, false) });
    expect(ok(await api.getSharing(a.social)).show).toEqual({ friends: 119, groups: 0, classes: 66 });
    for (const key of Object.keys(SHOW) as (keyof typeof SHOW)[]) {
      await share(a, { friends: SHOW[key] });
      expect(ok(await api.getSharing(a.social)).show.friends).toBe(SHOW[key]);
    }
    // Bits the database does not know are refused, and nothing changes.
    const bad = await api.setSharing(a.social, { friends: 128 });
    expect(bad).toMatchObject({ ok: false, offline: false, message: MESSAGES.generic });
    expect(ok(await api.getSharing(a.social)).show.friends).toBe(SHOW.noor);
  });

  it('nothing uploads while it is off, and the uploader is told to stop', async () => {
    const a = await person('Off');
    const result = await upload(a, RECITER);
    expect(result.outcome).toBe('stop');
    expect(result.sent).toEqual(NOTHING_SENT);
    expect(admin(`select count(*) from public.summaries where user_id = '${a.id}'`)).toBe('0');
    expect(ok(await api.recordActivity(a.social, { day: dayKey(Date.now()), minutes: 5, noor: 10, sectionsNew: 0, readLines: 0, recited: true }))).toBe('sharing_off');
  });
});

describe('a real phone’s summary, uploaded and read back by a friend', () => {
  let me: Person;
  let friend: Person;
  let seen: SharedSummary;
  const input = phoneInput(RECITER);

  beforeAll(async () => {
    [me, friend] = await people('Reciter', 'Friend');
    await shareAll(me, friend);
    await befriend(me, friend);
    expect((await upload(me, input)).outcome).toBe('done');
    seen = summaryOf(ok(await api.friendsView(friend.social)).friends[0]);
  });

  it('the totals are the app’s own counts', () => {
    const mine = overview(input.snapshot, input.now);
    expect(seen.sectionsKept).toBe(mine.sections);
    expect(seen.sectionsKept).toBe(JUZ_SECTIONS[29] + JUZ_SECTIONS[28]);
    expect(seen.juzComplete).toBe(2);
    expect(seen.juzKept).toEqual(Array.from({ length: TOTAL_JUZ }, (_, j) => juzCounts(input.snapshot, j + 1).passages.kept));
    expect(seen.noor).toBe(4321);
    expect(seen.level).toBe(Math.floor(4321 / 500) + 1);
    expect(seen.streak).toBe(2);
    expect(seen.bestStreak).toBe(9);
    expect(seen.goal).toBe('all');
    expect(seen.goalJuz).toEqual([]);
    expect(seen.show).toBe(127);
  });

  it('the day, today’s status and the last active day are the phone’s', () => {
    const today = dayKey(input.now);
    expect(seen.day).toBe(today);
    expect(seen.lastActive).toBe(today);
    expect(seen.today).toBe('done');
    expect(todayOf(seen, Date.now())).toBe('done');
    expect(seen.todayMinutes).toBe(0);
    expect(seen.khatmPosition).toBeUndefined();
    expect(seen.khatmCount).toBe(0);
  });

  it('the map draws the friend on the Quran tab and a juz’s path', () => {
    const positions = juzPositions(seen);
    expect(positions).toHaveLength(30);
    expect(positions?.[29]).toEqual({ juz: 30, kept: JUZ_SECTIONS[29], total: JUZ_SECTIONS[29], learning: 0, complete: true });
    expect(positions?.[28]).toMatchObject({ juz: 29, complete: true });
    expect(positions?.[27]).toEqual({ juz: 28, kept: 0, total: JUZ_SECTIONS[27], learning: 1, complete: false });
    expect(positions?.[0]).toMatchObject({ kept: 0, learning: 0, complete: false });
    expect(currentPassage(seen)).toBe(firstPassageOf(28));
    expect(currentJuz(seen)).toBe(28);
    expect(passageStateOf(seen, firstPassageOf(30))).toBe('settled');
    expect(passageStateOf(seen, firstPassageOf(29))).toBe('kept');
    expect(passageStateOf(seen, firstPassageOf(28))).toBe('learning');
    expect(passageStateOf(seen, 1)).toBe('none');
  });

  it('the board figures come from the days uploaded', async () => {
    // Today and yesterday go up; the day three back, first seen now, is the server's (it takes no rises there).
    // This week is Monday to Sunday, the viewer's own: yesterday counts unless today is a Monday.
    const today = phoneToday();
    expect(ok(await api.friendsView(friend.social, 'noor_week', today)).friends[0].metric).toBe(weekOf([120, 80]));
    expect(ok(await api.friendsView(friend.social, 'days_week', today)).friends[0].metric).toBe(weekOf([1, 1]));
    expect(ok(await api.friendsView(friend.social, 'streak', today)).friends[0].metric).toBe(2);
    expect(ok(await api.friendsView(friend.social, 'sections_month', today)).friends[0].metric).toBe(0);
    const own = ok(await api.friendsView(me.social, 'noor_week', today));
    expect(own).toMatchObject({ sharing: true, board: 'noor_week', me: weekOf([120, 80]) });
  });

  it('a second upload with nothing changed asks the server nothing', async () => {
    const first = await upload(me, input);
    calls.length = 0;
    const again = await upload(me, input, first);
    expect(again.outcome).toBe('done');
    expect(calls).toEqual([]);
    // One more recitation: the summary and today's row, not yesterday's again.
    const more = phoneInput({ ...RECITER, now: input.now, recited: [150, 80, 0, 60], noor: 4351 });
    const next = await upload(me, more, first);
    expect(next.outcome).toBe('done');
    expect(calls).toEqual(['put_summary', 'put_activity']);
    expect(ok(await api.friendsView(friend.social, 'noor_week', phoneToday())).friends[0].metric).toBe(weekOf([150, 80]));
  });

  it('a friend who does not share sees the friend and nothing of their progress', async () => {
    ok(await api.stopSharing(friend.social));
    const view = ok(await api.friendsView(friend.social));
    expect(view.sharing).toBe(false);
    expect(view.me).toBeNull();
    expect(view.friends).toHaveLength(1);
    expect(view.friends[0].profile.id).toBe(me.id);
    expect(view.friends[0].summary).toBeNull();
    expect(view.friends[0].metric).toBeNull();
    await share(friend);
    expect(ok(await api.friendsView(friend.social)).friends[0].summary).not.toBeNull();
  });

  it('turning sharing off deletes what was uploaded; on again starts empty', async () => {
    ok(await api.stopSharing(me.social));
    expect(ok(await api.getSharing(me.social))).toMatchObject({ on: false });
    for (const table of ['summaries', 'daily_activity', 'teacher_detail', 'share_settings']) {
      expect(`${table}: ${admin(`select count(*) from public.${table} where user_id = '${me.id}'`)}`).toBe(`${table}: 0`);
    }
    // Still friends, with nothing to show.
    let view = ok(await api.friendsView(friend.social));
    expect(view.friends[0]).toMatchObject({ summary: null, metric: null });
    expect(view.friends[0].profile.id).toBe(me.id);
    await share(me);
    view = ok(await api.friendsView(friend.social));
    expect(view.friends[0].summary).toBeNull();
    expect(view.friends[0].metric).toBe(0);
    expect((await upload(me, input)).outcome).toBe('done');
    expect(summaryOf(ok(await api.friendsView(friend.social)).friends[0]).sectionsKept).toBe(seen.sectionsKept);
  });
});

describe('what each switch hides from friends', () => {
  let me: Person;
  let friend: Person;
  const look = async (bits: number, board: Parameters<typeof api.friendsView>[1] = 'noor_week') => {
    await share(me, { friends: bits });
    const entry = ok(await api.friendsView(friend.social, board)).friends[0];
    return { summary: summaryOf(entry), metric: entry.metric };
  };

  beforeAll(async () => {
    [me, friend] = await people('Private Person', 'Curious Friend');
    await shareAll(me, friend);
    await befriend(me, friend);
    await upload(me, { ...RECITER, over: { ...RECITER.over, khatm: { current: { started: dayKey(Date.now()), position: 300, pace: { by: 'amount', unit: 'juz', count: 1 }, today: null }, completed: 2, lastFinished: null } as never } });
  });

  it('“What I’ve memorized” off: no totals, no goal, no map, and off the sections board', async () => {
    const { summary, metric } = await look(withBits(SHOW_ALL, SHOW_MEMORIZED, false), 'sections_month');
    expect(summary.sectionsKept).toBeUndefined();
    expect(summary.juzComplete).toBeUndefined();
    expect(summary.goal).toBeUndefined();
    expect(summary.juzKept).toBeUndefined();
    expect(summary.passages).toBeUndefined();
    expect(juzPositions(summary)).toBeNull();
    expect(currentJuz(summary)).toBeNull();
    expect(passageStateOf(summary, 556)).toBeNull();
    expect(metric).toBeNull();
    // What is not about memorization is still there.
    expect(summary.noor).toBe(4321);
    expect(summary.streak).toBe(2);
    expect(summary.khatmPosition).toBe(300);
  });

  it('the map bit alone shows nothing of what is memorized', async () => {
    const { summary } = await look(SHOW.map);
    expect(summary.juzKept).toBeUndefined();
    expect(summary.passages).toBeUndefined();
    expect(summary.sectionsKept).toBeUndefined();
  });

  it('the totals without the map: how much, not where', async () => {
    const { summary, metric } = await look(SHOW.kept, 'sections_month');
    expect(summary.sectionsKept).toBe(JUZ_SECTIONS[29] + JUZ_SECTIONS[28]);
    expect(summary.goal).toBe('all');
    expect(summary.juzKept).toBeUndefined();
    expect(summary.passages).toBeUndefined();
    expect(metric).toBe(0);
  });

  it('“Noor and level” off: neither, and off the noor board', async () => {
    const { summary, metric } = await look(withShow(SHOW_ALL, 'noor', false), 'noor_week');
    expect(summary.noor).toBeUndefined();
    expect(summary.level).toBeUndefined();
    expect(metric).toBeNull();
    expect(summary.sectionsKept).toBeGreaterThan(0);
  });

  it('streak off: no streak, no last active day, off the streak and days boards', async () => {
    const { summary, metric } = await look(withShow(SHOW_ALL, 'streak', false), 'streak');
    expect(summary.streak).toBeUndefined();
    expect(summary.bestStreak).toBeUndefined();
    expect(summary.lastActive).toBeNull();
    expect(metric).toBeNull();
    expect((await look(withShow(SHOW_ALL, 'streak', false), 'days_week')).metric).toBeNull();
  });

  it('today, minutes and khatm each go alone', async () => {
    expect((await look(withShow(SHOW_ALL, 'today', false))).summary.today).toBeUndefined();
    expect((await look(withShow(SHOW_ALL, 'today', false))).summary.todayMinutes).toBe(0);
    expect((await look(withShow(SHOW_ALL, 'minutes', false))).summary.todayMinutes).toBeUndefined();
    const noKhatm = (await look(withShow(SHOW_ALL, 'khatm', false))).summary;
    expect(noKhatm.khatmPosition).toBeUndefined();
    expect(noKhatm.khatmCount).toBeUndefined();
    const all = (await look(SHOW_ALL)).summary;
    expect(all).toMatchObject({ khatmPosition: 300, khatmCount: 2, today: 'done' });
  });

  it('everything off: a name and an avatar, a summary with only its day', async () => {
    const { summary, metric } = await look(0);
    expect(summary).toEqual({ day: dayKey(Date.now()), show: 0, lastActive: null });
    expect(metric).toBeNull();
  });
});

describe('who sees what: friend, group, class, teacher, stranger, blocked', () => {
  let me: Person;
  let friend: Person;
  let groupmate: Person;
  let classmate: Person;
  let teacher: Person;
  let stranger: Person;
  let groupId: string;
  let classId: string;
  const input = phoneInput({ ...RECITER, over: { plan: [{ done: true, minutes: 25 }], forTeacher: true } });

  const memberOf = async (viewer: Person, group: string) => ok(await api.groupView(viewer.social, group))?.members.find((m) => m.profile.id === me.id);

  beforeAll(async () => {
    [me, friend, groupmate, classmate, teacher, stranger] = await people('Seen', 'A Friend', 'A Groupmate', 'A Classmate', 'A Teacher', 'A Stranger');
    await shareAll(me, friend, groupmate, classmate, stranger);
    await befriend(me, friend);
    const group = ok(await api.createGroup(me.social, { kind: 'group', name: 'Seen’s group' }));
    // A teacher need not share to make a class.
    const cls = ok(await api.createGroup(teacher.social, { kind: 'class', name: 'Seen’s class' }));
    if (group.status !== 'ok' || cls.status !== 'ok') throw new Error('could not make groups');
    groupId = group.id;
    classId = cls.id;
    expect(ok(await api.joinGroup(groupmate.social, group.code)).status).toBe('joined');
    expect(ok(await api.joinGroup(me.social, cls.code)).status).toBe('joined');
    expect(ok(await api.joinGroup(classmate.social, cls.code)).status).toBe('joined');
    expect((await upload(me, input)).outcome).toBe('done');
  });

  it('a friend: everything', async () => {
    const s = summaryOf(ok(await api.friendsView(friend.social)).friends[0]);
    expect(s).toMatchObject({ show: 127, todayMinutes: 25, noor: 4321, streak: 2 });
    expect(s.passages).toBeDefined();
  });

  it('a group member: all but the minutes', async () => {
    const entry = await memberOf(groupmate, groupId);
    const s = summaryOf(entry);
    expect(s.show).toBe(119);
    expect(s.todayMinutes).toBeUndefined();
    expect(s).toMatchObject({ noor: 4321, streak: 2, today: 'done' });
    expect(juzPositions(s)?.[29].complete).toBe(true);
    expect(entry?.teacher).toBeUndefined();
    expect(entry?.metric).toBe(200);
  });

  it('a classmate: nobody, until the class shows students to each other', async () => {
    let view = ok(await api.groupView(classmate.social, classId));
    expect(view?.group.peersVisible).toBe(false);
    expect(view?.members.map((m) => m.profile.id).sort()).toEqual([classmate.id, teacher.id].sort());
    expect(ok(await api.updateGroup(teacher.social, classId, { peers_visible: true }))).toBe('ok');
    view = ok(await api.groupView(classmate.social, classId));
    expect(view?.group.peersVisible).toBe(true);
    const entry = view?.members.find((m) => m.profile.id === me.id);
    const s = summaryOf(entry);
    // The class default: what is memorized, noor and streak; not today, minutes or khatm.
    expect(s.show).toBe(99);
    expect(s.today).toBeUndefined();
    expect(s.todayMinutes).toBeUndefined();
    expect(s.khatmCount).toBeUndefined();
    expect(s).toMatchObject({ noor: 4321, streak: 2, sectionsKept: JUZ_SECTIONS[29] + JUZ_SECTIONS[28] });
    // Never the teacher's detail.
    expect(entry?.teacher).toBeUndefined();
  });

  it('a teacher: the student in full, with the strength of each section, whatever the switches say', async () => {
    await share(me, { classes: 0 });
    const entry = await memberOf(teacher, classId);
    const s = summaryOf(entry);
    expect(s.show).toBe(127);
    expect(s).toMatchObject({ todayMinutes: 25, noor: 4321, streak: 2, today: 'done' });
    expect(entry?.teacher).toMatchObject({ days7: 2, days30: 2, minutes7: 25, assigned: 0, done: 0, lastCheck: null });
    expect(strengthOf(entry!.teacher!, firstPassageOf(30))).toBe('solid');
    expect(strengthOf(entry!.teacher!, firstPassageOf(29))).toBe('solid');
    expect(strengthOf(entry!.teacher!, 1)).toBe('none');
    // The classmate, under the same switches: nothing but the day.
    expect(summaryOf(await memberOf(classmate, classId))).toEqual({ day: dayKey(input.now), show: 0, lastActive: null });
    // The teacher does not share, and is still shown their students; they show nothing of themselves.
    const view = ok(await api.groupView(teacher.social, classId));
    expect(view?.sharing).toBe(false);
    expect(view?.members.find((m) => m.profile.id === teacher.id)?.summary).toBeNull();
    await share(me, { classes: 99 });
  });

  it('the teacher detail is only kept while a student somewhere, and only sent then', async () => {
    expect(admin(`select count(*) from public.teacher_detail where user_id = '${me.id}'`)).toBe('1');
    // The same upload without the detail (the app's `forTeacher` false) removes it.
    await upload(me, { ...input, forTeacher: false, noor: 4322 });
    expect(admin(`select count(*) from public.teacher_detail where user_id = '${me.id}'`)).toBe('0');
    expect((await memberOf(teacher, classId))?.teacher?.strength).toBeNull();
    await upload(me, { ...input, noor: 4323 });
    expect(strengthOf((await memberOf(teacher, classId))!.teacher!, firstPassageOf(30))).toBe('solid');
    // Someone in no class sending a detail: accepted, not kept.
    await upload(groupmate, { ...phoneInput(RECITER), forTeacher: true });
    expect(admin(`select count(*) from public.teacher_detail where user_id = '${groupmate.id}'`)).toBe('0');
  });

  it('a stranger: nothing, by any road', async () => {
    expect(ok(await api.groupView(stranger.social, groupId))).toBeNull();
    expect(ok(await api.groupView(stranger.social, classId))).toBeNull();
    expect(ok(await api.friendsView(stranger.social)).friends).toEqual([]);
    for (const table of ['summaries', 'daily_activity', 'teacher_detail', 'share_settings', 'profiles']) {
      const column = table === 'profiles' ? 'id' : 'user_id';
      const rows = await stranger.client.from(table).select('*').eq(column, me.id);
      expect(`${table}: ${JSON.stringify(rows.data)}`).toBe(`${table}: []`);
    }
    // The handle finds a card, never a summary.
    const found = ok(await api.findProfile(stranger.social, me.profile.handle));
    expect(found).toEqual({ status: 'ok', relation: 'none', profile: { id: me.id, displayName: 'Seen', handle: me.profile.handle, avatar: me.profile.avatar } });
  });

  it('a blocked group member: the name in the list, nothing else, both ways', async () => {
    expect(ok(await api.blockUser(me.social, groupmate.id))).toBe('ok');
    const theirs = await memberOf(groupmate, groupId);
    expect(theirs?.profile.id).toBe(me.id);
    expect(theirs?.summary).toBeNull();
    expect(theirs?.metric).toBeNull();
    const mine = ok(await api.groupView(me.social, groupId))?.members.find((m) => m.profile.id === groupmate.id);
    expect(mine?.summary).toBeNull();
    expect(ok(await api.unblockUser(me.social, groupmate.id))).toBe('ok');
    expect((await memberOf(groupmate, groupId))?.summary).not.toBeNull();
  });

  it('a group member who does not share sees names, not progress', async () => {
    ok(await api.stopSharing(groupmate.social));
    const view = ok(await api.groupView(groupmate.social, groupId));
    expect(view?.sharing).toBe(false);
    expect(view?.members).toHaveLength(2);
    expect(view?.members.every((m) => m.summary === null && m.metric === null)).toBe(true);
    await share(groupmate);
  });
});

describe('what the server refuses of a summary and a day', () => {
  let me: Person;
  const today = dayKey(Date.now());
  const day = (shift: number, over: Partial<Parameters<typeof api.recordActivity>[1]> = {}) => ({ day: shiftDay(today, shift), minutes: 10, noor: 50, sectionsNew: 1, readLines: 0, recited: true, ...over });
  const mine = () => JSON.parse(admin(`select coalesce(json_agg(json_build_object('day', day, 'minutes', minutes, 'noor', noor, 'new', sections_new, 'read', read_lines) order by day), '[]') from public.daily_activity where user_id = '${me.id}'`)) as { day: string; minutes: number; noor: number; new: number; read: number }[];

  beforeAll(async () => {
    me = await person('Bounds');
    await share(me);
  });

  it('today and yesterday are taken; older days and the far future are not', async () => {
    expect(ok(await api.recordActivity(me.social, day(0)))).toBe('ok');
    expect(ok(await api.recordActivity(me.social, day(-1)))).toBe('ok');
    expect(ok(await api.recordActivity(me.social, day(-4)))).toBe('bad_day');
    expect(ok(await api.recordActivity(me.social, day(-30)))).toBe('bad_day');
    expect(ok(await api.recordActivity(me.social, day(3)))).toBe('bad_day');
    expect(mine().map((r) => r.day)).toEqual([shiftDay(today, -1), today]);
  });

  it('a day’s figures only grow, and null minutes keep what is there', async () => {
    expect(ok(await api.recordActivity(me.social, day(0, { minutes: 5, noor: 20, sectionsNew: 0 })))).toBe('ok');
    expect(mine()[1]).toMatchObject({ minutes: 10, noor: 50, new: 1 });
    expect(ok(await api.recordActivity(me.social, day(0, { minutes: null, noor: 90, sectionsNew: 2, readLines: 45 })))).toBe('ok');
    expect(mine()[1]).toMatchObject({ minutes: 10, noor: 90, new: 2, read: 45 });
  });

  it('impossible figures are refused whole', async () => {
    expect(ok(await api.recordActivity(me.social, day(0, { minutes: 961 })))).toBe('bad');
    expect(ok(await api.recordActivity(me.social, day(0, { noor: 5001 })))).toBe('bad');
    expect(ok(await api.recordActivity(me.social, day(0, { sectionsNew: 61 })))).toBe('bad');
    expect(ok(await api.recordActivity(me.social, day(0, { recited: false })))).toBe('bad');
    expect(mine()[1]).toMatchObject({ minutes: 10, noor: 90, new: 2 });
  });

  it('a map that disagrees with its counts, a bad day, or figures out of range are refused', async () => {
    const good = buildSummary(phoneInput(RECITER));
    expect(ok(await api.putSummary(me.social, good))).toBe('ok');
    const lied = { ...good, juzKept: good.juzKept.map((n, j) => (j === 0 ? 5 : n)) };
    expect(ok(await api.putSummary(me.social, lied))).toBe('bad');
    expect(ok(await api.putSummary(me.social, { ...good, juzKept: good.juzKept.slice(1) }))).toBe('bad');
    expect(ok(await api.putSummary(me.social, { ...good, passages: 'zz' }))).toBe('bad');
    expect(ok(await api.putSummary(me.social, { ...good, streak: 10, bestStreak: 3 }))).toBe('bad');
    expect(ok(await api.putSummary(me.social, { ...good, todayMinutes: 2000 }))).toBe('bad');
    expect(ok(await api.putSummary(me.social, { ...good, goalJuz: [0, 31] }))).toBe('bad');
    expect(ok(await api.putSummary(me.social, { ...good, day: shiftDay(today, -9) }))).toBe('bad_day');
    expect(ok(await api.putSummary(me.social, { ...good, lastActive: shiftDay(today, 1) }))).toBe('bad_day');
    expect(admin(`select noor || ' ' || streak from public.summaries where user_id = '${me.id}'`)).toBe('4321 2');
  });

  it('an older day’s summary never replaces a newer one', async () => {
    const good = buildSummary(phoneInput(RECITER));
    expect(ok(await api.putSummary(me.social, { ...good, day: shiftDay(today, -1), lastActive: shiftDay(today, -1), noor: 1 }))).toBe('ok');
    expect(admin(`select noor from public.summaries where user_id = '${me.id}'`)).toBe('4321');
  });

  it('a goal of chosen juz travels as chosen', async () => {
    const [a, b] = await people('Parts Goal', 'Parts Friend');
    await shareAll(a, b);
    await befriend(a, b);
    await upload(a, { ...RECITER, over: { settings: { goal: 'parts', goalJuz: [30, 29, 29, 1], days: [true, true, true, true, true, true, true] } } });
    expect(summaryOf(ok(await api.friendsView(b.social)).friends[0])).toMatchObject({ goal: 'parts', goalJuz: [1, 29, 30] });
    await upload(a, { ...RECITER, noor: 5, over: { settings: { goal: 'all', goalJuz: [], days: [true, true, true, true, true, true, true], hifz: false } } });
    expect(summaryOf(ok(await api.friendsView(b.social)).friends[0])).toMatchObject({ goal: 'read', goalJuz: [] });
  });
});

describe('the first evening of sharing, west of Greenwich', () => {
  it('yesterday refused as “before sharing began” does not stop today going up', async () => {
    const [me, friend] = await people('Evening Sharer', 'Evening Friend');
    await shareAll(me, friend);
    await befriend(me, friend);
    // 9 pm in New York is already tomorrow on the server: sharing "began" on the server's day, the phone's day is the one before,
    // and the phone's yesterday is two days before sharing began. Set that scene whatever time the suite runs:
    // sharing began the day after the phone's today.
    admin(`update public.share_settings set since = date '${shiftDay(dayKey(Date.now()), 1)}' where user_id = '${me.id}'`);
    const first = await upload(me, { recited: [70, 40], streak: 2 });
    expect(first.outcome).toBe('done');
    expect(ok(await api.friendsView(friend.social, 'noor_week', phoneToday())).friends[0].metric).toBe(70);
    // And the refused day is not asked again on every upload.
    calls.length = 0;
    const again = await upload(me, { recited: [70, 40], streak: 2 }, first);
    expect(again.outcome).toBe('done');
    expect(calls).toEqual([]);
  });
});

describe('corrections reach friends; stale uploads do not', () => {
  let me: Person;
  let friend: Person;
  const t = Date.now();
  const today = phoneToday();
  const A = 'phoneAAAAAAAAAAAAAAAA';
  const B = 'phoneBBBBBBBBBBBBBBBB';
  const row = (noor: number, at: number, kind = 'old', back = 0) => ({ day: shiftDay(today, -back), kind, noor, at });
  const phone = (log: ReturnType<typeof row>[], now: number): Phone => ({ now, over: { log } });
  const noorWeek = async () => ok(await api.friendsView(friend.social, 'noor_week', today)).friends[0].metric;
  let a: Awaited<ReturnType<typeof upload>>;

  beforeAll(async () => {
    [me, friend] = await people('Correcting Reciter', 'Watching Friend');
    await shareAll(me, friend);
    await befriend(me, friend);
  });

  it('a deleted entry lowers the day friends see', async () => {
    a = await upload(me, phone([row(80, t - 60_000), row(40, t - 30_000, 'new')], t), { sent: NOTHING_SENT, ledger: phoneLedger(me, A) });
    expect(a.outcome).toBe('done');
    expect(await noorWeek()).toBe(120);
    a = await upload(me, phone([row(80, t - 60_000)], t + 1000), a);
    expect(a.outcome).toBe('done');
    expect(await noorWeek()).toBe(80);
  });

  it('an out-of-date second phone uploading later does not undo it, and an older app cannot either', async () => {
    // It still holds the deleted entry: its data for the day last changed before the deletion.
    const b = await upload(me, phone([row(80, t - 60_000), row(40, t - 30_000, 'new')], t + 2000), { sent: NOTHING_SENT, ledger: phoneLedger(me, B) });
    expect(b.outcome).toBe('done');
    expect(await noorWeek()).toBe(80);
    expect(ok(await api.recordActivity(me.social, { day: today, minutes: 30, noor: 500, sectionsNew: 2, readLines: 0, recited: true }))).toBe('ok');
    expect(await noorWeek()).toBe(80);
  });

  it('two phones uploading at once: the more recent change counts, whichever lands first', async () => {
    const [fromA, fromB] = await Promise.all([
      upload(me, phone([row(80, t - 60_000), row(10, t + 4000)], t + 4000), a),
      upload(me, phone([row(80, t - 60_000), row(40, t - 30_000, 'new'), row(25, t + 5000)], t + 5000), { sent: NOTHING_SENT, ledger: phoneLedger(me, B) }),
    ]);
    expect([fromA.outcome, fromB.outcome]).toEqual(['done', 'done']);
    expect(await noorWeek()).toBe(145);
    a = fromA;
  });

  it('a retry of the same upload changes nothing; deleting everything leaves friends nothing for the day', async () => {
    const day = a.ledger.days[today];
    const again = ok(await api.putActivity(me.social, A, [{ day: today, revision: day.revision, changed_at: day.changedAt, minutes: day.activity.minutes, noor: day.activity.noor, sections_new: 0, read_lines: 0, recited: true }]));
    expect(again).toEqual({ status: 'ok', days: { [today]: 'ok' } });
    expect(await noorWeek()).toBe(145);
    a = await upload(me, phone([], t + 9000), a);
    expect(a.outcome).toBe('done');
    expect(await noorWeek()).toBe(weekOf([0]));
    expect(ok(await api.friendsView(friend.social, 'days_week', today)).friends[0].metric).toBe(0);
  });

  it('an older day may fall, never rise', async () => {
    const old = shiftDay(today, -5);
    // As the server held it before this version: a legacy row, the figure friends read.
    admin(`insert into public.daily_activity (user_id, day, minutes, noor, sections_new, read_lines, recited) values ('${me.id}', '${old}', 10, 90, 2, 0, true)`);
    admin(`insert into public.activity_devices (user_id, device, day, minutes, noor, sections_new, read_lines, recited, revision, changed_at) values ('${me.id}', 'legacy', '${old}', 10, 90, 2, 0, true, 0, '-infinity')`);
    const up = (revision: number, noor: number) =>
      api.putActivity(me.social, A, [{ day: old, revision, changed_at: Date.now(), minutes: null, noor, sections_new: 1, read_lines: 0, recited: true }]);
    expect(ok(await up(a.ledger.revision + 1, 120))).toEqual({ status: 'ok', days: { [old]: 'bad_day' } });
    expect(ok(await up(a.ledger.revision + 2, 60))).toEqual({ status: 'ok', days: { [old]: 'ok' } });
  });

  it('this month is the calendar month, the viewer’s', async () => {
    const [other, viewer] = await people('Month Reciter', 'Month Viewer');
    await shareAll(other, viewer);
    await befriend(other, viewer);
    const first = `${today.slice(0, 8)}01`;
    admin(`insert into public.daily_activity (user_id, day, minutes, noor, sections_new, read_lines, recited) values
      ('${other.id}', '${first}', 5, 10, 2, 0, true), ('${other.id}', '${shiftDay(first, -1)}', 5, 10, 5, 0, true)`);
    expect(ok(await api.friendsView(viewer.social, 'sections_month', today)).friends[0].metric).toBe(2);
  });
});
