import { router } from '@/lib/router';
import { type ComponentRef, useMemo, useRef, useState } from 'react';
import { type NativeScrollEvent, type NativeSyntheticEvent, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { juzOfAyah } from '@/data/quran';
import { workloadLine } from '@/lib/estimate-words';
import { type ForecastDay, forecast, restingWell, weakSpots } from '@/lib/forecast';
import { weekGoalLines } from '@/lib/goal-words';
import { goalsServed, goalTitle } from '@/lib/goals';
import { amountWord, linesOf, type ReadingDay, readingAhead, readTitle } from '@/lib/khatm';
import { reviewOutlook, type Task } from '@/lib/plan';
import { WEEKDAY_NAMES } from '@/lib/shown';
import { weekdayOf } from '@/lib/strength';
import { dayName, hifzMinutesOf, readOf, weekLoad, workloadNotes, type WorkNote } from '@/lib/week-words';
import { useStore } from '@/state/store';
import { Art } from '@/ui/art';
import { Button, NavBar } from '@/ui/core';
import { GroupedList, LEADING, ListRow } from '@/ui/list';
import { dateWord, rangeWord } from '@/ui/outlook';
import { ProgressBar, SectionHeader } from '@/ui/stats';
import { announce } from '@/ui/states';
import { lookOf, mainTitle, READING } from '@/ui/task-look';
import { color, hue, margin, radius, ratingHue, space, useLines } from '@/ui/tokens';
import { Txt } from '@/ui/type';
import { WeekChart, WeekLegend } from '@/ui/week-chart';

const CONFIDENCE_WORD = { solid: 'Solid', shaky: 'Shaky', weak: 'Slipping' } as const;
const SHOWN = 5;
/** The months chart's height. */
const MONTH_CHART = 64;
/** Scrolled this far, the bar takes the page's title. */
const TITLE_AT = 56;

const noonOf = (key: string) => {
  const [year, month, day] = key.split('-').map(Number);
  return new Date(year, month - 1, day, 12).getTime();
};
const juzOfTask = (task: Task) => (task.ranges[0] ? juzOfAyah(task.ranges[0].start) : 1);
/** "2 Dec": a day's date. */
const shortDate = (key: string) => new Date(noonOf(key)).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
/** "Wednesday, 2 Dec". */
const longDay = (key: string) => new Date(noonOf(key)).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'short' });

/**
 * The week ahead (owner's redesign, 2026-12-02): a planning page, where Weekly insights looks back.
 * - The forecast's dates and the average estimated minutes a day for memorizing and review, beside the minutes set,
 *   reading said apart (the minutes set are without it, so reading never makes a day "over").
 * - The seven days as bars of minutes in the kinds' colours, each with its weekday and date; a tap chooses a day.
 * - The chosen day: its planned minutes (today: what is left, and how much of the plan is done), its work as rows
 *   with the kinds' own art, today's finished work folded away; later days are projections and say so.
 * - What to plan around, only when there is something (lib/week-words `workloadNotes`): days over the minutes set
 *   and what most of them is, a day that stands out, rescue, new lines that serve a goal, dated goals this week,
 *   review in the months ahead; each with what it opens. Nothing here changes the plan.
 * - Needs attention and Resting well: what the plan is watching and what comes back when.
 */
export default function WeekScreen() {
  const { snapshot, settings, now, plan, agenda, khatm, readSpeed, goals } = useStore();
  const days = useMemo(() => forecast(snapshot, settings, now, plan, 7, agenda), [snapshot, settings, now, plan, agenda]);
  // Each day's reading for the khatm going, beside the hifz plan (lib/khatm): the same minutes as Today's card.
  const reads = useMemo(() => (days.length ? readingAhead(khatm, days[0].day, settings.days, readSpeed, days.length) : []), [khatm, days, settings.days, readSpeed]);
  const hifz = settings.hifz !== false;
  const budget = settings.minutes;
  const load = useMemo(() => weekLoad(days, reads, budget), [days, reads, budget]);
  // The goals each day's new lines serve (lib/goals goalsServed: the reciter's own dated goals), for the rows and the notes.
  const servedBy = useMemo(() => days.map((d) => d.tasks.map((t) => (t.done ? [] : goalsServed(agenda.goals, t).map((g) => goalTitle(g.target))))), [days, agenda.goals]);
  const notes = useMemo(() => (hifz ? workloadNotes(days, reads, budget, servedBy.map((d) => d.flat())) : []), [hifz, days, reads, budget, servedBy]);
  const goalLines = useMemo(() => (hifz ? weekGoalLines(goals, days.map((d, i) => ({ day: d.day, name: i === 0 ? 'today' : i === 1 ? 'tomorrow' : WEEKDAY_NAMES[weekdayOf(d.day)] }))) : []), [hifz, goals, days]);
  const weak = useMemo(() => (hifz ? weakSpots(snapshot, now, SHOWN) : []), [hifz, snapshot, now]);
  const resting = useMemo(() => (hifz ? restingWell(snapshot, settings, now, SHOWN, agenda) : []), [hifz, snapshot, settings, now, agenda]);
  const [chosen, setChosen] = useState(0);
  const lines = useLines();
  const [titled, setTitled] = useState(false);
  const scroller = useRef<ComponentRef<typeof ScrollView>>(null);
  const onScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const past = e.nativeEvent.contentOffset.y > TITLE_AT;
    if (past !== titled) setTitled(past);
  };
  if (!days.length) {
    return (
      <SafeAreaView style={styles.screen}>
        <NavBar title="Week ahead" onBack={() => router.back()} />
        <Txt variant="body" tone="muted" center style={styles.emptyPage}>
          Nothing planned this week.
        </Txt>
      </SafeAreaView>
    );
  }
  const day = days[chosen];
  const range = `${shortDate(days[0].day)} to ${shortDate(days[days.length - 1].day)}`;
  const average = load.average !== null ? Math.max(1, Math.round(load.average)) : null;
  const reading = load.reading !== null ? Math.max(1, Math.round(load.reading)) : null;

  return (
    <SafeAreaView style={styles.screen}>
      <NavBar title={titled ? 'Week ahead' : undefined} onBack={() => router.back()} />
      <ScrollView ref={scroller} contentContainerStyle={styles.content} showsVerticalScrollIndicator={false} scrollEventThrottle={32} onScroll={onScroll}>
        <View style={styles.head} accessible accessibilityRole="header" accessibilityLabel={`Week ahead, ${range}`}>
          <Txt variant="display">Week ahead</Txt>
          <Txt variant="caption">{range}</Txt>
        </View>

        {/* The overview: the week's average against the minutes set, reading apart. */}
        <View style={styles.overview} accessible accessibilityLabel={overviewSpoken(hifz, average, budget, reading)}>
          {hifz ? (
            <>
              <Txt variant="title">{average !== null ? `About ${average} min a day` : 'Nothing planned'}</Txt>
              <Txt variant="caption">{`Estimated for memorizing and review. Your plan is ${budget} min a day.`}</Txt>
              {reading !== null ? <Txt variant="caption" style={{ color: hue.violet.text }}>{`Reading adds about ${reading} min, outside your ${budget} min.`}</Txt> : null}
            </>
          ) : (
            <Txt variant="title">{reading !== null ? `About ${reading} min of reading a day` : 'No reading planned'}</Txt>
          )}
        </View>

        <View style={[styles.chart, { borderColor: lines.hairline }]}>
          {/* The bars in layers, one per kind of work in its colour, and the key to them (ui/week-chart, shared with Today). */}
          <WeekChart
            days={days}
            reads={reads}
            chosen={chosen}
            dated
            budget={hifz ? budget : undefined}
            onChoose={(i) => {
              setChosen(i);
              announce(`${longDay(days[i].day)} chosen`);
            }}
          />
          <WeekLegend days={days} reads={reads} budget={hifz ? budget : undefined} />
        </View>

        <DayDetail day={day} index={chosen} read={readOf(reads, chosen)} served={servedBy[chosen]} />

        {notes.length || goalLines.length ? <PlanAround notes={notes} goalLines={goalLines} /> : null}

        {hifz ? <Workload /> : null}

        {weak.length ? (
          <View style={styles.section}>
            <SectionHeader title="Needs attention" />
            <GroupedList>
              {weak.map((spot) => (
                <ListRow
                  key={`${spot.surah}-${spot.first}`}
                  title={rangeWord(spot.range)}
                  detail={CONFIDENCE_WORD[spot.confidence]}
                  symbol="circle.fill"
                  symbolTone={ratingHue[spot.confidence]}
                  spoken={`${rangeWord(spot.range)}, ${CONFIDENCE_WORD[spot.confidence]}`}
                  accessibilityHint={`Opens Juz ${spot.juz}`}
                  onPress={() => router.push({ pathname: '/juz/[juz]', params: { juz: String(spot.juz) } })}
                />
              ))}
            </GroupedList>
          </View>
        ) : null}

        {resting.length ? (
          <View style={styles.section}>
            <SectionHeader title="Resting well" />
            <GroupedList>
              {resting.map((stretch) => (
                <ListRow
                  key={`${stretch.surah}-${stretch.first}`}
                  title={rangeWord(stretch.range)}
                  detail={`Back ${dateWord(stretch.dueAt)}`}
                  accessibilityHint={`Opens Juz ${stretch.juz}`}
                  onPress={() => router.push({ pathname: '/juz/[juz]', params: { juz: String(stretch.juz) } })}
                />
              ))}
            </GroupedList>
          </View>
        ) : null}

        <Txt variant="caption" center>
          Later days are estimates. They change with how your recitations go.
        </Txt>
      </ScrollView>
    </SafeAreaView>
  );
}

function overviewSpoken(hifz: boolean, average: number | null, budget: number, reading: number | null): string {
  if (!hifz) return reading !== null ? `About ${reading} minutes of reading a day` : 'No reading planned';
  return [average !== null ? `About ${average} minutes a day estimated for memorizing and review` : 'Nothing planned', `Your plan is ${budget} minutes a day`, reading !== null ? `Reading adds about ${reading} minutes, outside your ${budget}` : null].filter(Boolean).join('. ');
}

/**
 * The chosen day: its date and planned minutes (today: minutes left and how much of the plan is done, a bar of it),
 * then its work as rows with each kind's own art; today's finished work folds away under Completed. Later days are
 * a projection and say so.
 */
function DayDetail({ day, index, read, served }: { day: ForecastDay; index: number; read: ReadingDay | null; served: readonly (readonly string[])[] }) {
  const [showDone, setShowDone] = useState(false);
  const today = index === 0;
  const own = day.tasks.filter((t) => !t.extra);
  const done = today ? day.tasks.filter((t) => t.done) : [];
  const pending = day.tasks.map((t, k) => ({ t, k })).filter(({ t }) => !t.done);
  const planned = Math.round(hifzMinutesOf(day) + (read?.minutes ?? 0));
  const left = Math.round(own.filter((t) => !t.done).reduce((s, t) => s + Math.max(0, t.minutes ?? 0), 0) + (today ? (read?.minutes ?? 0) : 0));
  const ownDone = own.filter((t) => t.done).length;
  const title = `${dayName(index, day.day)}${index > 1 ? '' : `, ${longDay(day.day).split(', ').slice(1).join(', ')}`}`;
  const empty = (day.rest || own.length === 0) && !read;
  const lead = empty ? (day.rest ? 'Rest day' : day.lighter ? 'Lighter day, nothing due' : 'Nothing planned') : today ? (left > 0 ? `${planned} min planned, ${left} min left` : `${planned} min planned, all done`) : `About ${planned} min${day.lighter ? ', a lighter day' : ''}`;
  return (
    <View style={styles.section}>
      <View style={styles.dayHead} accessible accessibilityRole="header" accessibilityLabel={`${dayName(index, day.day)}, ${longDay(day.day)}. ${lead}`}>
        <Txt variant="title">{index > 1 ? longDay(day.day) : title}</Txt>
        <Txt variant="caption">{lead}</Txt>
        {today && own.length > 0 ? <ProgressBar value={own.length ? ownDone / own.length : 0} tone="emerald" /> : null}
      </View>
      {empty && !done.length ? null : (
        <>
          {pending.length || read ? (
            <GroupedList led>
              {pending.map(({ t, k }) => (
                <TaskRow key={t.id} task={t} day={day.day} today={today} goals={served[k] ?? []} />
              ))}
              {read ? <ReadRow read={read} today={today} /> : null}
            </GroupedList>
          ) : null}
          {done.length ? (
            <GroupedList quiet led>
              <ListRow title="Completed" detail={String(done.length)} expanded={showDone} onPress={() => setShowDone(!showDone)} />
              {showDone ? done.map((t) => <TaskRow key={t.id} task={t} day={day.day} today goals={[]} />) : null}
            </GroupedList>
          ) : null}
          {!today && !empty ? <Txt variant="caption">A projection: it moves with how today and the days before go.</Txt> : null}
        </>
      )}
    </View>
  );
}

/** A task as a row: its kind's art, the stretch, its size and estimated minutes, the goal it serves. */
function TaskRow({ task, day, today, goals }: { task: Task; day: string; today: boolean; goals: readonly string[] }) {
  const look = lookOf(task);
  const minutes = Math.max(1, Math.round(task.minutes ?? 0));
  const facts = [look.label, task.subtitle || null, task.done ? null : today ? `${minutes} min` : `about ${minutes} min`].filter(Boolean).join(' · ');
  const goal = goals.length ? `For ${goals.slice(0, 2).join(' and ')}` : null;
  return (
    <ListRow
      strong
      quiet={task.done}
      leading={<Art name={look.art} size={LEADING} style={task.done ? styles.faded : undefined} />}
      title={mainTitle(task)}
      subtitle={goal ? `${facts}\n${goal}` : facts}
      trailing={task.done ? <Txt variant="caption" tone="emerald">Done</Txt> : undefined}
      spoken={`${look.label}: ${mainTitle(task)}${task.subtitle ? `, ${task.subtitle}` : ''}${task.done ? ', done' : `, ${today ? '' : 'about '}${minutes} ${minutes === 1 ? 'minute' : 'minutes'}`}${goal ? `, ${goal}` : ''}`}
      accessibilityHint={task.done ? 'Opens this day in History' : today ? 'Starts this task' : `Opens Juz ${juzOfTask(task)}`}
      onPress={() => {
        if (task.done) router.push({ pathname: '/history', params: { day } });
        else if (today) router.push({ pathname: '/recite', params: { task: task.id } });
        else router.push({ pathname: '/juz/[juz]', params: { juz: String(juzOfTask(task)) } });
      }}
    />
  );
}

/** A day's reading for the khatm: how far, about how much, its minutes. Today's opens the reading; later days the khatm. */
function ReadRow({ read, today }: { read: ReadingDay; today: boolean }) {
  const range = read.range!;
  const minutes = Math.max(1, Math.round(read.minutes));
  const amount = amountWord(linesOf(range.start, range.end));
  return (
    <ListRow
      strong
      leading={<Art name={READING.art} size={LEADING} />}
      title={readTitle(range)}
      subtitle={`${READING.label} · about ${amount} · ${today ? '' : 'about '}${minutes} min`}
      spoken={`${READING.label}: ${readTitle(range)}, about ${amount}, ${minutes} ${minutes === 1 ? 'minute' : 'minutes'}`}
      accessibilityHint={today ? 'Starts the reading' : 'Opens your khatm'}
      onPress={() => router.push(today ? '/read' : '/khatm')}
    />
  );
}

/** What to plan around: the notes the forecast supports, each opening what it is about, and dated goals this week. */
function PlanAround({ notes, goalLines }: { notes: readonly WorkNote[]; goalLines: readonly string[] }) {
  const open = (n: WorkNote) => (n.opens === 'minutes' ? () => router.push('/plan') : n.opens === 'goals' ? () => router.push('/goals') : undefined);
  return (
    <View style={styles.section}>
      <SectionHeader title="Plan around" />
      <GroupedList>
        {notes.map((n) => (
          <ListRow
            key={n.key}
            title={n.text}
            symbol={n.key === 'goals' ? 'target' : n.key === 'rescue' ? 'lifepreserver' : n.key === 'heavy' ? 'chart.bar' : 'clock'}
            symbolTone={n.tone}
            accessibilityHint={n.opens === 'minutes' ? 'Opens your plan, where the minutes are set' : n.opens === 'goals' ? 'Opens your goals' : undefined}
            onPress={open(n)}
          />
        ))}
        {goalLines.map((line) => (
          <ListRow key={line} title={line} symbol="flag" symbolTone="gold" accessibilityHint="Opens your goals" onPress={() => router.push('/goals')} />
        ))}
      </GroupedList>
    </View>
  );
}

/**
 * Review in the months ahead (lib/plan `reviewOutlook`): whether review alone stays inside the day's minutes as more
 * is memorized, month by month against the minutes, and Your plan (minutes, pace, focus, order).
 */
function Workload() {
  const { snapshot, settings, now, agenda } = useStore();
  const outlook = useMemo(() => reviewOutlook(snapshot, settings, now, agenda), [snapshot, settings, now, agenda]);
  const line = workloadLine(outlook, settings.minutes, now);
  // Every fourth week: about a month a bar, a year at most.
  const months = outlook.weeks.filter((_, i) => i % 4 === 0).slice(0, 13);
  const top = Math.max(settings.minutes * 1.25, ...months);
  const strained = outlook.strainWeek !== null;
  const lines = useLines();
  return (
    <View style={styles.section}>
      <SectionHeader title="Review in the months ahead" />
      <View style={[styles.surface, { borderColor: lines.hairline }]}>
        <Txt variant="body" style={strained ? { color: hue.coral.text } : undefined}>
          {line ?? 'Review stays as it is today while nothing new is learned.'}
        </Txt>
        {months.length > 1 ? (
          <View style={styles.monthChart} accessible accessibilityLabel={`Review minutes a day, month by month: ${months.map((m) => Math.round(m)).join(', ')}. Your plan is ${settings.minutes} minutes.`}>
            <View style={[styles.budgetLine, { bottom: (settings.minutes / top) * MONTH_CHART }]} />
            {months.map((m, i) => (
              <View key={i} style={[styles.monthBar, { height: Math.max(3, (m / top) * MONTH_CHART), backgroundColor: m > settings.minutes + 0.5 ? hue.coral.base : hue.blue.base }]} />
            ))}
          </View>
        ) : null}
        {months.length > 1 ? <Txt variant="caption">{`Review a day, month by month. The line is your ${settings.minutes} min.`}</Txt> : null}
        <Button label="Your plan" kind="outline" small onPress={() => router.push('/plan')} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.canvas },
  content: { paddingHorizontal: margin.screen, paddingBottom: space.xxxl, gap: space.xl },
  head: { gap: space.xxs },
  overview: { gap: space.xxs },
  // Raised on the canvas always with a hairline (raised is the canvas's own white in light: design audit Q-047).
  chart: { backgroundColor: color.raised, borderRadius: radius.soft, borderCurve: 'continuous', borderWidth: StyleSheet.hairlineWidth, padding: space.l, gap: space.m },
  section: { gap: space.m },
  dayHead: { gap: space.xs },
  surface: { backgroundColor: color.raised, borderRadius: radius.soft, borderCurve: 'continuous', borderWidth: StyleSheet.hairlineWidth, padding: space.l, gap: space.m },
  monthChart: { height: MONTH_CHART, flexDirection: 'row', alignItems: 'flex-end', gap: space.xs },
  monthBar: { flex: 1, borderTopLeftRadius: space.xxs, borderTopRightRadius: space.xxs },
  budgetLine: { position: 'absolute', left: 0, right: 0, height: StyleSheet.hairlineWidth, backgroundColor: color.muted },
  faded: { opacity: 0.5 },
  emptyPage: { padding: space.xl },
});
