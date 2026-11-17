import { useLocalSearchParams } from 'expo-router';
import { useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { leave, SocialGate } from '@/components/social-gate';
import { titleOfRanges } from '@/lib/labels';
import type { Assignment, Check } from '@/lib/social/assignments';
import { currentJuz, juzPositions, slippingPassages } from '@/lib/social/decode';
import { STATUS_WORD, studentGlance } from '@/lib/social/glance';
import { placeOf } from '@/lib/social/places';
import { runsOf } from '@/lib/social/range';
import { assignedWork } from '@/lib/social/assignments';
import { assignmentKind, assignmentTitle, dateWord, dueWord, keptWord, RATING_WORD, refusalOf } from '@/lib/social/words';
import { type SocialScreen, useSocialScreen } from '@/state/social-screen';
import { Avatar } from '@/ui/avatar';
import { Button } from '@/ui/core';
import { JuzGrid } from '@/ui/juz-grid';
import { Choice, Sheet } from '@/ui/sheet';
import { Empty, Figures, Glyph, Group, Loaded, nameOf, Page, Row, Say, STATUS_TONE, Tag } from '@/ui/social';
import { type Act, type ClassData, useAct, useClass } from '@/ui/social-hooks';
import { ratingHue, space } from '@/ui/tokens';
import { Txt } from '@/ui/type';

/** Weak sections are named up to this many stretches; the rest are a count. */
const WEAK_SHOWN = 8;

/**
 * One student, as their teachers see them: how they stand, days recited,
 * progress across the Quran, the sections that are slipping, their
 * assignments and the checks recorded. Preview in development:
 * /student?preview=full&class=00000000-0000-4000-8000-000000000102&id=00000000-0000-4000-8000-000000000008
 * (…008 slipped, …003 on track, …007 absent, …006 nothing shared).
 */
export default function StudentScreen() {
  const screen = useSocialScreen();
  return (
    <SocialGate screen={screen} title="Student">
      {() => <StudentPage screen={screen} />}
    </SocialGate>
  );
}

function StudentPage({ screen }: { screen: SocialScreen }) {
  const params = useLocalSearchParams<{ id?: string; class?: string }>();
  const id = typeof params.id === 'string' ? params.id : '';
  const classId = typeof params.class === 'string' ? params.class : '';
  const data = useClass(screen.social, classId);
  const act = useAct();
  return (
    <Page onBack={leave} load={data}>
      <Say notice={act.notice} />
      <Loaded load={data}>
        {(value) => {
          const member = value.view && value.view.role !== 'member' ? value.view.members.find((m) => m.profile.id === id && m.role === 'member') : undefined;
          return member ? (
            <Body data={value} studentId={id} screen={screen} act={act} reload={data.reload} />
          ) : (
            <Empty symbol="person.slash" title="Not here" line="They may have left the class." />
          );
        }}
      </Loaded>
    </Page>
  );
}

function Body({ data, studentId, screen, act, reload }: { data: ClassData; studentId: string; screen: SocialScreen; act: Act; reload: () => void }) {
  const view = data.view!;
  const classId = view.group.id;
  const { ops } = screen.social;
  const { today } = screen;
  const member = view.members.find((m) => m.profile.id === studentId)!;
  const { profile, summary, teacher } = member;
  const name = nameOf(profile);
  const mine = useMemo(() => data.assignments.filter((a) => a.studentId === null || a.studentId === studentId), [data.assignments, studentId]);
  const work = useMemo(() => assignedWork(mine, data.done, studentId, today), [mine, data.done, studentId, today]);
  const open = useMemo(() => new Set(work.open.map((a) => a.id)), [work.open]);
  const glance = studentGlance(member, today, work.late.length);
  const weak = teacher ? runsOf(slippingPassages(teacher)) : [];
  const checks = useMemo(() => data.checks.filter((c) => c.studentId === studentId).sort((a, b) => b.day.localeCompare(a.day)), [data.checks, studentId]);
  const positions = summary ? juzPositions(summary) : null;
  const here = summary ? (placeOf(summary)?.juz ?? currentJuz(summary)) : null;
  const [picked, setPicked] = useState<{ assignment: Assignment } | { check: Check } | null>(null);

  return (
    <>
      <View style={styles.hero}>
        <Avatar avatar={profile.avatar} of={profile} size={96} />
        <Txt variant="display" center accessibilityRole="header">
          {name}
        </Txt>
        <View style={styles.status}>
          <Tag label={STATUS_WORD[glance.status]} tone={STATUS_TONE[glance.status]} />
          <Txt variant="caption">{glance.reason}</Txt>
        </View>
      </View>

      {teacher ? (
        <Figures
          items={[
            { value: `${teacher.days7}/7`, label: 'Days this week' },
            { value: `${teacher.days30}/30`, label: 'Days this month' },
            { value: String(teacher.minutes7), label: 'Minutes this week' },
          ]}
        />
      ) : null}

      {summary ? (
        <Group>
          <Row title="Kept" detail={keptWord(summary)} />
          {summary.streak !== undefined ? <Row title="Streak" detail={`${summary.streak} ${summary.streak === 1 ? 'day' : 'days'}`} /> : null}
          {teacher ? <Row title="Assignments done" detail={`${teacher.done} of ${teacher.assigned}`} /> : null}
          <Row title="Last check" detail={teacher?.lastCheck ? dateWord(teacher.lastCheck) : 'None yet'} />
        </Group>
      ) : (
        <Txt variant="caption" center>
          {name}’s app hasn’t shared anything yet.
        </Txt>
      )}

      <View style={styles.pair}>
        <Button label="Record a check" onPress={() => screen.open('/check', { class: classId, student: studentId })} style={styles.fill} />
        <Button kind="outline" label="Assign" onPress={() => screen.open('/assign', { class: classId, student: studentId })} style={styles.fill} />
      </View>

      <Group title="Slipping">
        {weak.slice(0, WEAK_SHOWN).map((range) => (
          <Row key={range.start} lead={<Glyph symbol="arrow.down.right" tone="coral" />} title={titleOfRanges([range])} />
        ))}
      </Group>
      {weak.length > WEAK_SHOWN ? <Txt variant="caption">And {weak.length - WEAK_SHOWN} more.</Txt> : null}
      {teacher && !teacher.strength ? <Txt variant="caption">Weak sections show once their app next opens.</Txt> : null}
      {teacher?.strength && weak.length === 0 && summary && (summary.sectionsKept ?? 0) > 0 ? <Txt variant="caption">Nothing slipping.</Txt> : null}

      {positions ? (
        <View style={styles.block}>
          <Txt variant="micro" tone="muted" accessibilityRole="header">
            Progress
          </Txt>
          <JuzGrid positions={positions} current={here} name={name} onOpen={(juz) => screen.open('/friend-juz', { id: studentId, juz: String(juz), group: classId })} />
        </View>
      ) : null}

      <Group title="Assignments">
        {mine.map((a) => (
          <Row
            key={a.id}
            lead={<Glyph symbol={open.has(a.id) ? (a.memorize ? 'plus' : 'arrow.counterclockwise') : 'checkmark'} tone={open.has(a.id) ? (a.memorize ? 'gold' : 'blue') : 'emerald'} />}
            title={assignmentTitle(a)}
            sub={`${assignmentKind(a)}${a.studentId ? '' : ' · Whole class'}`}
            note={open.has(a.id) ? { text: dueWord(a.due, today), tone: a.due !== null && a.due < today ? 'coral' : 'emerald' } : { text: 'Done', tone: 'emerald' }}
            onPress={() => setPicked({ assignment: a })}
          />
        ))}
      </Group>

      <Group title="Checks">
        {checks.map((c) => (
          <Row
            key={c.id}
            title={titleOfRanges([c.range])}
            sub={c.note ? `${dateWord(c.day)} · ${c.note}` : dateWord(c.day)}
            right={<Tag label={RATING_WORD[c.rating]} tone={ratingHue[c.rating]} />}
            onPress={() => setPicked({ check: c })}
            accessibilityLabel={`${titleOfRanges([c.range])}, ${RATING_WORD[c.rating]}, ${dateWord(c.day)}`}
          />
        ))}
      </Group>

      <Sheet
        visible={!!picked}
        title={picked ? ('assignment' in picked ? assignmentTitle(picked.assignment) : titleOfRanges([picked.check.range])) : ''}
        message={picked ? ('assignment' in picked ? (picked.assignment.note ?? dueWord(picked.assignment.due, today)) : (picked.check.note ?? RATING_WORD[picked.check.rating])) : undefined}
        onClose={() => setPicked(null)}>
        <Choice
          label={picked && 'check' in picked ? 'Delete check' : picked && 'assignment' in picked && !picked.assignment.studentId ? 'Delete for the class' : 'Delete assignment'}
          danger
          disabled={act.busy !== null}
          onPress={() => {
            const target = picked;
            setPicked(null);
            if (!target) return;
            void act.run('delete', () => ('check' in target ? ops.deleteCheck(target.check.id) : ops.deleteAssignment(target.assignment.id)), {
              refuse: (status) => refusalOf(status, 'class'),
              said: 'Deleted.',
              then: reload,
            });
          }}
        />
        <Choice label="Keep" onPress={() => setPicked(null)} />
      </Sheet>
    </>
  );
}

const styles = StyleSheet.create({
  hero: { alignItems: 'center', gap: space.xs },
  status: { flexDirection: 'row', alignItems: 'center', gap: space.s, marginTop: space.xs },
  pair: { flexDirection: 'row', gap: space.s },
  fill: { flex: 1 },
  block: { gap: space.m },
});
