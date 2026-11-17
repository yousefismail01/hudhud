import { useLocalSearchParams } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { AnnouncementsSection } from '@/components/announcements';
import { GroupKhatm } from '@/components/group-khatm';
import { leave, SocialGate } from '@/components/social-gate';
import { photoOf } from '@/lib/photo';
import { BOARD_TITLE, boardRows } from '@/lib/social/board';
import type { GroupView } from '@/lib/social/decode';
import { inviteMessage } from '@/lib/social/invite';
import type { ReportReason } from '@/lib/social/types';
import { goalWords, refusalOf, REPORT_REASONS, REPORT_WORD, roleWord } from '@/lib/social/words';
import { type SocialScreen, useSocialScreen } from '@/state/social-screen';
import { Avatar } from '@/ui/avatar';
import { Card, IconButton } from '@/ui/core';
import { Progress } from '@/ui/data';
import { Choice, Sheet } from '@/ui/sheet';
import { CodeCard, Empty, Glyph, Group, GroupMark, Loaded, nameOf, Page, Rank, Row, Say, Tag } from '@/ui/social';
import { type Act, useAct, useLoad } from '@/ui/social-hooks';
import { space } from '@/ui/tokens';
import { Txt } from '@/ui/type';

/**
 * A group: its board by the measure the group chose (your row marked), the
 * shared goal, the code to invite with, and for its owner and admins the way
 * to settings. Preview in development:
 * /group?preview=full|member|loading|offline|error&id=00000000-0000-4000-8000-000000000101
 */
export default function GroupScreen() {
  const screen = useSocialScreen();
  return (
    <SocialGate screen={screen} title="Group">
      {() => <GroupPage screen={screen} />}
    </SocialGate>
  );
}

function GroupPage({ screen }: { screen: SocialScreen }) {
  const params = useLocalSearchParams<{ id?: string }>();
  const id = typeof params.id === 'string' ? params.id : '';
  const { groupView, ops } = screen.social;
  const view = useLoad(useCallback((fresh: boolean) => groupView(id, fresh), [groupView, id]));
  const act = useAct();
  const [sheet, setSheet] = useState<'more' | 'leave' | 'report' | null>(null);
  const staff = view.value ? view.value.role !== 'member' : false;

  return (
    <Page
      onBack={leave}
      load={view}
      right={
        view.value ? (
          <View style={styles.nav}>
            {staff ? <IconButton symbol="gearshape" label="Group settings" onPress={() => screen.open('/group-settings', { id })} /> : null}
            <IconButton symbol="ellipsis" label="More" onPress={() => setSheet('more')} />
          </View>
        ) : undefined
      }>
      <Say notice={act.notice} />
      <Loaded load={view}>
        {(value) => (value ? <Body view={value} screen={screen} act={act} /> : <Empty symbol="person.3" title="Not a member" line="You may have left, or been removed." />)}
      </Loaded>

      <Sheet visible={sheet === 'more'} title={view.value?.group.name ?? ''} onClose={() => setSheet(null)}>
        <Choice label="Leave group" danger onPress={() => setSheet('leave')} />
        <Choice label="Report group" onPress={() => setSheet('report')} />
      </Sheet>
      <Sheet
        visible={sheet === 'leave'}
        title="Leave this group?"
        message={view.value?.role === 'owner' ? 'It passes to the longest-standing admin or member.' : 'You can join again with the code.'}
        onClose={() => setSheet(null)}>
        <Choice
          label="Leave"
          danger
          disabled={act.busy !== null}
          onPress={() => void act.run('leave', () => ops.leaveGroup(id), { then: leave }).then((ok) => ok ?? setSheet(null))}
        />
        <Choice label="Stay" onPress={() => setSheet(null)} />
      </Sheet>
      <Sheet visible={sheet === 'report'} title="Report this group" message="Only Hudhud’s team sees this." onClose={() => setSheet(null)}>
        {REPORT_REASONS.map((reason: ReportReason) => (
          <Choice
            key={reason}
            label={REPORT_WORD[reason]}
            onPress={() => {
              setSheet(null);
              void act.run('report', () => ops.report({ group: id }, reason), { refuse: (status) => refusalOf(status), said: 'Reported. Thank you.' });
            }}
          />
        ))}
      </Sheet>
    </Page>
  );
}

function Body({ view, screen, act }: { view: GroupView; screen: SocialScreen; act: Act }) {
  const { group } = view;
  const { ops } = screen.social;
  const staff = view.role !== 'member';
  const rows = useMemo(() => boardRows(view.members, screen.me?.id ?? null, group.board), [view.members, screen.me, group.board]);
  const roles = useMemo(() => new Map(view.members.map((m) => [m.profile.id, m.role])), [view.members]);
  const goal = goalWords(group, view.goal);
  const { groupCode } = ops;
  const code = useLoad(useCallback(() => groupCode(group.id, false), [groupCode, group.id]));
  const [fresh, setFresh] = useState<string | null>(null);
  const { groupExtras } = ops;
  const extras = useLoad(useCallback(() => groupExtras(group.id), [groupExtras, group.id]));

  return (
    <>
      <View style={styles.hero}>
        <GroupMark emblem={group.emblem} colour={group.colour} size={84} />
        <Txt variant="display" center accessibilityRole="header">
          {group.name}
        </Txt>
        <Txt variant="body" tone="muted" center>
          {group.description ?? `${view.members.length} ${view.members.length === 1 ? 'member' : 'members'}`}
        </Txt>
        {extras.value ? <Tag label={extras.value.public ? 'Public' : 'Private'} tone={extras.value.public ? 'blue' : 'sand'} /> : null}
      </View>

      <AnnouncementsSection screen={screen} group={group} extras={extras.value} />

      {goal ? (
        <Card style={styles.goal} accessible accessibilityLabel={`Goal: ${goal.title}. ${goal.detail}${goal.by ? `. ${goal.by}` : ''}`}>
          <View style={styles.goalHead}>
            <Glyph symbol="flag.fill" tone="gold" />
            <View style={styles.goalText}>
              <Txt variant="label" style={styles.bold}>
                {goal.title}
              </Txt>
              <Txt variant="caption">{[goal.detail, goal.by].filter(Boolean).join(' · ')}</Txt>
            </View>
          </View>
          <View style={styles.bar}>
            <Progress value={goal.share} tone="gold" />
          </View>
        </Card>
      ) : staff ? (
        <Group>
          <Row lead={<Glyph symbol="flag.fill" tone="gold" />} title="Set a shared goal" onPress={() => screen.open('/group-settings', { id: group.id })} />
        </Group>
      ) : null}

      <GroupKhatm screen={screen} group={group} members={view.members} isPublic={extras.value?.public === true} />

      <Group title={BOARD_TITLE[group.board]}>
        {rows.map((row) => (
          <Row
            key={row.profile.id}
            you={row.you}
            lead={
              <View style={styles.lead}>
                <Rank n={row.rank} />
                <Avatar avatar={row.profile.avatar} of={row.profile} photo={photoOf(row.profile)} size={40} />
              </View>
            }
            title={row.you ? 'You' : nameOf(row.profile)}
            sub={roles.get(row.profile.id) !== 'member' ? roleWord(roles.get(row.profile.id) ?? 'member', 'group') : `@${row.profile.handle}`}
            detail={row.text}
            onPress={row.you ? undefined : () => screen.open('/friend', { id: row.profile.id, group: group.id })}
            accessibilityLabel={`${row.rank ? `${row.rank}. ` : ''}${row.you ? 'You' : nameOf(row.profile)}, ${row.text}`}
          />
        ))}
      </Group>

      <CodeCard
        title="Invite code"
        code={fresh ?? code.value ?? (code.ready || code.failure ? '' : null)}
        message={(c) => inviteMessage('join', c, { name: group.name })}
        hint={!group.joiningOpen ? 'Joining is closed.' : extras.value?.public ? 'Public: anyone can also find it.' : undefined}
        busy={act.busy === 'rotate'}
        onNew={staff ? () => void act.run('rotate', () => ops.groupCode(group.id, true), { then: setFresh, said: 'New code. The old one stopped working.' }) : undefined}
      />
    </>
  );
}

const styles = StyleSheet.create({
  nav: { flexDirection: 'row', marginRight: -space.xs },
  hero: { alignItems: 'center', gap: space.xs },
  goal: { gap: space.m },
  goalHead: { flexDirection: 'row', alignItems: 'center', gap: space.m },
  goalText: { flex: 1, gap: 2 },
  bold: { fontFamily: 'HankenGrotesk_700Bold', fontSize: 17 },
  bar: { flexDirection: 'row' },
  lead: { flexDirection: 'row', alignItems: 'center', gap: space.s },
});
