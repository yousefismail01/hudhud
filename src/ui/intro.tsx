import { useState } from 'react';
import { ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Circle, Defs, LinearGradient, Rect, Stop } from 'react-native-svg';

import { Rise } from '@/components/motion';
import { surahs } from '@/data/quran';
import { Button } from '@/ui/core';
import { Disc, Shape } from '@/ui/shapes';
import { color, hue, type HueName, margin, space } from '@/ui/tokens';
import { Txt } from '@/ui/type';

/** Surahs many reciters begin with, to fill the wall on the first page. */
const WALL: { surah: number; tone: HueName; x: number; y: number; size: number }[] = [
  { surah: 112, tone: 'gold', x: 0.5, y: 0.1, size: 118 },
  { surah: 97, tone: 'coral', x: 0.14, y: 0.14, size: 104 },
  { surah: 93, tone: 'gold', x: 0.86, y: 0.15, size: 108 },
  { surah: 67, tone: 'gold', x: 0.5, y: 0.32, size: 150 },
  { surah: 36, tone: 'coral', x: 0.12, y: 0.36, size: 122 },
  { surah: 55, tone: 'gold', x: 0.9, y: 0.37, size: 120 },
  { surah: 18, tone: 'coral', x: 0.27, y: 0.56, size: 112 },
  { surah: 78, tone: 'gold', x: 0.72, y: 0.57, size: 116 },
  { surah: 56, tone: 'emerald', x: 0.5, y: 0.74, size: 110 },
  { surah: 19, tone: 'coral', x: 0.06, y: 0.72, size: 100 },
  { surah: 1, tone: 'emerald', x: 0.94, y: 0.74, size: 104 },
  { surah: 114, tone: 'blue', x: 0.28, y: 0.9, size: 104 },
  { surah: 2, tone: 'blue', x: 0.74, y: 0.92, size: 110 },
];

/** Where a shape sits on each day's line on the second page. */
const TRACK: { form: number; tone: HueName; at: number }[] = [
  { form: 4, tone: 'blue', at: 0.62 },
  { form: 6, tone: 'emerald', at: 0.3 },
  { form: 0, tone: 'gold', at: 0.18 },
  { form: 6, tone: 'emerald', at: 0.46 },
  { form: 4, tone: 'blue', at: 0.36 },
  { form: 0, tone: 'gold', at: 0.1 },
  { form: 2, tone: 'coral', at: 0.72 },
];

const PAGES = ['Memorize the Qur’an', 'Keep it for life', 'A plan that fits your day'];

/** The way in: three pages, each one picture and one line, over a button that never moves. */
export function Front({ onDone }: { onDone: () => void }) {
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const [page, setPage] = useState(0);
  // Whole points, so the fade covers the stage to its last pixel row.
  const stage = Math.round(height * 0.62);

  // A sphere of dots for the third page: rings of points that thin towards the edge.
  const dots: { x: number; y: number; r: number }[] = [];
  for (let ring = 1; ring <= 9; ring++) {
    const count = ring * 7;
    for (let i = 0; i < count; i++) {
      const angle = (i / count) * Math.PI * 2 + ring * 0.4;
      const reach = Math.sin((ring / 9) * (Math.PI / 2)) * 120;
      dots.push({ x: 150 + Math.cos(angle) * reach, y: 150 + Math.sin(angle) * reach, r: 2.6 - ring * 0.16 });
    }
  }

  return (
    <View style={styles.screen}>
      <ScrollView
        horizontal
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        onMomentumScrollEnd={(event) => setPage(Math.round(event.nativeEvent.contentOffset.x / width))}>
        {/* Clipped, so the outer discs neither bleed onto the next page nor show below the fade. */}
        <View style={{ width, height: stage, overflow: 'hidden' }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          {WALL.map((item) => (
            <View key={item.surah} style={{ position: 'absolute', left: item.x * width - item.size / 2, top: item.y * stage - item.size / 2 }}>
              <Disc tone={item.tone} size={item.size}>
                <Txt variant="label" inkOf={item.tone} center numberOfLines={1} style={styles.name}>
                  {surahs[item.surah - 1].en}
                </Txt>
              </Disc>
            </View>
          ))}
          <Svg width={width} height={stage} style={StyleSheet.absoluteFill} pointerEvents="none">
            <Defs>
              <LinearGradient id="wall-fade" x1="0" y1="0" x2="0" y2="1">
                <Stop offset="0.45" stopColor={color.canvas} stopOpacity={0} />
                <Stop offset="1" stopColor={color.canvas} stopOpacity={1} />
              </LinearGradient>
            </Defs>
            <Rect width={width} height={stage} fill="url(#wall-fade)" />
          </Svg>
        </View>

        <View style={[styles.lines, { width, height: stage, paddingTop: insets.top + space.xl }]} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          {TRACK.map((mark, i) => (
            <View key={i} style={styles.line}>
              <Txt variant="micro">{'MTWTFSS'[i]}</Txt>
              <View style={styles.rail} />
              <View style={{ position: 'absolute', top: 40 + mark.at * (stage - 120) }}>
                <Shape form={mark.form} tone={mark.tone} size={34} />
              </View>
            </View>
          ))}
        </View>

        <View style={[styles.sphere, { width, height: stage }]} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          <Svg width={300} height={300}>
            {dots.map((dot, i) => (
              <Circle key={i} cx={dot.x} cy={dot.y} r={Math.max(0.8, dot.r)} fill={i % 3 === 0 ? hue.gold.bright : hue.emerald.bright} opacity={0.85} />
            ))}
          </Svg>
        </View>
      </ScrollView>

      <SafeAreaView edges={['bottom']} style={styles.foot}>
        <Rise key={page}>
          <Txt variant="display" center accessibilityRole="header">
            {PAGES[page]}
          </Txt>
        </Rise>
        <View style={styles.dots} accessible accessibilityLabel={`Page ${page + 1} of ${PAGES.length}`}>
          {PAGES.map((_, i) => (
            <View key={i} style={[styles.dot, page === i && styles.dotOn]} />
          ))}
        </View>
        <Button label="Get started" onPress={onDone} />
        <Txt variant="caption" center>
          Everything stays on this phone. No account is needed.
        </Txt>
      </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.canvas },
  name: { paddingHorizontal: space.s, fontSize: 14 },
  lines: { flexDirection: 'row', paddingHorizontal: margin.screen },
  line: { flex: 1, alignItems: 'center' },
  rail: { flex: 1, width: StyleSheet.hairlineWidth, backgroundColor: color.hairline, marginTop: space.s },
  sphere: { alignItems: 'center', justifyContent: 'center' },
  foot: { paddingHorizontal: margin.screen, gap: space.l, paddingBottom: space.s },
  dots: { flexDirection: 'row', justifyContent: 'center', gap: 6 },
  dot: { width: 6, height: 4, borderRadius: 2, backgroundColor: color.faint },
  dotOn: { width: 22, backgroundColor: color.text },
});
