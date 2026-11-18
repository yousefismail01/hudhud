import { router } from '@/lib/router';
import { SymbolView } from 'expo-symbols';
import { useMemo, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Rise } from '@/components/motion';
import { TabInset } from '@/constants/theme';
import { juzOfAyah, juzRange, surahOfAyah, TOTAL_JUZ } from '@/data/quran';
import { goalFor } from '@/lib/goal-words';
import { type GoalOutlook, GOAL_WORD } from '@/lib/goals';
import { juzComplete, juzCounts } from '@/lib/outline';
import { showsQuranActions } from '@/lib/shown';
import type { Card as Person } from '@/lib/social/decode';
import { byJuz, hereWord } from '@/lib/social/places';
import { useSocialScreen } from '@/state/social-screen';
import { useProgress, useSettings, useToday } from '@/state/store';
import { Button, feel, Lipped, Wash } from '@/ui/core';
import { juzNode, type JuzSummary, NODE_WORD } from '@/ui/nodes';
import { JuzBadge } from '@/ui/catalogue-art';
import { PathNode } from '@/ui/path-node';
import { AvatarStack } from '@/ui/social';
import { useFriendPlaces } from '@/ui/social-hooks';
import { color, hue, margin, outline, radius, readHue, space } from '@/ui/tokens';
import { Txt } from '@/ui/type';

const PER_SECTION = 6;

/**
 * The Quran tab, in the reference's catalogue form: sections of six juz as
 * tiles across the top, the chosen section's header, then its juz as cards
 * with their platform and a thin line for how much is kept. A juz opens its path.
 */
export default function QuranScreen() {
  const { goals } = useToday();
  const { snapshot, now, khatm } = useProgress();
  const { settings } = useSettings();
  // Where the khatm going stands: a reading mark on its juz, never a memorized state.
  const readingJuz = khatm.current ? juzOfAyah(khatm.current.position) : null;
  // Friends who share their place, by the juz they are working in (lib/social/places).
  const places = useFriendPlaces(useSocialScreen().social);
  const friendsIn = useMemo(() => byJuz(places), [places]);
  const order = useMemo(
    () => Array.from({ length: TOTAL_JUZ }, (_, i) => (settings.direction !== 'start' ? TOTAL_JUZ - i : i + 1)),
    [settings.direction],
  );
  // The counts are the juz screen's own (sections kept in full), so the two never disagree.
  const all = useMemo(
    () =>
      new Map(
        order.map((juz) => {
          const { kept, total } = juzCounts(snapshot, juz).passages;
          // Complete is the count (every section kept), never the node's colour: a slipping juz is still complete.
          return [juz, { ...juzNode(snapshot, juz, now), kept, total, complete: juzComplete(snapshot, juz) }];
        }),
      ),
    [order, snapshot, now],
  );
  const sections = useMemo(
    () => Array.from({ length: TOTAL_JUZ / PER_SECTION }, (_, s) => order.slice(s * PER_SECTION, s * PER_SECTION + PER_SECTION).map((juz) => all.get(juz)!)),
    [order, all],
  );
  // Open on the section where the reciter is now: the first with a juz not yet complete.
  // A reader who does no hifz opens where their khatm is.
  const [chosen, setChosen] = useState(() =>
    settings.hifz === false && readingJuz
      ? Math.max(0, sections.findIndex((list) => list.some((j) => j.juz === readingJuz)))
      : Math.max(0, sections.findIndex((list) => list.some((j) => !j.complete))),
  );
  const section = sections[chosen];
  const complete = section.filter((j) => j.complete).length;
  const first = section[0].juz;
  const last = section[section.length - 1].juz;

  return (
    <SafeAreaView style={styles.screen} edges={['top']}>
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false} stickyHeaderIndices={[0]}>
        <View style={styles.chipsWrap}>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
            {sections.map((list, i) => {
              const on = i === chosen;
              const a = list[0].juz;
              const b = list[list.length - 1].juz;
              const lead = list.find((j) => j.state !== 'locked') ?? list[0];
              return (
                <View key={i} style={styles.chip}>
                  <Lipped
                    accessibilityRole="tab"
                    accessibilityLabel={`Juz ${a} to ${b}`}
                    accessibilityState={{ selected: on }}
                    onPress={() => {
                      feel.select();
                      setChosen(i);
                    }}
                    face={on ? color.mintCard : color.raised}
                    edge={on ? hue.emerald.base : color.hairline}
                    depth={0}
                    round={20}
                    faceStyle={[styles.chipFace, on && styles.chipOn]}>
                    <PathNode state={lead.state} size={58} />
                  </Lipped>
                  <Txt variant="caption" tone="text" style={styles.chipLabel}>
                    {a}–{b}
                  </Txt>
                  <View style={[styles.underline, on && { backgroundColor: hue.emerald.base }]} />
                </View>
              );
            })}
          </ScrollView>
        </View>

        <View style={styles.header}>
          <Wash from={color.mint} to={color.canvas} />
          <View style={styles.headerText}>
            <Txt variant="title" accessibilityRole="header">
              Juz {first} to {last}
            </Txt>
            <Txt variant="body" tone="muted">
              {complete} of {section.length} complete
            </Txt>
            {/* What you have memorized, edited here; something recited away from the app, logged here. */}
            {showsQuranActions(settings.hifz) ? (
              <View style={styles.actions}>
                <Button kind="outline" small symbol="pencil" label="Edit memorized" onPress={() => router.push('/memorized')} />
                <Button kind="outline" small symbol="plus" label="Log a session" onPress={() => router.push('/log-session')} />
              </View>
            ) : null}
          </View>
          <PathNode state={complete === section.length ? 'juzComplete' : (section.find((j) => j.state !== 'locked') ?? section[0]).state} size={96} />
        </View>

        <View style={styles.list}>
          {section.map((item, i) => (
            <Rise key={item.juz} delay={i * 40}>
              {i > 0 ? <View style={styles.connector} /> : null}
              <JuzCard item={item} reading={item.juz === readingJuz} goal={goalFor(goals, 'juz', item.juz)} friends={friendsIn.get(item.juz) ?? NO_ONE} />
            </Rise>
          ))}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const NO_ONE: Person[] = [];

/** `goal`: the open dated goal for this juz (lib/goals), marked on the card; set one from the juz's path. */
function JuzCard({ item, reading, goal, friends }: { item: JuzSummary; reading: boolean; goal: GoalOutlook | null; friends: Person[] }) {
  const opens = surahOfAyah(juzRange(item.juz).start);
  const share = item.total ? item.kept / item.total : 0;
  return (
    <Lipped
      accessibilityRole="button"
      accessibilityLabel={`Juz ${item.juz}, from ${opens.en}. ${NODE_WORD[item.state]}, ${item.kept} of ${item.total} sections kept${item.slipping ? `, ${item.slipping} slipping` : ''}${reading ? '. Your khatm is here' : ''}${goal ? `. Goal, ${GOAL_WORD[goal.status]}` : ''}${friends.length ? `. ${hereWord(friends)}` : ''}. Opens its path`}
      onPress={() => {
        feel.select();
        router.push({ pathname: '/juz/[juz]', params: { juz: String(item.juz) } });
      }}
      face={color.raised}
      edge={color.ledge}
      depth={4}
      round={radius.card}
      faceStyle={styles.card}>
      <JuzBadge juz={item.juz} size={68} />
      <View style={styles.cardText}>
        <View style={styles.titleRow}>
          <Txt variant="label" style={styles.cardTitle}>
            Juz {item.juz}
          </Txt>
          {reading ? (
            <View style={styles.readMark}>
              <SymbolView accessible={false} name="book.fill" size={12} tintColor={hue[readHue].text} />
              <Txt variant="caption" style={styles.readMarkText}>
                Reading
              </Txt>
            </View>
          ) : null}
          {goal ? (
            <View style={styles.goalMark}>
              <SymbolView accessible={false} name="target" size={12} tintColor={hue.gold.text} />
              <Txt variant="caption" style={styles.goalMarkText}>
                Goal
              </Txt>
            </View>
          ) : null}
        </View>
        <Txt variant="caption">
          {opens.en} · {item.kept}/{item.total} sections
        </Txt>
        {item.kept > 0 ? (
          <View style={styles.line}>
            <View style={[styles.lineFill, { width: `${Math.max(4, share * 100)}%`, backgroundColor: item.slipping ? hue.coral.base : hue.emerald.base }]} />
          </View>
        ) : null}
      </View>
      {/* Small and at the edge: who else is in this juz, never more than three faces. */}
      <AvatarStack people={friends} size={26} />
    </Lipped>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.canvas },
  content: { paddingBottom: TabInset + space.xl },
  chipsWrap: { backgroundColor: color.canvas, paddingTop: space.s },
  chips: { paddingHorizontal: margin.screen, gap: space.m },
  chip: { alignItems: 'center', gap: 6 },
  chipFace: { width: 88, height: 64, alignItems: 'center', justifyContent: 'center', borderWidth: outline, borderColor: color.hairline },
  chipOn: { borderWidth: 3, borderColor: hue.emerald.base },
  chipLabel: { fontFamily: 'HankenGrotesk_500Medium', fontSize: 14 },
  underline: { width: 64, height: 4, borderRadius: 2, backgroundColor: 'transparent' },
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: margin.screen + space.s, paddingVertical: space.xl, gap: space.m },
  headerText: { flex: 1, gap: space.xs },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: space.s, marginTop: space.s },
  list: { paddingHorizontal: margin.screen },
  connector: { width: 2, height: 14, backgroundColor: color.hairline, alignSelf: 'center' },
  card: { flexDirection: 'row', alignItems: 'center', gap: space.m, padding: space.m, paddingRight: space.l, minHeight: 100, borderWidth: outline, borderColor: color.hairline },
  cardText: { flex: 1, gap: 4 },
  cardTitle: { fontSize: 17, fontFamily: 'HankenGrotesk_600SemiBold' },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: space.s },
  readMark: { flexDirection: 'row', alignItems: 'center', gap: 4, borderRadius: radius.full, paddingHorizontal: space.s, paddingVertical: 2, backgroundColor: hue[readHue].wash },
  readMarkText: { fontFamily: 'HankenGrotesk_700Bold', fontSize: 12, lineHeight: 16, color: hue[readHue].text },
  goalMark: { flexDirection: 'row', alignItems: 'center', gap: 4, borderRadius: radius.full, paddingHorizontal: space.s, paddingVertical: 2, backgroundColor: hue.gold.wash },
  goalMarkText: { fontFamily: 'HankenGrotesk_700Bold', fontSize: 12, lineHeight: 16, color: hue.gold.text },
  line: { height: 4, borderRadius: 2, backgroundColor: color.trackSoft, marginTop: 6, width: '80%', overflow: 'hidden' },
  lineFill: { height: 4, borderRadius: 2 },
});
