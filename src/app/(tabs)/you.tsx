import { type Href } from 'expo-router';
import { router } from '@/lib/router';
import { SymbolView, type SFSymbol } from 'expo-symbols';
import { useMemo } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Rise } from '@/components/motion';
import { TabInset } from '@/constants/theme';
import { khatmOutlook } from '@/lib/khatm';
import { overview } from '@/lib/overview';
import { goalsRowDetail } from '@/lib/goal-words';
import { recitedDayCount, showsGoalsRow, showsHistoryCount, showsMemorizedRow, showsWeekAheadRow, showsWeeklyReview } from '@/lib/shown';
import { dayKey } from '@/lib/strength';
import { useAccount } from '@/state/account';
import { useProgress, useSettings, useStoreActions, useToday } from '@/state/store';
import { Bolt } from '@/ui/art';
import { Bird, BirdStage } from '@/ui/bird';
import { SectionIcon, type SectionName } from '@/ui/catalogue-art';
import { Button, feel, IconButton, Lipped } from '@/ui/core';
import { Progress } from '@/ui/data';
import { color, hue, type HueName, margin, outline, radius, readHue, space } from '@/ui/tokens';
import { Txt } from '@/ui/type';

const SECTIONS: readonly string[] = ['history', 'friends', 'awards', 'collection', 'settings', 'week'];
const isSection = (icon: string): icon is SectionName => SECTIONS.includes(icon);

type Row = { icon: SectionName | SFSymbol; label: string; detail?: string; to: Href; tint?: HueName };

/**
 * You: the reference's profile. A header with your level and the settings
 * gear; a card with Hudhud, your level and noor, and your streak; then
 * everything about your progress as plain rows with chevrons.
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
  const { plan, asides, goals } = useToday();
  const { level, noor, streak, snapshot, now, log, khatm, readSpeed } = useProgress();
  const { settings } = useSettings();
  const hifz = settings.hifz !== false;
  // The khatm going: how far, and how many are done.
  const outlook = useMemo(() => khatmOutlook(khatm, dayKey(now), settings.days, readSpeed), [khatm, now, settings.days, readSpeed]);
  const reading: Row[] = [
    {
      icon: 'book.fill',
      tint: readHue,
      label: outlook ? 'Khatm' : 'Start a khatm',
      detail: outlook ? `${Math.floor(outlook.share * 100)}%${khatm.completed ? ` · ${khatm.completed} done` : ''}` : khatm.completed ? `${khatm.completed} done` : undefined,
      to: '/khatm',
    },
  ];
  // One unit everywhere: sections (passages) kept in full, the same count as each juz's.
  const { sections, ayahs: known } = useMemo(() => overview(snapshot, now), [snapshot, now]);
  const { profile: account } = useAccount();
  const recitedToday = log.some((row) => row.day === dayKey(now));
  const steady = streak >= 7;

  // Nothing without data behind it (lib/shown): a reciter who joined today has no week to review yet.
  const recitedDays = recitedDayCount(log);
  const progress: Row[] = [
    // Dated goals (lib/goals): the nearest and how it stands, or a way to set one.
    ...(showsGoalsRow(settings.hifz) ? [{ icon: 'target', tint: 'gold', label: 'Goals', detail: goalsRowDetail(goals), to: '/goals' } as Row] : []),
    // The editor of what is memorized, a tap from here (also on the Quran tab, each juz path and Your plan).
    ...(showsMemorizedRow(settings.hifz) ? [{ icon: 'checklist', tint: 'emerald', label: 'What you’ve memorized', detail: `${sections} ${sections === 1 ? 'section' : 'sections'}`, to: '/memorized' } as Row] : []),
    { icon: 'history', label: 'History', detail: showsHistoryCount(log) ? `${recitedDays} ${recitedDays === 1 ? 'day' : 'days'}` : undefined, to: '/history' },
    ...(showsWeeklyReview(log, dayKey(now)) ? [{ icon: 'chart.bar.fill', label: 'Weekly review', to: '/review' } as Row] : []),
    ...(showsWeekAheadRow(known, plan.length) ? [{ icon: 'week', label: 'Week ahead', to: '/week' } as Row] : []),
  ];
  const rewards: Row[] = [
    { icon: 'bolt.fill', label: 'Streak', detail: `${streak} ${streak === 1 ? 'day' : 'days'}`, to: '/streak' },
    { icon: 'awards', label: 'Milestones', to: '/awards' },
    { icon: 'collection', label: 'Collection', to: '/collection' },
  ];

  return (
    <SafeAreaView style={styles.screen} edges={['top']}>
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <View style={styles.head}>
          <View style={styles.avatar} accessible accessibilityLabel={`Level ${level.level}`}>
            <Txt variant="title" style={styles.avatarText}>
              {level.level}
            </Txt>
          </View>
          <Txt variant="title" style={styles.name} accessibilityRole="header">
            You
          </Txt>
          <IconButton symbol="gearshape" label="Settings" ring onPress={() => router.push('/settings')} />
        </View>

        <Rise style={styles.card}>
          <Bird mood={steady ? 'proud' : 'idle'} size={190} arrive tappable label="Hudhud" />
          <Txt variant="display" center>
            Level {level.level}
          </Txt>
          <Txt variant="body" tone="muted" center>
            {level.into} of {level.needed} noor to level {level.level + 1}
          </Txt>
          <View style={styles.bar}>
            <Progress value={level.needed ? level.into / level.needed : 0} tone="gold" />
          </View>
          <View style={styles.stats}>
            <Stat value={String(streak)} label="Day streak" icon={<Bolt size={22} lit={recitedToday} />} onPress={() => router.push('/streak')} />
            <Stat value={String(noor)} label="Noor" onPress={() => router.push('/awards')} />
            {hifz ? (
              <Stat value={String(sections)} label="Sections kept" onPress={() => router.push('/journey')} />
            ) : (
              <Stat value={String(khatm.completed)} label={khatm.completed === 1 ? 'Khatm' : 'Khatms'} onPress={() => router.push('/khatm')} />
            )}
          </View>
        </Rise>

        <Group title="Account" rows={[{ icon: 'person.crop.circle.fill', label: account ? account.displayName || 'Account' : 'Sign in', detail: account ? `@${account.handle}` : undefined, to: '/account' }]} />
        <Group title="Reading" rows={reading} />
        <Group title="Progress" rows={progress} />
        <Group title="Rewards" rows={rewards} />
        {asides.length ? (
          <View style={styles.group}>
            <Txt variant="micro" tone="muted" style={styles.groupTitle}>
              Set aside
            </Txt>
            <View style={styles.list}>
              {asides.map((a, i) => (
                <View key={a.id} style={[styles.row, i > 0 && styles.rowLine]}>
                  <SymbolView accessible={false} name="moon.zzz.fill" size={20} tintColor={hue.blue.base} style={styles.rowIcon} />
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
          </View>
        ) : null}
        <Group
          title="App"
          rows={[
            { icon: 'settings', label: 'Settings', to: '/settings' },
          ]}
        />
      </ScrollView>
    </SafeAreaView>
  );
}

function Stat({ value, label, icon, onPress }: { value: string; label: string; icon?: React.ReactNode; onPress: () => void }) {
  return (
    <Lipped
      accessibilityRole="button"
      accessibilityLabel={`${value} ${label}`}
      onPress={() => {
        feel.select();
        onPress();
      }}
      face={color.surface}
      edge={color.statLip}
      depth={3}
      round={radius.tile}
      style={styles.flex}
      faceStyle={styles.stat}>
      <View style={styles.statRow}>
        <Txt variant="title" style={styles.statValue}>
          {value}
        </Txt>
        {icon}
      </View>
      <Txt variant="caption" style={styles.statLabel}>
        {label}
      </Txt>
    </Lipped>
  );
}

function Group({ title, rows }: { title: string; rows: Row[] }) {
  return (
    <View style={styles.group}>
      <Txt variant="micro" tone="muted" style={styles.groupTitle}>
        {title}
      </Txt>
      <View style={styles.list}>
        {rows.map((row, i) => (
          <Lipped
            key={row.label}
            accessibilityRole="button"
            accessibilityLabel={row.detail ? `${row.label}, ${row.detail}` : row.label}
            onPress={() => {
              feel.select();
              router.push(row.to);
            }}
            face={color.raised}
            edge={color.raised}
            depth={0}
            round={0}
            faceStyle={[styles.row, i > 0 && styles.rowLine]}>
            {isSection(row.icon) ? (
              <SectionIcon name={row.icon} size={36} />
            ) : row.icon === 'bolt.fill' ? (
              // The owner's streak mark, the same one the streak pill and moments use.
              <View style={styles.iconBox}>
                <Bolt size={30} />
              </View>
            ) : (
              <View style={styles.iconBox}>
                <SymbolView accessible={false} name={row.icon} size={20} weight="semibold" tintColor={hue[row.tint ?? 'blue'].base} />
              </View>
            )}
            <Txt variant="body" style={styles.flex}>
              {row.label}
            </Txt>
            {row.detail ? <Txt variant="caption">{row.detail}</Txt> : null}
            <SymbolView accessible={false} name="chevron.right" size={13} weight="semibold" tintColor={color.faint} />
          </Lipped>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.canvas },
  content: { paddingHorizontal: margin.screen, paddingBottom: TabInset + space.xl, gap: space.xl },
  head: { flexDirection: 'row', alignItems: 'center', gap: space.m, height: 64 },
  avatar: { width: 44, height: 44, borderRadius: 22, backgroundColor: hue.emerald.solid, alignItems: 'center', justifyContent: 'center' },
  avatarText: { color: color.white, fontSize: 20 },
  name: { flex: 1, fontSize: 22 },
  card: {
    alignItems: 'center',
    gap: space.s,
    padding: space.xl,
    borderRadius: radius.panel,
    borderWidth: outline,
    borderBottomWidth: outline + 2,
    borderColor: color.hairline,
    backgroundColor: color.raised,
  },
  bar: { alignSelf: 'stretch', flexDirection: 'row', marginTop: space.s },
  stats: { flexDirection: 'row', gap: space.s, alignSelf: 'stretch', marginTop: space.l },
  stat: { flexGrow: 1, paddingVertical: space.m, alignItems: 'center', gap: 2 },
  statRow: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  statValue: { fontSize: 22 },
  statLabel: { fontSize: 12 },
  flex: { flex: 1 },
  group: { gap: space.s },
  groupTitle: { marginLeft: space.xs },
  list: { borderRadius: radius.card, borderWidth: outline, borderColor: color.hairline, overflow: 'hidden', backgroundColor: color.raised },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.m, minHeight: 56, paddingHorizontal: space.l },
  rowLine: { borderTopWidth: 1, borderTopColor: color.rule },
  rowIcon: { width: 24, height: 24 },
  iconBox: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center' },
});
