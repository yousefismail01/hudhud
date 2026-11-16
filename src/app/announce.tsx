import { useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import { Linking, StyleSheet, View } from 'react-native';

import { leave, SocialGate } from '@/components/social-gate';
import { RULES_URL } from '@/constants/links';
import { PROBLEM_WORD, textProblem } from '@/lib/social/filter';
import { LIMITS } from '@/lib/social/types';
import { refusalOf } from '@/lib/social/words';
import { type SocialScreen, useSocialScreen } from '@/state/social-screen';
import { Button } from '@/ui/core';
import { Empty, Field, Heading, Loaded, Page, Say } from '@/ui/social';
import { useAct, useLoad } from '@/ui/social-hooks';
import { space } from '@/ui/tokens';
import { Txt } from '@/ui/type';

/** The count of characters left shows only this near the cap. */
const NEAR_CAP = 60;

/**
 * An admin (a class's teacher) writes an announcement: text only, 500
 * characters, no links or numbers. The whole group sees it, with their name.
 * Preview in development: /announce?preview=full|member&id=00000000-0000-4000-8000-000000000101
 */
export default function AnnounceScreen() {
  const screen = useSocialScreen();
  return (
    <SocialGate screen={screen} title="Announcement">
      {() => <Compose screen={screen} />}
    </SocialGate>
  );
}

function Compose({ screen }: { screen: SocialScreen }) {
  const params = useLocalSearchParams<{ id?: string }>();
  const id = typeof params.id === 'string' ? params.id : '';
  const { groupView, ops } = screen.social;
  const view = useLoad(useCallback((fresh: boolean) => groupView(id, fresh), [groupView, id]));
  const [body, setBody] = useState('');
  const act = useAct();
  const clean = body.trim();
  const left = LIMITS.announcementLength - [...clean].length;
  const problem = textProblem(clean, { contact: true });
  const staff = view.value ? view.value.role !== 'member' : false;

  const post = () =>
    void act.run('post', () => ops.postAnnouncement(id, clean), {
      refuse: (result) =>
        result.status === 'ok'
          ? null
          : result.status === 'language' || result.status === 'contact'
            ? PROBLEM_WORD[result.status]
            : result.status === 'limited'
              ? `${LIMITS.announcementsPerDay} a day at most. Try tomorrow.`
              : refusalOf(result.status),
      then: leave,
    });

  return (
    <Page
      title="Announcement"
      onBack={leave}
      close
      load={view}
      footer={<Button label="Post" busy={act.busy === 'post'} disabled={!staff || clean.length === 0 || left < 0 || problem !== null} onPress={post} />}>
      <Loaded load={view}>
        {(value) =>
          !value || value.role === 'member' ? (
            <Empty symbol="lock" title="Admins only" line="Only its admins post here." />
          ) : (
            <>
              <Heading title={`To ${value.group.name}`} line="Everyone in it sees this, with your name." />
              <Say notice={act.notice ?? (problem ? { text: PROBLEM_WORD[problem], tone: 'coral' } : null)} />
              <Field
                label="Announcement"
                placeholder="What should they know?"
                value={body}
                onChangeText={setBody}
                multiline
                maxLength={LIMITS.announcementLength + 50}
                autoFocus
                style={styles.input}
              />
              <View style={styles.under}>
                <Button kind="text" small label="Community rules" onPress={() => void Linking.openURL(RULES_URL).catch(() => {})} style={styles.rules} />
                {left <= NEAR_CAP ? (
                  <Txt variant="caption" tone={left < 0 ? 'coral' : undefined}>
                    {left} left
                  </Txt>
                ) : null}
              </View>
              <Txt variant="caption">Text only. No links, emails or phone numbers.</Txt>
            </>
          )
        }
      </Loaded>
    </Page>
  );
}

const styles = StyleSheet.create({
  input: { minHeight: 140, textAlignVertical: 'top' },
  under: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: -space.m },
  rules: { paddingHorizontal: 0 },
});
