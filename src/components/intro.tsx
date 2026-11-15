import { useEffect } from 'react';
import { Animated, Easing, StyleSheet, useAnimatedValue, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Svg, { Circle, Defs, LinearGradient, Stop } from 'react-native-svg';

import { Blob, type Hue, HUES, Pop, Rise } from '@/components/motion';
import { Button, T } from '@/components/ui';
import { Serif, Spacing } from '@/constants/theme';
import { surahs } from '@/data/quran';
import { useTheme } from '@/hooks/use-theme';

const AnimatedCircle = Animated.createAnimatedComponent(Circle);

/** A field of drifting, glowing surahs: what the day might hold. */
const FIELD: { surah: number; hue: Hue; size: number; x: number; y: number }[] = [
  { surah: 67, hue: 'emerald', size: 168, x: 0.5, y: 0.42 },
  { surah: 36, hue: 'gold', size: 116, x: 0.2, y: 0.22 },
  { surah: 55, hue: 'blue', size: 128, x: 0.8, y: 0.2 },
  { surah: 18, hue: 'blue', size: 104, x: 0.17, y: 0.62 },
  { surah: 78, hue: 'gold', size: 120, x: 0.82, y: 0.62 },
  { surah: 56, hue: 'emerald', size: 92, x: 0.5, y: 0.06 },
  { surah: 19, hue: 'amber', size: 92, x: 0.5, y: 0.8 },
];

export function Field({ width, height }: { width: number; height: number }) {
  return (
    // Decoration only: screen readers skip it and go to the headline.
    <View style={{ width, height }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {FIELD.map((item, index) => (
        <View key={item.surah} style={{ position: 'absolute', left: item.x * width - item.size / 2, top: item.y * height - item.size / 2 }}>
          <Blob hue={item.hue} size={item.size} phase={index} />
          {/* The name sits just under the disc, inside the halo. */}
          <T type="caption" color="text" style={[styles.orbLabel, { marginTop: -item.size * 0.14 }]}>
            {surahs[item.surah - 1].en}
          </T>
        </View>
      ))}
    </View>
  );
}

/** A week of days, each holding what was recited, rising and settling. */
export function Week({ width, height }: { width: number; height: number }) {
  const theme = useTheme();
  const wave = useAnimatedValue(0);
  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(wave, { toValue: 1, duration: 2400, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
        Animated.timing(wave, { toValue: 0, duration: 2400, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [wave]);
  const days: { letter: string; hue: Hue; at: number }[] = [
    { letter: 'S', hue: 'emerald', at: 0.62 },
    { letter: 'M', hue: 'gold', at: 0.3 },
    { letter: 'T', hue: 'emerald', at: 0.48 },
    { letter: 'W', hue: 'blue', at: 0.2 },
    { letter: 'T', hue: 'emerald', at: 0.56 },
    { letter: 'F', hue: 'gold', at: 0.36 },
    { letter: 'S', hue: 'blue', at: 0.7 },
  ];
  const column = width / days.length;
  return (
    <View style={{ width, height, flexDirection: 'row' }}>
      {days.map((day, index) => (
        <View key={index} style={{ width: column, alignItems: 'center' }}>
          <T type="caption">{day.letter}</T>
          <View style={[styles.rail, { backgroundColor: theme.line }]} />
          <Animated.View
            style={{
              position: 'absolute',
              top: day.at * (height - 60) + 24,
              transform: [{ translateY: wave.interpolate({ inputRange: [0, 1], outputRange: [index % 2 ? -14 : 14, index % 2 ? 14 : -14] }) }],
            }}>
            <Blob hue={day.hue} size={48} phase={index} />
          </Animated.View>
        </View>
      ))}
    </View>
  );
}

/** The daily ring drawing itself closed, over and over. */
export function Ring({ size }: { size: number }) {
  const theme = useTheme();
  const draw = useAnimatedValue(0);
  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(draw, { toValue: 1, duration: 2600, easing: Easing.inOut(Easing.cubic), useNativeDriver: false }),
        Animated.delay(900),
        Animated.timing(draw, { toValue: 0, duration: 700, easing: Easing.in(Easing.cubic), useNativeDriver: false }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [draw]);
  const stroke = 26;
  const radius = (size - stroke) / 2;
  const around = 2 * Math.PI * radius;
  return (
    <Svg width={size} height={size}>
      <Defs>
        <LinearGradient id="intro-ring" x1="0" y1="0" x2="1" y2="1">
          <Stop offset="0" stopColor={HUES.emerald.light} />
          <Stop offset="0.5" stopColor={HUES.emerald.mid} />
          <Stop offset="1" stopColor={HUES.gold.mid} />
        </LinearGradient>
      </Defs>
      <Circle cx={size / 2} cy={size / 2} r={radius} fill="none" stroke={theme.card} strokeWidth={stroke} />
      <AnimatedCircle
        cx={size / 2}
        cy={size / 2}
        r={radius}
        fill="none"
        stroke="url(#intro-ring)"
        strokeWidth={stroke}
        strokeLinecap="round"
        strokeDasharray={`${around} ${around}`}
        strokeDashoffset={draw.interpolate({ inputRange: [0, 1], outputRange: [around, 0] })}
        rotation={-90}
        origin={`${size / 2}, ${size / 2}`}
      />
    </Svg>
  );
}

/** The front screen: a drifting field of surahs, one large promise, one way in. */
export function Front({ onDone }: { onDone: () => void }) {
  const theme = useTheme();
  const { width, height } = useWindowDimensions();
  const stage = Math.min(height * 0.44, 400);
  return (
    <SafeAreaView style={[styles.screen, { backgroundColor: theme.background }]}>
      <Pop style={styles.stage}>
        <Field width={width} height={stage} />
      </Pop>
      <View style={styles.words}>
        <Rise delay={350}>
          <T style={styles.promise}>Memorize the Quran.</T>
        </Rise>
        <Rise delay={500}>
          <T style={[styles.promise, styles.italic, { color: theme.accent }]}>Keep it for life.</T>
        </Rise>
        <Rise delay={650}>
          <T color="textSecondary" style={styles.sub}>
            A daily plan built around what you know and the time you have.
          </T>
        </Rise>
      </View>
      <Rise delay={800} style={styles.footer}>
        <Button label="Get started" onPress={onDone} />
      </Rise>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  stage: { alignItems: 'center', justifyContent: 'center', marginTop: Spacing.four },
  orbLabel: { textAlign: 'center', opacity: 0.85 },
  rail: { width: 1, flex: 1, marginTop: 8 },
  footer: { paddingHorizontal: Spacing.five, paddingBottom: Spacing.four },
  words: { flex: 1, justifyContent: 'center', paddingHorizontal: Spacing.five, gap: 2 },
  promise: { fontFamily: Serif, fontSize: 40, lineHeight: 46, fontWeight: '500', letterSpacing: -0.8, textAlign: 'center' },
  italic: { fontStyle: 'italic' },
  sub: { textAlign: 'center', marginTop: Spacing.four, paddingHorizontal: Spacing.four },
});
