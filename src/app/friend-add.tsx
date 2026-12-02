import { useCallback, useState } from 'react';
import { View } from 'react-native';

import { leave, SocialGate } from '@/components/social-gate';
import type { FindResult } from '@/lib/social/api';
import { inviteMessage } from '@/lib/social/invite';
import { LIMITS } from '@/lib/social/types';
import { refusalOf, requestWord } from '@/lib/social/words';
import { type SocialScreen, useSocialScreen } from '@/state/social-screen';
import { SegmentedControl } from '@/ui/controls';
import { Button } from '@/ui/core';
import { CodeCard, Field, Group, Page, PersonRow, Say } from '@/ui/social';
import { useAct, useLoad } from '@/ui/social-hooks';
import { space } from '@/ui/tokens';

type Found = Extract<FindResult, { status: 'ok' }>;

/**
 * Add a friend: by their exact handle, or by the code they gave you; and your
 * own code to pass on. There is no search and no list of people to browse.
 * Preview in development: /friend-add?preview=full|offline|error|loading.
 */
export default function FriendAddScreen() {
  const screen = useSocialScreen();
  return (
    <SocialGate screen={screen} title="Add a friend">
      {() => <Add screen={screen} />}
    </SocialGate>
  );
}

function Add({ screen }: { screen: SocialScreen }) {
  const { ops } = screen.social;
  const [by, setBy] = useState<'handle' | 'code'>('handle');
  const [handle, setHandle] = useState('');
  const [code, setCode] = useState('');
  const [found, setFound] = useState<Found | null>(null);
  const act = useAct();
  const { myFriendCode } = ops;
  const mine = useLoad(useCallback(() => myFriendCode(false), [myFriendCode]));
  const [fresh, setFresh] = useState<string | null>(null);
  const cleanHandle = handle.trim().replace(/^@/, '');
  const cleanCode = code.replace(/[^a-zA-Z0-9]/g, '').toUpperCase();

  const find = () =>
    void act.run('find', () => ops.findProfile(cleanHandle), {
      refuse: (result) => (result.status === 'ok' ? null : refusalOf(result.status, 'friend')),
      then: (result) => setFound(result.status === 'ok' ? result : null),
    });

  const ask = (to: Found) =>
    void act.run('ask', () => ops.sendFriendRequest(to.profile.id), {
      refuse: (status) => refusalOf(status, 'friend'),
      then: (status) => {
        setFound({ ...to, relation: status === 'accepted' || status === 'friends' ? 'friend' : 'sent' });
        act.say({ text: requestWord(status) ?? 'Request sent', tone: 'emerald' });
      },
    });

  const accept = (from: Found) =>
    void act.run('ask', () => ops.respondFriendRequest(from.profile.id, true), {
      refuse: (status) => refusalOf(status, 'friend'),
      then: () => {
        setFound({ ...from, relation: 'friend' });
        act.say({ text: 'You’re friends now', tone: 'emerald' });
      },
    });

  const redeem = () =>
    void act.run('redeem', () => ops.redeemFriendCode(cleanCode), {
      refuse: (result) => refusalOf(result.status, 'friend'),
      then: (result) => {
        setCode('');
        const who = result.profile?.displayName || (result.profile ? `@${result.profile.handle}` : null);
        const said = requestWord(result.status) ?? 'Request sent';
        act.say({ text: who ? `${said}: ${who}` : said, tone: 'emerald' });
      },
    });

  return (
    <Page title="Add a friend" onBack={leave} load={mine}>
      <SegmentedControl
        accessibilityLabel="Find by"
        options={[
          { value: 'handle', label: 'By handle' },
          { value: 'code', label: 'By code' },
        ]}
        value={by}
        onChange={(next) => {
          act.say(null);
          setBy(next);
        }}
      />

      {by === 'handle' ? (
        <View style={{ gap: space.m }}>
          <Field
            label="Their handle"
            placeholder="@handle"
            value={handle}
            onChangeText={(text) => {
              setHandle(text);
              setFound(null);
            }}
            autoCapitalize="none"
            autoCorrect={false}
            autoComplete="off"
            returnKeyType="search"
            onSubmitEditing={() => cleanHandle.length >= 3 && find()}
            hint="The exact handle. There’s no search."
          />
          <Button label="Find" busy={act.busy === 'find'} disabled={cleanHandle.length < 3 || act.busy !== null} onPress={find} />
        </View>
      ) : (
        <View style={{ gap: space.m }}>
          <Field
            label="Their code"
            placeholder={'X'.repeat(LIMITS.friendCodeLength)}
            value={code}
            onChangeText={setCode}
            autoCapitalize="characters"
            autoCorrect={false}
            autoComplete="off"
            maxLength={LIMITS.friendCodeLength + 4}
            returnKeyType="done"
            onSubmitEditing={() => cleanCode.length === LIMITS.friendCodeLength && redeem()}
          />
          <Button label="Add friend" busy={act.busy === 'redeem'} disabled={cleanCode.length !== LIMITS.friendCodeLength || act.busy !== null} onPress={redeem} />
        </View>
      )}

      <Say notice={act.notice} />

      {by === 'handle' && found ? (
        <Group>
          <PersonRow
            person={found.profile}
            right={
              found.relation === 'none' ? (
                <Button small kind="go" label="Add" busy={act.busy === 'ask'} disabled={act.busy !== null} onPress={() => ask(found)} />
              ) : found.relation === 'received' ? (
                <Button small kind="go" label="Accept" busy={act.busy === 'ask'} disabled={act.busy !== null} onPress={() => accept(found)} />
              ) : undefined
            }
            detail={found.relation === 'friend' ? 'Friends' : found.relation === 'sent' ? 'Asked' : undefined}
          />
        </Group>
      ) : null}

      <CodeCard
        title="Your code"
        code={fresh ?? mine.value ?? (mine.failure ? '' : null)}
        message={(c) => inviteMessage('add', c, { handle: screen.me?.handle })}
        hint={mine.failure && !mine.value ? mine.failure.message : screen.me ? `Or your handle, @${screen.me.handle}` : undefined}
        busy={act.busy === 'rotate'}
        onNew={() => void act.run('rotate', () => ops.myFriendCode(true), { then: setFresh, said: 'New code. The old one stopped working.' })}
      />
    </Page>
  );
}
