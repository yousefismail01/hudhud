import { SymbolView, type SFSymbol } from 'expo-symbols';
import { useMemo } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { Button, Card, T } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { type PlanSettings, type PlanSummary, summarizePlan } from '@/lib/plan';
import type { Snapshot } from '@/lib/snapshot';
import { DAY_MS } from '@/lib/strength';

export const MIN_MINUTES = 10;
export const MAX_MINUTES = 300;
export const STEP = 5;

export function monthYear(time: number): string {
  return new Date(time).toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
}

/** "about 5 years", "about 8 months", "a few weeks". */
function howLong(from: number, to: number): string {
  const months = Math.round((to - from) / (30.44 * DAY_MS));
  if (months < 2) return 'a few weeks';
  if (months < 18) return `about ${months} months`;
  const years = Math.round(months / 12);
  return `about ${years} years`;
}

export type PlanRow = { symbol: SFSymbol; title: string; detail: string; warn?: boolean };

/** The plan in words, one row per fact, shared by every view of the plan so they always say the same thing. */
export function planRows(plan: PlanSummary, now: number): PlanRow[] {
  const fresh = plan.maintaining
    ? { title: 'Keeping what you know', detail: 'Nothing new to memorize in this plan.' }
    : plan.slowed === 'paused'
      ? { title: 'New memorization is paused', detail: 'More than half of what you know needs repair. Review it first; new lines start by themselves.' }
      : plan.lines === 0
        ? { title: 'No time left for new lines', detail: 'Review fills your minutes. Add minutes to start memorizing.' }
        : {
            title: `About ${plan.lines} ${plan.relearning ? 'lines to relearn' : 'new lines'} a day`,
            detail:
              plan.slowed === 'halved'
                ? 'Halved for now, because a good part of what you know is shaky.'
                : plan.relearning
                  ? 'What you have forgotten comes back first. It goes faster than new.'
                  : 'A mushaf page has 15 lines.',
          };

  const finish = plan.maintaining
    ? null
    : plan.finishAt === null
      ? {
          title: 'Review will fill your day before you finish',
          detail: plan.minimumMinutes
            ? `The more you memorize, the more there is to keep. About ${plan.minimumMinutes} minutes a day reaches the end.`
            : 'The more you memorize, the more there is to keep. Add minutes or more days.',
        }
      : { title: `Finish around ${monthYear(plan.finishAt)}`, detail: `That is ${howLong(now, plan.finishAt)} from now, if you keep to the plan.` };

  const rows: PlanRow[] = [
    {
      symbol: 'calendar',
      title: plan.days === 7 ? 'Every day' : `${plan.days} ${plan.days === 1 ? 'day' : 'days'} a week`,
      detail: plan.days === 7 ? 'No rest days.' : 'Rest days never break your streak.',
    },
    { symbol: 'leaf.fill', ...fresh, warn: plan.slowed === 'paused' || (!plan.maintaining && plan.lines === 0) },
  ];
  if (plan.hasReview) {
    rows.push({
      symbol: 'arrow.triangle.2.circlepath',
      title: `Everything comes round every ${plan.cycle} days`,
      detail: plan.overloaded
        ? 'Review does not fit in your minutes. Add minutes or some of it will slip.'
        : 'Review comes first each day. Weaker pages come round twice as often. Pages you keep solid rest for longer.',
      warn: plan.overloaded,
    });
  }
  if (finish) rows.push({ symbol: 'flag.fill', ...finish, warn: plan.finishAt === null });
  return rows;
}

type Props = {
  snapshot: Snapshot;
  settings: PlanSettings;
  now: number;
  /** Called when the reciter adjusts their minutes here. */
  onChange: (settings: PlanSettings) => void;
};

/** The plan in words: when, how long, how much new, how often review, and when it ends. */
export function PlanSummaryCard({ snapshot, settings, now, onChange }: Props) {
  const theme = useTheme();
  const plan = useMemo(() => summarizePlan(snapshot, settings, now), [snapshot, settings, now]);
  const setMinutes = (minutes: number) =>
    onChange({ ...settings, minutes: Math.min(MAX_MINUTES, Math.max(MIN_MINUTES, minutes)) });

  const rows = planRows(plan, now);

  return (
    <View style={styles.wrap}>
      <Card style={styles.minutes}>
        <SymbolView name="clock.fill" size={22} tintColor={theme.accent} />
        <View style={styles.flex}>
          <T type="headline">{settings.minutes} minutes a day</T>
          <T type="caption">Change this and the plan below updates.</T>
        </View>
        {[-STEP, STEP].map((delta) => (
          <Pressable
            key={delta}
            accessibilityRole="button"
            accessibilityLabel={delta < 0 ? 'Fewer minutes' : 'More minutes'}
            onPress={() => setMinutes(settings.minutes + delta)}
            hitSlop={6}
            style={[styles.step, { backgroundColor: theme.accentSoft }]}>
            <SymbolView name={delta < 0 ? 'minus' : 'plus'} size={16} tintColor={theme.accent} />
          </Pressable>
        ))}
      </Card>

      <Card style={styles.rows}>
        {rows.map((row, index) => (
          <View
            key={row.symbol}
            style={[styles.row, index > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.line }]}>
            <SymbolView name={row.symbol} size={20} tintColor={row.warn ? theme.warn : theme.accent} style={styles.rowIcon} />
            <View style={styles.flex}>
              <T bold>{row.title}</T>
              <T type="caption">{row.detail}</T>
            </View>
          </View>
        ))}
      </Card>

      {!plan.targetMissed && plan.minimumMinutes !== null && (
        <Button
          small
          variant="tinted"
          label={`Use ${plan.minimumMinutes} minutes`}
          onPress={() => setMinutes(plan.minimumMinutes ?? settings.minutes)}
        />
      )}

      {plan.targetMissed && (
        <Card style={[styles.target, { backgroundColor: theme.warnSoft }]}>
          <T bold>Your target of {monthYear(settings.targetAt)} needs more time</T>
          <T type="caption" color="text">
            {plan.neededMinutes
              ? `About ${plan.neededMinutes} minutes a day would get you there.`
              : 'Even several hours a day would not reach it. A later date would be kinder.'}
          </T>
          {plan.neededMinutes ? (
            <Button small label={`Use ${plan.neededMinutes} minutes`} onPress={() => setMinutes(plan.neededMinutes ?? settings.minutes)} />
          ) : (
            <Button small variant="tinted" label="Drop the target date" onPress={() => onChange({ ...settings, targetAt: 0 })} />
          )}
        </Card>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: Spacing.three },
  flex: { flex: 1 },
  minutes: { flexDirection: 'row', alignItems: 'center', gap: Spacing.three },
  step: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  rows: { paddingVertical: 0 },
  row: { flexDirection: 'row', gap: Spacing.three, paddingVertical: Spacing.three },
  rowIcon: { marginTop: 2 },
  target: { gap: Spacing.two },
});
