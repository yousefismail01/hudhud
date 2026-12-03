import { useLocalSearchParams } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { type ComponentRef, useMemo, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { juzOfAyah, pageRange } from '@/data/quran';
import type { LogRow } from '@/lib/db';
import { monthGrid, WEEK_LETTERS, weekDaysOf } from '@/lib/calendar';
import { periodOf, realDay, rowsIn, type Span, stepPeriod } from '@/lib/history';
import {
  type EntryKind,
  entryKind,
  type EntryRating,
  entryRating,
  filterCount,
  filterEntries,
  type HistoryFilter,
  KIND_WORD,
  NO_FILTER,
  placeOfTitle,
  RATING_WORD,
} from '@/lib/history-search';
import { READ_LOG } from '@/lib/khatm';
import { daysShown } from '@/lib/schedule';
import { DELETE_TITLE, DELETION_WORDS } from '@/lib/rewind';
import { router } from '@/lib/router';
import { NO_RECITATION, showsLogSession } from '@/lib/shown';
import { dayKey, shiftDay, weekdayOf } from '@/lib/strength';
import { figure } from '@/lib/week-report';
import { useStore } from '@/state/store';
import { useReducedMotion } from '@/components/motion';
import { Scene } from '@/ui/catalogue-art';
import { CalendarLegend, DayMark, type DayState } from '@/ui/calendar';
import { SegmentedControl } from '@/ui/controls';
import { confirm, tell } from '@/ui/confirm';
import { Button, feel, IconButton, NavBar } from '@/ui/core';
import { SearchField } from '@/ui/fields';
import { announce } from '@/ui/states';
import { GroupedList, KindTile, ListRow, PlainTile } from '@/ui/list';
import { Sheet } from '@/ui/sheet';
import { Figure } from '@/ui/stats';
import { READING_SYMBOL, symbolOf } from '@/ui/task-look';
import { color, hue, type HueName, icon, kindHue, margin, opacity, radius, ratingHue, readHue, space, stroke, useLines } from '@/ui/tokens';
import { face, Txt } from '@/ui/type';

/**
 * History (owner's redesign, 2026-12-02): the record of every session, to find one and look at it. Weekly
 * insights interprets a week (and has the trend and how sessions were rated); History is for the sessions.
 *
 * A title and the add-a-session action; Week, Month or All; the period's dates with previous / next (never past
 * today or before the first session); one surface with the period's calendar (each day's mark, a tap narrows the
 * list to that day and says so, with the way back) and its figures (days active, sessions, Noor: always the whole
 * period, never the day chosen); search and filters (kind, rating, order: lib/history-search, which says what a
 * search finds); then the sessions, newest first, a grouped list a day, each row the stretch recited, its kind
 * and time, and how it went. A row opens the session: its facts, Open in mushaf, its juz, Delete.
 */

const KINDS: EntryKind[] = ['old', 'recent', 'new', 'rescue', 'read'];
const RATINGS: EntryRating[] = ['solid', 'shaky', 'weak', 'unrated'];
const toneOf = (kind: EntryKind): HueName => (kind === 'read' ? readHue : kindHue[kind]);
const symbolOfKind = (logged: string, kind: EntryKind) => (kind === 'read' ? READING_SYMBOL : symbolOf({ kind, relearn: logged === 'relearn' }));
/** A mark beside the word, so how it went never rests on colour alone. */
const RATING_MARK = { solid: 'checkmark.circle.fill', shaky: 'minus.circle.fill', weak: 'xmark.circle.fill' } as const;
/** How many entries are drawn at first, and added with each "Show more" (years of entries are never mounted at once). */
const LIST_STEP = 80;
/** Above this text size a row's trailing pieces go under its words, and the tools stack (as Today's `STACK_SCALE`). */
const STACK_SCALE = 1.3;

const SPANS: { value: Span; label: string }[] = [
  { value: 'week', label: 'Week' },
  { value: 'month', label: 'Month' },
  { value: 'all', label: 'All' },
];

const dateOf = (key: string) => new Date(Number(key.slice(0, 4)), Number(key.slice(5, 7)) - 1, Number(key.slice(8)), 12);
const longDay = (key: string) => dateOf(key).toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' });
const longDayYear = (key: string) => dateOf(key).toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
const timeOf = (at: number) => new Date(at).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });

/** A day of the calendar, as the shared mark draws it (ui/calendar): a lighter day is a rest day, a past planned day with nothing is "No recitation". */
type CalendarDay = 'recited' | 'frozen' | 'future' | 'lighter' | 'rest' | 'missed' | 'open' | 'before' | 'untracked' | 'travel';
const MARK_OF: Record<CalendarDay, DayState> = { recited: 'recited', frozen: 'frozen', future: 'future', lighter: 'rest', rest: 'rest', missed: 'none', open: 'open', before: 'before', untracked: 'untracked', travel: 'travel' };
const DAY_SAID: Record<CalendarDay, string> = { recited: 'recited', frozen: 'streak kept by a freeze', future: 'ahead', lighter: 'lighter day', rest: 'rest day', missed: NO_RECITATION.toLowerCase(), open: 'nothing yet', before: 'before your first session', untracked: 'set days not tracked yet', travel: 'passed over by a time zone change' };

export default function HistoryScreen() {
  const lines = useLines();
  const { width, fontScale } = useWindowDimensions();
  const { log, now, settings, frozenDays, pausedDays, deleteEntry, deletionOf, schedule, travel } = useStore();
  const travelDays = useMemo(() => new Set(travel), [travel]);
  const { day: rawDay, week: rawWeek, entry: entryParam, kind: kindParam, q: queryParam, sheet: sheetParam } = useLocalSearchParams<{ day?: string; week?: string; entry?: string; kind?: string; q?: string; sheet?: string }>();
  const today = dayKey(now);
  // A week first: its calendar is one line, so the sessions are in view at once (a month's grid is a tap away).
  const [span, setSpan] = useState<Span>('week');
  const [anchor, setAnchor] = useState(today);
  const [day, setDay] = useState<string | undefined>(undefined);
  // `q` and `sheet=filter` (development only, /dev/entries): a search typed and the filter sheet open, to be seen without typing.
  const [query, setQuery] = useState(() => (__DEV__ && queryParam ? queryParam : ''));
  const [filter, setFilter] = useState<HistoryFilter>(NO_FILTER);
  const [filtering, setFiltering] = useState(() => __DEV__ && sheetParam === 'filter');
  // `entry` (development only, /dev/entries): the newest entry's sheet open, to be seen without tapping.
  // Only a real calendar day is followed; anything else in the link is ignored.
  const dayParam = realDay(rawDay);
  const weekParam = realDay(rawWeek);
  const [open, setOpen] = useState<LogRow | null>(() => (__DEV__ && entryParam ? [...log].sort((a, b) => b.at - a.at)[0] ?? null : null));
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const listAt = useRef(0);

  // Arriving from a day, a week or a kind elsewhere (Weekly insights) opens it, once per arrival.
  const [arrived, setArrived] = useState<string | undefined>(undefined);
  const [jump, setJump] = useState(false);
  const arrival = dayParam ? `d${dayParam}` : weekParam ? `w${weekParam}|${kindParam ?? ''}` : undefined;
  if (arrival && arrival !== arrived) {
    setArrived(arrival);
    setSpan(dayParam ? 'month' : 'week');
    setAnchor(dayParam ?? weekParam ?? today);
    setDay(dayParam);
    setFilter(KINDS.includes(kindParam as EntryKind) ? { ...NO_FILTER, kinds: [kindParam as EntryKind] } : NO_FILTER);
    setJump(!!dayParam);
  }

  const firstDay = useMemo(() => log.reduce((first, r) => (r.day < first ? r.day : first), today), [log, today]);
  const period = useMemo(() => periodOf(span, anchor), [span, anchor]);
  const rows = useMemo(() => rowsIn(log, period), [log, period]);
  const shown = useMemo(() => filterEntries(rows, query, filter, day), [rows, query, filter, day]);
  const listKey = `${span}|${anchor}|${day ?? ''}|${query}|${filter.kinds.join()}|${filter.ratings.join()}|${filter.sort}`;
  const [more, setMore] = useState({ key: '', rows: LIST_STEP });
  const listed = useMemo(() => shown.slice(0, more.key === listKey ? more.rows : LIST_STEP), [shown, more, listKey]);
  const recitedDays = useMemo(() => new Set(log.map((r) => r.day)), [log]);
  // The period's figures: always the whole period, whatever day, search or filter narrows the list.
  const days = new Set(rows.map((r) => r.day)).size;
  const noor = rows.reduce((sum, r) => sum + r.noor, 0);
  const where = span === 'week' ? 'this week' : span === 'month' ? `in ${period.label}` : 'in all';

  const narrowed = !!day || !!query.trim() || filterCount(filter) > 0;
  const narrowSaid = `${day ? `${longDay(day)}: ` : ''}${figure(shown.length)} of ${figure(rows.length)} ${rows.length === 1 ? 'session' : 'sessions'} shown`;
  const reduced = useReducedMotion();
  const wide = fontScale > STACK_SCALE;
  const setPeriod = (nextSpan: Span, nextAnchor = anchor) => {
    setSpan(nextSpan);
    setAnchor(nextAnchor);
    setDay(undefined);
    // What changed above or below the control, said (nothing moves focus).
    const next = periodOf(nextSpan, nextAnchor);
    announce(nextSpan === 'all' ? 'All sessions' : next.label);
  };
  const choose = (key: string) => {
    feel.select();
    const next = day === key ? undefined : key;
    setDay(next);
    const count = next ? rows.filter((r) => r.day === next).length : rows.length;
    announce(next ? `${longDay(next)}: ${count} ${count === 1 ? 'session' : 'sessions'}` : 'The whole period again');
    requestAnimationFrame(() => scroll.current?.scrollTo({ y: Math.max(0, listAt.current - space.l), animated: !reduced }));
  };

  /**
   * Deleting an entry (lib/rewind): one system alert, its line saying exactly what will happen (progress back as if
   * it never happened, or for an older entry that progress stays, or where the khatm goes).
   */
  const askDelete = async (row: LogRow) => {
    if (row.id === undefined) return;
    const id = row.id;
    const kase = await deletionOf(id).catch(() => null);
    if (!kase) return;
    feel.press();
    if (!(await confirm({ title: DELETE_TITLE, message: DELETION_WORDS[kase], confirm: 'Delete', destructive: true }))) return;
    setOpen(null);
    // A null answer is a deletion that did not happen (Q-042): said, never silent.
    const done = await deleteEntry(id).catch(() => null);
    if (done) {
      feel.commit();
      return;
    }
    feel.error();
    void tell('Not deleted', 'Nothing was changed. Try again.');
  };

  const inner = Math.min(width, 560) - margin.screen * 2;
  const cell = Math.floor((inner - space.l * 2) / 7);
  const stateOf = (key: string): CalendarDay => {
    if (recitedDays.has(key)) return 'recited';
    if (key > today) return 'future';
    if (key < firstDay || !log.length) return key === today ? 'open' : 'before';
    // A date skipped by travel (lib/travel): its own mark, never missed (first, as Weekly insights decides it).
    if (travelDays.has(key)) return 'travel';
    // A lighter day (lib/pause) with nothing recited is a day off: never a spent freeze, never missed.
    const lighter = pausedDays.has(key);
    if (frozenDays.has(key) && !lighter) return 'frozen';
    if (lighter) return 'lighter';
    // The days set as they were on that day (lib/schedule); none kept yet for it: not tracked, never missed.
    const set = daysShown(schedule, settings.days, today)(key);
    if (!set) return 'untracked';
    if (!set[weekdayOf(key)]) return 'rest';
    return key === today ? 'open' : 'missed';
  };
  const calendarDays = useMemo(() => {
    if (span === 'all') return [];
    // Whole Monday-to-Sunday rows (lib/calendar), the days outside the period left blank.
    return span === 'week' ? weekDaysOf(period.start) : monthGrid(period.start, period.end);
  }, [span, period.start, period.end]);
  const drawn = [...new Set(calendarDays.filter((k) => k >= period.start && k <= period.end).map((k) => MARK_OF[stateOf(k)]))];
  // Every mark the calendar can draw has its line in the key (Q-059: days before you began were drawn without one).
  const order: DayState[] = ['recited', 'none', 'frozen', 'rest', 'travel', 'open', 'future', 'untracked', 'before'];

  return (
    <SafeAreaView style={styles.screen} edges={['top']}>
      {/* Something recited away from the app goes in History through the same path as a recitation (lib/log-session). */}
      <NavBar onBack={() => router.back()} right={showsLogSession(settings.hifz !== false) ? <IconButton symbol="plus" label="Log a session" onPress={() => router.push('/log-session')} /> : undefined} />
      <ScrollView ref={scroll} contentContainerStyle={styles.content} showsVerticalScrollIndicator={false} keyboardDismissMode="on-drag" keyboardShouldPersistTaps="handled">
        <Txt variant="display" accessibilityRole="header">
          History
        </Txt>
        <SegmentedControl options={SPANS} value={span} onChange={(value) => setPeriod(value, today)} accessibilityLabel="Period" />

        {span !== 'all' ? (
          <View style={styles.stepper}>
            {/* Back to the period before the first session, so even a first week has its chevron (Q-059); never further. */}
            {period.start > periodOf(span, stepPeriod(span, firstDay, -1)).start ? <IconButton symbol="chevron.left" label={`Previous ${span}`} onPress={() => setPeriod(span, stepPeriod(span, anchor, -1))} repeat /> : <View style={styles.iconSpace} />}
            <Txt variant="label" center style={styles.stepperLabel} accessibilityRole="header">
              {span === 'month' && period.start.slice(0, 4) !== today.slice(0, 4) ? `${period.label} ${period.start.slice(0, 4)}` : period.label}
            </Txt>
            {period.end < today ? <IconButton symbol="chevron.right" label={`Next ${span}`} onPress={() => setPeriod(span, stepPeriod(span, anchor, 1))} repeat /> : <View style={styles.iconSpace} />}
          </View>
        ) : null}

        {/* The period: its calendar (a day narrows the list), then its figures, always the whole period. */}
        <View style={[styles.surface, { borderColor: lines.hairline }]}>
          {calendarDays.length ? (
            <>
              <View style={styles.letters} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
                {WEEK_LETTERS.map((letter, i) => (
                  <Txt key={i} variant="small" center style={[styles.letter, { width: cell }]}>
                    {letter}
                  </Txt>
                ))}
              </View>
              <View style={styles.month}>
                {calendarDays.map((key) => {
                  const inside = key >= period.start && key <= period.end;
                  // Days of the next or last month hold their place, blank.
                  if (!inside) return <View key={key} style={{ width: cell }} />;
                  const state = stateOf(key);
                  const selected = day === key;
                  const isToday = key === today;
                  const off = state === 'future' || state === 'before';
                  return (
                    <Pressable
                      key={key}
                      disabled={off}
                      accessibilityRole="button"
                      accessibilityLabel={`${longDay(key)}${isToday ? ', today' : ''}, ${DAY_SAID[state]}`}
                      accessibilityState={{ selected, disabled: off }}
                      accessibilityHint={selected ? 'Shows the whole period again' : 'Shows this day’s sessions'}
                      onPress={() => choose(key)}
                      style={({ pressed }) => [styles.day, { width: cell }, pressed && { opacity: opacity.pressedFace }]}>
                      <View style={[styles.markWrap, { width: Math.min(cell - 4, span === 'month' ? 32 : 40), height: Math.min(cell - 4, span === 'month' ? 32 : 40) }, selected && [styles.markChosen, { borderColor: lines.hue.emerald.base }]]}>
                        <DayMark state={MARK_OF[state]} size={Math.min(cell - 14, span === 'month' ? 22 : 26)} />
                      </View>
                      <Txt variant="small" center style={[styles.dayNumber, isToday && styles.dayToday, selected && styles.daySelected]}>
                        {Number(key.slice(8))}
                      </Txt>
                      {/* Today: a dot under its number, apart from the day chosen (a filled wash). */}
                      <View style={[styles.todayDot, isToday && { backgroundColor: color.text }]} />
                    </Pressable>
                  );
                })}
              </View>
              {drawn.length ? <CalendarLegend states={order.filter((s) => drawn.includes(s))} /> : null}
              <View style={[styles.rule, { backgroundColor: lines.hairline }]} />
            </>
          ) : null}
          <View style={styles.figures}>
            <Figure style={wide ? styles.figureWide : styles.figure} value={figure(days)} label={`${days === 1 ? 'day' : 'days'} active`} spoken={`${figure(days)} ${days === 1 ? 'day' : 'days'} active ${where}`} />
            <Figure style={wide ? styles.figureWide : styles.figure} value={figure(rows.length)} label={rows.length === 1 ? 'session' : 'sessions'} spoken={`${figure(rows.length)} ${rows.length === 1 ? 'session' : 'sessions'} ${where}`} />
            <Figure style={wide ? styles.figureWide : styles.figure} value={figure(noor)} label="Noor earned" tone="gold" spoken={`${figure(noor)} Noor earned ${where}`} />
          </View>
        </View>

        {/* Search and filters, over the sessions. */}
        <View
          style={[styles.tools, wide && styles.toolsStacked]}
          onLayout={(e) => {
            listAt.current = e.nativeEvent.layout.y;
            if (jump) {
              setJump(false);
              scroll.current?.scrollTo({ y: Math.max(0, listAt.current - space.l), animated: !reduced });
            }
          }}>
          <SearchField value={query} onChange={setQuery} placeholder="Surah, juz, kind or rating" label="Search sessions" style={wide ? undefined : styles.grow} returnKeyType="search" />
          <Button small kind={filterCount(filter) || filter.sort !== 'newest' ? 'accent' : 'outline'} label={filterCount(filter) ? `${filterCount(filter)} ${filterCount(filter) === 1 ? 'filter' : 'filters'}` : 'Filter'} onPress={() => setFiltering(true)} />
        </View>

        {narrowed ? (
          <View style={styles.narrowed}>
            <Txt variant="caption" style={styles.grow} numberOfLines={2} accessibilityLabel={narrowSaid}>
              {day ? `${day === today ? 'Today' : longDay(day)}: ` : ''}
              {`${figure(shown.length)} of ${figure(rows.length)} ${rows.length === 1 ? 'session' : 'sessions'}`}
            </Txt>
            <Button
              kind="text"
              small
              label="Show all"
              onPress={() => {
                setDay(undefined);
                setQuery('');
                setFilter(NO_FILTER);
              }}
            />
          </View>
        ) : null}

        {shown.length === 0 ? (
          <View style={styles.empty}>
            {narrowed && rows.length ? (
              <>
                <Txt variant="label" center>
                  {query.trim() ? `No sessions match “${query.trim()}”` : day ? 'No sessions this day' : 'No sessions match these filters'}
                </Txt>
                <Txt variant="caption" center>
                  {query.trim() ? 'Try a surah’s name or number, a juz, or a kind.' : 'Show all to see every session of the period.'}
                </Txt>
              </>
            ) : (
              <>
                <Scene name="noRecitation" size={Math.min(180, inner * 0.5)} />
                <Txt variant="label" center>
                  {log.length ? `No sessions ${where}` : 'No sessions yet'}
                </Txt>
                {period.end >= today || !log.length ? <Button kind="outline" label="Go to Today" onPress={() => router.navigate('/')} /> : null}
              </>
            )}
          </View>
        ) : (
          groupsOf(listed).map((group) => (
            <GroupedList key={group.day} led title={group.day === today ? 'Today' : group.day === shiftDay(today, -1) ? 'Yesterday' : group.day.slice(0, 4) === today.slice(0, 4) ? longDay(group.day) : longDayYear(group.day)}>
              {group.rows.map((row, i) => (
                <Entry key={`${row.at}-${i}`} row={row} stacked={wide} onPress={() => setOpen(row)} onDelete={row.id !== undefined ? () => void askDelete(row) : undefined} />
              ))}
            </GroupedList>
          ))
        )}
        {shown.length > listed.length ? <Button kind="text" label="Show more" onPress={() => setMore({ key: listKey, rows: listed.length + LIST_STEP })} /> : null}

        {log.length ? (
          <GroupedList led>
            <ListRow strong leading={<PlainTile symbol="chart.bar" />} title="Weekly insights" subtitle="How your week went, and retention now" onPress={() => router.push('/review')} />
          </GroupedList>
        ) : null}
      </ScrollView>

      <FilterSheet visible={filtering} filter={filter} onChange={setFilter} onClose={() => setFiltering(false)} />
      <EntrySheet row={open} onClose={() => setOpen(null)} onDelete={(row) => void askDelete(row)} />
    </SafeAreaView>
  );
}

/** The listed entries in day groups, in the order listed. */
function groupsOf(rows: LogRow[]): { day: string; rows: LogRow[] }[] {
  const out: { day: string; rows: LogRow[] }[] = [];
  for (const row of rows) {
    const last = out[out.length - 1];
    if (last && last.day === row.day) last.rows.push(row);
    else out.push({ day: row.day, rows: [row] });
  }
  return out;
}

/** How a session went, in its colour with its mark (never colour alone); reading says it was read. */
function Outcome({ row, large }: { row: LogRow; large?: boolean }) {
  const rating = entryRating(row);
  const read = row.kind === READ_LOG;
  if (rating === 'unrated' && !read) return null;
  const tone: HueName = read ? readHue : ratingHue[rating as keyof typeof ratingHue];
  return (
    <View style={styles.outcome}>
      <SymbolView accessible={false} name={read ? 'book.fill' : RATING_MARK[rating as keyof typeof RATING_MARK]} size={large ? 18 : 14} tintColor={hue[tone].base} />
      <Txt variant={large ? 'label' : 'caption'} style={[{ color: hue[tone].text }, styles.semibold]}>
        {read ? 'Read' : RATING_WORD[rating]}
      </Txt>
    </View>
  );
}

/** One session as a row: its kind's tile, the stretch recited, the kind and time under it; how it went and its Noor at the end. */
function Entry({ row, onPress, onDelete, stacked }: { row: LogRow; onPress: () => void; onDelete?: () => void; /** Large text: how it went and the Noor go under the words, so the title keeps its width. */ stacked?: boolean }) {
  const kind = entryKind(row.kind) ?? 'old';
  const kindWord = row.kind === 'relearn' ? 'Relearning' : KIND_WORD[kind];
  const rating = entryRating(row);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${row.title}, ${kindWord}${row.kind === READ_LOG ? '' : `, ${RATING_WORD[rating]}`}, ${row.noor} Noor, ${timeOf(row.at)}`}
      accessibilityActions={onDelete ? [{ name: 'delete', label: 'Delete session' }] : undefined}
      onAccessibilityAction={(e) => (e.nativeEvent.actionName === 'delete' ? onDelete?.() : undefined)}
      onPress={() => {
        feel.select();
        onPress();
      }}
      onLongPress={onDelete}
      style={({ pressed }) => [styles.entry, pressed && { backgroundColor: color.surface }]}>
      <KindTile tone={row.kind === 'relearn' ? 'coral' : toneOf(kind)} symbol={symbolOfKind(row.kind, kind)} />
      <View style={styles.grow}>
        <Txt variant="label" style={styles.semibold}>
          {row.title}
        </Txt>
        <Txt variant="caption">
          {kindWord} at {timeOf(row.at)}
        </Txt>
        {stacked ? (
          <View style={styles.entryUnder}>
            <Outcome row={row} />
            {row.noor ? <Txt variant="caption">+{figure(row.noor)} Noor</Txt> : null}
          </View>
        ) : null}
      </View>
      {stacked ? null : (
        <View style={styles.entryEnd}>
          <Outcome row={row} />
          {row.noor ? <Txt variant="caption">+{figure(row.noor)} Noor</Txt> : null}
        </View>
      )}
      <SymbolView accessible={false} name="chevron.right" size={icon.xs} weight="semibold" tintColor={color.faint} />
    </Pressable>
  );
}

/** What the sessions are narrowed to: kinds and ratings (any number of each), and the order. */
function FilterSheet({ visible, filter, onChange, onClose }: { visible: boolean; filter: HistoryFilter; onChange: (f: HistoryFilter) => void; onClose: () => void }) {
  const toggle = <T,>(list: readonly T[], x: T) => (list.includes(x) ? list.filter((y) => y !== x) : [...list, x]);
  return (
    <Sheet visible={visible} title="Filter sessions" onClose={onClose}>
      <ScrollView style={styles.sheetScroll} contentContainerStyle={styles.sheetBody}>
        <GroupedList title="Kind" led>
          {KINDS.map((k) => (
            <ListRow key={k} leading={<KindTile tone={toneOf(k)} symbol={symbolOfKind(k, k)} />} title={KIND_WORD[k]} selected={filter.kinds.includes(k)} onPress={() => onChange({ ...filter, kinds: toggle(filter.kinds, k) })} />
          ))}
        </GroupedList>
        <GroupedList title="How it went">
          {RATINGS.map((r) => (
            <ListRow
              key={r}
              symbol={r === 'unrated' ? 'circle.dashed' : RATING_MARK[r as keyof typeof RATING_MARK]}
              symbolTone={r === 'unrated' ? undefined : ratingHue[r as keyof typeof ratingHue]}
              title={r === 'unrated' ? 'Not rated (reading)' : RATING_WORD[r]}
              selected={filter.ratings.includes(r)}
              onPress={() => onChange({ ...filter, ratings: toggle(filter.ratings, r) })}
            />
          ))}
        </GroupedList>
        <GroupedList title="Order">
          <ListRow title="Newest first" selected={filter.sort === 'newest'} onPress={() => onChange({ ...filter, sort: 'newest' })} />
          <ListRow title="Oldest first" selected={filter.sort === 'oldest'} onPress={() => onChange({ ...filter, sort: 'oldest' })} />
        </GroupedList>
      </ScrollView>
      <Button label="Done" onPress={onClose} />
      {filterCount(filter) || filter.sort !== 'newest' ? <Button kind="text" label="Reset" onPress={() => onChange(NO_FILTER)} /> : null}
    </Sheet>
  );
}

/** One session: what it was, when, how it went and its Noor; where it is in the mushaf; Delete, apart. */
function EntrySheet({ row, onClose, onDelete }: { row: LogRow | null; onClose: () => void; onDelete: (row: LogRow) => void }) {
  const [last, setLast] = useState<LogRow | null>(row);
  if (row && row !== last) setLast(row);
  const shownRow = row ?? last;
  if (!shownRow) return null;
  const kind = entryKind(shownRow.kind) ?? 'old';
  const kindWord = shownRow.kind === 'relearn' ? 'Relearning' : KIND_WORD[kind];
  const place = placeOfTitle(shownRow.title);
  const ayah = place ? ('ayah' in place ? place.ayah : pageRange(place.page).start) : null;
  return (
    <Sheet visible={!!row} title={shownRow.title} message={kindWord} onClose={onClose}>
      <GroupedList>
        <ListRow symbol="calendar" title={longDayYear(shownRow.day)} detail={timeOf(shownRow.at)} />
        <ListRow symbol="checkmark.seal" title="How it went" spoken={`How it went, ${shownRow.kind === READ_LOG ? 'read' : RATING_WORD[entryRating(shownRow)]}`} trailing={<Outcome row={shownRow} large />} detail={entryRating(shownRow) === 'unrated' && shownRow.kind !== READ_LOG ? 'Not rated' : undefined} />
        <ListRow symbol="sparkles" title="Noor earned" detail={`+${figure(shownRow.noor)}`} />
      </GroupedList>
      {ayah ? (
        <GroupedList led>
          <ListRow
            strong
            leading={<PlainTile symbol="book" />}
            title="Open in mushaf"
            onPress={() => {
              onClose();
              router.push({ pathname: '/mushaf', params: { active: String(ayah) } });
            }}
          />
          <ListRow
            strong
            leading={<PlainTile symbol="square.grid.2x2" />}
            title={`Juz ${juzOfAyah(ayah)}`}
            subtitle="Its sections and how they stand"
            onPress={() => {
              onClose();
              router.push({ pathname: '/juz/[juz]', params: { juz: String(juzOfAyah(ayah)) } });
            }}
          />
        </GroupedList>
      ) : null}
      {/* Apart from the rest, and asked again before anything changes (the alert says exactly what deleting does). */}
      {shownRow.id !== undefined ? (
        <GroupedList>
          <ListRow symbol="trash" title="Delete session" destructive onPress={() => onDelete(shownRow)} />
        </GroupedList>
      ) : null}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.canvas },
  content: { paddingHorizontal: margin.screen, paddingBottom: space.xxxl, gap: space.l },
  grow: { flex: 1 },
  semibold: { fontFamily: face.semibold },
  stepper: { flexDirection: 'row', alignItems: 'center', marginTop: -space.s },
  stepperLabel: { flex: 1, fontFamily: face.semibold },
  iconSpace: { width: 44, height: 44 },
  surface: { backgroundColor: color.raised, borderRadius: radius.soft, borderCurve: 'continuous', borderWidth: stroke.hair, padding: space.l, gap: space.m },
  letters: { flexDirection: 'row' },
  letter: { fontFamily: face.semibold },
  month: { flexDirection: 'row', flexWrap: 'wrap', rowGap: space.xxs },
  day: { alignItems: 'center', gap: 1, minHeight: 44 },
  markWrap: { alignItems: 'center', justifyContent: 'center', borderRadius: radius.full },
  dayNumber: { color: color.muted },
  dayToday: { color: color.text, fontFamily: face.semibold },
  daySelected: { color: hue.emerald.text, fontFamily: face.bold },
  todayDot: { width: 4, height: 4, borderRadius: radius.full },
  rule: { height: StyleSheet.hairlineWidth },
  figures: { flexDirection: 'row', flexWrap: 'wrap', gap: space.m },
  figure: { flexBasis: '28%', flexGrow: 1 },
  figureWide: { flexBasis: '45%', flexGrow: 1 },
  toolsStacked: { flexDirection: 'column', alignItems: 'stretch' },
  entryUnder: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: space.m, marginTop: space.xxs },
  markChosen: { backgroundColor: hue.emerald.wash, borderWidth: 1.5 },
  tools: { flexDirection: 'row', alignItems: 'center', gap: space.s },
  narrowed: { flexDirection: 'row', alignItems: 'center', gap: space.s, marginTop: -space.s },
  empty: { alignItems: 'center', gap: space.s, paddingVertical: space.l },
  entry: { flexDirection: 'row', alignItems: 'center', gap: space.m, minHeight: 64, paddingVertical: space.m, paddingHorizontal: space.l },
  entryEnd: { alignItems: 'flex-end', gap: space.xxs },
  outcome: { flexDirection: 'row', alignItems: 'center', gap: space.xs },
  sheetScroll: { maxHeight: 420 },
  sheetBody: { gap: space.l },
});
