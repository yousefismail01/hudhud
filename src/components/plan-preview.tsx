import { SymbolView } from 'expo-symbols';
import { useMemo } from 'react';
import { StyleSheet, View } from 'react-native';

import { MAX_MINUTES, MIN_MINUTES, monthYear, planRows, STEP } from '@/components/plan-summary';
import { type PlanSettings, summarizePlan } from '@/lib/plan';
import type { Snapshot } from '@/lib/snapshot';
import { Button, Card, IconButton } from '@/ui/core';
import { color, hue, space } from '@/ui/tokens';
import { Txt } from '@/ui/type';

type PreviewProps = {
  snapshot: Snapshot;
  settings: PlanSettings;
  now: number;
  /** Called when the reciter adjusts their minutes or drops the target here. */
  onChange: (settings: PlanSettings) => void;
};

/**
 * The plan in words, on the new look: a minutes stepper, then hairline rows.
 * Used by the onboarding summary and Settings; built on the same `planRows()`
 * as the older `PlanSummaryCard` that Awards still shows, so all three say the same thing.
 */
export function PlanPreview({ snapshot, settings, now, onChange }: PreviewProps) {
  const plan = useMemo(() => summarizePlan(snapshot, settings, now), [snapshot, settings, now]);
  const rows = planRows(plan, now);
  const setMinutes = (minutes: number) => onChange({ ...settings, minutes: Math.min(MAX_MINUTES, Math.max(MIN_MINUTES, minutes)) });

  return (
    <View style={styles.preview}>
      <Card style={styles.minutes}>
        <View style={styles.grow}>
          <Txt variant="title">{settings.minutes} minutes a day</Txt>
          <Txt variant="caption">Change this and the plan below updates.</Txt>
        </View>
        <IconButton symbol="minus" label={`Fewer minutes, now ${settings.minutes}`} onPress={() => setMinutes(settings.minutes - STEP)} />
        <IconButton symbol="plus" label={`More minutes, now ${settings.minutes}`} onPress={() => setMinutes(settings.minutes + STEP)} />
      </Card>

      <View>
        {rows.map((row) => (
          <View key={row.symbol} style={styles.row} accessible accessibilityLabel={`${row.title}. ${row.detail}`}>
            <SymbolView name={row.symbol} size={18} weight="light" tintColor={row.warn ? hue.coral.base : hue.emerald.base} style={styles.rowIcon} />
            <View style={styles.grow}>
              <Txt variant="label" tone={row.warn ? 'coral' : 'text'}>
                {row.title}
              </Txt>
              <Txt variant="caption">{row.detail}</Txt>
            </View>
          </View>
        ))}
      </View>

      {!plan.targetMissed && plan.minimumMinutes !== null && (
        <Button kind="outline" label={`Use ${plan.minimumMinutes} minutes`} onPress={() => setMinutes(plan.minimumMinutes ?? settings.minutes)} />
      )}

      {plan.targetMissed && (
        <Card tint="coral" style={styles.target}>
          <Txt variant="label">Your target of {monthYear(settings.targetAt)} needs more time</Txt>
          <Txt variant="caption" tone="text">
            {plan.neededMinutes
              ? `About ${plan.neededMinutes} minutes a day would get you there.`
              : 'Even several hours a day would not reach it. A later date would be kinder.'}
          </Txt>
          {plan.neededMinutes ? (
            <Button kind="outline" label={`Use ${plan.neededMinutes} minutes`} onPress={() => setMinutes(plan.neededMinutes ?? settings.minutes)} />
          ) : (
            <Button kind="outline" label="Drop the target date" onPress={() => onChange({ ...settings, targetAt: 0 })} />
          )}
        </Card>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  grow: { flex: 1 },
  preview: { gap: space.l },
  minutes: { flexDirection: 'row', alignItems: 'center', gap: space.s },
  row: { flexDirection: 'row', gap: space.m, paddingVertical: space.m, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: color.hairline },
  rowIcon: { marginTop: 2 },
  target: { gap: space.s },
});
