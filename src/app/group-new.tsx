import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';

import { GroupLook } from '@/components/group-look';
import { leave, SocialGate } from '@/components/social-gate';
import { LIMITS } from '@/lib/social/types';
import { refusalOf } from '@/lib/social/words';
import { type SocialScreen, useSocialScreen } from '@/state/social-screen';
import { Button } from '@/ui/core';
import { Field, Heading, Page, Say } from '@/ui/social';
import { useAct } from '@/ui/social-hooks';

/**
 * Start a group or a class, or join one with its code.
 * /group-new?kind=group|class&mode=create|join. Preview in development: add &preview=full|offline|error.
 */
export default function GroupNewScreen() {
  const screen = useSocialScreen();
  const params = useLocalSearchParams<{ kind?: string; mode?: string }>();
  const kind = params.kind === 'class' ? 'class' : 'group';
  const mode = params.mode === 'join' ? 'join' : 'create';
  return (
    <SocialGate screen={screen} title={kind === 'class' ? 'Class' : 'Group'}>
      {() => (mode === 'join' ? <Join screen={screen} kind={kind} /> : <Create screen={screen} kind={kind} />)}
    </SocialGate>
  );
}

function Create({ screen, kind }: { screen: SocialScreen; kind: 'group' | 'class' }) {
  const { ops } = screen.social;
  const isClass = kind === 'class';
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [look, setLook] = useState({ emblem: isClass ? 1 : 0, colour: isClass ? 2 : 0 });
  const act = useAct();
  const clean = name.trim();

  const create = () =>
    void act.run('create', () => ops.createGroup({ kind, name: clean, emblem: look.emblem, colour: look.colour, description: description.trim() || null }), {
      refuse: (result) =>
        result.status === 'ok' ? null : result.status === 'limited' ? (isClass ? `You can lead ${LIMITS.classesOwned} classes at most.` : `You can own ${LIMITS.groupsOwned} groups at most.`) : refusalOf(result.status, kind),
      then: (result) => {
        if (result.status === 'ok') screen.replace(isClass ? '/class' : '/group', { id: result.id });
      },
    });

  return (
    <Page
      title={isClass ? 'New class' : 'New group'}
      onBack={leave}
      close
      footer={<Button label={isClass ? 'Start class' : 'Create group'} busy={act.busy === 'create'} disabled={clean.length === 0} onPress={create} />}>
      <Heading title={isClass ? 'Start a class' : 'Start a group'} line={isClass ? 'You’ll be its teacher.' : 'Friends join with a code.'} />
      <Say notice={act.notice} />
      <Field label="Name" placeholder={isClass ? 'Sunday class' : 'Fajr circle'} value={name} onChangeText={setName} maxLength={LIMITS.nameLength} autoCapitalize="sentences" returnKeyType="done" />
      <Field
        label="About (optional)"
        placeholder="One line"
        value={description}
        onChangeText={setDescription}
        maxLength={LIMITS.descriptionLength}
        returnKeyType="done"
      />
      <GroupLook emblem={look.emblem} colour={look.colour} onChange={setLook} />
    </Page>
  );
}

function Join({ screen, kind }: { screen: SocialScreen; kind: 'group' | 'class' }) {
  const { ops } = screen.social;
  const isClass = kind === 'class';
  const [code, setCode] = useState('');
  const act = useAct();
  const clean = code.replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
  const ready = clean.length === LIMITS.groupCodeLength;

  const join = () =>
    void act.run('join', () => ops.joinGroup(clean), {
      refuse: (result) =>
        result.status === 'joined' || result.status === 'member'
          ? null
          : result.status === 'limited'
            ? 'Too many tries, or too many groups.'
            : refusalOf(result.status, kind),
      then: (result) => {
        if (result.status === 'joined') screen.replace(result.kind === 'class' ? '/class' : '/group', { id: result.id });
        else if (result.status === 'member') screen.replace(isClass ? '/class' : '/group', { id: result.id });
      },
    });

  return (
    <Page title={isClass ? 'Join a class' : 'Join a group'} onBack={leave} close footer={<Button label="Join" busy={act.busy === 'join'} disabled={!ready} onPress={join} />}>
      <Heading title="Enter the code" line={isClass ? 'Your teacher has it.' : 'Anyone in the group has it.'} />
      <Say notice={act.notice} />
      <Field
        label="Code"
        placeholder={'X'.repeat(LIMITS.groupCodeLength)}
        value={code}
        onChangeText={setCode}
        autoCapitalize="characters"
        autoCorrect={false}
        autoComplete="off"
        maxLength={LIMITS.groupCodeLength + 3}
        returnKeyType="done"
        onSubmitEditing={() => ready && join()}
        hint={isClass ? 'Your teachers will see your progress and weak sections.' : undefined}
      />
    </Page>
  );
}
