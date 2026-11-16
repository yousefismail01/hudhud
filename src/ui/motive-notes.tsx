import { router } from 'expo-router';
import { SymbolView, type SFSymbol } from 'expo-symbols';
import { useMemo } from 'react';
import { StyleSheet, View } from 'react-native';

import { MIN_MINUTES } from '@/components/plan-summary';
import { weakSpots } from '@/lib/forecast';
import { hasMotive, suggestsFewerMinutes } from '@/lib/motives';
import { dayKey } from '@/lib/strength';
import { useStore } from '@/state/store';
import { IconButton, PressCard } from '@/ui/core';
import { color, hue, type HueName, space } from '@/ui/tokens';
import { Txt } from '@/ui/type';

/** Weak spots counted for the line; the week view lists the weakest of them. */
const WEAK_COUNTED = 99;

type Note = {
  key: string;
  text: string;
  /** What VoiceOver reads; defaults to `text`. */
  spoken?: string;
  hint?: string;
  symbol: SFSymbol;
  tone: HueName;
  onPress?: () => void;
  onDismiss?: () => void;
};

/**
 * One compact line each for what the reciter said matters to them (lib/motives),
 * on Today: whether the finish date holds ("Finish by a certain date"), how many
 * weak spots there are ("Fix my weak spots"), and a quiet, dismissible nudge
 * towards fewer minutes when days are being missed ("Go at a pace I can keep").
 * Nothing for a reciter without these motives. `onMinutes` opens Today's minutes sheet.
 */
export function MotiveNotes({ onMinutes }: { onMinutes: () => void }) {
  const { settings, status, snapshot, now, log, motiveHints, dismissPaceHint } = useStore();
  const motives = settings.motives;
  const hifz = settings.hifz !== false;
  const wantsWeak = hifz && hasMotive(motives, 'weak');
  const weak = useMemo(() => (wantsWeak ? weakSpots(snapshot, now, WEAK_COUNTED).length : 0), [wantsWeak, snapshot, now]);
  const recitedDays = useMemo(() => new Set(log.map((row) => row.day)), [log]);
  const today = dayKey(now);

  const notes: Note[] = [];
  if (hifz && hasMotive(motives, 'date') && settings.targetAt > 0 && settings.goal !== 'keep') {
    if (status.targetMissed) {
      const fix = status.neededMinutes > settings.minutes;
      notes.push({
        key: 'date',
        text: fix ? `Behind · ${status.neededMinutes} min a day meets it` : 'Behind your finish date',
        spoken: fix ? `Behind your finish date. ${status.neededMinutes} minutes a day would meet it.` : 'Behind your finish date',
        hint: fix ? 'Opens your daily minutes' : 'Opens Settings',
        symbol: 'flag',
        tone: 'coral',
        onPress: fix ? onMinutes : () => router.push('/settings'),
      });
    } else if (status.finishAt !== null) {
      const date = new Date(settings.targetAt).toLocaleDateString(undefined, { month: 'short', year: 'numeric' });
      notes.push({ key: 'date', text: `On track for ${date}`, symbol: 'flag', tone: 'emerald' });
    }
  }
  if (weak > 0) {
    notes.push({
      key: 'weak',
      text: `${weak} weak ${weak === 1 ? 'spot' : 'spots'}`,
      hint: 'Opens the week ahead',
      symbol: 'bandage',
      tone: 'sand',
      onPress: () => router.push('/week'),
    });
  }
  if (hifz && suggestsFewerMinutes({ settings, recitedDays, today, hints: motiveHints, minMinutes: MIN_MINUTES })) {
    notes.push({
      key: 'pace',
      text: 'Missed days? Try fewer minutes',
      hint: 'Opens your daily minutes',
      symbol: 'tortoise',
      tone: 'blue',
      onPress: onMinutes,
      onDismiss: () => void dismissPaceHint(),
    });
  }
  if (!notes.length) return null;

  return (
    <View style={styles.list}>
      {notes.map((note) => {
        const body = (
          <View style={styles.row}>
            <SymbolView accessible={false} name={note.symbol} size={17} weight="semibold" tintColor={hue[note.tone].text} />
            <Txt variant="label" numberOfLines={1} style={[styles.text, { color: hue[note.tone].text }]}>
              {note.text}
            </Txt>
            {note.onPress ? <SymbolView accessible={false} name="chevron.right" size={13} weight="semibold" tintColor={color.faint} /> : null}
          </View>
        );
        return (
          <View key={note.key} style={styles.line}>
            {note.onPress ? (
              <PressCard label={note.spoken ?? note.text} hint={note.hint} onPress={note.onPress} style={styles.grow} faceStyle={styles.face}>
                {body}
              </PressCard>
            ) : (
              <View accessible accessibilityRole="text" accessibilityLabel={note.spoken ?? note.text} style={[styles.grow, styles.plain]}>
                {body}
              </View>
            )}
            {note.onDismiss ? <IconButton symbol="xmark" label="Dismiss" onPress={note.onDismiss} /> : null}
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  list: { gap: space.s },
  line: { flexDirection: 'row', alignItems: 'center', gap: space.xs },
  grow: { flex: 1 },
  face: { paddingVertical: space.m, paddingHorizontal: space.l },
  plain: { paddingVertical: space.m, paddingHorizontal: space.l },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.m },
  text: { flex: 1, fontFamily: 'HankenGrotesk_700Bold' },
});
