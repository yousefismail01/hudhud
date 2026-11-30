/**
 * The mushaf's player (lib/ayah-player.ts), a glass card over the page: the reciter and the ayah, the ayah's
 * progress, and speed, back, play or pause, on, and how many times each ayah is recited. Part of the reader's
 * overlay: hidden with it by a tap on the page.
 */
import { SymbolView, type SFSymbol } from 'expo-symbols';
import { type ColorValue, Pressable, StyleSheet, View } from 'react-native';

import { ayahRef } from '@/data/quran';
import { next, nextRate, nextTimes, pause, previous, type PlayerState, resume, stop, useProgress } from '@/lib/ayah-player';
import { reciterOf } from '@/lib/audio-reciters';
import { feel } from '@/ui/core';
import { Glass } from '@/ui/glass';
import { color, hue, radius, space } from '@/ui/tokens';
import { Txt } from '@/ui/type';

const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

export function PlayerCard({ player }: { player: PlayerState }) {
  const { time, duration } = useProgress();
  if (!player.queue) return null;
  const { surah, ayah } = ayahRef(player.queue.ayah);
  const share = duration > 0 ? Math.min(1, time / duration) : 0;
  const repeating = player.queue.times > 1;
  return (
    <Glass round={28} style={styles.card}>
      <View style={styles.head}>
        <View style={styles.side} />
        <View style={styles.flex}>
          <Txt variant="label" center numberOfLines={1} style={styles.bold}>
            {reciterOf(player.reciter).name}
          </Txt>
          <Txt variant="caption" center numberOfLines={1}>
            {surah.en}: {ayah}
            {repeating ? ` · ${player.queue.round + 1} of ${player.queue.times}` : ''}
            {player.failed ? ' · needs a connection' : ''}
          </Txt>
        </View>
        <Control symbol="xmark" label="Stop" size={14} round onPress={stop} />
      </View>

      <View style={styles.progressRow} accessible accessibilityLabel={`${clock(time)} of ${clock(duration)}`}>
        <Txt variant="caption" style={styles.time}>
          {clock(time)}
        </Txt>
        <View style={styles.track}>
          <View style={[styles.fill, { width: `${share * 100}%` }]} />
        </View>
        <Txt variant="caption" style={styles.time}>
          -{clock(Math.max(0, duration - time))}
        </Txt>
      </View>

      <View style={styles.controls}>
        <Pressable accessibilityRole="button" accessibilityLabel={`Speed ${player.rate} times`} onPress={nextRate} style={styles.rate}>
          <Txt variant="label" style={styles.bold}>
            {player.rate}×
          </Txt>
        </Pressable>
        <Control symbol="backward.fill" label="Previous ayah" size={26} onPress={previous} />
        <Control symbol={player.paused ? 'play.fill' : 'pause.fill'} label={player.paused ? 'Play' : 'Pause'} size={34} onPress={() => (player.paused ? resume() : pause())} />
        <Control symbol="forward.fill" label="Next ayah" size={26} onPress={next} />
        <Control symbol={repeating ? 'repeat.1' : 'repeat'} label={`Each ayah ${player.queue.times} times`} size={22} tint={repeating ? hue.emerald.text : undefined} onPress={nextTimes} />
      </View>
    </Glass>
  );
}

function Control({ symbol, label, size, tint, round, onPress }: { symbol: SFSymbol; label: string; size: number; tint?: ColorValue; round?: boolean; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={() => {
        feel.select();
        onPress();
      }}
      hitSlop={8}
      style={({ pressed }) => [styles.control, round && styles.round, pressed && styles.pressed]}>
      <SymbolView accessible={false} name={symbol} size={size} tintColor={tint ?? color.text} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: { paddingHorizontal: space.l, paddingTop: space.m, paddingBottom: space.s, gap: space.s },
  head: { flexDirection: 'row', alignItems: 'center', gap: space.s },
  side: { width: 32 },
  flex: { flex: 1 },
  bold: { fontFamily: 'HankenGrotesk_700Bold' },
  progressRow: { flexDirection: 'row', alignItems: 'center', gap: space.s },
  time: { minWidth: 40, textAlign: 'center', fontVariant: ['tabular-nums'] },
  track: { flex: 1, height: 5, borderRadius: radius.full, backgroundColor: color.hairline, overflow: 'hidden' },
  fill: { height: 5, borderRadius: radius.full, backgroundColor: color.text },
  controls: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  rate: { minWidth: 48, height: 44, alignItems: 'center', justifyContent: 'center' },
  control: { minWidth: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  round: { minWidth: 32, width: 32, height: 32, borderRadius: 16, backgroundColor: color.pillOn },
  pressed: { opacity: 0.5 },
});
