import { shortDate } from '@/lib/khatm';
import { useLocalSearchParams } from 'expo-router';
import { router } from '@/lib/router';
import { useCallback, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { GroupLook } from '@/components/group-look';
import { leave, SocialGate } from '@/components/social-gate';
import type { Result } from '@/lib/social/api';
import { BOARD_HINT, BOARD_TITLE } from '@/lib/social/board';
import type { Card as Person, GroupView, MemberEntry } from '@/lib/social/decode';
import { PROBLEM_WORD, textProblem } from '@/lib/social/filter';
import { BOARDS, LIMITS } from '@/lib/social/types';
import { ASK, juzListWord, refusalOf, roleWord } from '@/lib/social/words';
import { shiftDay } from '@/lib/strength';
import { type SocialScreen, useSocialScreen } from '@/state/social-screen';
import { actionMenu } from '@/ui/action-menu';
import { confirm } from '@/ui/confirm';
import { Button } from '@/ui/core';
import { Choice } from '@/ui/sheet';
import { Chips, Empty, Field, Group, Loaded, nameOf, Page, PersonRow, Say, SwitchRow } from '@/ui/social';
import { type Act, useAct, useLoad } from '@/ui/social-hooks';
import { space } from '@/ui/tokens';
import { Txt } from '@/ui/type';

/**
 * A group's or a class's settings, for its owner and admins: name and look,
 * what the board ranks by, the shared goal, who may join, roles, removing and
 * banning, handing it over, deleting it. Preview in development:
 * /group-settings?preview=full&id=00000000-0000-4000-8000-000000000101 (…102 is a class).
 */
export default function GroupSettingsScreen() {
  const screen = useSocialScreen();
  return (
    <SocialGate screen={screen} title="Settings">
      {() => <Settings screen={screen} />}
    </SocialGate>
  );
}

function Settings({ screen }: { screen: SocialScreen }) {
  const params = useLocalSearchParams<{ id?: string }>();
  const id = typeof params.id === 'string' ? params.id : '';
  const { groupView } = screen.social;
  const view = useLoad(useCallback((fresh: boolean) => groupView(id, fresh), [groupView, id]));
  const act = useAct();
  return (
    <Page title="Settings" onBack={leave} load={view}>
      <Say notice={act.notice} />
      <Loaded load={view}>
        {(value) =>
          value && value.role !== 'member' ? (
            <Body key={value.group.id} view={value} screen={screen} act={act} reload={view.reload} />
          ) : (
            <Empty symbol="lock" title="Not yours to change" line="Only its owner and admins can." />
          )
        }
      </Loaded>
    </Page>
  );
}

const DEADLINES = [
  { key: 30, label: '1 month' },
  { key: 90, label: '3 months' },
  { key: 180, label: '6 months' },
  { key: 365, label: '1 year' },
] as const;
const SECTION_GOALS = [
  { key: 25, label: '25' },
  { key: 50, label: '50' },
  { key: 100, label: '100' },
  { key: 250, label: '250' },
  { key: 556, label: 'All 556' },
] as const;
type GoalKind = 'none' | 'juz' | 'sections';

function Body({ view, screen, act, reload }: { view: GroupView; screen: SocialScreen; act: Act; reload: () => void }) {
  const { group } = view;
  const { ops } = screen.social;
  const isClass = group.kind === 'class';
  const owner = view.role === 'owner';
  const [name, setName] = useState(group.name);
  const [description, setDescription] = useState(group.description ?? '');
  const [look, setLook] = useState({ emblem: group.emblem, colour: group.colour });
  const [goalKind, setGoalKind] = useState<GoalKind>(group.goalJuz?.length ? 'juz' : group.goalSections ? 'sections' : 'none');
  const [goalJuz, setGoalJuz] = useState<number[]>(group.goalJuz ?? []);
  const [goalSections, setGoalSections] = useState<number>(group.goalSections ?? 50);
  // A saved goal keeps its deadline (and a sections goal its start) until a new deadline or kind is chosen: re-saving
  // it must never quietly move the date or restart its progress (UI audit P0-3, 2026-12-01).
  const savedKind: GoalKind = group.goalJuz?.length ? 'juz' : group.goalSections ? 'sections' : 'none';
  const [goalDays, setGoalDays] = useState<number | null>(group.goalDate ? null : 90);
  const { groupBans } = ops;
  const bans = useLoad(useCallback(() => groupBans(group.id), [groupBans, group.id]));
  const banned: Person[] = bans.value ?? [];
  const { groupExtras } = ops;
  const extras = useLoad(useCallback(() => groupExtras(group.id), [groupExtras, group.id]));
  const problem = textProblem(name, { contact: true }) ?? textProblem(description, { contact: true });

  const changed = name.trim() !== group.name || (description.trim() || null) !== group.description || look.emblem !== group.emblem || look.colour !== group.colour;
  const patch = (key: string, value: Parameters<typeof ops.updateGroup>[1], said?: string) =>
    void act.run(key, () => ops.updateGroup(group.id, value), { refuse: (status) => refusalOf(status, group.kind), then: reload, said });
  const member = (key: string, call: () => Promise<Result<string>>, said: string, after?: () => void) => {
    void act.run(key, call, {
      refuse: (status) => (status === 'full' ? `At most ${LIMITS.staff} can help run it.` : refusalOf(status, group.kind)),
      said,
      then: () => {
        after?.();
        reload();
      },
    });
  };

  const saveGoal = () => {
    const keepsDate = goalDays === null && !!group.goalDate;
    const until = keepsDate ? group.goalDate! : shiftDay(screen.today, goalDays ?? 90);
    const from = goalKind === savedKind && group.goalFrom ? group.goalFrom : screen.today;
    const goal = goalKind === 'juz' ? { juz: goalJuz, until } : goalKind === 'sections' ? { sections: goalSections, from, until } : {};
    void act.run('goal', () => ops.setGroupGoal(group.id, goal), { refuse: (status) => refusalOf(status, group.kind), then: reload, said: goalKind === 'none' ? 'Goal cleared.' : 'Goal saved.' });
  };
  const goalReady = goalKind !== 'juz' || goalJuz.length > 0;
  const others = view.members.filter((m) => m.profile.id !== screen.me?.id);
  const mayChange = (m: MemberEntry) => owner || m.role === 'member';

  // A member's native menu: what the viewer may change, each confirmed before it is sent.
  const pick = async (m: MemberEntry) => {
    const who = nameOf(m.profile);
    const id = m.profile.id;
    const choice = await actionMenu(
      [
        owner && m.role === 'member' && { key: 'admin' as const, label: isClass ? 'Make assistant' : 'Make admin' },
        owner && m.role === 'admin' && { key: 'member' as const, label: isClass ? 'Make student' : 'Make member' },
        owner && (!isClass || m.role === 'admin') && { key: 'transfer' as const, label: isClass ? 'Make lead teacher' : 'Make owner' },
        { key: 'remove' as const, label: 'Remove', destructive: true },
        { key: 'ban' as const, label: 'Remove and ban', destructive: true },
      ],
      { title: who, message: roleWord(m.role, group.kind) },
    );
    if (choice === 'admin' || choice === 'member') {
      if (await confirm(ASK.role(who, choice, group.kind))) member('role', () => ops.setMemberRole(group.id, id, choice), 'Role changed.');
    } else if (choice === 'transfer') {
      if (await confirm(ASK.transfer(who, group.kind))) member('transfer', () => ops.transferOwnership(group.id, id), 'Handed over.');
    } else if (choice === 'remove') {
      if (await confirm(ASK.remove(who, false))) member('remove', () => ops.removeMember(group.id, id, false), 'Removed.');
    } else if (choice === 'ban') {
      if (await confirm(ASK.remove(who, true))) member('remove', () => ops.removeMember(group.id, id, true), 'Removed and banned.', bans.reload);
    }
  };
  const unban = async (person: Person) => {
    if (!(await confirm(ASK.unban(nameOf(person))))) return;
    void act.run(`unban:${person.id}`, () => ops.unbanMember(group.id, person.id), {
      refuse: (status) => refusalOf(status, group.kind),
      said: `${nameOf(person)} can join again.`,
      then: bans.reload,
    });
  };
  const remove = async () => {
    if (!(await confirm(ASK.deleteGroup(group.kind)))) return;
    void act.run('delete', () => ops.deleteGroup(group.id), {
      refuse: (status) => refusalOf(status, group.kind),
      // Back past the group's own page, which no longer exists.
      then: () => (router.canDismiss() ? router.dismiss(2) : screen.replace('/community')),
    });
  };

  return (
    <>
      <View style={styles.block}>
        <Field label="Name" value={name} onChangeText={setName} maxLength={LIMITS.nameLength} returnKeyType="done" />
        <Field label="About" placeholder="One line" value={description} onChangeText={setDescription} maxLength={LIMITS.descriptionLength} returnKeyType="done" />
        <GroupLook emblem={look.emblem} colour={look.colour} onChange={setLook} />
        {problem ? <Say notice={{ text: PROBLEM_WORD[problem], tone: 'coral' }} /> : null}
        <Button
          label="Save"
          busy={act.busy === 'save'}
          disabled={!changed || name.trim().length === 0 || problem !== null || act.busy !== null}
          onPress={() => patch('save', { name: name.trim(), description: description.trim() || null, emblem: look.emblem, colour: look.colour }, 'Saved.')}
        />
      </View>

      {!isClass ? (
        <View style={styles.block}>
          <Txt variant="micro" tone="muted" accessibilityRole="header">
            Board ranks by
          </Txt>
          {BOARDS.map((board) => (
            <Choice key={board} label={BOARD_TITLE[board]} hint={BOARD_HINT[board]} selected={group.board === board} disabled={act.busy !== null} onPress={() => group.board !== board && patch('board', { board })} />
          ))}
        </View>
      ) : null}

      {!isClass ? (
        <View style={styles.block}>
          <Txt variant="micro" tone="muted" accessibilityRole="header">
            Shared goal
          </Txt>
          <Chips
            options={[
              { key: 'none', label: 'None' },
              { key: 'juz', label: 'Everyone keeps juz' },
              { key: 'sections', label: 'Sections together' },
            ]}
            value={goalKind}
            onChange={setGoalKind}
            tone="gold"
          />
          {goalKind === 'juz' ? (
            <>
              <Txt variant="caption">{goalJuz.length ? juzListWord(goalJuz) : 'Choose the juz.'}</Txt>
              <Chips
                options={Array.from({ length: 30 }, (_, i) => ({ key: i + 1, label: String(i + 1) }))}
                value={null}
                onChange={(juz) => setGoalJuz((list) => (list.includes(juz) ? list.filter((j) => j !== juz) : [...list, juz].sort((a, b) => a - b)))}
                chosen={goalJuz}
                tone="gold"
              />
            </>
          ) : null}
          {goalKind === 'sections' ? <Chips options={SECTION_GOALS} value={goalSections} onChange={setGoalSections} tone="gold" /> : null}
          {goalKind !== 'none' ? (
            <>
              <Txt variant="caption">{goalDays === null && group.goalDate ? `By ${shortDate(group.goalDate, screen.today)}, or within` : 'Within'}</Txt>
              <Chips options={DEADLINES} value={goalDays} onChange={setGoalDays} tone="gold" />
            </>
          ) : null}
          <Button kind="outline" label={goalKind === 'none' ? 'Clear goal' : 'Save goal'} busy={act.busy === 'goal'} disabled={!goalReady || act.busy !== null || (goalKind === 'none' && !group.goalJuz && !group.goalSections)} onPress={saveGoal} />
        </View>
      ) : null}

      <Group title="Joining">
        {!isClass && owner && extras.value ? (
          <SwitchRow
            label="Public"
            hint="Listed for anyone to find and join"
            value={extras.value.public}
            disabled={act.busy !== null}
            onChange={(on) =>
              void act.run('public', () => ops.setGroupVisibility(group.id, on), {
                refuse: (status) => refusalOf(status, group.kind),
                said: on ? 'Now public.' : 'Now private.',
                then: extras.reload,
              })
            }
          />
        ) : null}
        <SwitchRow label="Open to join" hint="With the code" value={group.joiningOpen} disabled={act.busy !== null} onChange={(on) => patch('joining', { joining_open: on })} />
        {isClass ? (
          <SwitchRow
            label="Students see each other"
            hint="Off: only teachers see students"
            value={group.peersVisible}
            disabled={act.busy !== null}
            onChange={(on) => patch('peers', { peers_visible: on })}
          />
        ) : null}
      </Group>

      <Group title={isClass ? 'Teachers and students' : 'Members'}>
        {others.map((m) => (
          <PersonRow key={m.profile.id} person={m.profile} sub={`${roleWord(m.role, group.kind)} · @${m.profile.handle}`} onPress={mayChange(m) ? () => void pick(m) : undefined} />
        ))}
      </Group>
      {others.length === 0 ? <Txt variant="caption">No one else has joined yet.</Txt> : null}

      <Group title="Banned">
        {banned.map((person) => (
          <PersonRow
            key={person.id}
            person={person}
            right={
              <Button
                small
                kind="outline"
                label="Unban"
                disabled={act.busy !== null}
                onPress={() => void unban(person)}
              />
            }
          />
        ))}
      </Group>

      {owner ? <Button kind="destructive" label={isClass ? 'Delete class' : 'Delete group'} onPress={() => void remove()} /> : null}

    </>
  );
}

const styles = StyleSheet.create({
  block: { gap: space.m },
});
