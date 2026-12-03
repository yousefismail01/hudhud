import { useLocalSearchParams } from 'expo-router';
import { SymbolView, type SFSymbol } from 'expo-symbols';
import { type ComponentRef, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { type NativeScrollEvent, type NativeSyntheticEvent, Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { surahs } from '@/data/quran';
import { countLine } from '@/lib/goal-words';
import { GOAL_WORD } from '@/lib/goals';
import { HEALTH_WORD, type Health, retentionNow, surahLine } from '@/lib/health';
import { periodOf } from '@/lib/history';
import { daysShown } from '@/lib/schedule';
import { passageOutlook } from '@/lib/plan';
import { router } from '@/lib/router';
import { beganOn, daySpoken, NO_RECITATION } from '@/lib/shown';
import { dayKey, shiftDay } from '@/lib/strength';
import {
  type ActivityKind,
  averageBefore,
  consistencyHeadline,
  type DayState,
  type DetailRow,
  figure,
  type Measure,
  PAST_PREVIEWS,
  previewRows,
  qualitySummary,
  quantity,
  statesDrawn,
  valueOf,
  weekInsight,
  type WeekPreview,
  WEEK_PREVIEWS,
  weekReport,
  type WeekInput,
  weekTrend,
  wholeShares,
} from '@/lib/week-report';
import { useStore } from '@/state/store';
import { Bird, BirdStage } from '@/ui/bird';
import { CalendarLegend, DayMark, MARK_OF } from '@/ui/calendar';
import { SegmentedControl } from '@/ui/controls';
import { Button, feel, NavBar } from '@/ui/core';
import { GroupedList, ListRow, PlainTile } from '@/ui/list';
import { useGuardedPress } from '@/ui/press-guard';
import { ProgressBar, SectionHeader, ShareBar, WeekStrip } from '@/ui/stats';
import { announce, Notice } from '@/ui/states';
import { color, control, hue, type HueName, icon, kindHue, margin, opacity, radius, ratingHue, readHue, space, stroke, useLines } from '@/ui/tokens';
import { WeekTrend } from '@/ui/trend';
import { face, Txt } from '@/ui/type';

/**
 * Weekly insights (owner's redesign and brief, 2026-12-02): understanding a week, where Today is for doing and History
 * for finding a session. Top to bottom:
 * - the week's dates with previous / next: both always drawn, disabled (never a blank space) before the first week
 *   and at this week; "This week" said under the dates, and a way back to it from an earlier week;
 * - Weekly consistency: a headline the days back up ("On track", "A perfect week": lib/week-report
 *   `consistencyHeadline`), the planned days recited under it, each day's mark;
 * - Hudhud's one observation, when there is one (`weekInsight`): a surah completed, the next focus, a best;
 * - Weekly activity: what the week added (ayahs memorized, relearned, sections reviewed, page equivalents read) with
 *   sessions and Noor; each figure that maps to sessions opens them in History. No time: none is recorded;
 * - Recitation quality (`qualitySummary`): shares only from enough rated sessions, a comparison with the week before
 *   only when both have enough;
 * - Goals: open goals, beside the week holding today only (they are now; no week's goal progress is kept);
 * - Retention health: now, on any week, and labelled "Retention now, as of today" beside an earlier one, never as
 *   that week's measurement (no history of it is kept);
 * - Progress over time: memorized, reviewed, read (when the reciter reads) or days, ten weeks, the week in view
 *   outlined, the average of the complete weeks before it;
 * - View session history.
 * Every figure is lib/week-report's, whose doc comment says what each counts.
 */
export default function ReviewScreen() {
  return (
    <BirdStage>
      <Review />
    </BirdStage>
  );
}

/** Weeks read for the trend. */
const TREND_WEEKS = 10;
/** Open goals shown, nearest first (planStatus's order); the rest are on Goals. */
const GOALS_SHOWN = 2;
/** Surahs shown in an opened retention group before "Show all". */
const SURAHS_SHOWN = 12;
/** Memorized sections before retention's groups are also said as percentages: fewer reads better as counts alone. */
const SECTIONS_FOR_SHARE = 10;
/** Scrolled this far, the bar takes the page's title. */
const TITLE_AT = 64;
const TITLE = 'Weekly insights';

const MARK = MARK_OF;
const DAY_SAID: Record<DayState, string> = { recited: 'recited', freeze: 'kept by a freeze', missed: NO_RECITATION.toLowerCase(), rest: 'rest day', lighter: 'lighter day', today: 'nothing recited yet', ahead: 'upcoming', before: 'before your first session', unknown: 'set days not tracked yet', travel: 'passed over by a time zone change' };
const weekdayShort = (key: string) => new Date(Number(key.slice(0, 4)), Number(key.slice(5, 7)) - 1, Number(key.slice(8)), 12).toLocaleDateString(undefined, { weekday: 'short' });

const HEALTH_TONE: Record<Health, HueName> = { strong: 'emerald', developing: 'sand', attention: 'coral' };
const HEALTH_SYMBOL = { attention: 'exclamationmark.circle', developing: 'circle.lefthalf.filled', strong: 'checkmark.circle' } as const;
/** Retention's key, after a count of sections: "2 need attention". */
const KEY_WORD: Record<Health, string> = { strong: 'strong', developing: 'developing', attention: 'need attention' };
const RATING_WORD = { solid: 'Solid', shaky: 'Shaky', weak: 'Forgot' } as const;
const RATING_MARK = { solid: 'checkmark.circle.fill', shaky: 'minus.circle.fill', weak: 'xmark.circle.fill' } as const;

type MeasureLook = { value: Measure; label: string; unit: readonly [string, string]; tone: HueName };
const MEASURES: readonly MeasureLook[] = [
  { value: 'memorized', label: 'Memorized', unit: ['ayah memorized', 'ayahs memorized'], tone: kindHue.new },
  { value: 'reviewed', label: 'Reviewed', unit: ['section reviewed', 'sections reviewed'], tone: kindHue.old },
  { value: 'read', label: 'Read', unit: ['page equivalent read', 'page equivalents read'], tone: readHue },
  { value: 'days', label: 'Days', unit: ['day recited', 'days recited'], tone: 'emerald' },
];

const plural = (n: number, one: string, many: string) => `${figure(n)} ${n === 1 ? one : many}`;

function Review() {
  const { width } = useWindowDimensions();
  const lines = useLines();
  const { log, now, settings, frozenDays, pausedDays, snapshot, agenda, weekEntries, schedule, travel, goals: storeGoals } = useStore();
  const travelDays = useMemo(() => new Set(travel), [travel]);
  const today = dayKey(now);
  // The dev bench's made-up weeks (`?preview=mixed|review|reading|past|perfect|one`, `below=1|<points>`); never in a release.
  const { preview: asked, below } = useLocalSearchParams<{ preview?: string; below?: string }>();
  const preview = __DEV__ && WEEK_PREVIEWS.includes(asked as WeekPreview) ? previewRows(asked as WeekPreview, today) : null;
  const [day, setDay] = useState(() => (preview && PAST_PREVIEWS.includes(asked as WeekPreview) ? shiftDay(today, -7) : today));
  const period = periodOf('week', day);
  const thisWeek = periodOf('week', today);
  const current = period.start === thisWeek.start;
  const logBegan = useMemo(() => beganOn(log), [log]);
  const began = preview ? preview.began : logBegan;
  const firstWeek = began ? periodOf('week', began).start : thisWeek.start;
  const hifz = settings.hifz !== false;

  // The week's rows with their undo records, and the weeks before (trend, comparisons), read from the log. While a
  // newer read of the same weeks is on its way (the log changed), the last rows stay shown: the page never blanks.
  const from = shiftDay(period.start, -7 * (TREND_WEEKS - 1));
  const weeks = `${from}|${period.end}`;
  const [read, setRead] = useState<{ key: string; weeks: string; rows: DetailRow[] } | 'failed' | null>(null);
  const key = `${weeks}|${log.length}|${log[log.length - 1]?.at ?? 0}`;
  const load = useCallback(() => {
    let live = true;
    (preview ? Promise.resolve(preview.rows) : weekEntries(from, period.end))
      .then((rows) => live && setRead({ key, weeks, rows }))
      .catch(() => live && setRead('failed'));
    return () => {
      live = false;
    };
    // The preview's rows are made from today's date only: the same each render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [weekEntries, from, period.end, key, asked]);
  useEffect(() => load(), [load]);
  const rows = read && read !== 'failed' && read.weeks === weeks ? read.rows : null;

  const input = useMemo((): Omit<WeekInput, 'day'> | null => {
    if (!rows) return null;
    const known = snapshot.state;
    // The days set as they were on each day (lib/schedule); with none kept yet (a preview), today's.
    const setOn = daysShown(schedule, settings.days, today, travelDays);
    // The perfect week reads an untracked day by the earliest set days known, as the streak does (lib/schedule daysAsSet).
    return { rows, today, activeDays: setOn, earliestDays: schedule[0]?.days ?? settings.days, frozenDays, pausedDays, travelDays, began, memorizedNow: (id) => known[id] === 2 };
  }, [rows, today, settings.days, schedule, frozenDays, pausedDays, travelDays, began, snapshot.state]);
  const report = useMemo(() => (input ? weekReport({ ...input, day: period.start }) : null), [input, period.start]);
  const before = useMemo(() => (input ? weekReport({ ...input, day: shiftDay(period.start, -7) }) : null), [input, period.start]);
  // Only weeks since the reciter began: nothing before there was anything.
  const trend = useMemo(() => (input ? weekTrend({ ...input, day: period.start, count: TREND_WEEKS }).filter((w) => w.start >= firstWeek) : []), [input, period.start, firstWeek]);

  // Where things stand now (lib/health, planStatus): no snapshots of the past are kept, so these are always now.
  const retention = useMemo(() => (hifz ? retentionNow(passageOutlook(snapshot, settings, now, agenda), now) : null), [hifz, snapshot, settings, now, agenda]);
  // Goals beside the week holding today only: a goal's progress in an earlier week is not kept, and today's count beside it would read as that week's.
  // The store's own standing of the goals (planStatus at the day's start, with the outlook: Q-002), as Goals and Today say it.
  const goals = useMemo(() => (current && hifz ? storeGoals.filter((g) => g.status !== 'met') : []), [current, hifz, storeGoals]);
  const insight = useMemo(() => (report ? weekInsight(report, trend, retention?.surahs ?? []) : null), [report, trend, retention]);

  // null: as it comes (Needs attention open when it holds a few); 'none': every group closed by hand.
  const [open, setOpen] = useState<Health | 'none' | null>(null);
  const [all, setAll] = useState(false);
  const attentionSurahs = retention?.surahs.filter((s) => s.health === 'attention').length ?? 0;
  const opened = open === 'none' ? null : (open ?? (attentionSurahs > 0 && attentionSurahs <= SURAHS_SHOWN ? 'attention' : null));
  // Reading is a measure only for a reciter who reads (any reading in the weeks shown).
  const reads = trend.some((w) => (w.pages ?? 0) > 0);
  const measures = MEASURES.filter((m) => (m.value === 'read' ? reads : m.value === 'days' || hifz));
  const [measure, setMeasure] = useState<Measure>(hifz ? 'memorized' : 'days');
  const shownMeasure = measures.find((m) => m.value === measure) ?? measures[0];

  const scroller = useRef<ComponentRef<typeof ScrollView>>(null);
  // The bar's title once the large one has scrolled away: set only as the line is crossed, never per event.
  const [titled, setTitled] = useState(false);
  const onScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const past = e.nativeEvent.contentOffset.y > TITLE_AT;
    if (past !== titled) setTitled(past);
  };
  const inner = Math.min(width, 560) - margin.screen * 2 - space.l * 2;
  const cell = Math.floor(inner / 7);
  const step = (to: string) => {
    const next = periodOf('week', to);
    setDay(next.start);
    setOpen(null);
    setAll(false);
    announce(`${next.label}${next.start === thisWeek.start ? ', this week' : ''}`);
  };
  const history = (kind?: ActivityKind) => router.push({ pathname: '/history', params: { week: period.start, ...(kind ? { kind: kind === 'relearn' ? 'new' : kind } : {}) } });
  const consistency = report ? consistencyHeadline(report, today) : null;
  const quality = report ? qualitySummary(report.ratings, before?.ratings ?? null) : null;
  const readActivity = report?.activity.find((a) => a.kind === 'read');
  const status = current ? 'This week' : 'Completed week';
  const canBack = period.start > firstWeek;

  // What the week added, each in its own unit; a figure that maps to sessions opens them in History.
  const stats: StatProps[] = [];
  if (report && report.sessions) {
    if (hifz && report.newAyahs !== null) stats.push({ value: figure(report.newAyahs), label: report.newAyahs === 1 ? 'Ayah memorized' : 'Ayahs memorized', tone: report.newAyahs ? 'gold' : undefined, onPress: report.activity.some((a) => a.kind === 'new') ? () => history('new') : undefined });
    if (hifz && report.relearnedAyahs) stats.push({ value: figure(report.relearnedAyahs), label: report.relearnedAyahs === 1 ? 'Ayah relearned' : 'Ayahs relearned', onPress: () => history('relearn') });
    if (hifz && report.sections !== null) stats.push({ value: figure(report.sections), label: report.sections === 1 ? 'Section reviewed' : 'Sections reviewed', onPress: report.sections ? () => history() : undefined });
    if (readActivity && readActivity.pages !== null) stats.push({ value: quantity(readActivity.pages), label: readActivity.pages === 1 ? 'Page equivalent read' : 'Page equivalents read', onPress: () => history('read') });
    stats.push({ value: figure(report.sessions), label: report.sessions === 1 ? 'Session' : 'Sessions', onPress: () => history() });
    stats.push({ value: figure(report.noor), label: 'Noor' });
  }

  return (
    <SafeAreaView style={styles.screen}>
      <NavBar title={titled ? TITLE : undefined} onBack={() => router.back()} />
      <ScrollView
        ref={scroller}
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
        scrollEventThrottle={32}
        onScroll={onScroll}
        // The dev bench's `below=1` (the page's foot) or `below=<points>`: what is under the fold.
        onContentSizeChange={__DEV__ && below ? () => (below === '1' ? scroller.current?.scrollToEnd({ animated: false }) : scroller.current?.scrollTo({ y: Number(below), animated: false })) : undefined}>
        <View style={styles.head}>
          <Txt variant="display" accessibilityRole="header">
            {TITLE}
          </Txt>
          {/* The week in view: its dates, whether it is this week, and the steppers (always drawn; disabled at either end). */}
          <View style={styles.dates}>
            <View style={styles.grow} accessible accessibilityLabel={`${period.label}, ${status.toLowerCase()}`}>
              <Txt variant="label" style={styles.semibold}>
                {period.label}
              </Txt>
              <Txt variant="caption" tone={current ? 'emerald' : 'muted'} style={current ? styles.semibold : undefined}>
                {status}
              </Txt>
            </View>
            <Stepper symbol="chevron.left" label="Previous week" disabled={!canBack} onPress={() => step(shiftDay(period.start, -7))} />
            <Stepper symbol="chevron.right" label="Next week" disabled={current} onPress={() => step(shiftDay(period.start, 7))} />
          </View>
          {/* From an earlier week, the way back in one tap (under the dates, so they never wrap on a small phone). */}
          {!current ? (
            <View style={styles.back}>
              <Button kind="text" small symbol="calendar" label="Go to this week" onPress={() => step(today)} />
            </View>
          ) : null}
        </View>

        <Notice text={read === 'failed' ? 'This week could not be read. Go back and open it again.' : null} />

        {/* 1. Weekly consistency: the headline, the planned days under it, each day's mark. */}
        <View style={[styles.surface, { borderColor: lines.hairline }]}>
          {report && consistency ? (
            <>
              <View accessible accessibilityLabel={consistency.spoken} style={styles.words}>
                <Txt variant="title">{consistency.headline}</Txt>
                <Txt variant="caption">{consistency.line}</Txt>
              </View>
              <WeekStrip
                days={report.days.map((d) => d.day)}
                style={styles.strip}
                keyOf={(k) => k}
                slotOf={(k, i) => ({
                  disabled: report.days[i].state === 'ahead' || report.days[i].state === 'before',
                  accessibilityLabel: `${daySpoken(k)}${k === today ? ', today' : ''}, ${DAY_SAID[report.days[i].state]}`,
                  accessibilityHint: 'Opens this day in History',
                  onPress: () => {
                    feel.select();
                    router.push({ pathname: '/history', params: { day: k } });
                  },
                  style: [styles.day, { width: cell }],
                })}
                renderDay={(k, i) => (
                  <>
                    <View style={styles.markBox}>
                      <DayMark state={MARK[report.days[i].state]} size={26} />
                    </View>
                    <Txt variant="small" numberOfLines={1} adjustsFontSizeToFit style={[styles.letter, report.days[i].state === 'recited' || k === today ? { color: color.text } : null]}>
                      {weekdayShort(k)}
                    </Txt>
                    <View style={[styles.todayDot, k === today && { backgroundColor: color.text }]} />
                  </>
                )}
              />
              <CalendarLegend states={[...new Set(statesDrawn(report).map((s) => MARK[s]))]} />
            </>
          ) : read === 'failed' ? null : (
            // While the week is read: the surface keeps its place, nothing invented in it.
            <View style={styles.reading} accessibilityLabel="Reading this week" accessible />
          )}
        </View>

        {insight ? (
          // Hudhud's one observation (lib/week-report weekInsight): only what the figures do not say.
          <View style={[styles.insight, { borderColor: lines.hairline }, insight.title ? { backgroundColor: hue.coral.wash } : null]}>
            <Bird mood={insight.mood} size={64} />
            <View style={styles.grow}>
              {insight.title ? (
                <>
                  <Txt variant="micro" tone="muted">
                    Your next focus
                  </Txt>
                  <Txt variant="card">{insight.title}</Txt>
                </>
              ) : null}
              <Txt variant={insight.title ? 'caption' : 'label'} style={insight.title ? { color: color.text } : null}>
                {insight.text}
              </Txt>
              {insight.juz ? <Button kind="text" small label="View material" onPress={() => router.push({ pathname: '/juz/[juz]', params: { juz: String(insight.juz) } })} /> : null}
            </View>
          </View>
        ) : null}

        {/* 2. Weekly activity: what the week added. */}
        {stats.length ? (
          <View style={styles.section}>
            <SectionHeader title="Activity" large />
            <View style={[styles.surface, styles.grid, { borderColor: lines.hairline }]}>
              {stats.map((s) => (
                <Stat key={s.label} {...s} />
              ))}
            </View>
          </View>
        ) : null}

        {/* 3. Recitation quality: the ratings, shares only from enough of them. */}
        {report && quality && quality.rated ? (
          <View style={styles.section}>
            <SectionHeader title="Recitation quality" large />
            <View style={[styles.surface, { borderColor: lines.hairline }]}>
              <View accessible accessibilityLabel={`${quality.spoken}${quality.comparison ? ` ${quality.comparison}` : ''}`} style={styles.words}>
                <Txt variant="card">{quality.headline}</Txt>
                {quality.comparison ? <Txt variant="caption">{quality.comparison}</Txt> : null}
              </View>
              <ShareBar
                spoken={quality.spoken}
                segments={(['solid', 'shaky', 'weak'] as const).map((r) => ({ key: r, tone: ratingHue[r], value: report.ratings[r], label: RATING_WORD[r], symbol: RATING_MARK[r] }))}
              />
              {readActivity ? <Txt variant="caption">Reading is not rated.</Txt> : null}
            </View>
          </View>
        ) : null}

        {/* 4. Open goals: now, beside the week holding today only. */}
        {goals.length ? (
          <View style={styles.section}>
            <SectionHeader title="Goals" large />
            <GroupedList led>
              {goals.slice(0, GOALS_SHOWN).map((g) => (
                <ListRow
                  key={g.goal.id}
                  strong
                  leading={<PlainTile symbol="target" />}
                  title={g.title}
                  subtitle={`${countLine(g)} · ${GOAL_WORD[g.status]}`}
                  spoken={`${g.title}, ${countLine(g)}, ${GOAL_WORD[g.status]}`}
                  trailing={<ProgressBar value={g.count.total ? g.count.kept / g.count.total : 0} width={56} />}
                  onPress={() => router.push('/goals')}
                />
              ))}
              {goals.length > GOALS_SHOWN ? <ListRow key="all" title="All goals" detail={`${goals.length - GOALS_SHOWN} more`} onPress={() => router.push('/goals')} /> : null}
            </GroupedList>
          </View>
        ) : null}

        {/* 5. Retention: now, on any week; beside an earlier week labelled as today's, never as that week's. */}
        {retention && retention.surahs.length ? <Retention retention={retention} current={current} opened={opened} all={all} onOpen={(h) => (setOpen(h), setAll(false))} onAll={() => setAll(true)} /> : null}

        {/* 6. Progress over time. */}
        {report && (hifz || reads) ? (
          <View style={styles.section}>
            <SectionHeader title="Progress over time" large />
            {trend.length > 1 ? (
              <>
                {measures.length > 1 ? <SegmentedControl options={measures.map((m) => ({ value: m.value, label: m.label }))} value={shownMeasure.value} onChange={setMeasure} accessibilityLabel="Measure" /> : null}
                <View style={[styles.surface, { borderColor: lines.hairline }]}>
                  <Progress weeks={trend} measure={shownMeasure} chosen={period.start} current={thisWeek.start} width={inner} onWeek={step} />
                </View>
              </>
            ) : (
              <Txt variant="caption">Your weeks are compared here from your second week.</Txt>
            )}
          </View>
        ) : null}

        {report && !report.sessions && current ? <Button label="Go to Today" onPress={() => router.navigate('/')} /> : <Button kind="outline" label="View session history" onPress={() => history()} />}
      </ScrollView>
    </SafeAreaView>
  );
}

/**
 * Previous or next week: an icon button that stays drawn when it cannot go (dimmed and said "dimmed" by VoiceOver),
 * so the dates never shift and the end of the weeks is visible. Composed here: the shared IconButton has no
 * disabled state yet.
 */
function Stepper({ symbol, label, disabled, onPress }: { symbol: SFSymbol; label: string; disabled: boolean; onPress: () => void }) {
  const press = useGuardedPress(() => {
    feel.select();
    onPress();
  }, true);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      hitSlop={4}
      onPress={press}
      style={({ pressed }) => [styles.stepper, { opacity: disabled ? opacity.disabled : pressed ? opacity.pressed : 1 }]}>
      <SymbolView accessible={false} name={symbol} size={icon.l} weight="semibold" tintColor={color.text} />
    </Pressable>
  );
}

type StatProps = { value: string; label: string; tone?: HueName; onPress?: () => void };

/** One figure of the week's activity: the value, what it counts under it; when it maps to sessions, it opens them. */
function Stat({ value, label, tone, onPress }: StatProps) {
  const press = useGuardedPress(
    onPress
      ? () => {
          feel.select();
          onPress();
        }
      : null,
  );
  const body = (
    <>
      <Txt variant="heading" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6} style={tone ? { color: hue[tone].text } : undefined}>
        {value}
      </Txt>
      <View style={styles.statLabel}>
        <Txt variant="caption" style={styles.grow}>
          {label}
        </Txt>
        {onPress ? <SymbolView accessible={false} name="chevron.right" size={icon.xs} weight="semibold" tintColor={color.faint} /> : null}
      </View>
    </>
  );
  if (!press) {
    return (
      <View style={styles.stat} accessible accessibilityLabel={`${value} ${label}`}>
        {body}
      </View>
    );
  }
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`${value} ${label}`} accessibilityHint="Opens these sessions in History" onPress={press} style={({ pressed }) => [styles.stat, pressed && { opacity: opacity.pressedFace }]}>
      {body}
    </Pressable>
  );
}

/**
 * Retention now (lib/health retentionNow): sections with memorized ayahs (the plan's outlook: a section partly
 * memorized is in it, so this is not overview()'s count of sections kept in full, and says so) by group, then the surahs,
 * attention first.
 */
function Retention({
  retention,
  current,
  opened,
  all,
  onOpen,
  onAll,
}: {
  retention: ReturnType<typeof retentionNow>;
  current: boolean;
  opened: Health | null;
  all: boolean;
  onOpen: (h: Health | 'none') => void;
  onAll: () => void;
}) {
  const lines = useLines();
  const counts = retention.sections;
  const total = counts.strong + counts.developing + counts.attention;
  const shares = total >= SECTIONS_FOR_SHARE ? wholeShares({ solid: counts.strong, shaky: counts.developing, weak: counts.attention }) : null;
  const share: Record<Health, number | null> = { strong: shares?.solid ?? null, developing: shares?.shaky ?? null, attention: shares?.weak ?? null };
  const word = (h: Health) => (counts[h] === 1 && h === 'attention' ? 'needs attention' : KEY_WORD[h]);
  const said = (['strong', 'developing', 'attention'] as const).filter((h) => counts[h]).map((h) => `${counts[h]} ${word(h)}${share[h] !== null ? `, ${share[h]}%` : ''}`);
  return (
    <View style={styles.section}>
      <SectionHeader title={current ? 'Retention health' : 'Retention now'} large />
      <Txt variant="caption">{current ? 'Strong sections have held over spaced reviews. Those needing attention are slipping or overdue.' : 'As of today. Retention is not recorded for past weeks.'}</Txt>
      <View style={[styles.surface, { borderColor: lines.hairline }]}>
        {/* Every section with a memorized ayah (the plan's outlook), not overview()'s sections kept in full: said so. */}
        <Txt variant="card">{plural(total, 'section with memorized ayahs', 'sections with memorized ayahs')}</Txt>
        <ShareBar
          spoken={`${plural(total, 'section with memorized ayahs', 'sections with memorized ayahs')}${current ? '' : ' as of today'}: ${said.join('; ')}`}
          segments={(['strong', 'developing', 'attention'] as const).map((h) => ({ key: h, tone: HEALTH_TONE[h], value: counts[h], label: share[h] !== null ? `${word(h)} (${share[h]}%)` : word(h), symbol: HEALTH_SYMBOL[h] }))}
        />
      </View>
      <Txt variant="micro" tone="muted" accessibilityRole="header">
        By surah
      </Txt>
      <GroupedList>
        {(['attention', 'developing', 'strong'] as const).flatMap((h) => {
          const list = retention.surahs.filter((s) => s.health === h);
          if (!list.length) return [];
          const isOpen = opened === h;
          const shown = isOpen ? (all ? list : list.slice(0, SURAHS_SHOWN)) : [];
          return [
            <ListRow key={h} strong symbol={HEALTH_SYMBOL[h]} symbolTone={HEALTH_TONE[h]} title={HEALTH_WORD[h]} detail={plural(list.length, 'surah', 'surahs')} expanded={isOpen} onPress={() => onOpen(isOpen ? 'none' : h)} />,
            ...shown.map((s) => <ListRow key={`${h}-${s.surah}`} title={surahs[s.surah - 1].en} subtitle={surahLine(s)} onPress={() => router.push({ pathname: '/juz/[juz]', params: { juz: String(s.juz) } })} />),
            ...(isOpen && !all && list.length > SURAHS_SHOWN ? [<ListRow key={`${h}-all`} title={`Show all ${list.length}`} onPress={onAll} />] : []),
          ];
        })}
      </GroupedList>
    </View>
  );
}

/**
 * One measure over the weeks: the week in view's exact value ("so far" while it is this week), the average of the
 * complete weeks before it (never a partial week among them), and the bars. A tap on a bar opens that week.
 */
function Progress({ weeks, measure, chosen, current, width, onWeek }: { weeks: ReturnType<typeof weekTrend>; measure: MeasureLook; chosen: string; current: string; width: number; onWeek: (start: string) => void }) {
  const mine = weeks.find((w) => w.start === chosen);
  const value = mine ? valueOf(mine, measure.value) : null;
  const average = averageBefore(weeks, chosen, measure.value);
  const say = (n: number) => (measure.value === 'read' ? quantity(n) : figure(n));
  const said = value === null ? null : `${say(value)} ${value === 1 ? measure.unit[0] : measure.unit[1]}${mine?.current ? ' so far' : ''}`;
  const against = average === null ? null : `Average of the complete weeks before: ${quantity(average)}`;
  return (
    <View style={styles.progress}>
      {said ? (
        <View accessible accessibilityLabel={`${mine ? `Week of ${mine.label}` : ''}, ${said}${against ? `. ${against}` : ''}`} style={styles.words}>
          <Txt variant="card">{said}</Txt>
          {against ? <Txt variant="caption">{against}</Txt> : null}
        </View>
      ) : (
        <Txt variant="caption">Not known for this week: some sessions were recorded before the app kept their details.</Txt>
      )}
      <WeekTrend
        weeks={weeks.map((w) => ({ start: w.start, counts: [valueOf(w, measure.value) ?? 0] }))}
        kinds={[{ key: measure.value, tone: measure.tone, label: measure.label }]}
        unit={measure.unit}
        format={say}
        width={width}
        chosen={chosen}
        current={current}
        onWeek={onWeek}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.canvas },
  content: { paddingHorizontal: margin.screen, paddingBottom: space.xxxl, gap: space.xl },
  head: { gap: space.xs },
  dates: { flexDirection: 'row', alignItems: 'center', gap: space.xxs },
  back: { alignItems: 'flex-start' },
  stepper: { width: control.minTouch, height: control.minTouch, alignItems: 'center', justifyContent: 'center' },
  grow: { flex: 1 },
  words: { gap: space.xxs },
  semibold: { fontFamily: face.semibold },
  surface: { backgroundColor: color.raised, borderRadius: radius.soft, borderCurve: 'continuous', borderWidth: stroke.hair, padding: space.l, gap: space.m },
  strip: { flex: 0, justifyContent: 'space-between' },
  day: { alignItems: 'center', gap: space.xxs, minHeight: control.minTouch },
  markBox: { height: 30, alignItems: 'center', justifyContent: 'center' },
  letter: { fontFamily: face.semibold, color: color.muted },
  todayDot: { width: 4, height: 4, borderRadius: radius.full },
  reading: { height: 160 },
  insight: { flexDirection: 'row', alignItems: 'center', gap: space.m, borderRadius: radius.soft, borderCurve: 'continuous', padding: space.m, borderWidth: stroke.hair },
  section: { gap: space.m },
  grid: { flexDirection: 'row', flexWrap: 'wrap', rowGap: space.l, columnGap: space.l },
  stat: { flexBasis: '40%', flexGrow: 1, gap: space.xxs, minHeight: control.minTouch, justifyContent: 'center' },
  statLabel: { flexDirection: 'row', alignItems: 'center', gap: space.xs },
  progress: { gap: space.m },
});
