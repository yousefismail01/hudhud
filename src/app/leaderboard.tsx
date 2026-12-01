import { useLocalSearchParams } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { FlatList, Pressable, RefreshControl, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { leave, SocialGate } from '@/components/social-gate';
import { BOARD_HINT, BOARD_TITLE, boardLine, friendsBoard } from '@/lib/social/board';
import { NOOR_NOTE, podiumOf, standingNote, standingOf } from '@/lib/social/hub';
import { type Board, BOARDS } from '@/lib/social/types';
import { type SocialScreen, useSocialScreen } from '@/state/social-screen';
import { BoardEntry, BoardPicker, Podium } from '@/ui/board';
import { NavBar } from '@/ui/core';
import { GroupCell, Loaded } from '@/ui/social';
import { useLoad } from '@/ui/social-hooks';
import { EmptyState } from '@/ui/states';
import { color, margin, opacity, space, usePalette } from '@/ui/tokens';
import { Txt } from '@/ui/type';

const isBoard = (v: unknown): v is Board => typeof v === 'string' && (BOARDS as readonly string[]).includes(v);

/**
 * The friends' board in full: the figure, its period, a podium when there are enough people (lib/social/hub
 * `podiumOf`), then every other place, virtualized. Zeros are not listed and private figures are counted, never
 * ranked; under the noor board a line says what noor is. Being on it is the viewer's choice (Sharing).
 * `?board=` opens a figure. Preview in development: /leaderboard?preview=full|empty|loading|offline|error
 */
export default function LeaderboardScreen() {
  const screen = useSocialScreen();
  return (
    <SocialGate screen={screen} title="Board">
      {() => <Leaderboard screen={screen} />}
    </SocialGate>
  );
}

function Leaderboard({ screen }: { screen: SocialScreen }) {
  const params = useLocalSearchParams<{ board?: string }>();
  const [board, setBoard] = useState<Board>(isBoard(params.board) ? params.board : 'noor_week');
  const { friendsView } = screen.social;
  const load = useLoad(useCallback((fresh: boolean) => friendsView(board, fresh), [friendsView, board]));
  const palette = usePalette();
  const { me, now, open } = screen;
  const view = load.value;
  const standing = useMemo(() => standingOf(view && me ? friendsBoard(view, me) : []), [view, me]);
  const { podium, rest } = useMemo(() => podiumOf(standing), [standing]);
  const summaries = useMemo(() => new Map((view?.friends ?? []).map((f) => [f.profile.id, f.summary])), [view]);
  const note = standingNote(standing);
  const shown = view?.board ?? board;

  const header = (
    <View style={styles.header}>
      <View style={styles.titles}>
        <Txt variant="title" accessibilityRole="header">
          {BOARD_TITLE[shown]}
        </Txt>
        <Txt variant="caption">{BOARD_HINT[shown]}</Txt>
      </View>
      <BoardPicker value={board} onChange={setBoard} />
      {podium.length > 0 ? <Podium rows={podium} onPress={(row) => open('/friend', { id: row.profile.id })} /> : null}
    </View>
  );

  const footer = (
    <View style={styles.footer}>
      {standing.youPrivate ? <Txt variant="caption">You keep this private, so you’re not on the board.</Txt> : null}
      {note ? <Txt variant="caption">{note}</Txt> : null}
      {shown === 'noor_week' ? <Txt variant="caption">{NOOR_NOTE}</Txt> : null}
      <Pressable accessibilityRole="button" accessibilityHint="Opens sharing" hitSlop={space.s} onPress={() => open('/sharing')} style={({ pressed }) => pressed && { opacity: opacity.pressedFace }}>
        <Txt variant="caption" tone="emerald">
          Choose what friends see
        </Txt>
      </Pressable>
    </View>
  );

  return (
    <SafeAreaView style={styles.screen} edges={['top']}>
      <NavBar onBack={leave} />
      <Loaded load={load}>
        {() =>
          (view?.friends.length ?? 0) === 0 ? (
            <View style={styles.pad}>
              <EmptyState symbol="person.2" title="No friends yet" line="Add a friend to see the board." />
            </View>
          ) : (
            <FlatList
              data={rest}
              keyExtractor={(row) => row.profile.id}
              contentContainerStyle={styles.content}
              ListHeaderComponent={header}
              ListFooterComponent={footer}
              showsVerticalScrollIndicator={false}
              initialNumToRender={12}
              refreshControl={<RefreshControl refreshing={load.refreshing} onRefresh={load.refresh} tintColor={palette.color.muted} />}
              renderItem={({ item, index }) => (
                <GroupCell index={index} count={rest.length}>
                  <BoardEntry row={item} sub={item.you ? null : boardLine(shown, summaries.get(item.profile.id) ?? null, now)} onPress={() => open('/friend', { id: item.profile.id })} />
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
  content: { paddingHorizontal: margin.screen, paddingBottom: space.xxxl },
  header: { gap: space.l, paddingTop: space.s, paddingBottom: space.l },
  titles: { gap: space.xxs },
  footer: { gap: space.s, paddingTop: space.l, paddingHorizontal: space.xs },
});
