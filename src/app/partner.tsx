import { useLocalSearchParams } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { LayoutAnimation, StyleSheet, View } from 'react-native';

import { useReducedMotion } from '@/components/motion';
import { leave, SocialGate } from '@/components/social-gate';
import type { FriendsView } from '@/lib/social/decode';
import {
  AIMS,
  aimWord,
  CHEER_WORD,
  CHEERS,
  cheerLine,
  inviteWord,
  MAX_PARTNERS,
  mayCheer,
  type Partner,
  partnerRefusal,
  type PartnersView,
  standingOf,
  standingWord,
  togetherLine,
} from '@/lib/social/partners';
import { ASK, dateWord } from '@/lib/social/words';
import { type SocialScreen, useSocialScreen } from '@/state/social-screen';
import { actionMenu } from '@/ui/action-menu';
import { Avatar } from '@/ui/avatar';
import { confirm } from '@/ui/confirm';
import { Button, Card, IconButton } from '@/ui/core';
import { PartnerWeek } from '@/ui/partner';
import { Chips, Empty, Group, Heading, Loaded, nameOf, Page, PersonRow, Say } from '@/ui/social';
import { type Act, useAct, useLoad } from '@/ui/social-hooks';
import { motion, radius, space, stroke, useLines } from '@/ui/tokens';
import { face, Txt } from '@/ui/type';

/**
 * An accountability partner (lib/social/partners). With `?id=` the partnership: the shared week, your aim (yours to
 * change), theirs, a word of encouragement once a day, and ending it in ⋯. Without an id, choosing a friend to invite.
 * Preview in development: /partner?preview=full&id=00000000-0000-4000-8000-000000000002, /partner?preview=full;
 * also empty|loading|offline|error.
 */
export default function PartnerScreen() {
  const screen = useSocialScreen();
  return (
    <SocialGate screen={screen} title="Partner">
      {() => <PartnerPage screen={screen} />}
    </SocialGate>
  );
}

function PartnerPage({ screen }: { screen: SocialScreen }) {
  const params = useLocalSearchParams<{ id?: string }>();
  const id = typeof params.id === 'string' && params.id ? params.id : null;
  const { partnersView, endPartnership } = screen.social.ops;
  const { today } = screen;
  const load = useLoad(useCallback(() => partnersView(today), [partnersView, today]));
  const act = useAct();
  const partner = id ? (load.value?.partners.find((p) => p.profile.id === id) ?? null) : null;

  const more = async () => {
    if (!partner) return;
    const name = nameOf(partner.profile);
    const choice = await actionMenu([{ key: 'end' as const, label: 'End partnership', destructive: true }], { title: name });
    if (choice === 'end' && (await confirm(ASK.endPartner(name)))) void act.run('end', () => endPartnership(partner.profile.id), { then: leave });
  };

  return (
    <Page onBack={leave} load={load} title={id ? undefined : 'Partner'} right={partner ? <IconButton symbol="ellipsis" label="More" onPress={() => void more()} /> : undefined}>
      <Say notice={act.notice} />
      <Loaded load={load}>
        {(view) =>
          view === null ? (
            <Empty symbol="person.2" title="Coming soon" line="Partners aren’t available yet." />
          ) : id ? (
            partner ? (
              <Detail partner={partner} today={view.today} screen={screen} act={act} reload={load.reload} />
            ) : (
              <Empty symbol="person.2" title="Not partners" line="It may have ended." />
            )
          ) : (
            <Choose view={view} screen={screen} act={act} reload={load.reload} />
          )
        }
      </Loaded>
    </Page>
  );
}

// ---------------------------------------------------------------- the partnership

function Detail({ partner, today, screen, act, reload }: { partner: Partner; today: string; screen: SocialScreen; act: Act; reload: () => void }) {
  const { setPartnerAim, cheerPartner } = screen.social.ops;
  const lines = useLines();
  const them = nameOf(partner.profile);
  // The aim as last chosen here, shown at once; the server's answer settles it.
  const [aim, setAim] = useState(partner.myAim);
  const shown = { ...partner, myAim: aim };
  const celebrate = togetherLine(shown, today);
  const mine = standingWord(standingOf(partner.myWeek, aim));
  const theirs = standingWord(standingOf(partner.theirWeek, partner.theirAim));
  const fromThem = cheerLine(partner.fromThem, today);
  const fromMe = cheerLine(partner.fromMe, today);
  const me = screen.me;

  return (
    <>
      <View style={styles.hero}>
        <View style={styles.pair}>
          {me ? <Avatar avatar={me.avatar} of={me} size={72} /> : null}
          <View style={[styles.second, { borderColor: lines.raised }]}>
            <Avatar avatar={partner.profile.avatar} of={partner.profile} size={72} />
          </View>
        </View>
        <Txt variant="display" center accessibilityRole="header" numberOfLines={2}>
          You & {them}
        </Txt>
        {partner.since ? (
          <Txt variant="body" tone="muted" center>
            Partners since {dateWord(partner.since)}
          </Txt>
        ) : null}
        {celebrate ? (
          <Txt variant="label" tone="emerald" center style={styles.bold}>
            {celebrate}
          </Txt>
        ) : null}
      </View>

      <Card style={styles.block}>
        <Txt variant="card" accessibilityRole="header">
          Last 7 days
        </Txt>
        <PartnerWeek partner={shown} today={today} />
        <Txt variant="caption">{[mine ? `You: ${mine}` : null, theirs ? `${them}: ${theirs}` : null].filter(Boolean).join(' · ')}</Txt>
      </Card>

      <View style={styles.block}>
        <Txt variant="card" accessibilityRole="header">
          Your aim
        </Txt>
        <Chips
          options={AIMS.map((n) => ({ key: n, label: String(n) }))}
          value={aim}
          onChange={(n) => {
            if (n === aim) return;
            const before = aim;
            setAim(n);
            void act.run('aim', () => setPartnerAim(partner.profile.id, n), { refuse: partnerRefusal, then: reload }).then((answer) => {
              if (answer === null) setAim(before);
            });
          }}
        />
        <Txt variant="caption">
          {aimWord(aim)}. {them} aims for {aimWord(partner.theirAim).toLowerCase()}.
        </Txt>
      </View>

      <View style={styles.block}>
        <Txt variant="card" accessibilityRole="header">
          Encourage {them}
        </Txt>
        {fromThem ? (
          <Txt variant="body">
            <Txt variant="body" style={styles.bold}>
              {them}:
            </Txt>{' '}
            {fromThem}
          </Txt>
        ) : null}
        {mayCheer(partner, today) ? (
          <View style={styles.cheers}>
            {CHEERS.map((kind) => (
              <Button
                key={kind}
                small
                kind="outline"
                label={CHEER_WORD[kind]}
                busy={act.busy === `cheer:${kind}`}
                disabled={act.busy !== null}
                onPress={() =>
                  void act.run(`cheer:${kind}`, () => cheerPartner(partner.profile.id, kind, today), { refuse: partnerRefusal, said: 'Sent.', then: reload })
                }
              />
            ))}
          </View>
        ) : (
          <Txt variant="caption">You sent: {fromMe}</Txt>
        )}
      </View>

      <Txt variant="caption" style={styles.note}>
        {`${them} sees your aim, your encouragement, and the days you recite when you share your streak with friends. Nothing else.`}
      </Txt>
    </>
  );
}

// ---------------------------------------------------------------- choosing a partner

function Choose({ view, screen, act, reload }: { view: PartnersView; screen: SocialScreen; act: Act; reload: () => void }) {
  const { friendsView } = screen.social;
  const { invitePartner, respondPartnerInvite, cancelPartnerInvite } = screen.social.ops;
  const friends = useLoad(useCallback((fresh: boolean) => friendsView('noor_week', fresh), [friendsView]));
  const full = view.partners.length >= MAX_PARTNERS;
  const candidates = useMemo(() => candidatesOf(friends.value, view), [friends.value, view]);
  const busy = act.busy !== null;
  // An invite sent, accepted or cancelled moves its row between the lists: eased, not a jump (none with Reduce Motion).
  const reduced = useReducedMotion();
  const shape = `${view.incoming.length}:${view.outgoing.length}:${candidates.length}`;
  const [was, setWas] = useState(shape);
  if (was !== shape) {
    setWas(shape);
    if (!reduced) LayoutAnimation.configureNext(LayoutAnimation.create(motion.step, LayoutAnimation.Types.easeInEaseOut, LayoutAnimation.Properties.opacity));
  }

  return (
    <>
      <Heading title="Choose a partner" line="A friend to keep each other going. You each set your own aim and see each other’s week." />

      {view.incoming.length > 0 ? (
        <Group title="Invites">
          {view.incoming.map((r) => (
            <PersonRow
              key={r.profile.id}
              person={r.profile}
              right={
                <View style={styles.row}>
                  <Button
                    small
                    kind="go"
                    label="Accept"
                    busy={act.busy === `accept:${r.profile.id}`}
                    disabled={busy}
                    onPress={() =>
                      void act.run(`accept:${r.profile.id}`, () => respondPartnerInvite(r.profile.id, true), {
                        refuse: partnerRefusal,
                        said: `You and ${nameOf(r.profile)} are partners.`,
                        then: reload,
                      })
                    }
                  />
                  <IconButton symbol="xmark" label={`Decline ${nameOf(r.profile)}`} onPress={() => void act.run(`decline:${r.profile.id}`, () => respondPartnerInvite(r.profile.id, false), { then: reload })} />
                </View>
              }
            />
          ))}
        </Group>
      ) : null}

      {view.outgoing.length > 0 ? (
        <Group title="Invited">
          {view.outgoing.map((r) => (
            <PersonRow
              key={r.profile.id}
              person={r.profile}
              sub="Waiting for them"
              right={
                <Button small kind="outline" label="Cancel" busy={act.busy === `cancel:${r.profile.id}`} disabled={busy} onPress={() => void act.run(`cancel:${r.profile.id}`, () => cancelPartnerInvite(r.profile.id), { then: reload })} />
              }
            />
          ))}
        </Group>
      ) : null}

      {full ? (
        <Txt variant="body" tone="muted">{`You have ${MAX_PARTNERS} partners, the most there can be. End one to invite someone new.`}</Txt>
      ) : (
        <Loaded load={friends}>
          {() =>
            candidates.length === 0 ? (
              <Empty symbol="person.2" title="No friends to invite" line="Partners are chosen from your friends." action={<Button label="Add a friend" onPress={() => screen.open('/friend-add')} />} />
            ) : (
              <Group title="Friends">
                {candidates.map((person) => (
                  <PersonRow
                    key={person.id}
                    person={person}
                    right={
                      <Button
                        small
                        kind="outline"
                        label="Invite"
                        busy={act.busy === `invite:${person.id}`}
                        disabled={busy}
                        onPress={() =>
                          void act.run(`invite:${person.id}`, () => invitePartner(person.id), {
                            refuse: partnerRefusal,
                            then: (status) => {
                              act.say({ text: inviteWord(status) ?? 'Done.', tone: 'emerald' });
                              reload();
                            },
                          })
                        }
                      />
                    }
                  />
                ))}
              </Group>
            )
          }
        </Loaded>
      )}
    </>
  );
}

/** Friends who are not partners and not already invited either way, by name. */
function candidatesOf(friends: FriendsView | null, view: PartnersView) {
  if (!friends) return [];
  const taken = new Set([...view.partners.map((p) => p.profile.id), ...view.incoming.map((r) => r.profile.id), ...view.outgoing.map((r) => r.profile.id)]);
  return friends.friends
    .map((f) => f.profile)
    .filter((p) => !taken.has(p.id))
    .sort((a, b) => nameOf(a).localeCompare(nameOf(b)));
}

const styles = StyleSheet.create({
  hero: { alignItems: 'center', gap: space.xs },
  pair: { flexDirection: 'row', marginBottom: space.s },
  second: { marginLeft: -space.l, borderWidth: stroke.strong + 1, borderRadius: radius.full },
  bold: { fontFamily: face.bold },
  block: { gap: space.m },
  cheers: { flexDirection: 'row', flexWrap: 'wrap', gap: space.s },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.xs },
  note: { paddingHorizontal: space.xs },
});
