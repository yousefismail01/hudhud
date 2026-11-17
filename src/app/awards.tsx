import { router } from '@/lib/router';
import { SymbolView, type SFSymbol } from 'expo-symbols';
import { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Emblem } from '@/emblems/emblem';
import { emblemState } from '@/emblems/tiers';
import { type Award, awardsFor, recordsFor } from '@/lib/game';
import { shareLine, shareMessage } from '@/lib/share-card';
import { useStore } from '@/state/store';
import { Art } from '@/ui/art';
import { hasMedal, MedalArt } from '@/ui/badges';
import { Button, feel, NavBar } from '@/ui/core';
import { Progress } from '@/ui/data';
import { ShareCardButton } from '@/ui/share-card';
import { Sheet } from '@/ui/sheet';
import { color, hue, type HueName, margin, radius, space } from '@/ui/tokens';
import { Txt } from '@/ui/type';

/**
 * Milestones, in the reference's profile and completion parts (#39, #114):
 * the streak and level as two tiles, records as small tiles, the badges as a
 * grid of medals that open to say what earns them, and the emblem shelf.
 */
export default function AwardsScreen() {
  const { snapshot, log, now, level, streak, settings, holds, frozenDays } = useStore();
  const emblems = useMemo(() => Array.from({ length: 114 }, (_, i) => emblemState(snapshot, holds, i + 1, now)).filter((e) => e.earned), [snapshot, holds, now]);
  const awards = useMemo(() => awardsFor(snapshot, log, now, settings.days, frozenDays), [snapshot, log, now, settings.days, frozenDays]);
  const records = useMemo(() => recordsFor(log, settings.days, frozenDays), [log, settings.days, frozenDays]);
  const earned = awards.filter((a) => a.earned).length;
  const [open, setOpen] = useState<Award | null>(null);

  return (
    <SafeAreaView style={styles.screen} edges={['top']}>
      <NavBar title="Milestones" onBack={() => router.back()} />
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <View style={styles.tiles}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`${streak} day streak. Open streak`}
            onPress={() => router.push('/streak')}
            style={({ pressed }) => [styles.tile, { borderColor: hue.gold.bright, backgroundColor: hue.gold.wash }, pressed && styles.pressed]}>
            <Art name={streak > 0 ? 'streakLit' : 'streakUnlit'} size={64} />
            <Txt variant="title" style={styles.tileValue}>
              {streak}
            </Txt>
            <Txt variant="micro" tone="muted">
              Day streak
            </Txt>
          </Pressable>
          {/* It looks like the streak tile beside it, so it acts like it: noor comes from recitations, in History. */}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Level ${level.level}, ${level.into} of ${level.needed} noor. Open History`}
            onPress={() => router.push('/history')}
            style={({ pressed }) => [styles.tile, { borderColor: hue.emerald.bright, backgroundColor: hue.emerald.wash }, pressed && styles.pressed]}>
            <Art name="levelUpBadge" size={64} />
            <Txt variant="title" style={styles.tileValue}>
              {level.level}
            </Txt>
            <Txt variant="micro" tone="muted">
              Level
            </Txt>
            <View style={styles.levelBar}>
              <Progress value={level.needed ? level.into / level.needed : 0} tone="gold" />
            </View>
          </Pressable>
        </View>

        <View style={styles.records}>
          {records.slice(0, 4).map((record) => (
            <Record key={record.id} value={record.value} label={record.title} tone="blue" />
          ))}
        </View>

        <View style={styles.sectionHead}>
          <Txt variant="label" style={styles.sectionTitle} accessibilityRole="header">
            Badges
          </Txt>
          <Txt variant="caption">
            {earned} of {awards.length}
          </Txt>
        </View>
        <View style={styles.grid}>
          {awards.map((award) => (
            <Pressable
              key={award.id}
              accessibilityRole="button"
              accessibilityLabel={`${award.title}, ${award.earned ? 'earned' : 'not yet earned'}`}
              onPress={() => {
                feel.select();
                setOpen(award);
              }}
              style={({ pressed }) => [styles.badge, pressed && styles.pressed]}>
              <Medal id={award.id} symbol={award.symbol} earned={award.earned} />
              <Txt variant="caption" center numberOfLines={2} style={[styles.badgeTitle, !award.earned && { color: color.muted }]}>
                {award.title}
              </Txt>
            </Pressable>
          ))}
        </View>

        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Collection, ${emblems.length} emblems. Open`}
          onPress={() => router.push('/collection')}
          style={({ pressed }) => [styles.shelf, pressed && styles.pressed]}>
          <View style={styles.grow}>
            <Txt variant="label" style={styles.sectionTitle}>
              Collection
            </Txt>
            <Txt variant="caption">{emblems.length ? `${emblems.length} emblems` : 'None yet'}</Txt>
          </View>
          <View style={styles.stack}>
            {emblems.slice(-3).map((emblem, index) => (
              <View key={emblem.surah} style={index > 0 && styles.overlap}>
                <Emblem surah={emblem.surah} size={48} tier={emblem.tier} dim={emblem.dim} />
              </View>
            ))}
          </View>
          <SymbolView accessible={false} name="chevron.right" size={13} weight="semibold" tintColor={color.faint} />
        </Pressable>
      </ScrollView>

      <Sheet visible={!!open} title={open?.title ?? ''} message={open ? (open.earned ? open.detail : (open.progress ?? open.detail)) : undefined} onClose={() => setOpen(null)}>
        {open ? (
          <View style={styles.sheetMedal}>
            <Medal id={open.id} symbol={open.symbol} earned={open.earned} size={112} />
          </View>
        ) : null}
        {/* An earned award with the owner's medal can go out as a card. */}
        {open?.earned && hasMedal(open.id) ? (
          <ShareCardButton
            art={(size) => (hasMedal(open.id) ? <MedalArt id={open.id} earned size={size} /> : null)}
            line={shareLine({ kind: 'award', title: open.title })}
            message={shareMessage({ kind: 'award', title: open.title })}
          />
        ) : null}
        <Button label="Close" onPress={() => setOpen(null)} />
      </Sheet>
    </SafeAreaView>
  );
}

/** A medal: the owner's drawn medal where the award has one; otherwise a gold disc when earned, a pale one waiting, with a symbol naming the award. */
function Medal({ id, symbol, earned, size = 76 }: { id: string; symbol: string; earned: boolean; size?: number }) {
  if (hasMedal(id)) return <MedalArt id={id} earned={earned} size={size} />;
  return (
    <View style={[styles.medal, { width: size, height: size, borderRadius: size / 2 }, earned ? styles.medalOn : styles.medalOff]}>
      <View style={[styles.medalInner, { width: size * 0.72, height: size * 0.72, borderRadius: size }, earned ? { backgroundColor: hue.gold.bright } : { backgroundColor: color.dot }]}>
        <SymbolView accessible={false} name={symbol as SFSymbol} size={size * 0.34} weight="bold" tintColor={earned ? hue.gold.deep : color.faint} />
      </View>
    </View>
  );
}

function Record({ value, label, tone }: { value: string; label: string; tone: HueName }) {
  return (
    <View style={styles.record} accessible accessibilityLabel={`${label}: ${value}`}>
      <Txt variant="title" style={[styles.recordValue, { color: hue[tone].text }]} numberOfLines={1} adjustsFontSizeToFit>
        {value}
      </Txt>
      <Txt variant="caption" numberOfLines={2}>
        {label}
      </Txt>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.canvas },
  content: { paddingHorizontal: margin.screen, paddingBottom: space.xxxl, gap: space.l },
  grow: { flex: 1, gap: 2 },
  pressed: { opacity: 0.7 },
  tiles: { flexDirection: 'row', gap: space.m },
  tile: { flex: 1, alignItems: 'center', gap: 2, paddingVertical: space.l, paddingHorizontal: space.m, borderRadius: radius.card, borderWidth: 2, borderBottomWidth: 4 },
  tileValue: { fontSize: 34, lineHeight: 40 },
  levelBar: { alignSelf: 'stretch', flexDirection: 'row', marginTop: space.s },
  records: { flexDirection: 'row', flexWrap: 'wrap', gap: space.s },
  record: { width: '48.5%', padding: space.m, borderRadius: radius.tile, backgroundColor: color.well, gap: 2 },
  recordValue: { fontSize: 24, lineHeight: 30 },
  sectionHead: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', marginTop: space.s },
  sectionTitle: { fontFamily: 'HankenGrotesk_700Bold', fontSize: 18 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', rowGap: space.l },
  badge: { width: '33.33%', alignItems: 'center', gap: space.xs, paddingHorizontal: 4, minHeight: 44 },
  badgeTitle: { color: color.text, fontFamily: 'HankenGrotesk_600SemiBold' },
  medal: { alignItems: 'center', justifyContent: 'center', borderWidth: 3, borderBottomWidth: 6 },
  medalOn: { backgroundColor: hue.gold.base, borderColor: hue.gold.deep },
  medalOff: { backgroundColor: color.medalOff, borderColor: color.medalOffLine },
  medalInner: { alignItems: 'center', justifyContent: 'center' },
  shelf: { flexDirection: 'row', alignItems: 'center', gap: space.m, padding: space.l, borderRadius: radius.card, borderWidth: 2, borderBottomWidth: 4, borderColor: color.hairline, marginTop: space.s },
  stack: { flexDirection: 'row' },
  overlap: { marginLeft: -14 },
  sheetMedal: { alignItems: 'center' },
});
