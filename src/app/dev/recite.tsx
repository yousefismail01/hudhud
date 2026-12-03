import { Link, Redirect, useLocalSearchParams } from 'expo-router';
import { useMemo, useState } from 'react';
import { ScrollView, StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ReciteBench, type RecitePreview } from '@/app/recite';
import { NewChecks } from '@/components/teacher-check';
import { passageOfAyah, passageRange, surahRange } from '@/data/quran';
import { refusalLine } from '@/lib/completion';
import { titleOfRanges } from '@/lib/labels';
import type { Task } from '@/lib/plan';
import type { Check } from '@/lib/social/assignments';
import { dayKey, shiftDay } from '@/lib/strength';
import { benchStore } from '@/lib/bench-store';
import { type Store, StoreFixture, type TaskResult, useStore } from '@/state/store';
import { color, margin, space } from '@/ui/tokens';
import { Txt } from '@/ui/type';

const REFUSED = { 'refused-already': 'already', 'refused-stale': 'stale', 'refused-nothing': 'nothing', 'refused-gone': 'gone' } as const;
type RefusedState = keyof typeof REFUSED;
const STATES = ['read', 'read-new', 'untimed', 'done-already', 'rate', 'parts', 'forgot', 'note', 'stop', 'stop-new', 'stop-parts', 'part-forgot', 'part-last', 'refused-already', 'refused-stale', 'refused-nothing', 'refused-gone', 'checks'] as const;
type State = (typeof STATES)[number];
const LINE: Record<State, string> = {
  read: 'The passage: header, its pages, the player bar, Begin and Done already',
  'read-new': 'New lines: the gold header, the bar plays each ayah 3×',
  untimed: '“Time my recitations” off: Done instead of Begin',
  'done-already': 'Done already: How did it go? untimed, nothing chosen yet',
  rate: 'How did it go? Shaky chosen',
  parts: 'Which parts? after Shaky',
  forgot: 'Which parts? after Forgot',
  note: 'The result sheet after an untimed recitation',
  stop: 'Stopped early? open on review, the second passage chosen',
  'stop-new': 'Stopped early? open on new lines, nothing chosen yet',
  'stop-parts': 'Which parts? after Shaky, stopped after the third passage',
  'part-forgot': 'Long ayah: a part rated Forgot (it comes again; nothing is memorized)',
  'part-last': 'Long ayah: the result after its last part (the ayah is memorized)',
  'refused-already': 'Not saved: already saved (Done tapped again)',
  'refused-stale': 'Not saved: progress changed while reciting',
  'refused-nothing': 'Not saved: none of the ayahs can be counted now',
  'refused-gone': 'Not saved: today’s plan changed',
  checks: 'A teacher’s new checks (cards)',
};

/**
 * Development only: the recite screen's new steps over a fixture (an old review of Al-Mulk and
 * Al-Qalam, four passages), and a teacher's check cards. `/dev/recite` lists them;
 * `/dev/recite?state=parts` opens one. Nothing is saved: the store's writers are stood in for.
 */
export default function ReciteDev() {
  const { state } = useLocalSearchParams<{ state?: string }>();
  if (!__DEV__) return <Redirect href="/" />;
  const known = STATES.find((s) => s === state);
  if (!known) return <Index />;
  if (known === 'checks') return <Checks />;
  return <Bench key={known} state={known} />;
}

function Index() {
  return (
    <SafeAreaView style={styles.screen}>
      <ScrollView contentContainerStyle={styles.list}>
        <Txt variant="title">Recite, new steps</Txt>
        {STATES.map((s) => (
          <Link key={s} href={`/dev/recite?state=${s}` as never} style={styles.link}>
            <Txt variant="label">{s}</Txt>
            <Txt variant="caption"> · {LINE[s]}</Txt>
          </Link>
        ))}
      </ScrollView>
    </SafeAreaView>
  );
}

const RANGES = [surahRange(67), surahRange(68)];
const TASK: Task = { id: 'old', kind: 'old', title: titleOfRanges(RANGES), subtitle: '4 sections', ranges: RANGES, noor: 40, minutes: 14, done: false, unit: 'passage' };
/** Five new lines of Al-Mulk, for "Stopped early?" by the ayah. */
const FIVE = [{ start: surahRange(67).start, end: surahRange(67).start + 4 }];
const NEW_TASK: Task = { id: 'new', kind: 'new', title: titleOfRanges(FIVE), subtitle: '5 ayahs', ranges: FIVE, noor: 60, minutes: 20, done: false, unit: 'passage' };
/** A long ayah's part (Al-Baqarah 282, in four days): `index` of 4. */
const LONG = surahRange(2).start + 281;
const partTask = (index: number): Task => ({ id: 'new', kind: 'new', title: `Al-Baqarah 282, day ${index} of 4`, subtitle: '1 ayah', ranges: [{ start: LONG, end: LONG }], part: { ayah: LONG, index, of: 4 }, longAyah: true, noor: 30, minutes: 9, done: false, unit: 'passage' });
const isRefused = (state: State): state is RefusedState => state in REFUSED;
/** The last ayah of the task's `n`th passage (1-based): where one stops after it. */
const afterPassage = (n: number) => passageRange(passageOfAyah(surahRange(67).start) + n - 1).end;

function Bench({ state }: { state: Exclude<State, 'checks'> }) {
  const real = useStore();
  const result: TaskResult = useMemo(
    () => ({ earned: 28, levelBefore: real.level, levelAfter: real.level, streak: 3, streakGrew: false, newEmblems: [], freezeEarned: false, leftByHeart: [], goalsMet: [], goalSteps: state === 'stop-new' || state === 'read-new' ? [{ id: 'g1', title: 'Juz 29', unit: 'sections', before: { kept: 12, total: 34 }, after: { kept: 13, total: 34 }, met: false }] : [] }),
    [real.level, state],
  );
  const newLines = state === 'stop-new' || state === 'read-new';
  const part = state === 'part-forgot' ? partTask(2) : state === 'part-last' ? partTask(4) : null;
  const value: Store = {
    ...benchStore(real),
    plan: [part ?? (newLines ? NEW_TASK : TASK)],
    feedback: state === 'untimed' ? { ...real.feedback, timer: false } : real.feedback,
    // The pace is not yet the reciter's own, and the line was not shown today.
    pace: { ...real.pace, review: { ...real.pace.review, sure: false } },
    motiveHints: { ...real.motiveHints, timerNoted: null },
    markTimerNoted: async () => {},
    // A refusal state refuses again when Done is tapped: the line stays what lib/completion says.
    completeTask: async () => (isRefused(state) ? { refused: REFUSED[state] } : result),
    skipTask: async () => false,
    skipMissesDay: () => false,
  };
  const preview: RecitePreview | undefined = isRefused(state)
    ? { step: 'rate', choice: 'solid', failed: refusalLine(REFUSED[state]) ?? undefined }
    : state === 'part-forgot'
      ? { step: 'rate', choice: 'weak' }
      : state === 'part-last'
        ? { step: 'rate', choice: 'solid', rated: result }
        : state === 'done-already'
      ? { step: 'rate' }
      : state === 'rate'
        ? { step: 'rate', choice: 'shaky' }
        : state === 'parts'
        ? { step: 'parts', choice: 'shaky' }
        : state === 'forgot'
          ? { step: 'parts', choice: 'weak' }
          : state === 'note'
            ? { step: 'rate', choice: 'shaky', rated: result, note: true }
            : state === 'stop'
              ? { step: 'rate', choice: 'solid', stop: afterPassage(2) }
              : state === 'stop-new'
                ? { step: 'rate', choice: 'solid', stop: null }
                : state === 'stop-parts'
                  ? { step: 'parts', choice: 'shaky', stop: afterPassage(3) }
                  : undefined;
  return (
    <StoreFixture value={value}>
      <ReciteBench task={part || newLines ? 'new' : 'old'} preview={preview} />
    </StoreFixture>
  );
}

function Checks() {
  const today = dayKey(useStore().now);
  const check = (n: number, range: Check['range'], rating: Check['rating'], ago: number, note: string | null): Check => ({
    id: `00000000-0000-4000-8000-0000000003${String(n).padStart(2, '0')}`,
    classId: '00000000-0000-4000-8000-000000000103',
    studentId: '00000000-0000-4000-8000-000000000001',
    teacherId: null,
    day: shiftDay(today, -ago),
    range,
    rating,
    note,
    appliedOn: null,
  });
  const [list, setList] = useState<Check[]>(() => [
    check(1, surahRange(67), 'shaky', 2, 'Mind ayah 14.'),
    check(2, surahRange(78), 'weak', 1, null),
    check(3, surahRange(112), 'solid', 0, null),
  ]);
  const social = {
    newChecks: list,
    answerCheck: async (c: Check) => {
      await new Promise((r) => setTimeout(r, 350));
      setList((l) => l.filter((x) => x.id !== c.id));
      return true;
    },
  };
  return (
    <SafeAreaView style={styles.screen}>
      <ScrollView contentContainerStyle={styles.list}>
        <Txt variant="title">Teacher checks</Txt>
        <Txt variant="caption">The first waiting check, then the next as each is answered. Nothing is applied.</Txt>
        <NewChecks social={social} />
        {list.length === 0 ? <Txt variant="caption">All answered.</Txt> : null}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.canvas },
  list: { padding: margin.screen, gap: space.m },
  link: { paddingVertical: space.s },
});
