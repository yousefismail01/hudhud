import { useLocalSearchParams } from 'expo-router';
import { type ComponentRef, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { type NativeScrollEvent, type NativeSyntheticEvent, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { surahs } from '@/data/quran';
import { countLine } from '@/lib/goal-words';
import { GOAL_WORD } from '@/lib/goals';
import { HEALTH_WORD, type Health, retentionNow, surahLine } from '@/lib/health';
import { periodOf } from '@/lib/history';
import { daysShown } from '@/lib/schedule';
import { passageOutlook, planStatus } from '@/lib/plan';
import { router } from '@/lib/router';
import { beganOn, daySpoken, NO_RECITATION } from '@/lib/shown';
import { dayKey, shiftDay } from '@/lib/strength';
import {
  type ActivityKind,
  averageBefore,
  consistencyWords,
  type DayState,
  type DetailRow,
  figure,
  type Measure,
  previewRows,
  quantity,
  statesDrawn,
  valueOf,
  weekInsight,
  type WeekPreview,
  WEEK_PREVIEWS,
  weekReport,
  type WeekInput,
  weekTrend,
} from '@/lib/week-report';
import { useStore } from '@/state/store';
import { Bird, BirdStage } from '@/ui/bird';
import { CalendarLegend, DayMark, type DayState as MarkState } from '@/ui/calendar';
import { SegmentedControl } from '@/ui/controls';
import { Button, feel, IconButton, NavBar } from '@/ui/core';
import { GroupedList, KindTile, ListRow, PlainTile } from '@/ui/list';
import { ProgressBar, ProgressRing, SectionHeader, ShareBar, WeekStrip } from '@/ui/stats';
import { announce, Notice } from '@/ui/states';
import { READING_SYMBOL, symbolOf } from '@/ui/task-look';
import { color, hue, type HueName, kindHue, margin, radius, ratingHue, readHue, space, stroke, useLines } from '@/ui/tokens';
import { WeekTrend } from '@/ui/trend';
import { face, Txt } from '@/ui/type';

/**
 * Weekly insights (owner's redesign and refinement, 2026-12-02): understanding a week, where Today is for doing and
 * History for finding a session. Top to bottom:
 * - the week and its dates, with previous / next (never past this week or before the first session);
 * - the overview: days recited against days planned so far, as a ring and one sentence, each day's mark, and what the
 *   week added (ayahs memorized, sections reviewed), with sessions and Noor quieter under them;
 * - Hudhud's one observation, when there is one: the next focus (a surah the plan marks slipping or overdue), a
 *   surah completed, a best, better ratings;
 * - what was done, kind by kind, each in its own unit; how sessions were rated;
 * - beside the week holding today only, retention health (now: nothing of the past is kept to show it then) and
 *   open goals;
 * - progress over time (memorized, reviewed or days, ten weeks, the week in view outlined, the average of the
 *   complete weeks before it);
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

/** Weeks read for the trend and Hudhud's comparisons. */
const TREND_WEEKS = 10;
/** Open goals shown, nearest first (planStatus's order); the rest are on Goals. */
const GOALS_SHOWN = 2;
/** Surahs shown in an opened retention group before "Show all". */
const SURAHS_SHOWN = 12;
/** Scrolled this far, the bar takes the page's title. */
const TITLE_AT = 64;

const MARK: Record<DayState, MarkState> = { recited: 'recited', freeze: 'frozen', missed: 'none', rest: 'rest', lighter: 'rest', today: 'open', ahead: 'future', before: 'before', unknown: 'untracked', travel: 'travel' };
const DAY_SAID: Record<DayState, string> = { recited: 'recited', freeze: 'kept by a freeze', missed: NO_RECITATION.toLowerCase(), rest: 'rest day', lighter: 'lighter day', today: 'nothing recited yet', ahead: 'upcoming', before: 'before your first session', unknown: 'set days not tracked yet', travel: 'passed over by a time zone change' };
const weekdayShort = (key: string) => new Date(Number(key.slice(0, 4)), Number(key.slice(5, 7)) - 1, Number(key.slice(8)), 12).toLocaleDateString(undefined, { weekday: 'short' });

const KIND_LABEL: Record<ActivityKind, string> = { old: 'Old review', recent: 'Recent review', new: 'New ayahs', relearn: 'Relearning', rescue: 'Rescue', read: 'Reading' };
const KIND_TONE: Record<ActivityKind, HueName> = { ...kindHue, relearn: 'coral', read: readHue };
const kindSymbol = (k: ActivityKind) => (k === 'read' ? READING_SYMBOL : symbolOf(k === 'relearn' ? { kind: 'new', relearn: true } : { kind: k }));

const HEALTH_TONE: Record<Health, HueName> = { strong: 'emerald', developing: 'sand', attention: 'coral' };
const HEALTH_SYMBOL = { attention: 'exclamationmark.circle', developing: 'circle.lefthalf.filled', strong: 'checkmark.circle' } as const;
/** Retention's key, after a count of sections: "2 need attention". */
const KEY_WORD: Record<Health, string> = { strong: 'strong', developing: 'developing', attention: 'need attention' };
const RATING_WORD = { solid: 'Solid', shaky: 'Shaky', weak: 'Forgot' } as const;
const RATING_MARK = { solid: 'checkmark.circle.fill', shaky: 'minus.circle.fill', weak: 'xmark.circle.fill' } as const;

const MEASURES: { value: Measure; label: string; unit: readonly [string, string]; tone: HueName }[] = [
  { value: 'memorized', label: 'Memorized', unit: ['ayah memorized', 'ayahs memorized'], tone: kindHue.new },
  { value: 'reviewed', label: 'Reviewed', unit: ['section reviewed', 'sections reviewed'], tone: kindHue.old },
  { value: 'days', label: 'Days', unit: ['day recited', 'days recited'], tone: 'emerald' },
];

const plural = (n: number, one: string, many: string) => `${figure(n)} ${n === 1 ? one : many}`;

function Review() {
  const { width } = useWindowDimensions();
  const lines = useLines();
  const { log, now, settings, frozenDays, pausedDays, snapshot, agenda, weekEntries, schedule, travel } = useStore();
  const travelDays = useMemo(() => new Set(travel), [travel]);
  const today = dayKey(now);
  // The dev bench's made-up weeks (`?preview=mixed|review|reading|past`, `below=1|<points>`); never in a release.
  const { preview: asked, below } = useLocalSearchParams<{ preview?: string; below?: string }>();
  const preview = __DEV__ && WEEK_PREVIEWS.includes(asked as WeekPreview) ? previewRows(asked as WeekPreview, today) : null;
  const [day, setDay] = useState(() => (asked === 'past' && preview ? shiftDay(today, -7) : today));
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
    return { rows, today, activeDays: setOn, frozenDays, pausedDays, travelDays, began, memorizedNow: (id) => known[id] === 2 };
  }, [rows, today, settings.days, schedule, frozenDays, pausedDays, travelDays, began, snapshot.state]);
  const report = useMemo(() => (input ? weekReport({ ...input, day: period.start }) : null), [input, period.start]);
  // Only weeks since the reciter began: nothing before there was anything.
  const trend = useMemo(() => (input ? weekTrend({ ...input, day: period.start, count: TREND_WEEKS }).filter((w) => w.start >= firstWeek) : []), [input, period.start, firstWeek]);

  // Where things stand now: only beside the week holding today (nothing of the past is kept to show them then).
  const retention = useMemo(() => (current && hifz ? retentionNow(passageOutlook(snapshot, settings, now, agenda), now) : null), [current, hifz, snapshot, settings, now, agenda]);
  const goals = useMemo(() => (current && hifz ? planStatus(snapshot, settings, now, agenda).goals.filter((g) => g.status !== 'met') : []), [current, hifz, snapshot, settings, now, agenda]);
  const insight = useMemo(() => {
    if (!input || !report) return null;
    const before = weekReport({ ...input, day: shiftDay(period.start, -7) });
    return weekInsight(report, before, trend, retention?.surahs ?? []);
  }, [input, report, period.start, trend, retention]);

  // null: as it comes (Needs attention open when it holds a few); 'none': every group closed by hand.
  const [open, setOpen] = useState<Health | 'none' | null>(null);
  const [all, setAll] = useState(false);
  const attentionSurahs = retention?.surahs.filter((s) => s.health === 'attention').length ?? 0;
  const opened = open === 'none' ? null : (open ?? (attentionSurahs > 0 && attentionSurahs <= SURAHS_SHOWN ? 'attention' : null));
  const [measure, setMeasure] = useState<Measure>(hifz ? 'memorized' : 'days');
  const measures = hifz ? MEASURES : MEASURES.filter((m) => m.value === 'days');
  const shownMeasure = measures.find((m) => m.value === measure) ?? measures[0];

  const scroller = useRef<ComponentRef<typeof ScrollView>>(null);
  // The bar's title once the large one has scrolled away: set only as the line is crossed, never per event.
  const [titled, setTitled] = useState(false);
  const onScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const past = e.nativeEvent.contentOffset.y > TITLE_AT;
    if (past !== titled) setTitled(past);
  };
  const cell = Math.floor((Math.min(width, 560) - margin.screen * 2 - space.l * 2) / 7);
  const step = (to: string) => {
    const next = periodOf('week', to);
    setDay(next.start);
    setOpen(null);
    setAll(false);
    announce(`${next.label}${next.start === thisWeek.start ? ', this week' : ''}`);
  };
  const history = (kind?: ActivityKind) => router.push({ pathname: '/history', params: { week: period.start, ...(kind ? { kind: kind === 'relearn' ? 'new' : kind } : {}) } });
  const consistency = report ? consistencyWords(report, today) : null;
  const ratings = report ? report.ratings.solid + report.ratings.shaky + report.ratings.weak : 0;
  const pages = report?.activity.find((a) => a.kind === 'read')?.pages ?? null;
  const status = current ? 'This week so far' : 'Completed week';

  return (
    <SafeAreaView style={styles.screen}>
      <NavBar title={titled ? 'Your week' : undefined} onBack={() => router.back()} />
      <ScrollView
        ref={scroller}
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
        scrollEventThrottle={32}
        onScroll={onScroll}
        // The dev bench's `below=1` (the page's foot) or `below=<points>`: what is under the fold.
        onContentSizeChange={__DEV__ && below ? () => (below === '1' ? scroller.current?.scrollToEnd({ animated: false }) : scroller.current?.scrollTo({ y: Number(below), animated: false })) : undefined}>
        <View style={styles.head}>
          <Txt variant="display" accessibilityRole="header" accessibilityLabel={`Your week, ${period.label}, ${status.toLowerCase()}`}>
            Your week
          </Txt>
          <View style={styles.dates}>
            <View style={styles.grow} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
              <Txt variant="label" style={styles.semibold}>
                {period.label}
              </Txt>
              <Txt variant="caption">{status}</Txt>
            </View>
            {period.start > firstWeek ? <IconButton symbol="chevron.left" label="Previous week" onPress={() => step(shiftDay(period.start, -7))} repeat /> : <View style={styles.iconSpace} />}
            {!current ? <IconButton symbol="chevron.right" label="Next week" onPress={() => step(shiftDay(period.start, 7))} repeat /> : <View style={styles.iconSpace} />}
          </View>
        </View>

        <Notice text={read === 'failed' ? 'This week could not be read. Go back and open it again.' : null} />

        {/* The overview: the days, then what the week added. */}
        <View style={[styles.surface, { borderColor: lines.hairline }]}>
          {report && consistency ? (
            <>
              <View style={styles.headline} accessible accessibilityLabel={`${consistency.headline}. ${consistency.line}`}>
                <ProgressRing value={consistency.share} size={52} width={6} />
                <View style={styles.grow}>
                  <Txt variant="title">{consistency.headline}</Txt>
                  <Txt variant="caption">{consistency.line}</Txt>
                </View>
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
              {report.sessions ? (
                <>
                  <View style={[styles.rule, { backgroundColor: lines.hairline }]} />
                  <View style={styles.figures}>
                    {hifz && report.newAyahs !== null ? <Big value={figure(report.newAyahs)} unit={report.newAyahs === 1 ? 'ayah' : 'ayahs'} label="memorized" tone={report.newAyahs ? 'gold' : undefined} /> : null}
                    {hifz && report.sections !== null ? <Big value={figure(report.sections)} unit={report.sections === 1 ? 'section' : 'sections'} label="reviewed" /> : null}
                    {!hifz && pages !== null ? <Big value={quantity(pages)} unit={pages === 1 ? 'page equivalent' : 'page equivalents'} label="read" /> : null}
                  </View>
                  {/* Rewards stay under what the week added. */}
                  <Txt variant="caption" accessibilityLabel={`${plural(report.sessions, 'session', 'sessions')}, ${figure(report.noor)} Noor earned`}>
                    {plural(report.sessions, 'session', 'sessions')} · <Txt variant="caption" style={{ color: hue.gold.text }}>+{figure(report.noor)} Noor</Txt>
                  </Txt>
                </>
              ) : (
                <Txt variant="body" tone="muted" center>
                  {current ? 'Nothing recited yet this week.' : 'No recitation this week.'}
                </Txt>
              )}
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

        {report && report.activity.length ? (
          <View style={styles.section}>
            <SectionHeader title="Activity" large />
            <GroupedList led>
              {report.activity.map((a) => {
                const amount = amountOf(a);
                return (
                  <ListRow
                    key={a.kind}
                    strong
                    leading={<KindTile tone={KIND_TONE[a.kind]} symbol={kindSymbol(a.kind)} />}
                    title={KIND_LABEL[a.kind]}
                    subtitle={plural(a.sessions, 'session', 'sessions')}
                    spoken={`${KIND_LABEL[a.kind]}, ${plural(a.sessions, 'session', 'sessions')}${amount ? `, ${amount.value} ${amount.unit}` : ''}. Opens these sessions in History`}
                    trailing={amount ? <Amount value={amount.value} unit={amount.unit} /> : undefined}
                    onPress={() => history(a.kind)}
                  />
                );
              })}
            </GroupedList>
          </View>
        ) : null}

        {report && ratings ? (
          <View style={styles.section}>
            <SectionHeader title="Recitation quality" large />
            <Txt variant="caption">{`${plural(ratings, 'session', 'sessions')} rated this week. Reading is not rated.`}</Txt>
            <ShareBar
              spoken={`Sessions rated: ${(['solid', 'shaky', 'weak'] as const).map((r) => `${report.ratings[r]} ${RATING_WORD[r]}`).join(', ')}`}
              segments={(['solid', 'shaky', 'weak'] as const).map((r) => ({ key: r, tone: ratingHue[r], value: report.ratings[r], label: RATING_WORD[r], symbol: RATING_MARK[r] }))}
            />
          </View>
        ) : null}

        {retention && retention.surahs.length ? (
          <View style={styles.section}>
            <SectionHeader title="Retention health" large />
            <Txt variant="caption">The current strength of your memorized material, from how your recitations went.</Txt>
            <View style={[styles.surface, { borderColor: lines.hairline }]}>
              <Txt variant="label" style={styles.semibold}>
                {plural(retention.sections.strong + retention.sections.developing + retention.sections.attention, 'memorized section', 'memorized sections')}
              </Txt>
              <ShareBar
                spoken={`Memorized sections: ${(['strong', 'developing', 'attention'] as const).filter((h) => retention.sections[h]).map((h) => `${retention.sections[h]} ${KEY_WORD[h]}`).join(', ')}`}
                segments={(['strong', 'developing', 'attention'] as const).map((h) => ({ key: h, tone: HEALTH_TONE[h], value: retention.sections[h], label: retention.sections[h] === 1 && h === 'attention' ? 'needs attention' : KEY_WORD[h], symbol: HEALTH_SYMBOL[h] }))}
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
                  <ListRow
                    key={h}
                    strong
                    symbol={HEALTH_SYMBOL[h]}
                    symbolTone={HEALTH_TONE[h]}
                    title={HEALTH_WORD[h]}
                    detail={plural(list.length, 'surah', 'surahs')}
                    expanded={isOpen}
                    onPress={() => {
                      setOpen(isOpen ? 'none' : h);
                      setAll(false);
                    }}
                  />,
                  ...shown.map((s) => (
                    <ListRow key={`${h}-${s.surah}`} title={surahs[s.surah - 1].en} subtitle={surahLine(s)} onPress={() => router.push({ pathname: '/juz/[juz]', params: { juz: String(s.juz) } })} />
                  )),
                  ...(isOpen && !all && list.length > SURAHS_SHOWN ? [<ListRow key={`${h}-all`} title={`Show all ${list.length}`} onPress={() => setAll(true)} />] : []),
                ];
              })}
            </GroupedList>
          </View>
        ) : null}

        {trend.length > 1 ? (
          <View style={styles.section}>
            <SectionHeader title="Progress over time" large />
            {measures.length > 1 ? <SegmentedControl options={measures.map((m) => ({ value: m.value, label: m.label }))} value={shownMeasure.value} onChange={setMeasure} accessibilityLabel="Measure" /> : null}
            <View style={[styles.surface, { borderColor: lines.hairline }]}>
              <Progress weeks={trend} measure={shownMeasure} chosen={period.start} current={thisWeek.start} width={Math.min(width, 560) - margin.screen * 2 - space.l * 2} onWeek={step} />
            </View>
          </View>
        ) : null}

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

        {report && !report.sessions && current ? <Button label="Go to Today" onPress={() => router.navigate('/')} /> : <Button kind="outline" label="View session history" onPress={() => history()} />}
      </ScrollView>
    </SafeAreaView>
  );
}

/** A figure of the overview: the value large, its unit beside it, what it is under. */
function Big({ value, unit, label, tone }: { value: string; unit: string; label: string; tone?: HueName }) {
  return (
    <View style={styles.big} accessible accessibilityLabel={`${value} ${unit} ${label}`}>
      <View style={styles.bigLine}>
        <Txt variant="heading" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6} style={tone ? { color: hue[tone].text } : undefined}>
          {value}
        </Txt>
        <Txt variant="label" tone="muted">
          {unit}
        </Txt>
      </View>
      <Txt variant="caption">{label}</Txt>
    </View>
  );
}

/** A kind's quantity at a row's end: the number strong, the unit quiet. */
function Amount({ value, unit }: { value: string; unit: string }) {
  return (
    <View style={styles.amount} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
      <Txt variant="title" style={styles.amountValue}>
        {value}
      </Txt>
      <Txt variant="caption">{unit}</Txt>
    </View>
  );
}

/** A kind's amount in its own unit: sections for review, ayahs for new lines, page equivalents for reading (lib/pages). Null when unknown. */
function amountOf(a: { kind: ActivityKind; sections: number | null; ayahs: number | null; pages: number | null }): { value: string; unit: string } | null {
  if (a.kind === 'read') return a.pages === null ? null : { value: quantity(a.pages), unit: a.pages === 1 ? 'page equivalent read' : 'page equivalents read' };
  if (a.kind === 'new') return a.ayahs === null ? null : { value: figure(a.ayahs), unit: a.ayahs === 1 ? 'ayah memorized' : 'ayahs memorized' };
  if (a.kind === 'relearn') return a.ayahs === null ? null : { value: figure(a.ayahs), unit: a.ayahs === 1 ? 'ayah relearned' : 'ayahs relearned' };
  return a.sections === null ? null : { value: figure(a.sections), unit: a.sections === 1 ? 'section' : 'sections' };
}

/** One measure over the weeks: the week in view's value, the average of the complete weeks before it, and the bars. */
function Progress({ weeks, measure, chosen, current, width, onWeek }: { weeks: ReturnType<typeof weekTrend>; measure: (typeof MEASURES)[number]; chosen: string; current: string; width: number; onWeek: (start: string) => void }) {
  const mine = weeks.find((w) => w.start === chosen);
  const value = mine ? valueOf(mine, measure.value) : null;
  const average = averageBefore(weeks, chosen, measure.value);
  const said = value === null ? null : `${figure(value)} ${value === 1 ? measure.unit[0] : measure.unit[1]}${mine?.current ? ' so far' : ''}`;
  return (
    <View style={styles.progress}>
      {said ? (
        <View accessible accessibilityLabel={`${said}${average !== null ? `. Average of the complete weeks before: ${quantity(average)}` : ''}`}>
          <Txt variant="title">{said}</Txt>
          {average !== null ? <Txt variant="caption">{`Average of the complete weeks before: ${quantity(average)}`}</Txt> : null}
        </View>
      ) : null}
      <WeekTrend
        weeks={weeks.map((w) => ({ start: w.start, counts: [valueOf(w, measure.value) ?? 0] }))}
        kinds={[{ key: measure.value, tone: measure.tone, label: measure.label }]}
        unit={measure.unit}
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
  dates: { flexDirection: 'row', alignItems: 'center' },
  iconSpace: { width: 44, height: 44 },
  grow: { flex: 1 },
  semibold: { fontFamily: face.semibold },
  surface: { backgroundColor: color.raised, borderRadius: radius.soft, borderCurve: 'continuous', borderWidth: stroke.hair, padding: space.l, gap: space.m },
  headline: { flexDirection: 'row', alignItems: 'center', gap: space.m },
  strip: { flex: 0, justifyContent: 'space-between' },
  day: { alignItems: 'center', gap: space.xxs, minHeight: 44 },
  markBox: { height: 30, alignItems: 'center', justifyContent: 'center' },
  letter: { fontFamily: face.semibold, color: color.muted },
  todayDot: { width: 4, height: 4, borderRadius: radius.full },
  rule: { height: StyleSheet.hairlineWidth },
  figures: { flexDirection: 'row', flexWrap: 'wrap', rowGap: space.m, columnGap: space.l },
  big: { flexBasis: '40%', flexGrow: 1, gap: space.xxs },
  bigLine: { flexDirection: 'row', alignItems: 'baseline', gap: space.xs, flexWrap: 'wrap' },
  reading: { height: 200 },
  insight: { flexDirection: 'row', alignItems: 'center', gap: space.m, borderRadius: radius.soft, borderCurve: 'continuous', padding: space.m, borderWidth: stroke.hair },
  section: { gap: space.m },
  amount: { alignItems: 'flex-end' },
  amountValue: { fontFamily: face.bold },
  progress: { gap: space.m },
});
