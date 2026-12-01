import { SymbolView } from 'expo-symbols';
import { StyleSheet, View } from 'react-native';

import { clockText, stepTime } from '@/lib/reminders';
import { feel, Lipped } from '@/ui/core';
import { color, outline, space, useLines } from '@/ui/tokens';
import { Txt } from '@/ui/type';

/** The clock, large, over an hour stepper and a quarter-hour stepper. Used wherever a reminder time is set. */
export function TimeSteppers({ minutes, onChange, compact }: { minutes: number; onChange: (minutes: number) => void; compact?: boolean }) {
  return (
    <>
      <Txt variant="numeral" center style={compact ? styles.clockSmall : styles.clock} accessibilityElementsHidden importantForAccessibility="no">
        {clockText(minutes)}
      </Txt>
      <Stepper label="Hour" value={clockText(minutes)} onStep={(up) => onChange(stepTime(minutes, up ? 60 : -60))} />
      <Stepper label="Minutes" value={clockText(minutes)} onStep={(up) => onChange(stepTime(minutes, up ? 15 : -15))} />
    </>
  );
}

/** A row with − and +, adjustable for VoiceOver (swipe up or down). */
function Stepper({ label, value, onStep }: { label: string; value: string; onStep: (up: boolean) => void }) {
  const step = (up: boolean) => {
    feel.select();
    onStep(up);
  };
  return (
    <View
      style={styles.stepper}
      accessible
      accessibilityRole="adjustable"
      accessibilityLabel={label}
      accessibilityValue={{ text: value }}
      accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
      onAccessibilityAction={(event) => step(event.nativeEvent.actionName === 'increment')}>
      <StepButton symbol="minus" onPress={() => step(false)} />
      <Txt variant="label" center style={styles.stepLabel}>
        {label}
      </Txt>
      <StepButton symbol="plus" onPress={() => step(true)} />
    </View>
  );
}

function StepButton({ symbol, onPress }: { symbol: 'minus' | 'plus'; onPress: () => void }) {
  const lines = useLines();
  return (
    <Lipped onPress={onPress} repeat face={color.raised} edge={color.hairline} depth={3} faceStyle={[styles.stepButton, { borderColor: lines.hairline }]} accessible={false}>
      <SymbolView accessible={false} name={symbol} size={18} weight="bold" tintColor={color.text} />
    </Lipped>
  );
}

const styles = StyleSheet.create({
  clock: { fontSize: 56, lineHeight: 64, letterSpacing: -1 },
  clockSmall: { fontSize: 34, lineHeight: 40, letterSpacing: -0.5 },
  stepper: { flexDirection: 'row', alignItems: 'center', gap: space.m },
  stepLabel: { flex: 1, fontSize: 17 },
  stepButton: { width: 56, height: 44, alignItems: 'center', justifyContent: 'center', borderWidth: outline },
});
