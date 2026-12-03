import { StyleSheet, View } from 'react-native';

import { Art, Bolt } from '@/ui/art';
import { feel, Lipped } from '@/ui/core';
import { ProgressBar } from '@/ui/stats';
import { color, hue, outline, useLines } from '@/ui/tokens';
import { Txt } from '@/ui/type';

/**
 * The lesson bar: one track for this recitation, then a dot for each other
 * task today, green once it is done.
 */
export function LessonBar({ value, dots }: { value: number; dots: boolean[] }) {
  return (
    <View style={styles.lesson}>
      <View style={styles.lessonTrack}>
        <ProgressBar spoken height={8} value={value} />
      </View>
      {dots.length > 0 ? (
        <View style={styles.lessonDots} accessible accessibilityLabel={`${dots.filter(Boolean).length} of ${dots.length} other tasks done today`}>
          {dots.map((done, i) => (
            <View key={i} style={[styles.lessonDot, done && { backgroundColor: hue.emerald.base }]} />
          ))}
        </View>
      ) : null}
    </View>
  );
}

/** The streak count in an outlined pill with the bolt, top right of Home. It opens Streak. */
export function StreakPill({ days, lit, freezes = 0, onPress, compact }: { days: number; lit: boolean; freezes?: number; onPress: () => void; /** In a title's row (Today): a 36-pt capsule with less padding, its touch area still 44. */ compact?: boolean }) {
  const lines = useLines();
  return (
    <Lipped
      accessibilityRole="button"
      accessibilityLabel={`${days > 0 ? `${days}-day streak` : 'Streak, not started'}${freezes ? `, ${freezes} ${freezes === 1 ? 'freeze' : 'freezes'} held` : ''}`}
      onPress={() => {
        feel.select();
        onPress();
      }}
      face={color.raised}
      edge={color.ledge}
      depth={3}
      hitSlop={compact ? 6 : undefined}
      faceStyle={[styles.streak, compact && styles.streakCompact, { borderColor: lines.hairline }]}>
      <Txt variant="label" maxFontSizeMultiplier={compact ? 1.3 : undefined} style={styles.streakCount}>
        {days}
      </Txt>
      <Bolt size={compact ? 20 : 24} lit={lit} />
      {freezes > 0 ? (
        <View style={styles.pillFreezes}>
          {Array.from({ length: freezes }, (_, i) => (
            <Art key={i} name="streakFreeze" size={compact ? 16 : 18} style={i > 0 ? styles.pillFreezeOverlap : undefined} />
          ))}
        </View>
      ) : null}
    </Lipped>
  );
}

const styles = StyleSheet.create({
  lesson: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10 },
  lessonTrack: { flex: 1 },
  lessonDots: { flexDirection: 'row', gap: 6 },
  lessonDot: { width: 12, height: 12, borderRadius: 6, backgroundColor: color.dot },
  streak: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    height: 44,
    paddingLeft: 16,
    paddingRight: 12,
    borderWidth: outline,
    backgroundColor: color.pillFace,
  },
  streakCompact: { height: 36, paddingLeft: 12, paddingRight: 8 },
  pillFreezes: { flexDirection: 'row', marginLeft: 2 },
  pillFreezeOverlap: { marginLeft: -6 },
  streakCount: { fontSize: 18, fontFamily: 'HankenGrotesk_700Bold' },
});
