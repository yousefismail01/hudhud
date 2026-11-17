import { SymbolView } from 'expo-symbols';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { PAUSE_LENGTHS, PAUSE_MAX_DAYS, pauseLengthLabel, pauseLine, pauseStanding } from '@/lib/pause';
import { dayKey } from '@/lib/strength';
import { useStore } from '@/state/store';
import { Button, PressCard } from '@/ui/core';
import { Choice, Sheet } from '@/ui/sheet';
import { color, space } from '@/ui/tokens';
import { Txt } from '@/ui/type';

/**
 * Lighter days (lib/pause), for travel or illness: the one sheet that turns them on and
 * off, opened from Your plan's row and from Today's line. Off, it offers the lengths;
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
        <Button
          kind="outline"
          label="End now"
          accessibilityHint="Today goes back to your usual plan"
          onPress={() => {
            onClose();
            void endPause();
          }}
        />
      </Sheet>
    );
  }
  return (
    <Sheet visible={visible} title="Lighter days" message="A third of your minutes. Review only." onClose={onClose}>
      {PAUSE_LENGTHS.map((days) => (
        <Choice
          key={days ?? 'open'}
          label={pauseLengthLabel(days)}
          hint={days === null ? `${PAUSE_MAX_DAYS} days at most` : undefined}
          onPress={() => {
            onClose();
            void startPause(days);
          }}
        />
      ))}
    </Sheet>
  );
}

/**
 * Today's quiet line while lighter days run ("Lighter days · until Thu"), where "Today only"
 * sits on an ordinary day (it is never offered on a lighter one: there are no new lines to
 * choose between). It opens the sheet. Nothing when no pause is running.
 */
export function LighterLine() {
  const { pause, now } = useStore();
  const [open, setOpen] = useState(false);
  const text = pause ? pauseLine(pause, dayKey(now)) : '';
  return (
    <>
      {pause ? (
        <PressCard label={text.replace(' · ', ', ')} hint="Opens lighter days" onPress={() => setOpen(true)} faceStyle={styles.face}>
          <View style={styles.row}>
            <SymbolView accessible={false} name="leaf" size={17} weight="semibold" tintColor={color.muted} />
            <Txt variant="label" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} style={styles.text}>
              {text}
            </Txt>
            <SymbolView accessible={false} name="chevron.right" size={13} weight="semibold" tintColor={color.faint} />
          </View>
        </PressCard>
      ) : null}
      {/* Kept mounted after "End now", so the sheet slides away instead of vanishing with the line. */}
      <LighterSheet visible={open} onClose={() => setOpen(false)} />
    </>
  );
}

const styles = StyleSheet.create({
  face: { paddingVertical: space.m, paddingHorizontal: space.l },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.m },
  text: { flex: 1, fontFamily: 'HankenGrotesk_700Bold', color: color.muted },
});
