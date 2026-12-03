import { type Href, useScrollToTop } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { type ComponentRef, type ReactNode, useMemo, useRef } from 'react';
import { Pressable, ScrollView, type StyleProp, StyleSheet, View, type ViewStyle } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Svg, { Circle, Defs, LinearGradient, Rect, Stop } from 'react-native-svg';

import { Rise } from '@/components/motion';
import { TabInset } from '@/constants/theme';
import { TOTAL_PASSAGES } from '@/data/quran';
import { juzMemorized } from '@/lib/game';
import { goalsRowDetail } from '@/lib/goal-words';
import { khatmOutlook, khatmPercent } from '@/lib/khatm';
import { overview } from '@/lib/overview';
import { router } from '@/lib/router';
import { weakSectionsByJuz, weakSpots } from '@/lib/forecast';
import { bestStreakWord, needsAttentionDetail, showsGoalsRow, showsNeedsAttention, showsWeeklyReview, showsWeekPanel, showsYouStats, thisWeek } from '@/lib/shown';
import { dayKey } from '@/lib/strength';
import { useAccount } from '@/state/account';
import { useProgress, useSettings, useStoreActions, useToday } from '@/state/store';
import { Bolt, Sparkle } from '@/ui/art';
import { Avatar } from '@/ui/avatar';
import { Bird, BirdStage } from '@/ui/bird';
import { SectionIcon } from '@/ui/catalogue-art';
import { Button, feel, HeaderButton } from '@/ui/core';
import { Progress } from '@/ui/data';
import { color, control, hue, icon, margin, radius, space, useLines, usePalette, opacity } from '@/ui/tokens';
import { ProgressBar, SectionHeader, StatTile, WeekStrip } from '@/ui/stats';
import { face, Txt } from '@/ui/type';
import { YouArt } from '@/ui/you-art';

/**
 * You (owner's design, 2026-12-01): the title and the settings gear; who you are (the account, when accounts are set
 * up); your level beside Hudhud; streak, noor and what is kept as three tiles; your Quran journey (the sections
 * memorized as a ring, and your goal); this week, day by day; the khatm as a banner; achievements. What used to be
 * plain rows is reached from these: View progress (what you've memorized), See insights (the weekly review), a day
 * of the week (history).
 */
export default function YouScreen() {
  return (
    <BirdStage>
      <You />
    </BirdStage>
  );
}

function You() {
  const { bringBack } = useStoreActions();
  // Borders in the app's own theme (tokens `useLines`).
  const lines = useLines();
  const edge = { borderColor: lines.hairline };
  const { asides, goals } = useToday();
  const { level, noor, streak, bestStreak, snapshot, now, log, khatm, readSpeed } = useProgress();
  const { settings } = useSettings();
  const hifz = settings.hifz !== false;
  const today = dayKey(now);
  const outlook = useMemo(() => khatmOutlook(khatm, today, settings.days, readSpeed), [khatm, today, settings.days, readSpeed]);
  // One unit everywhere: sections (passages) kept in full, the same count as each juz's.
  const { sections } = useMemo(() => overview(snapshot, now), [snapshot, now]);
  // The card's second line says what the ring does not: whole juz complete, as the awards count them.
  const juzDone = useMemo(() => Array.from({ length: 30 }, (_, i) => i + 1).filter((juz) => juzMemorized(snapshot, juz)).length, [snapshot]);
  const account = useAccount();
  const week = useMemo(() => thisWeek(log, today), [log, today]);
  const recitedToday = week.days.some((d) => d.today && d.recited);
  const steady = streak >= 7;
  const go = (to: Href) => {
    feel.select();
    router.push(to);
  };

  const share = level.needed ? level.into / level.needed : 0;
  // Sections no longer solid (lib/forecast, the Quran tab's juz rows' figure), and the weakest stretch's juz: the row
  // opens there, as Week ahead's Needs attention does (Q-057).
  const weak = useMemo(() => {
    if (!hifz) return { count: 0, juz: null };
    const count = weakSectionsByJuz(snapshot, now).reduce((sum, n) => sum + n, 0);
    return { count, juz: count ? (weakSpots(snapshot, now, 1)[0]?.juz ?? null) : null };
  }, [hifz, snapshot, now]);
  // The open goal with the nearest day (the plan lists them so), for the Goals row.
  const nearestGoal = goals.find((g) => g.status !== 'met') ?? null;
  // The tab pressed again while in front: back to the top.
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  useScrollToTop(scroll);

  return (
    <SafeAreaView style={styles.screen} edges={['top']}>
      <ScrollView ref={scroll} contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <View style={styles.head}>
          <Txt variant="display" style={styles.flex} accessibilityRole="header">
            You
          </Txt>
          <HeaderButton symbol="gearshape" label="Settings" size={icon.l} onPress={() => go('/settings')} />
        </View>

        {/* Who you are: only where accounts are set up. */}
        {account.configured ? (
          <Tap label={account.profile ? `${account.profile.displayName || 'Account'}, @${account.profile.handle}` : 'Sign in'} onPress={() => go('/account')} style={[styles.panel, edge, styles.profile]}>
            {account.profile ? (
              <Avatar avatar={account.profile.avatar} of={account.profile} size={44} />
            ) : (
              <View style={styles.signIn}>
                <SymbolView accessible={false} name="person.fill" size={20} tintColor={color.white} />
              </View>
            )}
            <View style={styles.flex}>
              <Txt variant="label" numberOfLines={1} style={styles.profileName}>
                {account.profile ? account.profile.displayName || 'Account' : 'Sign in'}
              </Txt>
              <Txt variant="caption" numberOfLines={account.profile ? 1 : 3}>
                {account.profile ? `@${account.profile.handle}` : 'Back up and join friends'}
              </Txt>
            </View>
            <Chevron />
          </Tap>
        ) : null}

        <Rise style={[styles.panel, edge, styles.level]}>
          <View style={styles.levelBird}>
            {/* Hudhud, live (never a still picture), with the mock's sparkles beside him. */}
            <Bird mood={steady ? 'proud' : 'idle'} size={112} arrive tappable />
            <View style={[styles.spark, styles.sparkBig]} pointerEvents="none">
              <Sparkle size={14} color={hue.gold.base} />
            </View>
            <View style={[styles.spark, styles.sparkSmall]} pointerEvents="none">
              <Sparkle size={9} color={hue.gold.base} />
            </View>
          </View>
          <View style={styles.levelRule} />
          <View style={[styles.flex, styles.levelWords]}>
            <Txt variant="heading">
              Level {level.level}
            </Txt>
            <Txt variant="caption">
              {Math.max(0, level.needed - level.into)} Noor until Level {level.level + 1}
            </Txt>
            <View style={styles.levelBar}>
              <Progress value={share} tone="gold" />
            </View>
          </View>
        </Rise>

        {showsYouStats({ streak, noor, kept: hifz ? sections : khatm.completed }) ? (
          <View style={styles.stats}>
            <StatTile value={streak} label="Day streak" icon={<YouArt name="streak" size={40} />} onPress={() => go('/streak')} />
            <StatTile value={noor} label="Total Noor" icon={<YouArt name="noor" size={40} />} onPress={() => go('/awards')} />
            {hifz ? (
              <StatTile value={sections} label="Sections memorized" icon={<YouArt name="kept" size={40} />} onPress={() => go('/memorized')} />
            ) : (
              <StatTile value={khatm.completed} label={khatm.completed === 1 ? 'Khatm' : 'Khatms'} icon={<YouArt name="kept" size={40} />} onPress={() => go('/khatm')} />
            )}
          </View>
        ) : null}

        {hifz ? (
          <View style={[styles.panel, edge]}>
            {/* One card, one destination: the header's link and the card both open the Quran tab (Sections memorized opens /memorized). */}
            <SectionHeader title="Your Quran" link="View progress" onPress={() => go('/journey')} />
            <Tap label={`${sections} ${sections === 1 ? 'section' : 'sections'} memorized`} onPress={() => go('/journey')} style={styles.journey}>
              <Ring share={sections / TOTAL_PASSAGES} value={sections} unit={sections === 1 ? 'section' : 'sections'} />
              <View style={styles.journeyRule} />
              <View style={[styles.flex, styles.journeyWords]}>
                <Txt variant="label" numberOfLines={1} style={styles.name}>
                  Memorization
                </Txt>
                <Txt variant="small" numberOfLines={2}>
                  {juzDone} of 30 juz complete
                </Txt>
              </View>
              <YouArt name="journey" size={144} style={styles.mountain} />
            </Tap>
            {showsGoalsRow(settings.hifz) ? (
              <View style={styles.goal}>
                <YouArt name="goal" size={30} />
                <View style={styles.flex}>
                  <Txt variant="label" numberOfLines={2} style={styles.name}>
                    Goals
                  </Txt>
                  {/* The nearest open goal and how it stands, with how far along it is; none or all met says so (lib/goal-words). */}
                  <Txt variant="small" numberOfLines={2}>
                    {goalsRowDetail(goals)}
                  </Txt>
                  {nearestGoal ? (
                    <View style={styles.goalBar}>
                      <ProgressBar value={nearestGoal.count.kept / Math.max(1, nearestGoal.count.total)} tone={nearestGoal.status === 'on-track' ? 'emerald' : 'gold'} />
                    </View>
                  ) : null}
                </View>
                <Pressable accessibilityRole="button" hitSlop={space.s} onPress={() => go('/goals')} style={({ pressed }) => [styles.goalButton, { borderColor: lines.hue.emerald.deep }, pressed && styles.pressed]}>
                  <Txt variant="caption" tone="emerald" style={styles.goalText}>
                    {nearestGoal ? 'View' : 'Set a goal'}
                  </Txt>
                </Pressable>
              </View>
            ) : null}
            {/* Material no longer solid, when there is some (lib/shown): opens the weakest stretch's juz. */}
            {showsNeedsAttention(settings.hifz, weak.count) && weak.juz !== null ? (
              <Tap label={`Needs attention, ${needsAttentionDetail(weak.count)}`} onPress={() => go({ pathname: '/juz/[juz]', params: { juz: String(weak.juz) } })} style={[styles.goal, styles.attention]}>
                <View style={styles.attentionMark}>
                  <SymbolView accessible={false} name="exclamationmark.circle.fill" size={icon.l} tintColor={hue.sand.base} />
                </View>
                <View style={styles.flex}>
                  <Txt variant="label" numberOfLines={2} style={styles.name}>
                    Needs attention
                  </Txt>
                  <Txt variant="small" numberOfLines={1}>
                    {needsAttentionDetail(weak.count)}
                  </Txt>
                </View>
                <Chevron />
              </Tap>
            ) : null}
          </View>
        ) : null}

        {showsWeekPanel(log) ? (
          <View style={[styles.panel, edge]}>
            <SectionHeader title="This week" link={showsWeeklyReview(log, today) ? 'See insights' : undefined} onPress={() => go('/review')} />
            <Tap label={`${week.active} ${week.active === 1 ? 'day' : 'days'} active this week`} onPress={() => go('/history')} style={styles.week}>
              <WeekStrip days={week.days.map((d) => ({ day: d.day, recited: d.recited, label: d.letter }))} />
              <View style={styles.weekRule} />
              <View style={styles.weekSum}>
                <Txt variant="card" tone="emerald">
                  {week.active} {week.active === 1 ? 'day' : 'days'}
                </Txt>
                <Txt variant="small">
                  active this week
                </Txt>
              </View>
            </Tap>
          </View>
        ) : null}

        {/* The khatm, as a banner on a violet wash: begin one, or how far the one going is. */}
        <Tap label={outlook ? `Your khatm, ${khatmPercent(khatm)}% read` : 'Start a khatm'} onPress={() => go('/khatm')} style={[styles.khatm, { borderColor: lines.hue.violet.deep }]}>
          <Wash />
          <View style={[styles.flex, styles.khatmWords]}>
            <Txt variant="voice" style={styles.khatmTitle}>
              {outlook ? 'Your khatm' : 'Read the whole Quran'}
            </Txt>
            {outlook ? (
              <Txt variant="caption" style={styles.khatmLine}>
                {`${khatmPercent(khatm)}% read${khatm.completed ? ` · ${khatm.completed} done` : ''}`}
              </Txt>
            ) : null}
            <View style={styles.khatmButton}>
              <Txt variant="caption" style={[styles.goalText, styles.khatmButtonText]}>
                {outlook ? 'Continue' : 'Start a khatm'}
              </Txt>
              {/* The standard chevron (Q-059), in the button's own ink. */}
              <SymbolView accessible={false} name="chevron.right" size={icon.xs} weight="semibold" tintColor={color.onArt} />
            </View>
          </View>
          <YouArt name="khatm" size={178} style={styles.khatmArt} />
        </Tap>

        <View style={[styles.panel, edge]}>
          <SectionHeader title="Badges" link="View all" onPress={() => go('/awards')} />
          <View style={styles.awards}>
            <Award art={<Bolt size={32} lit={recitedToday} />} title="Best streak" detail={bestStreakWord(bestStreak)} onPress={() => go('/streak')} />
            <Award art={<SectionIcon name="awards" size={32} />} title="Badges" detail="Explore" onPress={() => go('/awards')} />
            <Award art={<SectionIcon name="collection" size={32} />} title="Collection" detail="Explore" onPress={() => go('/collection')} />
          </View>
        </View>

        {asides.length ? (
          <View style={[styles.panel, edge]}>
            <SectionHeader title="Set aside" />
            {asides.map((a) => (
              <View key={a.id} style={styles.aside}>
                <SymbolView accessible={false} name="moon.zzz.fill" size={20} tintColor={hue.blue.base} />
                <View style={styles.flex}>
                  <Txt variant="body">{a.title}</Txt>
                  <Txt variant="caption">
                    {a.returnsOn ? `Back ${new Date(`${a.returnsOn}T12:00:00`).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}` : 'Until you bring it back'}
                  </Txt>
                </View>
                <Button kind="outline" small label="Bring back" onPress={() => void bringBack(a.id)} />
              </View>
            ))}
          </View>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}

/** The khatm banner's wash: deep violet at the left, fading to the card's own at the right. */
function Wash() {
  const ink = usePalette();
  return (
    <Svg style={StyleSheet.absoluteFill} preserveAspectRatio="none" viewBox="0 0 100 100" accessible={false}>
      <Defs>
        <LinearGradient id="wash" x1="0" y1="0" x2="1" y2="1">
          <Stop offset="0" stopColor={ink.hue.violet.deep} />
          <Stop offset="1" stopColor={ink.hue.violet.wash} />
        </LinearGradient>
      </Defs>
      <Rect x="0" y="0" width="100" height="100" fill="url(#wash)" />
    </Svg>
  );
}

/** Something that opens a page, giving under the finger. */
function Tap({ label, onPress, style, children }: { label: string; onPress: () => void; style?: StyleProp<ViewStyle>; children: ReactNode }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} style={({ pressed }) => [style, pressed && styles.pressed]}>
      {children}
    </Pressable>
  );
}

const Chevron = () => <SymbolView accessible={false} name="chevron.right" size={icon.xs} weight="semibold" tintColor={color.muted} />;

/** The share of the Quran's sections memorized, as a ring with the count in it. */
function Ring({ share, value, unit }: { share: number; value: number; unit: string }) {
  const ink = usePalette();
  // Wide enough inside for "sections" under the figure, clear of the ring.
  const size = 84;
  const stroke = 8;
  const r = (size - stroke) / 2;
  const around = 2 * Math.PI * r;
  return (
    <View style={{ width: size, height: size }} accessible={false}>
      <Svg width={size} height={size} style={StyleSheet.absoluteFill}>
        <Circle cx={size / 2} cy={size / 2} r={r} stroke={ink.hue.emerald.wash} strokeWidth={stroke} fill="none" />
        <Circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          stroke={ink.hue.emerald.base}
          strokeWidth={stroke}
          fill="none"
          strokeLinecap="round"
          strokeDasharray={`${around * Math.max(0.01, Math.min(1, share))} ${around}`}
          transform={`rotate(-90 ${size / 2} ${size / 2})`}
        />
      </Svg>
      {/* Held to the ring's inside (less a little, for the chord where the unit sits) and centred in it; at large text both shrink to fit rather than cross the ring. */}
      <View style={[styles.ringWords, { paddingHorizontal: stroke + 8 }]}>
        <Txt variant="title" center numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6} maxFontSizeMultiplier={1.2} style={styles.ringValue}>
          {value}
        </Txt>
        <Txt variant="small" center numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6} maxFontSizeMultiplier={1.2} style={styles.ringUnit}>
          {unit}
        </Txt>
      </View>
    </View>
  );
}

function Award({ art, title, detail, onPress }: { art: ReactNode; title: string; detail: string; onPress: () => void }) {
  return (
    <Tap label={`${title}, ${detail}`} onPress={onPress} style={styles.award}>
      {art}
      <View style={styles.awardWords}>
        <Txt variant="caption" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.85} style={styles.awardTitle}>
          {title}
        </Txt>
        <Txt variant="small" numberOfLines={2}>
          {detail}
        </Txt>
      </View>
    </Tap>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.canvas },
  content: { paddingHorizontal: margin.screen + 2, paddingBottom: TabInset + space.xl, gap: space.m - 2 },
  head: { flexDirection: 'row', alignItems: 'center', gap: space.m, minHeight: 60, marginBottom: 2 },
  flex: { flex: 1 },
  flexShrink: { flexShrink: 1 },
  bold: { fontFamily: face.bold },
  name: { fontFamily: face.bold },
  pressed: { opacity: opacity.pressedFace },
  panel: { padding: space.m + 2, gap: space.m - 2, borderRadius: radius.round, borderWidth: StyleSheet.hairlineWidth, backgroundColor: color.raised },
  profile: { flexDirection: 'row', alignItems: 'center', gap: space.m, paddingVertical: space.s + 2 },
  profileName: { fontFamily: face.bold },
  signIn: { width: control.minTouch, height: control.minTouch, borderRadius: radius.full, backgroundColor: hue.emerald.solid, alignItems: 'center', justifyContent: 'center' },
  level: { flexDirection: 'row', alignItems: 'center', gap: space.m, paddingVertical: space.s + 2 },
  levelBird: { width: 100, height: 100, alignItems: 'center', justifyContent: 'center' },
  spark: { position: 'absolute' },
  sparkBig: { left: 2, top: 14 },
  sparkSmall: { left: 18, top: 4 },
  levelRule: { width: StyleSheet.hairlineWidth, alignSelf: 'stretch', marginVertical: space.s, backgroundColor: color.hairline },
  levelWords: { gap: 2 },
  levelBar: { flexDirection: 'row', marginTop: space.xs, marginBottom: 2 },
  stats: { flexDirection: 'row', gap: space.s },
  // Inside the Your Quran panel: no fill or border of its own (no card in a card, Q-049).
  journey: { flexDirection: 'row', alignItems: 'center', gap: space.m, paddingRight: 88, paddingVertical: space.s, overflow: 'hidden', minHeight: 88 },
  journeyRule: { width: StyleSheet.hairlineWidth, alignSelf: 'stretch', marginVertical: space.s, backgroundColor: color.hairline },
  journeyWords: { gap: 2 },
  mountain: { position: 'absolute', right: -34, bottom: -22 },
  ringWords: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center' },
  ringValue: { lineHeight: 25 },
  ringUnit: { lineHeight: 14 },
  goal: { flexDirection: 'row', alignItems: 'center', gap: space.m },
  // The Needs attention mark in the goal art's 30-pt column, so the two rows' words line up.
  attentionMark: { width: 30, alignItems: 'center' },
  attention: { minHeight: control.minTouch },
  goalText: { fontFamily: face.bold },
  goalBar: { marginTop: space.xs },
  goalButton: { paddingHorizontal: space.m + 2, paddingVertical: 6, borderRadius: radius.full, backgroundColor: hue.emerald.wash, borderWidth: StyleSheet.hairlineWidth },
  week: { flexDirection: 'row', alignItems: 'center', gap: space.m },
  weekRule: { width: StyleSheet.hairlineWidth, alignSelf: 'stretch', backgroundColor: color.hairline },
  weekSum: { minWidth: 88 },
  khatm: { flexDirection: 'row', alignItems: 'center', minHeight: 116, paddingLeft: space.l + 2, borderRadius: radius.round, borderWidth: StyleSheet.hairlineWidth, overflow: 'hidden', backgroundColor: hue.violet.wash },
  khatmWords: { gap: space.xs, paddingVertical: space.m, maxWidth: '54%' },
  khatmTitle: { fontFamily: face.semibold },
  khatmLine: { color: color.text },
  khatmButton: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', gap: space.xs, marginTop: space.s, paddingHorizontal: space.l, paddingVertical: 7, borderRadius: radius.full, backgroundColor: hue.violet.bright },
  khatmButtonText: { color: color.onArt },
  khatmArt: { position: 'absolute', right: -14, bottom: -6 },
  awards: { flexDirection: 'row', gap: space.s },
  award: { flex: 1, alignItems: 'center', gap: 6, paddingHorizontal: 6, paddingVertical: space.m },
  awardWords: { alignItems: 'center', alignSelf: 'stretch' },
  awardTitle: { color: color.text, fontFamily: face.bold },
  aside: { flexDirection: 'row', alignItems: 'center', gap: space.m },
});
