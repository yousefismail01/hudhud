import { router } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useMemo } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { PressScale } from '@/components/motion';
import { juzOfAyah, pageOfAyah, pageRange } from '@/data/quran';
import { type ForecastDay, forecast, restingWell, weakSpots } from '@/lib/forecast';
import type { Task } from '@/lib/plan';
import { weekdayOf } from '@/lib/strength';
import { useStore } from '@/state/store';
import { feel, IconButton, Panel } from '@/ui/core';
import { dateWord, pagesWord, TIER_WORD } from '@/ui/outlook';
import { color, hue, kindHue, margin, ratingHue, space } from '@/ui/tokens';
import { Txt } from '@/ui/type';

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const CONFIDENCE_WORD = { solid: 'Solid', shaky: 'Shaky', weak: 'Slipping' } as const;
const SHOWN = 5;

const noonOf = (key: string) => {
  const [year, month, day] = key.split('-').map(Number);
  return new Date(year, month - 1, day, 12).getTime();
};

const minutesWord = (minutes: number) => {
  const rounded = Math.max(1, Math.round(minutes));
  return rounded === 1 ? '1 minute' : `${rounded} minutes`;
};

/** The juz a task's first page is listed under, for opening it on the Journey. */
function juzOfTask(task: Task): number {
  const first = task.ranges[0];
  return first ? juzOfAyah(pageRange(pageOfAyah(first.start)).end) : 1;
}

function dayName(index: number, key: string): string {
  if (index === 0) return 'Today';
  if (index === 1) return 'Tomorrow';
  return WEEKDAYS[weekdayOf(key)];
}

function TaskRow({ task, day, today }: { task: Task; day: string; today: boolean }) {
  const tone = kindHue[task.kind];
  const minutes = task.minutes ? minutesWord(task.minutes) : null;
  const action = task.done ? 'Done. Open in history' : today ? 'Recite now' : `Open juz ${juzOfTask(task)}`;
  const open = () => {
    feel.select();
    if (task.done) router.push({ pathname: '/history', params: { day } });
    else if (today) router.push({ pathname: '/recite', params: { task: task.id } });
    else router.push({ pathname: '/juz/[juz]', params: { juz: String(juzOfTask(task)) } });
  };
  return (
    <PressScale
      accessibilityRole="button"
      accessibilityLabel={`${task.title}. ${task.subtitle}.${minutes ? ` ${minutes}.` : ''} ${action}`}
      onPress={open}
      style={styles.row}>
      <View style={[styles.dot, { backgroundColor: hue[tone].base }, task.done && styles.doneDot]}>
        {task.done ? <SymbolView name="checkmark" size={9} weight="bold" tintColor={hue[tone].ink} /> : null}
      </View>
      <View style={styles.rowText}>
        <Txt variant="label" tone={task.done ? 'muted' : tone}>
          {task.title}
        </Txt>
        <Txt variant="caption">{task.subtitle}</Txt>
      </View>
      <Txt variant="caption" tone={task.done ? tone : 'muted'}>
        {task.done ? 'Done' : minutes}
      </Txt>
      <SymbolView name="arrow.right" size={15} weight="light" tintColor={color.muted} />
    </PressScale>
  );
}

function DayPanel({ day, index }: { day: ForecastDay; index: number }) {
  const name = dayName(index, day.day);
  const date = dateWord(noonOf(day.day));
  return (
    <Panel style={styles.panel}>
      <View style={styles.dayHead}>
        <View style={styles.rowText}>
          <Txt variant="title" accessibilityRole="header">
            {name}
          </Txt>
          <Txt variant="caption">{date}</Txt>
        </View>
        {day.tasks.length > 0 ? <Txt variant="label">About {minutesWord(day.minutes)}</Txt> : null}
      </View>
      {day.rest ? (
        <Txt variant="body" tone="muted">
          A rest day. Nothing to recite, and your streak is safe.
        </Txt>
      ) : day.tasks.length === 0 ? (
        <Txt variant="body" tone="muted">
          Nothing planned.
        </Txt>
      ) : (
        <View>
          {day.tasks.map((task) => (
            <TaskRow key={task.id} task={task} day={day.day} today={index === 0} />
          ))}
        </View>
      )}
    </Panel>
  );
}

function StretchRow({ title, line, tone, juz }: { title: string; line: string; tone: keyof typeof hue; juz: number }) {
  return (
    <PressScale
      accessibilityRole="button"
      accessibilityLabel={`${title}. ${line} Open juz ${juz}`}
      onPress={() => {
        feel.select();
        router.push({ pathname: '/juz/[juz]', params: { juz: String(juz) } });
      }}
      style={styles.row}>
      <View style={[styles.dot, { backgroundColor: hue[tone].base }]} />
      <View style={styles.rowText}>
        <Txt variant="label">{title}</Txt>
        <Txt variant="caption">{line}</Txt>
      </View>
      <SymbolView name="arrow.right" size={15} weight="light" tintColor={color.muted} />
    </PressScale>
  );
}

/** The week ahead: what each day asks for, what needs attention, and what is resting well. */
export default function WeekScreen() {
  const { snapshot, settings, now, plan } = useStore();
  const days = useMemo(() => forecast(snapshot, settings, now, plan), [snapshot, settings, now, plan]);
  const weak = useMemo(() => weakSpots(snapshot, now, SHOWN), [snapshot, now]);
  const resting = useMemo(() => restingWell(snapshot, settings, now, SHOWN), [snapshot, settings, now]);

  return (
    <SafeAreaView style={styles.screen}>
      <View style={styles.nav}>
        <IconButton symbol="xmark" label="Close" onPress={() => router.back()} />
      </View>
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <View style={styles.head}>
          <Txt variant="display" accessibilityRole="header">
            The week ahead
          </Txt>
          <Txt variant="caption">
            Later days assume each day before goes to plan, and that each review goes one step better: forgotten pages come back shaky, shaky ones solid. If a day goes differently, the days after it change.
          </Txt>
        </View>

        {days.map((day, index) => (
          <DayPanel key={day.day} day={day} index={index} />
        ))}

        <Panel style={styles.panel}>
          <View>
            <Txt variant="title" accessibilityRole="header">
              Needs attention
            </Txt>
            <Txt variant="caption">The weakest of what you know, weakest first.</Txt>
          </View>
          {weak.length === 0 ? (
            <Txt variant="body" tone="muted">
              Nothing is slipping. Everything you know is solid.
            </Txt>
          ) : (
            <View>
              {weak.map((spot) => (
                <StretchRow
                  key={`${spot.surah}-${spot.from}`}
                  title={spot.name}
                  line={`${pagesWord(spot.from, spot.to)}. ${CONFIDENCE_WORD[spot.confidence]}.`}
                  tone={ratingHue[spot.confidence]}
                  juz={spot.juz}
                />
              ))}
            </View>
          )}
        </Panel>

        <Panel style={styles.panel}>
          <View>
            <Txt variant="title" accessibilityRole="header">
              Resting well
            </Txt>
            <Txt variant="caption">Pages that held solid after days away. They come back every few weeks.</Txt>
          </View>
          {resting.length === 0 ? (
            <Txt variant="body" tone="muted">
              Nothing yet. A page rests longer once it holds solid after five days away, and longer still after two weeks away.
            </Txt>
          ) : (
            <View>
              {resting.map((stretch) => (
                <StretchRow
                  key={`${stretch.surah}-${stretch.from}`}
                  title={stretch.name}
                  line={`${pagesWord(stretch.from, stretch.to)}. ${TIER_WORD[stretch.tier]}. Back on ${dateWord(stretch.dueAt)}.`}
                  tone="emerald"
                  juz={stretch.juz}
                />
              ))}
            </View>
          )}
        </Panel>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.canvas },
  nav: { height: 52, paddingHorizontal: margin.screen, justifyContent: 'center', alignItems: 'flex-start' },
  content: { paddingBottom: space.xxl, gap: space.s },
  head: { paddingHorizontal: margin.screen, gap: space.xs, marginBottom: space.l },
  panel: { marginHorizontal: margin.panel, gap: space.m },
  dayHead: { flexDirection: 'row', alignItems: 'flex-start', gap: space.m },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.m,
    minHeight: 56,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: color.hairline,
  },
  rowText: { flex: 1, gap: 2 },
  dot: { width: 14, height: 14, borderRadius: 7, alignItems: 'center', justifyContent: 'center' },
  doneDot: { opacity: 0.8 },
});
