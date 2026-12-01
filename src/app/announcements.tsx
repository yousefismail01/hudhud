import { useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Linking, StyleSheet, View } from 'react-native';

import { AnnouncementBody } from '@/components/announcements';
import { leave, SocialGate } from '@/components/social-gate';
import { RULES_URL } from '@/constants/links';
import type { Announcement } from '@/lib/social/decode';
import { ASK, refusalOf } from '@/lib/social/words';
import { type SocialScreen, useSocialScreen } from '@/state/social-screen';
import { actionMenu, reportMenu } from '@/ui/action-menu';
import { confirm } from '@/ui/confirm';
import { Button, IconButton, Lipped } from '@/ui/core';
import { Empty, Loaded, Page, Say } from '@/ui/social';
import { useAct, useLoad } from '@/ui/social-hooks';
import { color, outline, radius, space, useLines, usePalette } from '@/ui/tokens';

/**
 * A group's or class's announcements, newest first. Its admins (a class's
 * teachers) post; everyone else only reads: there is no chat. Tap one for its
 * menu: report it, or delete your own (the owner may delete any).
 * Preview in development: /announcements?preview=full|member|empty|loading|offline|error&id=00000000-0000-4000-8000-000000000101
 */
export default function AnnouncementsScreen() {
  const screen = useSocialScreen();
  return (
    <SocialGate screen={screen} title="Announcements">
      {() => <List screen={screen} />}
    </SocialGate>
  );
}

function List({ screen }: { screen: SocialScreen }) {
  const lines = useLines();
  const palette = usePalette();
  const params = useLocalSearchParams<{ id?: string }>();
  const id = typeof params.id === 'string' ? params.id : '';
  const { ops } = screen.social;
  const { announcements, markAnnouncementsRead } = ops;
  const page = useLoad(useCallback(() => announcements(id), [announcements, id]));
  const act = useAct();
  const [older, setOlder] = useState<Announcement[]>([]);
  const [more, setMore] = useState<boolean | null>(null);
  const first = page.value?.items ?? [];
  const items = [...first, ...older.filter((o) => !first.some((f) => f.id === o.id))];
  const hasMore = more ?? page.value?.more ?? false;

  // Opening the list is reading it: the unread mark clears once.
  const marked = useRef(false);
  const unread = page.value?.unread ?? 0;
  useEffect(() => {
    if (marked.current || !unread) return;
    marked.current = true;
    void markAnnouncementsRead(id);
  }, [unread, id, markAnnouncementsRead]);

  // The next page loads by itself as the list's end comes near: one read at a time.
  const loading = useRef(false);
  const loadOlder = () => {
    const last = items[items.length - 1];
    if (!hasMore || loading.current || !last) return;
    loading.current = true;
    void act
      .run('older', () => ops.announcements(id, last.seq), {
        then: (next) => {
          setOlder((list) => [...list, ...(next?.items ?? [])]);
          setMore(next?.more ?? false);
        },
      })
      .finally(() => (loading.current = false));
  };
  // One native menu on a card: delete (confirmed) what the viewer may, report what is not theirs.
  const pick = async (item: Announcement) => {
    const choice = await actionMenu([item.canDelete && { key: 'delete' as const, label: 'Delete', destructive: true }, !item.mine && { key: 'report' as const, label: 'Report' }], {
      title: 'Announcement',
      message: item.body.slice(0, 80),
    });
    if (choice === 'delete') {
      if (!(await confirm(ASK.deleteAnnouncement))) return;
      void act.run('delete', () => ops.deleteAnnouncement(item.id), {
        refuse: (status) => refusalOf(status),
        said: 'Deleted.',
        then: () => {
          setOlder((list) => list.filter((o) => o.id !== item.id));
          page.reload();
        },
      });
    } else if (choice === 'report') {
      await reportMenu('this', async (reason) => (await act.run('report', () => ops.reportAnnouncement(item.id, reason), { refuse: (status) => refusalOf(status) })) !== null);
    }
  };

  return (
    <Page
      title="Announcements"
      onBack={leave}
      load={page}
      onNearEnd={page.ready ? loadOlder : undefined}
      right={page.value?.canPost ? <IconButton symbol="square.and.pencil" label="Post an announcement" onPress={() => screen.open('/announce', { id })} /> : undefined}>
      <Say notice={act.notice} />
      <Loaded load={page}>
        {(value) =>
          !value ? (
            <Empty symbol="megaphone" title="Not a member" line="You may have left, or been removed." />
          ) : items.length === 0 ? (
            <Empty
              symbol="megaphone"
              title="Nothing yet"
              line={value.canPost ? 'Members see what you post here.' : 'Its admins post here.'}
              action={value.canPost ? <Button label="Post an announcement" onPress={() => screen.open('/announce', { id })} /> : undefined}
            />
          ) : (
            <View style={styles.list}>
              {items.map((item) => (
                // Pressable only when there is something to do with it: never an empty menu.
                <Lipped
                  key={item.id}
                  accessibilityRole={item.canDelete || !item.mine ? 'button' : undefined}
                  accessibilityHint={item.canDelete ? (item.mine ? 'Delete' : 'Report or delete') : !item.mine ? 'Report' : undefined}
                  onPress={item.canDelete || !item.mine ? () => void pick(item) : undefined}
                  face={color.raised}
                  edge={color.ledge}
                  depth={3}
                  round={radius.card}
                  faceStyle={[styles.card, { borderColor: lines.hairline }]}>
                  <AnnouncementBody item={item} now={screen.now} />
                </Lipped>
              ))}
              {act.busy === 'older' ? <ActivityIndicator accessibilityLabel="Loading older" color={palette.color.muted} /> : null}
              <Button kind="text" label="Community rules" onPress={() => void Linking.openURL(RULES_URL).catch(() => {})} />
            </View>
          )
        }
      </Loaded>

    </Page>
  );
}

const styles = StyleSheet.create({
  list: { gap: space.m },
  card: { padding: space.l, borderWidth: outline },
});
