import { StyleSheet, View } from 'react-native';

import { spokenPercent } from '@/lib/shown';
import { Art, Bolt } from '@/ui/art';
import { feel, Lipped } from '@/ui/core';
import { color, hue, type HueName, outline, useLines } from '@/ui/tokens';
import { Txt } from '@/ui/type';

/**
 * The lesson bar: a green fill on a grey track with a lighter line along its
 * top. With `segments`, the track splits into that many pieces, each filled in turn.
 */
export function Progress({
  value,
  segments = 1,
  tone = 'emerald',
  night,
  percent,
}: {
  value: number;
  segments?: number;
  tone?: HueName;
  night?: boolean;
  /** The percent written beside the bar, so VoiceOver hears the same figure (lib/shown `spokenPercent`). */
  percent?: number | null;
}) {
  const ramp = hue[tone];
  const clamped = Math.max(0, Math.min(1, value));
  return (
    <View
      accessible
      accessibilityRole="progressbar"
      accessibilityValue={{ min: 0, max: 100, now: spokenPercent(clamped, percent) }}
      style={styles.progress}>
      {Array.from({ length: segments }, (_, i) => {
        const share = Math.max(0, Math.min(1, clamped * segments - i));
        return (
          <View key={i} style={[styles.track, night && { backgroundColor: color.nightLine }]}>
            {share > 0 ? (
              <View style={[styles.fill, { width: `${share * 100}%`, backgroundColor: ramp.base }]}>
                <View style={[styles.shine, { backgroundColor: ramp.bright }]} />
              </View>
            ) : null}
          </View>
        );
      })}
    </View>
  );
}

/**
 * The lesson bar: one track for this recitation, then a dot for each other
 * task today, green once it is done.
 */
export function LessonBar({ value, dots }: { value: number; dots: boolean[] }) {
  return (
    <View style={styles.lesson}>
      <Progress value={value} />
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
  progress: { flex: 1, flexDirection: 'row', gap: 5, alignItems: 'center' },
  lesson: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10 },
  lessonDots: { flexDirection: 'row', gap: 6 },
  lessonDot: { width: 12, height: 12, borderRadius: 6, backgroundColor: color.dot },
  track: { flex: 1, height: 8, borderRadius: 4, backgroundColor: color.track, overflow: 'hidden' },
  fill: { height: 8, borderRadius: 4, overflow: 'hidden' },
  shine: { position: 'absolute', left: 4, right: 4, top: 1.5, height: 2, borderRadius: 1, opacity: 0.7 },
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
