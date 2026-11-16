import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Rise } from '@/components/motion';
import { AVATAR_COUNT } from '@/lib/account';
import { decodeUpdate, type Friend, hueIndex } from '@/lib/friends';
import { useStore } from '@/state/store';
import { Button, feel, IconButton } from '@/ui/core';
import { Avatar } from '@/ui/avatar';
import { ConfettiDiscs } from '@/ui/confetti';
import { color, type HueName, margin, space } from '@/ui/tokens';
import { Txt } from '@/ui/type';

const TONES: HueName[] = ['emerald', 'gold', 'blue', 'coral', 'sand'];
/** The update carries a size in Madinah pages; it is shown as the juz it comes to, as on Friends. */
const juzText = (pages: number) => {
  const juz = pages / (604 / 30);
  return `${juz >= 10 ? Math.round(juz) : Math.round(juz * 10) / 10} juz`;
};

type Saved = { friend: Friend; result: 'added' | 'updated' | 'same' } | 'failed';

/**
 * Where an update link lands. It reads the link, adds or refreshes that friend
 * on this phone, and says which. Opening the same link again changes nothing.
 */
export default function FriendLinkScreen() {
  const { width, height } = useWindowDimensions();
  const { u } = useLocalSearchParams<{ u?: string | string[] }>();
  const encoded = Array.isArray(u) ? u[0] : u;
  const { friends, profile, receiveUpdate } = useStore();
  const update = useMemo(() => decodeUpdate(encoded), [encoded]);
  const own = !!update && update.id === profile?.id;
  // What saving each link gave, keyed by the link, so a link is saved once and a new one starts fresh.
  const [saved, setSaved] = useState<{ key: string; value: Saved } | null>(null);
  const started = useRef<string | null>(null);

  useEffect(() => {
    if (!update || own || !encoded || started.current === encoded) return;
    started.current = encoded;
    const before = friends.find((f) => f.id === update.id);
    receiveUpdate(encoded)
      .then((friend) => {
        if (!friend) return setSaved({ key: encoded, value: 'failed' });
        const result = !before ? 'added' : before.at < update.at ? 'updated' : 'same';
        if (result !== 'same') feel.success();
        setSaved({ key: encoded, value: { friend, result } });
      })
      .catch(() => setSaved({ key: encoded, value: 'failed' }));
  }, [encoded, update, own, friends, receiveUpdate]);

  const current = saved && saved.key === encoded ? saved.value : null;
  const status = !update || current === 'failed' ? 'bad' : own ? 'own' : current ? 'ok' : 'reading';

  const leave = () => (router.canGoBack() ? router.back() : router.replace('/'));
  const toFriends = () => router.replace('/friends');

  if (status === 'reading') return <SafeAreaView style={styles.screen} />;

  if (status !== 'ok' || !current || current === 'failed') {
    return (
      <SafeAreaView style={styles.screen}>
        <View style={styles.nav}>
          <IconButton symbol="xmark" label="Close" onPress={leave} />
        </View>
        <View style={styles.middle}>
          <Txt variant="display" accessibilityRole="header">
            {status === 'own' ? 'This is your own update' : 'This link could not be read'}
          </Txt>
          <Txt variant="body" tone="muted">
            {status === 'own'
              ? 'Send it to a friend instead.'
              : 'Ask your friend for a new link.'}
          </Txt>
        </View>
        <View style={styles.foot}>
          <Button label="Go to Friends" onPress={toFriends} />
        </View>
      </SafeAreaView>
    );
  }

  const { friend, result } = current;
  const tone = TONES[hueIndex(friend.id, TONES.length)];
  const said = result === 'added' ? 'Added to your friends' : result === 'updated' ? 'Their card is updated' : 'You already have this update';
  return (
    <SafeAreaView style={styles.screen}>
      {result !== 'same' ? <ConfettiDiscs width={width} height={height} /> : null}
      <View style={styles.nav}>
        <IconButton symbol="xmark" label="Close" onPress={leave} />
      </View>
      <View style={styles.middle}>
        <Rise style={styles.hero}>
          <Avatar avatar={hueIndex(friend.id, AVATAR_COUNT)} size={150} />
        </Rise>
        <Rise delay={120}>
          <Txt variant="voice" tone="muted">
            From
          </Txt>
          <Txt variant="display" accessibilityRole="header">
            {friend.name}
          </Txt>
        </Rise>
        <Rise delay={240} style={styles.copy}>
          <Txt variant="title" tone={tone}>
            {friend.streak} day streak · {juzText(friend.pages)} kept
          </Txt>
          <Txt variant="body" tone="muted" style={styles.said}>
            {said}.
          </Txt>
        </Rise>
      </View>
      <View style={styles.foot}>
        <Button label="See friends" onPress={toFriends} />
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.canvas },
  nav: { height: 52, paddingHorizontal: margin.screen, justifyContent: 'center', alignItems: 'flex-start' },
  middle: { flex: 1, justifyContent: 'center', paddingHorizontal: margin.screen, gap: space.l },
  hero: { alignItems: 'flex-start', marginBottom: space.l },
  // Kept clear of the confetti that settles along the right edge.
  copy: { maxWidth: 322 },
  said: { marginTop: space.s },
  foot: { paddingHorizontal: margin.screen, paddingBottom: space.l },
});
