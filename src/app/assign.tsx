import { useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import { View } from 'react-native';

import { RangePicker } from '@/components/range-picker';
import { leave, SocialGate } from '@/components/social-gate';
import type { AyahRange } from '@/data/quran';
import { PROBLEM_WORD, textProblem } from '@/lib/social/filter';
import { LIMITS } from '@/lib/social/types';
import { refusalOf } from '@/lib/social/words';
import { shiftDay } from '@/lib/strength';
import { type SocialScreen, useSocialScreen } from '@/state/social-screen';
import { Button } from '@/ui/core';
import { Chips, Empty, Field, Loaded, nameOf, Page, Say } from '@/ui/social';
import { useAct, useLoad } from '@/ui/social-hooks';
import { space } from '@/ui/tokens';
import { Txt } from '@/ui/type';

const DUE = [
  { key: 0, label: 'No date' },
  { key: 1, label: 'Tomorrow' },
  { key: 3, label: '3 days' },
  { key: 7, label: '1 week' },
  { key: 14, label: '2 weeks' },
] as const;

/**
 * A teacher sets work: memorize or review a stretch, for one student or the
 * whole class, with a due day and a short note. It is listed for the student;
 * it does not change their plan. /assign?class=…(&student=…).
 * Preview in development: /assign?preview=full&class=00000000-0000-4000-8000-000000000102
 */
export default function AssignScreen() {
  const screen = useSocialScreen();
  return (
    <SocialGate screen={screen} title="Assign">
      {() => <Assign screen={screen} />}
    </SocialGate>
  );
}

function Assign({ screen }: { screen: SocialScreen }) {
  const params = useLocalSearchParams<{ class?: string; student?: string }>();
  const classId = typeof params.class === 'string' ? params.class : '';
  const { groupView, ops } = screen.social;
  const view = useLoad(useCallback((fresh: boolean) => groupView(classId, fresh), [groupView, classId]));
  const [student, setStudent] = useState<string>(typeof params.student === 'string' && params.student ? params.student : 'all');
  const [kind, setKind] = useState<'memorize' | 'review'>('memorize');
  const [range, setRange] = useState<AyahRange | null>(null);
  const [due, setDue] = useState<number>(7);
  const [note, setNote] = useState('');
  const act = useAct();
  const noteProblem = textProblem(note, { contact: true });

  const save = () => {
    if (!range) return;
    void act.run(
      'save',
      () =>
        ops.createAssignment(classId, {
          student: student === 'all' ? null : student,
          memorize: kind === 'memorize' ? range : null,
          review: kind === 'review' ? range : null,
          due: due ? shiftDay(screen.today, due) : null,
          note: note.trim() || null,
        }),
      { refuse: (result) => (result.status === 'ok' ? null : result.status === 'limited' ? 'Too many assignments. Delete some first.' : refusalOf(result.status, 'class')), then: leave },
    );
  };

  return (
    <Page title="Assign" onBack={leave} close load={view} footer={<Button label="Assign" busy={act.busy === 'save'} disabled={!range || !view.value || view.value.role === 'member' || noteProblem !== null} onPress={save} />}>
      <Say notice={act.notice ?? (noteProblem ? { text: PROBLEM_WORD[noteProblem], tone: 'coral' } : null)} />
      <Loaded load={view}>
        {(value) => {
          if (!value || value.role === 'member') return <Empty symbol="lock" title="Teachers only" line="Only a class’s teachers set work." />;
          const students = value.members.filter((m) => m.role === 'member');
          return (
            <>
              <View style={{ gap: space.m }}>
                <Txt variant="micro" tone="muted" accessibilityRole="header">
                  For
                </Txt>
                <Chips options={[{ key: 'all', label: 'Whole class' }, ...students.map((m) => ({ key: m.profile.id, label: nameOf(m.profile) }))]} value={student} onChange={setStudent} />
              </View>
              <View style={{ gap: space.m }}>
                <Txt variant="micro" tone="muted" accessibilityRole="header">
                  To
                </Txt>
                <Chips
                  options={[
                    { key: 'memorize', label: 'Memorize' },
                    { key: 'review', label: 'Review' },
                  ]}
                  value={kind}
                  onChange={setKind}
                  tone={kind === 'memorize' ? 'gold' : 'blue'}
                />
              </View>
              <RangePicker onChange={setRange} />
              <View style={{ gap: space.m }}>
                <Txt variant="micro" tone="muted" accessibilityRole="header">
                  Due
                </Txt>
                <Chips options={DUE} value={due} onChange={setDue} />
              </View>
              <Field label="Note (optional)" placeholder="A short word" value={note} onChangeText={setNote} maxLength={LIMITS.noteLength} returnKeyType="done" />
            </>
          );
        }}
      </Loaded>
    </Page>
  );
}
