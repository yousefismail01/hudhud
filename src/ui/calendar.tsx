/**
 * One mark language for every day calendar (History's month, the Streak month, and their legends): a recited day is
 * the lit flame, a day kept by a freeze the freeze, a rest or lighter day a short dash, a planned day with no
 * recitation the unlit flame, faded (named "No recitation", never "missed": DESIGN_STANDARDS §17), and a day still
 * open or ahead a small dot. `CalendarLegend` draws the same marks with their words and is read by VoiceOver as one
 * sentence that names exactly what is drawn.
 *
 * The month grids themselves stay with their screens for now (History selects a day to filter; Streak opens a day in
 * History and joins runs), but both draw their days and their legend from here, so the two can never disagree.
 */
import { StyleSheet, View } from 'react-native';

import { NO_RECITATION } from '@/lib/shown';
import type { DayState as WeekDayState } from '@/lib/week-report';
import { Art } from '@/ui/art';
import { color, space } from '@/ui/tokens';
import { Txt } from '@/ui/type';

/** `before`: a day before the reciter's first recitation: nothing drawn, never counted (Weekly insights). */
export type DayState = 'recited' | 'frozen' | 'rest' | 'none' | 'open' | 'future' | 'before' | 'untracked' | 'travel';

/** Words for each mark, as the legend shows them and VoiceOver reads them. */
export const DAY_WORDS: Record<DayState, string> = {
  recited: 'Recited',
  frozen: 'Freeze',
  rest: 'Rest',
  none: NO_RECITATION,
  open: 'Not yet',
  future: 'Upcoming',
  before: 'Before you began',
  /** A day before set days were kept (lib/schedule): not planned, not missed. */
  untracked: 'Not tracked',
  /** A date skipped by travel (lib/travel): not planned, not missed, not recited. */
  travel: 'Time zone change',
};

/** A day's mark, drawn `size` across (the art; dashes and dots are a fixed small size). */
/** A week's day (lib/week-report) as its mark: one mapping for Weekly insights and Today's week. */
export const MARK_OF: Record<WeekDayState, DayState> = { recited: 'recited', freeze: 'frozen', missed: 'none', rest: 'rest', lighter: 'rest', today: 'open', ahead: 'future', before: 'before', unknown: 'untracked', travel: 'travel' };

export function DayMark({ state, size }: { state: DayState; size: number }) {
  if (state === 'recited') return <Art name="streakLit" size={size} />;
  if (state === 'frozen') return <Art name="streakFreeze" size={size} />;
  if (state === 'none') return <Art name="streakUnlit" size={Math.max(size - space.xs, space.m)} style={styles.unlit} />;
  if (state === 'rest') return <View style={styles.restDash} />;
  // Holds its place, so the days stay in their columns.
  // An outline only: a day that is drawn, and plainly not one that was missed.
  if (state === 'before' || state === 'untracked' || state === 'travel') return <View style={[styles.dot, styles.before]} />;
  return <View style={[styles.dot, state === 'future' && styles.future]} />;
}

/** The legend under a calendar: the marks it draws and their words, spoken as one sentence. */
export function CalendarLegend({ states }: { states: readonly DayState[] }) {
  const spoken = `Key: ${states.map((state) => DAY_WORDS[state].toLowerCase()).join(', ')}.`;
  return (
    <View style={styles.key} accessible accessibilityLabel={spoken}>
      {states.map((state) => (
        <View key={state} style={styles.item} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
          <View style={styles.markBox}>
            <DayMark state={state} size={icon18} />
          </View>
          <Txt variant="caption">{DAY_WORDS[state]}</Txt>
        </View>
      ))}
    </View>
  );
}

const icon18 = space.l + space.xxs;

const styles = StyleSheet.create({
  key: { flexDirection: 'row', flexWrap: 'wrap', gap: space.l, justifyContent: 'center' },
  item: { flexDirection: 'row', alignItems: 'center', gap: space.xs + space.xxs },
  markBox: { minWidth: icon18, alignItems: 'center', justifyContent: 'center' },
  unlit: { opacity: 0.55 },
  restDash: { width: space.m, height: 3, borderRadius: space.xxs, backgroundColor: color.faint },
  // The dots for days open or ahead: the tokens meant for them, which stay visible on a raised surface in dark.
  // Shape tells them apart, not a shade: a day still open is a filled dot, a day ahead a ring (both 3:1 or more).
  dot: { width: space.s, height: space.s, borderRadius: space.xs, backgroundColor: color.muted },
  future: { backgroundColor: 'transparent', borderWidth: 1.5, borderColor: color.faint },
  before: { backgroundColor: 'transparent', borderWidth: 1, borderStyle: 'dashed', borderColor: color.faint },
});
