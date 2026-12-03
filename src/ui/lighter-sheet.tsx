import { SymbolView } from 'expo-symbols';
import { useState } from 'react';
import { Alert, Pressable, StyleSheet } from 'react-native';

import { END_PAUSE_ASK, PAUSE_LENGTHS, PAUSE_MAX_DAYS, pauseChangeLabel, pauseLengthLabel, pausePill, pauseStanding } from '@/lib/pause';
import { dayKey } from '@/lib/strength';
import { useStore } from '@/state/store';
import { confirm } from '@/ui/confirm';
import { Button, feel } from '@/ui/core';
import { Choice, Sheet } from '@/ui/sheet';
import { hue, icon, opacity, radius, space } from '@/ui/tokens';
import { face, Txt } from '@/ui/type';

/**
 * Lighter days (lib/pause), for travel or illness: the one sheet that turns them on and
 * off, opened from Your plan's row and from Today's pill. Off, it offers the lengths;
 * on, it says when they end and offers "End now". The store does the rest.
 */
export function LighterSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const { pause: running, now, lighterMinutes, startPause, endPause } = useStore();
  const today = dayKey(now);
  // What it showed when it was last open stays while it slides away, so a choice never swaps the sheet under the finger.
  const [held, setHeld] = useState(running);
  if (visible && held !== running) setHeld(running);
  const pause = visible ? running : held;
  if (pause) {
    return (
      <Sheet visible={visible} title="Lighter days" message={pauseStanding(pause, today)} onClose={onClose}>
        <Txt variant="caption" tone="muted">
          About {lighterMinutes} min a day. Review only.
        </Txt>
        {/* A new length, counted from today: no need to end and start again. */}
        {PAUSE_LENGTHS.filter((days) => (days === null ? !pause.open : days !== pause.daysLeft)).map((days) => (
          <Choice
            key={days ?? 'open'}
            label={pauseChangeLabel(days)}
            hint={days === null ? `${PAUSE_MAX_DAYS} days at most` : undefined}
            onPress={() => {
              onClose();
              void startPause(days).catch(failed);
            }}
          />
        ))}
        <Button
          kind="outline"
          label="End now"
          accessibilityHint="Today goes back to your usual plan"
          onPress={() =>
            void confirm(END_PAUSE_ASK).then((yes) => {
              if (!yes) return;
              onClose();
              void endPause().catch(failed);
            })
          }
        />
      </Sheet>
    );
  }
  return (
    <Sheet visible={visible} title="Lighter days" message={LIGHTER_MESSAGE} onClose={onClose}>
      <LighterChoices onClose={onClose} />
    </Sheet>
  );
}

/** What lighter days are, under the sheet's title. */
export const LIGHTER_MESSAGE = 'A third of your minutes. Review only.';

/**
 * How long, with none running: the body of the Lighter days sheet, and of the step Today's minutes sheet takes, so
 * the choice never needs a second sheet. `onClose` closes whichever sheet holds it.
 */
export function LighterChoices({ onClose }: { onClose: () => void }) {
  const { startPause } = useStore();
  return (
    <>
      {PAUSE_LENGTHS.map((days) => (
        <Choice
          key={days ?? 'open'}
          label={pauseLengthLabel(days)}
          hint={days === null ? `${PAUSE_MAX_DAYS} days at most` : undefined}
          onPress={() => {
            onClose();
            void startPause(days).catch(failed);
          }}
        />
      ))}
    </>
  );
}

/** The sheet has closed by the time a change is saved, so a failure is said in an alert (VoiceOver reads it). */
function failed() {
  const text = 'Lighter days couldn’t be changed. Please try again.';
  Alert.alert('Not saved', text);
}

/**
 * Today's pill while lighter days run ("Lighter · until Thu"), in the top row so it is on the
 * first screen whatever the phone. It opens the sheet. Nothing when no pause is running.
 */
export function LighterPill() {
  const { pause, now } = useStore();
  const [open, setOpen] = useState(false);
  const text = pause ? pausePill(pause, dayKey(now)) : '';
  return (
    <>
      {pause ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={text.replace(' · ', ', ').replace('Lighter', 'Lighter days')}
          accessibilityHint="Opens lighter days"
          hitSlop={{ top: 10, bottom: 10, left: 4, right: 4 }}
          onPress={() => {
            feel.select();
            setOpen(true);
          }}
          style={({ pressed }) => [styles.pill, pressed && { opacity: opacity.pressedFace }]}>
          <SymbolView accessible={false} name="leaf" size={icon.xs} weight="semibold" tintColor={hue.sand.text} />
          <Txt variant="small" numberOfLines={1} style={styles.pillText}>
            {text}
          </Txt>
        </Pressable>
      ) : null}
      {/* Kept mounted after "End now", so the sheet slides away instead of vanishing with the pill. */}
      <LighterSheet visible={open} onClose={() => setOpen(false)} />
    </>
  );
}

const styles = StyleSheet.create({
  // Compact (owner, 2026-12-02: it sat too close to the streak capsule above): a small label, the touch area kept by hitSlop.
  pill: { flexDirection: 'row', alignItems: 'center', gap: space.xxs, borderRadius: radius.full, paddingHorizontal: space.s, minHeight: 24, backgroundColor: hue.sand.wash },
  pillText: { fontFamily: face.semibold, color: hue.sand.text },
});
