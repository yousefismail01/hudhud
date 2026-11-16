import { useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Linking, StyleSheet, View } from 'react-native';

import { AnnouncementBody } from '@/components/announcements';
import { leave, SocialGate } from '@/components/social-gate';
import { RULES_URL } from '@/constants/links';
import type { Announcement } from '@/lib/social/decode';
import type { ReportReason } from '@/lib/social/types';
import { refusalOf, REPORT_REASONS, REPORT_WORD } from '@/lib/social/words';
import { type SocialScreen, useSocialScreen } from '@/state/social-screen';
import { Button, IconButton, Lipped } from '@/ui/core';
import { Choice, Sheet } from '@/ui/sheet';
import { Empty, Loaded, Page, Say } from '@/ui/social';
import { useAct, useLoad } from '@/ui/social-hooks';
import { color, outline, radius, space } from '@/ui/tokens';

/**
 * A group's or class's announcements, newest first. Its admins (a class's
 * teachers) post; everyone else only reads: there is no chat. Tap one to
 * report it, or to delete your own (the owner may delete any).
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
  const params = useLocalSearchParams<{ id?: string }>();
  const id = typeof params.id === 'string' ? params.id : '';
  const { ops } = screen.social;
  const { announcements, markAnnouncementsRead } = ops;
  const page = useLoad(useCallback(() => announcements(id), [announcements, id]));
  const act = useAct();
  const [older, setOlder] = useState<Announcement[]>([]);
  const [more, setMore] = useState<boolean | null>(null);
  const [picked, setPicked] = useState<Announcement | null>(null);
  const [reporting, setReporting] = useState(false);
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

  const loadOlder = () => {
    const last = items[items.length - 1];
    if (!last) return;
    void act.run('older', () => ops.announcements(id, last.seq), {
      then: (next) => {
        setOlder((list) => [...list, ...(next?.items ?? [])]);
        setMore(next?.more ?? false);
      },
    });
  };
  const close = () => {
    setPicked(null);
    setReporting(false);
  };

  return (
    <Page
      title="Announcements"
      onBack={leave}
      load={page}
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
                <Lipped
                  key={item.id}
                  accessibilityRole="button"
                  accessibilityHint="Report or delete"
                  onPress={() => setPicked(item)}
                  face={color.raised}
                  edge={color.ledge}
                  depth={3}
                  round={radius.card}
                  faceStyle={styles.card}>
                  <AnnouncementBody item={item} now={screen.now} />
                </Lipped>
              ))}
              {hasMore ? <Button kind="outline" label="Older" busy={act.busy === 'older'} onPress={loadOlder} /> : null}
            </View>
          )
        }
      </Loaded>

      <Sheet visible={!!picked && !reporting} title="Announcement" message={picked?.body.slice(0, 80)} onClose={close}>
        {picked?.canDelete ? (
          <Choice
            label="Delete"
            danger
            onPress={() => {
              const target = picked;
              close();
              void act.run('delete', () => ops.deleteAnnouncement(target.id), {
                refuse: (status) => refusalOf(status),
                said: 'Deleted.',
                then: () => {
                  setOlder((list) => list.filter((o) => o.id !== target.id));
                  page.reload();
                },
              });
            }}
          />
        ) : null}
        {picked && !picked.mine ? <Choice label="Report" onPress={() => setReporting(true)} /> : null}
        <Choice label="Community rules" onPress={() => void Linking.openURL(RULES_URL).catch(() => {})} />
      </Sheet>
      <Sheet visible={!!picked && reporting} title="Report this" message="Only Hudhud’s team sees it." onClose={close}>
        {REPORT_REASONS.filter((reason) => reason !== 'name').map((reason: ReportReason) => (
          <Choice
            key={reason}
            label={REPORT_WORD[reason]}
            onPress={() => {
              const target = picked;
              close();
              if (target) void act.run('report', () => ops.reportAnnouncement(target.id, reason), { refuse: (status) => refusalOf(status), said: 'Reported. Thank you.' });
            }}
          />
        ))}
      </Sheet>
    </Page>
  );
}

const styles = StyleSheet.create({
  list: { gap: space.m },
  card: { padding: space.l, borderWidth: outline, borderColor: color.hairline },
});
