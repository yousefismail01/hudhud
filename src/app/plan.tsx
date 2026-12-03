import { WEEK_ORDER } from '@/lib/calendar';
import { router } from '@/lib/router';
import { useMemo, useState } from 'react';
import { StyleSheet, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Cell } from '@/ui/controls';
import { PlanPreview } from '@/components/plan-preview';
import { TOTAL_JUZ } from '@/data/quran';
import { attendanceOf } from '@/lib/attendance';
import { aboutLines } from '@/lib/estimate-words';
import { FOCUS_LABEL, focusOf } from '@/lib/focus';
import { planGoalValue } from '@/lib/goal-words';
import { GOALS_FULL, MAX_GOALS } from '@/lib/goals';
import { type AmmaFrom, DIRECTION_LABEL, DIRECTION_VALUE, DIRECTIONS, readAmmaFrom } from '@/lib/order';
import { overview } from '@/lib/overview';
import { pauseValue } from '@/lib/pause';
import { hasMotive, knownMotives, MOTIVE_LABEL, MOTIVES, toggleMotive } from '@/lib/motives';
import type { Goal, PlanSettings } from '@/lib/plan';
import { lastMonth, lastMonthLine } from '@/lib/selfcheck';
import { DAY_MS, dayKey } from '@/lib/strength';
import { sectionsCount } from '@/lib/labels';
import { useSocial } from '@/state/social';
import { useStore } from '@/state/store';
import { Button, NavBar } from '@/ui/core';
import { FocusSheet } from '@/ui/focus-picker';
import { LighterSheet } from '@/ui/lighter-sheet';
import { GroupedList, ListRow, ListScroll, SwitchRow } from '@/ui/list';
import { Choice, Sheet } from '@/ui/sheet';
import { color, margin, space } from '@/ui/tokens';
import { Txt } from '@/ui/type';

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const GOALS: { value: Goal; label: string }[] = [
  { value: 'all', label: 'The whole Quran' },
  { value: 'parts', label: 'Certain juz' },
  { value: 'keep', label: 'Keep what I know' },
];
const TARGETS = [0, 1, 2, 3, 5, 10];
const STREAK_GOALS = [7, 14, 30, 50];
/** Goals named on this screen; the rest are a tap away on Goals. */
const GOAL_ROWS = 3;

type Open = 'days' | 'goal' | 'order' | 'target' | 'streak' | 'hifz' | 'motives' | 'focus' | 'lighter' | 'estimate' | null;

/**
 * Your plan (Settings → Your plan): the plan in words with its minutes, then
 * what shapes it in groups (schedule, memorization, new lines, goals), each row a
 * short sheet. A change replans today only while nothing has been recited; after
 * that the sheets say "Applies from tomorrow."
 */
/** Where each juz begins under the 'juz' order (lib/order `AmmaFrom`), the default first. */
const AMMA_FROM: { value: AmmaFrom; label: string; hint?: string }[] = [
  { value: 'start', label: 'From its first surah', hint: "Juz 'Amma from An-Naba" },
  { value: 'back', label: 'From its last surah', hint: "Juz 'Amma from An-Nas" },
  { value: 'end', label: "Only Juz 'Amma from its last", hint: 'An-Nas first, every other juz from its first surah' },
];

export default function PlanScreen() {
  const { width } = useWindowDimensions();
  const { snapshot, settings, now, updateSettings, log, agenda, byHeart, focusOffered, goals, pause, teacherChecks, setAutoChecks, outlook, estimates, pausedDays, daysSet, upNext, order } = useStore();
  // A student of a class: their teacher's checks may update the plan (lib/checks), with their consent.
  const student = useSocial().groups.some((g) => g.kind === 'class' && g.role === 'member');
  // A reader who does no hifz sees no hifz settings, and can add memorization here.
  const hifz = settings.hifz !== false;
  const learning = hifz && settings.goal !== 'keep';
  const [open, setOpen] = useState<Open>(null);
  const recitedToday = log.some((r) => r.day === dayKey(now));
  // Today's plan is only rebuilt while nothing has been recited: say so where a change is made.
  const when = recitedToday ? 'Applies from tomorrow.' : undefined;
  const save = (next: PlanSettings) => void updateSettings(next);
  const close = () => setOpen(null);
  const pick = (next: PlanSettings) => {
    save(next);
    close();
  };

  // What is kept, in sections: the app's one count (lib/overview), not counted again here.
  const kept = useMemo(() => overview(snapshot, now).sections, [snapshot, now]);
  // What the finish estimate rests on, for its ⓘ: attendance lately and the self-check (lib/attendance, lib/selfcheck).
  const about = useMemo(() => {
    if (open !== 'estimate') return [];
    const month = lastMonth(estimates);
    return aboutLines(attendanceOf(new Set(log.map((r) => r.day)), daysSet, now, pausedDays), month ? lastMonthLine(month) : null);
  }, [open, estimates, log, daysSet, now, pausedDays]);
  const openGoals = goals.filter((g) => g.status !== 'met');
  const today = dayKey(now);
  const goalsFull = openGoals.length >= MAX_GOALS;
  const days = settings.days.filter(Boolean).length;
  const years = settings.targetAt ? Math.max(1, Math.round((settings.targetAt - now) / (365 * DAY_MS))) : 0;
  const motives = knownMotives(settings.motives).length;
  // Something is left to learn: new lines in the learning order, relearning, or surahs pushed later. Without any, the
  // rows that steer new lines change nothing and are not drawn (Q-050).
  const leftToLearn = upNext.relearning || upNext.items.length > 0 || order.later.length > 0;
  const learningRows = hifz && (learning || order.next.length > 0) && leftToLearn;
  const cell = Math.floor((Math.min(width, 480) - margin.screen * 2 - space.s * 6) / 7);
  const juzCell = Math.floor((Math.min(width, 480) - margin.screen * 2 - space.s * 5) / 6);

  return (
    <SafeAreaView style={styles.screen}>
      <NavBar title="Your plan" onBack={() => router.back()} />
      <ListScroll>
        {hifz ? <PlanPreview snapshot={snapshot} settings={settings} now={now} onChange={updateSettings} agenda={agenda} outlook={outlook} onAbout={() => setOpen('estimate')} when={when} /> : null}

        <GroupedList title="Schedule">
          <ListRow symbol="calendar" title="Days" detail={days === 7 ? 'Every day' : `${days} a week`} onPress={() => setOpen('days')} />
          {/* Lighter days (lib/pause), for travel or illness: a third of the minutes, review only, the streak kept. */}
          {hifz ? <ListRow symbol="leaf" title="Lighter days" detail={pauseValue(pause, dayKey(now))} onPress={() => setOpen('lighter')} /> : null}
          <ListRow symbol="bolt" title="Streak target" detail={settings.streakGoal ? `${settings.streakGoal} days` : 'None'} onPress={() => setOpen('streak')} />
        </GroupedList>

        <GroupedList title="Memorization">
          {hifz ? (
            <ListRow symbol="scope" title="Memorizing" detail={GOALS.find((g) => g.value === settings.goal)?.label} onPress={() => setOpen('goal')} />
          ) : (
            <ListRow symbol="scope" title="Memorization" detail="Off" onPress={() => setOpen('hifz')} />
          )}
          {/* What they know, edited as setup asked it: add, remove, or say how well a juz is held. */}
          {hifz ? <ListRow symbol="checkmark.seal" title="What you’ve memorized" detail={sectionsCount(kept)} onPress={() => router.push('/memorized')} /> : null}
          {hifz && byHeart.length ? <ListRow symbol="star" title="By heart" detail={String(byHeart.length)} onPress={() => router.push('/by-heart')} /> : null}
          {/* The focus dial (lib/focus), once it means something: hidden below half a juz, where it would change nothing. */}
          {hifz && focusOffered ? <ListRow symbol="dial.medium" title="Focus" detail={FOCUS_LABEL[focusOf(settings)]} onPress={() => setOpen('focus')} /> : null}
        </GroupedList>

        {/* How new lines are learned: only while there is something left to learn (Q-050). */}
        {learningRows ? (
          <GroupedList title="New lines">
            {learning ? <ListRow symbol="arrow.up.arrow.down" title="Direction" detail={DIRECTION_VALUE[settings.direction]} onPress={() => setOpen('order')} /> : null}
            {/* What new work learns next (lib/order): pin, push later, take a break. */}
            <ListRow symbol="list.number" title="Learning order" detail={upNext.items[0]?.title ?? 'Nothing'} onPress={() => router.push('/up-next')} />
            {learning ? <ListRow symbol="flag" title="Finish date" detail={years ? `In ${years} ${years === 1 ? 'year' : 'years'}` : 'None'} onPress={() => setOpen('target')} /> : null}
          </GroupedList>
        ) : null}

        {/* Dated goals (lib/goals): the three nearest with how they stand, then the way to all of them and to a new one. */}
        {hifz ? (
          <GroupedList title="Goals" footer={goalsFull ? GOALS_FULL : undefined}>
            {openGoals.slice(0, GOAL_ROWS).map((g) => (
              <ListRow key={g.goal.id} symbol="target" title={g.title} detail={planGoalValue(g, today)} onPress={() => router.push({ pathname: '/goals', params: { id: g.goal.id } })} />
            ))}
            {goals.length ? <ListRow symbol="list.bullet" title="All goals" detail={openGoals.length ? String(openGoals.length) : 'All met'} onPress={() => router.push('/goals')} /> : null}
            <ListRow symbol="plus" title="Add a goal" disabled={goalsFull} onPress={goalsFull ? undefined : () => router.push({ pathname: '/goals', params: { add: '1' } })} />
          </GroupedList>
        ) : null}

        <GroupedList footer={hifz && student ? 'Your teacher’s checks update your plan without asking.' : undefined}>
          {/* What matters to them (lib/motives); each toggle replans as other settings do. */}
          <ListRow symbol="heart" title="What matters" detail={motives ? `${motives} chosen` : 'None'} onPress={() => setOpen('motives')} />
          {hifz && student ? <SwitchRow symbol="checkmark.message" label="Apply checks automatically" value={teacherChecks.auto} onChange={(on) => void setAutoChecks(on)} /> : null}
        </GroupedList>
      </ListScroll>

      <Sheet visible={open === 'days'} title="Days" message={when} onClose={close}>
        <View style={styles.cells}>
          {/* Monday first (lib/calendar); each day keeps its own index in settings.days (Sunday first). */}
          {WEEK_ORDER.map((i) => {
            const name = WEEKDAYS[i];
            const on = settings.days[i];
            return (
              <Cell
                key={name}
                size={cell}
                height={Math.round(cell * 1.5)}
                label={name.slice(0, 2)}
                selected={on}
                disabled={on && days === 1}
                accessibilityLabel={name}
                onPress={() => save({ ...settings, days: settings.days.map((d, j) => (j === i ? !d : d)) })}
              />
            );
          })}
        </View>
        <Button label="Done" onPress={close} />
      </Sheet>

      <Sheet visible={open === 'goal'} title="What you’re memorizing" message={when} onClose={close}>
        {GOALS.map((g) => (
          <Choice key={g.value} label={g.label} selected={settings.goal === g.value} onPress={() => (g.value === 'parts' ? save({ ...settings, goal: g.value }) : pick({ ...settings, goal: g.value }))} />
        ))}
        {settings.goal === 'parts' ? (
          <>
            <View style={styles.cells}>
              {Array.from({ length: TOTAL_JUZ }, (_, i) => i + 1).map((juz) => {
                const on = settings.goalJuz.includes(juz);
                return (
                  <Cell
                    key={juz}
                    size={juzCell}
                    label={String(juz)}
                    selected={on}
                    accessibilityLabel={`Juz ${juz}`}
                    onPress={() => save({ ...settings, goalJuz: on ? settings.goalJuz.filter((j) => j !== juz) : [...settings.goalJuz, juz].sort((a, b) => a - b) })}
                  />
                );
              })}
            </View>
            <Button label="Done" disabled={settings.goalJuz.length === 0} onPress={close} />
          </>
        ) : null}
      </Sheet>

      {/* Turning memorization on goes straight on to what they know (the editor), not to another tab to find it. */}
      <Sheet visible={open === 'hifz'} title="Add memorization" message="Then mark what you’ve memorized." onClose={close}>
        {GOALS.map((g) => (
          <Choice
            key={g.value}
            label={g.label}
            onPress={() => {
              pick({ ...settings, hifz: true, goal: g.value });
              router.push('/memorized');
            }}
          />
        ))}
      </Sheet>

      <Sheet visible={open === 'order'} title="Direction" message={when} onClose={close}>
        {DIRECTIONS.map((d) => (
          <Choice
            key={d}
            label={DIRECTION_LABEL[d]}
            hint={d === 'juz' ? 'Recommended' : undefined}
            selected={settings.direction === d}
            // 'juz' stays open for where each juz begins.
            onPress={() => (d === 'juz' ? save({ ...settings, direction: d, orderChosen: true }) : pick({ ...settings, direction: d, orderChosen: true }))}
          />
        ))}
        {settings.direction === 'juz' ? (
          <>
            <Txt variant="micro" tone="muted" accessibilityRole="header">
              Each juz
            </Txt>
            {AMMA_FROM.map((a) => (
              <Choice key={a.value} label={a.label} hint={a.hint} selected={readAmmaFrom(settings.ammaFrom) === a.value} onPress={() => pick({ ...settings, ammaFrom: a.value, orderChosen: true })} />
            ))}
          </>
        ) : null}
      </Sheet>

      <Sheet visible={open === 'target'} title="Finish date" message={when} onClose={close}>
        {TARGETS.map((y) => (
          <Choice
            key={y}
            label={y ? `In ${y} ${y === 1 ? 'year' : 'years'}` : 'No finish date'}
            selected={years === y}
            onPress={() => pick({ ...settings, targetAt: y ? now + y * 365 * DAY_MS : 0 })}
          />
        ))}
      </Sheet>

      <Sheet visible={open === 'streak'} title="Streak target" onClose={close}>
        {STREAK_GOALS.map((d) => (
          <Choice key={d} label={`${d}-day streak`} selected={settings.streakGoal === d} onPress={() => pick({ ...settings, streakGoal: d })} />
        ))}
        <Choice label="No target" selected={!settings.streakGoal} onPress={() => pick({ ...settings, streakGoal: 0 })} />
      </Sheet>

      <Sheet visible={open === 'motives'} title="What matters" message={when} onClose={close}>
        {MOTIVES.map((m) => (
          <Choice key={m} label={MOTIVE_LABEL[m]} selected={hasMotive(settings.motives, m)} onPress={() => save({ ...settings, motives: toggleMotive(settings.motives, m) })} />
        ))}
        <Button label="Done" onPress={close} />
      </Sheet>

      <Sheet visible={open === 'estimate'} title="About this estimate" onClose={close}>
        {about.map((line) => (
          <Txt key={line} variant="body">
            {line}
          </Txt>
        ))}
        <Button label="Done" onPress={close} />
      </Sheet>

      <FocusSheet visible={open === 'focus'} onClose={close} />

      <LighterSheet visible={open === 'lighter'} onClose={close} />

    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.canvas },
  cells: { flexDirection: 'row', flexWrap: 'wrap', gap: space.s },
});
