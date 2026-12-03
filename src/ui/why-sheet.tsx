import { useMemo } from 'react';
import { ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';

import { router } from '@/lib/router';
import { SKIP_FLAG_AFTER, type Task } from '@/lib/plan';
import { groupPassages, type PassageGroup, type PassageWhy, rowReason, rowTiming, type Why, whyOf, whyTitle } from '@/lib/why';
import { useStore } from '@/state/store';
import { Button } from '@/ui/core';
import { GroupedList, ListRow } from '@/ui/list';
import { Sheet } from '@/ui/sheet';
import { hue, type HueName, radius, space } from '@/ui/tokens';
import { face, Txt } from '@/ui/type';

const CONFIDENCE_TONE: Record<PassageWhy['confidence'], HueName> = { solid: 'emerald', shaky: 'sand', slipping: 'coral' };
const CONFIDENCE_WORD: Record<PassageWhy['confidence'], string> = { solid: 'Solid', shaky: 'Shaky', slipping: 'Slipping' };
const END_WORD = { section: 'At the end of its section', reach: 'Where today’s minutes end', surah: 'At the end of the surah', rest: 'With the last ayahs left' } as const;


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
 * "Why this?": a sheet that says why the plan asks for this task. Its title names the task ("Why this review?"),
 * one line gives the reason, and one grouped list holds what the task covers: each section with the engine's own
 * reason for it and when it was last recited and is due (lib/why `rowReason`, `rowTiming`), then the few facts
 * about the day that are not about a section. Whole numbers, plain words, nothing the engine did not decide.
 */
export function WhySheet({ task, onClose }: { task: Task | null; onClose: () => void }) {
  const why = useWhy(task);
  return (
    <Sheet visible={!!task} title={task ? whyTitle(task) : 'Why this?'} message={why?.summary} onClose={onClose}>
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
 * The body of the Why sheet, and of the step a task's own sheet takes (Today), so the reasons never need a second
 * sheet: the sections in one grouped list, then the day's facts in another, and "Learning order" for new ayahs.
 * `onClose` closes whichever sheet holds it.
 */
export function WhyFacts({ task, why, onClose }: { task: Task | null; why: Why | null; onClose: () => void }) {
  const { height, fontScale } = useWindowDimensions();
  const { plan, status } = useStore();
  const facts: { key: string; label: string; value: string }[] = [];
  const add = (key: string, label: string, value: string) => facts.push({ key, label, value });
  if (why && task) {
    for (const title of why.assigned ? (why.assigned.titles.length ? why.assigned.titles : ['Your class']) : []) add(`assigned-${title}`, title, why.assigned?.className ? `Assigned in ${why.assigned.className}` : 'Assigned by your teacher');
    if (why.kind === 'old' && why.restNextTime) add('next', 'Next time', `${why.restNextTime}, the rest of this section`);
    if (task.holdsNew) add('holds', task.holdsRelearn ? 'Relearning' : 'New ayahs', task.holdsRelearn ? 'Waits until review is caught up' : 'Wait until review is caught up');
    else if (task.catchUp) add('catch', 'Today', 'Sections past due come first');
    if (task.kind !== 'new' && status.slowed === 'paused' && !plan.some((t) => t.kind === 'new')) add('paused', 'New ayahs', `Paused while ${status.repairPercent}% needs repair`);
    // The dated goals these ayahs advance, the nearest day first: why this material, on track or not.
    if (why.kind === 'new') for (const g of why.goals) add(`goal-${g.id}`, 'Goal', `${g.title} by ${g.by}`);
    if (why.kind === 'new' && why.relearning) add('relearn', 'Relearning', 'You knew this before');
    if (why.kind === 'new' && why.retrying) add('retry', 'Trying again', 'Rated Forgot last time');
    if (why.kind === 'new' && task.then) add('then', 'Then new ayahs', `${task.then.title}, ${Math.max(1, Math.round(task.then.minutes))} min`);
    if (why.part) add('part', 'Long ayah', `Day ${why.part.index} of ${why.part.of}`);
    if (why.skippedTimes >= SKIP_FLAG_AFTER) add('skipped', 'Skipped', `The last ${why.skippedTimes} days`);
    if (why.kind === 'new') {
      add('starts', 'Starts', why.continuesFrom ? `After ${why.continuesFrom}` : why.begins);
      if (why.end) add('ends', 'Ends', END_WORD[why.end]);
      if (why.slowed !== 'none') add('slowed', why.slowed === 'paused' ? 'Paused' : 'Halved', `While ${why.repairPercent}% needs repair`);
    }
  }
  const sections = !why ? [] : why.kind === 'old' || why.kind === 'recent' ? groupPassages(why.passages) : why.kind === 'rescue' ? [why.passage] : [];
  return (
    <>
      {why && task ? (
        // Half the window, less at large text (the title and the button need their room); the indicator shows there is more.
        <ScrollView scrollsToTop={false} style={{ maxHeight: height * (fontScale > 1.3 ? 0.35 : 0.5) }} contentContainerStyle={styles.list}>
          {sections.length ? (
            <GroupedList>
              {sections.map((p) => (
                <SectionRow key={p.passage} p={p} kind={task.kind} />
              ))}
            </GroupedList>
          ) : null}
          {facts.length || task.kind === 'new' ? (
            <GroupedList>
              {facts.map((f) => (
                <ListRow key={f.key} title={f.label} subtitle={f.value} />
              ))}
              {/* The order new ayahs are learned in: a row that goes there, not a button that reads as a heading. */}
              {task.kind === 'new' ? (
                <ListRow
                  key="order"
                  title="Learning order"
                  onPress={() => {
                    onClose();
                    router.push('/up-next');
                  }}
                />
              ) : null}
            </GroupedList>
          ) : null}
        </ScrollView>
      ) : null}
    </>
  );
}

/** One section of the task: its name, why it is here, when it was last recited and is due, and how it is held. */
function SectionRow({ p, kind }: { p: PassageWhy & Partial<Pick<PassageGroup, 'passages' | 'overdueMin' | 'dueInMax'>>; kind: Task['kind'] }) {
  const tone = CONFIDENCE_TONE[p.confidence];
  const reason = rowReason(p, kind);
  const timing = rowTiming(p);
  return (
    <ListRow
      strong
      title={p.title}
      subtitle={reason ? `${reason}\n${timing}` : timing}
      spoken={[p.title, reason, timing.replace(' · ', ', '), CONFIDENCE_WORD[p.confidence]].filter(Boolean).join('. ')}
      trailing={
        <View style={[styles.pill, { backgroundColor: hue[tone].wash }]}>
          <Txt variant="caption" style={[styles.pillText, { color: hue[tone].text }]}>
            {CONFIDENCE_WORD[p.confidence]}
          </Txt>
        </View>
      }
    />
  );
}

const styles = StyleSheet.create({
  list: { gap: space.m },
  pill: { borderRadius: radius.full, paddingHorizontal: space.m, paddingVertical: space.xs },
  pillText: { fontFamily: face.bold },
});
