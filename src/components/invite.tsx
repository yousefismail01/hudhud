/**
 * An invite link opened in the app (lib/social/invite): the screen that asks
 * before a group or class is joined (`/join/CODE`) or a friend request is sent
 * (`/add/CODE`), and the two small pieces that keep an invite while its reader
 * signs in or finishes setup. Nothing is asked of the server until the reader
 * taps, so the link by itself tells nothing about a group or a person.
 *
 * Preview in development: /join/QURAN234?preview=full|out|off|consent|loading|offline|error|gone|member|closed
 * and /add/HUDHUD2345?preview=full|out|gone|offline (state/social-screen).
 */
import 'expo-sqlite/localStorage/install';

import { useLinkingURL } from 'expo-linking';
import { useIsFocused, useLocalSearchParams, usePathname } from 'expo-router';
import { router } from '@/lib/router';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { leave, SocialGate } from '@/components/social-gate';
import type { Card as Person } from '@/lib/social/decode';
import { type Invite, type InviteKind, inviteOf, invitePath, parseInvite, PENDING_KEY, pendingText, readPending } from '@/lib/social/invite';
import { showsAll } from '@/lib/social/types';
import { refusalOf, requestWord, SHOW_ROWS, TEACHERS_SEE } from '@/lib/social/words';
import { type SocialScreen, useSocialScreen } from '@/state/social-screen';
import { useSettings } from '@/state/store';
import { Bird, BirdStage } from '@/ui/bird';
import { Button } from '@/ui/core';
import { Empty, Group, Heading, nameOf, Page, PersonRow, Row, Say } from '@/ui/social';
import { useAct } from '@/ui/social-hooks';
import { color, outline, radius, space, useLines } from '@/ui/tokens';
import { Txt } from '@/ui/type';

// ---------------------------------------------------------------- an invite that waits

/** The invite waiting on this phone, if it is less than a day old. Quiet when the store is not there. */
export function loadPending(now: number = Date.now()): Invite | null {
  try {
    const pending = readPending(globalThis.localStorage?.getItem(PENDING_KEY), now);
    // Too old or unreadable: it is dropped, not kept for later.
    if (!pending) globalThis.localStorage?.removeItem(PENDING_KEY);
    return pending;
  } catch {
    return null;
  }
}

export function savePending(invite: Invite, now: number = Date.now()): void {
  try {
    globalThis.localStorage?.setItem(PENDING_KEY, pendingText(invite, now));
  } catch {
    // Not saved: the link can be opened again.
  }
}

export function clearPending(): void {
  try {
    globalThis.localStorage?.removeItem(PENDING_KEY);
  } catch {
    // Nothing to clear.
  }
}

/**
 * During setup the screens are not mounted, so a link that opened the app has
 * no route to land on: the invite is kept here and shown once setup is done.
 */
export function InviteCatcher() {
  const url = useLinkingURL();
  useEffect(() => {
    const invite = parseInvite(url);
    if (invite) savePending(invite);
  }, [url]);
  return null;
}

/** Once the screens are up: an invite still waiting (from setup, or a sign-in that left the app) is opened over Today. Once per launch. */
export function PendingInvite() {
  const pathname = usePathname();
  const where = useRef(pathname);
  useEffect(() => {
    where.current = pathname;
  }, [pathname]);
  useEffect(() => {
    // After the navigator has mounted and taken any link the app was opened with.
    const timer = setTimeout(() => {
      const pending = loadPending();
      if (!pending) return;
      const path = invitePath(pending);
      // Only over Today: a link the router already took, or a notification's tap (state/push, state/reminders) that opened another screen, comes first; the invite then waits for the next launch.
      if (where.current !== '/') return;
      try {
        router.push(path);
      } catch {
        // The navigator is not ready: the invite stays for the next launch.
      }
    }, 400);
    return () => clearTimeout(timer);
  }, []);
  return null;
}

// ---------------------------------------------------------------- the screen

const close = () => {
  clearPending();
  leave();
};

/** `/join/[code]` and `/add/[code]`. */
export function InviteScreen({ kind }: { kind: InviteKind }) {
  const screen = useSocialScreen();
  const { onboarded } = useSettings();
  const params = useLocalSearchParams<{ code?: string }>();
  const invite = inviteOf(kind, typeof params.code === 'string' ? params.code : null);
  const code = invite?.code ?? null;
  const focused = useIsFocused();
  const previewing = screen.preview !== null;

  // Kept while the reader signs in (the account screen may leave the app for a browser or an email).
  useEffect(() => {
    if (code && !previewing) savePending({ kind, code });
  }, [kind, code, previewing]);

  // Signed in on the account screen above this one: come back to the invite.
  const stage = screen.stage;
  const before = useRef(stage);
  useEffect(() => {
    const was = before.current;
    before.current = stage;
    if (was === 'out' && stage !== 'out' && stage !== 'off' && !focused && code) {
      try {
        router.dismissTo(invitePath({ kind, code }));
      } catch {
        // Stays where it is: the invite is one step back.
      }
    }
  }, [stage, focused, kind, code]);

  const title = kind === 'join' ? 'Invite' : 'Add a friend';
  if (!invite)
    return (
      <Page title={title} onBack={close} close>
        <Empty
          symbol="link"
          title="Link not valid"
          line={kind === 'join' ? 'Ask for a new one, or type the code.' : 'Ask your friend for a new one, or type their code.'}
          action={
            onboarded ? (
              <Button
                kind="outline"
                label="Type a code"
                onPress={() => {
                  clearPending();
                  if (kind === 'join') screen.replace('/group-new', { kind: 'group', mode: 'join' });
                  else screen.replace('/friend-add');
                }}
              />
            ) : undefined
          }
        />
      </Page>
    );

  if (stage === 'off' || stage === 'out')
    return (
      <BirdStage>
        <Page title={title} onBack={close} close>
          <View style={styles.hero}>
            <Bird mood="idle" size={150} arrive label="Hudhud" />
            <Txt variant="display" center accessibilityRole="header">
              You’re invited
            </Txt>
            <Txt variant="body" tone="muted" center>
              {stage === 'off' ? 'Accounts aren’t set up yet.' : kind === 'join' ? 'Sign in to join.' : 'Sign in to add them.'}
            </Txt>
            <CodeLine kind={kind} code={invite.code} />
            {stage === 'out' ? <Button label="Sign in" onPress={() => screen.open('/account')} style={styles.action} /> : null}
            <Button kind="text" label="Not now" onPress={close} />
          </View>
        </Page>
      </BirdStage>
    );

  return (
    <SocialGate screen={screen} title={title}>
      {() => (kind === 'join' ? <Join screen={screen} code={invite.code} /> : <Add screen={screen} code={invite.code} />)}
    </SocialGate>
  );
}

/** The code the link carried, small: what is about to be used. */
function CodeLine({ kind, code }: { kind: InviteKind; code: string }) {
  const lines = useLines();
  return (
    <View style={[styles.code, { borderColor: lines.hairline }]} accessible accessibilityLabel={`${kind === 'join' ? 'Invite code' : 'Friend code'}: ${code.split('').join(' ')}`}>
      <Txt variant="micro" tone="muted">
        {kind === 'join' ? 'Invite code' : 'Friend code'}
      </Txt>
      <Txt variant="title" style={styles.codeText}>
        {code}
      </Txt>
    </View>
  );
}

/** The answer that ends an invite: there is nothing more to tap but Done. */
function Ended({ title, symbol, heading, line, children, action }: { title: string; symbol: 'checkmark.circle.fill' | 'link'; heading: string; line?: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <Page title={title} onBack={close} close footer={action ?? <Button label="Done" onPress={close} />}>
      <Empty symbol={symbol} title={heading} line={line} />
      {children}
    </Page>
  );
}

function Join({ screen, code }: { screen: SocialScreen; code: string }) {
  const { ops, sharing, groups } = screen.social;
  const act = useAct();
  const [gone, setGone] = useState(false);
  // What members of a group will see of the joiner: their own switches for groups.
  const seen = sharing ? SHOW_ROWS.filter((row) => showsAll(sharing.show.groups, row.bits)).map((row) => row.label) : [];

  const join = () =>
    void act.run('join', () => ops.joinGroup(code), {
      refuse: (result) =>
        result.status === 'joined' || result.status === 'member' || result.status === 'not_found' ? null : result.status === 'limited' ? 'Too many tries, or too many groups.' : refusalOf(result.status, 'group'),
      then: (result) => {
        if (result.status === 'not_found') return setGone(true);
        clearPending();
        if (result.status === 'joined') screen.replace(result.kind === 'class' ? '/class' : '/group', { id: result.id });
        else if (result.status === 'member') screen.replace(groups.find((g) => g.id === result.id)?.kind === 'class' ? '/class' : '/group', { id: result.id });
      },
    });

  if (gone) return <Ended title="Invite" symbol="link" heading="Invite not found" line="The code may have changed. Ask for a new link." />;

  return (
    <Page title="Invite" onBack={close} close footer={<Button label="Join" busy={act.busy === 'join'} onPress={join} />}>
      <Heading title="Join with this code?" line="You were invited to a group or class." />
      <CodeLine kind="join" code={code} />
      <Say notice={act.notice} />
      <View style={styles.lines}>
        <Txt variant="body">{seen.length ? `Members will see your name and: ${seen.join(', ').toLowerCase()}.` : 'Members will see your name only.'}</Txt>
        <Txt variant="caption">{TEACHERS_SEE}</Txt>
      </View>
      <Group>
        <Row title="Change what they see" onPress={() => screen.open('/sharing')} />
      </Group>
    </Page>
  );
}

function Add({ screen, code }: { screen: SocialScreen; code: string }) {
  const { ops } = screen.social;
  const act = useAct();
  const [done, setDone] = useState<{ said: string; who: Person | null } | 'gone' | 'me' | null>(null);

  const send = () =>
    void act.run('redeem', () => ops.redeemFriendCode(code), {
      refuse: (result) => (result.status === 'not_found' || result.status === 'me' ? null : refusalOf(result.status, 'friend')),
      then: (result) => {
        clearPending();
        if (result.status === 'not_found') setDone('gone');
        else if (result.status === 'me') setDone('me');
        else setDone({ said: requestWord(result.status) ?? 'Request sent', who: result.profile });
      },
    });

  if (done === 'gone') return <Ended title="Add a friend" symbol="link" heading="Code not found" line="They may have a new one. Ask for a new link." />;
  if (done === 'me') return <Ended title="Add a friend" symbol="link" heading="That’s your own link" line="Pass it to a friend." />;
  if (done)
    return (
      <Ended title="Add a friend" symbol="checkmark.circle.fill" heading={done.said} line={done.who ? undefined : 'They’ll see it in Community.'}>
        {done.who ? (
          <Group>
            <PersonRow person={done.who} accessibilityLabel={nameOf(done.who)} />
          </Group>
        ) : null}
      </Ended>
    );

  return (
    <Page title="Add a friend" onBack={close} close footer={<Button label="Send request" busy={act.busy === 'redeem'} onPress={send} />}>
      <Heading title="Add this friend?" line="They’ll get a request from you." />
      <CodeLine kind="add" code={code} />
      <Say notice={act.notice} />
      <View style={styles.lines}>
        <Txt variant="body">Once they accept, you see what each other shares.</Txt>
      </View>
      <Group>
        <Row title="Change what friends see" onPress={() => screen.open('/sharing')} />
      </Group>
    </Page>
  );
}

const styles = StyleSheet.create({
  hero: { alignItems: 'center', gap: space.s, paddingTop: space.xl },
  action: { alignSelf: 'stretch', marginTop: space.l },
  code: {
    alignSelf: 'stretch',
    alignItems: 'center',
    gap: space.xs,
    padding: space.l,
    borderRadius: radius.card,
    borderWidth: outline,
    borderBottomWidth: outline + 2,
    backgroundColor: color.raised,
  },
  codeText: { fontSize: 26, lineHeight: 34, letterSpacing: 3 },
  lines: { gap: space.s },
});
