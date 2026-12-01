import { useLocalSearchParams } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { AnnouncementsSection } from '@/components/announcements';
import { GroupKhatm } from '@/components/group-khatm';
import { NewChecks } from '@/components/teacher-check';
import { leave, SocialGate } from '@/components/social-gate';
import { assignmentReady } from '@/lib/assigned';
import { answerOf, mayApply } from '@/lib/checks';
import { type Assignment, assignedWork } from '@/lib/social/assignments';
import { classGlance, lateCounts, STATUS_WORD } from '@/lib/social/glance';
import { inviteMessage } from '@/lib/social/invite';
import { ASK, assignmentKind, assignmentTitle, dateWord, dueWord, RATING_WORD, refusalOf, roleWord, summaryLine } from '@/lib/social/words';
import { type SocialScreen, useSocialScreen } from '@/state/social-screen';
import { useStore } from '@/state/store';
import { actionMenu, reportMenu } from '@/ui/action-menu';
import { confirm } from '@/ui/confirm';
import { Button, IconButton } from '@/ui/core';
import { CodeCard, Empty, Figures, Glyph, Group, GroupMark, Loaded, nameOf, Page, PersonRow, Problem, Row, Say, STATUS_TONE, Tag } from '@/ui/social';
import { type Act, type ClassData, useAct, useClass, useLoad } from '@/ui/social-hooks';
import { ratingHue, space } from '@/ui/tokens';
import { Txt } from '@/ui/type';

/**
 * A class. Its teachers see every student at a glance (on track, slipped,
 * absent), the assignments, and the way to a student's page; a student sees
 * their open assignments (to mark done) and their checks with the teacher's
 * note. Preview in development:
 * /class?preview=full&id=00000000-0000-4000-8000-000000000102 (teacher) or …103 (student); also empty|loading|offline|error.
 */
export default function ClassScreen() {
  const screen = useSocialScreen();
  return (
    <SocialGate screen={screen} title="Class">
      {() => <ClassPage screen={screen} />}
    </SocialGate>
  );
}

function ClassPage({ screen }: { screen: SocialScreen }) {
  const params = useLocalSearchParams<{ id?: string }>();
  const id = typeof params.id === 'string' ? params.id : '';
  const { ops } = screen.social;
  const data = useClass(screen.social, id, true);
  const act = useAct();
  const view = data.value?.view ?? null;
  const staff = view ? view.role !== 'member' : false;
  // One native menu: settings for its teachers, leaving (confirmed), reporting.
  const more = async () => {
    if (!view) return;
    const choice = await actionMenu(
      [staff && { key: 'settings' as const, label: 'Class settings' }, { key: 'leave' as const, label: 'Leave class', destructive: true }, { key: 'report' as const, label: 'Report class' }],
      { title: view.group.name },
    );
    if (choice === 'settings') screen.open('/group-settings', { id });
    else if (choice === 'leave') {
      if (await confirm(ASK.leave('class', view.role))) void act.run('leave', () => ops.leaveGroup(id), { then: leave });
    } else if (choice === 'report') {
      await reportMenu('this class', async (reason) => (await act.run('report', () => ops.report({ group: id }, reason), { refuse: (status) => refusalOf(status) })) !== null);
    }
  };

  return (
    <Page
      onBack={leave}
      load={data}
      right={view ? <IconButton symbol="ellipsis" label="More" onPress={() => void more()} /> : undefined}>
      <Say notice={act.notice} />
      <Loaded load={data}>
        {(value) =>
          !value.view ? (
            <Empty symbol="graduationcap" title="Not in this class" line="You may have left, or been removed." />
          ) : value.view.role === 'member' ? (
            <Student data={value} screen={screen} act={act} reload={data.reload} />
          ) : (
            <Teacher data={value} screen={screen} act={act} reload={data.reload} />
          )
        }
      </Loaded>
    </Page>
  );
}

function Head({ data }: { data: ClassData }) {
  const view = data.view!;
  const students = view.members.filter((m) => m.role === 'member').length;
  return (
    <View style={styles.hero}>
      <GroupMark emblem={view.group.emblem} colour={view.group.colour} size={84} />
      <Txt variant="display" center accessibilityRole="header">
        {view.group.name}
      </Txt>
      <Txt variant="body" tone="muted" center>
        {view.group.description ?? (view.role === 'member' ? roleWord('member', 'class') : `${students} ${students === 1 ? 'student' : 'students'}`)}
      </Txt>
    </View>
  );
}

// ---------------------------------------------------------------- the teacher's view

function Teacher({ data, screen, act, reload }: { data: ClassData; screen: SocialScreen; act: Act; reload: () => void }) {
  const view = data.view!;
  const id = view.group.id;
  const { ops } = screen.social;
  const { today } = screen;
  const studentIds = useMemo(() => view.members.filter((m) => m.role === 'member').map((m) => m.profile.id), [view.members]);
  const glance = useMemo(
    () => classGlance(view.members, today, lateCounts(data.assignments, data.done, studentIds, today)),
    [view.members, data.assignments, data.done, studentIds, today],
  );
  const staffList = view.members.filter((m) => m.role !== 'member');
  const names = useMemo(() => new Map(view.members.map((m) => [m.profile.id, nameOf(m.profile)])), [view.members]);
  const { groupCode } = ops;
  const code = useLoad(useCallback(() => groupCode(id, false), [groupCode, id]));
  const [fresh, setFresh] = useState<string | null>(null);
  const { groupExtras } = ops;
  const extras = useLoad(useCallback(() => groupExtras(id), [groupExtras, id]));
  const sorted = useMemo(() => [...data.assignments].sort((a, b) => (a.due ?? '9999').localeCompare(b.due ?? '9999') || b.createdDay.localeCompare(a.createdDay)), [data.assignments]);

  // An assignment's own menu: what it is, and deleting it (confirmed).
  const pick = async (a: Assignment) => {
    const choice = await actionMenu([{ key: 'delete' as const, label: 'Delete assignment', destructive: true }], {
      title: assignmentTitle(a),
      message: [assignmentKind(a), dueWord(a.due, today), a.note].filter(Boolean).join(' · '),
    });
    if (choice === 'delete' && (await confirm(ASK.deleteAssignment(!a.studentId))))
      void act.run('delete', () => ops.deleteAssignment(a.id), { refuse: (status) => refusalOf(status, 'class'), said: 'Deleted.', then: reload });
  };

  const doneOf = (a: Assignment) => {
    const who = a.studentId ? [a.studentId] : studentIds;
    const finished = new Set(data.done.filter((d) => d.assignmentId === a.id).map((d) => d.studentId));
    return { done: who.filter((s) => finished.has(s)).length, of: who.length };
  };

  return (
    <>
      <Head data={data} />

      <AnnouncementsSection screen={screen} group={view.group} extras={extras.value} />
      <GroupKhatm screen={screen} group={view.group} members={view.members} />

      {glance.students.length === 0 ? (
        <Empty symbol="person.2" title="No students yet" line="Share the code below." />
      ) : (
        <>
          <Figures
            items={[
              { value: String(glance.counts.on_track), label: STATUS_WORD.on_track },
              { value: String(glance.counts.slipped), label: STATUS_WORD.slipped },
              { value: String(glance.counts.absent), label: STATUS_WORD.absent },
              ...(glance.counts.paused ? [{ value: String(glance.counts.paused), label: STATUS_WORD.paused }] : []),
            ]}
          />
          <Group>
            <Row lead={<Glyph symbol="chart.bar.fill" tone="blue" />} title="This week" sub="Each student, beside last week" onPress={() => screen.open('/class-report', { id })} />
          </Group>
          <Group title="Students">
            {glance.students.map(({ member, glance: g }) => (
              <PersonRow
                key={member.profile.id}
                person={member.profile}
                sub={g.reason}
                right={<Tag label={STATUS_WORD[g.status]} tone={STATUS_TONE[g.status]} />}
                onPress={() => screen.open('/student', { class: id, id: member.profile.id })}
                accessibilityLabel={`${nameOf(member.profile)}, ${STATUS_WORD[g.status]}, ${g.reason}`}
              />
            ))}
          </Group>
        </>
      )}

      {data.missing?.assignments ? (
        <Problem failure={data.missing.assignments} onRetry={reload} />
      ) : (
        <Group title="Assignments">
          {sorted.map((a) => {
            const count = doneOf(a);
            return (
              <Row
                key={a.id}
                lead={<Glyph symbol={a.memorize ? 'plus' : 'arrow.counterclockwise'} tone={a.memorize ? 'gold' : 'blue'} />}
                title={assignmentTitle(a)}
                sub={`${a.studentId ? (names.get(a.studentId) ?? 'A student') : 'Whole class'} · ${dueWord(a.due, today)}`}
                detail={`${count.done}/${count.of}`}
                onPress={() => void pick(a)}
                menu
                accessibilityLabel={`${assignmentKind(a)} ${assignmentTitle(a)}, ${dueWord(a.due, today)}, ${count.done} of ${count.of} done`}
              />
            );
          })}
        </Group>
      )}
      <Button label="New assignment" onPress={() => screen.open('/assign', { class: id })} />

      <Group title="Teachers">
        {staffList.map((m) => (
          <PersonRow key={m.profile.id} person={m.profile} sub={roleWord(m.role, 'class')} detail={m.profile.id === screen.me?.id ? 'You' : undefined} />
        ))}
      </Group>

      <CodeCard
        title="Class code"
        code={fresh ?? code.value ?? (code.ready || code.failure ? '' : null)}
        message={(c) => inviteMessage('join', c, { name: view.group.name, isClass: true })}
        hint={view.group.joiningOpen ? 'Students join with this.' : 'Joining is closed.'}
        busy={act.busy === 'rotate'}
        onNew={() => void act.run('rotate', () => ops.groupCode(id, true), { then: setFresh, said: 'New code. The old one stopped working.' })}
      />

    </>
  );
}

// ---------------------------------------------------------------- the student's view

function Student({ data, screen, act, reload }: { data: ClassData; screen: SocialScreen; act: Act; reload: () => void }) {
  const view = data.view!;
  const { ops } = screen.social;
  const { today, now } = screen;
  const me = screen.me?.id ?? '';
  const work = useMemo(() => assignedWork(data.assignments, data.done, me, today), [data.assignments, data.done, me, today]);
  // What the student's own recitations have covered (lib/assigned): offered as done, never sent by itself.
  const { snapshot, agenda, teacherChecks, settings } = useStore();
  const ready = useMemo(
    () => new Set(work.open.filter((a) => assignmentReady(a, snapshot, now, agenda.assigned)).map((a) => a.id)),
    [work.open, snapshot, now, agenda.assigned],
  );
  const finished = useMemo(() => {
    const byId = new Map(data.assignments.map((a) => [a.id, a]));
    return data.done
      .filter((d) => d.studentId === me && byId.has(d.assignmentId))
      .sort((a, b) => b.doneOn.localeCompare(a.doneOn))
      .slice(0, 5)
      .map((d) => ({ assignment: byId.get(d.assignmentId)!, on: d.doneOn }));
  }, [data.assignments, data.done, me]);
  const checks = useMemo(() => data.checks.filter((c) => c.studentId === me).sort((a, b) => b.day.localeCompare(a.day)).slice(0, 10), [data.checks, me]);
  const teachers = view.members.filter((m) => m.role !== 'member');
  const classmates = view.members.filter((m) => m.role === 'member' && m.profile.id !== me);
  const { groupExtras } = ops;
  const classId = view.group.id;
  const extras = useLoad(useCallback(() => groupExtras(classId), [groupExtras, classId]));

  const mark = (a: Assignment, done: boolean) =>
    void act.run(`done:${a.id}`, () => ops.setAssignmentDone(a.id, done), { refuse: (status) => refusalOf(status, 'class'), then: reload });

  return (
    <>
      <Head data={data} />

      <AnnouncementsSection screen={screen} group={view.group} extras={extras.value} />
      <GroupKhatm screen={screen} group={view.group} members={view.members} />

      <NewChecks social={screen.social} classId={classId} />

      {data.missing?.assignments ? (
        <Problem failure={data.missing.assignments} onRetry={reload} />
      ) : work.open.length === 0 ? (
        <Empty symbol="checkmark.circle" title="Nothing to do" line="Your teacher hasn’t set anything new." />
      ) : (
        <Group title="To do">
          {work.open.map((a) => {
            const late = a.due !== null && a.due < today;
            return (
              <Row
                key={a.id}
                lead={<Glyph symbol={a.memorize ? 'plus' : 'arrow.counterclockwise'} tone={a.memorize ? 'gold' : 'blue'} />}
                title={assignmentTitle(a)}
                sub={a.note ? `${assignmentKind(a)} · ${a.note}` : assignmentKind(a)}
                note={ready.has(a.id) ? { text: 'Recited. Mark it done?', tone: 'emerald' } : { text: dueWord(a.due, today), tone: late ? 'coral' : 'emerald' }}
                right={<Button small kind="go" label="Done" busy={act.busy === `done:${a.id}`} disabled={act.busy !== null} onPress={() => mark(a, true)} />}
              />
            );
          })}
        </Group>
      )}

      {data.missing?.assignments ? null : (
        <Group title="Done">
          {finished.map(({ assignment, on }) => (
            <Row
              key={assignment.id}
              lead={<Glyph symbol="checkmark" tone="emerald" />}
              title={assignmentTitle(assignment)}
              sub={`${assignmentKind(assignment)} · ${dateWord(on)}`}
              right={<Button small kind="outline" label="Undo" busy={act.busy === `done:${assignment.id}`} disabled={act.busy !== null} onPress={() => mark(assignment, false)} />}
            />
          ))}
        </Group>
      )}

      {data.missing?.checks ? (
        <Problem failure={data.missing.checks} onRetry={reload} />
      ) : (
        <>
          <Group title="Checks">
            {checks.map((c) => (
              <Row
                key={c.id}
                title={assignmentTitle({ memorize: c.range, review: null })}
                sub={c.note ? `${dateWord(c.day)} · ${c.note}` : dateWord(c.day)}
                right={
                  // "Not now" on its card: it can still be applied from here, by the same path.
                  me && settings.hifz !== false && answerOf(teacherChecks, c.id) === 'declined' && mayApply(c, me, teacherChecks) ? (
                    <Button
                      small
                      kind="outline"
                      label="Apply"
                      accessibilityHint="Applies this check to your plan"
                      busy={act.busy === `apply:${c.id}`}
                      disabled={act.busy !== null}
                      onPress={() => void act.run(`apply:${c.id}`, async () => ((await screen.social.answerCheck(c, true)) ? { ok: true as const, value: 'ok' } : { ok: false as const, offline: false, message: 'That did not save. Try again.' }), { then: reload })}
                    />
                  ) : (
                    <Tag label={RATING_WORD[c.rating]} tone={ratingHue[c.rating]} />
                  )
                }
                accessibilityLabel={`${assignmentTitle({ memorize: c.range, review: null })}, ${RATING_WORD[c.rating]}, ${dateWord(c.day)}${c.note ? `. ${c.note}` : ''}`}
              />
            ))}
          </Group>
          {checks.length === 0 ? <Txt variant="caption">No checks yet. Your teacher records them.</Txt> : null}
        </>
      )}

      <Group title="Teachers">
        {teachers.map((m) => (
          <PersonRow key={m.profile.id} person={m.profile} sub={roleWord(m.role, 'class')} />
        ))}
      </Group>

      {view.group.peersVisible ? (
        <Group title="Classmates">
          {classmates.map((m) => (
            <PersonRow
              key={m.profile.id}
              person={m.profile}
              sub={summaryLine(m.summary, now) || `@${m.profile.handle}`}
              onPress={() => screen.open('/friend', { id: m.profile.id, group: view.group.id })}
            />
          ))}
        </Group>
      ) : (
        <Txt variant="caption" center>
          Only your teachers see your progress here.
        </Txt>
      )}
    </>
  );
}

const styles = StyleSheet.create({
  hero: { alignItems: 'center', gap: space.xs },
});
