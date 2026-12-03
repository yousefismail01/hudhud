import { StyleSheet } from 'react-native';

import { clockText, stepTime } from '@/lib/reminders';
import { Stepper } from '@/ui/controls';
import { Txt } from '@/ui/type';

/** The clock, large, over an hour stepper and a quarter-hour stepper. Used wherever a reminder time is set. */
export function TimeSteppers({ minutes, onChange, compact }: { minutes: number; onChange: (minutes: number) => void; compact?: boolean }) {
  return (
    <>
      <Txt variant="numeral" center style={compact ? styles.clockSmall : styles.clock} accessibilityElementsHidden importantForAccessibility="no">
        {clockText(minutes)}
      </Txt>
      <Stepper text="Hour" label="Hour" value={clockText(minutes)} onLess={() => onChange(stepTime(minutes, -60))} onMore={() => onChange(stepTime(minutes, 60))} />
      <Stepper text="Minutes" label="Minutes" value={clockText(minutes)} onLess={() => onChange(stepTime(minutes, -15))} onMore={() => onChange(stepTime(minutes, 15))} />
    </>
  );
}

const styles = StyleSheet.create({
  clock: { fontSize: 56, lineHeight: 64, letterSpacing: -1 },
  clockSmall: { fontSize: 34, lineHeight: 40, letterSpacing: -0.5 },
});
