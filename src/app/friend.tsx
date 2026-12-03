import { useLocalSearchParams } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { juzOfAyah } from '@/data/quran';
import { leave, SocialGate } from '@/components/social-gate';
import { currentJuz, juzPositions, todayOf } from '@/lib/social/decode';
import { placeOf } from '@/lib/social/places';
import { inviteWord, partnerRefusal } from '@/lib/social/partners';
import { activeWord, ASK, dateWord, GOAL_WORD, refusalOf, sharesNothing, TODAY_WORD } from '@/lib/social/words';
import { type SocialScreen, useSocialScreen } from '@/state/social-screen';
import { actionMenu, reportMenu } from '@/ui/action-menu';
import { Avatar } from '@/ui/avatar';
import { confirm } from '@/ui/confirm';
import { IconButton } from '@/ui/core';
import { JuzGrid } from '@/ui/juz-grid';
import { Empty, Figures, Group, Loaded, nameOf, Page, Row, Say } from '@/ui/social';
import { type Found, useAct, usePerson } from '@/ui/social-hooks';
import { space } from '@/ui/tokens';
import { Txt } from '@/ui/type';

/**
 * A friend's page: who they are, what they share, and their progress across
 * the 30 juz, each juz opening its path. With `group` it is a member of that
 * group or class instead (what they show that audience).
 * Preview in development: /friend?preview=full&id=00000000-0000-4000-8000-000000000002
 * (…003 shares everything, …004 only the map, …005 hides the map, …006 nothing).
 */
export default function FriendScreen() {
  const screen = useSocialScreen();
  return (
    <SocialGate screen={screen} title="Friend">
      {() => <FriendPage screen={screen} />}
    </SocialGate>
  );
}

function FriendPage({ screen }: { screen: SocialScreen }) {
  const params = useLocalSearchParams<{ id?: string; group?: string }>();
  const id = typeof params.id === 'string' ? params.id : '';
  const group = typeof params.group === 'string' && params.group ? params.group : null;
  const person = usePerson(screen.social, id, group);
  const act = useAct();
  const { ops } = screen.social;
  const found = person.value;
  const name = found ? nameOf(found.profile) : '';

  const gone = (said: string) => {
    act.say({ text: said, tone: 'emerald' });
    leave();
  };
  // One native menu, then a native confirm for what cannot be taken back.
  const more = async () => {
    const choice = await actionMenu(
      [
        found?.friend && { key: 'partner' as const, label: 'Invite as partner' },
        found?.friend && { key: 'remove' as const, label: 'Remove friend', destructive: true }, { key: 'block' as const, label: 'Block', destructive: true }, { key: 'report' as const, label: 'Report' }],
      { title: name },
    );
    if (choice === 'partner') {
      void act.run('partner', () => ops.invitePartner(id), {
        refuse: partnerRefusal,
        then: (status) => act.say({ text: inviteWord(status) ?? 'Done.', tone: 'emerald' }),
      });
    } else if (choice === 'remove') {
      if (await confirm(ASK.removeFriend(name))) void act.run('remove', () => ops.removeFriend(id), { then: () => gone('Removed.') });
    } else if (choice === 'block') {
      if (await confirm(ASK.block(name))) void act.run('block', () => ops.blockUser(id), { refuse: (status) => refusalOf(status, 'friend'), then: () => gone('Blocked.') });
    } else if (choice === 'report') {
      await reportMenu(name, async (reason) => (await act.run('report', () => ops.report({ user: id }, reason), { refuse: (status) => refusalOf(status) })) !== null);
    }
  };

  return (
    <Page
      onBack={leave}
      load={person}
      right={found && found.profile.id !== screen.me?.id ? <IconButton symbol="ellipsis" label="More" onPress={() => void more()} /> : undefined}>
      <Say notice={act.notice} />
      <Loaded load={person}>
        {(value) =>
          value ? (
            <Person found={value} screen={screen} group={group} />
          ) : (
            <Empty symbol="person.slash" title="Not here" line={group ? 'They may have left.' : 'You’re no longer friends.'} />
          )
        }
      </Loaded>

    </Page>
  );
}

function Person({ found, screen, group }: { found: Found; screen: SocialScreen; group: string | null }) {
  const { profile, summary } = found;
  const name = nameOf(profile);
  const positions = summary ? juzPositions(summary) : null;
  const here = summary ? (placeOf(summary)?.juz ?? currentJuz(summary)) : null;
  const today = summary ? todayOf(summary, screen.now) : undefined;
  const active = summary ? activeWord(summary.lastActive, screen.today) : null;
  // Only what they show: a figure they keep private is left out, never shown as zero.
  const figures = [
    ...(summary?.level !== undefined ? [{ value: String(summary.level), label: 'Level' }] : []),
    ...(summary?.sectionsKept !== undefined ? [{ value: summary.sectionsKept.toLocaleString('en-US'), label: 'Sections memorized' }] : []),
    ...(summary?.juzComplete !== undefined ? [{ value: String(summary.juzComplete), label: 'Juz complete' }] : []),
  ];

  return (
    <>
      <View style={styles.hero}>
        <Avatar avatar={profile.avatar} of={profile} size={104} />
        <Txt variant="display" center accessibilityRole="header">
          {name}
        </Txt>
        <Txt variant="body" tone="muted" center>
          @{profile.handle}
          {found.since ? ` · Friends since ${dateWord(found.since)}` : ''}
        </Txt>
      </View>

      {!summary ? (
        <Empty symbol="eye.slash" title="Nothing shared yet" line={`${name} hasn’t shared progress.`} />
      ) : sharesNothing(summary) ? (
        <Empty symbol="lock" title="Kept private" line={`${name} keeps their progress private.`} />
      ) : (
        <>
          {figures.length ? <Figures items={figures} /> : null}

          {positions ? (
            <View style={styles.block}>
              <Txt variant="micro" tone="muted" accessibilityRole="header">
                {name}’s Quran
              </Txt>
              <JuzGrid
                positions={positions}
                current={here}
                name={name}
                onOpen={(juz) => screen.open('/friend-juz', { id: profile.id, juz: String(juz), ...(group ? { group } : {}) })}
              />
              <Txt variant="caption">{here ? `On Juz ${here} now. Tap a juz to see its path.` : 'Tap a juz to see its path.'}</Txt>
            </View>
          ) : (
            <Txt variant="caption" center>
              {name} keeps what they’ve memorized private.
            </Txt>
          )}

          <Group>
            {summary.streak !== undefined ? <Row title="Streak" detail={`${summary.streak} ${summary.streak === 1 ? 'day' : 'days'}`} /> : null}
            {today && today !== 'none' ? <Row title="Today" detail={summary.todayMinutes && today !== 'rest' ? `${TODAY_WORD[today]} · ${summary.todayMinutes} min` : TODAY_WORD[today]} /> : null}
            {summary.noor !== undefined ? <Row title="Noor" detail={summary.noor.toLocaleString('en-US')} /> : null}
            {summary.goal ? <Row title="Memorizing" detail={GOAL_WORD[summary.goal]} /> : null}
            {summary.khatmPosition ? (
              <Row title="Reading" detail={`Juz ${juzOfAyah(summary.khatmPosition)}${summary.khatmCount ? ` · ${summary.khatmCount} done` : ''}`} />
            ) : null}
            {active ? <Row title="Last active" detail={active.replace(/^Active /, '').replace(/^./, (c) => c.toUpperCase())} /> : null}
          </Group>
        </>
      )}
    </>
  );
}

const styles = StyleSheet.create({
  hero: { alignItems: 'center', gap: space.xs },
  block: { gap: space.m },
});
