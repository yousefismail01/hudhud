import { useCallback, useMemo, useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { TabInset } from '@/constants/theme';
import { BOARD_TITLE, friendsBoard } from '@/lib/social/board';
import type { FriendsView, GroupBrief, GroupExtraBrief } from '@/lib/social/decode';
import type { Board } from '@/lib/social/types';
import { refusalOf, roleWord, summaryLine } from '@/lib/social/words';
import { NewChecks } from '@/components/teacher-check';
import { type SocialScreen, useSocialScreen } from '@/state/social-screen';
import { Avatar } from '@/ui/avatar';
import { Bird, BirdStage } from '@/ui/bird';
import { Button, IconButton } from '@/ui/core';
import { Chips, Empty, Glyph, Group, GroupMark, Loaded, Loading, nameOf, PersonRow, Problem, Rank, Row, Say } from '@/ui/social';
import { type Act, useAct, useLoad } from '@/ui/social-hooks';
import { color, margin, space, usePalette } from '@/ui/tokens';
import { Txt } from '@/ui/type';

const BOARD_CHIPS: readonly { key: Board; label: string }[] = [
  { key: 'noor_week', label: 'Noor' },
  { key: 'streak', label: 'Streak' },
  { key: 'sections_month', label: 'Sections' },
  { key: 'days_week', label: 'Days' },
];

/**
 * Community: everything social in one tab. Friends as a board (with requests
 * to answer), your groups and your classes, and the ways to add, join and
 * start. Before sign-in, or with sharing off, it says what it is for and
 * offers the one next step. Preview in development:
 * /community?preview=full|empty|loading|offline|error|consent|out|off
 */
export default function CommunityScreen() {
  const screen = useSocialScreen();
  return (
    <BirdStage>
      <SafeAreaView style={styles.screen} edges={['top']}>{screen.stage === 'ready' ? <Hub screen={screen} /> : <Door screen={screen} />}</SafeAreaView>
    </BirdStage>
  );
}

function Head({ right }: { right?: React.ReactNode }) {
  return (
    <View style={styles.head}>
      <Txt variant="title" style={styles.title} accessibilityRole="header">
        Community
      </Txt>
      {right}
    </View>
  );
}

/** Not in yet: what the tab is for, in a line, and the one thing to do next. */
function Door({ screen }: { screen: SocialScreen }) {
  const { stage } = screen;
  return (
    <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
      <Head />
      {stage === 'loading' ? (
        <Loading />
      ) : stage === 'failed' && screen.failure ? (
        <Problem failure={screen.failure} onRetry={screen.retry} />
      ) : (
        <View style={styles.door}>
          <Bird mood="idle" size={170} arrive tappable label="Hudhud" />
          <Txt variant="display" center>
            Recite together
          </Txt>
          <Txt variant="body" tone="muted" center>
            {stage === 'consent' ? 'Friends, groups and classes. You choose what they see.' : 'Friends, groups and classes, each seeing where the others are.'}
          </Txt>
          {stage === 'off' ? (
            <Txt variant="caption" center>
              Coming soon. Accounts aren’t set up yet.
            </Txt>
          ) : (
            <Button
              label={stage === 'consent' ? 'Choose what to share' : 'Sign in'}
              onPress={() => screen.open(stage === 'consent' ? '/sharing' : '/account')}
              style={styles.stretch}
            />
          )}
        </View>
      )}
    </ScrollView>
  );
}

function Hub({ screen }: { screen: SocialScreen }) {
  const { social, open } = screen;
  const { friendsView, refreshGroups } = social;
  const palette = usePalette();
  const [board, setBoard] = useState<Board>('noor_week');
  const friends = useLoad(useCallback((fresh: boolean) => friendsView(board, fresh), [friendsView, board]));
  const groups = useLoad(useCallback(() => refreshGroups(), [refreshGroups]));
  const bothFailed = !friends.ready && !groups.ready && !!friends.failure && !!groups.failure;
  // Beside the list: which groups are public, and how many announcements are unread. Quiet when it cannot be read.
  const { myGroupExtras } = social.ops;
  const extras = useLoad(useCallback(() => myGroupExtras(), [myGroupExtras]));
  const briefs = useMemo(() => new Map((extras.value ?? []).map((e) => [e.id, e])), [extras.value]);
  const act = useAct();

  return (
    <ScrollView
      contentContainerStyle={styles.content}
      showsVerticalScrollIndicator={false}
      refreshControl={
        <RefreshControl
          refreshing={friends.refreshing || groups.refreshing}
          onRefresh={() => {
            friends.refresh();
            groups.refresh();
            extras.refresh();
          }}
          tintColor={palette.color.muted}
        />
      }>
      <Head
        right={
          <View style={styles.headRight}>
            <IconButton symbol="eye" label="Sharing" onPress={() => open('/sharing')} />
            <IconButton symbol="person.badge.plus" label="Add a friend" ring onPress={() => open('/friend-add')} />
          </View>
        }
      />
      <Say notice={act.notice} />
      <NewChecks social={social} />
      {/* Both reads failing is one failure (offline, the server down): said once, one Try again for both. */}
      {bothFailed && friends.failure ? (
        <Problem
          failure={friends.failure}
          onRetry={() => {
            friends.refresh();
            groups.refresh();
          }}
        />
      ) : (
        <>
          <Loaded load={friends}>{(view) => <Friends view={view} board={board} setBoard={setBoard} screen={screen} act={act} reload={friends.reload} />}</Loaded>
          <Loaded load={groups}>
            {(list) => (
              <>
                <Circles kind="group" list={list} briefs={briefs} screen={screen} />
                <Circles kind="class" list={list} briefs={briefs} screen={screen} />
              </>
            )}
          </Loaded>
        </>
      )}
      {friends.value ? <Others view={friends.value} screen={screen} act={act} reload={friends.reload} /> : null}
    </ScrollView>
  );
}

function Friends({ view, board, setBoard, screen, act, reload }: { view: FriendsView; board: Board; setBoard: (b: Board) => void; screen: SocialScreen; act: Act; reload: () => void }) {
  const { ops } = screen.social;
  const { me, now } = screen;
  const rows = useMemo(() => (me ? friendsBoard(view, me) : []), [view, me]);
  const summaries = useMemo(() => new Map(view.friends.map((f) => [f.profile.id, f.summary])), [view.friends]);

  return (
    <>
      <Group title="Requests">
        {view.incoming.map((request) => (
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
                  onPress={() => void act.run(`decline:${request.profile.id}`, () => ops.respondFriendRequest(request.profile.id, false), { then: reload })}
                />
              </View>
            }
          />
        ))}
      </Group>

      {view.friends.length === 0 ? (
        <Empty symbol="person.2" title="No friends yet" line="Add one by handle or code." action={<Button label="Add a friend" onPress={() => screen.open('/friend-add')} />} />
      ) : (
        <View style={styles.block}>
          <View style={styles.boardHead}>
            <Txt variant="micro" tone="muted" accessibilityRole="header">
              Friends · {BOARD_TITLE[view.board]}
            </Txt>
          </View>
          <Chips options={BOARD_CHIPS} value={board} onChange={setBoard} />
          <Group>
            {rows.map((row) => (
              <Row
                key={row.profile.id}
                you={row.you}
                lead={
                  <View style={styles.lead}>
                    <Rank n={row.rank} />
                    <Avatar avatar={row.profile.avatar} of={row.profile} size={40} />
                  </View>
                }
                title={row.you ? 'You' : nameOf(row.profile)}
                sub={row.you ? `@${row.profile.handle}` : summaryLine(summaries.get(row.profile.id) ?? null, now) || (summaries.get(row.profile.id) ? 'Keeps progress private' : 'Nothing shared yet')}
                // A full summary (streak · today · sections · juz) beside the rank, avatar and figure takes three lines on the narrowest phone: never cut it.
                subLines={3}
                detail={row.text}
                onPress={row.you ? undefined : () => screen.open('/friend', { id: row.profile.id })}
                accessibilityLabel={`${row.rank ? `${row.rank}. ` : ''}${row.you ? 'You' : nameOf(row.profile)}, ${row.text}`}
              />
            ))}
          </Group>
        </View>
      )}
    </>
  );
}

/** Your groups, or your classes, and the two ways into another. */
function Circles({ kind, list, briefs, screen }: { kind: 'group' | 'class'; list: GroupBrief[]; briefs: Map<string, GroupExtraBrief>; screen: SocialScreen }) {
  const mine = list.filter((g) => g.kind === kind);
  const isClass = kind === 'class';
  return (
    <Group title={isClass ? 'Classes' : 'Groups'}>
      {mine.map((group) => (
        <Row
          key={group.id}
          lead={<GroupMark emblem={group.emblem} colour={group.colour} />}
          title={group.name}
          sub={`${group.members} ${group.members === 1 ? 'member' : 'members'} · ${roleWord(group.role, kind)}${briefs.get(group.id)?.public ? ' · Public' : ''}`}
          note={briefs.get(group.id)?.unread ? { text: briefs.get(group.id)!.unread === 1 ? '1 new announcement' : `${briefs.get(group.id)!.unread} new announcements`, tone: 'coral' } : undefined}
          onPress={() => screen.open(isClass ? '/class' : '/group', { id: group.id })}
        />
      ))}
      {isClass ? null : (
        <Row lead={<Glyph symbol="magnifyingglass" tone="emerald" size={44} />} title="Find a group" sub="Public groups anyone can join" onPress={() => screen.open('/group-find')} />
      )}
      <Row
        lead={<Glyph symbol="number" tone={isClass ? 'blue' : 'emerald'} size={44} />}
        title={isClass ? 'Join a class' : 'Join a group'}
        sub="With a code"
        onPress={() => screen.open('/group-new', { kind, mode: 'join' })}
      />
      <Row
        lead={<Glyph symbol="plus" tone={isClass ? 'blue' : 'emerald'} size={44} />}
        title={isClass ? 'Start a class' : 'New group'}
        sub={isClass ? 'For teachers' : undefined}
        onPress={() => screen.open('/group-new', { kind, mode: 'create' })}
      />
    </Group>
  );
}

/** Requests still waiting on someone else, and people blocked. */
function Others({ view, screen, act, reload }: { view: FriendsView; screen: SocialScreen; act: Act; reload: () => void }) {
  const { ops } = screen.social;
  return (
    <>
      <Group title="Sent">
        {view.outgoing.map((request) => (
          <PersonRow
            key={request.profile.id}
            person={request.profile}
            right={
              <Button
                small
                kind="outline"
                label="Cancel"
                busy={act.busy === `cancel:${request.profile.id}`}
                disabled={act.busy !== null}
                onPress={() => void act.run(`cancel:${request.profile.id}`, () => ops.cancelFriendRequest(request.profile.id), { then: reload })}
              />
            }
          />
        ))}
      </Group>
      <Group title="Blocked">
        {view.blocked.map((person) => (
          <PersonRow
            key={person.id}
            person={person}
            right={
              <Button
                small
                kind="outline"
                label="Unblock"
                busy={act.busy === `unblock:${person.id}`}
                disabled={act.busy !== null}
                onPress={() => void act.run(`unblock:${person.id}`, () => ops.unblockUser(person.id), { then: reload })}
              />
            }
          />
        ))}
      </Group>
    </>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.canvas },
  content: { paddingHorizontal: margin.screen, paddingBottom: TabInset + space.xl, gap: space.xl },
  head: { flexDirection: 'row', alignItems: 'center', height: 64 },
  headRight: { flexDirection: 'row', alignItems: 'center', gap: space.xs },
  title: { flex: 1, fontSize: 22 },
  door: { alignItems: 'center', gap: space.s, paddingTop: space.xl },
  stretch: { alignSelf: 'stretch', marginTop: space.l },
  block: { gap: space.m },
  boardHead: { marginLeft: space.xs },
  pair: { flexDirection: 'row', alignItems: 'center', gap: space.xs },
  lead: { flexDirection: 'row', alignItems: 'center', gap: space.s },
});
