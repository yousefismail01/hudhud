import { StyleSheet, View } from 'react-native';

import type { Announcement, GroupExtras } from '@/lib/social/decode';
import { whenWord } from '@/lib/social/words';
import type { SocialScreen } from '@/state/social-screen';
import { Avatar } from '@/ui/avatar';
import { Button, Card } from '@/ui/core';
import { Glyph } from '@/ui/social';
import { color, hue, space, useLines } from '@/ui/tokens';
import { face, Txt } from '@/ui/type';

/** Who posted and when, then what they said. The group's admins write these; members only read. */
export function AnnouncementBody({ item, now, lines }: { item: Announcement; now: number; lines?: number }) {
  const who = item.mine ? 'You' : item.author ? item.author.displayName || `@${item.author.handle}` : 'An admin';
  return (
    <View style={styles.item} accessible accessibilityLabel={`${who}, ${whenWord(item.at, now)}. ${item.body}`}>
      <View style={styles.by}>
        {item.author ? <Avatar avatar={item.author.avatar} of={item.author} size={24} /> : <Glyph symbol="megaphone.fill" tone="gold" size={24} />}
        <Txt variant="caption" tone="text" style={styles.who} numberOfLines={1}>
          {who}
        </Txt>
        <Txt variant="caption">{whenWord(item.at, now)}</Txt>
      </View>
      <Txt variant="body" numberOfLines={lines}>
        {item.body}
      </Txt>
    </View>
  );
}

/**
 * Announcements at the top of a group's or class's page: the latest one or
 * two and the way to all of them. With none, an admin is offered to post one;
 * a member sees nothing at all (no empty box).
 */
export function AnnouncementsSection({ screen, group, extras }: { screen: SocialScreen; group: { id: string }; extras: GroupExtras | null }) {
  const lines = useLines();
  if (!extras) return null;
  const all = () => screen.open('/announcements', { id: group.id });
  if (extras.latest.length === 0) {
    return extras.canPost ? <Button kind="outline" symbol="megaphone" label="Post an announcement" onPress={() => screen.open('/announce', { id: group.id })} /> : null;
  }
  return (
    <Card style={styles.card}>
      <View style={styles.head}>
        <Txt variant="micro" tone="muted" accessibilityRole="header" style={styles.title}>
          Announcements
        </Txt>
        {extras.unread ? (
          <View style={styles.dot} accessible accessibilityLabel={`${extras.unread} new`}>
            <Txt variant="caption" style={styles.dotText}>
              {extras.unread}
            </Txt>
          </View>
        ) : null}
      </View>
      {extras.latest.map((item, i) => (
        <View key={item.id} style={i > 0 && [styles.rule, { borderTopColor: lines.rule }]}>
          <AnnouncementBody item={item} now={screen.now} lines={3} />
        </View>
      ))}
      <View style={styles.actions}>
        <Button kind="outline" small label="See all" onPress={all} style={styles.fill} />
        {extras.canPost ? <Button kind="outline" small symbol="plus" label="Post" onPress={() => screen.open('/announce', { id: group.id })} style={styles.fill} /> : null}
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  card: { gap: space.m },
  head: { flexDirection: 'row', alignItems: 'center', gap: space.s },
  title: { flex: 1 },
  dot: { minWidth: 20, height: 20, borderRadius: 10, paddingHorizontal: 5, alignItems: 'center', justifyContent: 'center', backgroundColor: hue.coral.solid },
  dotText: { color: color.white, fontFamily: face.bold, fontSize: 12, lineHeight: 16 },
  item: { gap: space.xs },
  by: { flexDirection: 'row', alignItems: 'center', gap: space.s },
  who: { flex: 1, fontFamily: face.bold },
  rule: { borderTopWidth: 1, paddingTop: space.m },
  actions: { flexDirection: 'row', gap: space.s },
  fill: { flex: 1 },
});
