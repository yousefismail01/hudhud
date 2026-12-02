import { useCallback, useMemo } from 'react';
import { FlatList, RefreshControl, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { leave, SocialGate } from '@/components/social-gate';
import { groupFeed } from '@/lib/social/activity';
import { type SocialScreen, useSocialScreen } from '@/state/social-screen';
import { FeedRow, useReactions } from '@/ui/activity';
import { NavBar } from '@/ui/core';
import { GroupCell, Loaded, Say } from '@/ui/social';
import { useAct, useLoad } from '@/ui/social-hooks';
import { EmptyState } from '@/ui/states';
import { color, margin, space, usePalette } from '@/ui/tokens';
import { Txt } from '@/ui/type';

/**
 * Recent activity, all of it: the last two weeks of milestones from you and your friends (lib/social/activity),
 * repeats grouped, each with its reactions. Virtualized. Preview in development: /activity?preview=full|empty|loading|offline|error
 */
export default function ActivityScreen() {
  const screen = useSocialScreen();
  return (
    <SocialGate screen={screen} title="Activity">
      {() => <Activity screen={screen} />}
    </SocialGate>
  );
}

function Activity({ screen }: { screen: SocialScreen }) {
  const { ops } = screen.social;
  const { activityFeed } = ops;
  const load = useLoad(useCallback(() => activityFeed(), [activityFeed]));
  const act = useAct();
  const palette = usePalette();
  const { shown, react } = useReactions(ops, act);
  const entries = useMemo(() => groupFeed(load.value?.items ?? []).map(shown), [load.value, shown]);

  return (
    <SafeAreaView style={styles.screen} edges={['top']}>
      <NavBar title="Activity" onBack={leave} />
      <Loaded load={load}>
        {(feed) =>
          feed === null ? (
            <View style={styles.pad}>
              <EmptyState symbol="sparkles" title="Not available yet" line="Activity arrives in a later update." />
            </View>
          ) : (
            <FlatList
              data={entries}
              keyExtractor={(e) => String(e.id)}
              contentContainerStyle={styles.content}
              showsVerticalScrollIndicator={false}
              initialNumToRender={10}
              refreshControl={<RefreshControl refreshing={load.refreshing} onRefresh={load.refresh} tintColor={palette.color.muted} />}
              ListHeaderComponent={<Say notice={act.notice} />}
              ListEmptyComponent={<EmptyState symbol="sparkles" title="Nothing yet" line="When you or a friend complete a surah, a juz or a streak, it shows here." />}
              ListFooterComponent={
                <Txt variant="caption" style={styles.footer}>
                  {feed.feed ? 'The last two weeks. Friends see your milestones as your sharing allows.' : 'Your milestones are hidden from friends. Change it in Sharing.'}
                </Txt>
              }
              renderItem={({ item, index }) => (
                <GroupCell index={index} count={entries.length}>
                  <FeedRow entry={item} today={screen.today} onReact={(kind) => react(item, kind)} onOpen={() => screen.open('/friend', { id: item.profile.id })} />
                </GroupCell>
              )}
            />
          )
        }
      </Loaded>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.canvas },
  pad: { paddingHorizontal: margin.screen },
  content: { paddingHorizontal: margin.screen, paddingTop: space.s, paddingBottom: space.xxxl, gap: 0 },
  footer: { paddingTop: space.l, paddingHorizontal: space.xs },
});
