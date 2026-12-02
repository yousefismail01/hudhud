/**
 * The hot views at the size the caps allow, in a database with a few thousand
 * other people in it: a full friends list, a full public group, a full class
 * with a year of assignments, a busy directory. Each is one request from the
 * app; this checks each still answers quickly, and that the screens' loads are
 * not one request per row.
 *
 * The budgets are loose (a laptop under load must pass) and are there to catch
 * a missing index, not to benchmark: a view that scans a whole table per member
 * is tens of times over.
 */
import { deleteAccountRow } from '@/lib/account-api';
import * as api from '@/lib/social/api';
import { weekDaysOf } from '@/lib/calendar';
import { LIMITS } from '@/lib/social/types';

import { admin, calls, clientFor, ok, people, type Person, serverDay } from './harness';
import { phoneToday, shareAll } from './scene';

const BUDGET_MS = 1500;

async function timed<T>(label: string, run: () => Promise<T>): Promise<{ value: T; ms: number }> {
  await run();
  const started = performance.now();
  const value = await run();
  const ms = Math.round(performance.now() - started);
  timings.push(`${label}: ${ms} ms`);
  return { value, ms };
}
const timings: string[] = [];

describe('at the size the caps allow', () => {
  let me: Person;
  let teacher: Person;
  let group: string;
  let cls: string;

  beforeAll(async () => {
    [me, teacher] = await people('Scale Reciter', 'Scale Teacher');
    await shareAll(me);
    // The crowd: 1,500 people who share, each with a summary and 30 days of activity.
    const seed = `
      create table scale_crowd as select gen_random_uuid() as id, n from generate_series(1, 1500) n;
      insert into auth.users (id, raw_user_meta_data) select id, jsonb_build_object('full_name', 'Crowd ' || n) from scale_crowd;
      insert into public.share_settings (user_id) select id from scale_crowd;
      insert into public.summaries (user_id, day, juz_kept, passages, sections_kept, juz_complete, streak, best_streak, noor, today, today_minutes, khatm_count, goal)
        select id, current_date, array_fill(0::smallint, array[30]), decode(repeat('00', 139), 'hex'), 0, 0, n % 50, 50, n * 10, 'done', 10, 0, 'all' from scale_crowd;
      insert into public.daily_activity (user_id, day, minutes, noor, sections_new, recited)
        select c.id, current_date - d, 20, 100, 1, true from scale_crowd c cross join generate_series(0, 29) d;
      -- 200 of them are my friends.
      insert into public.friendships (low, high) select least(id, '${me.id}'), greatest(id, '${me.id}') from scale_crowd where n <= ${LIMITS.friends};
      -- A public group at its cap, with me in it, and 100 other public groups of 10.
      with g as (insert into public.groups (kind, name, visibility) values ('group', 'Scale full group', 'public') returning id)
        insert into public.group_members (group_id, user_id, role)
        select g.id, '${me.id}', 'owner' from g union all select g.id, c.id, 'member' from g, scale_crowd c where c.n <= ${LIMITS.publicGroupMembers - 1};
      with g as (insert into public.groups (kind, name, visibility) select 'group', 'Scale public ' || n, 'public' from generate_series(1, 100) n returning id, name)
        insert into public.group_members (group_id, user_id, role)
        select g.id, c.id, 'member' from g join scale_crowd c on c.n between (substring(g.name from '[0-9]+')::int * 10) and (substring(g.name from '[0-9]+')::int * 10 + 9);
      -- A class at its cap: 99 students, a year of whole-class assignments each of them did, and a check a week each.
      with g as (insert into public.groups (kind, name) values ('class', 'Scale full class') returning id)
        insert into public.group_members (group_id, user_id, role)
        select g.id, '${teacher.id}', 'owner' from g union all select g.id, c.id, 'member' from g, scale_crowd c where c.n between 1001 and ${1000 + LIMITS.classMembers - 1};
      insert into public.assignments (class_id, review_from, review_to)
        select g.id, 1, 7 from public.groups g, generate_series(1, 365) where g.name = 'Scale full class';
      insert into public.assignment_done (assignment_id, class_id, student_id, done_on)
        select a.id, a.class_id, m.user_id, current_date from public.assignments a join public.group_members m on m.group_id = a.class_id and m.role = 'member'
        where a.class_id = (select id from public.groups where name = 'Scale full class');
      insert into public.checks (class_id, student_id, day, ayah_from, ayah_to, rating)
        select m.group_id, m.user_id, current_date - w * 7, 1, 7, 'solid' from public.group_members m, generate_series(0, 51) w
        where m.role = 'member' and m.group_id = (select id from public.groups where name = 'Scale full class');
      -- Twenty other classes as busy, so the class's rows are a small part of each table.
      with g as (insert into public.groups (kind, name) select 'class', 'Scale other class ' || n from generate_series(1, 20) n returning id, name),
           mem as (insert into public.group_members (group_id, user_id, role)
                   select g.id, c.id, 'member' from g join scale_crowd c on c.n between 200 + (substring(g.name from '[0-9]+')::int * 30) and 200 + (substring(g.name from '[0-9]+')::int * 30) + 29 returning group_id, user_id),
           a as (insert into public.assignments (class_id, review_from, review_to) select g.id, 1, 7 from g, generate_series(1, 200) returning id, class_id)
        insert into public.assignment_done (assignment_id, class_id, student_id, done_on) select a.id, a.class_id, mem.user_id, current_date from a join mem on mem.group_id = a.class_id;
      drop table scale_crowd;
      analyze
    `;
    // One statement at a time: in a single transaction the foreign-key checks run against tables with no statistics yet, and take minutes.
    for (const statement of seed.split(/;\n/)) admin(statement);
    group = admin(`select id from public.groups where name = 'Scale full group'`);
    cls = admin(`select id from public.groups where name = 'Scale full class'`);
  }, 180_000);

  afterAll(() => {
    // For the report: what each took on this machine.
    console.log(`Hot views at full size (second call of each):\n  ${timings.join('\n  ')}`);
  });

  it('two hundred friends, each with a summary and a board figure, in one request', async () => {
    calls.length = 0;
    const { value, ms } = await timed('friends_view, 200 friends', () => api.friendsView(me.social, 'noor_week', phoneToday()));
    const view = ok(value);
    expect(view.friends).toHaveLength(LIMITS.friends);
    // 100 noor a day up to the server's date, over the viewer's Monday-to-Sunday week.
    const days = weekDaysOf(phoneToday()).filter((d) => d <= serverDay()).length;
    expect(view.friends.every((f) => f.summary !== null && f.metric === days * 100)).toBe(true);
    expect(calls).toEqual(['friends_view_on', 'friends_view_on']);
    expect(ms).toBeLessThan(BUDGET_MS);
  });

  it('a public group of two hundred, in one request', async () => {
    const { value, ms } = await timed('group_view, 200 members', () => api.groupView(me.social, group));
    expect(ok(value)?.members).toHaveLength(LIMITS.publicGroupMembers);
    expect(ms).toBeLessThan(BUDGET_MS);
  });

  it('a class of a hundred with a year of assignments and checks, as its teacher', async () => {
    const { value, ms } = await timed('group_view, class of 100 as teacher', () => api.groupView(teacher.social, cls));
    const members = ok(value)!.members.filter((m) => m.teacher);
    expect(members).toHaveLength(LIMITS.classMembers - 1);
    expect(members.every((m) => m.teacher!.assigned === 365 && m.teacher!.done === 365 && m.teacher!.days30 === 30 && m.teacher!.lastCheck !== null)).toBe(true);
    expect(ms).toBeLessThan(BUDGET_MS);
  });

  it('the weekly report of that class', async () => {
    const { value, ms } = await timed('class_week, 99 students', () => api.classWeek(teacher.social, cls));
    const week = ok(value)!;
    expect(week.students.size).toBe(LIMITS.classMembers - 1);
    expect([...week.students.values()].every((days) => days.length === 14)).toBe(true);
    expect(ms).toBeLessThan(BUDGET_MS);
  });

  it('the teacher’s tables: a year of assignments and who did them', async () => {
    const a = await timed('assignments, 365 rows', () => api.assignments(teacher.social, cls));
    expect(ok(a.value)).toHaveLength(365);
    const c = await timed('checks, one class', () => api.checks(teacher.social, cls));
    // PostgREST answers at most a thousand rows; a class of 99 with a check a week passes that in ten weeks.
    expect(ok(c.value).length).toBe(1000);
    expect(a.ms + c.ms).toBeLessThan(2 * BUDGET_MS);
  });

  it('the directory with a hundred public groups in it', async () => {
    const { value, ms } = await timed('public_groups, 101 public groups', () => api.publicGroups(me.social, 'Scale'));
    const page = ok(value);
    expect(page.status === 'ok' && page.directory.groups[0]).toMatchObject({ name: 'Scale full group', members: LIMITS.publicGroupMembers, full: true, member: true });
    expect(page.status === 'ok' && page.directory.more).toBe(true);
    expect(ms).toBeLessThan(BUDGET_MS);
  });

  it('the hub’s lists and a khatm board', async () => {
    const mine = await timed('my_groups', () => api.myGroups(me.social));
    expect(ok(mine.value)).toHaveLength(1);
    const extras = await timed('my_group_extras', () => api.myGroupExtras(me.social));
    expect(ok(extras.value)).toHaveLength(1);
    const started = ok(await api.startGroupKhatm(me.social, group));
    if (started.status !== 'ok') throw new Error(started.status);
    const shared = await timed('share_out_khatm, 200 members', () => api.shareOutKhatm(me.social, started.id));
    expect(ok(shared.value)).toBe('ok');
    const board = await timed('group_khatm_view, 30 juz', () => api.groupKhatmView(me.social, group));
    expect(ok(board.value)?.open?.juz).toHaveLength(30);
    expect(mine.ms + extras.ms + shared.ms + board.ms).toBeLessThan(4 * BUDGET_MS);
  });

  it('a student of that class leaves, and a member of the crowd deletes their account', async () => {
    const student = admin(`select user_id from public.group_members where group_id = '${cls}' and role = 'member' limit 1`);
    const started = performance.now();
    expect(ok(await api.leaveGroup(clientFor(student) as unknown as api.SocialClient, cls))).toBe('ok');
    const left = Math.round(performance.now() - started);
    timings.push(`leave_group, a student with 365 done and 52 checks: ${left} ms`);
    expect(admin(`select count(*) from public.assignment_done where student_id = '${student}' and class_id = '${cls}'`)).toBe('0');
    const again = performance.now();
    expect(await deleteAccountRow(clientFor(student))).toEqual({ status: 'ok' });
    const deleted = Math.round(performance.now() - again);
    timings.push(`delete_my_account, one of the crowd: ${deleted} ms`);
    expect(left).toBeLessThan(BUDGET_MS);
    expect(deleted).toBeLessThan(BUDGET_MS);
  });
});
