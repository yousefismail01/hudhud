import { router } from '@/lib/router';
import { SymbolView } from 'expo-symbols';
import { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { juzOfAyah } from '@/data/quran';
import { workloadLine } from '@/lib/estimate-words';
import { type ForecastDay, forecast, restingWell, weakSpots } from '@/lib/forecast';
import { amountWord, linesOf, type ReadingDay, readingAhead, readTitle } from '@/lib/khatm';
import { reviewOutlook, type Task } from '@/lib/plan';
import { weekdayOf } from '@/lib/strength';
import { useStore } from '@/state/store';
import { Art } from '@/ui/art';
import { SectionIcon } from '@/ui/catalogue-art';
import { Button, feel, IconButton, NavBar } from '@/ui/core';
import { dateWord, rangeWord } from '@/ui/outlook';
import { Sheet } from '@/ui/sheet';
import { lookOf, mainTitle, marksOf, READING, thenLine } from '@/ui/task-look';
import { color, hue, margin, radius, ratingHue, readHue, space } from '@/ui/tokens';
import { Txt } from '@/ui/type';
import { useShortWhy } from '@/ui/why-sheet';

const LETTERS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const CONFIDENCE_WORD = { solid: 'Solid', shaky: 'Shaky', weak: 'Slipping' } as const;
const SHOWN = 5;
/** The workload chart's height. */
const MONTH_CHART = 72;

const noonOf = (key: string) => {
  const [year, month, day] = key.split('-').map(Number);
  return new Date(year, month - 1, day, 12).getTime();
};
const juzOfTask = (task: Task) => (task.ranges[0] ? juzOfAyah(task.ranges[0].start) : 1);
const dayName = (index: number, key: string) => (index === 0 ? 'Today' : index === 1 ? 'Tomorrow' : WEEKDAYS[weekdayOf(key)]);

/**
 * The week ahead, from the reference's parts: a row of seven days as bars of
 * minutes (its bar chart, #76, on its week row, #108), the chosen day's work
 * as list cards with their art (#26), then what needs attention and what is
 * resting. How later days are worked out sits behind the ⓘ.
 */
export default function WeekScreen() {
  const { snapshot, settings, now, plan, agenda, khatm, readSpeed } = useStore();
  const days = useMemo(() => forecast(snapshot, settings, now, plan, 7, agenda), [snapshot, settings, now, plan, agenda]);
  // Each day's reading for the khatm going, beside the hifz plan (lib/khatm).
  const reads = useMemo(() => (days.length ? readingAhead(khatm, days[0].day, settings.days, readSpeed, days.length) : []), [khatm, days, settings.days, readSpeed]);
  const hifz = settings.hifz !== false;
  const weak = useMemo(() => weakSpots(snapshot, now, SHOWN), [snapshot, now]);
  const resting = useMemo(() => restingWell(snapshot, settings, now, SHOWN, agenda), [snapshot, settings, now, agenda]);
  const [chosen, setChosen] = useState(0);
  const [info, setInfo] = useState(false);
  const day = days[chosen];
  const readOf = (i: number): ReadingDay | null => (reads[i]?.range ? reads[i] : null);
  const total = (i: number) => days[i].minutes + (readOf(i)?.minutes ?? 0);
  const top = Math.max(15, ...days.map((_, i) => total(i)));

  return (
    <SafeAreaView style={styles.screen}>
      <NavBar title="Week ahead" onBack={() => router.back()} right={<IconButton symbol="info.circle" label="How later days are planned" onPress={() => setInfo(true)} />} />
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <View style={styles.card}>
          <View style={styles.bars} accessibilityRole="tablist">
            {days.map((d, i) => {
              const on = i === chosen;
              const read = readOf(i);
              const minutes = total(i);
              const h = d.rest || (d.tasks.length === 0 && !read) ? 0 : Math.max(8, (minutes / top) * 110);
              // The bar in layers, one per kind of work in its colour (old, recent, new, rescue), reading on top.
              const layers = stackOf(d, read);
              return (
                <Pressable
                  key={d.day}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: on }}
                  accessibilityLabel={`${dayName(i, d.day)}, ${d.rest ? 'rest day' : `${Math.round(minutes)} minutes`}${d.lighter && !d.rest ? ', lighter day' : ''}`}
                  onPress={() => {
                    feel.select();
                    setChosen(i);
                  }}
                  style={({ pressed }) => [styles.barCol, pressed && { opacity: 0.6 }]}>
                  <Txt variant="caption" style={[styles.barValue, on && { color: color.text }]}>
                    {d.rest ? '' : `${Math.round(minutes)}`}
                  </Txt>
                  <View style={styles.barTrack}>
                    {h ? (
                      <View style={[styles.bar, { height: h }, !on && styles.barOff]}>
                        {layers.map((layer) => (
                          <View key={layer.key} style={{ height: minutes > 0 ? (h * layer.minutes) / minutes : 0, backgroundColor: hue[layer.tone].base }} />
                        ))}
                      </View>
                    ) : (
                      <View style={styles.restDash} />
                    )}
                  </View>
                  <View style={[styles.letter, on && styles.letterOn]}>
                    <Txt variant="label" style={[styles.letterText, on && { color: hue.emerald.ink }]}>
                      {LETTERS[weekdayOf(d.day)]}
                    </Txt>
                  </View>
                </Pressable>
              );
            })}
          </View>
          {/* The key to the layers: only the kinds this week has. */}
          <View style={styles.legend}>
            {legendOf(days, reads).map((l) => (
              <View key={l.key} style={styles.legendItem}>
                <View style={[styles.legendDot, { backgroundColor: hue[l.tone].base }]} />
                <Txt variant="caption">{l.label}</Txt>
              </View>
            ))}
          </View>
        </View>

        <View style={styles.dayHead}>
          <Txt variant="title" accessibilityRole="header">
            {dayName(chosen, day.day)}
            {day.rest && !readOf(chosen) ? '' : ` · ${Math.round(total(chosen))} min`}
          </Txt>
          {/* A lighter day (lib/pause) says so: its plan is smaller by the reciter's own choice. */}
          <Txt variant="caption">{day.lighter && !day.rest ? `${dateWord(noonOf(day.day))} · Lighter day` : dateWord(noonOf(day.day))}</Txt>
        </View>
        <DayList day={day} today={chosen === 0} read={readOf(chosen)} />

        {hifz ? <Workload /> : null}

        {hifz ? (
        <>
        <Section title="Needs attention" icon="history">
          {weak.length === 0 ? (
            <Txt variant="body" tone="muted" style={styles.emptyLine}>
              Nothing is slipping.
            </Txt>
          ) : (
            weak.map((spot) => (
              <StretchRow
                key={`${spot.surah}-${spot.first}`}
                title={rangeWord(spot.range)}
                word={CONFIDENCE_WORD[spot.confidence]}
                tone={ratingHue[spot.confidence]}
                juz={spot.juz}
              />
            ))
          )}
        </Section>

        <Section title="Resting well" icon="week">
          {resting.length === 0 ? (
            <Txt variant="body" tone="muted" style={styles.emptyLine}>
              Nothing resting yet.
            </Txt>
          ) : (
            resting.map((stretch) => (
              <StretchRow key={`${stretch.surah}-${stretch.first}`} title={rangeWord(stretch.range)} word={`Back ${dateWord(stretch.dueAt)}`} tone="emerald" juz={stretch.juz} />
            ))
          )}
        </Section>
        </>
        ) : null}
      </ScrollView>

      <Sheet visible={info} title="How later days are planned" message="Later days are a guess. They change as you go." onClose={() => setInfo(false)}>
        <Button label="Got it" onPress={() => setInfo(false)} />
      </Sheet>
    </SafeAreaView>
  );
}

/** Each kind's share of a day: hifz by task kind (relearning as rescue's coral, never new's gold), then reading. */
type Layer = { key: string; label: string; tone: keyof typeof hue; minutes: number };
const LAYERS: { key: string; label: string; tone: keyof typeof hue }[] = [
  { key: 'old', label: 'Old', tone: 'blue' },
  { key: 'recent', label: 'Recent', tone: 'emerald' },
  { key: 'new', label: 'New', tone: 'gold' },
  { key: 'rescue', label: 'Repair', tone: 'coral' },
  { key: 'read', label: 'Reading', tone: readHue },
];
function stackOf(d: ForecastDay, read: ReadingDay | null): Layer[] {
  const by = new Map<string, number>();
  for (const t of d.tasks) {
    const key = t.kind === 'new' && t.relearn ? 'rescue' : t.kind;
    by.set(key, (by.get(key) ?? 0) + Math.max(0, t.minutes ?? 0));
  }
  if (read) by.set('read', read.minutes);
  // Top of the bar first: reading, then repair, new, recent, old at the foot.
  return [...LAYERS].reverse().filter((l) => (by.get(l.key) ?? 0) > 0).map((l) => ({ ...l, minutes: by.get(l.key)! }));
}
function legendOf(days: ForecastDay[], reads: (ReadingDay | null | undefined)[]): Layer[] {
  const seen = new Set(days.flatMap((d, i) => stackOf(d, reads[i]?.range ? reads[i]! : null).map((l) => l.key)));
  return LAYERS.filter((l) => seen.has(l.key)).map((l) => ({ ...l, minutes: 0 }));
}

/**
 * The workload ahead (lib/plan `reviewOutlook`): whether review alone stays inside the day's minutes as more
 * is memorized, a small chart of it month by month against the minutes, and Manage plan (Your plan: minutes,
 * pace, focus, order). Changes there move review dates, and the line under the button says so.
 */
function Workload() {
  const { snapshot, settings, now, agenda } = useStore();
  const outlook = useMemo(() => reviewOutlook(snapshot, settings, now, agenda), [snapshot, settings, now, agenda]);
  const line = workloadLine(outlook, settings.minutes, now);
  // Every fourth week: about a month a bar, a year at most.
  const months = outlook.weeks.filter((_, i) => i % 4 === 0).slice(0, 13);
  const top = Math.max(settings.minutes * 1.25, ...months);
  return (
    <View style={styles.workload}>
      <Txt variant="label" style={styles.sectionTitle} accessibilityRole="header">
        Workload ahead
      </Txt>
      {line ? <Txt variant="body">{line}</Txt> : <Txt variant="body">Review stays as it is today while nothing new is learned.</Txt>}
      {months.length > 1 ? (
        <View style={styles.monthChart} accessible accessibilityLabel={`Review minutes a day, month by month: ${months.map((m) => Math.round(m)).join(', ')}. Your day is ${settings.minutes} minutes.`}>
          <View style={[styles.budgetLine, { bottom: (settings.minutes / top) * MONTH_CHART }]} />
          {months.map((m, i) => (
            <View key={i} style={[styles.monthBar, { height: Math.max(3, (m / top) * MONTH_CHART), backgroundColor: m > settings.minutes + 0.5 ? hue.coral.base : hue.blue.base }]} />
          ))}
        </View>
      ) : null}
      {months.length > 1 ? (
        <Txt variant="caption">Review a day, month by month · the line is your {settings.minutes} min</Txt>
      ) : null}
      <Button label="Manage plan" kind="outline" onPress={() => router.push('/plan')} />
      <Txt variant="caption" center>
        Minutes, pace and focus. Changing them moves review dates.
      </Txt>
    </View>
  );
}

function DayList({ day, today, read }: { day: ForecastDay; today: boolean; read: ReadingDay | null }) {
  if (day.rest && !read) {
    return (
      <View style={styles.empty}>
        <Txt variant="label">Rest day</Txt>
      </View>
    );
  }
  if (day.tasks.length === 0 && !read) {
    return (
      <View style={styles.empty}>
        <Txt variant="label">{day.lighter ? 'Nothing due' : 'Nothing planned'}</Txt>
      </View>
    );
  }
  return (
    <View style={styles.list}>
      {day.tasks.map((task) => (
        <TaskCard key={task.id} task={task} day={day.day} today={today} />
      ))}
      {read ? <ReadRow read={read} today={today} /> : null}
    </View>
  );
}

/** A day's reading for the khatm: where it goes to, about how much, its minutes. Today's opens the reading; later days the khatm. */
function ReadRow({ read, today }: { read: ReadingDay; today: boolean }) {
  const range = read.range!;
  const minutes = Math.max(1, Math.round(read.minutes));
  const amount = amountWord(linesOf(range.start, range.end));
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${READING.label}: ${readTitle(range)}, about ${amount}, ${minutes} minutes`}
      onPress={() => {
        feel.select();
        router.push(today ? '/read' : '/khatm');
      }}
      style={({ pressed }) => [styles.task, pressed && { backgroundColor: color.surface }]}>
      <Art name={READING.art} size={56} />
      <View style={styles.grow}>
        <Txt variant="micro" style={{ color: hue[readHue].text }}>
          {READING.label}
        </Txt>
        <Txt variant="label" style={styles.taskTitle} numberOfLines={1}>
          {readTitle(range)}
        </Txt>
        <Txt variant="caption" numberOfLines={1}>
          {`About ${amount} · ${minutes} min`}
        </Txt>
      </View>
      <SymbolView accessible={false} name="chevron.right" size={14} weight="semibold" tintColor={color.faint} />
    </Pressable>
  );
}

function TaskCard({ task, day, today }: { task: Task; day: string; today: boolean }) {
  const look = lookOf(task);
  const tone = look.tone;
  const why = useShortWhy(today && !task.done ? task : null);
  const then = thenLine(task);
  const marks = task.done ? [] : marksOf(task).map((m) => m.word);
  const minutes = Math.max(1, Math.round(task.minutes ?? 0));
  const open = () => {
    feel.select();
    if (task.done) router.push({ pathname: '/history', params: { day } });
    else if (today) router.push({ pathname: '/recite', params: { task: task.id } });
    else router.push({ pathname: '/juz/[juz]', params: { juz: String(juzOfTask(task)) } });
  };
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${look.label}: ${mainTitle(task)}${then ? `. ${then}` : ''}, ${minutes} minutes${marks.length ? `, ${marks.join(', ')}` : ''}${task.done ? ', done' : ''}`}
      onPress={open}
      style={({ pressed }) => [styles.task, pressed && { backgroundColor: color.surface }]}>
      <Art name={look.art} size={56} style={task.done ? styles.faded : undefined} />
      <View style={styles.grow}>
        <Txt variant="micro" style={{ color: task.done ? color.muted : hue[tone].text }}>
          {look.label}
        </Txt>
        <Txt variant="label" style={[styles.taskTitle, task.done && { color: color.muted }]} numberOfLines={1}>
          {mainTitle(task)}
        </Txt>
        {then ? (
          <Txt variant="caption" tone="gold" numberOfLines={1}>
            {then}
          </Txt>
        ) : null}
        <Txt variant="caption" numberOfLines={1}>
          {[task.subtitle, `${minutes} min`, ...marks, why].filter(Boolean).join(' · ')}
        </Txt>
      </View>
      {task.done ? <SymbolView accessible={false} name="checkmark.circle.fill" size={22} tintColor={hue[tone].base} /> : <SymbolView accessible={false} name="chevron.right" size={14} weight="semibold" tintColor={color.faint} />}
    </Pressable>
  );
}

function Section({ title, icon, children }: { title: string; icon: 'history' | 'week'; children: React.ReactNode }) {
  return (
    <View style={styles.section}>
      <View style={styles.sectionHead}>
        <SectionIcon name={icon} size={32} />
        <Txt variant="label" style={styles.sectionTitle} accessibilityRole="header">
          {title}
        </Txt>
      </View>
      <View style={styles.sectionCard}>{children}</View>
    </View>
  );
}

function StretchRow({ title, word, tone, juz }: { title: string; word: string; tone: keyof typeof hue; juz: number }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${title}, ${word}. Open juz ${juz}`}
      onPress={() => {
        feel.select();
        router.push({ pathname: '/juz/[juz]', params: { juz: String(juz) } });
      }}
      style={({ pressed }) => [styles.stretch, pressed && { backgroundColor: color.surface }]}>
      <Txt variant="label" style={styles.grow} numberOfLines={1}>
        {title}
      </Txt>
      <View style={[styles.pill, { backgroundColor: hue[tone].wash }]}>
        <Txt variant="caption" style={[styles.pillText, { color: hue[tone].text }]}>
          {word}
        </Txt>
      </View>
      <SymbolView accessible={false} name="chevron.right" size={13} weight="semibold" tintColor={color.faint} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.canvas },
  content: { paddingHorizontal: margin.screen, paddingBottom: space.xxxl, gap: space.l },
  grow: { flex: 1, gap: 2 },
  card: { borderRadius: radius.card, borderWidth: 2, borderBottomWidth: 4, borderColor: color.hairline, padding: space.l, gap: space.s },
  bars: { flexDirection: 'row', justifyContent: 'space-between' },
  barCol: { flex: 1, alignItems: 'center', gap: 6, minHeight: 44 },
  barValue: { fontSize: 12, lineHeight: 15, height: 15 },
  barTrack: { height: 110, justifyContent: 'flex-end', alignItems: 'center' },
  bar: { width: 22, borderTopLeftRadius: 6, borderTopRightRadius: 6, overflow: 'hidden' },
  barOff: { opacity: 0.55 },
  legend: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: space.m },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: space.xs },
  legendDot: { width: 8, height: 8, borderRadius: 4 },
  workload: { gap: space.s, marginTop: space.s, padding: space.l, borderRadius: radius.card, borderWidth: 1, borderColor: color.hairline },
  monthChart: { height: MONTH_CHART, flexDirection: 'row', alignItems: 'flex-end', gap: 4, marginTop: space.s },
  monthBar: { flex: 1, borderTopLeftRadius: 3, borderTopRightRadius: 3 },
  budgetLine: { position: 'absolute', left: 0, right: 0, height: 1, backgroundColor: color.muted, opacity: 0.6 },
  restDash: { width: 14, height: 3, borderRadius: 2, backgroundColor: color.faint, marginBottom: 4 },
  letter: { width: 36, height: 36, borderRadius: 18, borderWidth: 2, borderColor: color.hairline, alignItems: 'center', justifyContent: 'center' },
  letterOn: { backgroundColor: hue.emerald.solid, borderColor: hue.emerald.solid },
  letterText: { fontFamily: 'HankenGrotesk_700Bold', fontSize: 14 },
  dayHead: { gap: 2, marginTop: space.s },
  list: { gap: space.s },
  empty: { alignItems: 'center', paddingVertical: space.xl, borderRadius: radius.card, backgroundColor: color.well },
  task: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.m,
    minHeight: 72,
    padding: space.m,
    borderRadius: radius.tile,
    borderWidth: 2,
    borderBottomWidth: 4,
    borderColor: color.hairline,
  },
  faded: { opacity: 0.5 },
  taskTitle: { fontFamily: 'HankenGrotesk_700Bold', fontSize: 17 },
  section: { gap: space.s, marginTop: space.s },
  sectionHead: { flexDirection: 'row', alignItems: 'center', gap: space.s },
  sectionTitle: { fontFamily: 'HankenGrotesk_700Bold', fontSize: 18 },
  sectionCard: { borderRadius: radius.card, borderWidth: 2, borderColor: color.hairline, overflow: 'hidden' },
  emptyLine: { padding: space.l },
  stretch: { flexDirection: 'row', alignItems: 'center', gap: space.m, minHeight: 56, paddingHorizontal: space.l, borderTopWidth: 1, borderTopColor: color.rule, marginTop: -1 },
  pill: { borderRadius: radius.full, paddingHorizontal: space.m, paddingVertical: 4 },
  pillText: { fontFamily: 'HankenGrotesk_700Bold' },
});
