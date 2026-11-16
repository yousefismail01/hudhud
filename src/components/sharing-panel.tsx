import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { ALWAYS_SHARED, AUDIENCE_WORD, AUDIENCES, NEVER_SHARED, SHOW_ROWS, STOP_SHARING } from '@/lib/social/words';
import { type Audience, DEFAULT_SHOW, shows, type Visibility, withShow } from '@/lib/social/types';
import type { SocialScreen } from '@/state/social-screen';
import { Bird } from '@/ui/bird';
import { Button } from '@/ui/core';
import { Choice, Sheet } from '@/ui/sheet';
import { Group, Say, Segments, SwitchRow } from '@/ui/social';
import { useAct } from '@/ui/social-hooks';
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
  const [confirmOff, setConfirmOff] = useState(false);
  const act = useAct();
  const show = on && social.sharing ? social.sharing.show : draft;

  const flip = (key: (typeof SHOW_ROWS)[number]['key'], value: boolean) => {
    const mask = withShow(show[audience], key, value);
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
        <Segments options={AUDIENCES.map((key) => ({ key, label: AUDIENCE_WORD[key] }))} value={audience} onChange={setAudience} />
        <Group>
          {SHOW_ROWS.map((row) => (
            <SwitchRow
              key={row.key}
              label={row.label}
              hint={row.hint}
              value={shows(show[audience], row.key)}
              disabled={act.busy !== null}
              onChange={(value) => flip(row.key, value)}
            />
          ))}
        </Group>
        {audience === 'classes' ? <Txt variant="caption">Your teachers see everything, and your weak sections.</Txt> : null}
      </View>

      <View style={styles.notes}>
        <Txt variant="caption">Always shared: {ALWAYS_SHARED.charAt(0).toLowerCase() + ALWAYS_SHARED.slice(1)}</Txt>
        <Txt variant="caption">{NEVER_SHARED}</Txt>
      </View>

      {on ? (
        <Button kind="outline" label="Turn off sharing" onPress={() => setConfirmOff(true)} />
      ) : (
        <Button
          label="Turn on sharing"
          busy={act.busy === 'on'}
          onPress={() => void act.run('on', () => social.startSharing(draft), { then: () => onTurnedOn?.() })}
        />
      )}

      <Sheet visible={confirmOff} title="Turn off sharing?" message={STOP_SHARING} onClose={() => setConfirmOff(false)}>
        <Choice
          label="Turn off"
          danger
          disabled={act.busy !== null}
          onPress={() => {
            setConfirmOff(false);
            void act.run('off', () => social.stopSharing(), { said: 'Sharing is off.' });
          }}
        />
        <Choice label="Keep sharing" onPress={() => setConfirmOff(false)} />
      </Sheet>
    </>
  );
}

const styles = StyleSheet.create({
  hero: { alignItems: 'center', gap: space.s },
  block: { gap: space.m },
  notes: { gap: space.s, paddingHorizontal: space.xs },
});
