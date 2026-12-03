import { useEffect, useMemo, useRef } from 'react';
import { StyleSheet, View } from 'react-native';

import { finishRow, monthYear } from '@/components/plan-summary';
import { FOCUS_HINT, FOCUS_LABEL, FOCUSES, type Focus, focusOf } from '@/lib/focus';
import { type Agenda, finishWindow, NO_AGENDA, NO_OUTLOOK, type Outlook, type PlanSettings, type PlanSummary, summarizePlan, type Window } from '@/lib/plan';
import type { Snapshot } from '@/lib/snapshot';
import { dayKey, dayStart } from '@/lib/strength';
import { useStore } from '@/state/store';
import { Button, Tile } from '@/ui/core';
import { Sheet } from '@/ui/sheet';
import { type HueName, space } from '@/ui/tokens';
import { Txt } from '@/ui/type';
import { announce } from '@/ui/states';

/** Each choice in the colour its work has everywhere: new lines gold, both emerald, review blue. */
const TONE: Record<Focus, HueName> = { new: 'gold', balanced: 'emerald', keep: 'blue' };

/**
 * The plan under a focus in three short lines, numbers first, read from
 * `summarizePlan` (no arithmetic of its own): new lines a day (or a week), how
 * often older material comes round, and the finish.
 */
export function focusFigures(plan: PlanSummary, finish?: { window: Window; firm: boolean; now: number }): string[] {
  const lines = plan.slowed === 'paused'
    ? 'New lines paused for repair'
    : plan.weekLines === 0
      ? plan.newLater
        ? 'New lines once review eases'
        : 'No time for new lines'
      : plan.lines === 0
        ? `${plan.weekLines} ${plan.relearning ? 'lines to relearn' : 'new lines'} a week`
        : `${plan.lines} ${plan.relearning ? 'lines to relearn' : 'new lines'} a day`;
  const cycle = `${plan.cycle} days between reviews`;
  // The finish as a window when one is given (lib/estimate-words), else the month.
  const said = plan.finishAt !== null && finish ? finishRow(finish.window, finish.firm, finish.now)?.title : null;
  const end = plan.finishAt !== null ? (said ?? `Finish around ${monthYear(plan.finishAt)}`) : 'Review fills the day';
  return [lines, cycle, end];
}

/** Figures already projected, per progress state: moving between the choices projects each once. */
const projected = new WeakMap<Snapshot, Map<string, string[]>>();

/** The figures of `focus` as it settles (without a shorter cycle still being phased in), projected once per state. */
function figuresFor(snapshot: Snapshot, settings: PlanSettings, now: number, agenda: Agenda, focus: Focus, outlook: Outlook): string[] {
  const { cycleFrom: _ramp, ...steady } = settings;
  const key = JSON.stringify([focus, now, steady, agenda.asides, outlook]);
  let byKey = projected.get(snapshot);
  if (!byKey) projected.set(snapshot, (byKey = new Map()));
  let found = byKey.get(key);
  if (!found) {
    const chosen = { ...steady, focus };
    const plan = summarizePlan(snapshot, chosen, dayStart(now), agenda, outlook);
    const w = plan.finishAt !== null ? finishWindow(snapshot, chosen, dayStart(now), agenda, outlook) : null;
    found = focusFigures(plan, w ? { window: w.finish, firm: w.firm, now } : undefined);
    byKey.set(key, found);
  }
  return found;
}

/**
 * "What matters more right now?": the three choices as tiles, and under them
 * the plan the highlighted one gives. Each choice's figures are worked out once
 * and kept while the reciter moves between them (the projection is not free).
 * Used by the Focus sheet (setup no longer asks: Balanced is the default).
 */
export function FocusPicker({
  snapshot,
  settings,
  now,
  agenda = NO_AGENDA,
  outlook = NO_OUTLOOK,
  value,
  onChange,
}: {
  snapshot: Snapshot;
  settings: PlanSettings;
  now: number;
  agenda?: Agenda;
  /** The store's `outlook`: the figures at how the reciter really goes. */
  outlook?: Outlook;
  value: Focus;
  onChange: (focus: Focus) => void;
}) {
  const figures = useMemo(() => figuresFor(snapshot, settings, now, agenda, value, outlook), [snapshot, settings, now, agenda, value, outlook]);
  const said = `${FOCUS_LABEL[value]}: ${figures.join(', ')}`;
  // A new choice's figures are spoken (iOS has no live regions); the figures on opening are not.
  const chosen = useRef(value);
  useEffect(() => {
    if (chosen.current === value) return;
    chosen.current = value;
    announce(said);
  }, [value, said]);

  return (
    <View style={styles.picker}>
      <View style={styles.tiles}>
        {FOCUSES.map((focus) => (
          <Tile key={focus} label={`${FOCUS_LABEL[focus]}. ${FOCUS_HINT[focus]}`} selected={value === focus} tone={TONE[focus]} onPress={() => onChange(focus)} style={styles.tile}>
            <Txt variant="label" center style={styles.tileLabel}>
              {FOCUS_LABEL[focus]}
            </Txt>
            <Txt variant="caption" center numberOfLines={2}>
              {FOCUS_HINT[focus]}
            </Txt>
          </Tile>
        ))}
      </View>
      <View style={styles.figures} accessible accessibilityLabel={said}>
        {figures.map((line) => (
          <Txt key={line} variant="label" style={styles.figure}>
            {line}
          </Txt>
        ))}
      </View>
    </View>
  );
}

/**
 * The Focus sheet, from Settings and from Today's note: the picker on the
 * reciter's own plan. A choice is saved at once (it replans from tomorrow, or
 * today while nothing is recited), so the figures always show what is chosen.
 */
export function FocusSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const { snapshot, settings, now, agenda, log, setFocus, outlook } = useStore();
  const recitedToday = log.some((row) => row.day === dayKey(now));
  return (
    <Sheet visible={visible} title="Focus" message={recitedToday ? 'Applies from tomorrow.' : 'What matters more right now?'} onClose={onClose}>
      <FocusPicker snapshot={snapshot} settings={settings} now={now} agenda={agenda} outlook={outlook} value={focusOf(settings)} onChange={(focus) => void setFocus(focus)} />
      <Button label="Done" onPress={onClose} />
    </Sheet>
  );
}

const styles = StyleSheet.create({
  picker: { gap: space.l },
  tiles: { flexDirection: 'row', gap: space.s },
  tile: { flex: 1 },
  tileLabel: { fontFamily: 'HankenGrotesk_700Bold' },
  figures: { gap: space.xs, paddingHorizontal: space.xs },
  figure: { fontFamily: 'HankenGrotesk_700Bold' },
});
