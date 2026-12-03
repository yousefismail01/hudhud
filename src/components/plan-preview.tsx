import { SymbolView } from 'expo-symbols';
import { useMemo } from 'react';
import { StyleSheet, View } from 'react-native';

import { MAX_MINUTES, MIN_MINUTES, monthYear, type PlanRow, planRows, STEP } from '@/components/plan-summary';
import { type Agenda, finishWindow, NO_OUTLOOK, type Outlook, type PlanSettings, summarizePlan } from '@/lib/plan';
import { dayStart } from '@/lib/strength';
import type { Snapshot } from '@/lib/snapshot';
import { Button, Card, IconButton } from '@/ui/core';
import { color, hue, space, useLines } from '@/ui/tokens';
import { PathNode, type PathNodeState } from '@/ui/path-node';
import { Txt } from '@/ui/type';

type PreviewProps = {
  snapshot: Snapshot;
  settings: PlanSettings;
  now: number;
  /** Called when the reciter adjusts their minutes or drops the target here. */
  onChange: (settings: PlanSettings) => void;
  /** Lay the rows out as the reference's lesson list (#26): platform nodes joined by a line. */
  path?: boolean;
  /** What the plan plans with (set aside, known by heart), so the figures are the plan's own. */
  agenda?: Agenda;
  /** How the reciter really goes (the store's `outlook`): the finish is said as a window at it. Absent: no history yet. */
  outlook?: Outlook;
  /** Opens what the estimate rests on (an ⓘ beside the finish row). */
  onAbout?: () => void;
  /** Under the minutes: "Applies from tomorrow." once something is recited today, as the other sheets say (Q-064). */
  when?: string;
};

/** Which platform stands beside each row of the plan, by what the row says. */
const NODE_FOR: Record<string, PathNodeState> = {
  calendar: 'current',
  'leaf.fill': 'memorizing',
  'arrow.triangle.2.circlepath': 'solid',
};

/**
 * The plan in words, on the new look: a minutes stepper, then hairline rows.
 * Used by the onboarding summary and Settings; built on the same `planRows()`
 * as the older `PlanSummaryCard` that Awards still shows, so all three say the same thing.
 */
export function PlanPreview({ snapshot, settings, now, onChange, path, agenda, outlook = NO_OUTLOOK, onAbout, when }: PreviewProps) {
  const plan = useMemo(() => summarizePlan(snapshot, settings, dayStart(now), agenda, outlook), [snapshot, settings, now, agenda, outlook]);
  // The finish as a window: two projections more than the summary, only while there is a finish to say.
  const estimate = useMemo(
    () => (plan.finishAt !== null && !plan.maintaining ? finishWindow(snapshot, settings, dayStart(now), agenda, outlook) : null),
    [plan.finishAt, plan.maintaining, snapshot, settings, now, agenda, outlook],
  );
  const rows = planRows(plan, now, estimate ? { window: estimate.finish, firm: estimate.firm } : undefined);
  const setMinutes = (minutes: number) => onChange({ ...settings, minutes: Math.min(MAX_MINUTES, Math.max(MIN_MINUTES, minutes)) });

  return (
    <View style={styles.preview}>
      <Card style={styles.minutes}>
        <View style={styles.grow}>
          <Txt variant="title">{settings.minutes} minutes a day</Txt>
        </View>
        <IconButton symbol="minus" label={`Fewer minutes, now ${settings.minutes}`} onPress={() => setMinutes(settings.minutes - STEP)} repeat />
        <IconButton symbol="plus" label={`More minutes, now ${settings.minutes}`} onPress={() => setMinutes(settings.minutes + STEP)} repeat />
      </Card>
      {when ? <Txt variant="caption">{when}</Txt> : null}

      {path ? (
        <View>
          {rows.map((row, index) => (
            <View key={row.symbol} style={styles.pathRow} accessible accessibilityLabel={row.detail ? `${row.title}. ${row.detail}` : row.title}>
              <View style={styles.pathRail}>
                {index > 0 ? <View style={[styles.pathLine, styles.pathLineTop]} /> : null}
                {index < rows.length - 1 ? <View style={[styles.pathLine, styles.pathLineBottom]} /> : null}
                <PathNode state={row.warn ? 'slipping' : (NODE_FOR[row.symbol] ?? 'settled')} size={64} />
              </View>
              <View style={[styles.pathCard, index === 0 && styles.pathCardFirst]}>
                <Txt variant="label" tone={row.warn ? 'coral' : 'text'} style={styles.pathTitle}>
                  {row.title}
                </Txt>
                {row.detail ? <Txt variant="caption">{row.detail}</Txt> : null}
              </View>
            </View>
          ))}
        </View>
      ) : (
        <PlanRows rows={rows} onAbout={onAbout && plan.finishAt !== null ? onAbout : undefined} />
      )}

      {!plan.targetMissed && plan.minimumMinutes !== null && (
        <Button kind="outline" label={`Use ${plan.minimumMinutes} minutes`} onPress={() => setMinutes(plan.minimumMinutes ?? settings.minutes)} />
      )}

      {plan.targetMissed && (
        <Card tint="coral" style={styles.target}>
          <Txt variant="label">Finishing by {monthYear(settings.targetAt)} needs more time</Txt>
          <Txt variant="caption" tone="text">
            {plan.neededMinutes
              ? `About ${plan.neededMinutes} minutes a day would get you there.`
              : 'A later date would be kinder.'}
          </Txt>
          {plan.neededMinutes ? (
            <Button kind="outline" label={`Use ${plan.neededMinutes} minutes`} onPress={() => setMinutes(plan.neededMinutes ?? settings.minutes)} />
          ) : (
            <Button kind="outline" label="Remove date" onPress={() => onChange({ ...settings, targetAt: 0 })} />
          )}
        </Card>
      )}
    </View>
  );
}

/**
 * The plan's rows (`planRows`) as hairline rows: PlanPreview's own list, and on Today the minutes sheet's, under its
 * stepper, so the consequence of the minutes chosen is in view (Q-058). `onAbout`: an ⓘ beside the finish row.
 */
export function PlanRows({ rows, onAbout }: { rows: readonly PlanRow[]; onAbout?: () => void }) {
  const lines = useLines();
  return (
    <View>
      {rows.map((row) => (
        <View key={row.symbol} style={[styles.row, { borderTopColor: lines.hairline }]} accessible accessibilityLabel={row.detail ? `${row.title}. ${row.detail}` : row.title}>
          <SymbolView accessible={false} name={row.symbol} size={18} weight="light" tintColor={row.warn ? hue.coral.base : hue.emerald.base} style={styles.rowIcon} />
          <View style={styles.grow}>
            <Txt variant="label" tone={row.warn ? 'coral' : 'text'}>
              {row.title}
            </Txt>
            {row.detail ? <Txt variant="caption">{row.detail}</Txt> : null}
          </View>
          {onAbout && row.symbol === 'flag.fill' ? <IconButton symbol="info.circle" label="About this estimate" onPress={onAbout} /> : null}
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  grow: { flex: 1 },
  preview: { gap: space.l },
  minutes: { flexDirection: 'row', alignItems: 'center', gap: space.s },
  row: { flexDirection: 'row', gap: space.m, paddingVertical: space.m, borderTopWidth: StyleSheet.hairlineWidth },
  rowIcon: { marginTop: 2 },
  target: { gap: space.s },
  pathRow: { flexDirection: 'row', alignItems: 'center', gap: space.m },
  pathRail: { width: 64, alignSelf: 'stretch', alignItems: 'center', justifyContent: 'center' },
  pathLine: { position: 'absolute', width: 3, backgroundColor: color.hairline, left: 30.5 },
  pathLineTop: { top: 0, height: '50%' },
  pathLineBottom: { bottom: 0, height: '50%' },
  pathCard: { flex: 1, gap: 2, marginVertical: space.xs, padding: space.m, borderRadius: 16, backgroundColor: color.well },
  pathCardFirst: { backgroundColor: color.mintFill },
  pathTitle: { fontFamily: 'HankenGrotesk_700Bold' },
});
