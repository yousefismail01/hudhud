import { useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { RangePicker } from '@/components/range-picker';
import { leave, SocialGate } from '@/components/social-gate';
import type { AyahRange } from '@/data/quran';
import { PROBLEM_WORD, textProblem } from '@/lib/social/filter';
import { LIMITS, type Rating } from '@/lib/social/types';
import { RATING_WORD, refusalOf } from '@/lib/social/words';
import { type SocialScreen, useSocialScreen } from '@/state/social-screen';
import { Button, Tile } from '@/ui/core';
import { Empty, Field, Heading, Loaded, nameOf, Page, Say } from '@/ui/social';
import { useAct, useLoad } from '@/ui/social-hooks';
import { ratingHue, space } from '@/ui/tokens';
import { Txt } from '@/ui/type';

const RATINGS: readonly Rating[] = ['solid', 'shaky', 'weak'];

/**
 * A teacher records what a student recited to them today: the stretch, how it
 * went, a short note. The student sees it; it does not change their progress.
 * /check?class=…&student=…. Preview in development:
 * /check?preview=full&class=00000000-0000-4000-8000-000000000102&student=00000000-0000-4000-8000-000000000008
 */
export default function CheckScreen() {
  const screen = useSocialScreen();
  return (
    <SocialGate screen={screen} title="Check">
      {() => <CheckForm screen={screen} />}
    </SocialGate>
  );
}

function CheckForm({ screen }: { screen: SocialScreen }) {
  const params = useLocalSearchParams<{ class?: string; student?: string }>();
  const classId = typeof params.class === 'string' ? params.class : '';
  const studentId = typeof params.student === 'string' ? params.student : '';
  const { groupView, ops } = screen.social;
  const view = useLoad(useCallback((fresh: boolean) => groupView(classId, fresh), [groupView, classId]));
  const [range, setRange] = useState<AyahRange | null>(null);
  const [rating, setRating] = useState<Rating | null>(null);
  const [note, setNote] = useState('');
  const act = useAct();
  const noteProblem = textProblem(note, { contact: true });
  const student = view.value && view.value.role !== 'member' ? view.value.members.find((m) => m.profile.id === studentId && m.role === 'member') : undefined;

  const save = () => {
    if (!range || !rating) return;
    void act.run('save', () => ops.recordCheck(classId, { student: studentId, day: screen.today, start: range.start, end: range.end, rating, note: note.trim() || null }), {
      refuse: (result) => (result.status === 'ok' ? null : refusalOf(result.status, 'class')),
      then: leave,
    });
  };

  return (
    <Page title="Check" onBack={leave} close load={view} footer={<Button label="Save check" busy={act.busy === 'save'} disabled={!range || !rating || !student || noteProblem !== null} onPress={save} />}>
      <Say notice={act.notice ?? (noteProblem ? { text: PROBLEM_WORD[noteProblem], tone: 'coral' } : null)} />
      <Loaded load={view}>
        {() =>
          !student ? (
            <Empty symbol="lock" title="Teachers only" line="Only a class’s teachers record checks." />
          ) : (
            <>
              <Heading title={`${nameOf(student.profile)} recited`} line="Today, to you." />
              <RangePicker onChange={setRange} />
              <View style={styles.block}>
                <Txt variant="micro" tone="muted" accessibilityRole="header">
                  How did it go?
                </Txt>
                <View style={styles.tiles}>
                  {RATINGS.map((r) => (
                    <Tile key={r} label={RATING_WORD[r]} selected={rating === r} tone={ratingHue[r]} onPress={() => setRating(r)} style={styles.tile}>
                      <Txt variant="label" tone={rating === r ? ratingHue[r] : 'text'} style={styles.tileText}>
                        {RATING_WORD[r]}
                      </Txt>
                    </Tile>
                  ))}
                </View>
              </View>
              <Field label="Note (optional)" placeholder="A short word for them" value={note} onChangeText={setNote} maxLength={LIMITS.noteLength} returnKeyType="done" />
            </>
          )
        }
      </Loaded>
    </Page>
  );
}

const styles = StyleSheet.create({
  block: { gap: space.m },
  tiles: { flexDirection: 'row', gap: space.s },
  tile: { flex: 1 },
  tileText: { fontFamily: 'HankenGrotesk_700Bold' },
});
