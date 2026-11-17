/**
 * Classes: a teacher, an assistant and students; assignments set, done, undone
 * and deleted; checks recorded and applied; what `assignedWork()` makes of what
 * a student's phone reads; and who can read whose rows.
 */
import { endPause, type Pause } from '@/lib/pause';
import * as api from '@/lib/social/api';
import { assignedWork, checkAsRecitation, unappliedChecks } from '@/lib/social/assignments';
import { PROBLEM_WORD } from '@/lib/social/filter';
import { studentGlance } from '@/lib/social/glance';
import { classReport, weekLine, weekTotals } from '@/lib/social/report';
import { LIMITS } from '@/lib/social/types';
import { dayKey, shiftDay } from '@/lib/strength';

import { admin, ok, people, type Person, person, serverDay } from './harness';
import { share, shareAll, upload } from './scene';

type Made = { id: string; code: string };

async function makeClass(teacher: Person, name: string): Promise<Made> {
  const made = ok(await api.createGroup(teacher.social, { kind: 'class', name }));
  if (made.status !== 'ok') throw new Error(made.status);
  return made;
}

const idOf = (result: { status: string; id?: string }) => {
  if (result.status !== 'ok' || !result.id) throw new Error(`expected ok, got ${result.status}`);
  return result.id;
};

describe('a class and its people', () => {
  let teacher: Person;
  let assistant: Person;
  let amina: Person;
  let bilal: Person;
  let cls: Made;

  beforeAll(async () => {
    [teacher, assistant, amina, bilal] = await people('Ustadh Teacher', 'Assistant Teacher', 'Amina Student', 'Bilal Student');
    await shareAll(assistant, amina, bilal);
    cls = await makeClass(teacher, 'Saturday class');
    for (const p of [assistant, amina, bilal]) expect(ok(await api.joinGroup(p.social, cls.code)).status).toBe('joined');
    expect(ok(await api.setMemberRole(teacher.social, cls.id, assistant.id, 'admin'))).toBe('ok');
  });

  it('is made without sharing, is private, and hides students from each other', async () => {
    expect(ok(await api.getSharing(teacher.social)).on).toBe(false);
    const view = ok(await api.groupView(teacher.social, cls.id));
    expect(view?.group).toMatchObject({ kind: 'class', peersVisible: false, joiningOpen: true });
    expect(view?.members.map((m) => m.role)).toEqual(['owner', 'admin', 'member', 'member']);
    expect(ok(await api.groupExtras(teacher.social, cls.id))?.public).toBe(false);
    const seen = ok(await api.groupView(amina.social, cls.id));
    expect(seen?.role).toBe('member');
    expect(seen?.members.map((m) => m.profile.displayName)).toEqual(['Ustadh Teacher', 'Assistant Teacher', 'Amina Student']);
    // A student joining needs sharing on, like any group.
    const quiet = await person('Quiet Student');
    expect(ok(await api.joinGroup(quiet.social, cls.code))).toEqual({ status: 'sharing_off' });
  });

  it('only its staff read the code', async () => {
    expect(ok(await api.groupCode(teacher.social, cls.id))).toBe(cls.code);
    expect(ok(await api.groupCode(assistant.social, cls.id))).toBe(cls.code);
    expect(ok(await api.groupCode(amina.social, cls.id))).toBeNull();
  });

  it('is handed over only to staff, never to a student', async () => {
    expect(ok(await api.transferOwnership(teacher.social, cls.id, amina.id))).toBe('bad');
    expect(ok(await api.transferOwnership(teacher.social, cls.id, assistant.id))).toBe('ok');
    expect(ok(await api.groupView(assistant.social, cls.id))?.role).toBe('owner');
    expect(ok(await api.transferOwnership(assistant.social, cls.id, teacher.id))).toBe('ok');
  });

  describe('assignments', () => {
    let forAmina: string;
    let forAll: string;
    let late: string;

    it('staff set work for one student or for everyone; nobody else can', async () => {
      forAmina = idOf(ok(await api.createAssignment(teacher.social, cls.id, { student: amina.id, memorize: { start: 5673, end: 5682 }, due: serverDay(3), note: '  Al-Mulk,\nfirst ten ' })));
      forAll = idOf(ok(await api.createAssignment(assistant.social, cls.id, { student: null, review: { start: 5932, end: 6236 } })));
      late = idOf(ok(await api.createAssignment(teacher.social, cls.id, { student: amina.id, memorize: { start: 1, end: 7 }, review: { start: 8, end: 20 }, due: serverDay(-3) })));
      expect(ok(await api.createAssignment(amina.social, cls.id, { student: bilal.id, review: { start: 1, end: 7 } }))).toEqual({ status: 'forbidden' });
      // Not a member, a member of staff, a range backwards, no range, an ayah that does not exist.
      const outsider = await person('Not In Class');
      expect(ok(await api.createAssignment(teacher.social, cls.id, { student: outsider.id, review: { start: 1, end: 7 } }))).toEqual({ status: 'bad' });
      expect(ok(await api.createAssignment(teacher.social, cls.id, { student: assistant.id, review: { start: 1, end: 7 } }))).toEqual({ status: 'bad' });
      expect(ok(await api.createAssignment(teacher.social, cls.id, { student: amina.id, review: { start: 7, end: 1 } }))).toEqual({ status: 'bad' });
      expect(ok(await api.createAssignment(teacher.social, cls.id, { student: amina.id }))).toEqual({ status: 'bad' });
      expect(ok(await api.createAssignment(teacher.social, cls.id, { student: amina.id, review: { start: 6000, end: 6237 } }))).toEqual({ status: 'bad' });
      // A plain group has no assignments.
      await share(teacher);
      const group = ok(await api.createGroup(teacher.social, { kind: 'group', name: 'Not a class' }));
      if (group.status !== 'ok') throw new Error(group.status);
      expect(ok(await api.createAssignment(teacher.social, group.id, { student: null, review: { start: 1, end: 7 } }))).toEqual({ status: 'forbidden' });
      ok(await api.stopSharing(teacher.social));
    });

    it('a student reads their own and the class’s; a teacher reads all', async () => {
      const mine = ok(await api.assignments(amina.social, cls.id));
      expect(mine.map((a) => a.id).sort()).toEqual([forAmina, forAll, late].sort());
      expect(mine.find((a) => a.id === forAmina)).toEqual({
        id: forAmina, classId: cls.id, studentId: amina.id, memorize: { start: 5673, end: 5682 }, review: null, due: serverDay(3), note: 'Al-Mulk, first ten', createdDay: serverDay(),
      });
      expect(mine.find((a) => a.id === forAll)).toMatchObject({ studentId: null, memorize: null, review: { start: 5932, end: 6236 }, due: null, note: null });
      expect(ok(await api.assignments(bilal.social, cls.id)).map((a) => a.id)).toEqual([forAll]);
      expect(ok(await api.assignments(teacher.social, cls.id))).toHaveLength(3);
      // Without a class named: everything one may see.
      expect(ok(await api.assignments(amina.social))).toHaveLength(3);
      const outsider = await person('Assignment Outsider');
      expect(ok(await api.assignments(outsider.social, cls.id))).toEqual([]);
    });

    it('assignedWork: what is open, soonest first, and what is late', async () => {
      const work = assignedWork(ok(await api.assignments(amina.social)), ok(await api.assignmentsDone(amina.social)), amina.id, serverDay());
      expect(work.open.map((a) => a.id)).toEqual([late, forAmina, forAll]);
      expect(work.late.map((a) => a.id)).toEqual([late]);
      expect(work.memorize).toEqual([{ start: 1, end: 7 }, { start: 5673, end: 5682 }]);
      expect(work.review).toEqual([{ start: 8, end: 20 }, { start: 5932, end: 6236 }]);
    });

    it('the student marks one done, and undone; only theirs, only as a student', async () => {
      expect(ok(await api.setAssignmentDone(amina.social, late, true))).toBe('ok');
      expect(ok(await api.setAssignmentDone(amina.social, forAll, true, serverDay(-1)))).toBe('ok');
      // Twice is once.
      expect(ok(await api.setAssignmentDone(amina.social, forAll, true))).toBe('ok');
      let done = ok(await api.assignmentsDone(amina.social, cls.id));
      expect(done.sort((a, b) => a.doneOn.localeCompare(b.doneOn))).toEqual([
        { assignmentId: forAll, studentId: amina.id, doneOn: serverDay(-1) },
        { assignmentId: late, studentId: amina.id, doneOn: serverDay() },
      ]);
      let work = assignedWork(ok(await api.assignments(amina.social)), done, amina.id, serverDay());
      expect(work.open.map((a) => a.id)).toEqual([forAmina]);
      expect(work.late).toEqual([]);

      // The class's assignment is done for Amina, not for Bilal.
      expect(ok(await api.assignmentsDone(bilal.social, cls.id))).toEqual([]);
      expect(assignedWork(ok(await api.assignments(bilal.social)), ok(await api.assignmentsDone(bilal.social)), bilal.id, serverDay()).open.map((a) => a.id)).toEqual([forAll]);
      // The teacher sees who has done what.
      expect(ok(await api.assignmentsDone(teacher.social, cls.id))).toHaveLength(2);
      const row = ok(await api.groupView(teacher.social, cls.id))?.members.find((m) => m.profile.id === amina.id);
      expect(row?.teacher).toMatchObject({ assigned: 3, done: 2 });
      expect(ok(await api.groupView(teacher.social, cls.id))?.members.find((m) => m.profile.id === bilal.id)?.teacher).toMatchObject({ assigned: 1, done: 0 });

      expect(ok(await api.setAssignmentDone(amina.social, late, false))).toBe('ok');
      done = ok(await api.assignmentsDone(amina.social, cls.id));
      work = assignedWork(ok(await api.assignments(amina.social)), done, amina.id, serverDay());
      expect(work.open.map((a) => a.id)).toEqual([late, forAmina]);
      expect(work.late.map((a) => a.id)).toEqual([late]);

      expect(ok(await api.setAssignmentDone(bilal.social, forAmina, true))).toBe('forbidden');
      expect(ok(await api.setAssignmentDone(teacher.social, forAll, true))).toBe('forbidden');
      expect(ok(await api.setAssignmentDone(amina.social, forAmina, true, serverDay(-20)))).toBe('bad_day');
      expect(ok(await api.setAssignmentDone(amina.social, '00000000-0000-4000-8000-00000000dead', true))).toBe('forbidden');
    });

    it('staff delete one, and what was marked done goes with it', async () => {
      expect(ok(await api.deleteAssignment(amina.social, forAll))).toBe('forbidden');
      expect(ok(await api.deleteAssignment(assistant.social, forAll))).toBe('ok');
      expect(ok(await api.deleteAssignment(assistant.social, forAll))).toBe('forbidden');
      expect(ok(await api.assignments(bilal.social, cls.id))).toEqual([]);
      expect(ok(await api.assignmentsDone(amina.social, cls.id))).toEqual([]);
    });

    it('a note passes the language filter or the assignment is not made', async () => {
      expect(await api.createAssignment(teacher.social, cls.id, { student: null, review: { start: 1, end: 7 }, note: 'you lazy bastards' })).toEqual({ ok: false, offline: false, message: PROBLEM_WORD.language });
      const before = ok(await api.assignments(teacher.social, cls.id)).length;
      expect((await api.createAssignment(teacher.social, cls.id, { student: null, review: { start: 1, end: 7 }, note: 'call me 0555 123 4567' })).ok).toBe(false);
      expect(ok(await api.assignments(teacher.social, cls.id))).toHaveLength(before);
      // Long notes are cut to what a note holds.
      const long = idOf(ok(await api.createAssignment(teacher.social, cls.id, { student: bilal.id, review: { start: 1, end: 7 }, note: 'm'.repeat(300) })));
      expect(ok(await api.assignments(bilal.social, cls.id)).find((a) => a.id === long)?.note).toHaveLength(LIMITS.noteLength);
    });
  });

  describe('checks', () => {
    let check: string;

    it('a teacher records hearing a student; the student reads it, classmates do not', async () => {
      check = idOf(ok(await api.recordCheck(teacher.social, cls.id, { student: amina.id, day: serverDay(-1), start: 5673, end: 5682, rating: 'shaky', note: 'Stumbled at ayah 7' })));
      const mine = ok(await api.checks(amina.social, cls.id));
      expect(mine).toEqual([{ id: check, classId: cls.id, studentId: amina.id, teacherId: teacher.id, day: serverDay(-1), range: { start: 5673, end: 5682 }, rating: 'shaky', note: 'Stumbled at ayah 7', appliedOn: null }]);
      expect(ok(await api.checks(bilal.social, cls.id))).toEqual([]);
      expect(ok(await api.checks(assistant.social, cls.id))).toHaveLength(1);
      expect(ok(await api.groupView(teacher.social, cls.id))?.members.find((m) => m.profile.id === amina.id)?.teacher?.lastCheck).toBe(serverDay(-1));
      expect(unappliedChecks(mine, amina.id)).toHaveLength(1);
      expect(checkAsRecitation(mine[0])).toEqual({ range: { start: 5673, end: 5682 }, rating: 'shaky', day: serverDay(-1) });
    });

    it('every rating the app has is one the database keeps', async () => {
      for (const rating of ['solid', 'shaky', 'weak'] as const) {
        const id = idOf(ok(await api.recordCheck(assistant.social, cls.id, { student: bilal.id, day: serverDay(), start: 1, end: 7, rating })));
        expect(ok(await api.checks(bilal.social, cls.id)).find((c) => c.id === id)?.rating).toBe(rating);
      }
    });

    it('refuses a student who is not one, a day too far, a rating or range that is not one', async () => {
      const base = { student: amina.id, day: serverDay(), start: 1, end: 7, rating: 'solid' as const };
      expect(ok(await api.recordCheck(amina.social, cls.id, { ...base, student: bilal.id }))).toEqual({ status: 'forbidden' });
      expect(ok(await api.recordCheck(teacher.social, cls.id, { ...base, student: assistant.id }))).toEqual({ status: 'bad' });
      expect(ok(await api.recordCheck(teacher.social, cls.id, { ...base, day: serverDay(-31) }))).toEqual({ status: 'bad_day' });
      expect(ok(await api.recordCheck(teacher.social, cls.id, { ...base, day: serverDay(2) }))).toEqual({ status: 'bad_day' });
      expect(ok(await api.recordCheck(teacher.social, cls.id, { ...base, rating: 'perfect' as never }))).toEqual({ status: 'bad' });
      expect(ok(await api.recordCheck(teacher.social, cls.id, { ...base, start: 9, end: 2 }))).toEqual({ status: 'bad' });
      expect(await api.recordCheck(teacher.social, cls.id, { ...base, note: 'what a dickhead' })).toEqual({ ok: false, offline: false, message: PROBLEM_WORD.language });
      expect(ok(await api.checks(amina.social, cls.id))).toHaveLength(1);
    });

    it('the student’s phone marks it applied, once; nobody else can', async () => {
      expect(ok(await api.markCheckApplied(teacher.social, check))).toBe('forbidden');
      expect(ok(await api.markCheckApplied(bilal.social, check))).toBe('forbidden');
      expect(ok(await api.markCheckApplied(amina.social, check))).toBe('ok');
      const mine = ok(await api.checks(amina.social, cls.id));
      expect(mine[0].appliedOn).toBe(serverDay());
      expect(unappliedChecks(mine, amina.id)).toEqual([]);
      expect(ok(await api.markCheckApplied(amina.social, check))).toBe('ok');
    });

    it('staff delete a check; a student cannot', async () => {
      expect(ok(await api.deleteCheck(amina.social, check))).toBe('forbidden');
      expect(ok(await api.deleteCheck(assistant.social, check))).toBe('ok');
      expect(ok(await api.checks(amina.social, cls.id))).toEqual([]);
      expect(ok(await api.deleteCheck(assistant.social, check))).toBe('forbidden');
    });
  });

  it('the weekly report: each student’s uploaded days, for the class’s staff only', async () => {
    await upload(amina, { recited: [60, 0, 30], over: { plan: [{ done: true, minutes: 20 }], forTeacher: true } });
    const week = ok(await api.classWeek(teacher.social, cls.id));
    expect(week?.today).toBe(serverDay());
    expect([...week!.students.keys()].sort()).toEqual([amina.id, bilal.id].sort());
    const today = dayKey(Date.now());
    // Today's row with its minutes; the day three back was never the uploader's to send.
    expect(week!.students.get(amina.id)).toEqual([{ day: today, recited: true, minutes: 20, sections: 0 }]);
    expect(weekTotals(week!.students.get(amina.id)!, week!.today)).toEqual({ days: 1, minutes: 20, sections: 0 });
    expect(ok(await api.classWeek(assistant.social, cls.id))?.students.size).toBe(2);
    expect(ok(await api.classWeek(amina.social, cls.id))).toBeNull();
    const outsider = await person('Week Outsider');
    expect(ok(await api.classWeek(outsider.social, cls.id))).toBeNull();
  });

  it('lighter days: a paused student is not absent to the class’s staff, and no one else is told', async () => {
    const today = dayKey(Date.now());
    // Amina last recited five days ago, the day her lighter days began; they run two more days.
    const pause: Pause = { periods: [{ from: shiftDay(today, -5), until: shiftDay(today, 3) }] };
    const phone = { recited: [0, 0, 0, 0, 0, 40], over: { forTeacher: true, paused: true, pause } };
    const sent = await upload(amina, phone);
    expect(sent.outcome).toBe('done');
    expect(sent.sent.pause).toBe(JSON.stringify({ from: shiftDay(today, -5), until: shiftDay(today, 3) }));

    const seen = async (who: Person) => ok(await api.groupView(who.social, cls.id))!.members.find((m) => m.profile.id === amina.id);
    const forTeacher = (await seen(teacher))!;
    expect(forTeacher.teacher?.pause).toEqual({ from: shiftDay(today, -5), until: shiftDay(today, 3) });
    expect(studentGlance(forTeacher, today)).toMatchObject({ status: 'paused', awayDays: 0 });
    expect(studentGlance({ ...forTeacher, teacher: { ...forTeacher.teacher!, pause: null } }, today)).toMatchObject({ status: 'absent', reason: 'Away 5 days' });
    expect((await seen(assistant))?.teacher?.pause).toEqual(forTeacher.teacher?.pause);

    // The week: her lighter days are not missed days.
    const week = ok(await api.classWeek(teacher.social, cls.id))!;
    const view = ok(await api.groupView(teacher.social, cls.id))!;
    const row = classReport(view.members, week, [], [], today).students.find((s) => s.member.profile.id === amina.id)!;
    expect(row.glance.status).toBe('paused');
    expect(row.lighter).toBeGreaterThanOrEqual(4);
    expect(weekLine(row)).toMatch(/lighter days/);

    // Herself, a classmate and an outsider: nothing of it, in any shape.
    expect((await seen(amina))?.teacher).toBeUndefined();
    for (const who of [amina, bilal]) {
      const raw = await who.social.rpc('group_view', { p_group: cls.id });
      expect(JSON.stringify(raw.data)).not.toContain('pause');
    }
    const outsider = await person('Pause Outsider');
    expect(ok(await api.groupView(outsider.social, cls.id))).toBeNull();
    // Not a student: nothing is kept for them, and the app would not have sent it.
    expect(ok(await api.putPause(teacher.social, { from: today, until: shiftDay(today, 3) }))).toBe('sharing_off');
    await share(outsider);
    expect(ok(await api.putPause(outsider.social, { from: today, until: shiftDay(today, 3) }))).toBe('none');
    expect(ok(await api.putPause(amina.social, { from: today, until: shiftDay(today, 30) }))).toBe('bad');
    expect((await seen(teacher))?.teacher?.pause).toEqual(forTeacher.teacher?.pause);

    // She ends it today: the next upload clears it, and the days since count as they always did.
    const ended = await upload(amina, { ...phone, over: { forTeacher: true, pause: endPause(pause, today)! } }, sent.sent);
    expect(ended.outcome).toBe('done');
    const after = (await seen(teacher))!;
    expect(after.teacher?.pause).toEqual({ from: shiftDay(today, -5), until: today });
    expect(studentGlance(after, today).status).not.toBe('paused');
    expect(studentGlance(after, today).awayDays).toBe(1);
    // No pause at all (a phone restored without one): cleared.
    await upload(amina, { ...phone, over: { forTeacher: true } }, ended.sent);
    expect((await seen(teacher))?.teacher?.pause).toBeNull();
  });

  it('a server from before the lighter-days migration: the call is "unsupported", not a failure', async () => {
    // The same request to a function PostgREST does not have, which is what an older server answers for put_pause.
    const older: api.SocialClient = { ...amina.social, rpc: (fn, args) => amina.social.rpc(`${fn}_not_there_yet`, args) };
    expect(ok(await api.putPause(older, null))).toBe('unsupported');
  });

  it('a student who leaves takes their assignments, checks and teacher detail with them', async () => {
    await upload(bilal, { recited: [10], over: { forTeacher: true } });
    expect(admin(`select count(*) from public.teacher_detail where user_id = '${bilal.id}'`)).toBe('1');
    expect(ok(await api.checks(teacher.social, cls.id)).filter((c) => c.studentId === bilal.id)).toHaveLength(3);
    expect(ok(await api.leaveGroup(bilal.social, cls.id))).toBe('ok');
    expect(ok(await api.checks(teacher.social, cls.id)).filter((c) => c.studentId === bilal.id)).toEqual([]);
    expect(ok(await api.assignments(teacher.social, cls.id)).filter((a) => a.studentId === bilal.id)).toEqual([]);
    expect(admin(`select count(*) from public.teacher_detail where user_id = '${bilal.id}'`)).toBe('0');
    expect(ok(await api.checks(bilal.social))).toEqual([]);
  });

  it('when the only teacher leaves, the class closes rather than pass to a student', async () => {
    const [solo, student] = await people('Solo Teacher', 'Left Behind');
    await share(student);
    const c = await makeClass(solo, 'Closing class');
    expect(ok(await api.joinGroup(student.social, c.code)).status).toBe('joined');
    expect(ok(await api.leaveGroup(solo.social, c.id))).toBe('ok');
    expect(ok(await api.myGroups(student.social))).toEqual([]);
    expect(ok(await api.groupView(student.social, c.id))).toBeNull();
  });

  it('a class holds a hundred', async () => {
    const [t, late] = await people('Hundred Teacher', 'Hundred And First');
    await share(late);
    const c = await makeClass(t, 'Hundred');
    admin(`with made as (insert into auth.users (id) select gen_random_uuid() from generate_series(1, ${LIMITS.classMembers - 1}) returning id)
           insert into public.group_members (group_id, user_id, role) select '${c.id}', id, 'member' from made`);
    expect(ok(await api.joinGroup(late.social, c.code))).toEqual({ status: 'full' });
    const view = ok(await api.groupView(t.social, c.id));
    expect(view?.members).toHaveLength(LIMITS.classMembers);
    expect(view?.members.filter((m) => m.teacher).length).toBe(LIMITS.classMembers - 1);
  });
});
