import { router } from 'expo-router';
import * as Linking from 'expo-linking';
import { useMemo, useRef, useState } from 'react';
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
import { Scene, Shield, type ShieldTier } from '@/ui/catalogue-art';
import { Choice, Sheet } from '@/ui/sheet';
import { color, hue, type HueName, margin, radius, space } from '@/ui/tokens';
import { Txt } from '@/ui/type';

const TONES: HueName[] = ['emerald', 'gold', 'blue', 'coral', 'sand'];
const KIND_WORD: Record<string, string> = { new: 'New', relearn: 'Relearn', recent: 'Recent review', old: 'Old review', rescue: 'Rescue', read: 'Reading' };
const RATING_WORD: Record<string, string> = { solid: 'solid', shaky: 'shaky', weak: 'forgotten' };
const SHARE_WORD: Record<ShareLevel, string> = { summary: 'Summary', full: 'Everything' };

const toneOf = (friend: Friend) => TONES[hueIndex(friend.id, TONES.length)];
/** The update carries a size in Madinah pages; it is shown as the juz it comes to. */
const pagesText = (pages: number) => {
  const juz = pages / (604 / 30);
  return `${juz >= 10 ? Math.round(juz) : Math.round(juz * 10) / 10} juz`;
};
/** Standing by streak, on the emblem tiers' own thresholds. */
function tierOf(streak: number): { tier: ShieldTier; word: string } {
  if (streak >= 365) return { tier: 'radiant', word: 'Radiant' };
  if (streak >= 90) return { tier: 'gold', word: 'Gold' };
  if (streak >= 30) return { tier: 'silver', word: 'Silver' };
  if (streak >= 7) return { tier: 'bronze', word: 'Bronze' };
  return { tier: 'seed', word: 'Seed' };
}
const RANK = [color.rankGold, color.rankSilver, color.rankBronze];
const longDate = (at: number) => new Date(at).toLocaleDateString(undefined, { month: 'long', day: 'numeric', year: 'numeric' });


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
  // Everyone, you included, by streak: the reference's leaderboard without points to race for.
  const board = useMemo(
    () =>
      [...friends.map((friend) => ({ you: false as const, friend, streak: friend.streak })), { you: true as const, streak }].sort((a, b) => b.streak - a.streak),
    [friends, streak],
  );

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
    Alert.alert(`Remove ${friend.name}?`, 'A new link from them brings them back.', [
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
        {/* The reference's league header (#105, #115): your shield, the title, one line. */}
        <View style={styles.head}>
          <Shield tier={tierOf(streak).tier} size={96} />
          <Txt variant="display" center accessibilityRole="header">
            Friends
          </Txt>
          <Txt variant="body" tone="muted" center>
            {friends.length ? 'By streak' : 'Shared by link only'}
          </Txt>
        </View>

        {friends.length === 0 ? (
          <View style={styles.empty}>
            <Scene name="noFriends" size={220} />
            <Button label="Add a friend" onPress={startSend} style={styles.stretch} />
          </View>
        ) : (
          <>
            <View style={styles.board}>
              {board.map((entry, i) =>
                entry.you ? (
                  <View key="you" style={[styles.row, styles.rowYou]} accessible accessibilityLabel={`${i + 1}. You, ${streak} day streak, ${tierOf(streak).word}`}>
                    <Rank n={i + 1} />
                    <View style={[styles.avatar, { backgroundColor: hue.emerald.solid }]}>
                      <Txt variant="label" style={styles.avatarText}>
                        {(profile?.name ?? 'You').slice(0, 1).toUpperCase()}
                      </Txt>
                    </View>
                    <View style={styles.rowText}>
                      <Txt variant="label" style={styles.rowName}>
                        You
                      </Txt>
                      <Txt variant="caption">Level {level.level}</Txt>
                    </View>
                    <Standing streak={streak} />
                  </View>
                ) : (
                  <FriendRow key={entry.friend.id} rank={i + 1} friend={entry.friend} now={now} onOpen={() => setOpenId(entry.friend.id)} onNudge={() => nudge(entry.friend)} />
                ),
              )}
            </View>
            <Button label="Send my update" onPress={startSend} />
            <Button kind="outline" label="Add a friend" onPress={startSend} />
          </>
        )}

        {profile ? <Button kind="text" label={`Sharing as ${profile.name} · ${SHARE_WORD[profile.share]}`} onPress={() => setSetup('edit')} /> : null}
      </ScrollView>

      <Sheet visible={!!open} title={open ? `Updated ${ago(open.at, now)}` : ''} onClose={() => setOpenId(null)}>
        {open ? (
          <View style={styles.detail}>
            {/* As in the reference: the friend's mark and name large and centred, then what to do. */}
            <View style={styles.detailHero} accessible accessibilityLabel={`${open.name}. ${tierOf(open.streak).word}. Friends since ${longDate(open.addedAt)}`}>
              <Shield tier={tierOf(open.streak).tier} size={88} />
              <Txt variant="display" center>
                {open.name}
              </Txt>
              <Txt variant="caption" center>
                Friends since {longDate(open.addedAt)}
              </Txt>
            </View>
            <View style={styles.detailStats}>
              <Txt variant="body" center>
                {open.streak} day streak · {tierOf(open.streak).word} · level {open.level}
              </Txt>
              <Txt variant="caption" center>
                About {pagesText(open.pages)} kept
              </Txt>
              {open.share === 'full' && open.today?.length ? (
                <View style={styles.today}>
                  {open.today.map((item, i) => (
                    <Txt key={i} variant="caption" tone="text" numberOfLines={1} center>
                      {KIND_WORD[item.kind] ?? item.kind} · {item.title}
                      {item.kind === 'read' ? '' : ` · ${RATING_WORD[item.rating] ?? item.rating}`}
                    </Txt>
                  ))}
                </View>
              ) : null}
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

function Rank({ n }: { n: number }) {
  return (
    <View style={[styles.rank, n <= 3 && { backgroundColor: RANK[n - 1] }]}>
      <Txt variant="label" style={styles.rankText}>
        {n}
      </Txt>
    </View>
  );
}

/** A streak and the shield it has reached, the tier named so it never rests on the picture alone. */
function Standing({ streak }: { streak: number }) {
  const { tier, word } = tierOf(streak);
  return (
    <View style={styles.standing}>
      <Shield tier={tier} size={36} />
      <View>
        <Txt variant="label" style={styles.rowName}>
          {streak}d
        </Txt>
        <Txt variant="caption" style={styles.tierWord}>
          {word}
        </Txt>
      </View>
    </View>
  );
}

/** One friend as a leaderboard row (#105): rank, initial, name and when they last sent, their standing. */
function FriendRow({ rank, friend, now, onOpen, onNudge }: { rank: number; friend: Friend; now: number; onOpen: () => void; onNudge: () => void }) {
  const tone = toneOf(friend);
  const quiet = isQuiet(friend, now);
  return (
    <PressScale
      accessibilityRole="button"
      accessibilityLabel={`${rank}. ${friend.name}, ${friend.streak} day streak, ${tierOf(friend.streak).word}, updated ${ago(friend.at, now)}. Open details`}
      onPress={() => {
        feel.select();
        onOpen();
      }}
      style={[styles.row, quiet && styles.rowQuiet]}>
      <Rank n={rank} />
      <View style={[styles.avatar, { backgroundColor: hue[tone].solid }]}>
        <Txt variant="label" style={[styles.avatarText, { color: hue[tone].ink }]}>
          {friend.name.slice(0, 1).toUpperCase()}
        </Txt>
      </View>
      <View style={styles.rowText}>
        <Txt variant="label" style={styles.rowName} numberOfLines={1}>
          {friend.name}
        </Txt>
        {quiet ? (
          <Button kind="text" small label="Nudge" onPress={onNudge} style={styles.nudge} />
        ) : (
          <Txt variant="caption">{ago(friend.at, now)}</Txt>
        )}
      </View>
      <Standing streak={friend.streak} />
    </PressScale>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.canvas },
  content: { paddingTop: space.s, paddingBottom: TabInset + space.xl, paddingHorizontal: margin.screen, gap: space.l },
  head: { alignItems: 'center', gap: space.xs },
  empty: { alignItems: 'center', gap: space.l, paddingTop: space.l },
  stretch: { alignSelf: 'stretch' },
  board: { gap: space.xs },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.m, minHeight: 68, paddingHorizontal: space.m, borderRadius: radius.tile },
  rowYou: { backgroundColor: color.you },
  rowQuiet: { opacity: 0.75 },
  rank: { width: 30, height: 30, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
  rankText: { fontFamily: 'HankenGrotesk_700Bold' },
  avatar: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  avatarText: { color: color.white, fontFamily: 'HankenGrotesk_700Bold', fontSize: 18 },
  rowText: { flex: 1, gap: 2, alignItems: 'flex-start' },
  rowName: { fontFamily: 'HankenGrotesk_700Bold', fontSize: 17 },
  nudge: { minHeight: 28, paddingHorizontal: 0 },
  standing: { flexDirection: 'row', alignItems: 'center', gap: space.s, minWidth: 92 },
  tierWord: { fontSize: 12, lineHeight: 15 },
  today: { gap: 4, paddingTop: space.s },
  detail: { gap: space.l },
  detailHero: { alignItems: 'center', gap: space.s, paddingBottom: space.l, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: color.hairline },
  detailStats: { gap: space.xs, paddingBottom: space.s },
});
