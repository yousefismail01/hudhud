import { router } from 'expo-router';
import * as Linking from 'expo-linking';
import { SymbolView, type SFSymbol } from 'expo-symbols';
import { useRef, useState } from 'react';
import { Alert, Platform, ScrollView, Share, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { FriendSetup } from '@/components/friend-setup';
import { PressScale } from '@/components/motion';
import { TabInset } from '@/constants/theme';
import { ago, encodeUpdate, type Friend, hueIndex, isQuiet, makeUpdate, type Share as ShareLevel } from '@/lib/friends';
import type { LogRow } from '@/lib/db';
import { overview } from '@/lib/overview';
import type { Snapshot } from '@/lib/snapshot';
import { dayKey } from '@/lib/strength';
import { type Profile, useStore } from '@/state/store';
import { Button, feel, NavBar } from '@/ui/core';
import { Shape } from '@/ui/shapes';
import { Choice, Sheet } from '@/ui/sheet';
import { color, hue, type HueName, margin, radius, space } from '@/ui/tokens';
import { Txt } from '@/ui/type';

const TONES: HueName[] = ['emerald', 'gold', 'blue', 'coral', 'sand'];
const KIND_WORD: Record<string, string> = { new: 'New', recent: 'Recent review', old: 'Old review', rescue: 'Rescue' };
const RATING_WORD: Record<string, string> = { solid: 'solid', shaky: 'shaky', weak: 'forgotten' };
const SHARE_WORD: Record<ShareLevel, string> = { summary: 'Summary', full: 'Everything' };

const toneOf = (friend: Friend) => TONES[hueIndex(friend.id, TONES.length)];
const pagesText = (pages: number) => {
  const n = pages >= 10 ? Math.round(pages) : Math.round(pages * 10) / 10;
  return `${n} ${n === 1 ? 'page' : 'pages'}`;
};
const longDate = (at: number) => new Date(at).toLocaleDateString(undefined, { month: 'long', day: 'numeric', year: 'numeric' });

const POINTS: { symbol: SFSymbol; title: string; line: string }[] = [
  { symbol: 'hand.raised', title: 'You choose what goes', line: 'An update carries your name, streak, pages kept and level, and if you like, what you recited today.' },
  { symbol: 'paperplane', title: 'It goes only where you send it', line: 'You send a link through Messages or any app you pick. Nothing is uploaded; there is no account and no server.' },
  { symbol: 'clock', title: 'Updates arrive when sent', line: 'A friend’s card changes when they send you a new link. It is not live.' },
];

/** The reciter's update as of this moment, and the link that carries it. */
function buildLink(p: Profile, data: { snapshot: Snapshot; log: LogRow[]; streak: number; level: number }) {
  const time = Date.now();
  const update = makeUpdate({
    id: p.id,
    name: p.name,
    share: p.share,
    streak: data.streak,
    pages: overview(data.snapshot, time).pages,
    level: data.level,
    todayRows: data.log.filter((row) => row.day === dayKey(time)),
    now: time,
  });
  return { update, url: Linking.createURL('friend', { queryParams: { u: encodeUpdate(update) } }) };
}

/**
 * Friends, by link. Each card is the last update that friend sent; sending your
 * own goes through the share sheet. Nothing here is live, and the screen says so.
 */
export default function FriendsScreen() {
  const { friends, profile, setProfile, removeFriend, snapshot, now, log, streak, level } = useStore();
  const [setup, setSetup] = useState<null | 'send' | 'edit'>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  // A send waiting for the setup sheet to finish sliding away: iOS will not present the share sheet over it.
  const pendingSend = useRef<Profile | null>(null);
  const open = friends.find((f) => f.id === openId) ?? null;

  const link = (p: Profile) => buildLink(p, { snapshot, log, streak, level: level.level });

  const share = async (message: string) => {
    try {
      await Share.share({ message });
    } catch {
      Alert.alert('Could not open sharing', 'Please try again.');
    }
  };

  const send = (p: Profile) => {
    const { update, url } = link(p);
    share(`My Hudhud update: ${update.streak} day streak, ${pagesText(update.pages)} kept. Open this link in Hudhud to add me or refresh my card:\n${url}`);
  };

  const startSend = () => (profile ? send(profile) : setSetup('send'));

  const nudge = (friend: Friend) => {
    const tail = profile ? `\n\nHere is mine:\n${link(profile).url}` : '';
    share(`Assalamu alaikum ${friend.name}! Send me your Hudhud update when you can.${tail}`);
  };

  const confirmRemove = (friend: Friend) =>
    Alert.alert(`Remove ${friend.name}?`, 'Their card leaves this phone. If they send you a new link, they come back.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Remove',
        style: 'destructive',
        onPress: () => {
          setOpenId(null);
          removeFriend(friend.id).catch(() => Alert.alert('Could not remove', 'Please try again.'));
        },
      },
    ]);

  return (
    <SafeAreaView style={styles.screen} edges={['top']}>
      <NavBar onBack={() => router.back()} />
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <View style={styles.head}>
          <Txt variant="display" accessibilityRole="header" style={styles.title}>
            Friends
          </Txt>
        </View>

        {friends.length === 0 ? (
          <View style={styles.points}>
            {POINTS.map((point) => (
              <View key={point.title} style={styles.point} accessible accessibilityLabel={`${point.title}. ${point.line}`}>
                <SymbolView name={point.symbol} size={22} weight="light" tintColor={color.text} />
                <View style={styles.pointText}>
                  <Txt variant="label">{point.title}</Txt>
                  <Txt variant="caption">{point.line}</Txt>
                </View>
              </View>
            ))}
          </View>
        ) : (
          <View style={styles.cards}>
            {friends.map((friend) => (
              <FriendCard key={friend.id} friend={friend} now={now} onOpen={() => setOpenId(friend.id)} onNudge={() => nudge(friend)} />
            ))}
          </View>
        )}

        <View style={styles.add}>
          <PressScale
            accessibilityRole="button"
            accessibilityLabel="Add a friend by sending your update link"
            onPress={() => {
              feel.press();
              startSend();
            }}
            style={styles.plus}>
            <SymbolView name="plus" size={26} weight="light" tintColor={color.onAction} />
          </PressScale>
          <Txt variant="label" center>
            Add a friend
          </Txt>
          <Txt variant="caption" center style={styles.addLine}>
            Send them your link. When they send theirs back, their card appears here.
          </Txt>
        </View>

        {friends.length > 0 ? <Button label="Send my update" onPress={startSend} /> : null}
        {/* The top-right corner is left clear: the big plus above is the one way to add. */}
        {profile ? (
          <Button kind="text" label={`Sharing as ${profile.name} · ${SHARE_WORD[profile.share]}`} onPress={() => setSetup('edit')} />
        ) : null}
        <Txt variant="caption" center>
          Updates travel only as links you send. Nothing is uploaded.
        </Txt>
      </ScrollView>

      <Sheet visible={!!open} title={open ? `Updated ${ago(open.at, now)}` : ''} onClose={() => setOpenId(null)}>
        {open ? (
          <View style={styles.detail}>
            {/* As in the reference: the friend's mark and name large and centred, then what to do. */}
            <View style={styles.detailHero} accessible accessibilityLabel={`${open.name}. Friends since ${longDate(open.addedAt)}`}>
              <Shape form={hueIndex(open.id, 8)} tone={toneOf(open)} size={88} />
              <Txt variant="display" center>
                {open.name}
              </Txt>
              <Txt variant="caption" center>
                Friends since {longDate(open.addedAt)}
              </Txt>
            </View>
            <View style={styles.detailStats}>
              <Txt variant="body" center>
                {open.streak} day streak · {pagesText(open.pages)} kept · level {open.level}
              </Txt>
              <Txt variant="caption" center>
                {open.share === 'full' ? 'They share everything: their numbers and what they recited that day.' : 'They share a summary: streak, pages kept and level.'}{' '}
                Last sent {longDate(open.at)}.
              </Txt>
            </View>
            <Choice label={`Nudge ${open.name}`} onPress={() => nudge(open)} />
            <Choice label="Remove friend" danger onPress={() => confirmRemove(open)} />
          </View>
        ) : null}
      </Sheet>

      <FriendSetup
        visible={setup !== null}
        initialName={profile?.name ?? ''}
        initialShare={profile?.share ?? 'summary'}
        doneLabel={setup === 'send' ? 'Continue to send' : 'Save'}
        onClose={() => setSetup(null)}
        onDismissed={() => {
          const saved = pendingSend.current;
          pendingSend.current = null;
          if (saved) send(saved);
        }}
        onDone={async (name, level) => {
          const mode = setup;
          try {
            const saved = await setProfile(name, level);
            setSetup(null);
            // The share sheet opens once the setup sheet has slid away (onDismissed on iOS).
            if (saved && mode === 'send') {
              if (Platform.OS === 'ios') pendingSend.current = saved;
              else setTimeout(() => send(saved), 450);
            }
          } catch {
            Alert.alert('Could not save', 'Please try again.');
          }
        }}
      />
    </SafeAreaView>
  );
}

function FriendCard({ friend, now, onOpen, onNudge }: { friend: Friend; now: number; onOpen: () => void; onNudge: () => void }) {
  const tone = toneOf(friend);
  const quiet = isQuiet(friend, now);
  const today = friend.share === 'full' ? (friend.today ?? []) : [];
  return (
    <PressScale
      accessibilityRole="button"
      accessibilityLabel={`${friend.name}, ${pagesText(friend.pages)} kept, ${friend.streak} day streak, updated ${ago(friend.at, now)}. Open details`}
      onPress={() => {
        feel.select();
        onOpen();
      }}
      style={[styles.card, { backgroundColor: hue[tone].wash }]}>
      {quiet ? (
        <PressScale
          accessibilityRole="button"
          accessibilityLabel={`Nudge ${friend.name} to send an update`}
          hitSlop={6}
          onPress={() => {
            feel.press();
            onNudge();
          }}
          style={styles.nudge}>
          <Txt variant="label" tone="onAction">
            Nudge
          </Txt>
        </PressScale>
      ) : null}
      <View style={styles.cardRow}>
        <View style={styles.cardText}>
          <Txt variant="caption">updated {ago(friend.at, now)}</Txt>
          <Txt variant="voice">
            {friend.name} <Txt variant="voice" tone="muted">kept</Txt>
          </Txt>
          <Txt variant="title" tone={tone} style={styles.big}>
            {pagesText(friend.pages)}
          </Txt>
          <Txt variant="caption">
            {friend.streak} day streak · level {friend.level}
          </Txt>
        </View>
        <Shape form={hueIndex(friend.id, 8)} tone={tone} size={72} />
      </View>
      {today.length > 0 ? (
        <View style={styles.today}>
          <Txt variant="micro">Recited that day</Txt>
          {today.map((item, i) => (
            <Txt key={i} variant="caption" tone="text" numberOfLines={1}>
              {KIND_WORD[item.kind] ?? item.kind} · {item.title} · {RATING_WORD[item.rating] ?? item.rating}
            </Txt>
          ))}
        </View>
      ) : null}
    </PressScale>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.canvas },
  content: { paddingTop: space.s, paddingBottom: TabInset + space.xl, paddingHorizontal: margin.screen, gap: space.xl },
  head: { flexDirection: 'row', alignItems: 'center', gap: space.s, minHeight: 56 },
  title: { flex: 1, fontSize: 40, lineHeight: 44 },
  points: { gap: space.xl, paddingVertical: space.s },
  point: { flexDirection: 'row', gap: space.l, alignItems: 'flex-start' },
  pointText: { flex: 1, gap: 2 },
  cards: { gap: space.s, marginHorizontal: margin.panel - margin.screen },
  card: { minHeight: 180, borderRadius: radius.tile, borderCurve: 'continuous', padding: space.xl, gap: space.l, justifyContent: 'flex-end' },
  cardRow: { flexDirection: 'row', alignItems: 'flex-end', gap: space.l },
  cardText: { flex: 1, gap: 2 },
  big: { fontSize: 30, lineHeight: 34 },
  nudge: { alignSelf: 'flex-start', minHeight: 44, paddingHorizontal: space.l, borderRadius: radius.full, backgroundColor: color.action, justifyContent: 'center' },
  today: { gap: 4, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: color.hairline, paddingTop: space.m },
  add: { alignItems: 'center', gap: space.s, paddingTop: space.s },
  plus: { width: 72, height: 72, borderRadius: 36, backgroundColor: color.action, alignItems: 'center', justifyContent: 'center', marginBottom: space.s },
  addLine: { maxWidth: 280 },
  detail: { gap: space.l },
  detailHero: { alignItems: 'center', gap: space.s, paddingBottom: space.l, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: color.hairline },
  detailStats: { gap: space.xs, paddingBottom: space.s },
});
