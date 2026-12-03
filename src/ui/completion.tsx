/**
 * The end of a recitation: Hudhud on the podium, what was recited, and what it
 * earned. One screen for every task; the day's last one says so and gets the
 * confetti. The footer (Continue, Do more) is the caller's.
 */
import { type ReactNode } from 'react';
import { StyleSheet, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Pop, Rise } from '@/components/motion';
import { ProgressBar } from '@/ui/stats';
import { FinishArt, Sparkle } from '@/ui/art';
import { Confetti } from '@/ui/confetti';
import { Wash } from '@/ui/core';
import { color, hue, margin, outline, radius, space, useLines } from '@/ui/tokens';
import { Txt } from '@/ui/type';

export function CompletionMoment({
  title,
  line,
  earned,
  level,
  confetti = false,
  note,
  children,
}: {
  title: string;
  /** What was recited, or a word of comfort: one line under the title. */
  line?: string | null;
  earned: number;
  level: { level: number; into: number; needed: number };
  confetti?: boolean;
  note?: string | null;
  children: ReactNode;
}) {
  const lines = useLines();
  const { width, height } = useWindowDimensions();
  const art = Math.round(Math.min(320, width * 0.82, height * 0.38));
  return (
    <SafeAreaView style={styles.screen}>
      <Wash from={hue.emerald.wash} to={color.canvas} style={styles.wash} />
      {confetti ? <Confetti /> : null}
      <View style={styles.body}>
        <Pop>
          <FinishArt size={art} />
        </Pop>
        <Rise delay={140} style={styles.words}>
          <Txt variant="display" center accessibilityRole="header" numberOfLines={1} adjustsFontSizeToFit style={styles.title}>
            {title}
          </Txt>
          {line ? (
            <Txt variant="body" tone="muted" center numberOfLines={1}>
              {line}
            </Txt>
          ) : null}
        </Rise>
        <Rise delay={240} style={[styles.card, { borderColor: lines.hairline }]}>
          <View style={styles.cell} accessible accessibilityLabel={`${earned} Noor earned`}>
            <View style={styles.earned}>
              <Txt variant="numeral" style={styles.value}>
                +{earned}
              </Txt>
              <Sparkle size={20} color={hue.gold.base} />
            </View>
            <Txt variant="micro" tone="muted">
              Noor
            </Txt>
          </View>
          <View style={styles.rule} />
          <View style={styles.cell} accessible accessibilityLabel={`Level ${level.level}, ${level.into} of ${level.needed} Noor`}>
            <Txt variant="numeral" style={styles.value}>
              {level.level}
            </Txt>
            <Txt variant="micro" tone="muted">
              Level
            </Txt>
            <View style={styles.bar}>
              <ProgressBar spoken value={level.needed > 0 ? level.into / level.needed : 0} tone="gold" />
            </View>
            <Txt variant="caption" tone="muted">
              {level.into} of {level.needed}
            </Txt>
          </View>
        </Rise>
        {note ? (
          <Rise delay={320}>
            <Txt variant="label" tone="muted" center>
              {note}
            </Txt>
          </Rise>
        ) : null}
      </View>
      <View style={styles.footer}>{children}</View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.canvas },
  wash: { bottom: '50%' },
  body: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: margin.screen, gap: space.l },
  words: { alignSelf: 'stretch', gap: space.xs },
  title: { fontSize: 32, lineHeight: 38 },
  card: {
    alignSelf: 'stretch',
    flexDirection: 'row',
    alignItems: 'stretch',
    borderRadius: radius.card,
    borderCurve: 'continuous',
    borderWidth: outline,
    backgroundColor: color.raised,
    paddingVertical: space.l,
  },
  cell: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 2, paddingHorizontal: space.l },
  rule: { width: outline, backgroundColor: color.hairline },
  earned: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  value: { fontSize: 40, lineHeight: 46, letterSpacing: -1 },
  bar: { alignSelf: 'stretch', marginTop: space.s, marginBottom: 2 },
  footer: { paddingHorizontal: margin.screen, paddingBottom: space.m, paddingTop: space.s, gap: space.s },
});
