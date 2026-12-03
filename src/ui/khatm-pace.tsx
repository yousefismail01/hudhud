/**
 * Choosing a khatm's pace: finish in so many days (30, 60, a year, or a date
 * of one's own) or a fixed amount each reading day (a juz, a hizb, a quarter,
 * or minutes). One list, used by setup and by the Reading screen.
 */
import { StyleSheet, View } from 'react-native';

import { daysSpan, finishIn, type KhatmPace, shortDate } from '@/lib/khatm';
import { shiftDay } from '@/lib/strength';
import { Stepper } from '@/ui/controls';
import { Choice } from '@/ui/sheet';
import { space } from '@/ui/tokens';

const DAYS = [
  { days: 30, label: 'In 30 days', hint: 'About a juz a day' },
  { days: 60, label: 'In 60 days', hint: 'About half a juz a day' },
  { days: 365, label: 'In a year', hint: 'A little each day' },
] as const;
const AMOUNTS = [
  { unit: 'juz', label: 'A juz a day' },
  { unit: 'hizb', label: 'A hizb a day' },
  { unit: 'quarter', label: 'A quarter a day' },
] as const;
const MINUTES_STEP = 5;
const MIN_MINUTES = 5;
const MAX_MINUTES = 120;
const MIN_DAYS = 3;
const MAX_DAYS = 3 * 365;

type Kind = `days${number}` | 'date' | 'juz' | 'hizb' | 'quarter' | 'minutes';

function kindOf(pace: KhatmPace | null, today: string): Kind | null {
  if (!pace) return null;
  if (pace.by === 'amount') return pace.unit;
  const preset = DAYS.find((d) => finishIn(today, d.days) === pace.finish);
  return preset ? `days${preset.days}` : 'date';
}

export function PacePicker({ value, onChange, today }: { value: KhatmPace | null; onChange: (pace: KhatmPace) => void; today: string }) {
  const kind = kindOf(value, today);
  const span = value?.by === 'date' ? daysSpan(today, value.finish) : 0;
  const minutes = value?.by === 'amount' && value.unit === 'minutes' ? value.count : 20;
  return (
    <View style={styles.list}>
      {DAYS.map((d) => (
        <Choice key={d.days} label={d.label} hint={d.hint} selected={kind === `days${d.days}`} onPress={() => onChange({ by: 'date', finish: finishIn(today, d.days) })} />
      ))}
      <Choice
        label="By a date"
        hint={kind === 'date' && value?.by === 'date' ? shortDate(value.finish, today) : 'Choose the day'}
        selected={kind === 'date'}
        onPress={() => onChange({ by: 'date', finish: finishIn(today, kind === 'date' ? span : 90) })}
      />
      {kind === 'date' && value?.by === 'date' ? (
        <View style={styles.stepper}>
          <Stepper
            text={shortDate(value.finish, today)}
            label="Finish date"
            onLess={span > MIN_DAYS ? () => onChange({ by: 'date', finish: shiftDay(value.finish, -Math.min(7, span - MIN_DAYS)) }) : null}
            onMore={span < MAX_DAYS ? () => onChange({ by: 'date', finish: shiftDay(value.finish, 7) }) : null}
          />
        </View>
      ) : null}
      {AMOUNTS.map((a) => (
        <Choice key={a.unit} label={a.label} selected={kind === a.unit} onPress={() => onChange({ by: 'amount', unit: a.unit, count: 1 })} />
      ))}
      <Choice label="Minutes a day" hint={kind === 'minutes' ? `${minutes} min` : 'As long as you have'} selected={kind === 'minutes'} onPress={() => onChange({ by: 'amount', unit: 'minutes', count: minutes })} />
      {kind === 'minutes' ? (
        <View style={styles.stepper}>
          <Stepper
            text={`${minutes} min`}
            label="Minutes a day"
            onLess={minutes > MIN_MINUTES ? () => onChange({ by: 'amount', unit: 'minutes', count: minutes - MINUTES_STEP }) : null}
            onMore={minutes < MAX_MINUTES ? () => onChange({ by: 'amount', unit: 'minutes', count: minutes + MINUTES_STEP }) : null}
          />
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  list: { gap: space.s },
  stepper: { paddingHorizontal: space.s },
});
