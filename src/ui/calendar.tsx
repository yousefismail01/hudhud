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
import { Art } from '@/ui/art';
import { color, space } from '@/ui/tokens';
import { Txt } from '@/ui/type';

export type DayState = 'recited' | 'frozen' | 'rest' | 'none' | 'open' | 'future';

/** Words for each mark, as the legend shows them and VoiceOver reads them. */
export const DAY_WORDS: Record<DayState, string> = {
  recited: 'Recited',
  frozen: 'Freeze',
  rest: 'Rest',
  none: NO_RECITATION,
  open: 'Not yet',
  future: 'Ahead',
};

/** A day's mark, drawn `size` across (the art; dashes and dots are a fixed small size). */
export function DayMark({ state, size }: { state: DayState; size: number }) {
  if (state === 'recited') return <Art name="streakLit" size={size} />;
  if (state === 'frozen') return <Art name="streakFreeze" size={size} />;
  if (state === 'none') return <Art name="streakUnlit" size={Math.max(size - space.xs, space.m)} style={styles.unlit} />;
  if (state === 'rest') return <View style={styles.restDash} />;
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
  dot: { width: space.s, height: space.s, borderRadius: space.xs, backgroundColor: color.hairline },
  future: { backgroundColor: color.future },
});
