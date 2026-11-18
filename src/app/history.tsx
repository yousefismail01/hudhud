import { useLocalSearchParams } from 'expo-router';
import { router } from '@/lib/router';
import { SymbolView } from 'expo-symbols';
import { type ComponentRef, type ReactNode, useMemo, useRef, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Segmented } from '@/components/onboarding-parts';
import { juzOfAyah, pageRange, surahs } from '@/data/quran';
import type { LogRow } from '@/lib/db';
import { periodOf, rowsIn, type Span, stepPeriod } from '@/lib/history';
import { READ_LOG } from '@/lib/khatm';
import { DELETE_TITLE, DELETION_WORDS } from '@/lib/rewind';
import { showsLogSession, showsTrend } from '@/lib/shown';
import { kindOfLog, type TaskKind } from '@/lib/plan';
import { dayKey, shiftDay, weekdayOf } from '@/lib/strength';
import { useStore } from '@/state/store';
import { Art } from '@/ui/art';
import { Scene } from '@/ui/catalogue-art';
import { Button, feel, IconButton, NavBar } from '@/ui/core';
import { Sheet } from '@/ui/sheet';
import { lookOfKind } from '@/ui/task-look';
import { color, hue, type HueName, kindHue, margin, radius, ratingHue, readHue, space } from '@/ui/tokens';
import { Txt } from '@/ui/type';

/** The kinds History tells apart: the four of hifz, and reading (a khatm), which is not a task. */
type Kind = TaskKind | 'read';
const KINDS: Kind[] = ['old', 'recent', 'new', 'rescue', 'read'];
const KIND_LABEL: Record<Kind, string> = { old: 'Old review', recent: 'Recent review', new: 'New', rescue: 'Rescue', read: 'Reading' };
const KIND_SHORT: Record<Kind, string> = { old: 'Old', recent: 'Recent', new: 'New', rescue: 'Rescue', read: 'Reading' };
const kindOf = (logged: string): Kind | null => (logged === READ_LOG ? 'read' : kindOfLog(logged));
const toneOf = (kind: Kind): HueName => (kind === 'read' ? readHue : kindHue[kind]);
const RATINGS = ['solid', 'shaky', 'weak'] as const;
type Rating = (typeof RATINGS)[number];
const RATING_WORD: Record<Rating, string> = { solid: 'Solid', shaky: 'Shaky', weak: 'Forgot' };
/** A mark beside the word, so how it went never rests on colour alone. */
const RATING_MARK: Record<Rating, 'checkmark.circle.fill' | 'minus.circle.fill' | 'xmark.circle.fill'> = {
  solid: 'checkmark.circle.fill',
  shaky: 'minus.circle.fill',
  weak: 'xmark.circle.fill',
};
const SPANS: { value: Span; label: string }[] = [
  { value: 'week', label: 'Week' },
  { value: 'month', label: 'Month' },
  { value: 'all', label: 'All' },
];
const LETTERS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];
const TREND_WEEKS = 10;

/** What the list is narrowed to. The calendar, the trend's legend and the rating bar each set one part. */
type Filter = { day?: string; kind?: Kind; rating?: Rating };

const isRating = (r: string): r is Rating => (RATINGS as readonly string[]).includes(r);

const longDay = (key: string) =>
  new Date(Number(key.slice(0, 4)), Number(key.slice(5, 7)) - 1, Number(key.slice(8)), 12).toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' });
const shortDay = (key: string) =>
  new Date(Number(key.slice(0, 4)), Number(key.slice(5, 7)) - 1, Number(key.slice(8)), 12).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
const timeOf = (at: number) => new Date(at).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });

/** The juz a logged title points into: "Al-Waaqia 1–9" by its surah, an older "Pages 582–585" by its first page. */
function juzOfTitle(title: string): number | null {
  const pages = /^Pages? (\d+)/i.exec(title) ?? /pages? from (\d+)/i.exec(title);
  if (pages) {
    const page = Number(pages[1]);
    return page >= 1 && page <= 604 ? juzOfAyah(pageRange(page).start) : null;
  }
  const surah = [...surahs].sort((a, b) => b.en.length - a.en.length).find((s) => title.startsWith(s.en));
  if (!surah) return null;
  const ayah = /(\d+)/.exec(title.slice(surah.en.length));
  return juzOfAyah(surah.start + Math.max(0, Number(ayah?.[1] ?? 1) - 1));
}

/**
 * History, from the reference's parts: three stat tiles (#39), a month of
 * streak marks (#108), a bar chart (#76), and list cards. It answers three
 * questions: did I keep my days, what did I recite and how did it go, am I
 * getting stronger. Every mark, bar, chip and card narrows the list or opens.
 */
export default function HistoryScreen() {
  const { width } = useWindowDimensions();
  const { log, now, settings, frozenDays, pausedDays, deleteEntry, deletionOf } = useStore();
  const { day: dayParam, week: weekParam, entry: entryParam } = useLocalSearchParams<{ day?: string; week?: string; entry?: string }>();
  const today = dayKey(now);
  const [span, setSpan] = useState<Span>('month');
  const [anchor, setAnchor] = useState(today);
  const [filter, setFilter] = useState<Filter>({});
  // `entry` (development only, /dev/entries): the newest entry's sheet open, to be seen without tapping.
  const [open, setOpen] = useState<LogRow | null>(() => (__DEV__ && entryParam ? [...log].sort((a, b) => b.at - a.at)[0] ?? null : null));
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const listAt = useRef(0);

  // Arriving from a day or a week elsewhere opens it, once per arrival.
  const [arrived, setArrived] = useState<string | undefined>(undefined);
  // A day arrived from elsewhere: once the list is laid out, bring it into view.
  const [jump, setJump] = useState(false);
  const arrival = dayParam ? `d${dayParam}` : weekParam ? `w${weekParam}` : undefined;
  if (arrival && arrival !== arrived) {
    setArrived(arrival);
    setSpan(dayParam ? 'month' : 'week');
    setAnchor(dayParam ?? weekParam ?? today);
    setFilter(dayParam ? { day: dayParam } : {});
    setJump(!!dayParam);
  }

  const period = useMemo(() => periodOf(span, anchor), [span, anchor]);
  const rows = useMemo(() => rowsIn(log, period), [log, period]);
  const shown = useMemo(
    () =>
      rows
        .filter((r) => (!filter.day || r.day === filter.day) && (!filter.kind || kindOf(r.kind) === filter.kind) && (!filter.rating || r.rating === filter.rating))
        .sort((a, b) => b.at - a.at),
    [rows, filter],
  );
  const recitedDays = useMemo(() => new Set(log.map((r) => r.day)), [log]);
  const firstDay = useMemo(() => log.reduce((first, r) => (r.day < first ? r.day : first), today), [log, today]);

  const stats = {
    days: new Set(rows.map((r) => r.day)).size,
    recitations: rows.length,
    noor: rows.reduce((sum, r) => sum + r.noor, 0),
  };
  const ratingCounts = RATINGS.map((rating) => ({ rating, count: rows.filter((r) => r.rating === rating).length }));

  // The trend: recitations per week, the last ten weeks to the one in view, stacked by kind.
  const trendEnd = span === 'all' ? today : period.end > today ? today : period.end;
  const weeks = useMemo(() => {
    const lastStart = shiftDay(trendEnd, -weekdayOf(trendEnd));
    return Array.from({ length: TREND_WEEKS }, (_, i) => {
      const start = shiftDay(lastStart, -7 * (TREND_WEEKS - 1 - i));
      const inWeek = rowsIn(log, { start, end: shiftDay(start, 6), label: '' });
      return { start, counts: KINDS.map((kind) => inWeek.filter((r) => kindOf(r.kind) === kind).length) };
    });
  }, [log, trendEnd]);

  const pick = (next: Filter) => {
    feel.select();
    setFilter(next);
    // Bring the list into view, as the reference's calendar opens the day.
    requestAnimationFrame(() => scroll.current?.scrollTo({ y: Math.max(0, listAt.current - space.l), animated: true }));
  };
  const setPeriod = (nextSpan: Span, nextAnchor = anchor) => {
    setSpan(nextSpan);
    setAnchor(nextAnchor);
    setFilter({});
  };

  /**
   * Deleting an entry (lib/rewind): one system alert, its line saying exactly what will happen (progress
   * back as if it never happened, or for an older entry that progress stays, or where the khatm goes).
   */
  const askDelete = async (row: LogRow) => {
    if (row.id === undefined) return;
    const id = row.id;
    const kase = await deletionOf(id).catch(() => null);
    if (!kase) return;
    feel.press();
    Alert.alert(DELETE_TITLE, DELETION_WORDS[kase], [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () => {
          setOpen(null);
          deleteEntry(id)
            .then((done) => (done ? feel.commit() : null))
            .catch(() => {
              feel.error();
              Alert.alert('Not deleted', 'Nothing was changed. Try again.');
            });
        },
      },
    ]);
  };

  const inner = Math.min(width, 520) - margin.screen * 2;
  const cell = Math.floor((inner - space.l * 2 - 4) / 7);

  return (
    <SafeAreaView style={styles.screen} edges={['top']}>
      {/* Something recited away from the app today goes in History through the same path as a recitation (lib/log-session). */}
      <NavBar title="History" onBack={() => router.back()} right={showsLogSession(settings.hifz !== false) ? <IconButton symbol="plus" label="Log a session" onPress={() => router.push('/log-session')} /> : undefined} />
      <ScrollView ref={scroll} contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <Segmented options={SPANS} value={span} onPick={(value) => setPeriod(value, today)} label="Period" />

        {span !== 'all' ? (
          <View style={styles.stepper}>
            <IconButton symbol="chevron.left" label={`Previous ${span}`} onPress={() => setPeriod(span, stepPeriod(span, anchor, -1))} repeat />
            <Txt variant="label" style={styles.stepperLabel} accessibilityRole="header">
              {period.label}
            </Txt>
            {period.end < today ? (
              <IconButton symbol="chevron.right" label={`Next ${span}`} onPress={() => setPeriod(span, stepPeriod(span, anchor, 1))} repeat />
            ) : (
              <View style={styles.iconSpace} />
            )}
          </View>
        ) : null}

        {/* Three tiles, as the reference's completion stats (#39). */}
        <View style={styles.tiles}>
          <StatTile value={stats.days} label={stats.days === 1 ? 'Day' : 'Days'} tone="emerald" />
          <StatTile value={stats.recitations} label="Recited" tone="blue" />
          <StatTile value={stats.noor} label="Noor" tone="gold" />
        </View>

        {span !== 'all' ? (
          <View style={styles.card}>
            <View style={styles.weekLetters}>
              {LETTERS.map((letter, i) => (
                <Txt key={i} variant="caption" center style={{ width: cell }}>
                  {letter}
                </Txt>
              ))}
            </View>
            <View style={styles.month}>
              {(() => {
                const first = shiftDay(period.start, -weekdayOf(period.start));
                const count = Math.ceil((weekdayOf(period.start) + (Number(period.end.slice(8)) - Number(period.start.slice(8)) + 1)) / 7) * 7;
                return Array.from({ length: count }, (_, i) => {
                  const key = shiftDay(first, i);
                  const inside = key >= period.start && key <= period.end;
                  if (!inside) return <View key={key} style={{ width: cell, height: cell + 18 }} />;
                  const recited = recitedDays.has(key);
                  const future = key > today;
                  // A lighter day (lib/pause) with nothing recited is drawn as a day off: never a spent freeze, never missed.
                  const lighter = pausedDays.has(key) && !future;
                  const frozen = frozenDays.has(key) && !lighter;
                  const planned = settings.days[weekdayOf(key)] && !lighter;
                  const missed = !recited && !frozen && !future && key !== today && planned && key >= firstDay;
                  const state = recited ? 'recited' : frozen ? 'frozen' : future ? 'future' : lighter ? 'lighter' : !planned ? 'rest' : missed ? 'missed' : 'open';
                  const selected = filter.day === key;
                  const words = { recited: 'recited', frozen: 'streak kept by a freeze', future: 'ahead', lighter: 'lighter day', rest: 'rest day', missed: 'missed', open: 'nothing yet' }[state];
                  return (
                    <Pressable
                      key={key}
                      disabled={future}
                      accessibilityRole="button"
                      accessibilityLabel={`${longDay(key)}, ${words}${key === today ? ', today' : ''}`}
                      accessibilityState={{ selected, disabled: future }}
                      onPress={() => pick(selected ? { ...filter, day: undefined } : { day: key })}
                      style={({ pressed }) => [styles.day, { width: cell }, pressed && { opacity: 0.6 }]}>
                      <View
                        style={[
                          styles.mark,
                          { width: cell - 4, height: cell - 4, borderRadius: cell },
                          selected && styles.markSelected,
                          key === today && styles.markToday,
                        ]}>
                        {state === 'recited' ? (
                          <Art name="streakLit" size={cell - 10} />
                        ) : state === 'frozen' ? (
                          <Art name="streakFreeze" size={cell - 10} />
                        ) : state === 'missed' ? (
                          <Art name="streakUnlit" size={cell - 14} style={styles.unlit} />
                        ) : state === 'rest' || state === 'lighter' ? (
                          <View style={styles.restDash} />
                        ) : (
                          <View style={[styles.emptyDot, future && styles.futureDot]} />
                        )}
                      </View>
                      <Txt variant="caption" center style={[styles.dayNumber, future && { color: color.faint }, selected && styles.dayNumberOn]}>
                        {Number(key.slice(8))}
                      </Txt>
                    </Pressable>
                  );
                });
              })()}
            </View>
            <View style={styles.key} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
              <KeyItem art="streakLit" label="Recited" />
              <KeyItem art="streakUnlit" label="Missed" />
              <KeyItem art="streakFreeze" label="Freeze" />
              <View style={styles.keyItem}>
                <View style={styles.restDash} />
                <Txt variant="caption">Rest</Txt>
              </View>
            </View>
          </View>
        ) : null}

        {/* How it went: one stacked bar, each part a filter. */}
        {/* Reading is never rated: with nothing rated, there is nothing to say how it went. */}
        {ratingCounts.some((r) => r.count > 0) ? (
          <View style={styles.card}>
            <Txt variant="label" style={styles.cardTitle}>
              How it went
            </Txt>
            <View style={styles.stack} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
              {ratingCounts
                .filter((r) => r.count > 0)
                .map((r) => (
                  <View key={r.rating} style={{ flex: r.count, backgroundColor: hue[ratingHue[r.rating]].base, opacity: !filter.rating || filter.rating === r.rating ? 1 : 0.3 }} />
                ))}
            </View>
            <View style={styles.chips}>
              {ratingCounts.map((r) => (
                <Chip
                  key={r.rating}
                  tone={ratingHue[r.rating]}
                  symbol={RATING_MARK[r.rating]}
                  label={`${RATING_WORD[r.rating]} ${r.count}`}
                  on={filter.rating === r.rating}
                  disabled={r.count === 0}
                  grow
                  onPress={() => pick({ ...filter, rating: filter.rating === r.rating ? undefined : r.rating })}
                />
              ))}
            </View>
          </View>
        ) : null}

        {/* The trend, as the reference's bar chart (#76): flat bars on light gridlines, stacked by kind. Not when every bar is empty. */}
        {showsTrend(weeks) ? (
          <Trend weeks={weeks} kind={filter.kind} width={inner - space.l * 2 - 4} anchorWeek={span === 'week' ? period.start : null} onWeek={(start) => setPeriod('week', start)}>
            <View style={styles.chips}>
              {KINDS.map((kind) => (
                <Chip
                  key={kind}
                  tone={toneOf(kind)}
                  dot
                  label={KIND_SHORT[kind]}
                  accessibilityLabel={`Show ${KIND_LABEL[kind]}`}
                  on={filter.kind === kind}
                  onPress={() => pick({ ...filter, kind: filter.kind === kind ? undefined : kind })}
                />
              ))}
            </View>
          </Trend>
        ) : null}

        <View
          onLayout={(e) => {
            listAt.current = e.nativeEvent.layout.y;
            if (jump) {
              setJump(false);
              scroll.current?.scrollTo({ y: Math.max(0, listAt.current - space.l), animated: true });
            }
          }}
          style={styles.list}>
          {filter.day || filter.kind || filter.rating ? (
            <View style={styles.filterRow}>
              <Txt variant="label" style={styles.grow} numberOfLines={1}>
                {[filter.day && shortDay(filter.day), filter.kind && KIND_LABEL[filter.kind], filter.rating && RATING_WORD[filter.rating]].filter(Boolean).join(' · ')}
              </Txt>
              <Button kind="text" small label="Show all" onPress={() => setFilter({})} />
            </View>
          ) : null}
          {shown.length === 0 ? (
            <View style={styles.empty}>
              <Scene name="noRecitation" size={Math.min(200, inner * 0.55)} />
              <Txt variant="label" center>
                {filter.day ? 'Nothing recited this day' : 'Nothing recited yet'}
              </Txt>
              {filter.day === today || !log.length ? <Button kind="outline" label="Go to Today" onPress={() => router.navigate('/')} /> : null}
            </View>
          ) : (
            shown.map((row, index) => {
              const showDay = index === 0 || shown[index - 1].day !== row.day;
              return (
                <View key={`${row.at}-${index}`} style={styles.entryWrap}>
                  {showDay ? (
                    <Txt variant="micro" tone="muted" accessibilityRole="header" style={styles.dayHead}>
                      {row.day === today ? 'Today' : longDay(row.day)}
                    </Txt>
                  ) : null}
                  <Entry row={row} onPress={() => setOpen(row)} onLongPress={row.id !== undefined ? () => void askDelete(row) : undefined} />
                </View>
              );
            })
          )}
        </View>
      </ScrollView>

      <EntrySheet row={open} onClose={() => setOpen(null)} onDelete={(row) => void askDelete(row)} />
    </SafeAreaView>
  );
}

function StatTile({ value, label, tone }: { value: number; label: string; tone: HueName }) {
  return (
    <View style={[styles.tile, { borderColor: hue[tone].bright, backgroundColor: hue[tone].wash }]} accessible accessibilityLabel={`${value} ${label}`}>
      <Txt variant="title" style={styles.tileValue} numberOfLines={1} adjustsFontSizeToFit>
        {value}
      </Txt>
      <Txt variant="micro" tone="muted">
        {label}
      </Txt>
    </View>
  );
}

function KeyItem({ art, label }: { art: 'streakLit' | 'streakUnlit' | 'streakFreeze'; label: string }) {
  return (
    <View style={styles.keyItem}>
      <Art name={art} size={18} />
      <Txt variant="caption">{label}</Txt>
    </View>
  );
}

function Chip({
  label,
  tone,
  on,
  onPress,
  symbol,
  dot,
  disabled,
  grow,
  accessibilityLabel,
}: {
  label: string;
  grow?: boolean;
  accessibilityLabel?: string;
  tone: HueName;
  on: boolean;
  onPress: () => void;
  symbol?: 'checkmark.circle.fill' | 'minus.circle.fill' | 'xmark.circle.fill';
  dot?: boolean;
  disabled?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ selected: on, disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.chip,
        grow && styles.chipGrow,
        on && { backgroundColor: hue[tone].wash, borderColor: hue[tone].base },
        (pressed || disabled) && { opacity: disabled ? 0.4 : 0.6 },
      ]}>
      {symbol ? <SymbolView accessible={false} name={symbol} size={16} tintColor={hue[tone].base} /> : null}
      {dot ? <View style={[styles.chipDot, { backgroundColor: hue[tone].base }]} /> : null}
      <Txt variant="caption" style={[styles.chipLabel, on && { color: hue[tone].text }]}>
        {label}
      </Txt>
    </Pressable>
  );
}

/** Recitations per week, as flat stacked bars on light gridlines; tap a week to open it. */
function Trend({
  weeks,
  kind,
  width,
  anchorWeek,
  onWeek,
  children,
}: {
  children?: ReactNode;
  weeks: { start: string; counts: number[] }[];
  kind?: Kind;
  width: number;
  anchorWeek: string | null;
  onWeek: (start: string) => void;
}) {
  const totals = weeks.map((w) => (kind ? w.counts[KINDS.indexOf(kind)] : w.counts.reduce((a, b) => a + b, 0)));
  const top = Math.max(4, Math.ceil(Math.max(...totals) / 4) * 4);
  const chart = 140;
  const axis = 24;
  const bar = Math.floor((width - axis) / weeks.length);
  return (
    <View style={styles.card}>
      <Txt variant="label" style={styles.cardTitle}>
        Recitations a week
      </Txt>
      <View style={{ height: chart + 22, flexDirection: 'row' }}>
        <View style={{ width: axis, height: chart, justifyContent: 'space-between' }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          {[top, top / 2, 0].map((v) => (
            <Txt key={v} variant="caption" style={styles.axis}>
              {v}
            </Txt>
          ))}
        </View>
        <View style={{ flex: 1 }}>
          {[0, 0.5, 1].map((f) => (
            <View key={f} style={[styles.grid, { top: f * chart }]} />
          ))}
          <View style={{ flexDirection: 'row', height: chart + 22, alignItems: 'flex-end' }}>
            {weeks.map((w, i) => {
              const parts = KINDS.map((k, j) => ({ k, n: w.counts[j] })).filter((p) => p.n > 0 && (!kind || p.k === kind));
              const total = totals[i];
              const on = anchorWeek === w.start;
              return (
                <Pressable
                  key={w.start}
                  accessibilityRole="button"
                  accessibilityLabel={`Week of ${shortDay(w.start)}, ${total} ${total === 1 ? 'recitation' : 'recitations'}`}
                  accessibilityState={{ selected: on }}
                  onPress={() => {
                    feel.select();
                    onWeek(w.start);
                  }}
                  style={({ pressed }) => [{ width: bar, height: chart + 22, alignItems: 'center', justifyContent: 'flex-end' }, pressed && { opacity: 0.6 }]}>
                  <View style={[styles.bar, { width: bar - 8, height: Math.max(total ? 6 : 2, (total / top) * chart) }, on && styles.barOn]}>
                    {total === 0 ? <View style={styles.zero} /> : parts.map((p) => <View key={p.k} style={{ flex: p.n, backgroundColor: hue[toneOf(p.k)].base }} />)}
                  </View>
                  <Txt variant="caption" style={[styles.barLabel, on && { color: color.text }]} numberOfLines={1}>
                    {Number(w.start.slice(8))}
                  </Txt>
                </Pressable>
              );
            })}
          </View>
        </View>
      </View>
      {children}
    </View>
  );
}

/** One recitation as a list card: its art, what was recited, how it went in word and mark, noor and time. */
function Entry({ row, onPress, onLongPress }: { row: LogRow; onPress: () => void; onLongPress?: () => void }) {
  // A relearning logged as 'relearn' reads as relearning, not as new lines.
  const look = lookOfKind(row.kind);
  const rating = isRating(row.rating) ? row.rating : 'solid';
  // Reading is never rated: it says so in its own colour.
  const read = row.kind === READ_LOG;
  const tone = read ? readHue : ratingHue[rating];
  const word = read ? 'Read' : RATING_WORD[rating];
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${row.title}, ${look.label}, ${word}, ${row.noor} noor, ${timeOf(row.at)}`}
      accessibilityActions={onLongPress ? [{ name: 'delete', label: 'Delete entry' }] : undefined}
      onAccessibilityAction={(e) => (e.nativeEvent.actionName === 'delete' ? onLongPress?.() : undefined)}
      onPress={() => {
        feel.select();
        onPress();
      }}
      onLongPress={onLongPress}
      style={({ pressed }) => [styles.entry, pressed && { backgroundColor: color.surface }]}>
      <Art name={look.art} size={56} />
      <View style={styles.grow}>
        <Txt variant="label" style={styles.entryTitle} numberOfLines={1}>
          {row.title}
        </Txt>
        <View style={styles.entryLine}>
          <SymbolView accessible={false} name={read ? 'book.fill' : RATING_MARK[rating]} size={15} tintColor={hue[tone].base} />
          <Txt variant="caption" style={{ color: hue[tone].text }}>
            {word}
          </Txt>
          <Txt variant="caption">· {row.noor} noor · {timeOf(row.at)}</Txt>
        </View>
      </View>
      <SymbolView accessible={false} name="chevron.right" size={14} weight="semibold" tintColor={color.faint} />
    </Pressable>
  );
}

function EntrySheet({ row, onClose, onDelete }: { row: LogRow | null; onClose: () => void; onDelete: (row: LogRow) => void }) {
  const [last, setLast] = useState<LogRow | null>(row);
  if (row && row !== last) setLast(row);
  const shownRow = row ?? last;
  if (!shownRow) return null;
  const look = lookOfKind(shownRow.kind);
  const rating = isRating(shownRow.rating) ? shownRow.rating : 'solid';
  const read = shownRow.kind === READ_LOG;
  const tone = read ? readHue : ratingHue[rating];
  const juz = juzOfTitle(shownRow.title);
  return (
    <Sheet visible={!!row} title={shownRow.title} message={`${look.label} · ${longDay(shownRow.day)}`} onClose={onClose}>
      <View style={styles.sheetRow}>
        <Art name={look.art} size={88} />
        <View style={styles.sheetFacts}>
          <View style={styles.entryLine}>
            <SymbolView accessible={false} name={read ? 'book.fill' : RATING_MARK[rating]} size={18} tintColor={hue[tone].base} />
            <Txt variant="label" style={{ color: hue[tone].text }}>
              {read ? 'Read' : RATING_WORD[rating]}
            </Txt>
          </View>
          <Txt variant="body">{shownRow.noor} noor</Txt>
          <Txt variant="body" tone="muted">
            {timeOf(shownRow.at)}
          </Txt>
        </View>
      </View>
      {juz ? (
        <Button
          label={`Open Juz ${juz}`}
          onPress={() => {
            onClose();
            router.push({ pathname: '/juz/[juz]', params: { juz: String(juz) } });
          }}
        />
      ) : null}
      {shownRow.id !== undefined ? <Button kind="text" label="Delete entry" onPress={() => onDelete(shownRow)} /> : null}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.canvas },
  content: { paddingHorizontal: margin.screen, paddingBottom: space.xxxl, gap: space.l },
  grow: { flex: 1 },
  stepper: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: -space.s },
  stepperLabel: { fontFamily: 'HankenGrotesk_700Bold', fontSize: 18 },
  iconSpace: { width: 44, height: 44 },
  tiles: { flexDirection: 'row', gap: space.s },
  tile: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
    minHeight: 92,
    borderRadius: radius.tile,
    borderWidth: 2,
    borderBottomWidth: 4,
    paddingHorizontal: space.s,
  },
  tileValue: { fontSize: 30, lineHeight: 36 },
  card: {
    borderRadius: radius.card,
    borderWidth: 2,
    borderBottomWidth: 4,
    borderColor: color.hairline,
    padding: space.l,
    gap: space.m,
  },
  cardTitle: { fontFamily: 'HankenGrotesk_700Bold', fontSize: 17 },
  weekLetters: { flexDirection: 'row' },
  month: { flexDirection: 'row', flexWrap: 'wrap', rowGap: space.xs },
  day: { alignItems: 'center', gap: 2, minHeight: 44 },
  mark: { alignItems: 'center', justifyContent: 'center' },
  markSelected: { backgroundColor: hue.emerald.wash, borderWidth: 2, borderColor: hue.emerald.base },
  markToday: { borderWidth: 2, borderColor: color.text },
  unlit: { opacity: 0.55 },
  restDash: { width: 12, height: 3, borderRadius: 2, backgroundColor: color.faint },
  emptyDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: color.hairline },
  futureDot: { backgroundColor: color.future },
  dayNumber: { fontSize: 12, lineHeight: 15 },
  dayNumberOn: { color: hue.emerald.text, fontFamily: 'HankenGrotesk_700Bold' },
  key: { flexDirection: 'row', flexWrap: 'wrap', gap: space.l, justifyContent: 'center' },
  keyItem: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  stack: { height: 16, borderRadius: 8, overflow: 'hidden', flexDirection: 'row', gap: 3 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space.s },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: 44,
    paddingHorizontal: space.m - 2,
    borderRadius: radius.full,
    borderWidth: 2,
    borderColor: color.hairline,
  },
  chipGrow: { flexGrow: 1, justifyContent: 'center', paddingHorizontal: space.s },
  chipDot: { width: 10, height: 10, borderRadius: 5 },
  chipLabel: { color: color.text, fontFamily: 'HankenGrotesk_600SemiBold' },
  axis: { fontSize: 11, lineHeight: 13, marginTop: -6 },
  grid: { position: 'absolute', left: 0, right: 0, height: 1, backgroundColor: color.grid },
  bar: { borderTopLeftRadius: 4, borderTopRightRadius: 4, overflow: 'hidden', flexDirection: 'column-reverse' },
  barOn: { borderWidth: 2, borderColor: color.text },
  zero: { flex: 1, backgroundColor: color.hairline },
  barLabel: { fontSize: 11, lineHeight: 16, marginTop: 4 },
  list: { gap: space.s },
  filterRow: { flexDirection: 'row', alignItems: 'center', gap: space.s },
  empty: { alignItems: 'center', gap: space.m, paddingVertical: space.l },
  entryWrap: { gap: space.s },
  dayHead: { marginTop: space.s },
  entry: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.m,
    minHeight: 72,
    paddingVertical: space.s,
    paddingHorizontal: space.m,
    borderRadius: radius.tile,
    borderWidth: 2,
    borderBottomWidth: 4,
    borderColor: color.hairline,
  },
  entryTitle: { fontFamily: 'HankenGrotesk_700Bold', fontSize: 17 },
  entryLine: { flexDirection: 'row', alignItems: 'center', gap: 4, flexWrap: 'wrap' },
  sheetRow: { flexDirection: 'row', alignItems: 'center', gap: space.l },
  sheetFacts: { gap: space.xs },
});
