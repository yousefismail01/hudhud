import { SymbolView } from 'expo-symbols';
import { useEffect } from 'react';
import { Animated, Pressable, StyleSheet, View, useAnimatedValue } from 'react-native';

import { useReducedMotion } from '@/components/motion';
import type { Confidence } from '@/lib/strength';
import { feel } from '@/ui/core';
import { PathNode } from '@/ui/path-node';
import { RATINGS } from '@/ui/rating-tiles';
import { color, hue, icon, motion, opacity, radius, ratingHue, space, stroke, useLines } from '@/ui/tokens';
import { face, Txt } from '@/ui/type';

/** What each rating means, in the reciter's words: the same weight for all three, so the honest one is as easy to pick. */
export const RATING_WORDS: Record<Confidence, string> = {
  solid: 'Recited confidently without help.',
  shaky: 'Hesitated or needed a few prompts.',
  weak: 'Needed significant help to recall.',
};

/**
 * One rating as a full-width card: its path platform (the owner's art) at the left, the name and what it means in
 * the middle, a ring at the right that fills with a check once chosen. Chosen: the hue's wash and a 2 pt border in
 * the hue's mark, faded in over `motion.fade` (at once under Reduce Motion), so it never rests on colour alone.
 * The whole card is the button (`selected` in its state); the three look alike until one is chosen.
 */
export function RatingChoice({
  value,
  selected,
  disabled,
  onPress,
}: {
  value: Confidence;
  selected: boolean;
  disabled?: boolean;
  onPress: (value: Confidence) => void;
}) {
  const option = RATINGS.find((r) => r.value === value)!;
  const ramp = hue[ratingHue[value]];
  const lines = useLines();
  const reduced = useReducedMotion();
  const on = useAnimatedValue(selected ? 1 : 0);
  useEffect(() => {
    if (reduced) {
      on.setValue(selected ? 1 : 0);
      return;
    }
    const run = Animated.timing(on, { toValue: selected ? 1 : 0, duration: motion.fade, useNativeDriver: true });
    run.start();
    return () => run.stop();
  }, [selected, reduced, on]);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${option.label}. ${RATING_WORDS[value]}`}
      accessibilityState={{ selected, disabled: !!disabled }}
      disabled={disabled}
      onPress={() => {
        feel.select();
        onPress(value);
      }}
      style={({ pressed }) => [
        styles.card,
        { borderColor: lines.hairline },
        pressed && !selected && styles.pressed,
        disabled && styles.disabled,
      ]}>
      {/* The chosen look sits over the plain card and fades in: wash and border together. */}
      <Animated.View pointerEvents="none" style={[styles.chosen, { backgroundColor: ramp.wash, borderColor: ramp.mark, opacity: on }]} />
      <PathNode state={option.node} size={48} />
      <View style={styles.words}>
        <Txt variant="card" style={styles.title}>
          {option.label}
        </Txt>
        <Txt variant="caption" tone="muted">
          {RATING_WORDS[value]}
        </Txt>
      </View>
      <View style={styles.mark}>
        <View style={[styles.ring, { borderColor: lines.muted }]} />
        <Animated.View style={[StyleSheet.absoluteFill, styles.centre, { opacity: on }]}>
          <SymbolView accessible={false} name="checkmark.circle.fill" size={icon.xl + 2} tintColor={ramp.mark} />
        </Animated.View>
      </View>
    </Pressable>
  );
}

/** The three rating cards, one a row, one chosen at a time; nothing chosen until the reciter chooses. */
export function RatingChoices({ value, onChange, disabled }: { value: Confidence | null; onChange: (rating: Confidence) => void; disabled?: boolean }) {
  return (
    <View style={styles.list}>
      {RATINGS.map((r) => (
        <RatingChoice key={r.value} value={r.value} selected={value === r.value} disabled={disabled} onPress={onChange} />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  list: { gap: space.m },
  card: {
    minHeight: 80,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.m,
    paddingVertical: space.m,
    paddingLeft: space.m,
    paddingRight: space.l,
    borderRadius: radius.soft,
    borderWidth: stroke.hair,
    backgroundColor: color.raised,
    overflow: 'hidden',
  },
  chosen: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, borderRadius: radius.soft, borderWidth: stroke.strong },
  pressed: { backgroundColor: color.surface },
  disabled: { opacity: opacity.disabled },
  words: { flex: 1, gap: space.xxs },
  title: { fontFamily: face.bold },
  mark: { width: icon.xl + 2, height: icon.xl + 2, alignItems: 'center', justifyContent: 'center' },
  ring: { width: icon.xl - 2, height: icon.xl - 2, borderRadius: radius.full, borderWidth: stroke.strong },
  centre: { alignItems: 'center', justifyContent: 'center' },
});
