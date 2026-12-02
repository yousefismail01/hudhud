import { SymbolView } from 'expo-symbols';
import { useMemo } from 'react';
import { FlatList, Pressable, StyleSheet, View } from 'react-native';

import { BOARD_TITLE, boardLine, friendsBoard } from '@/lib/social/board';
import { type Feed, groupFeed } from '@/lib/social/activity';
import { MAX_PARTNERS, partnerRefusal, type PartnersView } from '@/lib/social/partners';
import type { FriendsView, RequestEntry } from '@/lib/social/decode';
import { boardPreview, type CircleEntry, circleOf, overviewLine, standingNote, standingOf } from '@/lib/social/hub';
import type { Board } from '@/lib/social/types';
import { refusalOf } from '@/lib/social/words';
import type { SocialScreen } from '@/state/social-screen';
import { FeedRow, useReactions } from '@/ui/activity';
import { Avatar } from '@/ui/avatar';
import { Bird } from '@/ui/bird';
import { BoardEntry, BoardPicker } from '@/ui/board';
import { PartnerCard } from '@/ui/partner';
import { Button, feel, IconButton } from '@/ui/core';
import { GroupedList, ListRow } from '@/ui/list';
import { AvatarStack, Group, nameOf, PersonRow } from '@/ui/social';
import type { Act } from '@/ui/social-hooks';
import { EmptyState } from '@/ui/states';
import { SectionHeader } from '@/ui/stats';
import { color, control, hue, icon, opacity, radius, space, stroke, useLines } from '@/ui/tokens';
import { Txt } from '@/ui/type';

/** A circle tile's width: the avatar and a short name under it. */
const TILE = 72;
const TILE_AVATAR = 56;
/** Milestones the tab shows before "See all". */
const RECENT = 3;

/**
 * Community's Friends view, top to bottom: requests to answer (only when there are some), a short overview of the
 * day with Hudhud, the circle (every friend, those who recited today first, with Add), and the board's top with the
 * viewer's place. Management (search, sent requests, blocked) lives on /friends; the whole board on /leaderboard.
 * Only what friends share is shown (lib/social/hub): no zeros, no "not yet", private figures never ranked.
 */
export function CommunityFriends({ view, partners, feed, board, setBoard, screen, act, reload }: { view: FriendsView; partners: PartnersView | null; feed: Feed | null; board: Board; setBoard: (b: Board) => void; screen: SocialScreen; act: Act; reload: () => void }) {
  const { me, now, open } = screen;
  const circle = useMemo(() => circleOf(view, now), [view, now]);
  const standing = useMemo(() => standingOf(me ? friendsBoard(view, me) : []), [view, me]);
  const preview = useMemo(() => boardPreview(standing), [standing]);
  const summaries = useMemo(() => new Map(view.friends.map((f) => [f.profile.id, f.summary])), [view.friends]);
  const addFriend = () => open('/friend-add');

  const requests = (
    <>
      <Requests requests={view.incoming} screen={screen} act={act} reload={reload} />
      <PartnerInvites invites={partners?.incoming ?? []} screen={screen} act={act} reload={reload} />
    </>
  );

  if (view.friends.length === 0) {
    return (
      <>
        {requests}
        <EmptyState symbol="person.2" title="Recite with friends" line="See each other’s progress. You choose what they see." action={<Button label="Add a friend" symbol="person.badge.plus" onPress={addFriend} />} />
        {view.outgoing.length > 0 ? (
          <GroupedList title="Sent">
            <ListRow symbol="paperplane" title={view.outgoing.length === 1 ? '1 request waiting' : `${view.outgoing.length} requests waiting`} onPress={() => open('/friends')} />
          </GroupedList>
        ) : null}
      </>
    );
  }

  const recited = circle.filter((c) => c.recited).map((c) => c.profile);
  const line = overviewLine(circle.length, recited.length);
  const note = standingNote(standing);

  return (
    <>
      {requests}

      <View style={styles.overview}>
        <Bird mood={recited.length > 0 ? 'encourage' : 'idle'} size={72} label="Hudhud" />
        <View style={styles.flex}>
          <Txt variant="card" accessibilityRole="header">
            {line ?? (circle.length === 1 ? 'You and your friend' : `You and ${circle.length.toLocaleString('en-US')} friends`)}
          </Txt>
          {recited.length > 0 ? (
            <AvatarStack people={recited} size={24} />
          ) : (
            <Txt variant="caption">A good day to start together.</Txt>
          )}
        </View>
      </View>

      {partners ? <Partners view={partners} screen={screen} /> : null}

      <View style={styles.section}>
        <SectionHeader title="Friends" link="See all" onPress={() => open('/friends')} />
        <Circle circle={circle} onOpen={(id) => open('/friend', { id })} onAdd={addFriend} />
      </View>

      {feed ? <Recent feed={feed} screen={screen} act={act} /> : null}

      <View style={styles.section}>
        <SectionHeader title={BOARD_TITLE[view.board]} link="See all" onPress={() => open('/leaderboard', { board })} />
        <BoardPicker value={board} onChange={setBoard} />
        {preview.rows.length > 0 ? (
          <Group>
            {preview.rows.map((row) => (
              <BoardEntry
                key={row.profile.id}
                row={row}
                sub={row.you ? null : boardLine(view.board, summaries.get(row.profile.id) ?? null, now)}
                onPress={() => open('/friend', { id: row.profile.id })}
              />
            ))}
          </Group>
        ) : null}
        {standing.youPrivate ? (
          <Pressable accessibilityRole="button" accessibilityHint="Opens sharing" onPress={() => open('/sharing')} hitSlop={space.s} style={({ pressed }) => pressed && { opacity: opacity.pressedFace }}>
            <Txt variant="caption" style={styles.note}>
              You keep this private, so you’re not on the board. <Txt variant="caption" tone="emerald">Change</Txt>
            </Txt>
          </Pressable>
        ) : null}
        {note ? (
          <Txt variant="caption" style={styles.note}>
            {note}
          </Txt>
        ) : null}
      </View>
    </>
  );
}

/** Friend requests to answer: Accept as a small primary, decline as a quiet ✕. */
function Requests({ requests, screen, act, reload }: { requests: RequestEntry[]; screen: SocialScreen; act: Act; reload: () => void }) {
  const { ops } = screen.social;
  if (requests.length === 0) return null;
  return (
    <Group title={requests.length === 1 ? 'Friend request' : `Friend requests (${requests.length})`}>
      {requests.map((request) => (
        <PersonRow
          key={request.profile.id}
          person={request.profile}
          right={
            <View style={styles.pair}>
              <Button
                small
                kind="go"
                label="Accept"
                busy={act.busy === `accept:${request.profile.id}`}
                disabled={act.busy !== null}
                onPress={() =>
                  void act.run(`accept:${request.profile.id}`, () => ops.respondFriendRequest(request.profile.id, true), {
                    refuse: (status) => refusalOf(status, 'friend'),
                    said: `${nameOf(request.profile)} is a friend now.`,
                    then: reload,
                  })
                }
              />
              <IconButton
                symbol="xmark"
                label={`Decline ${nameOf(request.profile)}`}
                onPress={() => void act.run(`decline:${request.profile.id}`, () => ops.respondFriendRequest(request.profile.id, false), { said: 'Declined.', then: reload })}
              />
            </View>
          }
        />
      ))}
    </Group>
  );
}

/**
 * Accountability partners: a card each, or, with none yet, one quiet row that leads to choosing one. Hidden while
 * the viewer is not sharing (nothing to show either side).
 */
function Partners({ view, screen }: { view: PartnersView; screen: SocialScreen }) {
  if (!view.sharing) return null;
  if (view.partners.length === 0) {
    return (
      <GroupedList>
        <ListRow
          symbol="person.2.wave.2"
          title="Find a partner"
          subtitle={view.outgoing.length > 0 ? 'Invite sent' : 'Keep each other going, a few days a week'}
          onPress={() => screen.open('/partner')}
        />
      </GroupedList>
    );
  }
  return (
    <View style={styles.section}>
      <SectionHeader title={view.partners.length === 1 ? 'Your partner' : 'Your partners'} link={view.partners.length < MAX_PARTNERS ? 'Add' : undefined} onPress={() => screen.open('/partner')} />
      {view.partners.map((partner) => (
        <PartnerCard key={partner.profile.id} partner={partner} me={screen.me} today={view.today} onPress={() => screen.open('/partner', { id: partner.profile.id })} />
      ))}
    </View>
  );
}

/** The newest few milestones, with "See all". Left out when there are none: the tab never stacks empty cards. */
function Recent({ feed, screen, act }: { feed: Feed; screen: SocialScreen; act: Act }) {
  const { shown, react } = useReactions(screen.social.ops, act);
  const entries = useMemo(() => groupFeed(feed.items).slice(0, RECENT).map(shown), [feed.items, shown]);
  if (entries.length === 0) return null;
  return (
    <View style={styles.section}>
      <SectionHeader title="Recent activity" link="See all" onPress={() => screen.open('/activity')} />
      <Group>
        {entries.map((entry) => (
          <FeedRow key={entry.id} entry={entry} today={screen.today} onReact={(kind) => react(entry, kind)} onOpen={() => screen.open('/friend', { id: entry.profile.id })} />
        ))}
      </Group>
    </View>
  );
}

/** Invites to be partners: answered here, like friend requests. */
function PartnerInvites({ invites, screen, act, reload }: { invites: RequestEntry[]; screen: SocialScreen; act: Act; reload: () => void }) {
  const { respondPartnerInvite } = screen.social.ops;
  if (invites.length === 0) return null;
  return (
    <Group title={invites.length === 1 ? 'Partner invite' : `Partner invites (${invites.length})`}>
      {invites.map((invite) => (
        <PersonRow
          key={invite.profile.id}
          person={invite.profile}
          right={
            <View style={styles.pair}>
              <Button
                small
                kind="go"
                label="Accept"
                busy={act.busy === `partner:${invite.profile.id}`}
                disabled={act.busy !== null}
                onPress={() =>
                  void act.run(`partner:${invite.profile.id}`, () => respondPartnerInvite(invite.profile.id, true), {
                    refuse: partnerRefusal,
                    said: `You and ${nameOf(invite.profile)} are partners.`,
                    then: reload,
                  })
                }
              />
              <IconButton
                symbol="xmark"
                label={`Decline ${nameOf(invite.profile)}`}
                onPress={() => void act.run(`unpartner:${invite.profile.id}`, () => respondPartnerInvite(invite.profile.id, false), { said: 'Declined.', then: reload })}
              />
            </View>
          }
        />
      ))}
    </Group>
  );
}

/**
 * Every friend as a tile in one sideways row (virtualized: fine with hundreds), Add first. A friend who recited
 * today has a check on their avatar, said to VoiceOver too, so it never rests on colour alone.
 */
function Circle({ circle, onOpen, onAdd }: { circle: CircleEntry[]; onOpen: (id: string) => void; onAdd: () => void }) {
  const lines = useLines();
  return (
    <FlatList
      horizontal
      scrollsToTop={false}
      data={circle}
      keyExtractor={(c) => c.profile.id}
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={styles.circle}
      initialNumToRender={6}
      windowSize={5}
      ListHeaderComponent={
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Add a friend"
          onPress={() => {
            feel.select();
            onAdd();
          }}
          style={({ pressed }) => [styles.tile, pressed && { opacity: opacity.pressedFace }]}>
          <View style={[styles.add, { borderColor: lines.hairline }]}>
            <SymbolView accessible={false} name="plus" size={icon.l} weight="semibold" tintColor={hue.emerald.text} />
          </View>
          <Txt variant="caption" center numberOfLines={1}>
            Add
          </Txt>
        </Pressable>
      }
      renderItem={({ item }) => {
        const name = nameOf(item.profile);
        return (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={item.recited ? `${name}, recited today` : name}
            onPress={() => {
              feel.select();
              onOpen(item.profile.id);
            }}
            style={({ pressed }) => [styles.tile, pressed && { opacity: opacity.pressedFace }]}>
            <View>
              <Avatar avatar={item.profile.avatar} of={item.profile} size={TILE_AVATAR} />
              {item.recited ? (
                <View style={[styles.check, { borderColor: lines.raised }]}>
                  <SymbolView accessible={false} name="checkmark" size={icon.xs - 3} weight="heavy" tintColor={hue.emerald.ink} />
                </View>
              ) : null}
            </View>
            <Txt variant="caption" tone="text" center numberOfLines={1} style={styles.tileName}>
              {name}
            </Txt>
          </Pressable>
        );
      }}
    />
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, gap: space.xs, alignItems: 'flex-start' },
  overview: { flexDirection: 'row', alignItems: 'center', gap: space.m },
  section: { gap: space.m },
  note: { paddingHorizontal: space.xs },
  pair: { flexDirection: 'row', alignItems: 'center', gap: space.xs },
  circle: { gap: space.s },
  tile: { width: TILE, alignItems: 'center', gap: space.xs, minHeight: control.minTouch },
  tileName: { alignSelf: 'stretch' },
  add: { width: TILE_AVATAR, height: TILE_AVATAR, borderRadius: radius.full, borderWidth: stroke.chosen, borderStyle: 'dashed', alignItems: 'center', justifyContent: 'center', backgroundColor: color.surface },
  check: {
    position: 'absolute',
    right: -2,
    bottom: -2,
    width: 22,
    height: 22,
    borderRadius: radius.full,
    borderWidth: stroke.strong,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: hue.emerald.solid,
  },
});
