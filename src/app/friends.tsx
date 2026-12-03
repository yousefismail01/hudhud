import { useCallback, useMemo, useState } from 'react';
import { RefreshControl, SectionList, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { leave, SocialGate } from '@/components/social-gate';
import type { Card, FriendsView } from '@/lib/social/decode';
import { matchesPerson } from '@/lib/social/hub';
import { LIMITS } from '@/lib/social/types';
import { refusalOf, summaryLine } from '@/lib/social/words';
import { type SocialScreen, useSocialScreen } from '@/state/social-screen';
import { Button, HeaderButton, IconButton, NavBar } from '@/ui/core';
import { SearchField } from '@/ui/fields';
import { GroupCell, Loaded, nameOf, PersonRow, Say } from '@/ui/social';
import { type Act, useAct, useLoad } from '@/ui/social-hooks';
import { EmptyState } from '@/ui/states';
import { color, margin, space, usePalette } from '@/ui/tokens';
import { Txt } from '@/ui/type';

type Kind = 'incoming' | 'friends' | 'outgoing' | 'blocked';
type Item = { kind: Kind; person: Card; sub?: string };
type Section = { key: Kind; title: string; data: Item[] };

const TITLE: Record<Kind, string> = { incoming: 'Requests', friends: 'Friends', outgoing: 'Sent', blocked: 'Blocked' };

/**
 * Friends, all of them: requests to answer, every friend (searchable by name or handle, virtualized: up to
 * `LIMITS.friends`), requests sent, and people blocked. A friend opens their page, where they can be removed,
 * blocked or reported. Add is in the header. Preview in development: /friends?preview=full|empty|loading|offline|error
 */
export default function FriendsScreen() {
  const screen = useSocialScreen();
  return (
    <SocialGate screen={screen} title="Friends">
      {() => <Friends screen={screen} />}
    </SocialGate>
  );
}

function Friends({ screen }: { screen: SocialScreen }) {
  const { friendsView } = screen.social;
  const load = useLoad(useCallback((fresh: boolean) => friendsView('noor_week', fresh), [friendsView]));
  const act = useAct();
  const palette = usePalette();
  const [query, setQuery] = useState('');
  const sections = useMemo(() => (load.value ? sectionsOf(load.value, query, screen.now) : []), [load.value, query, screen.now]);
  const total = load.value?.friends.length ?? 0;

  return (
    <SafeAreaView style={styles.screen} edges={['top']}>
      <NavBar title="Friends" onBack={leave} right={<HeaderButton symbol="person.badge.plus" label="Add a friend" onPress={() => screen.open('/friend-add')} />} />
      <Loaded load={load}>
        {(view) => (
          <SectionList
            sections={sections}
            keyExtractor={(item) => `${item.kind}:${item.person.id}`}
            contentContainerStyle={styles.content}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="on-drag"
            showsVerticalScrollIndicator={false}
            stickySectionHeadersEnabled={false}
            initialNumToRender={14}
            refreshControl={<RefreshControl refreshing={load.refreshing} onRefresh={load.refresh} tintColor={palette.color.muted} />}
            ListHeaderComponent={
              <View style={styles.header}>
                <Say notice={act.notice} />
                {total > 0 ? <SearchField value={query} onChange={setQuery} placeholder="Search friends" label="Search friends" /> : null}
              </View>
            }
            ListEmptyComponent={
              total === 0 && view.incoming.length === 0 && view.outgoing.length === 0 && view.blocked.length === 0 ? (
                <EmptyState symbol="person.2" title="No friends yet" line="Add someone by handle, or share your code." action={<Button label="Add a friend" onPress={() => screen.open('/friend-add')} />} />
              ) : (
                <EmptyState symbol="magnifyingglass" title="No one by that name" line="Try part of a name or a handle." />
              )
            }
            ListFooterComponent={
              total > 0 ? (
                <Txt variant="caption" style={styles.footer}>
                  {`${total.toLocaleString('en-US')} of ${LIMITS.friends} friends`}
                </Txt>
              ) : undefined
            }
            renderSectionHeader={({ section }) => (
              <Txt variant="micro" tone="muted" accessibilityRole="header" style={styles.sectionTitle}>
                {section.key === 'friends' || section.data.length > 1 ? `${section.title} (${section.data.length.toLocaleString('en-US')})` : section.title}
              </Txt>
            )}
            renderItem={({ item, index, section }) => (
              <GroupCell index={index} count={section.data.length}>
                <Entry item={item} screen={screen} act={act} reload={load.reload} />
              </GroupCell>
            )}
          />
        )}
      </Loaded>
    </SafeAreaView>
  );
}

/** The lists, each filtered by the search; a list with nothing in it is left out. */
function sectionsOf(view: FriendsView, query: string, now: number): Section[] {
  const keep = (person: Card) => matchesPerson(person, query);
  const byName = (a: Item, b: Item) => nameOf(a.person).localeCompare(nameOf(b.person));
  const lists: Section[] = [
    { key: 'incoming', title: TITLE.incoming, data: view.incoming.filter((r) => keep(r.profile)).map((r) => ({ kind: 'incoming', person: r.profile })) },
    {
      key: 'friends',
      title: TITLE.friends,
      data: view.friends
        .filter((f) => keep(f.profile))
        .map((f): Item => ({ kind: 'friends', person: f.profile, sub: summaryLine(f.summary, now) || undefined }))
        .sort(byName),
    },
    { key: 'outgoing', title: TITLE.outgoing, data: view.outgoing.filter((r) => keep(r.profile)).map((r) => ({ kind: 'outgoing', person: r.profile, sub: 'Waiting for them' })) },
    { key: 'blocked', title: TITLE.blocked, data: view.blocked.filter(keep).map((person) => ({ kind: 'blocked', person })) },
  ];
  return lists.filter((s) => s.data.length > 0);
}

function Entry({ item, screen, act, reload }: { item: Item; screen: SocialScreen; act: Act; reload: () => void }) {
  const { ops } = screen.social;
  const { person } = item;
  const name = nameOf(person);
  const busy = act.busy !== null;
  if (item.kind === 'friends') return <PersonRow person={person} sub={item.sub} onPress={() => screen.open('/friend', { id: person.id })} />;
  if (item.kind === 'incoming') {
    return (
      <PersonRow
        person={person}
        right={
          <View style={styles.pair}>
            <Button
              small
              kind="outline"
              label="Accept"
              busy={act.busy === `accept:${person.id}`}
              disabled={busy}
              onPress={() =>
                void act.run(`accept:${person.id}`, () => ops.respondFriendRequest(person.id, true), { refuse: (status) => refusalOf(status, 'friend'), said: `${name} is a friend now.`, then: reload })
              }
            />
            <IconButton symbol="xmark" label={`Decline ${name}`} onPress={() => void act.run(`decline:${person.id}`, () => ops.respondFriendRequest(person.id, false), { said: 'Declined.', then: reload })} />
          </View>
        }
      />
    );
  }
  const cancel = item.kind === 'outgoing';
  const key = `${cancel ? 'cancel' : 'unblock'}:${person.id}`;
  return (
    <PersonRow
      person={person}
      sub={item.sub}
      right={
        <Button
          small
          kind="outline"
          label={cancel ? 'Cancel' : 'Unblock'}
          busy={act.busy === key}
          disabled={busy}
          onPress={() => void act.run(key, () => (cancel ? ops.cancelFriendRequest(person.id) : ops.unblockUser(person.id)), { then: reload })}
        />
      }
    />
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.canvas },
  content: { paddingHorizontal: margin.screen, paddingBottom: space.xxxl },
  header: { gap: space.m, paddingTop: space.s, paddingBottom: space.s },
  sectionTitle: { marginLeft: space.xs, marginTop: space.l, marginBottom: space.s },
  footer: { paddingTop: space.l, paddingHorizontal: space.xs },
  pair: { flexDirection: 'row', alignItems: 'center', gap: space.xs },
});
