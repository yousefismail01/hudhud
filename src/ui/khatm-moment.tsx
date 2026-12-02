/**
 * A khatm complete: the closed mushaf on its podium in a burst of confetti, the count
 * kept for good, and the next khatm offered. The recitation's completion
 * screen, in reading's colour.
 */
import { useEffect } from 'react';
import { StyleSheet, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Rise } from '@/components/motion';
import { ordinal, shareLine, shareMessage } from '@/lib/share-card';
import { Art, Glow } from '@/ui/art';
import { Confetti } from '@/ui/confetti';
import { Button, feel, Wash } from '@/ui/core';
import { ShareCorner } from '@/ui/share-card';
import { color, hue, margin, outline, radius, readHue, space, useLines } from '@/ui/tokens';
import { Txt } from '@/ui/type';

export { ordinal };

export function KhatmMoment({ count, earned, onNext, onDone }: { count: number; earned: number; onNext: () => void; onDone: () => void }) {
  const tone = hue[readHue];
  const lines = useLines();
  // As the recitation's completion screen: the art takes a share of the height, so on a short phone the figures and both buttons still fit.
  const { width, height } = useWindowDimensions();
  const art = Math.round(Math.min(300, width * 0.8, height * 0.36));
  useEffect(() => {
    feel.khatm();
  }, []);
  return (
    <SafeAreaView style={styles.screen}>
      <Confetti />
      <ShareCorner art={(size) => <Art name="khatmComplete" size={size} />} line={shareLine({ kind: 'khatm', count })} message={shareMessage({ kind: 'khatm', count })} />
      <View style={styles.body}>
        <Rise>
          <View style={[styles.art, { width: art, height: art }]}>
            <View style={[styles.glow, { top: -art * 0.05, left: -art * 0.05 }]}>
              <Glow size={art * 1.1} color={tone.wash} strength={0.9} />
            </View>
            <Art name="khatmComplete" size={Math.round(art * 0.93)} />
          </View>
        </Rise>
        <Rise delay={140}>
          <Txt variant="display" center accessibilityRole="header" style={styles.title}>
            Khatm complete
          </Txt>
        </Rise>
        <Rise delay={200}>
          <Txt variant="body" tone="muted" center>
            Al-Fatihah to An-Nas
          </Txt>
        </Rise>
        <Rise delay={260} style={styles.stats}>
          <View style={[styles.stat, { borderColor: lines.hue[readHue].wash }]} accessible accessibilityLabel={`Your ${ordinal(count)} khatm`}>
            <Wash from={color.raised} to={tone.wash} />
            <Txt variant="numeral" style={styles.value}>
              {count}
            </Txt>
            <Txt variant="micro" tone="muted">
              {count === 1 ? 'Khatm' : 'Khatms'}
            </Txt>
          </View>
          <View style={[styles.stat, { borderColor: lines.hue.gold.wash }]} accessible accessibilityLabel={`${earned} noor earned`}>
            <Wash from={color.raised} to={hue.gold.wash} />
            <Txt variant="numeral" style={styles.value}>
              {earned}
            </Txt>
            <Txt variant="micro" tone="muted">
              Noor
            </Txt>
          </View>
        </Rise>
      </View>
      <View style={styles.footer}>
        <Button kind="go" tone={readHue} label="Start the next" onPress={onNext} />
        <Button kind="text" label="Not now" onPress={onDone} />
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.canvas },
  body: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: margin.screen, gap: space.m },
  art: { alignItems: 'center', justifyContent: 'center' },
  glow: { position: 'absolute' },
  title: { fontSize: 34, lineHeight: 40 },
  stats: { flexDirection: 'row', gap: space.m, alignSelf: 'stretch', marginTop: space.s },
  stat: { flex: 1, height: 140, borderRadius: radius.card, borderWidth: outline, alignItems: 'center', justifyContent: 'center', gap: space.s, overflow: 'hidden', backgroundColor: color.raised },
  value: { fontSize: 44, lineHeight: 50, letterSpacing: -1 },
  footer: { paddingHorizontal: margin.screen, paddingBottom: space.m, paddingTop: space.s, gap: space.s },
});
