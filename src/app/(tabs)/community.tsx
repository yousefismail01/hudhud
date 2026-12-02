import { useLocalSearchParams, useScrollToTop } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { type ComponentRef, useCallback, useMemo, useRef, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { TabInset } from '@/constants/theme';
import type { GroupBrief, GroupExtraBrief } from '@/lib/social/decode';
import type { Board } from '@/lib/social/types';
import { roleWord } from '@/lib/social/words';
import { CommunityFriends } from '@/components/community-friends';
import { NewChecks } from '@/components/teacher-check';
import { type SocialScreen, useSocialScreen } from '@/state/social-screen';
import { Bird, BirdStage } from '@/ui/bird';
import { Scene } from '@/ui/catalogue-art';
import { SegmentedControl } from '@/ui/controls';
import { Button, feel, HeaderButton, IconButton } from '@/ui/core';
import { GroupedList, ListRow } from '@/ui/list';
import { GroupMark, Loaded, Loading, Problem, Say, Tag } from '@/ui/social';
import { useAct, useLoad } from '@/ui/social-hooks';
import { color, icon, margin, radius, space, stroke, useLines, usePalette } from '@/ui/tokens';
import { Txt } from '@/ui/type';

type Tab = 'friends' | 'groups' | 'classes';
const TABS: { value: Tab; label: string }[] = [
  { value: 'friends', label: 'Friends' },
  { value: 'groups', label: 'Groups' },
  { value: 'classes', label: 'Classes' },
];
const isTab = (v: unknown): v is Tab => v === 'friends' || v === 'groups' || v === 'classes';

/**
 * Community: everything social in one tab, in three views (Friends, Groups, Classes) under one segmented control.
 * Friends is a board with a choice of figure, requests to answer and the ways to add someone; Groups lists the
 * groups joined, apart from finding and joining others, with New group in the header; Classes lists the classes
 * taught or attended, with Join a class first and Start a class for teachers after it. Before sign-in, or with
 * sharing off, it says what it is for and offers the one next step. `?show=friends|groups|classes` opens a view.
 * Preview in development: /community?preview=full|empty|loading|offline|error|consent|out|off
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
      <Txt variant="title" style={styles.flex} accessibilityRole="header">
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
  const params = useLocalSearchParams<{ show?: string }>();
  const [tab, setTab] = useState<Tab>(isTab(params.show) ? params.show : 'friends');
  // A link that names a view while the tab is already open moves to it (state adjusted while rendering, not in an effect).
  const [asked, setAsked] = useState(params.show);
  if (asked !== params.show) {
    setAsked(params.show);
    if (isTab(params.show)) setTab(params.show);
  }
  const [board, setBoard] = useState<Board>('noor_week');
  const friends = useLoad(useCallback((fresh: boolean) => friendsView(board, fresh), [friendsView, board]));
  // Partners: null from a server without them (or a failed read) keeps the section out of sight.
  const { partnersView } = social.ops;
  const { today } = screen;
  const partners = useLoad(useCallback(() => partnersView(today), [partnersView, today]));
  const { activityFeed } = social.ops;
  const feed = useLoad(useCallback(() => activityFeed(), [activityFeed]));
  const groups = useLoad(useCallback(() => refreshGroups(), [refreshGroups]));
  const bothFailed = !friends.ready && !groups.ready && !!friends.failure && !!groups.failure;
  // Beside the list: which groups are public, and how many announcements are unread. Quiet when it cannot be read.
  const { myGroupExtras } = social.ops;
  const extras = useLoad(useCallback(() => myGroupExtras(), [myGroupExtras]));
  const briefs = useMemo(() => new Map((extras.value ?? []).map((e) => [e.id, e])), [extras.value]);
  const act = useAct();
  const asks = (friends.value?.incoming.length ?? 0) + (partners.value?.incoming.length ?? 0);
  // The tab pressed again while in front: back to the top.
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  useScrollToTop(scroll);

  return (
    <ScrollView
      ref={scroll}
      contentContainerStyle={styles.content}
      showsVerticalScrollIndicator={false}
      refreshControl={
        <RefreshControl
          refreshing={friends.refreshing || groups.refreshing}
          onRefresh={() => {
            friends.refresh();
            partners.refresh();
            feed.refresh();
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
            {tab === 'friends' ? <HeaderButton symbol="person.badge.plus" label="Add a friend" onPress={() => open('/friend-add')} /> : null}
            {tab === 'groups' ? <HeaderButton symbol="plus" label="New group" onPress={() => open('/group-new', { kind: 'group', mode: 'create' })} /> : null}
          </View>
        }
      />
      <SegmentedControl
        options={TABS.map((t) => (t.value === 'friends' && asks > 0 ? { ...t, label: `Friends (${asks})` } : t))}
        value={tab}
        onChange={setTab}
        accessibilityLabel="Community"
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
      ) : tab === 'friends' ? (
        <Loaded load={friends}>{(view) => <CommunityFriends
              view={view}
              partners={partners.value}
              feed={feed.value}
              board={board}
              setBoard={setBoard}
              screen={screen}
              act={act}
              reload={() => {
                friends.reload();
                partners.reload();
                feed.reload();
              }}
            />}</Loaded>
      ) : (
        <Loaded load={groups}>{(list) => <Circles kind={tab === 'classes' ? 'class' : 'group'} list={list} briefs={briefs} screen={screen} />}</Loaded>
      )}
    </ScrollView>
  );
}

// ---------------------------------------------------------------- groups and classes

/** Your groups, or your classes, as cards; then the ways into another, apart from them. */
function Circles({ kind, list, briefs, screen }: { kind: 'group' | 'class'; list: GroupBrief[]; briefs: Map<string, GroupExtraBrief>; screen: SocialScreen }) {
  const mine = list.filter((g) => g.kind === kind);
  const join = () => screen.open('/group-new', { kind, mode: 'join' });

  if (kind === 'class') {
    return (
      <>
        {mine.length === 0 ? (
          <View style={styles.welcome}>
            <Scene name="noFriends" size={200} />
            <Txt variant="heading" center accessibilityRole="header">
              Learn with a teacher
            </Txt>
            <Txt variant="body" tone="muted" center>
              Your teacher sees your progress, sets work and checks your recitation.
            </Txt>
          </View>
        ) : (
          <View style={styles.cards}>
            {mine.map((group) => (
              <CircleCard key={group.id} group={group} brief={briefs.get(group.id)} onPress={() => screen.open('/class', { id: group.id })} />
            ))}
          </View>
        )}
        <View style={styles.actions}>
          <Button label="Join a class" symbol="number" onPress={join} />
          <Button kind="text" label="Start a class" accessibilityHint="For teachers" onPress={() => screen.open('/group-new', { kind, mode: 'create' })} />
        </View>
      </>
    );
  }

  return (
    <>
      {mine.length === 0 ? (
        <View style={styles.welcome}>
          <Scene name="noFriends" size={200} />
          <Txt variant="heading" center accessibilityRole="header">
            Memorize together
          </Txt>
          <Txt variant="body" tone="muted" center>
            Share a goal, finish a khatm together and keep each other going.
          </Txt>
        </View>
      ) : (
        <View style={styles.cards}>
          {mine.map((group) => (
            <CircleCard key={group.id} group={group} brief={briefs.get(group.id)} onPress={() => screen.open('/group', { id: group.id })} />
          ))}
        </View>
      )}
      {mine.length === 0 ? (
        <View style={styles.actions}>
          <Button label="Browse groups" symbol="magnifyingglass" onPress={() => screen.open('/group-find')} />
          <Button kind="text" label="Join with code" onPress={join} />
        </View>
      ) : (
        <GroupedList title="Find more">
          <ListRow symbol="magnifyingglass" title="Browse public groups" subtitle="Open to anyone" onPress={() => screen.open('/group-find')} />
          <ListRow symbol="number" title="Join with code" onPress={join} />
        </GroupedList>
      )}
    </>
  );
}

/** A group or class as a card: its mark, its name, how many are in it, your place in it, and what is new. */
function CircleCard({ group, brief, onPress }: { group: GroupBrief; brief?: GroupExtraBrief; onPress: () => void }) {
  const lines = useLines();
  const meta = [`${group.members.toLocaleString('en-US')} ${group.members === 1 ? 'member' : 'members'}`, roleWord(group.role, group.kind), brief?.public ? 'Public' : null].filter(Boolean).join(' · ');
  const unread = brief?.unread ? (brief.unread === 1 ? '1 new' : `${brief.unread} new`) : null;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={[group.name, meta, unread ? `${unread} announcement${brief?.unread === 1 ? '' : 's'}` : null].filter(Boolean).join(', ')}
      onPress={() => {
        feel.select();
        onPress();
      }}
      style={({ pressed }) => [styles.card, { borderColor: lines.hairline }, pressed && { backgroundColor: color.surface }]}>
      <GroupMark emblem={group.emblem} colour={group.colour} size={52} />
      <View style={styles.cardText}>
        <Txt variant="card" numberOfLines={2}>
          {group.name}
        </Txt>
        <Txt variant="caption" numberOfLines={2}>
          {meta}
        </Txt>
        {unread ? (
          <View style={styles.tagRow}>
            <Tag label={unread} tone="coral" />
          </View>
        ) : null}
      </View>
      <SymbolView accessible={false} name="chevron.right" size={icon.xs} weight="semibold" tintColor={color.faint} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.canvas },
  flex: { flex: 1 },
  content: { paddingHorizontal: margin.screen, paddingBottom: TabInset + space.xl, gap: space.l },
  head: { flexDirection: 'row', alignItems: 'center', gap: space.s, minHeight: 64 },
  headRight: { flexDirection: 'row', alignItems: 'center', gap: space.s },
  door: { alignItems: 'center', gap: space.s, paddingTop: space.xl },
  stretch: { alignSelf: 'stretch', marginTop: space.l },
  cards: { gap: space.m, marginTop: space.s },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.m,
    padding: space.l,
    borderRadius: radius.tile,
    borderWidth: stroke.hair,
    backgroundColor: color.raised,
    borderCurve: 'continuous',
  },
  cardText: { flex: 1, gap: space.xxs },
  tagRow: { flexDirection: 'row', marginTop: space.xs },
  welcome: { alignItems: 'center', gap: space.s, paddingTop: space.l, paddingHorizontal: space.l },
  actions: { gap: space.s },
});
