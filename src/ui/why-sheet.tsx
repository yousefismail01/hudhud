import { useMemo } from 'react';
import { ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';

import { router } from '@/lib/router';
import { SKIP_FLAG_AFTER, type Task } from '@/lib/plan';
import { backLine, groupPassages, type PassageWhy, type Why, whyOf } from '@/lib/why';
import { useStore } from '@/state/store';
import { Button } from '@/ui/core';
import { Sheet } from '@/ui/sheet';
import { color, hue, type HueName, radius, space } from '@/ui/tokens';
import { face, Txt } from '@/ui/type';

const CONFIDENCE_TONE: Record<PassageWhy['confidence'], HueName> = { solid: 'emerald', shaky: 'sand', slipping: 'coral' };
const CONFIDENCE_WORD: Record<PassageWhy['confidence'], string> = { solid: 'Solid', shaky: 'Shaky', slipping: 'Slipping' };
const END_WORD = { section: 'Ends with its section', reach: 'Ends where your minutes run out', surah: 'Ends with the surah', rest: 'The last of what is left' } as const;
const RETURN_WORD = { weak: 'It was slipping', overdue: 'It waited too long', time: 'Its time was up', goal: 'Nothing else is left', 'brought-back': 'You brought it back' } as const;

const ago = (days: number | null) => (days === null ? 'Not yet' : days === 0 ? 'Today' : days === 1 ? 'Yesterday' : `${days} days ago`);

/** The task's reasons in a few words, for a card: the engine's own short form. */
export function useShortWhy(task: Task | null): string | null {
  const { snapshot, settings, now, plan, agenda } = useStore();
  return useMemo(() => {
    if (!task) return null;
    try {
      return whyOf(task, snapshot, settings, now, plan, agenda).short;
    } catch {
      return null;
    }
  }, [task, snapshot, settings, now, plan, agenda]);
}

/**
 * The reference's "Why?" (#33, #48): a sheet with the full reason. One line on
 * top, then each piece of the task with when it was last recited, how often it
 * comes round, and how it is held, in plain words and whole numbers.
 */
export function WhySheet({ task, onClose }: { task: Task | null; onClose: () => void }) {
  const why = useWhy(task);
  return (
    <Sheet visible={!!task} title="Why this?" message={why?.summary} onClose={onClose}>
      <WhyFacts task={task} why={why} onClose={onClose} />
      <Button label="Got it" onPress={onClose} />
    </Sheet>
  );
}

/** The engine's reasons for a task, or null (no task, or a plan it cannot explain). */
export function useWhy(task: Task | null): Why | null {
  const { snapshot, settings, now, plan, agenda } = useStore();
  return useMemo(() => {
    if (!task) return null;
    try {
      return whyOf(task, snapshot, settings, now, plan, agenda);
    } catch {
      return null;
    }
  }, [task, snapshot, settings, now, plan, agenda]);
}

/**
 * The reasons as a list, and "Up next" for new lines: the body of the Why sheet, and of the step a task's own sheet
 * takes (Today), so the reasons never need a second sheet. `onClose` closes whichever sheet holds it.
 */
export function WhyFacts({ task, why, onClose }: { task: Task | null; why: Why | null; onClose: () => void }) {
  const { height } = useWindowDimensions();
  const { plan, status } = useStore();
  return (
    <>
      {why ? (
        <ScrollView scrollsToTop={false} style={{ maxHeight: height * 0.45 }} contentContainerStyle={styles.list} showsVerticalScrollIndicator={false}>
          {/* What the engine flagged comes first; the passages follow. */}
          {(why.assigned ? (why.assigned.titles.length ? why.assigned.titles : ['Your class']) : []).map((title) => (
            <Fact key={`assigned-${title}`} label={title} value={why?.assigned?.className ? `Assigned in ${why.assigned.className}` : 'Assigned'} tone="blue" />
          ))}
          {why.kind === 'old' && why.pieces.length > 1
            ? why.pieces.filter((p) => p.role === 'run').map((p) => <Fact key={`run-${p.title}`} label="In order" value={p.title} />)
            : null}
          {why.kind === 'old' && why.overdue.length ? why.overdue.map((o) => <Fact key={o.title} label={o.title} value={`Waited ${o.waitedDays} days`} tone="coral" />) : null}
          {why.kind === 'old' ? why.returnedEarly.map((r) => <Fact key={r.title} label={r.title} value={`Back early: ${RETURN_WORD[r.reason].toLowerCase()}`} tone="blue" />) : null}
          {why.kind === 'old' ? why.slipping.map((title) => <Fact key={`slip-${title}`} label={title} value="Slipping, read with it" tone="coral" />) : null}
          {why.kind === 'old' ? why.checks.map((title) => <Fact key={`check-${title}`} label={title} value="Yearly check" tone="gold" />) : null}
          {why.kind === 'old' && why.continuesFrom ? <Fact label="Continues from" value={why.continuesFrom} /> : null}
          {why.kind === 'old' && why.restNextTime ? <Fact label="Next time" value={why.restNextTime} /> : null}
          {task?.holdsNew ? <Fact label={task.holdsRelearn ? 'Relearning' : 'New lines'} value={task.holdsRelearn ? 'Waits until review catches up' : 'Wait until review catches up'} tone="coral" /> : task?.catchUp ? <Fact label="Today" value="Late review comes first" tone="coral" /> : null}
          {task && task.kind !== 'new' && status.slowed === 'paused' && !plan.some((t) => t.kind === 'new') ? (
            <Fact label="New lines" value={`Paused: ${status.repairPercent}% needs repair`} tone="sand" />
          ) : null}
          {why.kind === 'new' && why.relearning ? <Fact label="Relearn" value="You knew this before" tone="coral" /> : null}
          {why.kind === 'new' && why.retrying ? <Fact label="Again" value="Not learned last time" tone="gold" /> : null}
          {why.kind === 'new' && task?.then ? <Fact label="Then new" value={`${task.then.title} · ${Math.max(1, Math.round(task.then.minutes))} min`} tone="gold" /> : null}
          {why.part ? <Fact label="Long ayah" value={`Day ${why.part.index} of ${why.part.of}`} /> : null}
          {why.skippedTimes >= SKIP_FLAG_AFTER ? <Fact label="Skipped" value={`${why.skippedTimes} days running`} tone="coral" /> : null}
          {why.kind === 'old' || why.kind === 'recent' ? (
            groupPassages(why.passages).map((p) => <PassageRow key={p.passage} p={p} />)
          ) : why.kind === 'rescue' ? (
            <PassageRow p={why.passage} />
          ) : (
            <>
              <Fact label="Begins" value={why.continuesFrom ? `After ${why.continuesFrom}` : why.begins} />
              <Fact label="Length" value={`${why.minutes} min`} />
              {why.end ? <Fact label="Stops" value={END_WORD[why.end]} /> : null}
              {why.slowed !== 'none' ? (
                <Fact label={why.slowed === 'paused' ? 'Paused' : 'Halved'} value={`${why.repairPercent}% needs repair first`} tone="coral" />
              ) : null}
            </>
          )}
        </ScrollView>
      ) : null}
      {task?.kind === 'new' ? (
        <Button
          kind="text"
          label="Up next"
          onPress={() => {
            onClose();
            router.push('/up-next');
          }}
        />
      ) : null}
    </>
  );
}

function PassageRow({ p }: { p: PassageWhy & { comesRoundMax?: number } }) {
  const tone = CONFIDENCE_TONE[p.confidence];
  const every = p.comesRoundMax && p.comesRoundMax > p.comesRoundDays ? `${p.comesRoundDays}–${p.comesRoundMax}` : `${p.comesRoundDays}`;
  const back = backLine(p);
  return (
    <View style={styles.row} accessible accessibilityLabel={`${p.title}. Last recited ${ago(p.lastRecitedDays)}. ${back}. ${CONFIDENCE_WORD[p.confidence]}.`}>
      <View style={styles.grow}>
        <Txt variant="label" style={styles.title}>
          {p.title}
        </Txt>
        <Txt variant="caption">
          {ago(p.lastRecitedDays)} · {p.held === 'by heart' ? 'once a year' : `every ${every} days`}
        </Txt>
        {/* When it comes back once recited, and why its interval is what it is. */}
        <Txt variant="caption">{back}</Txt>
      </View>
      <View style={[styles.pill, { backgroundColor: hue[tone].wash }]}>
        <Txt variant="caption" style={[styles.pillText, { color: hue[tone].text }]}>
          {CONFIDENCE_WORD[p.confidence]}
        </Txt>
      </View>
    </View>
  );
}

function Fact({ label, value, tone }: { label: string; value: string; tone?: HueName }) {
  return (
    <View style={styles.row}>
      <Txt variant="caption" style={styles.factLabel}>
        {label}
      </Txt>
      <Txt variant="label" style={[styles.factValue, tone && { color: hue[tone].text }]}>
        {value}
      </Txt>
    </View>
  );
}

const styles = StyleSheet.create({
  list: { gap: space.s },
  grow: { flex: 1, gap: 2 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.m,
    minHeight: 56,
    paddingHorizontal: space.l,
    paddingVertical: space.s,
    borderRadius: radius.tile,
    backgroundColor: color.well,
  },
  title: { fontFamily: face.bold },
  pill: { borderRadius: radius.full, paddingHorizontal: space.m, paddingVertical: 4 },
  pillText: { fontFamily: face.bold },
  // A share of the row, not a fixed 110 pt: at large text the label wraps instead of squeezing the value.
  factLabel: { flexBasis: '35%', flexShrink: 0, color: color.muted },
  factValue: { flex: 1, fontFamily: face.bold },
});
