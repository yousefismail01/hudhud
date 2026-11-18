import { SymbolView } from 'expo-symbols';
import { Pressable, StyleSheet, View } from 'react-native';
import Svg, { Circle } from 'react-native-svg';

import type { WeekDot } from '@/lib/shown';
import { feel } from '@/ui/core';
import { color, hue, type HueName, space, usePalette } from '@/ui/tokens';
import { Txt } from '@/ui/type';

/**
 * Today's glance above the day's card (owner's mock, 2026-11-17): the day's minutes as a ring and
 * the week as seven dots. The numbers come from lib/shown (`dayRing`, `weekDots`); these only draw.
 */

/** The ring's size and stroke. A component's own size, the same on every phone. */
export const RING = 88;
/** Smaller than this the ring is not drawn: the words beside it still say the minutes. */
export const RING_MIN = 60;
const STROKE_SHARE = 0.1;

/** Minutes done of the day's minutes, filling in the colour of the last finished kind; a check once the day is done. */
export function DayRing({ done, total, share, closed, tone, size = RING, onPress }: { done: number; total: number; share: number; closed: boolean; tone: HueName; size?: number; onPress: () => void }) {
  const palette = usePalette();
  const STROKE = Math.round(size * STROKE_SHARE);
  const RING = size;
  const r = (RING - STROKE) / 2;
  const around = 2 * Math.PI * r;
  const fill = palette.hue[tone].mark;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={closed ? `Today is done, ${total} minutes` : `${done} of ${total} minutes done today`}
      accessibilityHint="Opens the week ahead"
      onPress={() => {
        feel.select();
        onPress();
      }}
      style={({ pressed }) => [styles.ring, { width: size, height: size }, pressed && { opacity: 0.6 }]}>
      <Svg width={RING} height={RING} style={StyleSheet.absoluteFill}>
        <Circle cx={RING / 2} cy={RING / 2} r={r} fill="none" stroke={palette.color.track} strokeWidth={STROKE} />
        {share > 0 ? (
          <Circle
            cx={RING / 2}
            cy={RING / 2}
            r={r}
            fill="none"
            stroke={fill}
            strokeWidth={STROKE}
            strokeLinecap="round"
            strokeDasharray={`${around * share} ${around}`}
            transform={`rotate(-90 ${RING / 2} ${RING / 2})`}
          />
        ) : null}
      </Svg>
      {closed ? (
        <SymbolView accessible={false} name="checkmark" size={30} weight="heavy" tintColor={fill} />
      ) : (
        <View style={styles.middle}>
          <Txt variant="title" numberOfLines={1} adjustsFontSizeToFit style={styles.number}>
            {done}
          </Txt>
          <Txt variant="caption" numberOfLines={1} adjustsFontSizeToFit style={styles.of}>
            /{total}
          </Txt>
        </View>
      )}
    </Pressable>
  );
}

const DOT = 12;
const DOT_WORD: Record<WeekDot['state'], string> = { recited: 'recited', frozen: 'covered by a freeze', lighter: 'lighter day', rest: 'rest day', missed: 'not recited', ahead: 'ahead', open: 'today' };

/** The week, Sunday first: filled recited, a snowflake for a freeze, a dash for a rest day, pale for a lighter day, today outlined. */
export function WeekDots({ dots, onPress }: { dots: WeekDot[]; onPress: () => void }) {
  const recited = dots.filter((d) => d.state === 'recited').length;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`This week: ${recited} ${recited === 1 ? 'day' : 'days'} recited. ${dots.map((d) => `${new Date(`${d.day}T12:00:00`).toLocaleDateString(undefined, { weekday: 'long' })} ${DOT_WORD[d.state]}`).join(', ')}`}
      accessibilityHint="Opens your streak"
      hitSlop={{ top: 8, bottom: 8 }}
      onPress={() => {
        feel.select();
        onPress();
      }}
      style={({ pressed }) => [styles.week, pressed && { opacity: 0.6 }]}>
      <View style={styles.dots}>
        {dots.map((dot) => (
          <View key={dot.day} style={[styles.slot, dot.today && styles.today]}>
            {dot.state === 'frozen' ? (
              <SymbolView accessible={false} name="snowflake" size={DOT} weight="bold" tintColor={hue.blue.mark} />
            ) : dot.state === 'rest' ? (
              <View style={styles.dash} />
            ) : (
              <View style={[styles.dot, dot.state === 'recited' ? styles.lit : dot.state === 'lighter' ? styles.lighter : styles.empty]} />
            )}
          </View>
        ))}
      </View>
      <Txt variant="caption" numberOfLines={1}>
        this week
      </Txt>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  ring: { alignItems: 'center', justifyContent: 'center' },
  middle: { flexDirection: 'row', alignItems: 'baseline', paddingHorizontal: 12 },
  number: { fontSize: 26, lineHeight: 30 },
  of: { fontFamily: 'HankenGrotesk_700Bold', color: color.muted },
  week: { flexDirection: 'row', alignItems: 'center', gap: space.s, flexWrap: 'wrap' },
  dots: { flexDirection: 'row', gap: 2 },
  slot: { width: DOT + 6, height: DOT + 6, borderRadius: (DOT + 6) / 2, alignItems: 'center', justifyContent: 'center' },
  today: { borderWidth: 1.5, borderColor: color.text },
  dot: { width: DOT, height: DOT, borderRadius: DOT / 2 },
  lit: { backgroundColor: hue.emerald.mark },
  lighter: { backgroundColor: color.track },
  empty: { borderWidth: 1.5, borderColor: color.faint },
  dash: { width: DOT, height: 2.5, borderRadius: 2, backgroundColor: color.faint },
});
