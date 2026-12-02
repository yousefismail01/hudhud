import { useCallback, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { ALWAYS_SHARED, ASK, AUDIENCE_WORD, AUDIENCES, NEVER_SHARED, SHOW_ROWS, TEACHERS_SEE } from '@/lib/social/words';
import { type Audience, DEFAULT_SHOW, showsAll, type Visibility, withBits } from '@/lib/social/types';
import type { SocialScreen } from '@/state/social-screen';
import { Bird } from '@/ui/bird';
import { confirm } from '@/ui/confirm';
import { SegmentedControl } from '@/ui/controls';
import { Button } from '@/ui/core';
import { Group, Say, SwitchRow } from '@/ui/social';
import { useAct, useLoad } from '@/ui/social-hooks';
import { space } from '@/ui/tokens';
import { Txt } from '@/ui/type';

/**
 * Sharing, said plainly: what goes up, a switch for each thing each audience
 * sees, and the one button that turns it on. Once on, the same switches save
 * as they are flipped, and the way to turn it all off says what that does.
 */
export function SharingPanel({ screen, onTurnedOn }: { screen: SocialScreen; onTurnedOn?: () => void }) {
  const { social } = screen;
  const on = social.sharing?.on === true;
  const [audience, setAudience] = useState<Audience>('friends');
  // Before sharing is on the choices are only a draft: nothing is saved or sent.
  const [draft, setDraft] = useState<Visibility>({ ...DEFAULT_SHOW });
  const act = useAct();
  const show = on && social.sharing ? social.sharing.show : draft;
  // The milestones switch (lib/social/activity): friends only, once sharing is on and the server has the feed.
  const { activityFeed, setFeed } = social.ops;
  const feed = useLoad(useCallback(() => activityFeed(), [activityFeed]), on);

  const flip = (key: string, bits: number, value: boolean) => {
    const mask = withBits(show[audience], bits, value);
    if (!on) return setDraft((d) => ({ ...d, [audience]: mask }));
    void act.run(`show:${audience}:${key}`, () => social.setVisibility({ [audience]: mask }));
  };

  return (
    <>
      <View style={styles.hero}>
        <Bird mood="idle" size={120} arrive label="Hudhud" />
        <Txt variant="display" center accessibilityRole="header">
          {on ? 'Sharing is on' : 'Share your progress'}
        </Txt>
        <Txt variant="body" tone="muted" center>
          Only with people you add. You choose what.
        </Txt>
      </View>

      <Say notice={act.notice} />

      <View style={styles.block}>
        <SegmentedControl accessibilityLabel="Audience" options={AUDIENCES.map((value) => ({ value, label: AUDIENCE_WORD[value] }))} value={audience} onChange={setAudience} />
        <Group>
          {SHOW_ROWS.map((row) => (
            <SwitchRow
              key={row.key}
              label={row.label}
              hint={row.hint}
              value={showsAll(show[audience], row.bits)}
              disabled={act.busy !== null}
              onChange={(value) => flip(row.key, row.bits, value)}
            />
          ))}
          {audience === 'friends' && on && feed.value ? (
            <SwitchRow
              label="Milestones"
              hint="Surahs, juz and streaks you reach"
              value={feed.value.feed}
              disabled={act.busy !== null}
              onChange={(value) => void act.run('feed', () => setFeed(value), { then: feed.reload })}
            />
          ) : null}
        </Group>
        {audience === 'classes' ? <Txt variant="caption">{TEACHERS_SEE}</Txt> : null}
      </View>

      <View style={styles.notes}>
        <Txt variant="caption">Always seen: {ALWAYS_SHARED.charAt(0).toLowerCase() + ALWAYS_SHARED.slice(1)}</Txt>
        <Txt variant="caption">{NEVER_SHARED}</Txt>
      </View>

      {on ? (
        <Button
          kind="destructive"
          label="Turn off sharing"
          busy={act.busy === 'off'}
          onPress={() => void confirm(ASK.stopSharing).then((yes) => yes && act.run('off', () => social.stopSharing(), { said: 'Sharing is off.' }))}
        />
      ) : (
        <Button
          label="Turn on sharing"
          busy={act.busy === 'on'}
          onPress={() => void act.run('on', () => social.startSharing(draft), { then: () => onTurnedOn?.() })}
        />
      )}
    </>
  );
}

const styles = StyleSheet.create({
  hero: { alignItems: 'center', gap: space.s },
  block: { gap: space.m },
  notes: { gap: space.s, paddingHorizontal: space.xs },
});
