import { Redirect, useLocalSearchParams, useRouter } from 'expo-router';
import { type ReactNode, useState } from 'react';
import { Image, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Emblem } from '@/emblems/emblem';
import { type Shared, shareLine, shareMessage } from '@/lib/share-card';
import { Art } from '@/ui/art';
import { MedalArt } from '@/ui/badges';
import { NavBar } from '@/ui/core';
import { artSize, ShareCard, ShareCardButton } from '@/ui/share-card';
import { color, margin, radius, space } from '@/ui/tokens';
import { Txt } from '@/ui/type';

type Bench = { name: string; shared: Shared; art: (size: number) => ReactNode; caption?: string };

const CARDS: Bench[] = [
  { name: 'Surah emblem', shared: { kind: 'emblem', surah: 'Al-Mulk' }, art: (size) => <Emblem surah={67} size={size} bare /> },
  { name: 'Award', shared: { kind: 'award', title: 'First juz' }, art: (size) => <MedalArt id="juz1" earned size={size} /> },
  { name: 'Award (streak)', shared: { kind: 'award', title: 'Steadfast' }, art: (size) => <MedalArt id="streak40" earned size={size} /> },
  { name: 'Khatm', shared: { kind: 'khatm', count: 3 }, art: (size) => <Art name="khatmComplete" size={size} /> },
  { name: 'First khatm', shared: { kind: 'khatm', count: 1 }, art: (size) => <Art name="khatmComplete" size={size} /> },
  { name: 'Level', shared: { kind: 'level', level: 12 }, art: (size) => <Art name="levelUpBadge" size={size} /> },
  { name: 'Group khatm, public', shared: { kind: 'groupKhatm', name: 'Fajr circle', public: true }, art: (size) => <Art name="khatmComplete" size={size} /> },
  { name: 'Group khatm, private', shared: { kind: 'groupKhatm', name: 'Fajr circle', public: false }, art: (size) => <Art name="khatmComplete" size={size} /> },
  { name: 'Long line', shared: { kind: 'emblem', surah: 'Al-Mumtahanah' }, art: (size) => <Emblem surah={60} size={size} bare /> },
  { name: 'With a caption (for goals)', shared: { kind: 'award', title: 'Juz 30 by Ramadan' }, art: (size) => <MedalArt id="surah1" earned size={size} />, caption: 'Goal reached' },
];

/**
 * Development only: every share card as it goes out, `/dev/cards`. Each has
 * its Share button; the image it made is shown under it (on a simulator the
 * share sheet itself is not opened). `?only=3` shows one card.
 */
export default function CardsBench() {
  const router = useRouter();
  const { width } = useWindowDimensions();
  const { only } = useLocalSearchParams<{ only?: string }>();
  const [made, setMade] = useState<Record<string, string>>({});
  if (!__DEV__) return <Redirect href="/" />;
  const size = Math.min(width - margin.screen * 2, 360);
  const cards = only ? CARDS.filter((_, i) => String(i) === only) : CARDS;

  return (
    <SafeAreaView style={styles.screen} edges={['top']}>
      <NavBar title="Share cards" onBack={() => router.back()} />
      <ScrollView contentContainerStyle={styles.content}>
        {cards.map((card) => {
          const line = shareLine(card.shared);
          return (
            <View key={card.name} style={styles.block}>
              <Txt variant="micro" tone="muted">
                {card.name}
              </Txt>
              <View style={[styles.frame, { width: size, height: size }]}>
                <ShareCard art={card.art(artSize(size))} line={line} caption={card.caption} size={size} />
              </View>
              <ShareCardButton
                art={card.art}
                line={line}
                caption={card.caption}
                message={shareMessage(card.shared)}
                onOutcome={(outcome) => {
                  if ('uri' in outcome) setMade((m) => ({ ...m, [card.name]: outcome.uri }));
                }}
                style={{ width: size }}
              />
              {made[card.name] ? (
                <>
                  <Txt variant="caption">The image made (1080 × 1080):</Txt>
                  <Image source={{ uri: made[card.name] }} accessibilityLabel={`${line}, as shared`} style={[styles.made, { width: size, height: size }]} />
                </>
              ) : null}
            </View>
          );
        })}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.canvas },
  content: { alignItems: 'center', paddingBottom: space.xxxl, gap: space.xl },
  block: { alignItems: 'center', gap: space.s },
  frame: { borderRadius: radius.card, overflow: 'hidden', borderWidth: 1, borderColor: color.hairline },
  made: { borderWidth: 1, borderColor: color.hairline },
});
