import { useCallback, useState } from 'react';
import { Linking, View } from 'react-native';

import { leave, SocialGate } from '@/components/social-gate';
import { RULES_URL } from '@/constants/links';
import { BOARD_TITLE } from '@/lib/social/board';
import type { Directory, PublicGroup } from '@/lib/social/decode';
import { type ReportReason, showsAll } from '@/lib/social/types';
import { refusalOf, REPORT_REASONS, REPORT_WORD, SHOW_ROWS } from '@/lib/social/words';
import { type SocialScreen, useSocialScreen } from '@/state/social-screen';
import { Button } from '@/ui/core';
import { Choice, Sheet } from '@/ui/sheet';
import { Empty, Field, Group, GroupMark, Loaded, Page, Row, Say } from '@/ui/social';
import { useAct, useLoad } from '@/ui/social-hooks';
import { space } from '@/ui/tokens';
import { Txt } from '@/ui/type';

/**
 * Public groups: browse, search by name, and join without a code. Only a
 * group's name, look, line and size are listed, never who is in it. Before
 * joining, the joiner is told what members will see of them.
 * Preview in development: /group-find?preview=full|empty|loading|offline|error
 */
export default function GroupFindScreen() {
  const screen = useSocialScreen();
  return (
    <SocialGate screen={screen} title="Find a group">
      {() => <Find screen={screen} />}
    </SocialGate>
  );
}

function Find({ screen }: { screen: SocialScreen }) {
  const { ops, sharing } = screen.social;
  const { publicGroups } = ops;
  const [typed, setTyped] = useState('');
  const [query, setQuery] = useState('');
  const [extra, setExtra] = useState<{ query: string; groups: PublicGroup[]; more: boolean } | null>(null);
  const [picked, setPicked] = useState<PublicGroup | null>(null);
  const [reporting, setReporting] = useState(false);
  const act = useAct();
  const read = useCallback(
    async () => {
      const result = await publicGroups(query || null, 0);
      if (!result.ok) return result;
      if (result.value.status === 'limited') return { ok: false as const, offline: false, message: 'Too many searches. Wait a while.' };
      return { ok: true as const, value: result.value.directory };
    },
    [publicGroups, query],
  );
  const page = useLoad<Directory>(read);
  const older = extra && extra.query === query ? extra : null;
  const groups = [...(page.value?.groups ?? []), ...(older?.groups ?? [])];
  const more = older ? older.more : (page.value?.more ?? false);
  // What members of a group will see of the joiner: their own switches for groups.
  const seen = sharing ? SHOW_ROWS.filter((row) => showsAll(sharing.show.groups, row.bits)).map((row) => row.label) : [];

  const search = () => {
    setExtra(null);
    setQuery(typed.trim());
  };
  const loadMore = () =>
    void act.run('more', () => ops.publicGroups(query || null, groups.length), {
      refuse: (result) => (result.status === 'limited' ? 'Too many searches. Wait a while.' : null),
      then: (result) => {
        if (result.status === 'ok') setExtra({ query, groups: [...(older?.groups ?? []), ...result.directory.groups], more: result.directory.more });
      },
    });
  const close = () => {
    setPicked(null);
    setReporting(false);
  };
  const join = (group: PublicGroup) => {
    close();
    void act.run('join', () => ops.joinPublicGroup(group.id), {
      refuse: (result) => (result.status === 'joined' || result.status === 'member' ? null : result.status === 'limited' ? 'Too many groups, or too many joins today.' : refusalOf(result.status, 'group')),
      then: (result) => {
        if (result.status === 'joined' || result.status === 'member') screen.replace('/group', { id: result.id });
      },
    });
  };

  return (
    <Page title="Find a group" onBack={leave} load={page}>
      <View style={{ gap: space.m }}>
        <Field label="Public groups" placeholder="Search by name" value={typed} onChangeText={setTyped} autoCorrect={false} returnKeyType="search" onSubmitEditing={search} maxLength={40} />
        {typed.trim() !== query ? <Button kind="outline" small label={typed.trim() ? 'Search' : 'Show all'} onPress={search} /> : null}
      </View>
      <Say notice={act.notice} />
      <Loaded load={page}>
        {() =>
          groups.length === 0 ? (
            <Empty symbol="magnifyingglass" title={query ? 'None by that name' : 'No public groups yet'} line={query ? 'Private groups are joined with a code.' : 'Start one, and make it public.'} />
          ) : (
            <>
              <Group>
                {groups.map((group) => (
                  <Row
                    key={group.id}
                    lead={<GroupMark emblem={group.emblem} colour={group.colour} />}
                    title={group.name}
                    sub={group.description ?? BOARD_TITLE[group.board]}
                    note={group.member ? { text: 'Joined', tone: 'emerald' } : group.full ? { text: 'Full', tone: 'sand' } : !group.joinable ? { text: 'Closed', tone: 'sand' } : undefined}
                    detail={`${group.members}`}
                    onPress={() => (group.member ? screen.open('/group', { id: group.id }) : setPicked(group))}
                    accessibilityLabel={`${group.name}, ${group.members} members${group.description ? `. ${group.description}` : ''}`}
                  />
                ))}
              </Group>
              {more ? <Button kind="outline" label="More" busy={act.busy === 'more'} onPress={loadMore} /> : null}
            </>
          )
        }
      </Loaded>

      <Sheet
        visible={!!picked && !reporting}
        title={picked?.name ?? ''}
        message={picked ? [picked.description, `${picked.members} members · ${BOARD_TITLE[picked.board]}`].filter(Boolean).join(' ') : undefined}
        onClose={close}>
        {picked?.joinable ? (
          <>
            <Txt variant="caption">{seen.length ? `Members will see your name and: ${seen.join(', ').toLowerCase()}.` : 'Members will see your name only.'}</Txt>
            <Choice label="Join" onPress={() => join(picked)} />
            <Choice label="Change what they see" onPress={() => (close(), screen.open('/sharing'))} />
          </>
        ) : (
          <Txt variant="caption">{picked?.full ? 'This group is full.' : 'Joining is closed for now.'}</Txt>
        )}
        <Choice label="Report" onPress={() => setReporting(true)} />
        <Choice label="Community rules" onPress={() => void Linking.openURL(RULES_URL).catch(() => {})} />
      </Sheet>
      <Sheet visible={!!picked && reporting} title={`Report ${picked?.name ?? ''}`} message="Only Hudhud’s team sees this." onClose={close}>
        {REPORT_REASONS.map((reason: ReportReason) => (
          <Choice
            key={reason}
            label={REPORT_WORD[reason]}
            onPress={() => {
              const target = picked;
              close();
              if (target) void act.run('report', () => ops.reportPublicGroup(target.id, reason), { refuse: (status) => refusalOf(status), said: 'Reported. Thank you.' });
            }}
          />
        ))}
      </Sheet>
    </Page>
  );
}
