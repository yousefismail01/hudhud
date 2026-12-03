import { useLocalSearchParams } from 'expo-router';
import { type ComponentRef, useMemo, useRef } from 'react';
import { PixelRatio, RefreshControl, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { leave, SocialGate } from '@/components/social-gate';
import { type AyahRange, ayahRef, juzRange, surahOfAyah } from '@/data/quran';
import { juzOutline, type PassageEntry } from '@/lib/outline';
import { juzPositions, passageStateOf } from '@/lib/social/decode';
import { placeOf } from '@/lib/social/places';
import type { PassageShareState } from '@/lib/social/types';
import { type SocialScreen, useSocialScreen } from '@/state/social-screen';
import { Avatar } from '@/ui/avatar';
import { JuzBadge } from '@/ui/catalogue-art';
import { NavBar } from '@/ui/core';
import { PathNode, type PathNodeState } from '@/ui/path-node';
import { Empty, Loading, nameOf, Problem } from '@/ui/social';
import { type Found, usePerson } from '@/ui/social-hooks';
import { SurahHeader } from '@/ui/surah';
import { color, margin, outline, radius, space, usePalette, useLines } from '@/ui/tokens';
import { face, Txt } from '@/ui/type';

/** A shared section as a platform: nothing of a rating or a weak spot, only how far along it is. */
const NODE: Record<PassageShareState, PathNodeState> = { none: 'locked', learning: 'memorizing', kept: 'solid', settled: 'settled' };
const WORD: Record<PassageShareState, string> = { none: 'Not started', learning: 'Learning', kept: 'Memorized', settled: 'Memorized' };

type Row =
  | { type: 'hizb'; hizb: number }
  | { type: 'quarter'; name: string; key: number }
  | { type: 'surah'; surah: number }
  | { type: 'node'; entry: PassageEntry; range: AyahRange };

function ayahsWord({ start, end }: AyahRange): string {
  const a = ayahRef(start).ayah;
  const b = ayahRef(end).ayah;
  return a === b ? `Ayah ${a}` : `Ayahs ${a}–${b}`;
}

/**
 * One juz of a friend's (or a group member's) Quran as the path: the sections
 * they have kept, the one they are learning, and their avatar standing where
 * they are now. To look at, not to change: nothing here is pressable.
 * Preview in development: /friend-juz?preview=full&id=00000000-0000-4000-8000-000000000002&juz=28
 */
export default function FriendJuzScreen() {
  const screen = useSocialScreen();
  return (
    <SocialGate screen={screen} title="Path">
      {() => <FriendJuz screen={screen} />}
    </SocialGate>
  );
}

function FriendJuz({ screen }: { screen: SocialScreen }) {
  const params = useLocalSearchParams<{ id?: string; juz?: string; group?: string }>();
  const id = typeof params.id === 'string' ? params.id : '';
  const juz = Math.min(30, Math.max(1, Number(params.juz) || 1));
  const group = typeof params.group === 'string' && params.group ? params.group : null;
  const person = usePerson(screen.social, id, group);
  const palette = usePalette();

  return (
    <SafeAreaView style={styles.screen} edges={['top']}>
      <NavBar onBack={leave} />
      {!person.ready ? (
        person.failure ? (
          <Problem failure={person.failure} onRetry={person.refresh} />
        ) : (
          <Loading />
        )
      ) : !person.value ? (
        // Gone from the list (a removed friend, or left the group): not the same as a place kept private.
        <Empty symbol="person.crop.circle.badge.xmark" title="Not found" line="They’re no longer in your friends or this group." />
      ) : !person.value.summary?.passages ? (
        <Empty symbol="eye.slash" title="Nothing to show" line="Their place isn’t shared." />
      ) : (
        <Path found={person.value} juz={juz} refresh={<RefreshControl refreshing={person.refreshing} onRefresh={person.refresh} tintColor={palette.color.muted} />} />
      )}
    </SafeAreaView>
  );
}

function Path({ found, juz, refresh }: { found: Found; juz: number; refresh: React.ReactElement<React.ComponentProps<typeof RefreshControl>> }) {
  const lines = useLines();
  const { width } = useWindowDimensions();
  const summary = found.summary!;
  const name = nameOf(found.profile);
  const within = juzRange(juz);
  const counts = juzPositions(summary)?.[juz - 1];
  const here = placeOf(summary)?.passage ?? null;

  const rows = useMemo(() => {
    const list: Row[] = [];
    let lastSurah = 0;
    for (const hizb of juzOutline(juz)) {
      list.push({ type: 'hizb', hizb: hizb.hizb });
      hizb.quarters.forEach((quarter, qi) => {
        if (qi > 0 && quarter.passages.length) list.push({ type: 'quarter', name: ['', 'Quarter', 'Half', 'Three quarters'][qi], key: quarter.quarter });
        for (const entry of quarter.passages) {
          // A passage that began in the juz before shows only its part here.
          const range = { start: Math.max(entry.range.start, within.start), end: Math.min(entry.range.end, within.end) };
          const surah = surahOfAyah(range.start).n;
          if (surah !== lastSurah) {
            list.push({ type: 'surah', surah });
            lastSurah = surah;
          }
          list.push({ type: 'node', entry, range });
        }
      });
    }
    return list;
  }, [juz, within.start, within.end]);

  const scroller = useRef<ComponentRef<typeof ScrollView>>(null);
  const scrolled = useRef(false);
  const nodeSize = Math.round(Math.min(width, 480) * 0.27);
  const face = Math.round(nodeSize * 0.5);
  const zig = [-0.18, 0, 0.18, 0].map((f) => PixelRatio.roundToNearestPixel(f * Math.min(width, 480)));
  let step = 0;

  return (
    <ScrollView ref={scroller} contentContainerStyle={styles.content} showsVerticalScrollIndicator={false} refreshControl={refresh}>
      <View style={styles.head}>
        <JuzBadge juz={juz} size={96} />
        <Txt variant="display" center accessibilityRole="header">
          Juz {juz}
        </Txt>
        <View style={styles.who}>
          <Avatar avatar={found.profile.avatar} of={found.profile} size={28} />
          <Txt variant="label" tone="muted">
            {name}
            {counts ? ` · ${counts.kept} of ${counts.total} memorized` : ''}
          </Txt>
        </View>
      </View>

      {rows.map((row) => {
        if (row.type === 'hizb') {
          return (
            <View key={`h${row.hizb}`} style={[styles.banner, { borderColor: lines.hue.emerald.base }]} accessibilityRole="header">
              <Txt variant="micro" tone="emerald">
                Hizb {row.hizb}
              </Txt>
            </View>
          );
        }
        if (row.type === 'quarter') {
          return (
            <Txt key={`q${row.key}`} variant="micro" tone="muted" center style={styles.quarter}>
              {row.name}
            </Txt>
          );
        }
        if (row.type === 'surah') {
          return (
            <View key={`s${row.surah}`} style={styles.surah}>
              <SurahHeader surah={row.surah} />
            </View>
          );
        }
        const { entry, range } = row;
        const offset = zig[step++ % zig.length];
        const state = passageStateOf(summary, entry.passage) ?? 'none';
        const isHere = entry.passage === here;
        const left = offset > 0;
        return (
          <View
            key={`p${entry.passage}`}
            accessible
            accessibilityLabel={`${ayahsWord(range)}, ${WORD[state]}${isHere ? `. ${name} is here` : ''}`}
            style={[styles.nodeRow, { height: nodeSize * 0.92 + (isHere ? face * 0.7 : 0), transform: [{ translateX: offset }] }]}
            onLayout={
              isHere
                ? (event) => {
                    if (scrolled.current) return;
                    scrolled.current = true;
                    const y = event.nativeEvent.layout.y;
                    requestAnimationFrame(() => scroller.current?.scrollTo({ y: Math.max(0, y - 240), animated: true }));
                  }
                : undefined
            }>
            <View style={[styles.node, { width: nodeSize }]}>
              {isHere ? (
                // Their avatar stands on the platform's top face, as Hudhud does on the reciter's own path.
                <View style={[[styles.face, { borderColor: lines.hue.emerald.base }], { width: face + 8, height: face + 8, borderRadius: (face + 8) / 2, marginBottom: -Math.round(nodeSize * 0.42) }]}>
                  <Avatar avatar={found.profile.avatar} of={found.profile} size={face} />
                </View>
              ) : null}
              <PathNode state={NODE[state]} size={nodeSize} />
            </View>
            <View style={[styles.nodeLabel, { marginLeft: nodeSize / 2 + 4 }, left && [styles.nodeLabelLeft, { marginRight: nodeSize / 2 + 4 }]]}>
              <Txt variant="label" style={[styles.nodeText, state === 'none' && { color: color.muted }]}>
                {ayahsWord(range)}
              </Txt>
              <Txt variant="caption" tone={isHere ? 'emerald' : undefined} style={isHere ? styles.nodeText : undefined}>
                {isHere ? `${name} is here` : WORD[state]}
              </Txt>
            </View>
          </View>
        );
      })}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.canvas },
  content: { paddingHorizontal: margin.screen, gap: space.s, paddingBottom: space.xxxl * 2 },
  head: { alignItems: 'center', gap: space.s, paddingHorizontal: space.l, marginBottom: space.l },
  who: { flexDirection: 'row', alignItems: 'center', gap: space.s },
  banner: {
    alignItems: 'center',
    paddingVertical: space.m,
    marginTop: space.l,
    marginBottom: space.s,
    borderRadius: radius.card,
    borderWidth: outline,
    borderBottomWidth: outline + 3,
    backgroundColor: color.raised,
  },
  quarter: { marginVertical: space.s },
  surah: { marginVertical: space.s },
  nodeRow: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'center' },
  node: { alignItems: 'center', justifyContent: 'flex-end' },
  face: { zIndex: 2, alignItems: 'center', justifyContent: 'center', backgroundColor: color.raised, borderWidth: outline },
  nodeLabel: { position: 'absolute', left: '50%', bottom: space.l, width: 150 },
  nodeLabelLeft: { left: undefined, right: '50%', marginLeft: 0, alignItems: 'flex-end' },
  nodeText: { fontFamily: face.bold },
});
